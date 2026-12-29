const mongoose = require('mongoose');
const { env } = require('./env');

async function connectDB() {
  if (!env.mongoUri || env.mongoUri.includes('<username>')) {
    console.warn('[MongoDB] MONGODB_URI is not configured yet. Copy backend/.env.example to backend/.env and add your Atlas URI.');
    return false;
  }

  mongoose.set('strictQuery', true);

  await mongoose.connect(env.mongoUri, {
    serverSelectionTimeoutMS: 10000,
    maxPoolSize: 10,
  });

  console.log(`[MongoDB] Connected to database: ${mongoose.connection.name}`);
  return true;
}

module.exports = { connectDB };
