const fs = require('fs');
const path = require('path');
const { env } = require('../config/env');
const { ApiError, formatTimestamp, buildSpeakersSummary } = require('../utils/helpers');

const GEMINI_INLINE_MAX_BYTES = 15 * 1024 * 1024; // 15 MB raw (~20 MB base64 cap)
const GEMINI_AUDIO_MIME_MAP = {
  '.mp3': 'audio/mp3',
  '.mpeg': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.aiff': 'audio/aiff',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.webm': 'audio/webm',
};

let cachedGenAIModule = null;

async function getGenAIClient() {
  if (!env.gemini.apiKey) {
    throw new ApiError(
      503,
      'Google Gemini API is not configured yet. Add GEMINI_API_KEY to backend/.env from https://aistudio.google.com/apikey.',
      'GEMINI_NOT_CONFIGURED'
    );
  }
  if (!cachedGenAIModule) {
    cachedGenAIModule = await import('@google/genai');
  }
  const { GoogleGenAI } = cachedGenAIModule;
  return new GoogleGenAI({ apiKey: env.gemini.apiKey });
}

function isGeminiConfigured() {
  return Boolean(env.gemini.apiKey);
}

function extractJsonObject(rawText) {
  if (!rawText) throw new Error('Empty response from Gemini.');
  const trimmed = String(rawText).trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced && fenced[1]) {
      return JSON.parse(fenced[1].trim());
    }
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new Error('Could not parse structured JSON from Gemini response.');
  }
}

function formatTranscriptForPrompt(segments = [], maxChars = 60000) {
  const lines = segments.map(
    (s) => `[${formatTimestamp(s.startSeconds)}] (${s.segmentId}) ${s.speakerLabel}: ${s.text}`
  );
  let out = '';
  for (const line of lines) {
    if (out.length + line.length + 1 > maxChars) break;
    out += `${line}\n`;
  }
  return out.trim();
}

function validateAndNormalizeAnalysis(parsed) {
  const validSentimentLabels = ['Positive', 'Constructive', 'Neutral', 'Mixed', 'Tense', 'Negative'];
  const overallLabel = validSentimentLabels.includes(parsed?.sentiment?.overallLabel)
    ? parsed.sentiment.overallLabel
    : 'Neutral';

  const clamp = (n, min, max, fallback = 0) => {
    const val = Number(n);
    if (Number.isNaN(val)) return fallback;
    return Math.max(min, Math.min(max, val));
  };

  const pos = clamp(parsed?.sentiment?.distribution?.positive, 0, 100, 0);
  const neu = clamp(parsed?.sentiment?.distribution?.neutral, 0, 100, 100);
  const neg = clamp(parsed?.sentiment?.distribution?.negative, 0, 100, 0);
  const sum = pos + neu + neg || 1;

  return {
    shortSummary: String(parsed?.shortSummary || '').trim(),
    detailedSummary: String(parsed?.detailedSummary || '').trim(),
    overview: String(parsed?.overview || parsed?.shortSummary || '').trim(),
    keyPoints: Array.isArray(parsed?.keyPoints)
      ? parsed.keyPoints
          .filter((kp) => kp && (typeof kp === 'string' || kp.text))
          .map((kp) =>
            typeof kp === 'string'
              ? { text: kp.trim(), topic: '', timestampSeconds: null }
              : {
                  text: String(kp.text).trim(),
                  topic: String(kp.topic || '').trim(),
                  timestampSeconds: kp.timestampSeconds != null ? Math.max(0, Number(kp.timestampSeconds)) : null,
                }
          )
      : [],
    conclusions: Array.isArray(parsed?.conclusions)
      ? parsed.conclusions.map((c) => String(c || '').trim()).filter(Boolean)
      : [],
    decisions: Array.isArray(parsed?.decisions)
      ? parsed.decisions
          .filter((d) => d && d.description)
          .map((d) => ({
            description: String(d.description).trim(),
            rationale: String(d.rationale || '').trim(),
            speakerLabel: String(d.speakerLabel || '').trim(),
            timestampSeconds: d.timestampSeconds != null ? Math.max(0, Number(d.timestampSeconds)) : null,
            confirmed: d.confirmed !== false,
          }))
      : [],
    sentiment: {
      overallLabel,
      overallScore: Number(clamp(parsed?.sentiment?.overallScore, -1, 1, 0).toFixed(2)),
      explanation: String(parsed?.sentiment?.explanation || '').trim(),
      distribution: {
        positive: Math.round((pos / sum) * 100),
        neutral: Math.round((neu / sum) * 100),
        negative: Math.round((neg / sum) * 100),
      },
      segments: Array.isArray(parsed?.sentiment?.segments)
        ? parsed.sentiment.segments.slice(0, 20).map((s) => ({
            segmentId: String(s.segmentId || ''),
            speakerLabel: String(s.speakerLabel || ''),
            timestampSeconds: s.timestampSeconds != null ? Math.max(0, Number(s.timestampSeconds)) : null,
            sentiment: ['positive', 'neutral', 'negative', 'constructive'].includes(s.sentiment)
              ? s.sentiment
              : 'neutral',
            score: Number(clamp(s.score, -1, 1, 0).toFixed(2)),
            reason: String(s.reason || '').trim(),
          }))
        : [],
    },
    keywords: Array.isArray(parsed?.keywords)
      ? [...new Set(parsed.keywords.map((k) => String(k || '').trim()).filter(Boolean))].slice(0, 20)
      : [],
    topics: Array.isArray(parsed?.topics)
      ? parsed.topics
          .filter((t) => t && t.name)
          .slice(0, 12)
          .map((t) => ({
            name: String(t.name).trim(),
            relevance: Math.round(clamp(t.relevance, 0, 100, 50)),
            summary: String(t.summary || '').trim(),
          }))
      : [],
    categories: Array.isArray(parsed?.categories)
      ? [...new Set(parsed.categories.map((c) => String(c || '').trim()).filter(Boolean))].slice(0, 8)
      : [],
    actionItems: Array.isArray(parsed?.actionItems)
      ? parsed.actionItems
          .filter((a) => a && a.title)
          .map((a) => ({
            title: String(a.title).trim().slice(0, 200),
            description: String(a.description || '').trim(),
            assigneeName: a.assigneeName && String(a.assigneeName).trim() && !/^(unknown|unassigned|none|n\/a)$/i.test(String(a.assigneeName).trim())
              ? String(a.assigneeName).trim()
              : null,
            dueDateText: a.dueDateISO && !Number.isNaN(Date.parse(a.dueDateISO)) ? a.dueDateISO : null,
            priority: ['low', 'medium', 'high', 'urgent'].includes(a.priority) ? a.priority : 'medium',
            sourceTimestampSeconds: a.timestampSeconds != null ? Math.max(0, Number(a.timestampSeconds)) : null,
            sourceQuote: String(a.sourceQuote || '').trim(),
          }))
      : [],
  };
}

async function analyzeMeetingTranscript({ meetingTitle, meetingDate, segments = [], fullText = '' }) {
  const ai = await getGenAIClient();
  const transcriptText = segments.length ? formatTranscriptForPrompt(segments) : String(fullText || '').slice(0, 60000);

  if (!transcriptText.trim()) {
    throw new ApiError(400, 'Cannot analyze an empty transcript.', 'EMPTY_TRANSCRIPT');
  }

  const prompt = `You are an expert meeting intelligence analyst. Analyze the following meeting transcript strictly based on what is actually said.

CRITICAL RULES:
- Do NOT invent facts, speaker identities, task assignees, or deadlines.
- If a task has no clearly stated owner in the transcript, set "assigneeName" to null.
- If a task has no clearly stated deadline in the transcript, set "dueDateISO" to null.
- Only include decisions that were actually agreed upon in the transcript.
- Provide timestampSeconds as integers corresponding to the [MM:SS] markers in the transcript (or null if uncertain).
- Return ONLY valid JSON matching the exact schema below.

Meeting Title: ${meetingTitle || 'Untitled Meeting'}
Meeting Date: ${meetingDate ? new Date(meetingDate).toISOString().split('T')[0] : 'Unknown'}

Transcript:
${transcriptText}

Required JSON schema:
{
  "shortSummary": "2-3 concise sentences summarizing the meeting outcome.",
  "detailedSummary": "Thorough multi-paragraph summary covering context, discussion flow, and outcomes.",
  "overview": "1 sentence high-level overview.",
  "keyPoints": [
    { "text": "Key discussion point", "topic": "Topic name", "timestampSeconds": 120 }
  ],
  "conclusions": ["Important conclusion reached"],
  "decisions": [
    { "description": "Clear decision statement", "rationale": "Why it was decided", "speakerLabel": "Speaker label from transcript", "timestampSeconds": 522, "confirmed": true }
  ],
  "sentiment": {
    "overallLabel": "Positive | Constructive | Neutral | Mixed | Tense | Negative",
    "overallScore": 0.65,
    "explanation": "Brief reason for the overall tone assessment.",
    "distribution": { "positive": 55, "neutral": 35, "negative": 10 },
    "segments": [
      { "segmentId": "seg_1", "speakerLabel": "Speaker 1", "timestampSeconds": 32, "sentiment": "constructive", "score": 0.5, "reason": "Brief explanation" }
    ]
  },
  "keywords": ["keyword1", "keyword2"],
  "topics": [
    { "name": "Topic", "relevance": 90, "summary": "Brief summary of what was discussed about this topic" }
  ],
  "categories": ["Product", "Engineering"],
  "actionItems": [
    { "title": "Actionable task title", "description": "Additional context", "assigneeName": null, "dueDateISO": null, "priority": "low | medium | high | urgent", "timestampSeconds": 258, "sourceQuote": "Exact short quote supporting this task" }
  ]
}`;

  const response = await ai.models.generateContent({
    model: env.gemini.model,
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      temperature: 0.2,
    },
  });

  const parsed = extractJsonObject(response.text);
  const normalized = validateAndNormalizeAnalysis(parsed);

  return {
    ...normalized,
    aiModel: env.gemini.model,
    generatedAt: new Date(),
  };
}

async function answerMeetingQuestion({ meetingTitle, summary, segments = [], actionItems = [], question, history = [] }) {
  const ai = await getGenAIClient();
  const transcriptText = formatTranscriptForPrompt(segments, 50000);

  const historyText = (history || [])
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'User' : 'Briefly AI'}: ${m.content}`)
    .join('\n');

  const actionItemsText = (actionItems || [])
    .map((a) => `- ${a.title} (Owner: ${a.assigneeName || 'Unassigned'}, Status: ${a.status}, Due: ${a.dueDate ? new Date(a.dueDate).toISOString().split('T')[0] : 'Not set'})`)
    .join('\n');

  const prompt = `You are Briefly AI, a meeting assistant that answers questions strictly grounded in the provided meeting data.

RULES:
- Answer ONLY using information supported by the transcript, summary, decisions, or action items below.
- If the answer is not in the meeting data, say clearly that it was not mentioned in this meeting.
- Never invent speaker names, deadlines, decisions, or tasks.
- Cite relevant transcript segments in "sources" using the exact segmentId, speakerLabel, timestampSeconds, and a short excerpt from the transcript.
- Return ONLY valid JSON matching the schema below.

Meeting: ${meetingTitle}

Summary: ${summary?.shortSummary || 'Not yet generated.'}

Decisions:
${(summary?.decisions || []).map((d) => `- [${formatTimestamp(d.timestampSeconds || 0)}] ${d.description}`).join('\n') || 'None recorded.'}

Action Items:
${actionItemsText || 'None recorded.'}

Transcript:
${transcriptText || 'Transcript unavailable.'}

Recent Conversation:
${historyText || 'None'}

User Question: ${question}

Required JSON schema:
{
  "answer": "Clear, concise, helpful answer strictly grounded in this meeting.",
  "sources": [
    {
      "segmentId": "seg_3",
      "speakerLabel": "Speaker 2",
      "timestampSeconds": 522,
      "excerpt": "Short direct quote from the transcript"
    }
  ]
}`;

  const response = await ai.models.generateContent({
    model: env.gemini.model,
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      temperature: 0.2,
    },
  });

  const parsed = extractJsonObject(response.text);
  const answer = String(parsed?.answer || 'I could not find a supported answer in this meeting.').trim();
  const sources = Array.isArray(parsed?.sources)
    ? parsed.sources
        .filter((s) => s && (s.excerpt || s.timestampSeconds != null))
        .slice(0, 6)
        .map((s) => ({
          segmentId: String(s.segmentId || ''),
          speakerLabel: String(s.speakerLabel || ''),
          timestampSeconds: s.timestampSeconds != null ? Math.max(0, Number(s.timestampSeconds)) : null,
          excerpt: String(s.excerpt || '').trim().slice(0, 400),
        }))
    : [];

  return { answer, sources };
}

function getAudioMimeType(filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase();
  return GEMINI_AUDIO_MIME_MAP[ext] || null;
}

function parseTimestampToSeconds(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Math.max(0, value) : null;
  }
  const str = String(value).trim();
  if (/^\d+(?:\.\d+)?$/.test(str)) {
    return Math.max(0, Number(str));
  }
  const parts = str.split(':').map((p) => Number(p.trim()));
  if (parts.length === 2 && parts.every((n) => Number.isFinite(n) && n >= 0)) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n) && n >= 0)) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return null;
}

/**
 * Normalizes any speaker tag/label returned by Gemini to a strictly anonymous
 * integer tag (1, 2, 3, ...) and label ("Speaker 1", "Speaker 2", ...).
 * This prevents invented or guessed real-world speaker identities.
 */
function normalizeAnonymousSpeaker(rawTag, rawLabel, speakerMap) {
  let key = null;
  if (rawTag != null && Number.isFinite(Number(rawTag)) && Number(rawTag) > 0) {
    key = `num:${Math.floor(Number(rawTag))}`;
  } else if (typeof rawLabel === 'string' && rawLabel.trim()) {
    const labelMatch = rawLabel.trim().match(/^speaker\s*(\d+)$/i);
    if (labelMatch) {
      key = `num:${Number(labelMatch[1])}`;
    } else {
      key = `raw:${rawLabel.trim().toLowerCase()}`;
    }
  } else {
    key = 'num:1';
  }

  if (!speakerMap.has(key)) {
    speakerMap.set(key, speakerMap.size + 1);
  }
  const tag = speakerMap.get(key);
  return { speakerTag: tag, speakerLabel: `Speaker ${tag}` };
}

function normalizeGeminiTranscription(
  parsed,
  { offsetSeconds = 0, startIndex = 0, maxDurationSeconds = null, fallbackLanguage = 'en-US' } = {}
) {
  const rawSegments = Array.isArray(parsed?.segments) ? parsed.segments : [];
  const speakerMap = new Map();
  const segments = [];

  for (const item of rawSegments) {
    if (!item || typeof item !== 'object') continue;
    const text = String(item.text || '').trim();
    if (!text) continue;

    const { speakerTag, speakerLabel } = normalizeAnonymousSpeaker(
      item.speakerTag,
      item.speakerLabel || item.speaker,
      speakerMap
    );

    let start = parseTimestampToSeconds(item.startSeconds ?? item.startTime ?? item.timestamp);
    if (start === null) {
      start = segments.length ? segments[segments.length - 1].endSeconds - offsetSeconds : 0;
    }
    let end = parseTimestampToSeconds(item.endSeconds ?? item.endTime);
    if (end === null || end < start) {
      end = start;
    }

    if (maxDurationSeconds != null && maxDurationSeconds > 0) {
      start = Math.min(start, maxDurationSeconds);
      end = Math.min(Math.max(end, start), maxDurationSeconds);
    }

    segments.push({
      segmentId: `seg_${startIndex + segments.length + 1}`,
      speakerTag,
      speakerLabel,
      text,
      startSeconds: Number((start + offsetSeconds).toFixed(2)),
      endSeconds: Number((end + offsetSeconds).toFixed(2)),
      confidence: null,
    });
  }

  const languageCode = String(parsed?.languageCode || fallbackLanguage || 'en-US').trim();
  const diarizationSupported = parsed?.diarizationSupported !== false;
  const diarizationNote = String(parsed?.diarizationNotes || parsed?.diarizationNote || '').trim();

  return {
    languageCode,
    diarizationSupported,
    diarizationNote,
    segments,
  };
}

function formatGeminiError(err, fallbackMessage = 'Gemini API request failed.') {
  const msg = String(err?.message || '');
  const status = err?.status || err?.statusCode;
  if (/API key not valid|API_KEY_INVALID/i.test(msg)) {
    return new ApiError(401, 'Gemini API key is invalid. Check GEMINI_API_KEY in backend/.env.', 'GEMINI_INVALID_KEY');
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(msg)) {
    return new ApiError(429, 'Gemini API rate limit or quota exceeded. Try again shortly or split the recording into smaller chunks.', 'GEMINI_QUOTA_EXCEEDED');
  }
  if (status === 404 || /model.*not found/i.test(msg)) {
    return new ApiError(502, `Gemini model "${env.gemini.model}" is unavailable. Update GEMINI_MODEL in backend/.env.`, 'GEMINI_MODEL_NOT_FOUND');
  }
  if (err instanceof ApiError) return err;
  return new ApiError(502, msg || fallbackMessage, 'GEMINI_REQUEST_FAILED');
}

async function waitForGeminiFileActive(ai, fileName, timeoutMs = 90000) {
  const deadline = Date.now() + timeoutMs;
  let file = await ai.files.get({ name: fileName });
  while (file?.state === 'PROCESSING' && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2000));
    file = await ai.files.get({ name: fileName });
  }
  if (file?.state === 'FAILED') {
    throw new ApiError(502, 'Gemini could not process the uploaded audio file.', 'GEMINI_FILE_PROCESSING_FAILED');
  }
  if (file?.state === 'PROCESSING') {
    throw new ApiError(504, 'Timed out waiting for Gemini to process the audio file.', 'GEMINI_FILE_TIMEOUT');
  }
  return file;
}

async function transcribeSingleAudioWithGemini({
  ai,
  audioPath,
  mimeType,
  languageCode = 'en-US',
  minSpeakers = 1,
  maxSpeakers = 6,
  offsetSeconds = 0,
  startIndex = 0,
  durationSeconds = 0,
}) {
  if (!fs.existsSync(audioPath)) {
    throw new ApiError(400, `Audio file not found: ${path.basename(audioPath)}`, 'AUDIO_FILE_NOT_FOUND');
  }

  const stat = fs.statSync(audioPath);
  const resolvedMime = mimeType || getAudioMimeType(audioPath);
  if (!resolvedMime) {
    throw new ApiError(
      400,
      `Unsupported audio format for Gemini transcription: ${path.extname(audioPath) || 'unknown'}.`,
      'GEMINI_UNSUPPORTED_AUDIO_FORMAT'
    );
  }

  const { createPartFromBase64, createPartFromUri } = cachedGenAIModule;
  let audioPart = null;
  let uploadedFile = null;
  let transportMode = 'inline';

  try {
    if (stat.size <= GEMINI_INLINE_MAX_BYTES) {
      const base64Audio = fs.readFileSync(audioPath).toString('base64');
      audioPart = createPartFromBase64(base64Audio, resolvedMime);
      transportMode = 'inline';
    } else {
      uploadedFile = await ai.files.upload({
        file: audioPath,
        config: { mimeType: resolvedMime },
      });
      const readyFile = uploadedFile.state === 'PROCESSING'
        ? await waitForGeminiFileActive(ai, uploadedFile.name)
        : uploadedFile;
      audioPart = createPartFromUri(readyFile.uri, readyFile.mimeType || resolvedMime);
      transportMode = 'files_api';
    }

    const prompt = `You are a precise audio transcription and speaker diarization engine.
Transcribe the attached audio recording verbatim with speaker labels and timestamps.

CRITICAL RULES:
- Use ONLY anonymous numeric speaker tags (1, 2, 3, ...) and corresponding labels ("Speaker 1", "Speaker 2", ...).
- NEVER invent, guess, or infer real-world names or identities for speakers. Even if someone says a name, keep the segment's speakerTag numeric and speakerLabel strictly as "Speaker N".
- Expected speaker range: roughly ${minSpeakers} to ${maxSpeakers} speaker(s), but report only the distinct voices you actually hear.
- Timestamps (startSeconds, endSeconds) must be numeric seconds starting from 0 at the beginning of THIS audio clip.
- If the clip contains only silence, music, or no intelligible speech, return "segments": [] and explain briefly in "diarizationNotes".
- If distinguishing voices is uncertain (e.g., overlapping speech or noisy audio), set "diarizationSupported": false or note the limitation honestly in "diarizationNotes".
- Preferred language hint: ${languageCode || 'auto-detect'}.
- Return ONLY valid JSON matching this exact schema:
{
  "languageCode": "${languageCode || 'en-US'}",
  "diarizationSupported": true,
  "diarizationNotes": "",
  "segments": [
    {
      "speakerTag": 1,
      "startSeconds": 0.0,
      "endSeconds": 4.2,
      "text": "Verbatim transcript of this speaker turn."
    }
  ]
}`;

    const response = await ai.models.generateContent({
      model: env.gemini.model,
      contents: [audioPart, prompt],
      config: {
        responseMimeType: 'application/json',
        temperature: 0.1,
      },
    });

    const parsed = extractJsonObject(response.text);
    const normalized = normalizeGeminiTranscription(parsed, {
      offsetSeconds,
      startIndex,
      maxDurationSeconds: durationSeconds > 0 ? durationSeconds + 2 : null,
      fallbackLanguage: languageCode,
    });

    return { ...normalized, transportMode };
  } catch (err) {
    throw formatGeminiError(err, 'Gemini audio transcription failed.');
  } finally {
    if (uploadedFile?.name) {
      await ai.files.delete({ name: uploadedFile.name }).catch(() => {});
    }
  }
}

async function transcribeAudioWithGemini({
  audioPath,
  chunks = [],
  durationSeconds = 0,
  languageCode = env.speech.languageCode || 'en-US',
  minSpeakers = 1,
  maxSpeakers = 6,
}) {
  const ai = await getGenAIClient();

  const targets = Array.isArray(chunks) && chunks.length > 0
    ? chunks
    : [{ path: audioPath, offsetSeconds: 0, durationSeconds }];

  const allSegments = [];
  const notes = [];
  const transportModes = new Set();
  let detectedLanguage = languageCode || 'en-US';
  let diarizationSupported = true;

  for (let i = 0; i < targets.length; i++) {
    const chunk = targets[i];
    const result = await transcribeSingleAudioWithGemini({
      ai,
      audioPath: chunk.path,
      mimeType: getAudioMimeType(chunk.path),
      languageCode: detectedLanguage,
      minSpeakers,
      maxSpeakers,
      offsetSeconds: Number(chunk.offsetSeconds) || 0,
      startIndex: allSegments.length,
      durationSeconds: Number(chunk.durationSeconds) || 0,
    });

    allSegments.push(...result.segments);
    transportModes.add(result.transportMode);
    if (result.languageCode) detectedLanguage = result.languageCode;
    if (!result.diarizationSupported) diarizationSupported = false;
    if (result.diarizationNote) notes.push(result.diarizationNote);
  }

  if (targets.length > 1) {
    notes.unshift(
      `Audio was split into ${targets.length} chunks with FFmpeg. Speaker labels (Speaker 1, Speaker 2, ...) are assigned per chunk and may not stay consistent across chunk boundaries.`
    );
  }

  const fullText = allSegments.map((s) => `${s.speakerLabel}: ${s.text}`).join('\n');
  const wordCount = allSegments.reduce((acc, s) => acc + s.text.split(/\s+/).filter(Boolean).length, 0);
  const speakers = buildSpeakersSummary(allSegments);

  return {
    languageCode: detectedLanguage,
    provider: 'gemini',
    aiModel: env.gemini.model,
    segments: allSegments,
    speakers,
    fullText,
    wordCount,
    diarizationSupported,
    diarizationNote: [...new Set(notes)].join(' ').slice(0, 1000),
    chunkCount: targets.length,
    transportMode: Array.from(transportModes).join(','),
  };
}

module.exports = {
  GEMINI_INLINE_MAX_BYTES,
  GEMINI_AUDIO_MIME_MAP,
  isGeminiConfigured,
  getAudioMimeType,
  parseTimestampToSeconds,
  normalizeAnonymousSpeaker,
  normalizeGeminiTranscription,
  transcribeAudioWithGemini,
  analyzeMeetingTranscript,
  answerMeetingQuestion,
  validateAndNormalizeAnalysis,
  extractJsonObject,
};
