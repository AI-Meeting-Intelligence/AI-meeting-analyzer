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
  userCanAccessMeeting,
  userCanManageMeeting,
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

    const safeRole = p.role === 'viewer' ? 'viewer' : 'participant';

    resolved.push({
      user: matchedUser ? matchedUser._id : null,
      email,
      name,
      role: safeRole,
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

  // Access control scoping
  if (req.user.role !== 'admin') {
    filter.$or = [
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
    return {
      ...m,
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

  await meeting.populate('organizer', 'displayName email role');
  await meeting.populate('participants.user', 'displayName email role');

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
      participantCount: computeParticipantCount(meetingObj),
    },
  });
});

// GET /api/meetings/:id
const getMeetingById = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id)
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
  if (!userCanAccessMeeting(req.user, meeting)) {
    throw new ApiError(403, 'You do not have access to this meeting.');
  }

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
      canManage: userCanManageMeeting(req.user, meeting),
    },
  });
});

// PUT /api/meetings/:id
const updateMeeting = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id);
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userCanManageMeeting(req.user, meeting)) {
    throw new ApiError(403, 'Only the meeting organizer or an admin can edit this meeting.');
  }

  const { title, description, scheduledAt, participants, tags, status } = req.body || {};
  if (title !== undefined) {
    const cleanTitle = sanitizeText(title, 180);
    if (!cleanTitle) throw new ApiError(400, 'Meeting title cannot be empty.');
    meeting.title = cleanTitle;
  }
  if (description !== undefined) meeting.description = sanitizeText(description, 2500);
  if (scheduledAt !== undefined) meeting.scheduledAt = new Date(scheduledAt);
  if (participants !== undefined) {
    meeting.participants = await resolveParticipants(participants, meeting.organizer);
  }
  if (Array.isArray(tags)) {
    meeting.tags = tags.map((t) => sanitizeText(t, 40)).filter(Boolean).slice(0, 10);
  }
  if (status && ['scheduled', 'uploaded', 'queued', 'transcribing', 'analyzing', 'completed', 'failed'].includes(status)) {
    meeting.status = status;
  }

  await meeting.save();
  await meeting.populate('organizer', 'displayName email role');
  await meeting.populate('participants.user', 'displayName email role');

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

// DELETE /api/meetings/:id
const deleteMeeting = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id);
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userCanManageMeeting(req.user, meeting)) {
    throw new ApiError(403, 'Only the meeting organizer or an admin can delete this meeting.');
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

// GET /api/meetings/:id/status
const getProcessingStatus = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id)
    .select('status processingProgress processingMessage processingError retryCount lastProcessedAt organizer participants')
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

// POST /api/meetings/:id/participants - Add an existing registered user directly
const addParticipant = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id).populate('organizer', 'displayName email role');
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userCanManageMeeting(req.user, meeting)) {
    throw new ApiError(403, 'Only the meeting organizer or an admin can add participants.');
  }

  const { userId, email, role } = req.body || {};
  if (!userId && (!email || !String(email).trim())) {
    throw new ApiError(400, 'Select a registered user (userId or email) to add as a participant.');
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

  const orgId = meeting.organizer?._id ? String(meeting.organizer._id) : String(meeting.organizer);
  if (String(targetUser._id) === orgId) {
    throw new ApiError(400, 'The meeting organizer is already part of this meeting.', 'ORGANIZER_ALREADY_IN_MEETING');
  }

  const targetEmail = (targetUser.email || '').toLowerCase();
  const alreadyExists = (meeting.participants || []).some((p) => {
    const pId = p.user?._id ? String(p.user._id) : p.user ? String(p.user) : '';
    return (pId && pId === String(targetUser._id)) || (p.email && p.email.toLowerCase() === targetEmail);
  });
  if (alreadyExists) {
    throw new ApiError(409, `${targetUser.displayName} is already a participant in this meeting.`, 'DUPLICATE_PARTICIPANT');
  }

  const safeRole = role === 'viewer' ? 'viewer' : 'participant';
  meeting.participants.push({
    user: targetUser._id,
    email: targetEmail,
    name: targetUser.displayName,
    role: safeRole,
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
    message: `${req.user.displayName} added you to "${meeting.title}" (${meeting.meetingCode || 'Briefly'}).`,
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
    message: `${targetUser.displayName} added to this meeting.`,
    participants: meeting.participants,
    participantCount: computeParticipantCount(meeting),
  });
});

// DELETE /api/meetings/:id/participants/:participantId - Remove a participant by user ID or email
const removeParticipant = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id).populate('organizer', 'displayName email role');
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userCanManageMeeting(req.user, meeting)) {
    throw new ApiError(403, 'Only the meeting organizer or an admin can remove participants.');
  }

  const target = decodeURIComponent(String(req.params.participantId || '')).trim();
  const targetLower = target.toLowerCase();

  const existingIndex = (meeting.participants || []).findIndex((p) => {
    const pId = p.user?._id ? String(p.user._id) : p.user ? String(p.user) : '';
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
    participantCount: computeParticipantCount(meeting),
  });
});

module.exports = {
  listMeetings,
  createMeeting,
  getMeetingById,
  updateMeeting,
  deleteMeeting,
  addParticipant,
  removeParticipant,
  uploadRecording,
  startProcessing,
  getProcessingStatus,
  emailMeetingSummary,
};
