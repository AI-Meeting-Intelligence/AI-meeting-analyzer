const User = require('../models/User');
const { getFirebaseAuth } = require('../config/firebase');
const { env } = require('../config/env');
const { ApiError } = require('../utils/helpers');

async function verifyAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return next(new ApiError(401, 'Authentication required. Please sign in.', 'AUTH_MISSING_TOKEN'));
    }

    const idToken = authHeader.slice(7).trim();
    if (!idToken) {
      return next(new ApiError(401, 'Authentication token is empty.', 'AUTH_EMPTY_TOKEN'));
    }

    const firebaseAuth = getFirebaseAuth();
    if (!firebaseAuth) {
      return next(
        new ApiError(
          503,
          'Firebase Admin SDK is not configured on the server yet. Add FIREBASE_SERVICE_ACCOUNT_PATH or FIREBASE_SERVICE_ACCOUNT_JSON to backend/.env.',
          'FIREBASE_ADMIN_NOT_CONFIGURED'
        )
      );
    }

    let decoded;
    try {
      decoded = await firebaseAuth.verifyIdToken(idToken);
    } catch {
      return next(new ApiError(401, 'Invalid or expired authentication token. Please sign in again.', 'AUTH_INVALID_TOKEN'));
    }

    let user = await User.findOne({ firebaseUid: decoded.uid });

    if (!user) {
      const email = (decoded.email || '').toLowerCase();
      if (!email) {
        return next(new ApiError(400, 'Authenticated account is missing an email address.', 'AUTH_NO_EMAIL'));
      }

      // First registered user OR configured ADMIN_EMAILS automatically becomes Admin
      const userCount = await User.countDocuments();
      const isBootstrapAdmin = userCount === 0 || env.adminEmails.includes(email);

      user = await User.create({
        firebaseUid: decoded.uid,
        email,
        displayName: decoded.name || email.split('@')[0],
        avatarUrl: decoded.picture || '',
        role: isBootstrapAdmin ? 'admin' : 'organizer',
        lastLoginAt: new Date(),
      });
    } else {
      if (!user.isActive) {
        return next(new ApiError(403, 'Your account has been deactivated. Contact an administrator.', 'ACCOUNT_DISABLED'));
      }
      user.lastLoginAt = new Date();
      await user.save({ validateBeforeSave: false });
    }

    req.user = user;
    req.firebaseUser = decoded;
    next();
  } catch (err) {
    next(err);
  }
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'Authentication required.', 'AUTH_REQUIRED'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new ApiError(403, 'You do not have permission to perform this action.', 'FORBIDDEN_ROLE')
      );
    }
    next();
  };
}

module.exports = { verifyAuth, requireRole };
