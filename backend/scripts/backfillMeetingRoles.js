const mongoose = require('mongoose');
const { env } = require('../config/env');
const Meeting = require('../models/Meeting');

/**
 * Safely backfills meeting-level Admin assignments and normalizes legacy
 * participant roles ('participant' / 'viewer' -> 'member') without deleting
 * any meetings, users, recordings, transcripts, or summaries.
 *
 * Never assigns Admin based on email alone — uses only the existing creator
 * reference (meeting.organizer).
 */
async function backfillMeetingRoles(MeetingModel = Meeting) {
  const meetings = await MeetingModel.find({
    $or: [
      { admin: { $exists: false } },
      { admin: null },
      { 'participants.role': { $in: ['participant', 'viewer'] } },
    ],
  }).select('_id admin organizer participants');

  let adminBackfilled = 0;
  let participantRolesNormalized = 0;

  for (const meeting of meetings) {
    const setOps = {};
    let modified = false;

    if (!meeting.admin && meeting.organizer) {
      setOps.admin = meeting.organizer;
      adminBackfilled += 1;
      modified = true;
    }

    const participants = Array.isArray(meeting.participants) ? meeting.participants : [];
    let normalizedThisMeeting = false;
    const updatedParticipants = participants.map((p) => {
      const obj = p.toObject ? p.toObject() : { ...p };
      if (obj.role === 'participant' || obj.role === 'viewer' || !obj.role) {
        obj.role = 'member';
        normalizedThisMeeting = true;
        participantRolesNormalized += 1;
      }
      return obj;
    });

    if (normalizedThisMeeting) {
      setOps.participants = updatedParticipants;
      modified = true;
    }

    if (modified) {
      await MeetingModel.updateOne({ _id: meeting._id }, { $set: setOps });
    }
  }

  return {
    scanned: meetings.length,
    adminBackfilled,
    participantRolesNormalized,
  };
}

if (require.main === module) {
  (async () => {
    if (!env.mongoUri) {
      console.error('MONGODB_URI is not configured in backend/.env.');
      process.exit(1);
    }
    await mongoose.connect(env.mongoUri);
    try {
      const result = await backfillMeetingRoles(Meeting);
      console.log(
        `[Backfill Roles] Scanned ${result.scanned} meeting(s); set admin on ${result.adminBackfilled}; normalized ${result.participantRolesNormalized} legacy participant role(s).`
      );
    } finally {
      await mongoose.disconnect();
    }
  })().catch((err) => {
    console.error('[Backfill Roles] Failed:', err.message);
    process.exit(1);
  });
}

module.exports = { backfillMeetingRoles };
