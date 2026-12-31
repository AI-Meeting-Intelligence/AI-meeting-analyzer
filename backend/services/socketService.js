const { Server } = require('socket.io');
const { env } = require('../config/env');
const { getFirebaseAuth } = require('../config/firebase');
const User = require('../models/User');

let io = null;
const NOTIFICATION_EVENT = 'notifications:changed';
const roomFor = (userId) => `user:${String(userId)}`;

function initSocketServer(httpServer) {
  const origins = env.frontendUrl.split(',').map((o) => o.trim()).filter(Boolean);

  io = new Server(httpServer, {
    transports: ['websocket'],
    maxHttpBufferSize: 16 * 1024,
    cors: { origin: origins, credentials: true },
    // WebSocket connections must also have their Origin checked.
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      callback(null, !origin || origins.includes(origin));
    },
  });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      const firebaseAuth = getFirebaseAuth();
      if (typeof token !== 'string' || !token || !firebaseAuth) {
        return next(new Error('Authentication required'));
      }

      // Verify the token (including revocation) and use the server-side user ID.
      const decoded = await firebaseAuth.verifyIdToken(token, true);
      const user = await User.findOne({
        firebaseUid: decoded.uid,
        isActive: true,
      }).select('_id').lean();

      if (!user || decoded.exp * 1000 <= Date.now()) {
        return next(new Error('Authentication required'));
      }

      socket.data.userId = String(user._id);
      socket.data.expiresAt = decoded.exp * 1000;
      return next();
    } catch {
      return next(new Error('Authentication required'));
    }
  });

  io.on('connection', (socket) => {
    socket.join(roomFor(socket.data.userId));

    // Force another authenticated handshake when this ID token expires.
    const expiryTimer = setTimeout(
      () => socket.disconnect(true),
      Math.max(0, socket.data.expiresAt - Date.now())
    );
    socket.on('disconnect', () => clearTimeout(expiryTimer));
  });

  console.log('[Socket.IO] Real-time notification server initialized.');
  return io;
}

function emitNotificationChanged(recipientId) {
  if (!io || !recipientId) return;

  try {
    // Send only an invalidation event. REST verifies access and retrieves data.
    io.to(roomFor(recipientId)).emit(NOTIFICATION_EVENT);
  } catch (err) {
    // Realtime delivery is best-effort; do not fail persisted notifications.
    console.warn('[Socket.IO] Notification event failed:', err.message);
  }
}

module.exports = { initSocketServer, emitNotificationChanged };
