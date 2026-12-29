const mongoose = require('mongoose');

const actionItemSchema = new mongoose.Schema(
  {
    meeting: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Meeting',
      default: null,
      index: true,
    },
    title: {
      type: String,
      required: [true, 'Task title is required'],
      trim: true,
      maxlength: 200,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: '',
    },
    assignee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    assigneeName: {
      type: String,
      trim: true,
      default: null,
    },
    assigneeEmail: {
      type: String,
      trim: true,
      lowercase: true,
      default: null,
    },
    dueDate: {
      type: Date,
      default: null,
      index: true,
    },
    priority: {
      type: String,
      enum: ['low', 'medium', 'high', 'urgent'],
      default: 'medium',
      index: true,
    },
    status: {
      type: String,
      enum: ['todo', 'in_progress', 'done', 'cancelled'],
      default: 'todo',
      index: true,
    },
    source: {
      type: String,
      enum: ['ai_extracted', 'manual'],
      default: 'manual',
    },
    sourceTimestampSeconds: {
      type: Number,
      default: null,
    },
    sourceQuote: {
      type: String,
      default: '',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    reminderSentAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

actionItemSchema.index({ title: 'text', description: 'text' });

module.exports = mongoose.model('ActionItem', actionItemSchema);
