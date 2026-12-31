const { createServer } = require('http');
const { io: connectClient } = require('socket.io-client');

jest.mock('../config/firebase', () => ({ getFirebaseAuth: jest.fn() }));
jest.mock('../models/User', () => ({ findOne: jest.fn() }));
jest.mock('../models/Notification', () => ({
  create: jest.fn(),
  insertMany: jest.fn(),
}));
jest.mock('../services/emailService', () => ({
  isEmailConfigured: jest.fn(() => false),
  sendTaskAssignmentEmail: jest.fn(),
}));

const { getFirebaseAuth } = require('../config/firebase');
const { env } = require('../config/env');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { initSocketServer, emitNotificationChanged } = require('../services/socketService');
const { createNotification, notifyMeetingUsers } = require('../services/notificationService');

let server;
let socketServer;
let url;
let clients;
const originalFrontend = env.frontendUrl;

function newClient(auth, origin = 'http://localhost:5173') {
  const client = connectClient(url, {
    auth, transports: ['websocket'], extraHeaders: { Origin: origin },
    forceNew: true, reconnection: false, autoConnect: false,
  });
  clients.push(client);
  return client;
}

function connected(auth) {
  const client = newClient(auth);
  return new Promise((resolve, reject) => {
    client.once('connect', () => resolve(client));
    client.once('connect_error', reject);
    client.connect();
  });
}

function connectionError(auth, origin) {
  const client = newClient(auth, origin);
  return new Promise((resolve, reject) => {
    client.once('connect', () => reject(new Error('Unexpected connection')));
    client.once('connect_error', resolve);
    client.connect();
  });
}

function nextEvent(client) {
  return new Promise((resolve) => client.once('notifications:changed', resolve));
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

beforeEach(async () => {
  env.frontendUrl = 'http://localhost:5173';
  clients = [];
  getFirebaseAuth.mockReturnValue({
    verifyIdToken: jest.fn(async (token) => {
      if (!['alice', 'bob', 'disabled'].includes(token)) throw new Error('Invalid token');
      return { uid: token, exp: Math.floor(Date.now() / 1000) + 60 };
    }),
  });
  User.findOne.mockImplementation(({ firebaseUid, isActive }) => ({
    select: () => ({
      lean: async () => isActive && firebaseUid !== 'disabled'
        ? { _id: firebaseUid + '-id' } : null,
    }),
  }));
  server = createServer();
  socketServer = initSocketServer(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
  for (const client of clients) client.disconnect();
  await new Promise((resolve) => socketServer.close(resolve));
  env.frontendUrl = originalFrontend;
  jest.clearAllMocks();
});

test('rejects missing, invalid, and disabled-user credentials', async () => {
  for (const auth of [{}, { token: 'invalid' }, { token: 'disabled' }]) {
    const error = await connectionError(auth);
    expect(error.message).toBe('Authentication required');
  }
});

test('rejects a browser from an unconfigured origin', async () => {
  const error = await connectionError({ token: 'alice' }, 'https://unapproved.example');
  expect(error).toBeInstanceOf(Error);
});

test('notifies only the authenticated recipient, not another user', async () => {
  const alice = await connected({ token: 'alice' });
  // Supplying an arbitrary recipient ID must not affect authenticated room membership.
  const bob = await connected({ token: 'bob', userId: 'alice-id' });
  const bobEvent = jest.fn();
  bob.on('notifications:changed', bobEvent);
  const received = nextEvent(alice);
  emitNotificationChanged('alice-id');
  await received;
  await delay(100);
  expect(bobEvent).not.toHaveBeenCalled();
});

test('single notifications are persisted and then delivered', async () => {
  const alice = await connected({ token: 'alice' });
  Notification.create.mockImplementation(async (doc) => ({ ...doc, _id: 'notification-id' }));
  const received = nextEvent(alice);
  const saved = await createNotification({
    recipient: 'alice-id', title: 'Task assigned', message: 'Test notification',
  });
  expect(saved._id).toBe('notification-id');
  expect(Notification.create).toHaveBeenCalledTimes(1);
  await received;
});

test('bulk notifications go to each saved recipient', async () => {
  const alice = await connected({ token: 'alice' });
  const bob = await connected({ token: 'bob' });
  Notification.insertMany.mockImplementation(async (docs) => docs);
  const received = Promise.all([nextEvent(alice), nextEvent(bob)]);
  const saved = await notifyMeetingUsers({
    meeting: { _id: 'meeting-id', admin: 'alice-id', participants: [{ user: 'bob-id' }] },
    type: 'summary_ready', title: 'Summary ready', message: 'Test summary',
  });
  expect(saved).toHaveLength(2);
  await received;
});
