const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const ffmpegStatic = require('ffmpeg-static');

const {
  probeMedia,
  extractMonoWav,
  extractAudioForGemini,
  splitAudioIntoChunks,
  computeWaveformPeaksFromWav,
} = require('../services/mediaService');
const {
  getAudioMimeType,
  parseTimestampToSeconds,
  normalizeAnonymousSpeaker,
  normalizeGeminiTranscription,
} = require('../services/geminiService');
const { initQueue, enqueueMeetingProcessing } = require('../services/queueService');
const { getServiceStatus } = require('../config/env');
const { sendEmail } = require('../services/emailService');
const Notification = require('../models/Notification');
const { notifyMeetingUsers, notifyTaskAssigned } = require('../services/notificationService');

function generateToneMedia(outPath, { duration = 5, formatArgs = [], includeVideo = false, includeAudio = true } = {}) {
  const args = ['-y'];
  if (includeVideo) {
    args.push('-f', 'lavfi', '-i', `color=c=blue:s=160x120:d=${duration}:r=10`);
  }
  if (includeAudio) {
    args.push('-f', 'lavfi', '-i', `sine=frequency=440:duration=${duration}`);
  }
  args.push(...formatArgs);
  if (includeVideo) {
    args.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p');
  }
  if (includeAudio && !formatArgs.includes('-c:a')) {
    // Allow ffmpeg default codec for container
  }
  args.push(outPath);
  execFileSync(ffmpegStatic, args, { stdio: 'ignore' });
}

describe('FFmpeg Multi-Format Extraction & Long Recording Splitting', () => {
  let tempDir;

  beforeAll(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'briefly-media-test-'));
  });

  afterAll(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  const audioCases = [
    { name: 'wav', file: 'sample.wav', formatArgs: ['-c:a', 'pcm_s16le'] },
    { name: 'mp3', file: 'sample.mp3', formatArgs: ['-c:a', 'libmp3lame'] },
    { name: 'm4a', file: 'sample.m4a', formatArgs: ['-c:a', 'aac'] },
    { name: 'ogg', file: 'sample.ogg', formatArgs: ['-c:a', 'libvorbis'] },
    { name: 'flac', file: 'sample.flac', formatArgs: ['-c:a', 'flac'] },
    { name: 'webm-audio', file: 'sample.webm', formatArgs: ['-c:a', 'libopus'] },
  ];

  test.each(audioCases)(
    'probes and extracts mono 16kHz MP3 for Gemini from %s',
    async ({ name, file, formatArgs }) => {
      const src = path.join(tempDir, file);
      const outMp3 = path.join(tempDir, `${name}-out.mp3`);
      const outWav = path.join(tempDir, `${name}-out.wav`);

      generateToneMedia(src, { duration: 4, formatArgs });

      const probe = await probeMedia(src);
      expect(probe.hasAudio).toBe(true);
      expect(probe.durationSeconds).toBeGreaterThanOrEqual(3);

      const extracted = await extractAudioForGemini(src, outMp3, { sampleRate: 16000, bitrate: '48k' });
      expect(fs.existsSync(extracted.outputPath)).toBe(true);
      expect(fs.statSync(extracted.outputPath).size).toBeGreaterThan(1000);

      const mp3Probe = await probeMedia(outMp3);
      expect(mp3Probe.hasAudio).toBe(true);
      expect(mp3Probe.hasVideo).toBe(false);

      await extractMonoWav(src, outWav, 16000);
      const peaks = computeWaveformPeaksFromWav(outWav, 32);
      expect(peaks).toHaveLength(32);
      expect(peaks.every((p) => p >= 0.12 && p <= 1)).toBe(true);
    },
    30000
  );

  test('extracts audio track from MP4 video recording', async () => {
    const srcVideo = path.join(tempDir, 'meeting.mp4');
    const outMp3 = path.join(tempDir, 'meeting-audio.mp3');

    generateToneMedia(srcVideo, {
      duration: 5,
      includeVideo: true,
      includeAudio: true,
      formatArgs: ['-c:a', 'aac'],
    });

    const probe = await probeMedia(srcVideo);
    expect(probe.hasVideo).toBe(true);
    expect(probe.hasAudio).toBe(true);

    const extracted = await extractAudioForGemini(srcVideo, outMp3);
    expect(extracted.hasVideo).toBe(true);
    expect(fs.existsSync(outMp3)).toBe(true);

    const mp3Probe = await probeMedia(outMp3);
    expect(mp3Probe.hasVideo).toBe(false);
    expect(mp3Probe.hasAudio).toBe(true);
  }, 30000);

  test('rejects video file that has no audio stream', async () => {
    const silentVideo = path.join(tempDir, 'silent-video.mp4');
    const outMp3 = path.join(tempDir, 'silent-out.mp3');

    generateToneMedia(silentVideo, {
      duration: 2,
      includeVideo: true,
      includeAudio: false,
    });

    await expect(extractAudioForGemini(silentVideo, outMp3)).rejects.toThrow(
      /does not contain an audio stream/i
    );
  }, 30000);

  test('splits a long recording (125s) into chunks with cumulative offsets', async () => {
    const longMp3 = path.join(tempDir, 'long-recording.mp3');
    const chunksDir = path.join(tempDir, 'chunks');

    generateToneMedia(longMp3, {
      duration: 125,
      formatArgs: ['-ar', '16000', '-ac', '1', '-b:a', '48k', '-c:a', 'libmp3lame'],
    });

    const fullSize = fs.statSync(longMp3).size;
    expect(fullSize).toBeLessThan(1024 * 1024); // ~750 KB for 125s @ 48kbps mono

    const chunks = await splitAudioIntoChunks(longMp3, chunksDir, 50);
    expect(chunks.length).toBe(3);
    expect(chunks[0].offsetSeconds).toBe(0);
    expect(chunks[1].offsetSeconds).toBeGreaterThanOrEqual(48);
    expect(chunks[2].offsetSeconds).toBeGreaterThanOrEqual(96);
    const totalDur = chunks.reduce((acc, c) => acc + c.durationSeconds, 0);
    expect(totalDur).toBeGreaterThanOrEqual(120);
    expect(totalDur).toBeLessThanOrEqual(130);
    for (const chunk of chunks) {
      expect(fs.existsSync(chunk.path)).toBe(true);
      expect(getAudioMimeType(chunk.path)).toBe('audio/mp3');
    }
  }, 45000);
});

describe('Gemini Audio Transcription Normalization & Diarization Guardrails', () => {
  test('maps supported audio MIME types and rejects unknown extensions', () => {
    expect(getAudioMimeType('a.mp3')).toBe('audio/mp3');
    expect(getAudioMimeType('a.wav')).toBe('audio/wav');
    expect(getAudioMimeType('a.m4a')).toBe('audio/mp4');
    expect(getAudioMimeType('a.ogg')).toBe('audio/ogg');
    expect(getAudioMimeType('a.flac')).toBe('audio/flac');
    expect(getAudioMimeType('a.webm')).toBe('audio/webm');
    expect(getAudioMimeType('a.exe')).toBeNull();
  });

  test('parses numeric and clock timestamps safely', () => {
    expect(parseTimestampToSeconds(42.5)).toBe(42.5);
    expect(parseTimestampToSeconds('15')).toBe(15);
    expect(parseTimestampToSeconds('02:30')).toBe(150);
    expect(parseTimestampToSeconds('01:02:03')).toBe(3723);
    expect(parseTimestampToSeconds('invalid')).toBeNull();
  });

  test('forces anonymous Speaker N labels and never keeps invented names', () => {
    const map = new Map();
    expect(normalizeAnonymousSpeaker(null, 'Alice Johnson', map)).toEqual({
      speakerTag: 1,
      speakerLabel: 'Speaker 1',
    });
    expect(normalizeAnonymousSpeaker(null, 'Bob Smith', map)).toEqual({
      speakerTag: 2,
      speakerLabel: 'Speaker 2',
    });
    expect(normalizeAnonymousSpeaker(null, 'Alice Johnson', map)).toEqual({
      speakerTag: 1,
      speakerLabel: 'Speaker 1',
    });
    expect(normalizeAnonymousSpeaker(5, 'Guessed Name', map)).toEqual({
      speakerTag: 3,
      speakerLabel: 'Speaker 3',
    });
  });

  test('applies chunk offsets, clamps runaway timestamps, and handles silence honestly', () => {
    const result = normalizeGeminiTranscription(
      {
        languageCode: 'en-US',
        diarizationSupported: true,
        diarizationNotes: '',
        segments: [
          { speakerTag: 1, startSeconds: 1.5, endSeconds: 6.2, text: 'Hello team.' },
          { speakerTag: 2, startSeconds: 7.0, endSeconds: 999, text: 'Hi everyone.' },
          { speakerTag: 1, startSeconds: 8, endSeconds: 9, text: '   ' },
        ],
      },
      { offsetSeconds: 600, startIndex: 10, maxDurationSeconds: 50 }
    );

    expect(result.segments).toHaveLength(2);
    expect(result.segments[0]).toMatchObject({
      segmentId: 'seg_11',
      speakerTag: 1,
      speakerLabel: 'Speaker 1',
      startSeconds: 601.5,
      endSeconds: 606.2,
    });
    expect(result.segments[1]).toMatchObject({
      segmentId: 'seg_12',
      speakerTag: 2,
      speakerLabel: 'Speaker 2',
      startSeconds: 607,
      endSeconds: 650,
    });

    const silent = normalizeGeminiTranscription({
      languageCode: 'en-US',
      diarizationSupported: false,
      diarizationNotes: 'Only background silence detected.',
      segments: [],
    });
    expect(silent.segments).toEqual([]);
    expect(silent.diarizationSupported).toBe(false);
    expect(silent.diarizationNote).toMatch(/silence/i);
  });
});

describe('Initial Implementation Policy: Built-in Runner, Optional Services & Emails', () => {
  test('service status uses Gemini for transcription and marks Speech/SMTP/Redis optional', () => {
    const status = getServiceStatus();
    expect(status.transcription.provider).toBe('gemini');
    expect(status.speechToText.optional).toBe(true);
    expect(status.email.optional).toBe(true);
    expect(status.redis.mode).toBe('in-process');
  });

  test('sendEmail skips cleanly when SMTP is unconfigured', async () => {
    const res = await sendEmail({ to: 'test@example.com', subject: 'Hi', html: '<p>Hi</p>' });
    expect(res.sent).toBe(false);
    expect(res.reason).toMatch(/future feature/i);
  });

  test('in-process job runner queues jobs and prevents duplicate concurrent runs', async () => {
    const calls = [];
    let releaseFirst;
    const gate = new Promise((resolve) => {
      releaseFirst = resolve;
    });

    const mode = await initQueue(async (payload) => {
      calls.push(payload.meetingId);
      await gate;
    });
    expect(mode.mode).toBe('in-process');

    const first = await enqueueMeetingProcessing({ meetingId: 'mtg-1' });
    const dup = await enqueueMeetingProcessing({ meetingId: 'mtg-1' });
    expect(first).toEqual({ mode: 'in-process', queued: true });
    expect(dup.skipped).toBe(true);

    releaseFirst();
    await new Promise((r) => setTimeout(r, 50));
    expect(calls).toEqual(['mtg-1']);

    // After completion, same meetingId can be queued again
    const retry = await enqueueMeetingProcessing({ meetingId: 'mtg-1' });
    expect(retry.queued).toBe(true);
    await new Promise((r) => setTimeout(r, 50));
    expect(calls).toEqual(['mtg-1', 'mtg-1']);
  });

  test('in-app notifications create records for meeting updates and task assignments without SMTP', async () => {
    const insertSpy = jest.spyOn(Notification, 'insertMany').mockImplementation(async (docs) => docs);
    const createSpy = jest.spyOn(Notification, 'create').mockImplementation(async (doc) => ({ _id: 'n1', ...doc }));

    try {
      const meeting = {
        _id: '507f1f77bcf86cd799439020',
        organizer: { _id: 'u-org' },
        participants: [{ user: { _id: 'u-p1' } }, { user: { _id: 'u-p2' } }],
      };

      const bulk = await notifyMeetingUsers({
        meeting,
        excludeUserId: 'u-org',
        type: 'meeting_updated',
        title: 'Recording uploaded',
        message: 'New recording added.',
      });
      expect(insertSpy).toHaveBeenCalledTimes(1);
      expect(bulk.map((d) => d.recipient).sort()).toEqual(['u-p1', 'u-p2']);

      const taskNotif = await notifyTaskAssigned({
        task: { _id: 't1', title: 'Review notes', meeting: meeting._id },
        assigneeUser: { _id: 'u-p1', displayName: 'User One', email: 'u1@example.com' },
        meetingTitle: 'Sync',
      });
      expect(createSpy).toHaveBeenCalledTimes(1);
      expect(taskNotif.type).toBe('task_assigned');
      expect(taskNotif.recipient).toBe('u-p1');
    } finally {
      insertSpy.mockRestore();
      createSpy.mockRestore();
    }
  });
});
