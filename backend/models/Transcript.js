const mongoose = require('mongoose');

const transcriptSegmentSchema = new mongoose.Schema(
  {
    segmentId: { type: String, required: true },
    speakerTag: { type: Number, required: true, default: 1 },
    speakerLabel: { type: String, required: true, default: 'Speaker 1' },
    text: { type: String, required: true, trim: true },
    startSeconds: { type: Number, required: true, min: 0 },
    endSeconds: { type: Number, required: true, min: 0 },
    confidence: { type: Number, default: null },
  },
  { _id: false }
);

const speakerInfoSchema = new mongoose.Schema(
  {
    speakerTag: { type: Number, required: true },
    label: { type: String, required: true },
    displayName: { type: String, default: '' },
    role: { type: String, default: '' },
    color: { type: String, default: '#5741d9' },
    totalSeconds: { type: Number, default: 0 },
    segmentCount: { type: Number, default: 0 },
  },
  { _id: false }
);

const transcriptVersionSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    editedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    editedAt: { type: Date, default: Date.now },
    changeNote: { type: String, trim: true, maxlength: 300, default: '' },
    fullTextSnapshot: { type: String, required: true },
    segmentsSnapshot: [transcriptSegmentSchema],
  },
  { _id: false }
);

const transcriptSchema = new mongoose.Schema(
  {
    meeting: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Meeting',
      required: true,
      unique: true,
      index: true,
    },
    recording: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Recording',
      default: null,
    },
    languageCode: {
      type: String,
      default: 'en-US',
    },
    provider: {
      type: String,
      default: 'gemini',
    },
    aiModel: {
      type: String,
      default: '',
    },
    diarizationSupported: {
      type: Boolean,
      default: true,
    },
    diarizationNote: {
      type: String,
      default: '',
    },
    chunkCount: {
      type: Number,
      default: 1,
    },
    fullText: {
      type: String,
      default: '',
    },
    segments: [transcriptSegmentSchema],
    speakers: [speakerInfoSchema],
    wordCount: {
      type: Number,
      default: 0,
    },
    version: {
      type: Number,
      default: 1,
    },
    versions: [transcriptVersionSchema],
    lastEditedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    isEdited: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

transcriptSchema.index({ fullText: 'text' });

module.exports = mongoose.model('Transcript', transcriptSchema);
