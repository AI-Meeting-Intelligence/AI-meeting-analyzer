const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');
const { env } = require('./env');

let firebaseApp = null;
let initAttempted = false;

function initFirebaseAdmin() {
  if (firebaseApp) return firebaseApp;
  if (initAttempted) return null;
  initAttempted = true;

  try {
    let serviceAccount = null;

    if (env.firebaseServiceAccountJson) {
      serviceAccount = JSON.parse(env.firebaseServiceAccountJson);
    } else if (env.firebaseServiceAccountPath) {
      const resolvedPath = path.isAbsolute(env.firebaseServiceAccountPath)
        ? env.firebaseServiceAccountPath
        : path.resolve(__dirname, '..', env.firebaseServiceAccountPath);

      if (!fs.existsSync(resolvedPath)) {
        console.warn(`[Firebase Admin] Service account file not found at: ${resolvedPath}`);
        return null;
      }
      serviceAccount = JSON.parse(fs.readFileSync(resolvedPath, 'utf8'));
    }

    if (!serviceAccount) {
      console.warn('[Firebase Admin] Not configured yet. Set FIREBASE_SERVICE_ACCOUNT_PATH or FIREBASE_SERVICE_ACCOUNT_JSON in backend/.env.');
      return null;
    }

    firebaseApp = admin.apps.length
      ? admin.app()
      : admin.initializeApp({
          credential: admin.credential.cert(serviceAccount),
        });

    console.log('[Firebase Admin] Initialized successfully.');
    return firebaseApp;
  } catch (err) {
    console.error('[Firebase Admin] Failed to initialize:', err.message);
    return null;
  }
}

function getFirebaseAuth() {
  const app = initFirebaseAdmin();
  return app ? admin.auth(app) : null;
}

module.exports = { initFirebaseAdmin, getFirebaseAuth, admin };
