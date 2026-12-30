const ActivityLog = require('../models/ActivityLog');

async function logActivity({ userId = null, action, entityType = 'system', entityId = '', meetingId = null, details = {}, ipAddress = '' }) {
  try {
    await ActivityLog.create({
      user: userId || null,
      action,
      entityType,
      entityId: entityId ? String(entityId) : '',
      meeting: meetingId || null,
      details,
      ipAddress: ipAddress || '',
    });
  } catch (err) {
    console.warn('[ActivityLog] Failed to record activity:', err.message);
  }
}

module.exports = { logActivity };
