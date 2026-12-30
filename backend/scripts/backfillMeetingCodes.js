const mongoose = require('mongoose');
const { env } = require('../config/env');
const Meeting = require('../models/Meeting');
const { generateMeetingCode } = require('../utils/helpers');

/**
 * Safely assigns unique readable Meeting IDs (BRF-XXXX-XXXX) to any existing
 * meeting documents that do not yet have one. Never modifies meetings that
 * already have a meetingCode or any unrelated fields.
 */
async function backfillMissingMeetingCodes(MeetingModel = Meeting, maxRetries = 5) {
  const missing = await MeetingModel.find({
    $or: [{ meetingCode: { $exists: false } }, { meetingCode: null }, { meetingCode: '' }],
  }).select('_id meetingCode');

  let updatedCount = 0;
  for (const meeting of missing) {
    let saved = false;
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      const candidate = generateMeetingCode();
      try {
        await MeetingModel.updateOne(
          {
            _id: meeting._id,
            $or: [{ meetingCode: { $exists: false } }, { meetingCode: null }, { meetingCode: '' }],
          },
          { $set: { meetingCode: candidate } }
        );
        updatedCount += 1;
        saved = true;
        break;
      } catch (err) {
        if (err && err.code === 11000 && attempt < maxRetries - 1) {
          continue; // retry on rare collision
        }
        throw err;
      }
    }
    if (!saved) {
      throw new Error(`Could not assign unique meetingCode for meeting ${meeting._id}`);
    }
  }

  return { scanned: missing.length, updated: updatedCount };
}

if (require.main === module) {
  (async () => {
    if (!env.mongoUri) {
      console.error('MONGODB_URI is not configured in backend/.env.');
      process.exit(1);
    }
    await mongoose.connect(env.mongoUri);
    try {
      const result = await backfillMissingMeetingCodes(Meeting);
      console.log(`[Backfill] Scanned ${result.scanned} meeting(s) missing meetingCode; updated ${result.updated}.`);
    } finally {
      await mongoose.disconnect();
    }
  })().catch((err) => {
    console.error('[Backfill] Failed:', err.message);
    process.exit(1);
  });
}

module.exports = { backfillMissingMeetingCodes };
