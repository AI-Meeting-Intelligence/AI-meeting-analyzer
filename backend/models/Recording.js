const mongoose = require('mongoose');

const recordingSchema = new mongoose.Schema(
  {
    meeting: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Meeting',
      required: true,
      unique: true,
      index: true,
    },
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    originalFilename: {
      type: String,
      required: true,
      trim: true,
    },
    mimeType: {
      type: String,
      required: true,
      trim: true,
    },
    resourceType: {
      type: String,
      enum: ['audio', 'video'],
      required: true,
    },
    fileSizeBytes: {
      type: Number,
      required: true,
      min: 0,
    },
    durationSeconds: {
      type: Number,
      default: 0,
      min: 0,
    },
    cloudinaryPublicId: {
      type: String,
      required: true,
      trim: true,
    },
    cloudinaryUrl: {
      type: String,
      required: true,
    },
    cloudinarySecureUrl: {
      type: String,
      required: true,
    },
    cloudinaryFormat: {
      type: String,
      default: '',
    },
    storageProvider: {
      type: String,
      enum: ['cloudinary'],
      default: 'cloudinary',
    },
    status: {
      type: String,
      enum: ['uploaded', 'processing', 'ready', 'failed'],
      default: 'uploaded',
    },
    audioExtracted: {
      type: Boolean,
      default: false,
    },
    waveformPeaks: [{ type: Number }],
  },
  { timestamps: true }
);

module.exports = mongoose.model('Recording', recordingSchema);
