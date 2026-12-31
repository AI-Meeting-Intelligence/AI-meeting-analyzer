const Notification = require('../models/Notification');
const { emitNotificationChanged } = require('./socketService');
const { isEmailConfigured, sendTaskAssignmentEmail } = require('./emailService');

async function createNotification({ recipient, type = 'system', title, message, meeting = null, actionItem = null, link = '' }) {
  if (!recipient) return null;
  try {
    const notification = await Notification.create({
      recipient,
      type,
      title,
      message,
      meeting,
      actionItem,
      link,
    });
    emitNotificationChanged(notification.recipient || recipient);
    return notification;
  } catch (err) {
    console.warn('[Notification] Failed to create notification:', err.message);
    return null;
  }
}

async function notifyMeetingUsers({ meeting, excludeUserId = null, type, title, message, link = '' }) {
  const recipientIds = new Set();
  if (meeting.admin) recipientIds.add(String(meeting.admin._id || meeting.admin));
  if (meeting.organizer) recipientIds.add(String(meeting.organizer._id || meeting.organizer));
  for (const p of meeting.participants || []) {
    if (p.user) recipientIds.add(String(p.user._id || p.user));
  }
  if (excludeUserId) recipientIds.delete(String(excludeUserId));

  const docs = Array.from(recipientIds).map((recipientId) => ({
    recipient: recipientId,
    type,
    title,
    message,
    meeting: meeting._id,
    link: link || `/meetings/${meeting._id}`,
  }));

  if (!docs.length) return [];
  try {
    const notifications = await Notification.insertMany(docs);
    for (const notification of notifications) {
      emitNotificationChanged(notification.recipient);
    }
    return notifications;
  } catch (err) {
    console.warn('[Notification] Bulk create failed:', err.message);
    return [];
  }
}

async function notifyTaskAssigned({ task, assigneeUser, meetingTitle = '' }) {
  if (!assigneeUser) return null;
  const notification = await createNotification({
    recipient: assigneeUser._id,
    type: 'task_assigned',
    title: 'New task assigned',
    message: `You were assigned "${task.title}"${meetingTitle ? ` from ${meetingTitle}` : ''}.`,
    meeting: task.meeting || null,
    actionItem: task._id,
    link: '/action-tracker',
  });

  if (isEmailConfigured() && assigneeUser.emailNotifications?.taskAssigned !== false && assigneeUser.email) {
    try {
      await sendTaskAssignmentEmail({
        recipientEmail: assigneeUser.email,
        recipientName: assigneeUser.displayName,
        task,
        meetingTitle,
      });
    } catch (err) {
      console.warn('[Notification] Task email failed:', err.message);
    }
  }
  return notification;
}

module.exports = {
  createNotification,
  notifyMeetingUsers,
  notifyTaskAssigned,
};
