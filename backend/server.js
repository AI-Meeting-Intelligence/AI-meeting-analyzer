const { createServer } = require('http');
const { createApp } = require('./app');
const { env, getServiceStatus } = require('./config/env');
const { connectDB } = require('./config/db');
const { initFirebaseAdmin } = require('./config/firebase');
const { initQueue } = require('./services/queueService');
const { processMeetingPipeline } = require('./services/pipelineService');
const { initSocketServer } = require('./services/socketService');

async function startServer() {
  const app = createApp();

  initFirebaseAdmin();

  try {
    await connectDB();
  } catch (err) {
    console.error('[MongoDB] Connection failed:', err.message);
    console.warn('[Server] Continuing to start so /api/system/status remains accessible.');
  }

  await initQueue(processMeetingPipeline);

  const server = createServer(app);
  const io = initSocketServer(server);

  server.listen(env.port, () => {
    const statuses = getServiceStatus();
    console.log('');
    console.log('====================================================');
    console.log(`  Briefly API Server running on http://localhost:${env.port}`);
    console.log('----------------------------------------------------');
    Object.values(statuses).forEach((s) => {
      console.log(`  ${s.configured ? '[OK]' : '[SETUP NEEDED]'} ${s.label}`);
    });
    console.log('====================================================');
    console.log('');
  });

  const shutdown = () => {
    console.log('Shutting down Briefly API server gracefully...');
    // Socket.IO closes its connections and the attached HTTP server.
    io.close(() => process.exit(0));
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer();
