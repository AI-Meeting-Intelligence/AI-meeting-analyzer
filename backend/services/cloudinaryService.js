const { configureCloudinary, isCloudinaryConfigured } = require('../config/cloudinary');
const { ApiError } = require('../utils/helpers');

async function uploadMediaToCloudinary(localFilePath, { meetingId, originalFilename, mimeType }) {
  if (!isCloudinaryConfigured()) {
    throw new ApiError(
      503,
      'Cloudinary is not configured yet. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET to backend/.env.',
      'CLOUDINARY_NOT_CONFIGURED'
    );
  }

  const cloudinary = configureCloudinary();
  const isVideo = mimeType.startsWith('video/');

  // Cloudinary stores both audio and video under resource_type: "video"
  const result = await cloudinary.uploader.upload(localFilePath, {
    resource_type: 'video',
    folder: `briefly/meetings/${meetingId}`,
    use_filename: true,
    unique_filename: true,
    context: {
      meeting_id: String(meetingId),
      original_filename: String(originalFilename || 'recording').slice(0, 120),
    },
  });

  return {
    publicId: result.public_id,
    url: result.url,
    secureUrl: result.secure_url,
    format: result.format || '',
    bytes: result.bytes || 0,
    durationSeconds: Math.round(Number(result.duration) || 0),
    resourceType: isVideo ? 'video' : 'audio',
  };
}

async function deleteMediaFromCloudinary(publicId) {
  if (!publicId || !isCloudinaryConfigured()) return false;
  try {
    const cloudinary = configureCloudinary();
    await cloudinary.uploader.destroy(publicId, { resource_type: 'video' });
    return true;
  } catch (err) {
    console.warn('[Cloudinary] Delete failed:', err.message);
    return false;
  }
}

module.exports = { uploadMediaToCloudinary, deleteMediaFromCloudinary };
