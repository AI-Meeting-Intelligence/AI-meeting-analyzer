const fs = require('fs');
const path = require('path');
const speech = require('@google-cloud/speech').v1p1beta1;
const { Storage } = require('@google-cloud/storage');
const { env } = require('../config/env');
const { ApiError, getSpeakerColor, buildSpeakersSummary } = require('../utils/helpers');

function isSpeechConfigured() {
  if (!env.speech.credentialsPath) return false;
  const resolved = path.isAbsolute(env.speech.credentialsPath)
    ? env.speech.credentialsPath
    : path.resolve(__dirname, '..', env.speech.credentialsPath);
  return fs.existsSync(resolved);
}

function getSpeechClient() {
  if (!isSpeechConfigured()) {
    throw new ApiError(
      503,
      'Google Cloud Speech-to-Text is not configured yet. Set GOOGLE_APPLICATION_CREDENTIALS in backend/.env to your service account JSON key path.',
      'SPEECH_NOT_CONFIGURED'
    );
  }
  const keyFilename = path.isAbsolute(env.speech.credentialsPath)
    ? env.speech.credentialsPath
    : path.resolve(__dirname, '..', env.speech.credentialsPath);

  return new speech.SpeechClient({ keyFilename });
}

function getStorageClient() {
  const keyFilename = path.isAbsolute(env.speech.credentialsPath)
    ? env.speech.credentialsPath
    : path.resolve(__dirname, '..', env.speech.credentialsPath);
  return new Storage({ keyFilename });
}

function parseGoogleDuration(dur) {
  if (!dur) return 0;
  const seconds = Number(dur.seconds || 0);
  const nanos = Number(dur.nanos || 0) / 1e9;
  return Number((seconds + nanos).toFixed(2));
}

function groupWordsIntoSegments(words = [], offsetSeconds = 0, startIndex = 0) {
  if (!words.length) return [];

  const segments = [];
  let currentSpeaker = words[0].speakerTag || 1;
  let currentWords = [];
  let segStart = parseGoogleDuration(words[0].startTime) + offsetSeconds;
  let segEnd = parseGoogleDuration(words[0].endTime) + offsetSeconds;

  const flush = () => {
    if (!currentWords.length) return;
    const text = currentWords.join(' ').replace(/\s+([.,!?;:])/g, '$1').trim();
    if (!text) return;
    segments.push({
      segmentId: `seg_${startIndex + segments.length + 1}`,
      speakerTag: currentSpeaker,
      speakerLabel: `Speaker ${currentSpeaker}`,
      text,
      startSeconds: Number(segStart.toFixed(2)),
      endSeconds: Number(Math.max(segEnd, segStart).toFixed(2)),
      confidence: null,
    });
  };

  for (const w of words) {
    const tag = w.speakerTag || currentSpeaker || 1;
    const wStart = parseGoogleDuration(w.startTime) + offsetSeconds;
    const wEnd = parseGoogleDuration(w.endTime) + offsetSeconds;

    if (tag !== currentSpeaker && currentWords.length > 0) {
      flush();
      currentSpeaker = tag;
      currentWords = [];
      segStart = wStart;
    }

    currentWords.push(w.word);
    segEnd = wEnd;
  }

  flush();
  return segments;
}

function extractResultsToSegments(results = [], offsetSeconds = 0, startIndex = 0) {
  if (!results.length) return [];

  // In diarization responses, the last result contains all words with speakerTag
  const lastResult = results[results.length - 1];
  const lastWords = lastResult?.alternatives?.[0]?.words || [];
  const hasSpeakerTags = lastWords.some((w) => typeof w.speakerTag === 'number' && w.speakerTag > 0);

  if (hasSpeakerTags) {
    return groupWordsIntoSegments(lastWords, offsetSeconds, startIndex);
  }

  // Fallback: turn-level segments without speaker tags (assign Speaker 1 honestly)
  const segments = [];
  for (const res of results) {
    const alt = res?.alternatives?.[0];
    if (!alt || !alt.transcript?.trim()) continue;
    const words = alt.words || [];
    const segStart = words.length ? parseGoogleDuration(words[0].startTime) + offsetSeconds : offsetSeconds;
    const segEnd = words.length ? parseGoogleDuration(words[words.length - 1].endTime) + offsetSeconds : segStart;
    segments.push({
      segmentId: `seg_${startIndex + segments.length + 1}`,
      speakerTag: 1,
      speakerLabel: 'Speaker 1',
      text: alt.transcript.trim(),
      startSeconds: Number(segStart.toFixed(2)),
      endSeconds: Number(segEnd.toFixed(2)),
      confidence: typeof alt.confidence === 'number' ? Number(alt.confidence.toFixed(3)) : null,
    });
  }
  return segments;
}

async function transcribeWithGCS(client, wavPath, { languageCode, minSpeakers, maxSpeakers }) {
  const storage = getStorageClient();
  const bucketName = env.speech.gcsBucketName;
  const destName = `briefly-temp/${Date.now()}_${path.basename(wavPath)}`;
  const bucket = storage.bucket(bucketName);

  await bucket.upload(wavPath, { destination: destName });
  const gcsUri = `gs://${bucketName}/${destName}`;

  try {
    const request = {
      audio: { uri: gcsUri },
      config: {
        encoding: 'LINEAR16',
        sampleRateHertz: 16000,
        languageCode,
        enableAutomaticPunctuation: true,
        enableWordTimeOffsets: true,
        model: 'video',
        diarizationConfig: {
          enableSpeakerDiarization: true,
          minSpeakerCount: minSpeakers,
          maxSpeakerCount: maxSpeakers,
        },
      },
    };

    const [operation] = await client.longRunningRecognize(request);
    const [response] = await operation.promise();
    return extractResultsToSegments(response.results || [], 0, 0);
  } finally {
    await bucket.file(destName).delete().catch(() => {});
  }
}

async function transcribeChunks(client, chunks, { languageCode, minSpeakers, maxSpeakers }) {
  const allSegments = [];

  for (const chunk of chunks) {
    const audioBytes = fs.readFileSync(chunk.path).toString('base64');
    const request = {
      audio: { content: audioBytes },
      config: {
        encoding: 'LINEAR16',
        sampleRateHertz: 16000,
        languageCode,
        enableAutomaticPunctuation: true,
        enableWordTimeOffsets: true,
        model: 'video',
        diarizationConfig: {
          enableSpeakerDiarization: true,
          minSpeakerCount: minSpeakers,
          maxSpeakerCount: maxSpeakers,
        },
      },
    };

    const [response] = await client.recognize(request);
    const segs = extractResultsToSegments(response.results || [], chunk.offsetSeconds, allSegments.length);
    allSegments.push(...segs);
  }

  return allSegments;
}

async function transcribeAudioFile({ wavPath, chunks = [], durationSeconds = 0, languageCode = env.speech.languageCode, minSpeakers = 2, maxSpeakers = 6 }) {
  const client = getSpeechClient();

  let segments;
  if (durationSeconds > 55 && env.speech.gcsBucketName) {
    segments = await transcribeWithGCS(client, wavPath, { languageCode, minSpeakers, maxSpeakers });
  } else if (chunks.length > 0) {
    segments = await transcribeChunks(client, chunks, { languageCode, minSpeakers, maxSpeakers });
  } else {
    segments = await transcribeChunks(client, [{ path: wavPath, offsetSeconds: 0 }], {
      languageCode,
      minSpeakers,
      maxSpeakers,
    });
  }

  const fullText = segments.map((s) => `${s.speakerLabel}: ${s.text}`).join('\n');
  const wordCount = segments.reduce((acc, s) => acc + s.text.split(/\s+/).filter(Boolean).length, 0);
  const speakers = buildSpeakersSummary(segments);

  return {
    languageCode,
    provider: 'google-cloud-speech',
    segments,
    speakers,
    fullText,
    wordCount,
  };
}

module.exports = {
  isSpeechConfigured,
  transcribeAudioFile,
  groupWordsIntoSegments,
  buildSpeakersSummary,
  extractResultsToSegments,
};
