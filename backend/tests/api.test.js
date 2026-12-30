const request = require('supertest');

// Mock Firebase Admin & User model so tests run cleanly without real credentials
jest.mock('../config/firebase', () => ({
  initFirebaseAdmin: jest.fn(() => null),
  getFirebaseAuth: jest.fn(),
}));

jest.mock('../models/User', () => ({
  findOne: jest.fn(),
  countDocuments: jest.fn(),
  create: jest.fn(),
}));

const { getFirebaseAuth } = require('../config/firebase');
const User = require('../models/User');
const { createApp } = require('../app');

const app = createApp();

describe('API Health & Security Tests', () => {
  test('GET /api/health returns 200 OK', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  test('GET /api/system/status returns service flags without exposing secrets', async () => {
    const res = await request(app).get('/api/system/status');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.services).toBeDefined();
    const raw = JSON.stringify(res.body);
    expect(raw).not.toMatch(/API_SECRET|PRIVATE_KEY|SMTP_PASS/i);
  });

  test('GET /api/unknown returns structured 404 JSON', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('NOT_FOUND');
  });

  test('Protected route rejects missing Authorization header with 401', async () => {
    const res = await request(app).get('/api/meetings');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('AUTH_MISSING_TOKEN');
  });

  test('Protected route rejects invalid Firebase token with 401', async () => {
    getFirebaseAuth.mockReturnValue({
      verifyIdToken: jest.fn().mockRejectedValue(new Error('Invalid token')),
    });
    const res = await request(app).get('/api/meetings').set('Authorization', 'Bearer bad-token');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('AUTH_INVALID_TOKEN');
  });

  test('Role authorization blocks Team Member from creating meetings (403)', async () => {
    getFirebaseAuth.mockReturnValue({
      verifyIdToken: jest.fn().mockResolvedValue({ uid: 'u-member', email: 'member@test.com' }),
    });
    User.findOne.mockResolvedValue({
      _id: '507f1f77bcf86cd799439011',
      firebaseUid: 'u-member',
      email: 'member@test.com',
      displayName: 'Team Member',
      role: 'member',
      isActive: true,
      save: jest.fn().mockResolvedValue(true),
    });

    const res = await request(app)
      .post('/api/meetings')
      .set('Authorization', 'Bearer valid-member-token')
      .send({ title: 'Unauthorized Meeting' });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN_ROLE');
  });

  test('Role authorization blocks Organizer from Admin overview (403)', async () => {
    getFirebaseAuth.mockReturnValue({
      verifyIdToken: jest.fn().mockResolvedValue({ uid: 'u-org', email: 'org@test.com' }),
    });
    User.findOne.mockResolvedValue({
      _id: '507f1f77bcf86cd799439012',
      firebaseUid: 'u-org',
      email: 'org@test.com',
      displayName: 'Organizer',
      role: 'organizer',
      isActive: true,
      save: jest.fn().mockResolvedValue(true),
    });

    const res = await request(app)
      .get('/api/admin/overview')
      .set('Authorization', 'Bearer valid-org-token');

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN_ROLE');
  });

  test('Upload validation rejects non-media files with 400', async () => {
    getFirebaseAuth.mockReturnValue({
      verifyIdToken: jest.fn().mockResolvedValue({ uid: 'u-org', email: 'org@test.com' }),
    });
    User.findOne.mockResolvedValue({
      _id: '507f1f77bcf86cd799439012',
      firebaseUid: 'u-org',
      email: 'org@test.com',
      displayName: 'Organizer',
      role: 'organizer',
      isActive: true,
      save: jest.fn().mockResolvedValue(true),
    });

    const res = await request(app)
      .post('/api/meetings/507f1f77bcf86cd799439099/recording')
      .set('Authorization', 'Bearer valid-org-token')
      .attach('recording', Buffer.from('not audio data'), { filename: 'malicious.exe', contentType: 'application/octet-stream' });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_FILE_TYPE');
  });
});
