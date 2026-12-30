const fs = require('fs');
const path = require('path');
const axios = require('axios');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegStatic = require('ffmpeg-static');
const ffprobeStatic = require('ffprobe-static');

if (ffmpegStatic) ffmpeg.setFfmpegPath(ffmpegStatic);
if (ffprobeStatic && ffprobeStatic.path) ffmpeg.setFfprobePath(ffprobeStatic.path);

function probeMedia(filePath) {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(filePath, (err, metadata) => {
      if (err) return reject(err);
      const format = metadata?.format || {};
      const hasVideo = (metadata?.streams || []).some((s) => s.codec_type === 'video');
      const hasAudio = (metadata?.streams || []).some((s) => s.codec_type === 'audio');
      resolve({
        durationSeconds: Math.round(Number(format.duration) || 0),
        sizeBytes: Number(format.size) || 0,
        formatName: format.format_name || '',
        hasVideo,
        hasAudio,
      });
    });
  });
}

function extractMonoWav(inputPath, outputPath, sampleRate = 16000) {
  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .noVideo()
      .audioChannels(1)
      .audioFrequency(sampleRate)
      .audioCodec('pcm_s16le')
      .format('wav')
      .on('end', () => resolve(outputPath))
      .on('error', (err) => reject(err))
      .save(outputPath);
  });
}

async function extractAudioForGemini(inputPath, outputPath, { sampleRate = 16000, bitrate = '48k' } = {}) {
  const info = await probeMedia(inputPath);
  if (!info.hasAudio) {
    throw new Error('The uploaded media file does not contain an audio stream.');
  }

  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .noVideo()
      .audioChannels(1)
      .audioFrequency(sampleRate)
      .audioBitrate(bitrate)
      .audioCodec('libmp3lame')
      .format('mp3')
      .on('end', () => resolve({ outputPath, durationSeconds: info.durationSeconds, hasVideo: info.hasVideo }))
      .on('error', (err) => reject(err))
      .save(outputPath);
  });
}

function splitAudioIntoChunks(inputPath, outputDir, chunkDurationSeconds = 600) {
  fs.mkdirSync(outputDir, { recursive: true });
  const ext = path.extname(inputPath).toLowerCase() || '.wav';
  const pattern = path.join(outputDir, `chunk_%03d${ext}`);

  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .outputOptions([
        '-f segment',
        `-segment_time ${chunkDurationSeconds}`,
        '-reset_timestamps 1',
        '-c copy',
      ])
      .output(pattern)
      .on('end', async () => {
        try {
          const names = fs
            .readdirSync(outputDir)
            .filter((f) => f.endsWith(ext))
            .sort();

          const chunks = [];
          let cumulativeOffset = 0;
          for (let idx = 0; idx < names.length; idx++) {
            const chunkPath = path.join(outputDir, names[idx]);
            let chunkDuration = chunkDurationSeconds;
            try {
              const info = await probeMedia(chunkPath);
              if (info.durationSeconds > 0) chunkDuration = info.durationSeconds;
            } catch {
              // Fallback to target chunk duration
            }
            chunks.push({
              path: chunkPath,
              index: idx,
              offsetSeconds: Number(cumulativeOffset.toFixed(2)),
              durationSeconds: chunkDuration,
            });
            cumulativeOffset += chunkDuration;
          }
          resolve(chunks);
        } catch (err) {
          reject(err);
        }
      })
      .on('error', (err) => reject(err))
      .run();
  });
}

function findWavDataOffset(buffer) {
  if (buffer.length < 44) return 44;
  // Walk RIFF subchunks to locate the actual "data" chunk
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    if (chunkId === 'data') {
      return offset + 8;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }
  return 44;
}

function computeWaveformPeaksFromWav(wavPath, numBars = 64) {
  try {
    const buffer = fs.readFileSync(wavPath);
    const dataOffset = findWavDataOffset(buffer);
    if (buffer.length <= dataOffset + 2) return [];
    const totalSamples = Math.floor((buffer.length - dataOffset) / 2);
    const blockSize = Math.max(1, Math.floor(totalSamples / numBars));
    const peaks = [];
    let maxPeak = 0.001;

    for (let i = 0; i < numBars; i++) {
      const start = i * blockSize;
      const end = Math.min(totalSamples, start + blockSize);
      let peak = 0;
      const step = Math.max(1, Math.floor((end - start) / 200));
      for (let j = start; j < end; j += step) {
        const byteIdx = dataOffset + j * 2;
        if (byteIdx + 1 < buffer.length) {
          const sample = Math.abs(buffer.readInt16LE(byteIdx)) / 32768;
          if (sample > peak) peak = sample;
        }
      }
      peaks.push(peak);
      if (peak > maxPeak) maxPeak = peak;
    }

    return peaks.map((p) => Number(Math.max(0.12, Math.min(1, p / maxPeak)).toFixed(3)));
  } catch (err) {
    console.warn('[MediaService] Could not compute waveform peaks:', err.message);
    return [];
  }
}

async function downloadFileToTemp(url, destPath) {
  const writer = fs.createWriteStream(destPath);
  const response = await axios({
    url,
    method: 'GET',
    responseType: 'stream',
    timeout: 120000,
  });

  await new Promise((resolve, reject) => {
    response.data.pipe(writer);
    writer.on('finish', resolve);
    writer.on('error', reject);
  });

  return destPath;
}

module.exports = {
  probeMedia,
  extractMonoWav,
  extractAudioForGemini,
  splitAudioIntoChunks,
  computeWaveformPeaksFromWav,
  downloadFileToTemp,
};
