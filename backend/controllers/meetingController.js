const mongoose = require('mongoose');
const Meeting = require('../models/Meeting');
const Recording = require('../models/Recording');
const Transcript = require('../models/Transcript');
const Summary = require('../models/Summary');
const ActionItem = require('../models/ActionItem');
const Comment = require('../models/Comment');
const ChatConversation = require('../models/ChatConversation');
const User = require('../models/User');
const {
  ApiError,
  asyncHandler,
  parsePagination,
  escapeRegex,
  sanitizeText,
  normalizeEmailList,
  MEETING_ROLES,
  getDocId,
  getMeetingAdminId,
  normalizeMeetingParticipantRole,
  getMeetingRoleLabel,
  getEffectiveMeetingRole,
  getMeetingPermissions,
  groupMeetingParticipants,
  userCanAccessMeeting,
  userCanManageMeeting,
  userIsMeetingAdmin,
  generateMeetingCode,
  computeParticipantCount,
  safeUnlink,
} = require('../utils/helpers');
const { uploadMediaToCloudinary, deleteMediaFromCloudinary } = require('../services/cloudinaryService');
const { probeMedia } = require('../services/mediaService');
const { enqueueMeetingProcessing } = require('../services/queueService');
const { sendMeetingSummaryEmail } = require('../services/emailService');
const { notifyMeetingUsers } = require('../services/notificationService');
const { logActivity } = require('../services/activityService');

async function resolveParticipants(rawParticipants, organizerUser = null) {
  const normalized = normalizeEmailList(rawParticipants);
  const resolved = [];
  const seenIds = new Set();
  const seenEmails = new Set();

  const orgId = organizerUser?._id ? String(organizerUser._id) : organizerUser ? String(organizerUser) : '';
  const orgEmail = organizerUser?.email ? organizerUser.email.toLowerCase() : '';
  if (orgId) seenIds.add(orgId);
  if (orgEmail) seenEmails.add(orgEmail);

  for (const p of normalized) {
    let matchedUser = null;
    if (p.user) {
      matchedUser = await User.findById(p.user).select('_id displayName email').lean();
    } else if (p.email) {
      matchedUser = await User.findOne({ email: p.email.toLowerCase() }).select('_id displayName email').lean();
    }

    const userId = matchedUser ? String(matchedUser._id) : '';
    const email = (matchedUser ? matchedUser.email : p.email || '').toLowerCase();
    const name = matchedUser ? matchedUser.displayName : p.name || p.email || '';

    // Prevent duplicates and never duplicate the organizer inside participants
    if (userId && seenIds.has(userId)) continue;
    if (email && seenEmails.has(email)) continue;
    if (!userId && !email && !name) continue;

    if (userId) seenIds.add(userId);
    if (email) seenEmails.add(email);

    const safeRole = normalizeMeetingParticipantRole(p.role);

    resolved.push({
      user: matchedUser ? matchedUser._id : null,
      email,
      name,
      role: safeRole,
      assignedBy: orgId && mongoose.Types.ObjectId.isValid(orgId) ? orgId : null,
      inviteStatus: matchedUser ? 'added' : 'pending_email',
      addedAt: new Date(),
    });
  }
  return resolved;
}

// GET /api/meetings
const listMeetings = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query, 15, 100);
  const { search, status, participant, dateFrom, dateTo, tag, sortBy = 'scheduledAt', sortOrder = 'desc' } = req.query;

  const filter = { isArchived: false };

  // Access control scoping based on meeting membership (admin, organizer, or participant)
  if (req.user.role !== 'admin') {
    filter.$or = [
      { admin: req.user._id },
      { organizer: req.user._id },
      { 'participants.user': req.user._id },
      { 'participants.email': req.user.email.toLowerCase() },
    ];
  }

  if (status && status !== 'all') {
    filter.status = status;
  }

  if (tag) {
    filter.tags = { $regex: new RegExp(escapeRegex(tag), 'i') };
  }

  if (dateFrom || dateTo) {
    filter.scheduledAt = {};
    if (dateFrom) filter.scheduledAt.$gte = new Date(dateFrom);
    if (dateTo) {
      const end = new Date(dateTo);
      end.setHours(23, 59, 59, 999);
      filter.scheduledAt.$lte = end;
    }
  }

  if (participant) {
    const pRegex = new RegExp(escapeRegex(participant), 'i');
    const matchedUsers = await User.find({ $or: [{ displayName: pRegex }, { email: pRegex }] }).select('_id').lean();
    const userIds = matchedUsers.map((u) => u._id);
    const pClause = {
      $or: [
        { admin: { $in: userIds } },
        { organizer: { $in: userIds } },
        { 'participants.user': { $in: userIds } },
        { 'participants.email': pRegex },
        { 'participants.name': pRegex },
      ],
    };
    filter.$and = [...(filter.$and || []), pClause];
  }

  if (search && search.trim()) {
    const regex = new RegExp(escapeRegex(search.trim()), 'i');
    const matchingSummaries = await Summary.find({
      $or: [{ keywords: regex }, { shortSummary: regex }, { categories: regex }],
    })
      .select('meeting')
      .lean();
    const summaryMeetingIds = matchingSummaries.map((s) => s.meeting);

    const searchClause = {
      $or: [
        { meetingCode: regex },
        { title: regex },
        { description: regex },
        { tags: regex },
        ...(summaryMeetingIds.length ? [{ _id: { $in: summaryMeetingIds } }] : []),
      ],
    };
    filter.$and = [...(filter.$and || []), searchClause];
  }

  const allowedSort = ['scheduledAt', 'createdAt', 'title', 'durationSeconds', 'status'];
  const sortField = allowedSort.includes(sortBy) ? sortBy : 'scheduledAt';
  const sortDir = sortOrder === 'asc' ? 1 : -1;

  const [meetings, total] = await Promise.all([
    Meeting.find(filter)
      .populate('admin', 'displayName email role avatarUrl')
      .populate('organizer', 'displayName email role avatarUrl')
      .populate('participants.user', 'displayName email role avatarUrl')
      .populate('summary', 'shortSummary sentiment.overallLabel keywords decisions')
      .populate('recording', 'originalFilename resourceType durationSeconds status fileSizeBytes')
      .sort({ [sortField]: sortDir })
      .skip(skip)
      .limit(limit)
      .lean(),
    Meeting.countDocuments(filter),
  ]);

  // Attach action item counts efficiently
  const meetingIds = meetings.map((m) => m._id);
  const taskCounts = await ActionItem.aggregate([
    { $match: { meeting: { $in: meetingIds } } },
    { $group: { _id: '$meeting', total: { $sum: 1 }, done: { $sum: { $cond: [{ $eq: ['$status', 'done'] }, 1, 0] } } } },
  ]);
  const taskMap = new Map(taskCounts.map((tc) => [String(tc._id), tc]));

  const enriched = meetings.map((m) => {
    const tc = taskMap.get(String(m._id)) || { total: 0, done: 0 };
    const myRole = getEffectiveMeetingRole(req.user, m);
    return {
      ...m,
      myRole,
      myRoleLabel: getMeetingRoleLabel(myRole),
      actionItemCount: tc.total,
      completedActionItemCount: tc.done,
      participantCount: computeParticipantCount(m),
      hasSummary: Boolean(m.summary),
    };
  });

  res.json({
    success: true,
    meetings: enriched,
    pagination: {
      page,
      limit,
      total,
      pages: Math.max(1, Math.ceil(total / limit)),
    },
  });
});

// POST /api/meetings
const createMeeting = asyncHandler(async (req, res) => {
  const { title, description, scheduledAt, participants, tags, durationSeconds } = req.body || {};

  const cleanTitle = sanitizeText(title, 180);
  if (!cleanTitle) throw new ApiError(400, 'Meeting title is required.');

  const resolvedParticipants = await resolveParticipants(participants, req.user);

  let meeting = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      meeting = await Meeting.create({
        meetingCode: generateMeetingCode(),
        title: cleanTitle,
        description: sanitizeText(description || '', 2500),
        scheduledAt: scheduledAt ? new Date(scheduledAt) : new Date(),
        durationSeconds: Math.max(0, Number(durationSeconds) || 0),
        admin: req.user._id,
        organizer: req.user._id,
        participants: resolvedParticipants,
        tags: Array.isArray(tags) ? tags.map((t) => sanitizeText(t, 40)).filter(Boolean).slice(0, 10) : [],
        status: 'scheduled',
      });
      break;
    } catch (err) {
      if (err && err.code === 11000 && err.keyPattern?.meetingCode && attempt < 4) {
        continue;
      }
      throw err;
    }
  }

  await meeting.populate('admin', 'displayName email role avatarUrl');
  await meeting.populate('organizer', 'displayName email role avatarUrl');
  await meeting.populate('participants.user', 'displayName email role avatarUrl');

  await notifyMeetingUsers({
    meeting,
    excludeUserId: req.user._id,
    type: 'meeting_updated',
    title: 'Added to a new meeting',
    message: `${req.user.displayName} added you to "${meeting.title}" (${meeting.meetingCode}).`,
    link: `/meetings/${meeting._id}`,
  });

  await logActivity({
    userId: req.user._id,
    action: 'meeting.created',
    entityType: 'meeting',
    entityId: meeting._id,
    meetingId: meeting._id,
    details: { title: meeting.title, meetingCode: meeting.meetingCode },
    ipAddress: req.ip,
  });

  const meetingObj = meeting.toObject ? meeting.toObject() : meeting;
  res.status(201).json({
    success: true,
    meeting: {
      ...meetingObj,
      myRole: MEETING_ROLES.ADMIN,
      myRoleLabel: 'Admin',
      permissions: getMeetingPermissions(MEETING_ROLES.ADMIN),
      groupedParticipants: groupMeetingParticipants(meetingObj),
      participantCount: computeParticipantCount(meetingObj),
    },
  });
});

// GET /api/meetings/:id
const getMeetingById = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id)
    .populate('admin', 'displayName email role jobTitle avatarUrl')
    .populate('organizer', 'displayName email role jobTitle avatarUrl')
    .populate('participants.user', 'displayName email role jobTitle avatarUrl')
    .populate('recording')
    .populate('summary')
    .populate({
      path: 'transcript',
      select: '-versions.segmentsSnapshot -versions.fullTextSnapshot',
      populate: { path: 'lastEditedBy', select: 'displayName email' },
    })
    .lean();

  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  const myRole = getEffectiveMeetingRole(req.user, meeting);
  if (!myRole) {
    throw new ApiError(403, 'You do not have access to this meeting.');
  }
  const permissions = getMeetingPermissions(myRole);

  // Safely backfill a readable Meeting ID if an older record does not have one yet
  if (!meeting.meetingCode) {
    const newCode = generateMeetingCode();
    try {
      await Meeting.updateOne(
        {
          _id: meeting._id,
          $or: [{ meetingCode: { $exists: false } }, { meetingCode: null }, { meetingCode: '' }],
        },
        { $set: { meetingCode: newCode } }
      );
      meeting.meetingCode = newCode;
    } catch {
      // Non-fatal; backfill script can assign later if rare collision occurs
    }
  }

  const [actionItems, commentCount] = await Promise.all([
    ActionItem.find({ meeting: meeting._id })
      .populate('assignee', 'displayName email avatarUrl')
      .sort({ createdAt: 1 })
      .lean(),
    Comment.countDocuments({ meeting: meeting._id, isDeleted: false }),
  ]);

  res.json({
    success: true,
    meeting: {
      ...meeting,
      actionItems,
      commentCount,
      participantCount: computeParticipantCount(meeting),
      groupedParticipants: groupMeetingParticipants(meeting),
      myRole,
      myRoleLabel: getMeetingRoleLabel(myRole),
      permissions,
      canManage: permissions.canManageRecording,
      canManageParticipants: permissions.canManageParticipants,
      canEditMeeting: permissions.canEditMeeting,
      canDeleteMeeting: permissions.canDeleteMeeting,
      canArchiveMeeting: permissions.canArchiveMeeting,
      canDeleteRecording: permissions.canDeleteRecording,
      canTransferOwnership: permissions.canTransferOwnership,
    },
  });
});

// PUT /api/meetings/:id - Meeting Admin only
const updateMeeting = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id);
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userIsMeetingAdmin(req.user, meeting)) {
    throw new ApiError(403, 'Only the meeting Admin can edit meeting details or settings.', 'MEETING_ADMIN_REQUIRED');
  }

  const { title, description, scheduledAt, tags, status } = req.body || {};
  if (title !== undefined) {
    const cleanTitle = sanitizeText(title, 180);
    if (!cleanTitle) throw new ApiError(400, 'Meeting title cannot be empty.');
    meeting.title = cleanTitle;
  }
  if (description !== undefined) meeting.description = sanitizeText(description, 2500);
  if (scheduledAt !== undefined) meeting.scheduledAt = new Date(scheduledAt);
  // Participants and Admin ownership must go through dedicated validated endpoints
  if (Array.isArray(tags)) {
    meeting.tags = tags.map((t) => sanitizeText(t, 40)).filter(Boolean).slice(0, 10);
  }
  if (status && ['scheduled', 'uploaded', 'queued', 'transcribing', 'analyzing', 'completed', 'failed'].includes(status)) {
    meeting.status = status;
  }

  await meeting.save();
  await meeting.populate('admin', 'displayName email role avatarUrl');
  await meeting.populate('organizer', 'displayName email role avatarUrl');
  await meeting.populate('participants.user', 'displayName email role avatarUrl');

  await notifyMeetingUsers({
    meeting,
    excludeUserId: req.user._id,
    type: 'meeting_updated',
    title: 'Meeting updated',
    message: `"${meeting.title}" details were updated by ${req.user.displayName}.`,
    link: `/meetings/${meeting._id}`,
  });

  await logActivity({
    userId: req.user._id,
    action: 'meeting.updated',
    entityType: 'meeting',
    entityId: meeting._id,
    meetingId: meeting._id,
    ipAddress: req.ip,
  });

  res.json({ success: true, meeting });
});

// POST /api/meetings/:id/archive - Archive or unarchive meeting (Meeting Admin only)
const archiveMeeting = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id);
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userIsMeetingAdmin(req.user, meeting)) {
    throw new ApiError(403, 'Only the meeting Admin can archive or end this meeting.', 'MEETING_ADMIN_REQUIRED');
  }

  const archived = req.body?.archived !== false;
  meeting.isArchived = archived;
  meeting.archivedAt = archived ? new Date() : null;
  if (archived && !meeting.endedAt) {
    meeting.endedAt = new Date();
  }
  await meeting.save();

  await logActivity({
    userId: req.user._id,
    action: archived ? 'meeting.archived' : 'meeting.unarchived',
    entityType: 'meeting',
    entityId: meeting._id,
    meetingId: meeting._id,
    ipAddress: req.ip,
  });

  res.json({
    success: true,
    message: archived ? 'Meeting archived.' : 'Meeting restored from archive.',
    isArchived: meeting.isArchived,
    archivedAt: meeting.archivedAt,
  });
});

// DELETE /api/meetings/:id - Meeting Admin only
const deleteMeeting = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id);
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userIsMeetingAdmin(req.user, meeting)) {
    throw new ApiError(403, 'Only the meeting Admin can delete this meeting.', 'MEETING_ADMIN_REQUIRED');
  }

  const recording = await Recording.findOne({ meeting: meeting._id });
  if (recording?.cloudinaryPublicId) {
    await deleteMediaFromCloudinary(recording.cloudinaryPublicId);
  }

  await Promise.all([
    Recording.deleteMany({ meeting: meeting._id }),
    Transcript.deleteMany({ meeting: meeting._id }),
    Summary.deleteMany({ meeting: meeting._id }),
    ActionItem.deleteMany({ meeting: meeting._id }),
    Comment.deleteMany({ meeting: meeting._id }),
    ChatConversation.deleteMany({ meeting: meeting._id }),
    Meeting.findByIdAndDelete(meeting._id),
  ]);

  await logActivity({
    userId: req.user._id,
    action: 'meeting.deleted',
    entityType: 'meeting',
    entityId: meeting._id,
    details: { title: meeting.title },
    ipAddress: req.ip,
  });

  res.json({ success: true, message: 'Meeting and associated data deleted successfully.' });
});

// POST /api/meetings/:id/recording
const uploadRecording = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id);
  if (!meeting) {
    if (req.file) safeUnlink(req.file.path);
    throw new ApiError(404, 'Meeting not found.');
  }
  if (!userCanManageMeeting(req.user, meeting)) {
    if (req.file) safeUnlink(req.file.path);
    throw new ApiError(403, 'Only the meeting organizer or an admin can upload recordings.');
  }
  if (!req.file) {
    throw new ApiError(400, 'Please select an audio or video file to upload.');
  }

  if (['queued', 'transcribing', 'analyzing'].includes(meeting.status)) {
    safeUnlink(req.file.path);
    throw new ApiError(
      409,
      `Meeting is currently ${meeting.status}. Wait for processing to finish before replacing the recording.`,
      'PROCESSING_IN_PROGRESS'
    );
  }

  const localPath = req.file.path;
  try {
    let probedDuration = 0;
    try {
      const probe = await probeMedia(localPath);
      if (probe && probe.hasAudio === false) {
        throw new ApiError(
          400,
          'The selected file does not contain an audio stream. Please upload a valid audio or video file (for example, MP3, WAV, or M4A).',
          'NO_AUDIO_STREAM'
        );
      }
      probedDuration = probe?.durationSeconds || 0;
    } catch (probeErr) {
      if (probeErr instanceof ApiError) throw probeErr;
      // Fallback to Cloudinary duration if ffprobe cannot inspect this format locally
    }

    const uploaded = await uploadMediaToCloudinary(localPath, {
      meetingId: meeting._id,
      originalFilename: req.file.originalname,
      mimeType: req.file.mimetype,
    });

    // Track previous Cloudinary asset so we only delete it after DB update succeeds
    const existing = await Recording.findOne({ meeting: meeting._id });
    const previousPublicId = existing?.cloudinaryPublicId || null;

    const durationSeconds = uploaded.durationSeconds || probedDuration || 0;

    const recording = await Recording.findOneAndUpdate(
      { meeting: meeting._id },
      {
        $set: {
          uploadedBy: req.user._id,
          originalFilename: req.file.originalname,
          mimeType: req.file.mimetype,
          resourceType: uploaded.resourceType,
          fileSizeBytes: uploaded.bytes || req.file.size,
          durationSeconds,
          cloudinaryPublicId: uploaded.publicId,
          cloudinaryUrl: uploaded.url,
          cloudinarySecureUrl: uploaded.secureUrl,
          cloudinaryFormat: uploaded.format,
          storageProvider: 'cloudinary',
          status: 'uploaded',
          audioExtracted: false,
          waveformPeaks: [],
        },
      },
      { upsert: true, new: true }
    );

    meeting.recording = recording._id;
    meeting.durationSeconds = durationSeconds;
    meeting.waveformPeaks = [];
    meeting.status = 'uploaded';
    meeting.processingProgress = 10;
    meeting.processingMessage = existing
      ? 'Replacement recording uploaded. Ready to transcribe and analyze.'
      : 'Recording uploaded. Ready to transcribe and analyze.';
    meeting.processingError = '';
    await meeting.save();

    if (previousPublicId && previousPublicId !== uploaded.publicId) {
      await deleteMediaFromCloudinary(previousPublicId);
    }

    await logActivity({
      userId: req.user._id,
      action: existing ? 'recording.replaced' : 'recording.uploaded',
      entityType: 'recording',
      entityId: recording._id,
      meetingId: meeting._id,
      details: {
        filename: recording.originalFilename,
        size: recording.fileSizeBytes,
        durationSeconds,
        replaced: Boolean(existing),
      },
      ipAddress: req.ip,
    });

    await notifyMeetingUsers({
      meeting,
      excludeUserId: req.user._id,
      type: 'meeting_updated',
      title: existing ? 'Recording replaced' : 'Recording uploaded',
      message: `${req.user.displayName} ${existing ? 'replaced the recording with' : 'uploaded'} "${recording.originalFilename}" for "${meeting.title}".`,
      link: `/meetings/${meeting._id}`,
    });

    const autoProcess = req.body?.autoProcess === 'true' || req.body?.autoProcess === true;
    let queueResult = null;
    if (autoProcess) {
      meeting.status = 'queued';
      meeting.processingProgress = 12;
      meeting.processingMessage = 'Queued for transcription and AI analysis...';
      await meeting.save();
      queueResult = await enqueueMeetingProcessing({
        meetingId: String(meeting._id),
        triggeredByUserId: String(req.user._id),
        minSpeakers: Number(req.body?.minSpeakers) || 2,
        maxSpeakers: Number(req.body?.maxSpeakers) || 6,
        languageCode: req.body?.languageCode,
      });
    }

    res.status(201).json({
      success: true,
      replaced: Boolean(existing),
      recording,
      meetingStatus: meeting.status,
      queueResult,
    });
  } finally {
    safeUnlink(localPath);
  }
});

// POST /api/meetings/:id/process
const startProcessing = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id);
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userCanManageMeeting(req.user, meeting)) {
    throw new ApiError(403, 'Only the meeting organizer or an admin can run AI processing.');
  }

  const recording = await Recording.findOne({ meeting: meeting._id });
  if (!recording) {
    throw new ApiError(400, 'Upload an audio or video recording before starting analysis.');
  }

  if (['queued', 'transcribing', 'analyzing'].includes(meeting.status)) {
    return res.status(409).json({
      success: false,
      message: `Meeting is already ${meeting.status}. Please wait for the current run to finish.`,
    });
  }

  if (
    meeting.status === 'failed' &&
    recording.status === 'failed' &&
    /does not contain an audio stream/i.test(meeting.processingError || '')
  ) {
    throw new ApiError(
      400,
      'The current recording does not contain an audio stream and cannot be retried. Please replace it with a valid MP3, WAV, or M4A recording.',
      'NO_AUDIO_STREAM'
    );
  }

  meeting.status = 'queued';
  meeting.processingProgress = 12;
  meeting.processingMessage = 'Queued for transcription and AI analysis...';
  meeting.processingError = '';
  await meeting.save();

  const queueResult = await enqueueMeetingProcessing({
    meetingId: String(meeting._id),
    triggeredByUserId: String(req.user._id),
    minSpeakers: Math.max(1, Math.min(10, Number(req.body?.minSpeakers) || 2)),
    maxSpeakers: Math.max(1, Math.min(10, Number(req.body?.maxSpeakers) || 6)),
    languageCode: req.body?.languageCode,
  });

  res.status(202).json({
    success: true,
    message: 'Meeting analysis queued.',
    status: 'queued',
    queueResult,
  });
});

// DELETE /api/meetings/:id/recording - Meeting Admin only
const deleteRecording = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id);
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userIsMeetingAdmin(req.user, meeting)) {
    throw new ApiError(403, 'Only the meeting Admin can delete recordings.', 'MEETING_ADMIN_REQUIRED');
  }
  if (['queued', 'transcribing', 'analyzing'].includes(meeting.status)) {
    throw new ApiError(409, 'Cannot delete the recording while processing is in progress.', 'PROCESSING_IN_PROGRESS');
  }

  const recording = await Recording.findOne({ meeting: meeting._id });
  if (!recording) {
    throw new ApiError(404, 'No recording found for this meeting.');
  }

  if (recording.cloudinaryPublicId) {
    await deleteMediaFromCloudinary(recording.cloudinaryPublicId);
  }
  await Recording.deleteOne({ _id: recording._id });

  meeting.recording = null;
  meeting.durationSeconds = 0;
  meeting.waveformPeaks = [];
  if (['uploaded', 'failed'].includes(meeting.status)) {
    meeting.status = 'scheduled';
  }
  meeting.processingProgress = 0;
  meeting.processingMessage = '';
  meeting.processingError = '';
  await meeting.save();

  await logActivity({
    userId: req.user._id,
    action: 'recording.deleted',
    entityType: 'recording',
    entityId: recording._id,
    meetingId: meeting._id,
    ipAddress: req.ip,
  });

  res.json({ success: true, message: 'Recording deleted successfully.' });
});

// GET /api/meetings/:id/status
const getProcessingStatus = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id)
    .select('status processingProgress processingMessage processingError retryCount lastProcessedAt admin organizer participants')
    .lean();
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userCanAccessMeeting(req.user, meeting)) {
    throw new ApiError(403, 'You do not have access to this meeting.');
  }

  res.json({
    success: true,
    status: meeting.status,
    processingProgress: meeting.processingProgress,
    processingMessage: meeting.processingMessage,
    processingError: meeting.processingError,
    retryCount: meeting.retryCount,
    lastProcessedAt: meeting.lastProcessedAt,
  });
});

// POST /api/meetings/:id/send-summary-email
const emailMeetingSummary = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id)
    .populate('organizer', 'displayName email')
    .populate('participants.user', 'displayName email');
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userCanAccessMeeting(req.user, meeting)) {
    throw new ApiError(403, 'You do not have access to this meeting.');
  }

  const summary = await Summary.findOne({ meeting: meeting._id }).lean();
  if (!summary) {
    throw new ApiError(400, 'No summary is available yet for this meeting.');
  }

  const actionItems = await ActionItem.find({ meeting: meeting._id }).lean();
  const customRecipients = Array.isArray(req.body?.recipients)
    ? req.body.recipients
    : typeof req.body?.recipients === 'string'
    ? req.body.recipients.split(',').map((s) => s.trim()).filter(Boolean)
    : [];

  const recipients = customRecipients.length
    ? customRecipients
    : [
        meeting.organizer?.email,
        ...(meeting.participants || []).map((p) => p.email || p.user?.email),
      ].filter(Boolean);

  const result = await sendMeetingSummaryEmail({
    recipients,
    meeting,
    summary,
    actionItems,
  });

  if (!result.sent) {
    throw new ApiError(503, result.reason || 'Email service could not send the summary.');
  }

  meeting.summaryEmailSentAt = new Date();
  await meeting.save();

  res.json({ success: true, message: `Summary emailed to ${result.recipients.length} recipient(s).`, recipients: result.recipients });
});

// POST /api/meetings/:id/participants - Add an existing registered user directly (Meeting Admin only)
const addParticipant = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id).populate('organizer', 'displayName email role avatarUrl');
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userIsMeetingAdmin(req.user, meeting)) {
    throw new ApiError(403, 'Only the meeting Admin can add participants.', 'MEETING_ADMIN_REQUIRED');
  }

  const { userId, email, role } = req.body || {};
  if (!userId && (!email || !String(email).trim())) {
    throw new ApiError(400, 'Select a registered user (userId or email) to add as a participant.');
  }

  if (role === MEETING_ROLES.ADMIN) {
    throw new ApiError(
      400,
      'You cannot assign the Admin role through participant management. Use ownership transfer instead.',
      'CANNOT_ASSIGN_ADMIN'
    );
  }
  if (role !== undefined && role !== '' && !['organizer', 'member', 'participant', 'viewer'].includes(role)) {
    throw new ApiError(400, 'Invalid meeting role. Choose either Organizer or Team Member (Employee).', 'INVALID_MEETING_ROLE');
  }

  let targetUser = null;
  if (userId) {
    targetUser = await User.findOne({ _id: userId, isActive: true }).select('_id displayName email role jobTitle avatarUrl').lean();
  } else {
    targetUser = await User.findOne({ email: String(email).trim().toLowerCase(), isActive: true })
      .select('_id displayName email role jobTitle avatarUrl')
      .lean();
  }

  if (!targetUser) {
    throw new ApiError(
      404,
      'No registered workspace user found with that email or ID. External email invitations are postponed until SMTP is configured.',
      'USER_NOT_REGISTERED'
    );
  }

  const adminId = getMeetingAdminId(meeting);
  if (String(targetUser._id) === adminId) {
    throw new ApiError(400, 'The meeting Admin is already part of this meeting.', 'ADMIN_ALREADY_IN_MEETING');
  }

  const targetEmail = (targetUser.email || '').toLowerCase();
  const alreadyExists = (meeting.participants || []).some((p) => {
    const pId = getDocId(p.user);
    return (pId && pId === String(targetUser._id)) || (p.email && p.email.toLowerCase() === targetEmail);
  });
  if (alreadyExists) {
    throw new ApiError(409, `${targetUser.displayName} is already a participant in this meeting.`, 'DUPLICATE_PARTICIPANT');
  }

  const safeRole = normalizeMeetingParticipantRole(role);
  meeting.participants.push({
    user: targetUser._id,
    email: targetEmail,
    name: targetUser.displayName,
    role: safeRole,
    assignedBy: req.user._id,
    inviteStatus: 'added',
    addedAt: new Date(),
  });

  await meeting.save();
  await meeting.populate('participants.user', 'displayName email role jobTitle avatarUrl');

  await notifyMeetingUsers({
    meeting: {
      _id: meeting._id,
      organizer: null,
      participants: [{ user: targetUser._id }],
    },
    type: 'meeting_updated',
    title: 'Added to meeting',
    message: `${req.user.displayName} added you to "${meeting.title}" (${meeting.meetingCode || 'Briefly'}) as ${getMeetingRoleLabel(safeRole)}.`,
    link: `/meetings/${meeting._id}`,
  });

  await logActivity({
    userId: req.user._id,
    action: 'participant.added',
    entityType: 'meeting',
    entityId: meeting._id,
    meetingId: meeting._id,
    details: { participantUserId: String(targetUser._id), role: safeRole },
    ipAddress: req.ip,
  });

  res.status(201).json({
    success: true,
    message: `${targetUser.displayName} added to this meeting as ${getMeetingRoleLabel(safeRole)}.`,
    participants: meeting.participants,
    groupedParticipants: groupMeetingParticipants(meeting),
    participantCount: computeParticipantCount(meeting),
  });
});

// PATCH /api/meetings/:id/participants/:participantId/role - Change role between Organizer and Team Member (Meeting Admin only)
const updateParticipantRole = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id).populate('organizer', 'displayName email role avatarUrl');
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userIsMeetingAdmin(req.user, meeting)) {
    throw new ApiError(403, 'Only the meeting Admin can change participant roles.', 'MEETING_ADMIN_REQUIRED');
  }

  const { role } = req.body || {};
  if (role === MEETING_ROLES.ADMIN) {
    throw new ApiError(
      400,
      'You cannot assign the Admin role through participant management. Use ownership transfer instead.',
      'CANNOT_ASSIGN_ADMIN'
    );
  }
  if (!['organizer', 'member'].includes(role)) {
    throw new ApiError(400, 'Role must be either "organizer" or "member".', 'INVALID_MEETING_ROLE');
  }

  const target = decodeURIComponent(String(req.params.participantId || '')).trim();
  const targetLower = target.toLowerCase();
  const adminId = getMeetingAdminId(meeting);
  if (target === adminId) {
    throw new ApiError(400, 'Cannot modify the meeting Admin role directly. Use ownership transfer instead.', 'CANNOT_MODIFY_ADMIN_ROLE');
  }

  const participant = (meeting.participants || []).find((p) => {
    const pId = getDocId(p.user);
    const pEmail = (p.email || '').toLowerCase();
    return (pId && pId === target) || (pEmail && pEmail === targetLower);
  });

  if (!participant) {
    throw new ApiError(404, 'Participant not found in this meeting.', 'PARTICIPANT_NOT_FOUND');
  }

  participant.role = role;
  participant.assignedBy = req.user._id;
  await meeting.save();
  await meeting.populate('participants.user', 'displayName email role jobTitle avatarUrl');

  if (participant.user) {
    await notifyMeetingUsers({
      meeting: {
        _id: meeting._id,
        organizer: null,
        participants: [{ user: participant.user }],
      },
      type: 'meeting_updated',
      title: 'Meeting role updated',
      message: `Your role in "${meeting.title}" was updated to ${getMeetingRoleLabel(role)}.`,
      link: `/meetings/${meeting._id}`,
    });
  }

  await logActivity({
    userId: req.user._id,
    action: 'participant.role_updated',
    entityType: 'meeting',
    entityId: meeting._id,
    meetingId: meeting._id,
    details: { participantUserId: getDocId(participant.user), role },
    ipAddress: req.ip,
  });

  res.json({
    success: true,
    message: `Participant role updated to ${getMeetingRoleLabel(role)}.`,
    participants: meeting.participants,
    groupedParticipants: groupMeetingParticipants(meeting),
    participantCount: computeParticipantCount(meeting),
  });
});

// DELETE /api/meetings/:id/participants/:participantId - Remove a participant (Meeting Admin only)
const removeParticipant = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id).populate('organizer', 'displayName email role avatarUrl');
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userIsMeetingAdmin(req.user, meeting)) {
    throw new ApiError(403, 'Only the meeting Admin can remove participants.', 'MEETING_ADMIN_REQUIRED');
  }

  const target = decodeURIComponent(String(req.params.participantId || '')).trim();
  const targetLower = target.toLowerCase();
  const adminId = getMeetingAdminId(meeting);
  if (target === adminId) {
    throw new ApiError(
      400,
      'Cannot remove the only meeting Admin. Transfer ownership to another participant first.',
      'CANNOT_REMOVE_ONLY_ADMIN'
    );
  }

  const existingIndex = (meeting.participants || []).findIndex((p) => {
    const pId = getDocId(p.user);
    const pEmail = (p.email || '').toLowerCase();
    return (pId && pId === target) || (pEmail && pEmail === targetLower);
  });

  if (existingIndex === -1) {
    throw new ApiError(404, 'Participant not found in this meeting.', 'PARTICIPANT_NOT_FOUND');
  }

  const [removed] = meeting.participants.splice(existingIndex, 1);
  await meeting.save();
  await meeting.populate('participants.user', 'displayName email role jobTitle avatarUrl');

  if (removed.user) {
    await notifyMeetingUsers({
      meeting: {
        _id: meeting._id,
        organizer: null,
        participants: [{ user: removed.user }],
      },
      type: 'meeting_updated',
      title: 'Removed from meeting',
      message: `You were removed from "${meeting.title}" (${meeting.meetingCode || 'Briefly'}).`,
      link: '/meetings',
    });
  }

  await logActivity({
    userId: req.user._id,
    action: 'participant.removed',
    entityType: 'meeting',
    entityId: meeting._id,
    meetingId: meeting._id,
    details: { removedEmail: removed.email || '', removedUserId: removed.user ? String(removed.user) : '' },
    ipAddress: req.ip,
  });

  res.json({
    success: true,
    message: 'Participant removed from meeting.',
    participants: meeting.participants,
    groupedParticipants: groupMeetingParticipants(meeting),
    participantCount: computeParticipantCount(meeting),
  });
});

// POST /api/meetings/:id/transfer-ownership - Explicit Admin ownership transfer (Meeting Admin only)
const transferMeetingOwnership = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id).populate('organizer', 'displayName email role avatarUrl');
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userIsMeetingAdmin(req.user, meeting)) {
    throw new ApiError(403, 'Only the current meeting Admin can transfer ownership.', 'MEETING_ADMIN_REQUIRED');
  }

  const { newAdminUserId } = req.body || {};
  if (!newAdminUserId) {
    throw new ApiError(400, 'Please select a new meeting Admin user.');
  }

  const currentAdminId = getMeetingAdminId(meeting);
  if (String(newAdminUserId) === currentAdminId) {
    throw new ApiError(400, 'This user is already the Admin of this meeting.', 'ALREADY_ADMIN');
  }

  const targetUser = await User.findOne({ _id: newAdminUserId, isActive: true })
    .select('_id displayName email role jobTitle avatarUrl')
    .lean();
  if (!targetUser) {
    throw new ApiError(404, 'Target user not found or account is inactive.', 'USER_NOT_FOUND');
  }

  const previousAdminUser = await User.findById(currentAdminId)
    .select('_id displayName email role jobTitle avatarUrl')
    .lean();

  // Remove new Admin from participants list so there is zero duplication
  meeting.participants = (meeting.participants || []).filter((p) => {
    const pId = getDocId(p.user);
    const pEmail = (p.email || '').toLowerCase();
    return pId !== String(targetUser._id) && pEmail !== (targetUser.email || '').toLowerCase();
  });

  // Assign new Admin (keep legacy organizer field aligned with meeting Admin)
  meeting.admin = targetUser._id;
  meeting.organizer = targetUser._id;

  // Keep the previous Admin in the meeting as an Organizer so ownership transfer is safe and reversible
  if (previousAdminUser && String(previousAdminUser._id) !== String(targetUser._id)) {
    meeting.participants.push({
      user: previousAdminUser._id,
      email: (previousAdminUser.email || '').toLowerCase(),
      name: previousAdminUser.displayName,
      role: MEETING_ROLES.ORGANIZER,
      assignedBy: targetUser._id,
      inviteStatus: 'added',
      addedAt: new Date(),
    });
  }

  await meeting.save();
  await meeting.populate('admin', 'displayName email role jobTitle avatarUrl');
  await meeting.populate('organizer', 'displayName email role jobTitle avatarUrl');
  await meeting.populate('participants.user', 'displayName email role jobTitle avatarUrl');

  await notifyMeetingUsers({
    meeting: {
      _id: meeting._id,
      organizer: null,
      participants: [{ user: targetUser._id }],
    },
    type: 'meeting_updated',
    title: 'Meeting ownership transferred',
    message: `${req.user.displayName} transferred Admin ownership of "${meeting.title}" to you.`,
    link: `/meetings/${meeting._id}`,
  });

  await logActivity({
    userId: req.user._id,
    action: 'meeting.ownership_transferred',
    entityType: 'meeting',
    entityId: meeting._id,
    meetingId: meeting._id,
    details: { previousAdminId: currentAdminId, newAdminId: String(targetUser._id) },
    ipAddress: req.ip,
  });

  const newMyRole = getEffectiveMeetingRole(req.user, meeting);
  res.json({
    success: true,
    message: `Meeting ownership transferred to ${targetUser.displayName}.`,
    admin: meeting.admin,
    organizer: meeting.organizer,
    participants: meeting.participants,
    groupedParticipants: groupMeetingParticipants(meeting),
    participantCount: computeParticipantCount(meeting),
    myRole: newMyRole,
    myRoleLabel: getMeetingRoleLabel(newMyRole),
    permissions: getMeetingPermissions(newMyRole),
  });
});

module.exports = {
  listMeetings,
  createMeeting,
  getMeetingById,
  updateMeeting,
  archiveMeeting,
  deleteMeeting,
  addParticipant,
  updateParticipantRole,
  removeParticipant,
  transferMeetingOwnership,
  uploadRecording,
  deleteRecording,
  startProcessing,
  getProcessingStatus,
  emailMeetingSummary,
};
