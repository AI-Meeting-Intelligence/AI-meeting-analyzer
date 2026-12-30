const User = require('../models/User');
const Meeting = require('../models/Meeting');
const ActionItem = require('../models/ActionItem');
const ActivityLog = require('../models/ActivityLog');
const { ApiError, asyncHandler, sanitizeText, escapeRegex, parsePagination } = require('../utils/helpers');
const { logActivity } = require('../services/activityService');

// POST /api/auth/sync - Synchronize Firebase authenticated user profile with MongoDB
const syncUser = asyncHandler(async (req, res) => {
  const { displayName, jobTitle } = req.body || {};
  const user = req.user;

  let changed = false;
  if (displayName && sanitizeText(displayName, 120) && user.displayName === user.email.split('@')[0]) {
    user.displayName = sanitizeText(displayName, 120);
    changed = true;
  }
  if (jobTitle !== undefined && !user.jobTitle && sanitizeText(jobTitle, 120)) {
    user.jobTitle = sanitizeText(jobTitle, 120);
    changed = true;
  }
  if (changed) await user.save();

  await logActivity({
    userId: user._id,
    action: 'auth.login',
    entityType: 'auth',
    entityId: user._id,
    details: {
      provider: req.firebaseUser?.firebase?.sign_in_provider || 'password',
      isNewUser: Boolean(req.isNewUser),
    },
    ipAddress: req.ip,
  });

  res.json({
    success: true,
    user,
    isNewUser: Boolean(req.isNewUser),
    emailVerified: Boolean(req.firebaseUser?.email_verified),
  });
});

// GET /api/auth/me - Get current user profile + activity summary
const getMe = asyncHandler(async (req, res) => {
  const user = req.user;
  const [organizedCount, participatedCount, assignedTasksCount, completedTasksCount, recentActivity] = await Promise.all([
    Meeting.countDocuments({ organizer: user._id, isArchived: false }),
    Meeting.countDocuments({ 'participants.user': user._id, isArchived: false }),
    ActionItem.countDocuments({ assignee: user._id }),
    ActionItem.countDocuments({ assignee: user._id, status: 'done' }),
    ActivityLog.find({ user: user._id }).sort({ createdAt: -1 }).limit(10).lean(),
  ]);

  res.json({
    success: true,
    user,
    emailVerified: Boolean(req.firebaseUser?.email_verified),
    activitySummary: {
      organizedCount,
      participatedCount,
      assignedTasksCount,
      completedTasksCount,
      recentActivity,
    },
  });
});

// PUT /api/auth/me - Update own profile
const updateMe = asyncHandler(async (req, res) => {
  const { displayName, jobTitle, department, bio, emailNotifications } = req.body || {};
  const user = await User.findById(req.user._id);
  if (!user) throw new ApiError(404, 'User not found.');

  if (displayName !== undefined) {
    const cleanName = sanitizeText(displayName, 120);
    if (!cleanName) throw new ApiError(400, 'Display name cannot be empty.');
    user.displayName = cleanName;
  }
  if (jobTitle !== undefined) user.jobTitle = sanitizeText(jobTitle, 120);
  if (department !== undefined) user.department = sanitizeText(department, 100);
  if (bio !== undefined) user.bio = sanitizeText(bio, 500);

  if (emailNotifications && typeof emailNotifications === 'object') {
    user.emailNotifications = {
      summaryReady: emailNotifications.summaryReady !== undefined ? Boolean(emailNotifications.summaryReady) : user.emailNotifications.summaryReady,
      taskAssigned: emailNotifications.taskAssigned !== undefined ? Boolean(emailNotifications.taskAssigned) : user.emailNotifications.taskAssigned,
      deadlineReminders: emailNotifications.deadlineReminders !== undefined ? Boolean(emailNotifications.deadlineReminders) : user.emailNotifications.deadlineReminders,
    };
  }

  await user.save();

  await logActivity({
    userId: user._id,
    action: 'user.profile_updated',
    entityType: 'user',
    entityId: user._id,
    ipAddress: req.ip,
  });

  res.json({ success: true, message: 'Profile updated successfully.', user });
});

// GET /api/auth/members - Workspace member directory (safe fields only, supports ?search=)
const listMembers = asyncHandler(async (req, res) => {
  const { search } = req.query || {};
  const { limit } = parsePagination(req.query || {}, 50, 100);
  const filter = { isActive: true };

  if (search && search.trim()) {
    const regex = new RegExp(escapeRegex(search.trim()), 'i');
    filter.$or = [{ displayName: regex }, { email: regex }];
  }

  const members = await User.find(filter)
    .select('displayName email jobTitle department role avatarUrl createdAt')
    .sort({ role: 1, displayName: 1 })
    .limit(limit)
    .lean();

  res.json({ success: true, members });
});

module.exports = { syncUser, getMe, updateMe, listMembers };
