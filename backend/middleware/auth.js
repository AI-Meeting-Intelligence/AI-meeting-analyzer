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
    req.isNewUser = false;

    if (!user) {
      const email = (decoded.email || '').toLowerCase().trim();
      if (!email) {
        return next(new ApiError(400, 'Authenticated account is missing an email address.', 'AUTH_NO_EMAIL'));
      }

      // Prevent duplicate user records when an account with the same email already exists
      const existingByEmail = await User.findOne({ email });
      if (existingByEmail) {
        if (!existingByEmail.isActive) {
          return next(new ApiError(403, 'Your account has been deactivated. Contact an administrator.', 'ACCOUNT_DISABLED'));
        }
        if (!decoded.email_verified) {
          return next(
            new ApiError(
              409,
              'An account with this email already exists. Please verify your email or sign in with your existing method.',
              'AUTH_EMAIL_CONFLICT'
            )
          );
        }

        // Link verified Firebase UID while preserving existing role and permissions
        existingByEmail.firebaseUid = decoded.uid;
        if (!existingByEmail.avatarUrl && decoded.picture) {
          existingByEmail.avatarUrl = decoded.picture;
        }
        if (decoded.name && existingByEmail.displayName === existingByEmail.email.split('@')[0]) {
          existingByEmail.displayName = decoded.name;
        }
        existingByEmail.lastLoginAt = new Date();
        await existingByEmail.save({ validateBeforeSave: false });
        user = existingByEmail;
      } else {
        // First registered user OR configured ADMIN_EMAILS automatically becomes Admin
        const userCount = await User.countDocuments();
        const isBootstrapAdmin = userCount === 0 || env.adminEmails.includes(email);

        try {
          user = await User.create({
            firebaseUid: decoded.uid,
            email,
            displayName: decoded.name || email.split('@')[0],
            avatarUrl: decoded.picture || '',
            role: isBootstrapAdmin ? 'admin' : 'organizer',
            lastLoginAt: new Date(),
          });
          req.isNewUser = true;
        } catch (createErr) {
          // Recover cleanly from concurrent first-login race conditions (MongoDB E11000)
          if (createErr?.code === 11000) {
            user = (await User.findOne({ firebaseUid: decoded.uid })) || (await User.findOne({ email }));
            if (!user) throw createErr;
            if (!user.isActive) {
              return next(new ApiError(403, 'Your account has been deactivated. Contact an administrator.', 'ACCOUNT_DISABLED'));
            }
            if (user.firebaseUid !== decoded.uid) {
              if (!decoded.email_verified) {
                return next(
                  new ApiError(
                    409,
                    'An account with this email already exists. Please verify your email or sign in with your existing method.',
                    'AUTH_EMAIL_CONFLICT'
                  )
                );
              }
              user.firebaseUid = decoded.uid;
              user.lastLoginAt = new Date();
              await user.save({ validateBeforeSave: false });
            }
          } else {
            throw createErr;
          }
        }
      }
    } else {
      if (!user.isActive) {
        return next(new ApiError(403, 'Your account has been deactivated. Contact an administrator.', 'ACCOUNT_DISABLED'));
      }
      if (!user.avatarUrl && decoded.picture) {
        user.avatarUrl = decoded.picture;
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
