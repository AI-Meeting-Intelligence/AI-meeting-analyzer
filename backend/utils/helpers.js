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

function computeParticipantCount(meeting) {
  if (!meeting) return 0;
  const orgId = meeting.organizer && meeting.organizer._id ? String(meeting.organizer._id) : meeting.organizer ? String(meeting.organizer) : '';
  const orgEmail = meeting.organizer && meeting.organizer.email ? meeting.organizer.email.toLowerCase() : '';
  const seen = new Set();
  if (orgId) seen.add(`id:${orgId}`);
  else if (orgEmail) seen.add(`email:${orgEmail}`);

  for (const p of meeting.participants || []) {
    const pId = p.user && p.user._id ? String(p.user._id) : p.user ? String(p.user) : '';
    const pEmail = (p.email || (p.user && p.user.email) || '').toLowerCase();
    if (pId) {
      if (orgId && pId === orgId) continue;
      seen.add(`id:${pId}`);
    } else if (pEmail) {
      if (orgEmail && pEmail === orgEmail) continue;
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
          role: ['organizer', 'participant', 'viewer'].includes(item.role) ? item.role : 'participant',
        };
      }
      return null;
    })
    .filter(Boolean);
}

function userCanAccessMeeting(user, meeting) {
  if (!user || !meeting) return false;
  if (user.role === 'admin') return true;
  const userId = String(user._id);
  const orgId = meeting.organizer && meeting.organizer._id ? String(meeting.organizer._id) : String(meeting.organizer);
  if (orgId === userId) return true;
  return (meeting.participants || []).some((p) => {
    const pUserId = p.user && p.user._id ? String(p.user._id) : p.user ? String(p.user) : '';
    return (pUserId && pUserId === userId) || (p.email && user.email && p.email.toLowerCase() === user.email.toLowerCase());
  });
}

function userCanManageMeeting(user, meeting) {
  if (!user || !meeting) return false;
  if (user.role === 'admin') return true;
  const userId = String(user._id);
  const orgId = meeting.organizer && meeting.organizer._id ? String(meeting.organizer._id) : String(meeting.organizer);
  return orgId === userId;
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
  userCanAccessMeeting,
  userCanManageMeeting,
  generateMeetingCode,
  computeParticipantCount,
  SPEAKER_COLORS,
};
