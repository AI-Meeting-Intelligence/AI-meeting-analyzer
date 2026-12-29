const { env } = require('../config/env');

function notFoundHandler(req, res) {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
    code: 'NOT_FOUND',
  });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, _next) {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'An unexpected server error occurred.';
  let code = err.code || 'INTERNAL_ERROR';

  if (err.code === 'LIMIT_FILE_SIZE') {
    statusCode = 400;
    message = `File exceeds the maximum allowed size of ${env.maxUploadSizeMb} MB.`;
    code = 'FILE_TOO_LARGE';
  } else if (err.name === 'ValidationError') {
    statusCode = 400;
    message = Object.values(err.errors || {})
      .map((e) => e.message)
      .join('. ');
    code = 'VALIDATION_ERROR';
  } else if (err.name === 'CastError') {
    statusCode = 400;
    message = `Invalid identifier format for ${err.path}.`;
    code = 'INVALID_ID';
  } else if (err.code === 11000) {
    statusCode = 409;
    message = 'A record with this unique value already exists.';
    code = 'DUPLICATE_KEY';
  }

  if (statusCode >= 500 && env.nodeEnv === 'production') {
    message = 'An internal server error occurred. Please try again later.';
  }

  if (env.nodeEnv !== 'test') {
    console.error(`[Error ${statusCode}] ${req.method} ${req.originalUrl}:`, err.message);
  }

  res.status(statusCode).json({
    success: false,
    message,
    code,
    ...(env.nodeEnv === 'development' && statusCode >= 500 ? { stack: err.stack } : {}),
  });
}

module.exports = { notFoundHandler, errorHandler };
