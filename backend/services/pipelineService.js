const fs = require('fs');
const os = require('os');
const path = require('path');
const Meeting = require('../models/Meeting');
const Recording = require('../models/Recording');
const Transcript = require('../models/Transcript');
const Summary = require('../models/Summary');
const ActionItem = require('../models/ActionItem');
const { env } = require('../config/env');
const { safeUnlink, safeRmDir } = require('../utils/helpers');
const {
  probeMedia,
  extractMonoWav,
  extractAudioForGemini,
  splitAudioIntoChunks,
  computeWaveformPeaksFromWav,
  downloadFileToTemp,
} = require('./mediaService');
const { transcribeAudioFile, isSpeechConfigured } = require('./speechService');
const {
  GEMINI_INLINE_MAX_BYTES,
  transcribeAudioWithGemini,
  analyzeMeetingTranscript,
} = require('./geminiService');
const { notifyMeetingUsers } = require('./notificationService');
const { isEmailConfigured, sendMeetingSummaryEmail } = require('./emailService');
const { logActivity } = require('./activityService');

async function updateMeetingStage(meetingId, updates) {
  await Meeting.findByIdAndUpdate(meetingId, { $set: updates });
}

async function processMeetingPipeline({ meetingId, triggeredByUserId, minSpeakers = 2, maxSpeakers = 6, languageCode }) {
  const meeting = await Meeting.findById(meetingId).populate('organizer participants.user');
  if (!meeting) throw new Error(`Meeting ${meetingId} not found`);

  const recording = await Recording.findOne({ meeting: meetingId });
  if (!recording) {
    throw new Error('No recording found for this meeting. Upload an audio or video file first.');
  }

  // Prevent duplicate active processing
  if (['transcribing', 'analyzing'].includes(meeting.status)) {
    return { skipped: true, reason: `Meeting is currently ${meeting.status}.` };
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), `briefly-${meetingId}-`));
  const ext = recording.cloudinaryFormat ? `.${recording.cloudinaryFormat}` : recording.resourceType === 'video' ? '.mp4' : '.mp3';
  const tempMediaPath = path.join(tempDir, `source${ext}`);
  const tempMp3Path = path.join(tempDir, 'audio_16k.mp3');
  const tempWavPath = path.join(tempDir, 'audio_16k.wav');
  const chunksDir = path.join(tempDir, 'chunks');

  try {
    await updateMeetingStage(meetingId, {
      status: 'transcribing',
      processingProgress: 15,
      processingMessage: 'Downloading recording and extracting audio track...',
      processingError: '',
    });
    await Recording.findByIdAndUpdate(recording._id, { status: 'processing' });

    await downloadFileToTemp(recording.cloudinarySecureUrl, tempMediaPath);

    let durationSeconds = recording.durationSeconds || 0;
    try {
      const info = await probeMedia(tempMediaPath);
      if (info.durationSeconds > 0) durationSeconds = info.durationSeconds;
    } catch (probeErr) {
      console.warn('[Pipeline] ffprobe warning:', probeErr.message);
    }

    const useGoogleSpeech =
      env.transcriptionProvider === 'google-cloud-speech' && isSpeechConfigured();

    let waveformPeaks = [];
    try {
      await extractMonoWav(tempMediaPath, tempWavPath, 16000);
      waveformPeaks = computeWaveformPeaksFromWav(tempWavPath, 64);
    } catch (wavErr) {
      console.warn('[Pipeline] Waveform WAV extraction warning:', wavErr.message);
    }

    if (!useGoogleSpeech) {
      await extractAudioForGemini(tempMediaPath, tempMp3Path, { sampleRate: 16000, bitrate: '48k' });
    }

    if (waveformPeaks.length) {
      await Recording.findByIdAndUpdate(recording._id, {
        audioExtracted: true,
        durationSeconds,
        waveformPeaks,
      });
      await Meeting.findByIdAndUpdate(meetingId, { durationSeconds, waveformPeaks });
    } else {
      await Recording.findByIdAndUpdate(recording._id, {
        audioExtracted: true,
        durationSeconds,
      });
    }

    await updateMeetingStage(meetingId, {
      processingProgress: 38,
      processingMessage: useGoogleSpeech
        ? 'Running Google Cloud Speech-to-Text transcription and speaker diarization...'
        : 'Running Gemini audio transcription and speaker diarization...',
    });

    let chunks = [];
    let transcriptData;

    if (useGoogleSpeech) {
      if (durationSeconds > 55 && !env.speech.gcsBucketName) {
        chunks = await splitAudioIntoChunks(tempWavPath, chunksDir, 55);
      }
      transcriptData = await transcribeAudioFile({
        wavPath: tempWavPath,
        chunks,
        durationSeconds,
        languageCode: languageCode || env.speech.languageCode,
        minSpeakers,
        maxSpeakers,
      });
    } else {
      const mp3Size = fs.existsSync(tempMp3Path) ? fs.statSync(tempMp3Path).size : 0;
      const chunkSeconds = Math.max(60, Number(env.gemini.chunkSeconds) || 600);
      if (durationSeconds > chunkSeconds || mp3Size > GEMINI_INLINE_MAX_BYTES) {
        chunks = await splitAudioIntoChunks(tempMp3Path, chunksDir, chunkSeconds);
      }
      transcriptData = await transcribeAudioWithGemini({
        audioPath: tempMp3Path,
        chunks,
        durationSeconds,
        languageCode: languageCode || env.speech.languageCode || 'en-US',
        minSpeakers,
        maxSpeakers,
      });
    }

    // Save or replace Transcript document
    const transcriptDoc = await Transcript.findOneAndUpdate(
      { meeting: meetingId },
      {
        $set: {
          recording: recording._id,
          languageCode: transcriptData.languageCode,
          provider: transcriptData.provider,
          aiModel: transcriptData.aiModel || '',
          diarizationSupported: transcriptData.diarizationSupported !== false,
          diarizationNote: transcriptData.diarizationNote || '',
          chunkCount: transcriptData.chunkCount || 1,
          fullText: transcriptData.fullText,
          segments: transcriptData.segments,
          speakers: transcriptData.speakers,
          wordCount: transcriptData.wordCount,
          version: 1,
          isEdited: false,
        },
        $setOnInsert: { versions: [] },
      },
      { upsert: true, new: true }
    );

    await updateMeetingStage(meetingId, {
      status: 'analyzing',
      transcript: transcriptDoc._id,
      processingProgress: 68,
      processingMessage: 'Generating AI summary, decisions, sentiment, and action items...',
    });

    const analysis = await analyzeMeetingTranscript({
      meetingTitle: meeting.title,
      meetingDate: meeting.scheduledAt,
      segments: transcriptData.segments,
      fullText: transcriptData.fullText,
    });

    const summaryDoc = await Summary.findOneAndUpdate(
      { meeting: meetingId },
      {
        $set: {
          shortSummary: analysis.shortSummary,
          detailedSummary: analysis.detailedSummary,
          overview: analysis.overview,
          keyPoints: analysis.keyPoints,
          conclusions: analysis.conclusions,
          decisions: analysis.decisions,
          sentiment: analysis.sentiment,
          keywords: analysis.keywords,
          topics: analysis.topics,
          categories: analysis.categories,
          aiModel: analysis.aiModel,
          generatedAt: analysis.generatedAt,
        },
      },
      { upsert: true, new: true }
    );

    // Replace previous AI-extracted action items only (preserve manual tasks)
    await ActionItem.deleteMany({ meeting: meetingId, source: 'ai_extracted' });

    const createdItems = [];
    for (const item of analysis.actionItems) {
      let matchedUser = null;
      if (item.assigneeName) {
        const nameLower = item.assigneeName.toLowerCase();
        const candidateUsers = [meeting.organizer, ...(meeting.participants || []).map((p) => p.user)].filter(Boolean);
        matchedUser = candidateUsers.find((u) => u.displayName && u.displayName.toLowerCase().includes(nameLower)) || null;
      }

      const doc = await ActionItem.create({
        meeting: meetingId,
        title: item.title,
        description: item.description,
        assignee: matchedUser ? matchedUser._id : null,
        assigneeName: matchedUser ? matchedUser.displayName : item.assigneeName,
        assigneeEmail: matchedUser ? matchedUser.email : null,
        dueDate: item.dueDateText ? new Date(item.dueDateText) : null,
        priority: item.priority,
        status: 'todo',
        source: 'ai_extracted',
        sourceTimestampSeconds: item.sourceTimestampSeconds,
        sourceQuote: item.sourceQuote,
        createdBy: triggeredByUserId || meeting.organizer._id,
      });
      createdItems.push(doc);
    }

    await Recording.findByIdAndUpdate(recording._id, { status: 'ready' });
    await updateMeetingStage(meetingId, {
      status: 'completed',
      summary: summaryDoc._id,
      processingProgress: 100,
      processingMessage: 'Transcript, summary, and action items ready.',
      processingError: '',
      lastProcessedAt: new Date(),
    });

    await notifyMeetingUsers({
      meeting,
      type: 'summary_ready',
      title: 'Meeting analysis ready',
      message: `Summary, decisions, and ${createdItems.length} action item(s) are ready for "${meeting.title}".`,
      link: `/meetings/${meetingId}`,
    });

    // Optional automatic summary email (only when SMTP is configured in a future phase)
    if (isEmailConfigured()) {
      const emailRecipients = new Set();
      if (meeting.organizer?.email && meeting.organizer?.emailNotifications?.summaryReady !== false) {
        emailRecipients.add(meeting.organizer.email);
      }
      for (const p of meeting.participants || []) {
        const email = p.email || p.user?.email;
        if (email && p.user?.emailNotifications?.summaryReady !== false) {
          emailRecipients.add(email);
        }
      }
      if (emailRecipients.size > 0) {
        const emailResult = await sendMeetingSummaryEmail({
          recipients: Array.from(emailRecipients),
          meeting,
          summary: summaryDoc,
          actionItems: createdItems,
        }).catch((err) => ({ sent: false, reason: err.message }));

        if (emailResult.sent) {
          await Meeting.findByIdAndUpdate(meetingId, { summaryEmailSentAt: new Date() });
        }
      }
    }

    await logActivity({
      userId: triggeredByUserId || meeting.organizer._id,
      action: 'meeting.analysis_completed',
      entityType: 'meeting',
      entityId: meetingId,
      meetingId,
      details: {
        segmentsCount: transcriptData.segments.length,
        speakersCount: transcriptData.speakers.length,
        actionItemsCount: createdItems.length,
        decisionsCount: analysis.decisions.length,
      },
    });

    return { completed: true, transcriptId: transcriptDoc._id, summaryId: summaryDoc._id, actionItemsCount: createdItems.length };
  } catch (err) {
    console.error(`[Pipeline] Failed for meeting ${meetingId}:`, err.message);
    await Recording.findByIdAndUpdate(recording._id, { status: 'failed' });
    await updateMeetingStage(meetingId, {
      status: 'failed',
      processingError: err.message || 'Processing failed unexpectedly.',
      processingMessage: 'Processing failed. Check configuration or retry.',
      $inc: { retryCount: 1 },
    });

    await notifyMeetingUsers({
      meeting,
      type: 'processing_failed',
      title: 'Meeting processing failed',
      message: `Processing "${meeting.title}" encountered an error: ${String(err.message || '').slice(0, 160)}`,
      link: `/meetings/${meetingId}`,
    });

    await logActivity({
      userId: triggeredByUserId || meeting.organizer._id,
      action: 'meeting.analysis_failed',
      entityType: 'meeting',
      entityId: meetingId,
      meetingId,
      details: { error: err.message },
    });

    throw err;
  } finally {
    safeUnlink(tempMediaPath);
    safeUnlink(tempMp3Path);
    safeUnlink(tempWavPath);
    safeRmDir(chunksDir);
    safeRmDir(tempDir);
  }
}

module.exports = { processMeetingPipeline };
