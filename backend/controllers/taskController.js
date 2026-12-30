const ActionItem = require('../models/ActionItem');
const Meeting = require('../models/Meeting');
const User = require('../models/User');
const {
  ApiError,
  asyncHandler,
  parsePagination,
  escapeRegex,
  sanitizeText,
  getEffectiveMeetingRole,
  userCanAccessMeeting,
  userCanManageMeeting,
} = require('../utils/helpers');
const { createNotification, notifyTaskAssigned } = require('../services/notificationService');
const { sendDeadlineReminderEmail } = require('../services/emailService');
const { logActivity } = require('../services/activityService');

async function getAccessibleMeetingIds(user) {
  if (user.role === 'admin') return null; // unrestricted
  const meetings = await Meeting.find({
    $or: [
      { admin: user._id },
      { organizer: user._id },
      { 'participants.user': user._id },
      { 'participants.email': user.email.toLowerCase() },
    ],
  })
    .select('_id')
    .lean();
  return meetings.map((m) => m._id);
}

// GET /api/tasks
const listTasks = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query, 30, 200);
  const { meetingId, status, priority, assignee, mine, search } = req.query;

  const filter = {};
  const accessibleIds = await getAccessibleMeetingIds(req.user);

  if (accessibleIds !== null) {
    filter.$or = [
      { meeting: { $in: accessibleIds } },
      { assignee: req.user._id },
      { createdBy: req.user._id },
    ];
  }

  if (meetingId) {
    const meeting = await Meeting.findById(meetingId).select('admin organizer participants').lean();
    if (!meeting) throw new ApiError(404, 'Meeting not found.');
    if (!userCanAccessMeeting(req.user, meeting)) throw new ApiError(403, 'Access denied.');
    filter.meeting = meetingId;
  }
  if (status && status !== 'all') filter.status = status;
  if (priority && priority !== 'all') filter.priority = priority;
  if (mine === 'true') filter.assignee = req.user._id;
  if (assignee && assignee !== 'all') {
    if (assignee === 'unassigned') filter.assignee = null;
    else filter.assignee = assignee;
  }
  if (search && search.trim()) {
    const regex = new RegExp(escapeRegex(search.trim()), 'i');
    filter.$and = [...(filter.$and || []), { $or: [{ title: regex }, { description: regex }, { assigneeName: regex }] }];
  }

  const [tasks, total, statsAgg] = await Promise.all([
    ActionItem.find(filter)
      .populate('meeting', 'title scheduledAt status')
      .populate('assignee', 'displayName email role avatarUrl')
      .populate('createdBy', 'displayName email')
      .sort({ status: 1, dueDate: 1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    ActionItem.countDocuments(filter),
    ActionItem.aggregate([
      { $match: accessibleIds !== null ? { $or: [{ meeting: { $in: accessibleIds } }, { assignee: req.user._id }, { createdBy: req.user._id }] } : {} },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          meetings: { $addToSet: '$meeting' },
        },
      },
    ]),
  ]);

  const counts = { todo: 0, in_progress: 0, done: 0, cancelled: 0, openTotal: 0 };
  const openMeetingSet = new Set();
  for (const s of statsAgg) {
    if (s._id in counts) counts[s._id] = s.count;
    if (['todo', 'in_progress'].includes(s._id)) {
      counts.openTotal += s.count;
      (s.meetings || []).forEach((mid) => mid && openMeetingSet.add(String(mid)));
    }
  }

  res.json({
    success: true,
    tasks,
    stats: { ...counts, openMeetingsCount: openMeetingSet.size },
    pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
  });
});

// POST /api/tasks
const createTask = asyncHandler(async (req, res) => {
  const { meetingId, title, description, assigneeId, assigneeName, dueDate, priority, status } = req.body || {};
  const cleanTitle = sanitizeText(title, 200);
  if (!cleanTitle) throw new ApiError(400, 'Task title is required.');

  let meeting = null;
  let meetingRole = null;
  if (meetingId) {
    meeting = await Meeting.findById(meetingId).select('title admin organizer participants').lean();
    if (!meeting) throw new ApiError(404, 'Meeting not found.');
    meetingRole = getEffectiveMeetingRole(req.user, meeting);
    if (!meetingRole) {
      throw new ApiError(403, 'You do not have access to this meeting.');
    }
  }

  let assigneeUser = null;
  if (assigneeId) {
    const isRestrictedMember = meeting ? meetingRole === 'member' : req.user.role === 'member';
    if (isRestrictedMember && String(assigneeId) !== String(req.user._id)) {
      throw new ApiError(403, 'Team Members can only assign tasks to themselves.');
    }
    assigneeUser = await User.findById(assigneeId).select('displayName email emailNotifications').lean();
    if (!assigneeUser) throw new ApiError(404, 'Assignee user not found.');
  }

  const task = await ActionItem.create({
    meeting: meeting ? meeting._id : null,
    title: cleanTitle,
    description: sanitizeText(description || '', 2000),
    assignee: assigneeUser ? assigneeUser._id : null,
    assigneeName: assigneeUser ? assigneeUser.displayName : sanitizeText(assigneeName || '', 120) || null,
    assigneeEmail: assigneeUser ? assigneeUser.email : null,
    dueDate: dueDate ? new Date(dueDate) : null,
    priority: ['low', 'medium', 'high', 'urgent'].includes(priority) ? priority : 'medium',
    status: ['todo', 'in_progress', 'done', 'cancelled'].includes(status) ? status : 'todo',
    source: 'manual',
    createdBy: req.user._id,
  });

  if (assigneeUser && String(assigneeUser._id) !== String(req.user._id)) {
    await notifyTaskAssigned({ task, assigneeUser, meetingTitle: meeting?.title || '' });
  }

  await task.populate('meeting', 'title scheduledAt');
  await task.populate('assignee', 'displayName email role');

  await logActivity({
    userId: req.user._id,
    action: 'task.created',
    entityType: 'task',
    entityId: task._id,
    meetingId: task.meeting?._id || null,
    ipAddress: req.ip,
  });

  res.status(201).json({ success: true, task });
});

// PUT /api/tasks/:id
const updateTask = asyncHandler(async (req, res) => {
  const task = await ActionItem.findById(req.params.id);
  if (!task) throw new ApiError(404, 'Task not found.');

  let meeting = null;
  if (task.meeting) {
    meeting = await Meeting.findById(task.meeting).select('title admin organizer participants').lean();
  }

  const isAssignee = task.assignee && String(task.assignee) === String(req.user._id);
  const isCreator = String(task.createdBy) === String(req.user._id);
  const canManage = meeting ? userCanManageMeeting(req.user, meeting) : req.user.role === 'admin' || isCreator;

  if (!canManage && !isAssignee && !isCreator) {
    throw new ApiError(403, 'You do not have permission to update this task.');
  }

  const { title, description, assigneeId, assigneeName, dueDate, priority, status } = req.body || {};
  const previousAssignee = task.assignee ? String(task.assignee) : null;
  const previousStatus = task.status;

  if (status && ['todo', 'in_progress', 'done', 'cancelled'].includes(status)) {
    task.status = status;
    task.completedAt = status === 'done' ? new Date() : null;
  }

  if (canManage || isCreator) {
    if (title !== undefined) {
      const cleanTitle = sanitizeText(title, 200);
      if (!cleanTitle) throw new ApiError(400, 'Task title cannot be empty.');
      task.title = cleanTitle;
    }
    if (description !== undefined) task.description = sanitizeText(description, 2000);
    if (priority && ['low', 'medium', 'high', 'urgent'].includes(priority)) task.priority = priority;
    if (dueDate !== undefined) task.dueDate = dueDate ? new Date(dueDate) : null;

    if (assigneeId !== undefined) {
      if (!assigneeId) {
        task.assignee = null;
        task.assigneeName = assigneeName !== undefined ? sanitizeText(assigneeName, 120) || null : null;
        task.assigneeEmail = null;
      } else {
        const user = await User.findById(assigneeId).select('displayName email emailNotifications').lean();
        if (!user) throw new ApiError(404, 'Assignee not found.');
        task.assignee = user._id;
        task.assigneeName = user.displayName;
        task.assigneeEmail = user.email;
        if (String(user._id) !== previousAssignee && String(user._id) !== String(req.user._id)) {
          await notifyTaskAssigned({ task, assigneeUser: user, meetingTitle: meeting?.title || '' });
        }
      }
    } else if (assigneeName !== undefined) {
      task.assigneeName = sanitizeText(assigneeName, 120) || null;
    }
  }

  await task.save();

  if (
    status &&
    status !== previousStatus &&
    task.createdBy &&
    String(task.createdBy) !== String(req.user._id)
  ) {
    const statusLabel = status.replace('_', ' ');
    await createNotification({
      recipient: task.createdBy,
      type: 'task_updated',
      title: 'Task status updated',
      message: `${req.user.displayName} moved "${task.title}" to ${statusLabel}${meeting?.title ? ` (${meeting.title})` : ''}.`,
      meeting: task.meeting || null,
      actionItem: task._id,
      link: '/action-tracker',
    });
  }

  await task.populate('meeting', 'title scheduledAt');
  await task.populate('assignee', 'displayName email role');

  await logActivity({
    userId: req.user._id,
    action: 'task.updated',
    entityType: 'task',
    entityId: task._id,
    meetingId: task.meeting?._id || null,
    details: { status: task.status },
    ipAddress: req.ip,
  });

  res.json({ success: true, task });
});

// DELETE /api/tasks/:id
const deleteTask = asyncHandler(async (req, res) => {
  const task = await ActionItem.findById(req.params.id);
  if (!task) throw new ApiError(404, 'Task not found.');

  let meeting = null;
  if (task.meeting) {
    meeting = await Meeting.findById(task.meeting).select('admin organizer participants').lean();
  }
  const canDelete =
    req.user.role === 'admin' ||
    String(task.createdBy) === String(req.user._id) ||
    (meeting && userCanManageMeeting(req.user, meeting));

  if (!canDelete) {
    throw new ApiError(403, 'You do not have permission to delete this task.');
  }

  await task.deleteOne();
  res.json({ success: true, message: 'Task deleted.' });
});

// POST /api/tasks/:id/remind - Send deadline reminder email
const sendTaskReminder = asyncHandler(async (req, res) => {
  const task = await ActionItem.findById(req.params.id)
    .populate('assignee', 'displayName email')
    .populate('meeting', 'title admin organizer participants');
  if (!task) throw new ApiError(404, 'Task not found.');

  if (task.meeting) {
    if (!userCanAccessMeeting(req.user, task.meeting)) {
      throw new ApiError(403, 'You do not have access to this task.');
    }
  } else if (
    req.user.role !== 'admin' &&
    String(task.createdBy) !== String(req.user._id) &&
    String(task.assignee?._id || task.assignee || '') !== String(req.user._id)
  ) {
    throw new ApiError(403, 'You do not have access to this task.');
  }

  const recipientEmail = task.assignee?.email || task.assigneeEmail;
  if (!recipientEmail) {
    throw new ApiError(400, 'This task does not have an assignee email address.');
  }

  const result = await sendDeadlineReminderEmail({
    recipientEmail,
    recipientName: task.assignee?.displayName || task.assigneeName,
    task,
    meetingTitle: task.meeting?.title || '',
  });

  if (!result.sent) {
    throw new ApiError(503, result.reason || 'Email service is not configured.');
  }

  task.reminderSentAt = new Date();
  await task.save();

  res.json({ success: true, message: `Deadline reminder sent to ${recipientEmail}.` });
});

module.exports = { listTasks, createTask, updateTask, deleteTask, sendTaskReminder };
