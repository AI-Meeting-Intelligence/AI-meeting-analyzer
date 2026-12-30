const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SPEAKER_COLORS = ['#5741d9', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#14b8a6', '#f97316'];
const MEETING_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function generateMeetingCode() {
  const bytes = crypto.randomBytes(8);
  let chars = '';
  for (let i = 0; i < 8; i++) {
    chars += MEETING_CODE_ALPHABET[bytes[i] % MEETING_CODE_ALPHABET.length];
  }
  return `BRF-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

const MEETING_ROLES = Object.freeze({
  ADMIN: 'admin',
  ORGANIZER: 'organizer',
  MEMBER: 'member',
});

function getDocId(ref) {
  if (!ref) return '';
  if (typeof ref === 'object' && ref._id) return String(ref._id);
  return String(ref);
}

function getMeetingAdminId(meeting) {
  if (!meeting) return '';
  return getDocId(meeting.admin) || getDocId(meeting.organizer);
}

function getMeetingAdminRef(meeting) {
  if (!meeting) return null;
  return meeting.admin || meeting.organizer || null;
}

function normalizeMeetingParticipantRole(role) {
  if (role === 'organizer') return MEETING_ROLES.ORGANIZER;
  return MEETING_ROLES.MEMBER;
}

function getMeetingRoleLabel(role) {
  if (role === MEETING_ROLES.ADMIN) return 'Admin';
  if (role === MEETING_ROLES.ORGANIZER) return 'Organizer';
  if (role === MEETING_ROLES.MEMBER || role === 'participant' || role === 'viewer') return 'Employee';
  return null;
}

function computeParticipantCount(meeting) {
  if (!meeting) return 0;
  const adminRef = getMeetingAdminRef(meeting);
  const adminId = getDocId(adminRef);
  const adminEmail = adminRef && typeof adminRef === 'object' && adminRef.email ? adminRef.email.toLowerCase() : '';
  const seen = new Set();
  if (adminId) seen.add(`id:${adminId}`);
  else if (adminEmail) seen.add(`email:${adminEmail}`);

  for (const p of meeting.participants || []) {
    const pId = getDocId(p.user);
    const pEmail = (p.email || (p.user && typeof p.user === 'object' && p.user.email) || '').toLowerCase();
    if (pId) {
      if (adminId && pId === adminId) continue;
      seen.add(`id:${pId}`);
    } else if (pEmail) {
      if (adminEmail && pEmail === adminEmail) continue;
      seen.add(`email:${pEmail}`);
    }
  }
  return seen.size;
}

class ApiError extends Error {
  constructor(statusCode, message, code = null, details = null) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

function formatTimestamp(totalSeconds) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const seconds = sec % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function getSpeakerColor(speakerTag) {
  const idx = Math.max(0, (Number(speakerTag) || 1) - 1) % SPEAKER_COLORS.length;
  return SPEAKER_COLORS[idx];
}

function buildSpeakersSummary(segments = []) {
  const map = new Map();
  for (const seg of segments) {
    const tag = seg.speakerTag || 1;
    if (!map.has(tag)) {
      map.set(tag, {
        speakerTag: tag,
        label: seg.speakerLabel || `Speaker ${tag}`,
        displayName: '',
        role: '',
        color: getSpeakerColor(tag),
        totalSeconds: 0,
        segmentCount: 0,
      });
    }
    const info = map.get(tag);
    info.segmentCount += 1;
    info.totalSeconds = Number((info.totalSeconds + Math.max(0, seg.endSeconds - seg.startSeconds)).toFixed(2));
  }
  return Array.from(map.values()).sort((a, b) => a.speakerTag - b.speakerTag);
}

function parsePagination(query, defaultLimit = 20, maxLimit = 100) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, parseInt(query.limit, 10) || defaultLimit));
  const skip = (page - 1) * limit;
  return { page, limit, skip };
}

function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

function sanitizeText(str, maxLength = 5000) {
  if (typeof str !== 'string') return '';
  return str.replace(/\0/g, '').trim().slice(0, maxLength);
}

function safeUnlink(filePath) {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch (err) {
    console.warn(`[Cleanup] Could not remove temp file ${path.basename(filePath)}:`, err.message);
  }
}

function safeRmDir(dirPath) {
  if (!dirPath) return;
  try {
    if (fs.existsSync(dirPath)) {
      fs.rmSync(dirPath, { recursive: true, force: true });
    }
  } catch (err) {
    console.warn(`[Cleanup] Could not remove temp directory:`, err.message);
  }
}

function normalizeEmailList(input) {
  if (!input) return [];
  const items = Array.isArray(input) ? input : String(input).split(',');
  return items
    .map((item) => {
      if (typeof item === 'string') {
        const trimmed = item.trim();
        if (!trimmed) return null;
        if (isValidEmail(trimmed)) {
          return { email: trimmed.toLowerCase(), name: '' };
        }
        return { email: '', name: trimmed };
      }
      if (item && typeof item === 'object') {
        return {
          user: item.user || null,
          email: isValidEmail(item.email) ? item.email.trim().toLowerCase() : '',
          name: sanitizeText(item.name || '', 120),
          role: normalizeMeetingParticipantRole(item.role),
        };
      }
      return null;
    })
    .filter(Boolean);
}

function getMeetingMemberEntry(user, meeting) {
  if (!user || !meeting) return null;
  const userId = String(user._id);
  const userEmail = user.email ? user.email.toLowerCase() : '';
  return (
    (meeting.participants || []).find((p) => {
      const pUserId = getDocId(p.user);
      if (pUserId) return pUserId === userId;
      return Boolean(userEmail && p.email && p.email.toLowerCase() === userEmail);
    }) || null
  );
}

/**
 * Strict meeting-level role derived purely from MongoDB meeting ownership & participants.
 * Never falls back to global User.role or email-based Admin inference.
 */
function getUserMeetingRole(user, meeting) {
  if (!user || !meeting) return null;
  const userId = String(user._id);
  const adminId = getMeetingAdminId(meeting);
  if (adminId && adminId === userId) return MEETING_ROLES.ADMIN;

  const entry = getMeetingMemberEntry(user, meeting);
  if (!entry) return null;
  return normalizeMeetingParticipantRole(entry.role);
}

/**
 * Effective meeting role honoring meeting-level assignment first, and allowing
 * global workspace Admins oversight access for existing Admin Dashboard compatibility.
 */
function getEffectiveMeetingRole(user, meeting) {
  if (!user || !meeting) return null;
  const meetingRole = getUserMeetingRole(user, meeting);
  if (meetingRole) return meetingRole;
  if (user.role === 'admin') return MEETING_ROLES.ADMIN;
  return null;
}

function getMeetingPermissions(role) {
  const isAdmin = role === MEETING_ROLES.ADMIN;
  const isOrganizer = role === MEETING_ROLES.ORGANIZER;
  const isMember = role === MEETING_ROLES.MEMBER;
  const hasAccess = isAdmin || isOrganizer || isMember;

  return {
    role: hasAccess ? role : null,
    roleLabel: getMeetingRoleLabel(role),
    canView: hasAccess,
    canEditMeeting: isAdmin,
    canDeleteMeeting: isAdmin,
    canArchiveMeeting: isAdmin,
    canManageParticipants: isAdmin,
    canTransferOwnership: isAdmin,
    canManageRecording: isAdmin || isOrganizer,
    canDeleteRecording: isAdmin,
    canProcessRecording: isAdmin || isOrganizer,
    canEditTranscript: isAdmin || isOrganizer,
    canReanalyze: isAdmin || isOrganizer,
    canManageTasks: isAdmin || isOrganizer,
    canCreateTasks: hasAccess,
    canAskAi: hasAccess,
    canComment: hasAccess,
    canExport: hasAccess,
  };
}

function groupMeetingParticipants(meeting) {
  const adminRef = getMeetingAdminRef(meeting);
  const adminId = getDocId(adminRef);
  const adminObj =
    adminRef && typeof adminRef === 'object'
      ? {
          userId: getDocId(adminRef),
          displayName: adminRef.displayName || adminRef.name || adminRef.email || 'Admin',
          email: adminRef.email || '',
          avatarUrl: adminRef.avatarUrl || '',
          jobTitle: adminRef.jobTitle || '',
          role: MEETING_ROLES.ADMIN,
          roleLabel: 'Admin',
          isRegistered: true,
        }
      : adminId
      ? {
          userId: adminId,
          displayName: 'Admin',
          email: '',
          avatarUrl: '',
          jobTitle: '',
          role: MEETING_ROLES.ADMIN,
          roleLabel: 'Admin',
          isRegistered: true,
        }
      : null;

  const organizers = [];
  const members = [];
  const seen = new Set();
  if (adminId) seen.add(`id:${adminId}`);
  if (adminObj?.email) seen.add(`email:${adminObj.email.toLowerCase()}`);

  for (const p of meeting?.participants || []) {
    const pUser = p.user && typeof p.user === 'object' ? p.user : null;
    const pId = getDocId(p.user);
    const pEmail = (pUser?.email || p.email || '').toLowerCase();
    if (pId && seen.has(`id:${pId}`)) continue;
    if (!pId && pEmail && seen.has(`email:${pEmail}`)) continue;

    if (pId) seen.add(`id:${pId}`);
    if (pEmail) seen.add(`email:${pEmail}`);

    const normalizedRole = normalizeMeetingParticipantRole(p.role);
    const formatted = {
      userId: pId || null,
      displayName: pUser?.displayName || p.name || pEmail || 'Employee',
      email: pEmail,
      avatarUrl: pUser?.avatarUrl || '',
      jobTitle: pUser?.jobTitle || '',
      role: normalizedRole,
      roleLabel: getMeetingRoleLabel(normalizedRole),
      inviteStatus: p.inviteStatus || (pId ? 'added' : 'pending_email'),
      addedAt: p.addedAt || null,
      isRegistered: Boolean(pId),
    };

    if (normalizedRole === MEETING_ROLES.ORGANIZER) {
      organizers.push(formatted);
    } else {
      members.push(formatted);
    }
  }

  return {
    admin: adminObj,
    organizers,
    members,
    totalCount: (adminObj ? 1 : 0) + organizers.length + members.length,
  };
}

function userCanAccessMeeting(user, meeting) {
  return Boolean(getEffectiveMeetingRole(user, meeting));
}

function userCanManageMeeting(user, meeting) {
  const role = getEffectiveMeetingRole(user, meeting);
  return role === MEETING_ROLES.ADMIN || role === MEETING_ROLES.ORGANIZER;
}

function userIsMeetingAdmin(user, meeting) {
  return getEffectiveMeetingRole(user, meeting) === MEETING_ROLES.ADMIN;
}

module.exports = {
  ApiError,
  asyncHandler,
  formatTimestamp,
  getSpeakerColor,
  buildSpeakersSummary,
  parsePagination,
  escapeRegex,
  isValidEmail,
  sanitizeText,
  safeUnlink,
  safeRmDir,
  normalizeEmailList,
  MEETING_ROLES,
  getDocId,
  getMeetingAdminId,
  getMeetingAdminRef,
  normalizeMeetingParticipantRole,
  getMeetingRoleLabel,
  getMeetingMemberEntry,
  getUserMeetingRole,
  getEffectiveMeetingRole,
  getMeetingPermissions,
  groupMeetingParticipants,
  userCanAccessMeeting,
  userCanManageMeeting,
  userIsMeetingAdmin,
  generateMeetingCode,
  computeParticipantCount,
  SPEAKER_COLORS,
};
