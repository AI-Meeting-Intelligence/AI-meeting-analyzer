const User = require('../models/User');
const Meeting = require('../models/Meeting');
const Recording = require('../models/Recording');
const ActionItem = require('../models/ActionItem');
const ActivityLog = require('../models/ActivityLog');
const { ApiError, asyncHandler, parsePagination, escapeRegex } = require('../utils/helpers');
const { getServiceStatus } = require('../config/env');
const { logActivity } = require('../services/activityService');

// GET /api/admin/overview
const getAdminOverview = asyncHandler(async (_req, res) => {
  const [
    totalUsers,
    activeUsers,
    totalMeetings,
    completedMeetings,
    failedMeetings,
    totalRecordings,
    totalTasks,
    completedTasks,
    recentActivity,
    usersByRole,
  ] = await Promise.all([
    User.countDocuments(),
    User.countDocuments({ isActive: true }),
    Meeting.countDocuments({ isArchived: false }),
    Meeting.countDocuments({ isArchived: false, status: 'completed' }),
    Meeting.countDocuments({ isArchived: false, status: 'failed' }),
    Recording.countDocuments(),
    ActionItem.countDocuments(),
    ActionItem.countDocuments({ status: 'done' }),
    ActivityLog.find().populate('user', 'displayName email role').sort({ createdAt: -1 }).limit(25).lean(),
    User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]),
  ]);

  const recordingSizeAgg = await Recording.aggregate([
    { $group: { _id: null, totalBytes: { $sum: '$fileSizeBytes' }, totalSeconds: { $sum: '$durationSeconds' } } },
  ]);

  res.json({
    success: true,
    stats: {
      totalUsers,
      activeUsers,
      totalMeetings,
      completedMeetings,
      failedMeetings,
      totalRecordings,
      totalStorageMb: Number(((recordingSizeAgg[0]?.totalBytes || 0) / (1024 * 1024)).toFixed(2)),
      totalDurationMinutes: Math.round((recordingSizeAgg[0]?.totalSeconds || 0) / 60),
      totalTasks,
      completedTasks,
      pendingTasks: totalTasks - completedTasks,
    },
    usersByRole: usersByRole.map((r) => ({ role: r._id, count: r.count })),
    services: getServiceStatus(),
    recentActivity,
  });
});

// GET /api/admin/users
const listUsers = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query, 25, 100);
  const { search, role } = req.query;
  const filter = {};
  if (role && role !== 'all') filter.role = role;
  if (search && search.trim()) {
    const regex = new RegExp(escapeRegex(search.trim()), 'i');
    filter.$or = [{ displayName: regex }, { email: regex }, { jobTitle: regex }];
  }

  const [users, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    User.countDocuments(filter),
  ]);

  res.json({
    success: true,
    users,
    pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
  });
});

// PATCH /api/admin/users/:id/role
const updateUserRole = asyncHandler(async (req, res) => {
  const { role } = req.body || {};
  if (!['admin', 'organizer', 'member'].includes(role)) {
    throw new ApiError(400, 'Role must be admin, organizer, or member.');
  }

  const user = await User.findById(req.params.id);
  if (!user) throw new ApiError(404, 'User not found.');

  if (String(user._id) === String(req.user._id) && role !== 'admin') {
    throw new ApiError(400, 'You cannot remove your own Admin role.');
  }

  user.role = role;
  await user.save();

  await logActivity({
    userId: req.user._id,
    action: 'admin.user_role_updated',
    entityType: 'user',
    entityId: user._id,
    details: { newRole: role, targetEmail: user.email },
    ipAddress: req.ip,
  });

  res.json({ success: true, user });
});

// PATCH /api/admin/users/:id/status
const toggleUserStatus = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw new ApiError(404, 'User not found.');

  if (String(user._id) === String(req.user._id)) {
    throw new ApiError(400, 'You cannot deactivate your own account.');
  }

  user.isActive = req.body?.isActive !== undefined ? Boolean(req.body.isActive) : !user.isActive;
  await user.save();

  await logActivity({
    userId: req.user._id,
    action: user.isActive ? 'admin.user_activated' : 'admin.user_deactivated',
    entityType: 'user',
    entityId: user._id,
    details: { targetEmail: user.email },
    ipAddress: req.ip,
  });

  res.json({ success: true, user });
});

// GET /api/admin/activity
const listActivityLogs = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query, 40, 100);
  const [logs, total] = await Promise.all([
    ActivityLog.find()
      .populate('user', 'displayName email role')
      .populate('meeting', 'title')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    ActivityLog.countDocuments(),
  ]);

  res.json({
    success: true,
    logs,
    pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
  });
});

module.exports = { getAdminOverview, listUsers, updateUserRole, toggleUserStatus, listActivityLogs };
