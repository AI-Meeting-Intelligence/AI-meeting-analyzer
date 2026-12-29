const request = require('supertest');

// Mock external dependencies so tests run cleanly without cloud credentials or MongoDB
jest.mock('../config/firebase', () => ({
  initFirebaseAdmin: jest.fn(() => null),
  getFirebaseAuth: jest.fn(),
}));

jest.mock('../models/User', () => ({
  findOne: jest.fn(),
  countDocuments: jest.fn(),
  create: jest.fn(),
}));

jest.mock('../models/Meeting', () => ({
  findById: jest.fn(),
  findByIdAndUpdate: jest.fn(),
}));

jest.mock('../models/Recording', () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));

jest.mock('../services/mediaService', () => ({
  probeMedia: jest.fn(),
  extractMonoWav: jest.fn(),
  extractAudioForGemini: jest.fn(),
  splitAudioIntoChunks: jest.fn(),
  computeWaveformPeaksFromWav: jest.fn(),
  downloadFileToTemp: jest.fn(),
}));

jest.mock('../services/cloudinaryService', () => ({
  uploadMediaToCloudinary: jest.fn(),
  deleteMediaFromCloudinary: jest.fn(),
}));

jest.mock('../services/queueService', () => ({
  initQueue: jest.fn(),
  enqueueMeetingProcessing: jest.fn(),
}));

jest.mock('../services/activityService', () => ({
  logActivity: jest.fn().mockResolvedValue(null),
}));

jest.mock('../services/notificationService', () => ({
  createNotification: jest.fn().mockResolvedValue(null),
  notifyMeetingUsers: jest.fn().mockResolvedValue([]),
  notifyTaskAssigned: jest.fn().mockResolvedValue(null),
}));

const { getFirebaseAuth } = require('../config/firebase');
const User = require('../models/User');
const Meeting = require('../models/Meeting');
const Recording = require('../models/Recording');
const { probeMedia } = require('../services/mediaService');
const { uploadMediaToCloudinary, deleteMediaFromCloudinary } = require('../services/cloudinaryService');
const { enqueueMeetingProcessing } = require('../services/queueService');
const { notifyMeetingUsers } = require('../services/notificationService');
const { createApp } = require('../app');

const app = createApp();

const ORG_ID = '507f1f77bcf86cd799439012';
const MEETING_ID = '507f1f77bcf86cd799439099';
const REC_ID = '507f1f77bcf86cd799439055';

function makeAuthUser() {
  getFirebaseAuth.mockReturnValue({
    verifyIdToken: jest.fn().mockResolvedValue({ uid: 'u-org', email: 'org@test.com' }),
  });
  User.findOne.mockResolvedValue({
    _id: ORG_ID,
    firebaseUid: 'u-org',
    email: 'org@test.com',
    displayName: 'Organizer',
    role: 'organizer',
    isActive: true,
    save: jest.fn().mockResolvedValue(true),
  });
}

function makeMeetingDoc(overrides = {}) {
  const doc = {
    _id: MEETING_ID,
    title: 'Weekly Product Sync',
    description: 'Important roadmap discussion',
    scheduledAt: new Date('2026-12-20T10:00:00Z'),
    organizer: ORG_ID,
    participants: [{ email: 'teammate@test.com', name: 'Teammate', role: 'participant' }],
    tags: ['product'],
    recording: REC_ID,
    durationSeconds: 18,
    waveformPeaks: [0.5, 0.9, 0.4],
    status: 'failed',
    processingProgress: 38,
    processingMessage: 'Processing failed. Check configuration or retry.',
    processingError: 'The uploaded media file does not contain an audio stream.',
    retryCount: 1,
    save: jest.fn().mockResolvedValue(true),
    ...overrides,
  };
  return doc;
}

describe('Recording Re-upload After Failure Flow', () => {
  beforeEach(() => {
    makeAuthUser();
    jest.clearAllMocks();
    // Re-apply auth mocks after clearAllMocks
    makeAuthUser();
    enqueueMeetingProcessing.mockResolvedValue({ mode: 'in-process', queued: true });
    deleteMediaFromCloudinary.mockResolvedValue(true);
  });

  test('rejects replacement file with no audio stream before uploading to Cloudinary', async () => {
    const meeting = makeMeetingDoc();
    Meeting.findById.mockResolvedValue(meeting);
    probeMedia.mockResolvedValue({ durationSeconds: 10, hasVideo: true, hasAudio: false });

    const res = await request(app)
      .post(`/api/meetings/${MEETING_ID}/recording`)
      .set('Authorization', 'Bearer valid-org-token')
      .field('autoProcess', 'true')
      .attach('recording', Buffer.from('fake video bytes'), {
        filename: 'silent.mp4',
        contentType: 'video/mp4',
      });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('NO_AUDIO_STREAM');
    expect(res.body.message).toMatch(/does not contain an audio stream/i);
    expect(uploadMediaToCloudinary).not.toHaveBeenCalled();
    expect(Recording.findOneAndUpdate).not.toHaveBeenCalled();
    expect(enqueueMeetingProcessing).not.toHaveBeenCalled();
  });

  test('blocks Retry analysis on a recording that failed due to missing audio stream', async () => {
    const meeting = makeMeetingDoc({
      status: 'failed',
      processingError: 'The uploaded media file does not contain an audio stream.',
    });
    Meeting.findById.mockResolvedValue(meeting);
    Recording.findOne.mockResolvedValue({
      _id: REC_ID,
      meeting: MEETING_ID,
      status: 'failed',
      cloudinaryPublicId: 'briefly/old-silent',
    });

    const res = await request(app)
      .post(`/api/meetings/${MEETING_ID}/process`)
      .set('Authorization', 'Bearer valid-org-token');

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('NO_AUDIO_STREAM');
    expect(res.body.message).toMatch(/replace/i);
    expect(enqueueMeetingProcessing).not.toHaveBeenCalled();
  });

  test('keeps Retry analysis working for valid recordings that failed during AI analysis', async () => {
    const meeting = makeMeetingDoc({
      status: 'failed',
      processingError: 'Gemini API rate limit exceeded. Try again shortly.',
    });
    Meeting.findById.mockResolvedValue(meeting);
    Recording.findOne.mockResolvedValue({
      _id: REC_ID,
      meeting: MEETING_ID,
      status: 'failed',
      cloudinaryPublicId: 'briefly/valid-audio',
    });

    const res = await request(app)
      .post(`/api/meetings/${MEETING_ID}/process`)
      .set('Authorization', 'Bearer valid-org-token');

    expect(res.status).toBe(202);
    expect(res.body.status).toBe('queued');
    expect(meeting.processingError).toBe('');
    expect(enqueueMeetingProcessing).toHaveBeenCalledTimes(1);
    expect(enqueueMeetingProcessing).toHaveBeenCalledWith(
      expect.objectContaining({ meetingId: MEETING_ID, triggeredByUserId: ORG_ID })
    );
  });

  test('blocks replacing a recording while processing is actively running (409)', async () => {
    const meeting = makeMeetingDoc({ status: 'transcribing', processingError: '' });
    Meeting.findById.mockResolvedValue(meeting);

    const res = await request(app)
      .post(`/api/meetings/${MEETING_ID}/recording`)
      .set('Authorization', 'Bearer valid-org-token')
      .attach('recording', Buffer.from('mp3 bytes'), {
        filename: 'fixed.mp3',
        contentType: 'audio/mpeg',
      });

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PROCESSING_IN_PROGRESS');
    expect(uploadMediaToCloudinary).not.toHaveBeenCalled();
    expect(enqueueMeetingProcessing).not.toHaveBeenCalled();
  });

  test.each([
    { ext: 'mp3', contentType: 'audio/mpeg', format: 'mp3' },
    { ext: 'wav', contentType: 'audio/wav', format: 'wav' },
    { ext: 'm4a', contentType: 'audio/mp4', format: 'm4a' },
  ])(
    'replaces failed recording with corrected %s file, preserves meeting details, cleans up old asset after DB update, and queues processing',
    async ({ ext, contentType, format }) => {
      const meeting = makeMeetingDoc();
      Meeting.findById.mockResolvedValue(meeting);

      const oldRecording = {
        _id: REC_ID,
        meeting: MEETING_ID,
        status: 'failed',
        cloudinaryPublicId: 'briefly/old-bad-asset',
      };
      Recording.findOne.mockResolvedValue(oldRecording);

      const callOrder = [];
      probeMedia.mockResolvedValue({ durationSeconds: 95, hasVideo: false, hasAudio: true });
      uploadMediaToCloudinary.mockImplementation(async () => {
        callOrder.push('upload_new');
        return {
          publicId: `briefly/new-good-${ext}`,
          url: `http://res.cloudinary.com/demo/video/upload/new.${ext}`,
          secureUrl: `https://res.cloudinary.com/demo/video/upload/new.${ext}`,
          format,
          bytes: 54321,
          durationSeconds: 95,
          resourceType: 'audio',
        };
      });
      Recording.findOneAndUpdate.mockImplementation(async (_filter, update) => {
        callOrder.push('db_upsert');
        return {
          _id: REC_ID,
          meeting: MEETING_ID,
          ...update.$set,
        };
      });
      deleteMediaFromCloudinary.mockImplementation(async () => {
        callOrder.push('delete_old');
        return true;
      });

      const res = await request(app)
        .post(`/api/meetings/${MEETING_ID}/recording`)
        .set('Authorization', 'Bearer valid-org-token')
        .field('autoProcess', 'true')
        .attach('recording', Buffer.from('valid audio data'), {
          filename: `corrected.${ext}`,
          contentType,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.replaced).toBe(true);
      expect(res.body.meetingStatus).toBe('queued');

      // Meeting metadata preserved, stale state reset
      expect(meeting.title).toBe('Weekly Product Sync');
      expect(meeting.description).toBe('Important roadmap discussion');
      expect(meeting.participants).toHaveLength(1);
      expect(meeting.tags).toEqual(['product']);
      expect(meeting.processingError).toBe('');
      expect(meeting.waveformPeaks).toEqual([]);
      expect(meeting.durationSeconds).toBe(95);

      // Single Recording document updated (no duplicates) & stale waveform cleared
      expect(Recording.findOneAndUpdate).toHaveBeenCalledWith(
        { meeting: MEETING_ID },
        expect.objectContaining({
          $set: expect.objectContaining({
            originalFilename: `corrected.${ext}`,
            status: 'uploaded',
            audioExtracted: false,
            waveformPeaks: [],
            cloudinaryPublicId: `briefly/new-good-${ext}`,
          }),
        }),
        { upsert: true, new: true }
      );

      // Old Cloudinary asset deleted ONLY after new upload & DB upsert succeeded
      expect(callOrder).toEqual(['upload_new', 'db_upsert', 'delete_old']);
      expect(deleteMediaFromCloudinary).toHaveBeenCalledWith('briefly/old-bad-asset');

      // Processing queued for the meeting (exactly once) and participants notified
      expect(enqueueMeetingProcessing).toHaveBeenCalledTimes(1);
      expect(enqueueMeetingProcessing).toHaveBeenCalledWith(
        expect.objectContaining({ meetingId: MEETING_ID })
      );
      expect(notifyMeetingUsers).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Recording replaced',
          type: 'meeting_updated',
        })
      );
    }
  );

  test('does not delete previous Cloudinary asset if DB update fails during replacement', async () => {
    const meeting = makeMeetingDoc();
    Meeting.findById.mockResolvedValue(meeting);
    Recording.findOne.mockResolvedValue({
      _id: REC_ID,
      meeting: MEETING_ID,
      cloudinaryPublicId: 'briefly/keep-me',
    });
    probeMedia.mockResolvedValue({ durationSeconds: 30, hasVideo: false, hasAudio: true });
    uploadMediaToCloudinary.mockResolvedValue({
      publicId: 'briefly/new-asset',
      url: 'http://example.com/new.mp3',
      secureUrl: 'https://example.com/new.mp3',
      format: 'mp3',
      bytes: 1234,
      durationSeconds: 30,
      resourceType: 'audio',
    });
    Recording.findOneAndUpdate.mockRejectedValue(new Error('DB write error'));

    const res = await request(app)
      .post(`/api/meetings/${MEETING_ID}/recording`)
      .set('Authorization', 'Bearer valid-org-token')
      .attach('recording', Buffer.from('valid audio data'), {
        filename: 'corrected.mp3',
        contentType: 'audio/mpeg',
      });

    expect(res.status).toBe(500);
    expect(deleteMediaFromCloudinary).not.toHaveBeenCalled();
    expect(enqueueMeetingProcessing).not.toHaveBeenCalled();
  });
});
