const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

const parseAdminEmails = () =>
  (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  maxUploadSizeMb: Number(process.env.MAX_UPLOAD_SIZE_MB) || 250,
  mongoUri: process.env.MONGODB_URI || '',
  firebaseServiceAccountPath: process.env.FIREBASE_SERVICE_ACCOUNT_PATH || '',
  firebaseServiceAccountJson: process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '',
  adminEmails: parseAdminEmails(),
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
    apiKey: process.env.CLOUDINARY_API_KEY || '',
    apiSecret: process.env.CLOUDINARY_API_SECRET || '',
  },
  gemini: {
    apiKey: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    chunkSeconds: Number(process.env.GEMINI_CHUNK_SECONDS) || 600,
  },
  transcriptionProvider: (process.env.TRANSCRIPTION_PROVIDER || 'gemini').toLowerCase(),
  speech: {
    credentialsPath: process.env.GOOGLE_APPLICATION_CREDENTIALS || '',
    gcsBucketName: process.env.GCS_BUCKET_NAME || '',
    languageCode: process.env.SPEECH_LANGUAGE_CODE || 'en-US',
  },
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT) || 587,
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    fromName: process.env.SMTP_FROM_NAME || 'Briefly Meeting Intelligence',
    fromEmail: process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER || '',
  },
  redisUrl: process.env.REDIS_URL || '',
  rateLimit: {
    windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
    max: Number(process.env.RATE_LIMIT_MAX_REQUESTS) || 300,
  },
};

function getServiceStatus() {
  return {
    mongodb: {
      configured: Boolean(env.mongoUri && !env.mongoUri.includes('<username>')),
      label: 'MongoDB Atlas',
    },
    firebaseAdmin: {
      configured: Boolean(env.firebaseServiceAccountPath || env.firebaseServiceAccountJson),
      label: 'Firebase Admin SDK',
    },
    cloudinary: {
      configured: Boolean(env.cloudinary.cloudName && env.cloudinary.apiKey && env.cloudinary.apiSecret),
      label: 'Cloudinary Storage',
    },
    gemini: {
      configured: Boolean(env.gemini.apiKey),
      label: 'Google Gemini API (Transcription & AI Analysis)',
      model: env.gemini.model,
      chunkSeconds: env.gemini.chunkSeconds,
    },
    transcription: {
      configured: Boolean(env.gemini.apiKey),
      provider: 'gemini',
      model: env.gemini.model,
      label: 'Gemini Audio Transcription & Diarization',
    },
    speechToText: {
      configured: Boolean(env.speech.credentialsPath),
      optional: true,
      status: 'future',
      gcsBucketConfigured: Boolean(env.speech.gcsBucketName),
      languageCode: env.speech.languageCode,
      label: 'Google Cloud Speech-to-Text (Optional / Future)',
    },
    email: {
      configured: Boolean(env.smtp.host && env.smtp.user && env.smtp.pass),
      optional: true,
      status: 'future',
      label: 'Nodemailer SMTP Email (Future Feature)',
    },
    redis: {
      configured: Boolean(env.redisUrl),
      optional: true,
      mode: env.redisUrl ? 'bullmq' : 'in-process',
      label: 'Background Job Queue',
    },
  };
}

module.exports = { env, getServiceStatus };
