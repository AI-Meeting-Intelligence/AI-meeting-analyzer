const Notification = require('../models/Notification');
const { emitNotificationChanged } = require('../services/socketService');
const { ApiError, asyncHandler, parsePagination } = require('../utils/helpers');

// GET /api/notifications
const listNotifications = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query, 25, 100);
  const filter = { recipient: req.user._id };
  if (req.query.unreadOnly === 'true') filter.isRead = false;

  const [notifications, total, unreadCount] = await Promise.all([
    Notification.find(filter)
      .populate('meeting', 'title')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ recipient: req.user._id, isRead: false }),
  ]);

  res.json({
    success: true,
    notifications,
    unreadCount,
    pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
  });
});

// PATCH /api/notifications/:id/read
const markAsRead = asyncHandler(async (req, res) => {
  const notif = await Notification.findOneAndUpdate(
    { _id: req.params.id, recipient: req.user._id },
    { $set: { isRead: true, readAt: new Date() } },
    { new: true }
  );
  if (!notif) throw new ApiError(404, 'Notification not found.');

  const unreadCount = await Notification.countDocuments({ recipient: req.user._id, isRead: false });
  emitNotificationChanged(req.user._id);
  res.json({ success: true, notification: notif, unreadCount });
});

// PATCH /api/notifications/read-all
const markAllAsRead = asyncHandler(async (req, res) => {
  await Notification.updateMany(
    { recipient: req.user._id, isRead: false },
    { $set: { isRead: true, readAt: new Date() } }
  );
  emitNotificationChanged(req.user._id);
  res.json({ success: true, unreadCount: 0 });
});

// DELETE /api/notifications/:id
const deleteNotification = asyncHandler(async (req, res) => {
  const deleted = await Notification.findOneAndDelete({ _id: req.params.id, recipient: req.user._id });
  if (!deleted) throw new ApiError(404, 'Notification not found.');
  const unreadCount = await Notification.countDocuments({ recipient: req.user._id, isRead: false });
  emitNotificationChanged(req.user._id);
  res.json({ success: true, unreadCount });
});

module.exports = { listNotifications, markAsRead, markAllAsRead, deleteNotification };
