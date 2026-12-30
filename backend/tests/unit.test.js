const {
  formatTimestamp,
  isValidEmail,
  normalizeEmailList,
  parsePagination,
  userCanAccessMeeting,
  userCanManageMeeting,
} = require('../utils/helpers');
const { groupWordsIntoSegments, buildSpeakersSummary } = require('../services/speechService');
const { validateAndNormalizeAnalysis, extractJsonObject } = require('../services/geminiService');
const { generatePdfReport, generateDocxReport } = require('../services/reportService');

describe('Core Helpers', () => {
  test('formatTimestamp formats seconds accurately', () => {
    expect(formatTimestamp(0)).toBe('00:00');
    expect(formatTimestamp(65)).toBe('01:05');
    expect(formatTimestamp(2526)).toBe('42:06');
    expect(formatTimestamp(3661)).toBe('01:01:01');
  });

  test('isValidEmail validates emails strictly', () => {
    expect(isValidEmail('user@company.com')).toBe(true);
    expect(isValidEmail('bad-email')).toBe(false);
    expect(isValidEmail('missing@domain')).toBe(false);
  });

  test('normalizeEmailList handles comma strings and objects', () => {
    const result = normalizeEmailList('alice@test.com, Bob Smith, bad');
    expect(result).toHaveLength(3);
    expect(result[0]).toEqual({ email: 'alice@test.com', name: '' });
    expect(result[1]).toEqual({ email: '', name: 'Bob Smith' });
  });

  test('parsePagination bounds page and limit safely', () => {
    expect(parsePagination({ page: '0', limit: '500' }, 20, 100)).toEqual({ page: 1, limit: 100, skip: 0 });
    expect(parsePagination({ page: '3', limit: '10' })).toEqual({ page: 3, limit: 10, skip: 20 });
  });

  test('meeting authorization honors admin, organizer, participant, and rejects outsiders', () => {
    const meeting = {
      admin: 'org1',
      organizer: 'org1',
      participants: [
        { user: 'part1', email: 'part@example.com', role: 'member' },
        { user: null, email: 'invitee@example.com', role: 'member' },
      ],
    };

    expect(userCanAccessMeeting({ _id: 'adm1', role: 'admin', email: 'a@x.com' }, meeting)).toBe(true);
    expect(userCanAccessMeeting({ _id: 'org1', role: 'organizer', email: 'o@x.com' }, meeting)).toBe(true);
    expect(userCanAccessMeeting({ _id: 'part1', role: 'member', email: 'p@x.com' }, meeting)).toBe(true);
    // Bound participant user ID cannot be accessed by a different user ID sharing the same email
    expect(userCanAccessMeeting({ _id: 'other', role: 'member', email: 'part@example.com' }, meeting)).toBe(false);
    // Unbound legacy email-only participant entry can still match by email
    expect(userCanAccessMeeting({ _id: 'legacy', role: 'member', email: 'invitee@example.com' }, meeting)).toBe(true);
    expect(userCanAccessMeeting({ _id: 'stranger', role: 'member', email: 's@x.com' }, meeting)).toBe(false);

    expect(userCanManageMeeting({ _id: 'adm1', role: 'admin' }, meeting)).toBe(true);
    expect(userCanManageMeeting({ _id: 'org1', role: 'organizer' }, meeting)).toBe(true);
    expect(userCanManageMeeting({ _id: 'part1', role: 'member' }, meeting)).toBe(false);
  });
});

describe('Speech Diarization Grouping', () => {
  test('groups consecutive words by speakerTag with offset timestamps', () => {
    const words = [
      { word: 'Hello', speakerTag: 1, startTime: { seconds: 1, nanos: 0 }, endTime: { seconds: 1, nanos: 500000000 } },
      { word: 'everyone.', speakerTag: 1, startTime: { seconds: 1, nanos: 500000000 }, endTime: { seconds: 2, nanos: 0 } },
      { word: 'Hi', speakerTag: 2, startTime: { seconds: 2, nanos: 200000000 }, endTime: { seconds: 2, nanos: 600000000 } },
      { word: 'team!', speakerTag: 2, startTime: { seconds: 2, nanos: 600000000 }, endTime: { seconds: 3, nanos: 0 } },
    ];

    const segs = groupWordsIntoSegments(words, 55, 0);
    expect(segs).toHaveLength(2);
    expect(segs[0].speakerLabel).toBe('Speaker 1');
    expect(segs[0].text).toBe('Hello everyone.');
    expect(segs[0].startSeconds).toBe(56);
    expect(segs[1].speakerLabel).toBe('Speaker 2');
    expect(segs[1].text).toBe('Hi team!');

    const speakers = buildSpeakersSummary(segs);
    expect(speakers).toHaveLength(2);
    expect(speakers[0].segmentCount).toBe(1);
    expect(speakers[1].label).toBe('Speaker 2');
  });
});

describe('Gemini Analysis Validation', () => {
  test('extractJsonObject parses fenced JSON blocks cleanly', () => {
    const parsed = extractJsonObject('```json\n{"shortSummary":"Hello"}\n```');
    expect(parsed.shortSummary).toBe('Hello');
  });

  test('validateAndNormalizeAnalysis preserves null assignees/deadlines and normalizes sentiment', () => {
    const result = validateAndNormalizeAnalysis({
      shortSummary: 'Team aligned on launch.',
      detailedSummary: 'Full summary.',
      keyPoints: [{ text: 'Pilot first', timestampSeconds: 120 }],
      conclusions: ['Ship pilot in two weeks'],
      decisions: [{ description: 'Start with 10% pilot', timestampSeconds: 522 }],
      sentiment: {
        overallLabel: 'Constructive',
        overallScore: 2.5, // should clamp to 1
        distribution: { positive: 60, neutral: 30, negative: 10 },
      },
      keywords: ['Pilot', 'Pilot', 'Onboarding'],
      actionItems: [
        { title: 'Verify analytics', assigneeName: 'Unknown', dueDateISO: 'not-a-date', priority: 'high' },
      ],
    });

    expect(result.sentiment.overallScore).toBe(1);
    expect(result.keywords).toEqual(['Pilot', 'Onboarding']);
    expect(result.actionItems[0].assigneeName).toBeNull();
    expect(result.actionItems[0].dueDateText).toBeNull();
    expect(result.actionItems[0].priority).toBe('high');
  });
});

describe('Report Export Generation (PDF & DOCX)', () => {
  const sampleMeeting = {
    title: 'Product Sync',
    scheduledAt: new Date('2026-10-24T10:00:00Z'),
    durationSeconds: 2526,
    status: 'completed',
    organizer: { displayName: 'Jamie Chen', email: 'jamie@example.com' },
    participants: [{ name: 'Maya Patel', email: 'maya@example.com' }],
  };
  const sampleSummary = {
    shortSummary: 'Aligned on a 10% pilot.',
    detailedSummary: 'Detailed notes about the pilot rollout.',
    keyPoints: [{ text: 'Gate rollout on tracking', timestampSeconds: 120 }],
    decisions: [{ description: 'Start 10% pilot', rationale: 'Lower risk', timestampSeconds: 522 }],
    sentiment: { overallLabel: 'Constructive', overallScore: 0.6 },
    keywords: ['Onboarding', 'Pilot'],
    categories: ['Product'],
  };
  const sampleTranscript = {
    segments: [{ speakerLabel: 'Speaker 1', startSeconds: 32, text: 'Let us focus on onboarding.' }],
  };
  const sampleTasks = [
    { title: 'Validate tracking events', assigneeName: null, dueDate: null, priority: 'high', status: 'todo' },
  ];

  test('generatePdfReport produces a valid PDF binary buffer', async () => {
    const buf = await generatePdfReport({
      meeting: sampleMeeting,
      summary: sampleSummary,
      transcript: sampleTranscript,
      actionItems: sampleTasks,
      includeTranscript: true,
    });
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.length).toBeGreaterThan(500);
    expect(buf.slice(0, 5).toString('utf8')).toBe('%PDF-');
  });

  test('generateDocxReport produces a valid DOCX ZIP buffer', async () => {
    const buf = await generateDocxReport({
      meeting: sampleMeeting,
      summary: sampleSummary,
      transcript: sampleTranscript,
      actionItems: sampleTasks,
      includeTranscript: true,
    });
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.length).toBeGreaterThan(1000);
    expect(buf[0]).toBe(0x50); // 'P'
    expect(buf[1]).toBe(0x4b); // 'K'
  });
});
