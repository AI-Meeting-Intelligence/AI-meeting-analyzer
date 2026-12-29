const mongoose = require('mongoose');

const sourceCitationSchema = new mongoose.Schema(
  {
    segmentId: { type: String, default: '' },
    speakerLabel: { type: String, default: '' },
    timestampSeconds: { type: Number, default: null },
    excerpt: { type: String, default: '' },
  },
  { _id: false }
);

const chatMessageSchema = new mongoose.Schema(
  {
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, required: true },
    sources: [sourceCitationSchema],
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const chatConversationSchema = new mongoose.Schema(
  {
    meeting: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Meeting',
      required: true,
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    messages: [chatMessageSchema],
    lastMessageAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

chatConversationSchema.index({ meeting: 1, user: 1 }, { unique: true });

module.exports = mongoose.model('ChatConversation', chatConversationSchema);
