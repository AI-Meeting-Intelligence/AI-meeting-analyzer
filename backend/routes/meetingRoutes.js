const express = require('express');
const { verifyAuth, requireRole } = require('../middleware/auth');
const { uploadRecordingMiddleware } = require('../middleware/upload');
const {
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

// Meetings CRUD (meeting-level roles enforced from MongoDB in controllers)
router.get('/', listMeetings);
router.post('/', requireRole('admin', 'organizer'), createMeeting);
router.get('/:id', getMeetingById);
router.put('/:id', updateMeeting); // Meeting Admin only
router.post('/:id/archive', archiveMeeting); // Meeting Admin only
router.delete('/:id', deleteMeeting); // Meeting Admin only

// Participants Management & Ownership Transfer (Meeting Admin only)
router.post('/:id/participants', addParticipant);
router.patch('/:id/participants/:participantId/role', updateParticipantRole);
router.delete('/:id/participants/:participantId', removeParticipant);
router.post('/:id/transfer-ownership', transferMeetingOwnership);

// Recording & AI Processing Pipeline (Admin & Organizer; delete recording Admin only)
router.post('/:id/recording', uploadRecordingMiddleware.single('recording'), uploadRecording);
router.delete('/:id/recording', deleteRecording);
router.post('/:id/process', startProcessing);
router.get('/:id/status', getProcessingStatus);
router.post('/:id/send-summary-email', emailMeetingSummary);

// Transcript & AI Summary (edit/restore/reanalyze: Admin & Organizer)
router.get('/:id/transcript', getTranscript);
router.put('/:id/transcript', updateTranscript);
router.post('/:id/transcript/restore/:version', restoreTranscriptVersion);
router.post('/:id/analyze', reanalyzeMeeting);
router.get('/:id/summary', getSummary);

// AI Meeting Chat (All meeting members: Admin, Organizer, Team Member)
router.get('/:id/chat', getChatHistory);
router.post('/:id/chat', askMeetingChat);
router.delete('/:id/chat', clearChatHistory);

// Comments & Collaboration (All meeting members)
router.get('/:id/comments', listComments);
router.post('/:id/comments', addComment);

module.exports = router;
