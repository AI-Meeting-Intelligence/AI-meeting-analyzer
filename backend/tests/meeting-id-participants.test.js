const request = require('supertest');

jest.mock('../config/firebase', () => ({
  initFirebaseAdmin: jest.fn(() => null),
  getFirebaseAuth: jest.fn(),
}));

jest.mock('../models/User', () => ({
  findOne: jest.fn(),
  findById: jest.fn(),
  find: jest.fn(),
  countDocuments: jest.fn(),
  create: jest.fn(),
}));

jest.mock('../models/Meeting', () => ({
  find: jest.fn(),
  findById: jest.fn(),
  create: jest.fn(),
  updateOne: jest.fn(),
  countDocuments: jest.fn(),
}));

jest.mock('../models/ActionItem', () => ({
  find: jest.fn(),
  findById: jest.fn(),
  aggregate: jest.fn(),
}));

jest.mock('../models/Comment', () => ({
  find: jest.fn(),
  countDocuments: jest.fn(),
}));

jest.mock('../models/Transcript', () => ({
  findOne: jest.fn(),
}));

jest.mock('../models/Summary', () => ({
  find: jest.fn(),
  findOne: jest.fn(),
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
const ActionItem = require('../models/ActionItem');
const Comment = require('../models/Comment');
const Transcript = require('../models/Transcript');
const Summary = require('../models/Summary');
const { notifyMeetingUsers } = require('../services/notificationService');
const { generateMeetingCode, computeParticipantCount } = require('../utils/helpers');
const { backfillMissingMeetingCodes } = require('../scripts/backfillMeetingCodes');
const { createApp } = require('../app');

const app = createApp();

const ORG_USER = {
  _id: '507f1f77bcf86cd799439001',
  firebaseUid: 'fb-org',
  email: 'org@company.com',
  displayName: 'Olivia Organizer',
  role: 'organizer',
  isActive: true,
  save: jest.fn().mockResolvedValue(true),
};

const PARTICIPANT_USER = {
  _id: '507f1f77bcf86cd799439002',
  firebaseUid: 'fb-part',
  email: 'alex@company.com',
  displayName: 'Alex Participant',
  role: 'member',
  isActive: true,
  save: jest.fn().mockResolvedValue(true),
};

const OUTSIDER_USER = {
  _id: '507f1f77bcf86cd799439003',
  firebaseUid: 'fb-out',
  email: 'stranger@company.com',
  displayName: 'Sam Stranger',
  role: 'member',
  isActive: true,
  save: jest.fn().mockResolvedValue(true),
};

const MEETING_ID = '507f1f77bcf86cd799439099';

function mockAuthAs(userObj) {
  getFirebaseAuth.mockReturnValue({
    verifyIdToken: jest.fn().mockResolvedValue({ uid: userObj.firebaseUid, email: userObj.email }),
  });
  User.findOne.mockImplementation(async (query) => {
    if (query.firebaseUid) {
      return [ORG_USER, PARTICIPANT_USER, OUTSIDER_USER].find((u) => u.firebaseUid === query.firebaseUid) || null;
    }
    return null;
  });
}

function makeChain(value) {
  const chain = {
    select: jest.fn(() => chain),
    populate: jest.fn(() => chain),
    sort: jest.fn(() => chain),
    skip: jest.fn(() => chain),
    limit: jest.fn(() => chain),
    lean: jest.fn().mockResolvedValue(value),
  };
  return chain;
}

describe('Meeting ID Generation & Backfill', () => {
  test('generates readable unique Meeting IDs in BRF-XXXX-XXXX format', () => {
    const codes = new Set();
    for (let i = 0; i < 500; i++) {
      const code = generateMeetingCode();
      expect(code).toMatch(/^BRF-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}$/);
      codes.add(code);
    }
    expect(codes.size).toBe(500);
  });

  test('computeParticipantCount avoids double-counting organizer and duplicates', () => {
    expect(
      computeParticipantCount({
        organizer: { _id: ORG_USER._id, email: ORG_USER.email },
        participants: [
          { user: { _id: ORG_USER._id }, email: ORG_USER.email }, // duplicate organizer
          { user: { _id: PARTICIPANT_USER._id }, email: PARTICIPANT_USER.email },
          { user: { _id: PARTICIPANT_USER._id }, email: PARTICIPANT_USER.email }, // duplicate participant
        ],
      })
    ).toBe(2);
  });

  test('backfillMissingMeetingCodes assigns IDs only to missing meetings and retries on 11000', async () => {
    const fakeModel = {
      find: jest.fn(() => ({
        select: jest.fn().mockResolvedValue([{ _id: 'm1' }, { _id: 'm2' }]),
      })),
      updateOne: jest
        .fn()
        .mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 11000 }))
        .mockResolvedValue({ modifiedCount: 1 }),
    };

    const result = await backfillMissingMeetingCodes(fakeModel);
    expect(result).toEqual({ scanned: 2, updated: 2 });
    expect(fakeModel.updateOne).toHaveBeenCalledTimes(3); // 1 collision retry + 2 successes
    for (const call of fakeModel.updateOne.mock.calls) {
      expect(call[1].$set.meetingCode).toMatch(/^BRF-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    }
  });
});

describe('Participant Management & Meeting ID Search', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuthAs(ORG_USER);
  });

  test('GET /api/meetings?search=BRF- includes meetingCode in query filter', async () => {
    let capturedFilter = null;
    Summary.find.mockReturnValue(makeChain([]));
    Meeting.find.mockImplementation((filter) => {
      capturedFilter = filter;
      return makeChain([]);
    });
    Meeting.countDocuments.mockResolvedValue(0);
    ActionItem.aggregate.mockResolvedValue([]);

    const res = await request(app)
      .get('/api/meetings?search=BRF-4K9M')
      .set('Authorization', 'Bearer valid-org');

    expect(res.status).toBe(200);
    const orClauses = capturedFilter.$and[0].$or;
    expect(orClauses.some((c) => c.meetingCode instanceof RegExp && c.meetingCode.test('BRF-4K9M-2Q7X'))).toBe(true);
  });

  test('GET /api/auth/members?search= filters registered users by name or email', async () => {
    let capturedFilter = null;
    User.find.mockImplementation((filter) => {
      capturedFilter = filter;
      return makeChain([PARTICIPANT_USER]);
    });

    const res = await request(app)
      .get('/api/auth/members?search=alex')
      .set('Authorization', 'Bearer valid-org');

    expect(res.status).toBe(200);
    expect(res.body.members).toHaveLength(1);
    expect(capturedFilter.isActive).toBe(true);
    expect(capturedFilter.$or[0].displayName.test('Alex Participant')).toBe(true);
    expect(capturedFilter.$or[1].email.test('alex@company.com')).toBe(true);
  });

  test('POST /api/meetings/:id/participants adds a registered user and updates count', async () => {
    const meetingDoc = {
      _id: MEETING_ID,
      meetingCode: 'BRF-2A3B-4C5D',
      title: 'Sprint Review',
      organizer: { _id: ORG_USER._id, email: ORG_USER.email, displayName: ORG_USER.displayName },
      participants: [],
      save: jest.fn().mockResolvedValue(true),
      populate: jest.fn(function pop() {
        return this;
      }),
    };
    Meeting.findById.mockReturnValue(meetingDoc);
    meetingDoc.populate = jest.fn(() => meetingDoc);
    Meeting.findById.mockImplementation(() => ({
      populate: jest.fn().mockResolvedValue(meetingDoc),
    }));
    User.findOne.mockImplementation((query) => {
      if (query.firebaseUid) return Promise.resolve(ORG_USER);
      if (query._id === PARTICIPANT_USER._id) {
        return { select: () => ({ lean: () => Promise.resolve(PARTICIPANT_USER) }) };
      }
      return Promise.resolve(null);
    });

    const res = await request(app)
      .post(`/api/meetings/${MEETING_ID}/participants`)
      .set('Authorization', 'Bearer valid-org')
      .send({ userId: PARTICIPANT_USER._id, role: 'participant' });

    expect(res.status).toBe(201);
    expect(res.body.participantCount).toBe(2);
    expect(meetingDoc.participants).toHaveLength(1);
    expect(meetingDoc.participants[0]).toMatchObject({
      user: PARTICIPANT_USER._id,
      email: PARTICIPANT_USER.email,
      role: 'participant',
      inviteStatus: 'added',
    });
    expect(notifyMeetingUsers).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Added to meeting' })
    );
  });

  test('prevents duplicate participants (409) and organizer self-addition (400)', async () => {
    const meetingDoc = {
      _id: MEETING_ID,
      meetingCode: 'BRF-2A3B-4C5D',
      title: 'Sprint Review',
      organizer: { _id: ORG_USER._id, email: ORG_USER.email, displayName: ORG_USER.displayName },
      participants: [{ user: PARTICIPANT_USER._id, email: PARTICIPANT_USER.email, role: 'participant' }],
      save: jest.fn(),
      populate: jest.fn(),
    };
    Meeting.findById.mockImplementation(() => ({
      populate: jest.fn().mockResolvedValue(meetingDoc),
    }));
    User.findOne.mockImplementation((query) => {
      if (query.firebaseUid) return Promise.resolve(ORG_USER);
      if (query._id === PARTICIPANT_USER._id) {
        return { select: () => ({ lean: () => Promise.resolve(PARTICIPANT_USER) }) };
      }
      if (query._id === ORG_USER._id) {
        return { select: () => ({ lean: () => Promise.resolve(ORG_USER) }) };
      }
      return Promise.resolve(null);
    });

    const dupRes = await request(app)
      .post(`/api/meetings/${MEETING_ID}/participants`)
      .set('Authorization', 'Bearer valid-org')
      .send({ userId: PARTICIPANT_USER._id });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.code).toBe('DUPLICATE_PARTICIPANT');

    const selfRes = await request(app)
      .post(`/api/meetings/${MEETING_ID}/participants`)
      .set('Authorization', 'Bearer valid-org')
      .send({ userId: ORG_USER._id });
    expect(selfRes.status).toBe(400);
    expect(selfRes.body.code).toBe('ORGANIZER_ALREADY_IN_MEETING');
  });

  test('rejects unregistered user cleanly when SMTP email invitations are postponed (404)', async () => {
    const meetingDoc = {
      _id: MEETING_ID,
      organizer: { _id: ORG_USER._id, email: ORG_USER.email },
      participants: [],
    };
    Meeting.findById.mockImplementation(() => ({
      populate: jest.fn().mockResolvedValue(meetingDoc),
    }));
    User.findOne.mockImplementation((query) => {
      if (query.firebaseUid) return Promise.resolve(ORG_USER);
      return { select: () => ({ lean: () => Promise.resolve(null) }) };
    });

    const res = await request(app)
      .post(`/api/meetings/${MEETING_ID}/participants`)
      .set('Authorization', 'Bearer valid-org')
      .send({ email: 'external@other.com' });

    expect(res.status).toBe(404);
    expect(res.body.code).toBe('USER_NOT_REGISTERED');
    expect(res.body.message).toMatch(/SMTP/i);
  });

  test('DELETE /api/meetings/:id/participants/:participantId removes participant and updates count', async () => {
    const meetingDoc = {
      _id: MEETING_ID,
      meetingCode: 'BRF-2A3B-4C5D',
      title: 'Sprint Review',
      organizer: { _id: ORG_USER._id, email: ORG_USER.email },
      participants: [{ user: PARTICIPANT_USER._id, email: PARTICIPANT_USER.email, name: PARTICIPANT_USER.displayName, role: 'participant' }],
      save: jest.fn().mockResolvedValue(true),
      populate: jest.fn().mockResolvedValue(true),
    };
    Meeting.findById.mockImplementation(() => ({
      populate: jest.fn().mockResolvedValue(meetingDoc),
    }));

    const res = await request(app)
      .delete(`/api/meetings/${MEETING_ID}/participants/${PARTICIPANT_USER._id}`)
      .set('Authorization', 'Bearer valid-org');

    expect(res.status).toBe(200);
    expect(meetingDoc.participants).toHaveLength(0);
    expect(res.body.participantCount).toBe(1);
    expect(notifyMeetingUsers).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Removed from meeting' })
    );
  });
});

describe('Backend Access Control: Organizer, Participant & Unauthorized Users', () => {
  const sharedMeeting = {
    _id: MEETING_ID,
    meetingCode: 'BRF-9X8Y-7Z6W',
    title: 'Private Roadmap Meeting',
    organizer: { _id: ORG_USER._id, email: ORG_USER.email, displayName: ORG_USER.displayName },
    participants: [{ user: { _id: PARTICIPANT_USER._id, email: PARTICIPANT_USER.email }, email: PARTICIPANT_USER.email, role: 'participant' }],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    Meeting.findById.mockImplementation(() => makeChain(sharedMeeting));
    Transcript.findOne.mockImplementation(() => makeChain({ segments: [], speakers: [] }));
    Summary.findOne.mockImplementation(() => makeChain({ shortSummary: 'Private summary.' }));
    Comment.find.mockImplementation(() => makeChain([]));
    Comment.countDocuments.mockResolvedValue(0);
    ActionItem.find.mockImplementation(() => makeChain([]));
  });

  test('added participant CAN read meeting, transcript, summary, and comments', async () => {
    mockAuthAs(PARTICIPANT_USER);

    const [mRes, tRes, sRes, cRes] = await Promise.all([
      request(app).get(`/api/meetings/${MEETING_ID}`).set('Authorization', 'Bearer part'),
      request(app).get(`/api/meetings/${MEETING_ID}/transcript`).set('Authorization', 'Bearer part'),
      request(app).get(`/api/meetings/${MEETING_ID}/summary`).set('Authorization', 'Bearer part'),
      request(app).get(`/api/meetings/${MEETING_ID}/comments`).set('Authorization', 'Bearer part'),
    ]);

    expect(mRes.status).toBe(200);
    expect(mRes.body.meeting.canManage).toBe(false);
    expect(mRes.body.meeting.participantCount).toBe(2);
    expect(tRes.status).toBe(200);
    expect(sRes.status).toBe(200);
    expect(cRes.status).toBe(200);
  });

  test('added participant CANNOT add or remove participants (403)', async () => {
    mockAuthAs(PARTICIPANT_USER);

    const addRes = await request(app)
      .post(`/api/meetings/${MEETING_ID}/participants`)
      .set('Authorization', 'Bearer part')
      .send({ userId: OUTSIDER_USER._id });
    const delRes = await request(app)
      .delete(`/api/meetings/${MEETING_ID}/participants/${PARTICIPANT_USER._id}`)
      .set('Authorization', 'Bearer part');

    expect(addRes.status).toBe(403);
    expect(delRes.status).toBe(403);
  });

  test('unauthorized non-participant CANNOT access private meeting data (403)', async () => {
    mockAuthAs(OUTSIDER_USER);

    const [mRes, tRes, sRes, cRes] = await Promise.all([
      request(app).get(`/api/meetings/${MEETING_ID}`).set('Authorization', 'Bearer out'),
      request(app).get(`/api/meetings/${MEETING_ID}/transcript`).set('Authorization', 'Bearer out'),
      request(app).get(`/api/meetings/${MEETING_ID}/summary`).set('Authorization', 'Bearer out'),
      request(app).get(`/api/meetings/${MEETING_ID}/comments`).set('Authorization', 'Bearer out'),
    ]);

    expect(mRes.status).toBe(403);
    expect(tRes.status).toBe(403);
    expect(sRes.status).toBe(403);
    expect(cRes.status).toBe(403);
  });

  test('unauthorized user CANNOT send reminder for another meeting task (403)', async () => {
    mockAuthAs(OUTSIDER_USER);
    ActionItem.findById.mockImplementation(() => ({
      populate: jest.fn(() => ({
        populate: jest.fn().mockResolvedValue({
          _id: '507f1f77bcf86cd799439088',
          meeting: sharedMeeting,
          assignee: { _id: PARTICIPANT_USER._id, email: PARTICIPANT_USER.email },
        }),
      })),
    }));

    const res = await request(app)
      .post('/api/tasks/507f1f77bcf86cd799439088/remind')
      .set('Authorization', 'Bearer out');

    expect(res.status).toBe(403);
  });
});
