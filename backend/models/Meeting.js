const mongoose = require('mongoose');
const { generateMeetingCode } = require('../utils/helpers');

const participantSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    email: { type: String, lowercase: true, trim: true, default: '' },
    name: { type: String, trim: true, default: '' },
    // 'participant' and 'viewer' retained for backwards compatibility with legacy records
    role: { type: String, enum: ['organizer', 'member', 'participant', 'viewer'], default: 'member' },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    inviteStatus: { type: String, enum: ['added', 'pending_email'], default: 'added' },
    addedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const meetingSchema = new mongoose.Schema(
  {
    meetingCode: {
      type: String,
      trim: true,
      uppercase: true,
      unique: true,
      sparse: true,
      index: true,
    },
    title: {
      type: String,
      required: [true, 'Meeting title is required'],
      trim: true,
      maxlength: 180,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 2500,
      default: '',
    },
    scheduledAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    durationSeconds: {
      type: Number,
      default: 0,
      min: 0,
    },
    admin: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    organizer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    participants: [participantSchema],
    status: {
      type: String,
      enum: ['scheduled', 'uploaded', 'queued', 'transcribing', 'analyzing', 'completed', 'failed'],
      default: 'scheduled',
      index: true,
    },
    processingProgress: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    processingMessage: {
      type: String,
      default: '',
      trim: true,
    },
    processingError: {
      type: String,
      default: '',
    },
    retryCount: {
      type: Number,
      default: 0,
    },
    lastProcessedAt: {
      type: Date,
      default: null,
    },
    recording: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Recording',
      default: null,
    },
    transcript: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Transcript',
      default: null,
    },
    summary: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Summary',
      default: null,
    },
    tags: [{ type: String, trim: true, maxlength: 40 }],
    waveformPeaks: [{ type: Number }],
    isArchived: {
      type: Boolean,
      default: false,
      index: true,
    },
    archivedAt: {
      type: Date,
      default: null,
    },
    endedAt: {
      type: Date,
      default: null,
    },
    summaryEmailSentAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

meetingSchema.pre('validate', function ensureMeetingCode(next) {
  if (!this.meetingCode) {
    this.meetingCode = generateMeetingCode();
  }
  if (!this.admin && this.organizer) {
    this.admin = this.organizer;
  }
  next();
});

meetingSchema.index({ title: 'text', description: 'text', tags: 'text' });
meetingSchema.index({ admin: 1, scheduledAt: -1 });
meetingSchema.index({ organizer: 1, scheduledAt: -1 });
meetingSchema.index({ 'participants.user': 1, scheduledAt: -1 });
meetingSchema.index({ 'participants.email': 1 });

module.exports = mongoose.model('Meeting', meetingSchema);
