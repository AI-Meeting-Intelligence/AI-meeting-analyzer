const request = require('supertest');

jest.mock('../config/firebase', () => ({
  initFirebaseAdmin: jest.fn(() => null),
  getFirebaseAuth: jest.fn(),
}));

jest.mock('../models/User', () => ({
  findOne: jest.fn(),
  countDocuments: jest.fn(),
  create: jest.fn(),
}));

jest.mock('../services/activityService', () => ({
  logActivity: jest.fn().mockResolvedValue(true),
}));

const { getFirebaseAuth } = require('../config/firebase');
const User = require('../models/User');
const { logActivity } = require('../services/activityService');
const { createApp } = require('../app');

const app = createApp();

describe('Google & Email/Password Authentication Sync', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('New Google user signup creates MongoDB profile from verified token claims (first user -> admin)', async () => {
    getFirebaseAuth.mockReturnValue({
      verifyIdToken: jest.fn().mockResolvedValue({
        uid: 'google-uid-1',
        email: 'NewUser@Company.com',
        name: 'Alex Rivera',
        picture: 'https://lh3.googleusercontent.com/photo.jpg',
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      }),
    });

    User.findOne.mockResolvedValue(null);
    User.countDocuments.mockResolvedValue(0);
    User.create.mockImplementation(async (doc) => ({
      _id: '507f1f77bcf86cd799439001',
      ...doc,
      isActive: true,
      save: jest.fn().mockResolvedValue(true),
    }));

    const res = await request(app)
      .post('/api/auth/sync')
      .set('Authorization', 'Bearer valid-google-id-token')
      .send({ displayName: 'Alex Rivera' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.isNewUser).toBe(true);
    expect(res.body.emailVerified).toBe(true);
    expect(User.create).toHaveBeenCalledTimes(1);
    expect(User.create).toHaveBeenCalledWith(
      expect.objectContaining({
        firebaseUid: 'google-uid-1',
        email: 'newuser@company.com',
        displayName: 'Alex Rivera',
        avatarUrl: 'https://lh3.googleusercontent.com/photo.jpg',
        role: 'admin',
      })
    );
    expect(logActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'auth.login',
        details: { provider: 'google.com', isNewUser: true },
      })
    );
  });

  test('Subsequent new Google user ignores frontend-provided role escalation attempt', async () => {
    getFirebaseAuth.mockReturnValue({
      verifyIdToken: jest.fn().mockResolvedValue({
        uid: 'google-uid-2',
        email: 'member2@company.com',
        name: 'Jordan Lee',
        picture: 'https://lh3.googleusercontent.com/jordan.jpg',
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      }),
    });

    User.findOne.mockResolvedValue(null);
    User.countDocuments.mockResolvedValue(5);
    User.create.mockImplementation(async (doc) => ({
      _id: '507f1f77bcf86cd799439002',
      ...doc,
      isActive: true,
      save: jest.fn().mockResolvedValue(true),
    }));

    const res = await request(app)
      .post('/api/auth/sync')
      .set('Authorization', 'Bearer valid-google-token-2')
      .send({ role: 'admin', isActive: false, email: 'spoof@evil.com', avatarUrl: 'https://evil.com/x.png' });

    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('organizer');
    expect(res.body.user.email).toBe('member2@company.com');
    expect(res.body.user.avatarUrl).toBe('https://lh3.googleusercontent.com/jordan.jpg');
    expect(User.create).toHaveBeenCalledWith(
      expect.objectContaining({
        role: 'organizer',
        email: 'member2@company.com',
      })
    );
  });

  test('Existing Google user login preserves role and does not create duplicate record', async () => {
    const saveMock = jest.fn().mockResolvedValue(true);
    const existingUser = {
      _id: '507f1f77bcf86cd799439010',
      firebaseUid: 'google-uid-existing',
      email: 'existing@company.com',
      displayName: 'Custom Name',
      avatarUrl: '',
      role: 'member',
      isActive: true,
      lastLoginAt: new Date('2026-01-01T00:00:00Z'),
      save: saveMock,
    };

    getFirebaseAuth.mockReturnValue({
      verifyIdToken: jest.fn().mockResolvedValue({
        uid: 'google-uid-existing',
        email: 'existing@company.com',
        name: 'Google Display Name',
        picture: 'https://lh3.googleusercontent.com/existing.jpg',
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      }),
    });

    User.findOne.mockResolvedValue(existingUser);

    const res = await request(app)
      .post('/api/auth/sync')
      .set('Authorization', 'Bearer valid-existing-google-token')
      .send({ role: 'admin', displayName: 'Google Display Name' });

    expect(res.status).toBe(200);
    expect(res.body.isNewUser).toBe(false);
    expect(res.body.user.role).toBe('member');
    expect(res.body.user.displayName).toBe('Custom Name');
    expect(res.body.user.avatarUrl).toBe('https://lh3.googleusercontent.com/existing.jpg');
    expect(User.create).not.toHaveBeenCalled();
    expect(saveMock).toHaveBeenCalledTimes(1);
  });

  test('Verified Google sign-in matching existing email links UID without creating duplicate and preserves role', async () => {
    const saveMock = jest.fn().mockResolvedValue(true);
    const existingEmailUser = {
      _id: '507f1f77bcf86cd799439020',
      firebaseUid: 'old-password-uid',
      email: 'shared@company.com',
      displayName: 'Sam Patel',
      avatarUrl: '',
      role: 'admin',
      isActive: true,
      save: saveMock,
    };

    getFirebaseAuth.mockReturnValue({
      verifyIdToken: jest.fn().mockResolvedValue({
        uid: 'new-google-uid',
        email: 'shared@company.com',
        name: 'Sam Google',
        picture: 'https://lh3.googleusercontent.com/sam.jpg',
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      }),
    });

    User.findOne.mockImplementation(async (query) => {
      if (query.firebaseUid) return null;
      if (query.email === 'shared@company.com') return existingEmailUser;
      return null;
    });

    const res = await request(app)
      .post('/api/auth/sync')
      .set('Authorization', 'Bearer verified-google-token')
      .send({});

    expect(res.status).toBe(200);
    expect(res.body.isNewUser).toBe(false);
    expect(res.body.user.firebaseUid).toBe('new-google-uid');
    expect(res.body.user.role).toBe('admin');
    expect(res.body.user.displayName).toBe('Sam Patel');
    expect(User.create).not.toHaveBeenCalled();
    expect(saveMock).toHaveBeenCalledTimes(1);
  });

  test('Unverified token matching existing email is blocked with 409 to prevent account takeover', async () => {
    getFirebaseAuth.mockReturnValue({
      verifyIdToken: jest.fn().mockResolvedValue({
        uid: 'attacker-uid',
        email: 'victim@company.com',
        email_verified: false,
        firebase: { sign_in_provider: 'password' },
      }),
    });

    User.findOne.mockImplementation(async (query) => {
      if (query.firebaseUid) return null;
      if (query.email === 'victim@company.com') {
        return {
          _id: '507f1f77bcf86cd799439030',
          firebaseUid: 'victim-uid',
          email: 'victim@company.com',
          role: 'admin',
          isActive: true,
          save: jest.fn(),
        };
      }
      return null;
    });

    const res = await request(app)
      .post('/api/auth/sync')
      .set('Authorization', 'Bearer unverified-token')
      .send({});

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('AUTH_EMAIL_CONFLICT');
    expect(User.create).not.toHaveBeenCalled();
  });

  test('Deactivated user cannot sign in with Google (403 ACCOUNT_DISABLED)', async () => {
    getFirebaseAuth.mockReturnValue({
      verifyIdToken: jest.fn().mockResolvedValue({
        uid: 'disabled-uid',
        email: 'disabled@company.com',
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      }),
    });

    User.findOne.mockResolvedValue({
      _id: '507f1f77bcf86cd799439040',
      firebaseUid: 'disabled-uid',
      email: 'disabled@company.com',
      role: 'member',
      isActive: false,
      save: jest.fn(),
    });

    const res = await request(app)
      .post('/api/auth/sync')
      .set('Authorization', 'Bearer disabled-google-token')
      .send({});

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ACCOUNT_DISABLED');
  });

  test('Concurrent first-login E11000 duplicate key recovers cleanly without duplicate or 500', async () => {
    const existingRaceUser = {
      _id: '507f1f77bcf86cd799439050',
      firebaseUid: 'race-google-uid',
      email: 'race@company.com',
      displayName: 'Race User',
      role: 'organizer',
      isActive: true,
      save: jest.fn().mockResolvedValue(true),
    };

    getFirebaseAuth.mockReturnValue({
      verifyIdToken: jest.fn().mockResolvedValue({
        uid: 'race-google-uid',
        email: 'race@company.com',
        name: 'Race User',
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      }),
    });

    let findUidCalls = 0;
    User.findOne.mockImplementation(async (query) => {
      if (query.firebaseUid === 'race-google-uid') {
        findUidCalls += 1;
        return findUidCalls === 1 ? null : existingRaceUser;
      }
      return null;
    });
    User.countDocuments.mockResolvedValue(2);
    const dupErr = new Error('E11000 duplicate key error');
    dupErr.code = 11000;
    User.create.mockRejectedValue(dupErr);

    const res = await request(app)
      .post('/api/auth/sync')
      .set('Authorization', 'Bearer race-google-token')
      .send({});

    expect(res.status).toBe(200);
    expect(res.body.isNewUser).toBe(false);
    expect(res.body.user._id).toBe('507f1f77bcf86cd799439050');
    expect(res.body.user.role).toBe('organizer');
  });

  test('Missing or invalid Firebase ID token is rejected with 401 and no secrets leak', async () => {
    const missingRes = await request(app).post('/api/auth/sync').send({});
    expect(missingRes.status).toBe(401);
    expect(missingRes.body.code).toBe('AUTH_MISSING_TOKEN');

    getFirebaseAuth.mockReturnValue({
      verifyIdToken: jest.fn().mockRejectedValue(new Error('Token expired')),
    });
    const invalidRes = await request(app)
      .post('/api/auth/sync')
      .set('Authorization', 'Bearer expired-token')
      .send({});
    expect(invalidRes.status).toBe(401);
    expect(invalidRes.body.code).toBe('AUTH_INVALID_TOKEN');
    expect(JSON.stringify(invalidRes.body)).not.toMatch(/PRIVATE_KEY|FIREBASE_SERVICE_ACCOUNT|API_SECRET/i);
  });

  test('Token missing email address is rejected with 400 AUTH_NO_EMAIL', async () => {
    getFirebaseAuth.mockReturnValue({
      verifyIdToken: jest.fn().mockResolvedValue({
        uid: 'no-email-uid',
        firebase: { sign_in_provider: 'google.com' },
      }),
    });
    User.findOne.mockResolvedValue(null);

    const res = await request(app)
      .post('/api/auth/sync')
      .set('Authorization', 'Bearer no-email-token')
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('AUTH_NO_EMAIL');
  });

  test('Existing email/password login continues working and logs password provider', async () => {
    const saveMock = jest.fn().mockResolvedValue(true);
    getFirebaseAuth.mockReturnValue({
      verifyIdToken: jest.fn().mockResolvedValue({
        uid: 'pwd-uid-1',
        email: 'user@company.com',
        name: 'user',
        email_verified: false,
        firebase: { sign_in_provider: 'password' },
      }),
    });
    User.findOne.mockResolvedValue({
      _id: '507f1f77bcf86cd799439060',
      firebaseUid: 'pwd-uid-1',
      email: 'user@company.com',
      displayName: 'user',
      role: 'organizer',
      isActive: true,
      save: saveMock,
    });

    const res = await request(app)
      .post('/api/auth/sync')
      .set('Authorization', 'Bearer valid-pwd-token')
      .send({ displayName: 'Pat Morgan' });

    expect(res.status).toBe(200);
    expect(res.body.user.displayName).toBe('Pat Morgan');
    expect(res.body.emailVerified).toBe(false);
    expect(logActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        details: { provider: 'password', isNewUser: false },
      })
    );
  });
});
