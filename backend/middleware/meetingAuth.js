const Meeting = require('../models/Meeting');
const {
  ApiError,
  getEffectiveMeetingRole,
  getMeetingPermissions,
  getMeetingRoleLabel,
} = require('../utils/helpers');

/**
 * Fetches meeting membership and meeting-level role from MongoDB for every
 * protected meeting operation. Never trusts any role sent by the frontend.
 */
function loadMeetingAccess({ paramName = 'id', select = 'admin organizer participants status isArchived' } = {}) {
  return async (req, res, next) => {
    try {
      const meetingId = req.params[paramName];
      const query = Meeting.findById(meetingId);
      const meeting = select && typeof query.select === 'function' ? await query.select(select).lean() : await query;

      if (!meeting) {
        return next(new ApiError(404, 'Meeting not found.', 'MEETING_NOT_FOUND'));
      }

      const meetingRole = getEffectiveMeetingRole(req.user, meeting);
      if (!meetingRole) {
        return next(new ApiError(403, 'You do not have access to this meeting.', 'MEETING_ACCESS_DENIED'));
      }

      req.meetingAccess = meeting;
      req.meetingRole = meetingRole;
      req.meetingRoleLabel = getMeetingRoleLabel(meetingRole);
      req.meetingPermissions = getMeetingPermissions(meetingRole);
      next();
    } catch (err) {
      next(err);
    }
  };
}

function requireMeetingRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.meetingRole || !allowedRoles.includes(req.meetingRole)) {
      return next(
        new ApiError(
          403,
          'You do not have the required meeting role to perform this action.',
          'MEETING_FORBIDDEN_ROLE'
        )
      );
    }
    next();
  };
}

module.exports = { loadMeetingAccess, requireMeetingRole };
