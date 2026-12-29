const cloudinary = require('cloudinary').v2;
const { env } = require('./env');

let configured = false;

function configureCloudinary() {
  if (configured) return cloudinary;

  if (env.cloudinary.cloudName && env.cloudinary.apiKey && env.cloudinary.apiSecret) {
    cloudinary.config({
      cloud_name: env.cloudinary.cloudName,
      api_key: env.cloudinary.apiKey,
      api_secret: env.cloudinary.apiSecret,
      secure: true,
    });
    configured = true;
  }
  return cloudinary;
}

function isCloudinaryConfigured() {
  return Boolean(env.cloudinary.cloudName && env.cloudinary.apiKey && env.cloudinary.apiSecret);
}

module.exports = { configureCloudinary, isCloudinaryConfigured, cloudinary };
