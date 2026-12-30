const mongoose = require('mongoose');

const summarySchema = new mongoose.Schema(
  {
    meeting: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Meeting',
      required: true,
      unique: true,
      index: true,
    },
    shortSummary: { type: String, default: '' },
    detailedSummary: { type: String, default: '' },
    overview: { type: String, default: '' },
    keyPoints: [
      {
        text: { type: String, required: true },
        topic: { type: String, default: '' },
        timestampSeconds: { type: Number, default: null },
        _id: false,
      },
    ],
    conclusions: [{ type: String }],
    decisions: [
      {
        description: { type: String, required: true },
        rationale: { type: String, default: '' },
        speakerLabel: { type: String, default: '' },
        timestampSeconds: { type: Number, default: null },
        confirmed: { type: Boolean, default: true },
        _id: false,
      },
    ],
    sentiment: {
      overallLabel: {
        type: String,
        enum: ['Positive', 'Constructive', 'Neutral', 'Mixed', 'Tense', 'Negative'],
        default: 'Neutral',
      },
      overallScore: { type: Number, min: -1, max: 1, default: 0 },
      explanation: { type: String, default: '' },
      distribution: {
        positive: { type: Number, default: 0 },
        neutral: { type: Number, default: 100 },
        negative: { type: Number, default: 0 },
      },
      segments: [
        {
          segmentId: { type: String, default: '' },
          speakerLabel: { type: String, default: '' },
          timestampSeconds: { type: Number, default: null },
          sentiment: { type: String, enum: ['positive', 'neutral', 'negative', 'constructive'], default: 'neutral' },
          score: { type: Number, default: 0 },
          reason: { type: String, default: '' },
          _id: false,
        },
      ],
    },
    keywords: [{ type: String, trim: true }],
    topics: [
      {
        name: { type: String, required: true },
        relevance: { type: Number, min: 0, max: 100, default: 50 },
        summary: { type: String, default: '' },
        _id: false,
      },
    ],
    categories: [{ type: String, trim: true }],
    aiModel: { type: String, default: '' },
    generatedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Summary', summarySchema);
