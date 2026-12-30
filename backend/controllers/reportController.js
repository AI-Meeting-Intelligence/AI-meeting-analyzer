const Meeting = require('../models/Meeting');
const Summary = require('../models/Summary');
const Transcript = require('../models/Transcript');
const ActionItem = require('../models/ActionItem');
const { ApiError, asyncHandler, userCanAccessMeeting } = require('../utils/helpers');
const { generatePdfReport, generateDocxReport } = require('../services/reportService');
const { logActivity } = require('../services/activityService');

function safeFilename(title, ext) {
  const slug = String(title || 'meeting-report')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  return `${slug || 'meeting-report'}.${ext}`;
}

// GET /api/reports/:meetingId/pdf?includeTranscript=true
const exportPdf = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.meetingId)
    .populate('admin', 'displayName email')
    .populate('organizer', 'displayName email')
    .populate('participants.user', 'displayName email')
    .lean();

  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userCanAccessMeeting(req.user, meeting)) throw new ApiError(403, 'Access denied.');

  const includeTranscript = req.query.includeTranscript === 'true';
  const [summary, transcript, actionItems] = await Promise.all([
    Summary.findOne({ meeting: meeting._id }).lean(),
    includeTranscript ? Transcript.findOne({ meeting: meeting._id }).lean() : Promise.resolve(null),
    ActionItem.find({ meeting: meeting._id }).sort({ createdAt: 1 }).lean(),
  ]);

  const buffer = await generatePdfReport({ meeting, summary, transcript, actionItems, includeTranscript });

  await logActivity({
    userId: req.user._id,
    action: 'report.exported_pdf',
    entityType: 'report',
    entityId: meeting._id,
    meetingId: meeting._id,
    details: { includeTranscript },
    ipAddress: req.ip,
  });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${safeFilename(meeting.title, 'pdf')}"`);
  res.send(buffer);
});

// GET /api/reports/:meetingId/docx?includeTranscript=true
const exportDocx = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.meetingId)
    .populate('admin', 'displayName email')
    .populate('organizer', 'displayName email')
    .populate('participants.user', 'displayName email')
    .lean();

  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userCanAccessMeeting(req.user, meeting)) throw new ApiError(403, 'Access denied.');

  const includeTranscript = req.query.includeTranscript === 'true';
  const [summary, transcript, actionItems] = await Promise.all([
    Summary.findOne({ meeting: meeting._id }).lean(),
    includeTranscript ? Transcript.findOne({ meeting: meeting._id }).lean() : Promise.resolve(null),
    ActionItem.find({ meeting: meeting._id }).sort({ createdAt: 1 }).lean(),
  ]);

  const buffer = await generateDocxReport({ meeting, summary, transcript, actionItems, includeTranscript });

  await logActivity({
    userId: req.user._id,
    action: 'report.exported_docx',
    entityType: 'report',
    entityId: meeting._id,
    meetingId: meeting._id,
    details: { includeTranscript },
    ipAddress: req.ip,
  });

  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
  res.setHeader('Content-Disposition', `attachment; filename="${safeFilename(meeting.title, 'docx')}"`);
  res.send(buffer);
});

module.exports = { exportPdf, exportDocx };
