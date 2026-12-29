const express = require('express');
const { verifyAuth, requireRole } = require('../middleware/auth');
const { uploadRecordingMiddleware } = require('../middleware/upload');
const {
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
} = require('../controllers/meetingController');
const {
  getTranscript,
  updateTranscript,
  restoreTranscriptVersion,
  reanalyzeMeeting,
  getSummary,
  getChatHistory,
  askMeetingChat,
  clearChatHistory,
} = require('../controllers/aiController');
const { listComments, addComment } = require('../controllers/commentController');

const router = express.Router();

router.use(verifyAuth);

// Meetings CRUD
router.get('/', listMeetings);
router.post('/', requireRole('admin', 'organizer'), createMeeting);
router.get('/:id', getMeetingById);
router.put('/:id', requireRole('admin', 'organizer'), updateMeeting);
router.delete('/:id', requireRole('admin', 'organizer'), deleteMeeting);

// Participants Management (Organizers & Admins only)
router.post('/:id/participants', requireRole('admin', 'organizer'), addParticipant);
router.delete('/:id/participants/:participantId', requireRole('admin', 'organizer'), removeParticipant);

// Recording & AI Processing Pipeline
router.post('/:id/recording', requireRole('admin', 'organizer'), uploadRecordingMiddleware.single('recording'), uploadRecording);
router.post('/:id/process', requireRole('admin', 'organizer'), startProcessing);
router.get('/:id/status', getProcessingStatus);
router.post('/:id/send-summary-email', emailMeetingSummary);

// Transcript & AI Summary
router.get('/:id/transcript', getTranscript);
router.put('/:id/transcript', requireRole('admin', 'organizer'), updateTranscript);
router.post('/:id/transcript/restore/:version', requireRole('admin', 'organizer'), restoreTranscriptVersion);
router.post('/:id/analyze', requireRole('admin', 'organizer'), reanalyzeMeeting);
router.get('/:id/summary', getSummary);

// AI Meeting Chat
router.get('/:id/chat', getChatHistory);
router.post('/:id/chat', askMeetingChat);
router.delete('/:id/chat', clearChatHistory);

// Comments & Collaboration
router.get('/:id/comments', listComments);
router.post('/:id/comments', addComment);

module.exports = router;
