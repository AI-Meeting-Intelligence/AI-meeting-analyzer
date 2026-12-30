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
  findByIdAndDelete: jest.fn(),
  create: jest.fn(),
  updateOne: jest.fn(),
  countDocuments: jest.fn(),
}));

jest.mock('../models/Recording', () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
  deleteOne: jest.fn(),
  deleteMany: jest.fn(),
}));

jest.mock('../models/Transcript', () => ({
  findOne: jest.fn(),
  deleteMany: jest.fn(),
}));

jest.mock('../models/Summary', () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  deleteMany: jest.fn(),
}));

jest.mock('../models/ActionItem', () => ({
  find: jest.fn(),
  findById: jest.fn(),
  aggregate: jest.fn(),
  deleteMany: jest.fn(),
}));

jest.mock('../models/Comment', () => ({
  find: jest.fn(),
  findById: jest.fn(),
  countDocuments: jest.fn(),
  deleteMany: jest.fn(),
}));

jest.mock('../models/ChatConversation', () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
  deleteOne: jest.fn(),
  deleteMany: jest.fn(),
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
  deleteMediaFromCloudinary: jest.fn().mockResolvedValue(true),
}));

jest.mock('../services/queueService', () => ({
  initQueue: jest.fn(),
  enqueueMeetingProcessing: jest.fn().mockResolvedValue({ mode: 'in-process', queued: true }),
}));

jest.mock('../services/geminiService', () => ({
  analyzeMeetingTranscript: jest.fn(),
  answerMeetingQuestion: jest.fn().mockResolvedValue({
    answer: 'The pilot starts next Monday.',
    sources: [{ speakerLabel: 'Speaker 1', timestampSeconds: 45, excerpt: 'Pilot starts Monday.' }],
  }),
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
const Transcript = require('../models/Transcript');
const Summary = require('../models/Summary');
const ActionItem = require('../models/ActionItem');
const Comment = require('../models/Comment');
const ChatConversation = require('../models/ChatConversation');
const { probeMedia } = require('../services/mediaService');
const { uploadMediaToCloudinary, deleteMediaFromCloudinary } = require('../services/cloudinaryService');
const { enqueueMeetingProcessing } = require('../services/queueService');
const { backfillMeetingRoles } = require('../scripts/backfillMeetingRoles');
const {
  getUserMeetingRole,
  getMeetingPermissions,
  groupMeetingParticipants,
} = require('../utils/helpers');
const { createApp } = require('../app');

const app = createApp();

const CREATOR_ADMIN = {
  _id: '507f1f77bcf86cd799439101',
  firebaseUid: 'fb-creator',
  email: 'creator@company.com',
  displayName: 'Clara Creator',
  role: 'organizer', // global role is organizer, NOT global admin
  isActive: true,
  save: jest.fn().mockResolvedValue(true),
};

const MEETING_ORG = {
  _id: '507f1f77bcf86cd799439102',
  firebaseUid: 'fb-morg',
  email: 'morg@company.com',
  displayName: 'Marcus Org',
  role: 'member', // global role is member, but assigned Organizer on this meeting!
  isActive: true,
  save: jest.fn().mockResolvedValue(true),
};

const TEAM_MEMBER = {
  _id: '507f1f77bcf86cd799439103',
  firebaseUid: 'fb-mem',
  email: 'ella@company.com',
  displayName: 'Ella Employee',
  role: 'organizer', // global role is organizer, but assigned Team Member on this meeting!
  isActive: true,
  save: jest.fn().mockResolvedValue(true),
};

const OUTSIDER = {
  _id: '507f1f77bcf86cd799439104',
  firebaseUid: 'fb-outsider',
  email: 'outsider@company.com',
  displayName: 'Owen Outsider',
  role: 'organizer',
  isActive: true,
  save: jest.fn().mockResolvedValue(true),
};

const NEW_USER = {
  _id: '507f1f77bcf86cd799439105',
  firebaseUid: 'fb-new',
  email: 'nina@company.com',
  displayName: 'Nina New',
  role: 'member',
  isActive: true,
  save: jest.fn().mockResolvedValue(true),
};

const ALL_USERS = [CREATOR_ADMIN, MEETING_ORG, TEAM_MEMBER, OUTSIDER, NEW_USER];
const MEETING_ID = '507f1f77bcf86cd799439199';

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

function makeThenableMeeting(doc) {
  const p = Promise.resolve(doc);
  p.populate = jest.fn(() => p);
  p.select = jest.fn(() => p);
  p.lean = jest.fn(() => Promise.resolve(doc));
  return p;
}

function makeMeetingState(overrides = {}) {
  const doc = {
    _id: MEETING_ID,
    meetingCode: 'BRF-ROLE-TEST',
    title: 'Quarterly Planning',
    description: 'Planning session',
    scheduledAt: new Date('2026-12-20T10:00:00Z'),
    admin: { ...CREATOR_ADMIN },
    organizer: { ...CREATOR_ADMIN },
    participants: [
      {
        user: { ...MEETING_ORG },
        email: MEETING_ORG.email,
        name: MEETING_ORG.displayName,
        role: 'organizer',
        inviteStatus: 'added',
      },
      {
        user: { ...TEAM_MEMBER },
        email: TEAM_MEMBER.email,
        name: TEAM_MEMBER.displayName,
        role: 'member',
        inviteStatus: 'added',
      },
    ],
    status: 'uploaded',
    isArchived: false,
    recording: '507f1f77bcf86cd799439188',
    save: jest.fn().mockResolvedValue(true),
    populate: jest.fn(async () => doc),
    toObject: () => ({ ...doc }),
    ...overrides,
  };
  return doc;
}

function authAs(user) {
  getFirebaseAuth.mockReturnValue({
    verifyIdToken: jest.fn().mockResolvedValue({ uid: user.firebaseUid, email: user.email }),
  });
  User.findOne.mockImplementation((query) => {
    if (query.firebaseUid) {
      return Promise.resolve(ALL_USERS.find((u) => u.firebaseUid === query.firebaseUid) || null);
    }
    const foundById = query._id ? ALL_USERS.find((u) => u._id === String(query._id)) : null;
    const foundByEmail = query.email ? ALL_USERS.find((u) => u.email === String(query.email).toLowerCase()) : null;
    const target = foundById || foundByEmail || null;
    return { select: () => ({ lean: () => Promise.resolve(target) }) };
  });
  User.findById.mockImplementation((id) => {
    const target = ALL_USERS.find((u) => u._id === String(id)) || null;
    return { select: () => ({ lean: () => Promise.resolve(target) }) };
  });
}

describe('Meeting-Level Roles, Permissions & Backfill', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    enqueueMeetingProcessing.mockResolvedValue({ mode: 'in-process', queued: true });
    deleteMediaFromCloudinary.mockResolvedValue(true);
    probeMedia.mockResolvedValue({ durationSeconds: 120, hasAudio: true, hasVideo: false });
    uploadMediaToCloudinary.mockResolvedValue({
      publicId: 'briefly/test-rec',
      url: 'http://example.com/rec.mp3',
      secureUrl: 'https://example.com/rec.mp3',
      format: 'mp3',
      bytes: 1024,
      durationSeconds: 120,
      resourceType: 'audio',
    });
  });

  test('Meeting creator automatically becomes Admin and never changes global role', async () => {
    authAs(CREATOR_ADMIN);
    Meeting.create.mockImplementation(async (doc) => {
      const created = {
        _id: MEETING_ID,
        ...doc,
        populate: jest.fn().mockResolvedValue(true),
        toObject() {
          return { _id: MEETING_ID, ...doc };
        },
      };
      return created;
    });

    const res = await request(app)
      .post('/api/meetings')
      .set('Authorization', 'Bearer creator-token')
      .send({
        title: 'Design Kickoff',
        participants: [{ user: NEW_USER._id, email: NEW_USER.email, role: 'admin' }], // attempted admin escalation
      });

    expect(res.status).toBe(201);
    expect(res.body.meeting.admin).toBe(CREATOR_ADMIN._id);
    expect(res.body.meeting.organizer).toBe(CREATOR_ADMIN._id);
    expect(res.body.meeting.myRole).toBe('admin');
    expect(res.body.meeting.myRoleLabel).toBe('Admin');
    expect(res.body.meeting.permissions.canManageParticipants).toBe(true);
    expect(res.body.meeting.permissions.canTransferOwnership).toBe(true);
    // Attempting to pass role:'admin' inside participants at creation is downgraded to 'member'
    expect(res.body.meeting.participants[0].role).toBe('member');
    expect(NEW_USER.role).toBe('member');
  });

  test('Admin can add Organizer and Team Member without changing their global roles', async () => {
    authAs(CREATOR_ADMIN);
    const meeting = makeMeetingState({ participants: [] });
    Meeting.findById.mockImplementation(() => makeThenableMeeting(meeting));

    const addOrg = await request(app)
      .post(`/api/meetings/${MEETING_ID}/participants`)
      .set('Authorization', 'Bearer creator-token')
      .send({ userId: MEETING_ORG._id, role: 'organizer' });

    expect(addOrg.status).toBe(201);
    expect(addOrg.body.groupedParticipants.organizers).toHaveLength(1);
    expect(MEETING_ORG.role).toBe('member'); // global role untouched

    const addMember = await request(app)
      .post(`/api/meetings/${MEETING_ID}/participants`)
      .set('Authorization', 'Bearer creator-token')
      .send({ userId: TEAM_MEMBER._id, role: 'member' });

    expect(addMember.status).toBe(201);
    expect(addMember.body.groupedParticipants.members).toHaveLength(1);
    expect(addMember.body.groupedParticipants.totalCount).toBe(3);
    expect(TEAM_MEMBER.role).toBe('organizer'); // global role untouched
  });

  test('Admin cannot assign another Admin via participant management & prevents duplicates', async () => {
    authAs(CREATOR_ADMIN);
    const meeting = makeMeetingState();
    Meeting.findById.mockImplementation(() => makeThenableMeeting(meeting));

    const assignAdminRes = await request(app)
      .post(`/api/meetings/${MEETING_ID}/participants`)
      .set('Authorization', 'Bearer creator-token')
      .send({ userId: NEW_USER._id, role: 'admin' });
    expect(assignAdminRes.status).toBe(400);
    expect(assignAdminRes.body.code).toBe('CANNOT_ASSIGN_ADMIN');

    const dupRes = await request(app)
      .post(`/api/meetings/${MEETING_ID}/participants`)
      .set('Authorization', 'Bearer creator-token')
      .send({ userId: TEAM_MEMBER._id, role: 'organizer' });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.code).toBe('DUPLICATE_PARTICIPANT');

    const selfRemoveRes = await request(app)
      .delete(`/api/meetings/${MEETING_ID}/participants/${CREATOR_ADMIN._id}`)
      .set('Authorization', 'Bearer creator-token');
    expect(selfRemoveRes.status).toBe(400);
    expect(selfRemoveRes.body.code).toBe('CANNOT_REMOVE_ONLY_ADMIN');
  });

  test('Admin can change participant role between Organizer and Team Member', async () => {
    authAs(CREATOR_ADMIN);
    const meeting = makeMeetingState();
    Meeting.findById.mockImplementation(() => makeThenableMeeting(meeting));

    const promoteRes = await request(app)
      .patch(`/api/meetings/${MEETING_ID}/participants/${TEAM_MEMBER._id}/role`)
      .set('Authorization', 'Bearer creator-token')
      .send({ role: 'organizer' });
    expect(promoteRes.status).toBe(200);
    expect(promoteRes.body.groupedParticipants.organizers).toHaveLength(2);
    expect(promoteRes.body.groupedParticipants.members).toHaveLength(0);

    const adminEscRes = await request(app)
      .patch(`/api/meetings/${MEETING_ID}/participants/${TEAM_MEMBER._id}/role`)
      .set('Authorization', 'Bearer creator-token')
      .send({ role: 'admin' });
    expect(adminEscRes.status).toBe(400);
    expect(adminEscRes.body.code).toBe('CANNOT_ASSIGN_ADMIN');
  });

  test('Meeting Organizer (even with global member role) CAN upload recordings & process, CANNOT manage participants/delete/archive', async () => {
    authAs(MEETING_ORG);
    const meeting = makeMeetingState();
    Meeting.findById.mockImplementation(() => makeThenableMeeting(meeting));
    Recording.findOne.mockResolvedValue({ _id: 'rec-1', meeting: MEETING_ID, status: 'uploaded' });
    Recording.findOneAndUpdate.mockResolvedValue({ _id: 'rec-1', meeting: MEETING_ID, originalFilename: 'sync.mp3' });

    const uploadRes = await request(app)
      .post(`/api/meetings/${MEETING_ID}/recording`)
      .set('Authorization', 'Bearer morg-token')
      .attach('recording', Buffer.from('mp3 bytes'), { filename: 'sync.mp3', contentType: 'audio/mpeg' });
    expect(uploadRes.status).toBe(201);

    const processRes = await request(app)
      .post(`/api/meetings/${MEETING_ID}/process`)
      .set('Authorization', 'Bearer morg-token');
    expect(processRes.status).toBe(202);

    const addPartRes = await request(app)
      .post(`/api/meetings/${MEETING_ID}/participants`)
      .set('Authorization', 'Bearer morg-token')
      .send({ userId: NEW_USER._id, role: 'member' });
    expect(addPartRes.status).toBe(403);

    const roleChangeRes = await request(app)
      .patch(`/api/meetings/${MEETING_ID}/participants/${TEAM_MEMBER._id}/role`)
      .set('Authorization', 'Bearer morg-token')
      .send({ role: 'organizer' });
    expect(roleChangeRes.status).toBe(403);

    const editRes = await request(app)
      .put(`/api/meetings/${MEETING_ID}`)
      .set('Authorization', 'Bearer morg-token')
      .send({ title: 'Renamed by Organizer' });
    expect(editRes.status).toBe(403);

    const archiveRes = await request(app)
      .post(`/api/meetings/${MEETING_ID}/archive`)
      .set('Authorization', 'Bearer morg-token');
    expect(archiveRes.status).toBe(403);

    const deleteRecRes = await request(app)
      .delete(`/api/meetings/${MEETING_ID}/recording`)
      .set('Authorization', 'Bearer morg-token');
    expect(deleteRecRes.status).toBe(403);

    const deleteMeetingRes = await request(app)
      .delete(`/api/meetings/${MEETING_ID}`)
      .set('Authorization', 'Bearer morg-token');
    expect(deleteMeetingRes.status).toBe(403);

    const transferRes = await request(app)
      .post(`/api/meetings/${MEETING_ID}/transfer-ownership`)
      .set('Authorization', 'Bearer morg-token')
      .send({ newAdminUserId: MEETING_ORG._id });
    expect(transferRes.status).toBe(403);
  });

  test('Team Member (even with global organizer role) is DENIED upload/transcript edit/participants/delete, CAN use Ask AI & update own task status', async () => {
    authAs(TEAM_MEMBER);
    const meeting = makeMeetingState();
    Meeting.findById.mockImplementation(() => makeThenableMeeting(meeting));
    Transcript.findOne.mockImplementation(() => makeChain({ segments: [{ speakerLabel: 'Speaker 1', startSeconds: 45, text: 'Pilot starts Monday.' }] }));
    Summary.findOne.mockImplementation(() => makeChain({ shortSummary: 'Pilot plan.' }));
    ActionItem.find.mockImplementation(() => makeChain([]));
    ChatConversation.findOne.mockResolvedValue(null);
    ChatConversation.findOneAndUpdate.mockResolvedValue({
      _id: 'chat-1',
      messages: [
        { role: 'user', content: 'When does the pilot start?' },
        { role: 'assistant', content: 'The pilot starts next Monday.' },
      ],
    });

    // Denied actions (even if frontend tries spoofing role: 'admin')
    const uploadRes = await request(app)
      .post(`/api/meetings/${MEETING_ID}/recording`)
      .set('Authorization', 'Bearer mem-token')
      .field('role', 'admin')
      .attach('recording', Buffer.from('mp3 bytes'), { filename: 'denied.mp3', contentType: 'audio/mpeg' });
    expect(uploadRes.status).toBe(403);

    const processRes = await request(app)
      .post(`/api/meetings/${MEETING_ID}/process`)
      .set('Authorization', 'Bearer mem-token')
      .send({ role: 'admin' });
    expect(processRes.status).toBe(403);

    const editTranscriptRes = await request(app)
      .put(`/api/meetings/${MEETING_ID}/transcript`)
      .set('Authorization', 'Bearer mem-token')
      .send({ segments: [{ text: 'Tampered' }], role: 'admin' });
    expect(editTranscriptRes.status).toBe(403);

    const addPartRes = await request(app)
      .post(`/api/meetings/${MEETING_ID}/participants`)
      .set('Authorization', 'Bearer mem-token')
      .send({ userId: NEW_USER._id, role: 'member' });
    expect(addPartRes.status).toBe(403);

    // Allowed: Ask AI
    const chatRes = await request(app)
      .post(`/api/meetings/${MEETING_ID}/chat`)
      .set('Authorization', 'Bearer mem-token')
      .send({ question: 'When does the pilot start?' });
    expect(chatRes.status).toBe(200);
    expect(chatRes.body.assistantMessage.content).toMatch(/Monday/);

    // Allowed: Update status of task assigned to self (title stays unchanged!)
    const taskDoc = {
      _id: '507f1f77bcf86cd799439177',
      meeting: MEETING_ID,
      title: 'Original Title',
      assignee: TEAM_MEMBER._id,
      createdBy: CREATOR_ADMIN._id,
      status: 'todo',
      save: jest.fn().mockResolvedValue(true),
      populate: jest.fn().mockResolvedValue(true),
    };
    ActionItem.findById.mockResolvedValue(taskDoc);
    const taskRes = await request(app)
      .put(`/api/tasks/${taskDoc._id}`)
      .set('Authorization', 'Bearer mem-token')
      .send({ status: 'in_progress', title: 'Hijacked Title' });
    expect(taskRes.status).toBe(200);
    expect(taskDoc.status).toBe('in_progress');
    expect(taskDoc.title).toBe('Original Title');
  });

  test('Unauthorized non-member is denied meeting access, Ask AI, and removed participant loses access immediately', async () => {
    const meeting = makeMeetingState();
    Meeting.findById.mockImplementation(() => makeThenableMeeting(meeting));

    // Outsider denied
    authAs(OUTSIDER);
    const outGet = await request(app).get(`/api/meetings/${MEETING_ID}`).set('Authorization', 'Bearer out');
    const outChat = await request(app)
      .post(`/api/meetings/${MEETING_ID}/chat`)
      .set('Authorization', 'Bearer out')
      .send({ question: 'Secrets?' });
    expect(outGet.status).toBe(403);
    expect(outChat.status).toBe(403);

    // Admin removes TEAM_MEMBER -> subsequent access is immediately 403
    authAs(CREATOR_ADMIN);
    const rmRes = await request(app)
      .delete(`/api/meetings/${MEETING_ID}/participants/${TEAM_MEMBER._id}`)
      .set('Authorization', 'Bearer creator-token');
    expect(rmRes.status).toBe(200);

    authAs(TEAM_MEMBER);
    const afterRmGet = await request(app).get(`/api/meetings/${MEETING_ID}`).set('Authorization', 'Bearer mem');
    expect(afterRmGet.status).toBe(403);
  });

  test('Admin ownership transfer moves Admin to target user, demotes previous Admin to Organizer, and keeps exactly one Admin', async () => {
    authAs(CREATOR_ADMIN);
    const meeting = makeMeetingState();
    Meeting.findById.mockImplementation(() => makeThenableMeeting(meeting));

    const res = await request(app)
      .post(`/api/meetings/${MEETING_ID}/transfer-ownership`)
      .set('Authorization', 'Bearer creator-token')
      .send({ newAdminUserId: MEETING_ORG._id });

    expect(res.status).toBe(200);
    expect(String(meeting.admin)).toBe(MEETING_ORG._id);
    expect(String(meeting.organizer)).toBe(MEETING_ORG._id);
    expect(res.body.groupedParticipants.admin.userId).toBe(MEETING_ORG._id);
    expect(res.body.groupedParticipants.organizers.some((p) => p.userId === CREATOR_ADMIN._id)).toBe(true);
    expect(res.body.myRole).toBe('organizer');
    // No duplicate entries for the new Admin
    expect(res.body.groupedParticipants.organizers.some((p) => p.userId === MEETING_ORG._id)).toBe(false);
    // Global roles unchanged
    expect(CREATOR_ADMIN.role).toBe('organizer');
    expect(MEETING_ORG.role).toBe('member');
  });

  test('Same user can have different meeting roles across different meetings', () => {
    const user = { _id: 'u1', email: 'u1@company.com', role: 'member' };
    const m1 = { admin: 'u1', organizer: 'u1', participants: [] };
    const m2 = { admin: 'u2', organizer: 'u2', participants: [{ user: 'u1', role: 'organizer' }] };
    const m3 = { admin: 'u2', organizer: 'u2', participants: [{ user: 'u1', role: 'member' }] };
    const m4 = { admin: 'u2', organizer: 'u2', participants: [] };

    expect(getUserMeetingRole(user, m1)).toBe('admin');
    expect(getUserMeetingRole(user, m2)).toBe('organizer');
    expect(getUserMeetingRole(user, m3)).toBe('member');
    expect(getUserMeetingRole(user, m4)).toBeNull();

    expect(getMeetingPermissions('admin').canManageParticipants).toBe(true);
    expect(getMeetingPermissions('organizer').canManageParticipants).toBe(false);
    expect(getMeetingPermissions('organizer').canManageRecording).toBe(true);
    expect(getMeetingPermissions('member').canManageRecording).toBe(false);
    expect(getMeetingPermissions('member').canAskAi).toBe(true);

    const grouped = groupMeetingParticipants({
      admin: { _id: 'u2', displayName: 'Boss', email: 'boss@company.com' },
      participants: [
        { user: { _id: 'u1', displayName: 'U1', email: 'u1@company.com' }, role: 'organizer' },
        { user: { _id: 'u3', displayName: 'U3', email: 'u3@company.com' }, role: 'viewer' },
      ],
    });
    expect(grouped.totalCount).toBe(3);
    expect(grouped.admin.roleLabel).toBe('Admin');
    expect(grouped.organizers).toHaveLength(1);
    expect(grouped.members).toHaveLength(1);
    expect(grouped.members[0].roleLabel).toBe('Employee');
  });

  test('backfillMeetingRoles safely assigns admin from organizer and normalizes legacy participant roles', async () => {
    const fakeModel = {
      find: jest.fn(() => ({
        select: jest.fn().mockResolvedValue([
          {
            _id: 'legacy-m1',
            admin: null,
            organizer: 'orig-owner-1',
            participants: [
              { user: 'p1', role: 'participant' },
              { user: 'p2', role: 'viewer' },
              { user: 'p3', role: 'organizer' },
            ],
          },
        ]),
      })),
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
    };

    const result = await backfillMeetingRoles(fakeModel);
    expect(result).toEqual({
      scanned: 1,
      adminBackfilled: 1,
      participantRolesNormalized: 2,
    });
    expect(fakeModel.updateOne).toHaveBeenCalledWith(
      { _id: 'legacy-m1' },
      {
        $set: {
          admin: 'orig-owner-1',
          participants: [
            { user: 'p1', role: 'member' },
            { user: 'p2', role: 'member' },
            { user: 'p3', role: 'organizer' },
          ],
        },
      }
    );
  });
});
