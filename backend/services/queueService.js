const { env } = require('../config/env');

let queueInstance = null;
let workerInstance = null;
let activeProcessor = null;
const inProcessRunning = new Set();

async function initQueue(processorFn) {
  activeProcessor = processorFn;

  if (!env.redisUrl) {
    console.log('[Queue] REDIS_URL not set — using built-in in-process async job runner.');
    return { mode: 'in-process' };
  }

  try {
    const { Queue, Worker } = require('bullmq');
    const IORedis = require('ioredis');
    const connection = new IORedis(env.redisUrl, { maxRetriesPerRequest: null });

    queueInstance = new Queue('meeting-processing', { connection });
    workerInstance = new Worker(
      'meeting-processing',
      async (job) => {
        await processorFn(job.data);
      },
      { connection, concurrency: 2 }
    );

    workerInstance.on('failed', (job, err) => {
      console.error(`[Queue] BullMQ job ${job?.id} failed:`, err.message);
    });

    console.log('[Queue] BullMQ + Redis worker initialized.');
    return { mode: 'bullmq' };
  } catch (err) {
    console.warn('[Queue] Redis/BullMQ unavailable, falling back to in-process runner:', err.message);
    queueInstance = null;
    return { mode: 'in-process' };
  }
}

async function enqueueMeetingProcessing(payload) {
  const key = String(payload.meetingId);

  if (queueInstance) {
    const jobId = `meeting-${key}-${Date.now()}`;
    await queueInstance.add('process-meeting', payload, {
      jobId,
      attempts: 3,
      backoff: { type: 'exponential', delay: 5000 },
      removeOnComplete: true,
      removeOnFail: false,
    });
    return { mode: 'bullmq', jobId };
  }

  if (inProcessRunning.has(key)) {
    return { mode: 'in-process', skipped: true, reason: 'Already processing' };
  }

  inProcessRunning.add(key);
  setImmediate(async () => {
    try {
      await activeProcessor(payload);
    } catch (err) {
      console.error(`[Queue] In-process job failed for meeting ${key}:`, err.message);
    } finally {
      inProcessRunning.delete(key);
    }
  });

  return { mode: 'in-process', queued: true };
}

module.exports = { initQueue, enqueueMeetingProcessing };
