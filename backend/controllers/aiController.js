const Meeting = require('../models/Meeting');
const Transcript = require('../models/Transcript');
const Summary = require('../models/Summary');
const ActionItem = require('../models/ActionItem');
const ChatConversation = require('../models/ChatConversation');
const { ApiError, asyncHandler, sanitizeText, userCanAccessMeeting, userCanManageMeeting } = require('../utils/helpers');
const { buildSpeakersSummary } = require('../services/speechService');
const { analyzeMeetingTranscript, answerMeetingQuestion } = require('../services/geminiService');
const { notifyMeetingUsers } = require('../services/notificationService');
const { logActivity } = require('../services/activityService');

// GET /api/meetings/:id/transcript
const getTranscript = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id).select('admin organizer participants').lean();
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userCanAccessMeeting(req.user, meeting)) throw new ApiError(403, 'Access denied.');

  const transcript = await Transcript.findOne({ meeting: req.params.id })
    .populate('lastEditedBy', 'displayName email')
    .populate('versions.editedBy', 'displayName email')
    .lean();

  if (!transcript) {
    return res.json({ success: true, transcript: null });
  }

  let segments = transcript.segments || [];
  if (req.query.speaker) {
    const speakerFilter = req.query.speaker.toLowerCase();
    segments = segments.filter(
      (s) => s.speakerLabel.toLowerCase() === speakerFilter || String(s.speakerTag) === speakerFilter
    );
  }
  if (req.query.search && req.query.search.trim()) {
    const q = req.query.search.trim().toLowerCase();
    segments = segments.filter(
      (s) => s.text.toLowerCase().includes(q) || s.speakerLabel.toLowerCase().includes(q)
    );
  }

  res.json({
    success: true,
    transcript: {
      ...transcript,
      filteredSegments: segments,
      canEdit: userCanManageMeeting(req.user, meeting),
    },
  });
});

// PUT /api/meetings/:id/transcript - Edit transcript & save version history
const updateTranscript = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id);
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userCanManageMeeting(req.user, meeting)) {
    throw new ApiError(403, 'Only the meeting organizer or an admin can edit the transcript.');
  }

  const transcript = await Transcript.findOne({ meeting: meeting._id });
  if (!transcript) throw new ApiError(404, 'Transcript not found for this meeting.');

  const { segments, speakers, changeNote } = req.body || {};
  if (!Array.isArray(segments) || segments.length === 0) {
    throw new ApiError(400, 'Segments array is required.');
  }

  // Save previous version snapshot before updating
  transcript.versions.push({
    version: transcript.version,
    editedBy: req.user._id,
    editedAt: new Date(),
    changeNote: sanitizeText(changeNote || `Saved version ${transcript.version + 1}`, 300),
    fullTextSnapshot: transcript.fullText,
    segmentsSnapshot: transcript.segments,
  });

  // Cap stored snapshots at 25 to keep document size safe
  if (transcript.versions.length > 25) {
    transcript.versions = transcript.versions.slice(-25);
  }

  const speakerLabelMap = new Map();
  if (Array.isArray(speakers)) {
    speakers.forEach((sp) => {
      if (sp.speakerTag != null && sp.displayName !== undefined) {
        speakerLabelMap.set(Number(sp.speakerTag), {
          displayName: sanitizeText(sp.displayName, 80),
          role: sanitizeText(sp.role || '', 80),
        });
      }
    });
  }

  const updatedSegments = segments.map((s, idx) => {
    const tag = Number(s.speakerTag) || 1;
    const mapped = speakerLabelMap.get(tag);
    const label = sanitizeText(mapped?.displayName || s.speakerLabel || `Speaker ${tag}`, 80);
    return {
      segmentId: s.segmentId || `seg_${idx + 1}`,
      speakerTag: tag,
      speakerLabel: label,
      text: sanitizeText(s.text || '', 5000),
      startSeconds: Math.max(0, Number(s.startSeconds) || 0),
      endSeconds: Math.max(0, Number(s.endSeconds) || 0),
      confidence: s.confidence ?? null,
    };
  });

  const computedSpeakers = buildSpeakersSummary(updatedSegments).map((sp) => {
    const prev = (transcript.speakers || []).find((p) => p.speakerTag === sp.speakerTag);
    const custom = speakerLabelMap.get(sp.speakerTag);
    return {
      ...sp,
      label: custom?.displayName || prev?.displayName || sp.label,
      displayName: custom?.displayName ?? prev?.displayName ?? '',
      role: custom?.role ?? prev?.role ?? '',
    };
  });

  transcript.segments = updatedSegments;
  transcript.speakers = computedSpeakers;
  transcript.fullText = updatedSegments.map((s) => `${s.speakerLabel}: ${s.text}`).join('\n');
  transcript.wordCount = updatedSegments.reduce((acc, s) => acc + s.text.split(/\s+/).filter(Boolean).length, 0);
  transcript.version += 1;
  transcript.lastEditedBy = req.user._id;
  transcript.isEdited = true;

  await transcript.save();
  await transcript.populate('lastEditedBy', 'displayName email');

  await logActivity({
    userId: req.user._id,
    action: 'transcript.edited',
    entityType: 'transcript',
    entityId: transcript._id,
    meetingId: meeting._id,
    details: { version: transcript.version, changeNote: sanitizeText(changeNote || '', 120) },
    ipAddress: req.ip,
  });

  res.json({ success: true, message: `Transcript saved (v${transcript.version}).`, transcript });
});

// POST /api/meetings/:id/transcript/restore/:version - Restore a previous version
const restoreTranscriptVersion = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id);
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userCanManageMeeting(req.user, meeting)) {
    throw new ApiError(403, 'Only the meeting organizer or an admin can restore transcript versions.');
  }

  const transcript = await Transcript.findOne({ meeting: meeting._id });
  if (!transcript) throw new ApiError(404, 'Transcript not found.');

  const targetVersion = Number(req.params.version);
  const snapshot = transcript.versions.find((v) => v.version === targetVersion);
  if (!snapshot) throw new ApiError(404, `Version ${targetVersion} not found.`);

  transcript.versions.push({
    version: transcript.version,
    editedBy: req.user._id,
    editedAt: new Date(),
    changeNote: `Before restoring v${targetVersion}`,
    fullTextSnapshot: transcript.fullText,
    segmentsSnapshot: transcript.segments,
  });

  transcript.segments = snapshot.segmentsSnapshot;
  transcript.fullText = snapshot.fullTextSnapshot;
  transcript.speakers = buildSpeakersSummary(snapshot.segmentsSnapshot);
  transcript.wordCount = snapshot.segmentsSnapshot.reduce((acc, s) => acc + s.text.split(/\s+/).filter(Boolean).length, 0);
  transcript.version += 1;
  transcript.lastEditedBy = req.user._id;
  transcript.isEdited = true;
  await transcript.save();

  res.json({ success: true, message: `Restored version ${targetVersion} as v${transcript.version}.`, transcript });
});

// POST /api/meetings/:id/analyze - Re-run Gemini analysis on current transcript
const reanalyzeMeeting = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id);
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userCanManageMeeting(req.user, meeting)) {
    throw new ApiError(403, 'Only the meeting organizer or an admin can re-run AI analysis.');
  }

  const transcript = await Transcript.findOne({ meeting: meeting._id });
  if (!transcript || (!transcript.segments?.length && !transcript.fullText?.trim())) {
    throw new ApiError(400, 'A transcript is required before running AI analysis.');
  }

  const analysis = await analyzeMeetingTranscript({
    meetingTitle: meeting.title,
    meetingDate: meeting.scheduledAt,
    segments: transcript.segments,
    fullText: transcript.fullText,
  });

  const summary = await Summary.findOneAndUpdate(
    { meeting: meeting._id },
    {
      $set: {
        shortSummary: analysis.shortSummary,
        detailedSummary: analysis.detailedSummary,
        overview: analysis.overview,
        keyPoints: analysis.keyPoints,
        conclusions: analysis.conclusions,
        decisions: analysis.decisions,
        sentiment: analysis.sentiment,
        keywords: analysis.keywords,
        topics: analysis.topics,
        categories: analysis.categories,
        aiModel: analysis.aiModel,
        generatedAt: analysis.generatedAt,
      },
    },
    { upsert: true, new: true }
  );

  meeting.summary = summary._id;
  meeting.status = 'completed';
  meeting.processingProgress = 100;
  meeting.processingMessage = 'AI analysis updated.';
  meeting.lastProcessedAt = new Date();
  await meeting.save();

  await logActivity({
    userId: req.user._id,
    action: 'summary.regenerated',
    entityType: 'summary',
    entityId: summary._id,
    meetingId: meeting._id,
    ipAddress: req.ip,
  });

  await notifyMeetingUsers({
    meeting,
    excludeUserId: req.user._id,
    type: 'summary_ready',
    title: 'Meeting analysis updated',
    message: `AI summary and insights were refreshed for "${meeting.title}".`,
    link: `/meetings/${meeting._id}`,
  });

  res.json({ success: true, summary });
});

// GET /api/meetings/:id/summary
const getSummary = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id).select('admin organizer participants').lean();
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userCanAccessMeeting(req.user, meeting)) throw new ApiError(403, 'Access denied.');

  const summary = await Summary.findOne({ meeting: req.params.id }).lean();
  res.json({ success: true, summary: summary || null });
});

// GET /api/meetings/:id/chat
const getChatHistory = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id).select('admin organizer participants').lean();
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userCanAccessMeeting(req.user, meeting)) throw new ApiError(403, 'Access denied.');

  const conversation = await ChatConversation.findOne({
    meeting: req.params.id,
    user: req.user._id,
  }).lean();

  res.json({ success: true, messages: conversation?.messages || [] });
});

// POST /api/meetings/:id/chat
const askMeetingChat = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id).select('title admin organizer participants').lean();
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userCanAccessMeeting(req.user, meeting)) {
    throw new ApiError(403, 'You are not authorized to chat about this meeting.');
  }

  const question = sanitizeText(req.body?.question || '', 1000);
  if (!question) throw new ApiError(400, 'Please enter a question about this meeting.');

  const [transcript, summary, actionItems, existingConv] = await Promise.all([
    Transcript.findOne({ meeting: meeting._id }).lean(),
    Summary.findOne({ meeting: meeting._id }).lean(),
    ActionItem.find({ meeting: meeting._id }).lean(),
    ChatConversation.findOne({ meeting: meeting._id, user: req.user._id }),
  ]);

  if (!transcript && !summary) {
    throw new ApiError(400, 'No transcript or summary is available yet for this meeting.');
  }

  const history = existingConv?.messages || [];
  const { answer, sources } = await answerMeetingQuestion({
    meetingTitle: meeting.title,
    summary,
    segments: transcript?.segments || [],
    actionItems,
    question,
    history,
  });

  const userMsg = { role: 'user', content: question, sources: [], createdAt: new Date() };
  const aiMsg = { role: 'assistant', content: answer, sources, createdAt: new Date() };

  const conv = await ChatConversation.findOneAndUpdate(
    { meeting: meeting._id, user: req.user._id },
    {
      $push: { messages: { $each: [userMsg, aiMsg] } },
      $set: { lastMessageAt: new Date() },
    },
    { upsert: true, new: true }
  );

  await logActivity({
    userId: req.user._id,
    action: 'chat.question_asked',
    entityType: 'chat',
    entityId: conv._id,
    meetingId: meeting._id,
    ipAddress: req.ip,
  });

  res.json({ success: true, userMessage: userMsg, assistantMessage: aiMsg, messages: conv.messages });
});

// DELETE /api/meetings/:id/chat
const clearChatHistory = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id).select('admin organizer participants').lean();
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userCanAccessMeeting(req.user, meeting)) throw new ApiError(403, 'Access denied.');

  await ChatConversation.deleteOne({ meeting: req.params.id, user: req.user._id });
  res.json({ success: true, message: 'Chat history cleared.' });
});

module.exports = {
  getTranscript,
  updateTranscript,
  restoreTranscriptVersion,
  reanalyzeMeeting,
  getSummary,
  getChatHistory,
  askMeetingChat,
  clearChatHistory,
};
