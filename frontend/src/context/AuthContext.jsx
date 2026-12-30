import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithPopup,
  getAdditionalUserInfo,
  updateProfile,
  sendEmailVerification,
  sendPasswordResetEmail,
  reload,
  signOut,
} from 'firebase/auth';
import { auth, isFirebaseConfigured } from '../firebase/config';
import api, { getApiErrorMessage } from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [firebaseUser, setFirebaseUser] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [systemStatus, setSystemStatus] = useState(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [loading, setLoading] = useState(true);
  const [backendError, setBackendError] = useState('');
  const [activeMeetingRole, setActiveMeetingRole] = useState(null);
  const suppressAuthStateSyncRef = useRef(false);

  const fetchSystemStatus = useCallback(async () => {
    try {
      const { data } = await api.get('/system/status');
      setSystemStatus(data.services || null);
    } catch {
      // Backend might be offline during initial setup
    }
  }, []);

  const refreshUnreadCount = useCallback(async () => {
    if (!auth?.currentUser) return;
    try {
      const { data } = await api.get('/notifications?limit=1');
      setUnreadNotifications(data.unreadCount || 0);
    } catch {
      // Ignore quietly
    }
  }, []);

  const syncWithBackend = useCallback(async (extra = {}) => {
    try {
      setBackendError('');
      const { data } = await api.post('/auth/sync', extra);
      setUserProfile(data.user);
      refreshUnreadCount();
      return data.user;
    } catch (err) {
      setBackendError(getApiErrorMessage(err, 'Could not connect to the backend API server.'));
      return null;
    }
  }, [refreshUnreadCount]);

  useEffect(() => {
    fetchSystemStatus();

    if (!isFirebaseConfigured || !auth) {
      setLoading(false);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (suppressAuthStateSyncRef.current) {
        setLoading(false);
        return;
      }
      setFirebaseUser(fbUser);
      if (fbUser) {
        await syncWithBackend({ displayName: fbUser.displayName || undefined });
      } else {
        setUserProfile(null);
        setUnreadNotifications(0);
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, [fetchSystemStatus, syncWithBackend]);

  const login = async (email, password) => {
    if (!isFirebaseConfigured || !auth) {
      throw new Error('Firebase is not configured yet. Add your Firebase Web credentials to frontend/.env.');
    }
    suppressAuthStateSyncRef.current = true;
    try {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      await cred.user.getIdToken();
      await syncWithBackend({ displayName: cred.user.displayName || undefined });
      setFirebaseUser(cred.user);
      return cred.user;
    } finally {
      suppressAuthStateSyncRef.current = false;
    }
  };

  const loginWithGoogle = async () => {
    if (!isFirebaseConfigured || !auth) {
      throw new Error('Firebase is not configured yet. Add your Firebase Web credentials to frontend/.env.');
    }
    suppressAuthStateSyncRef.current = true;
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await signInWithPopup(auth, provider);
      const additionalInfo = getAdditionalUserInfo(cred);
      await cred.user.getIdToken();
      const profile = await syncWithBackend({ displayName: cred.user.displayName || undefined });
      setFirebaseUser(cred.user);
      return {
        user: cred.user,
        profile,
        isNewUser: Boolean(additionalInfo?.isNewUser),
      };
    } finally {
      suppressAuthStateSyncRef.current = false;
    }
  };

  const register = async (fullName, email, password) => {
    if (!isFirebaseConfigured || !auth) {
      throw new Error('Firebase is not configured yet. Add your Firebase Web credentials to frontend/.env.');
    }
    suppressAuthStateSyncRef.current = true;
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(cred.user, { displayName: fullName });
      let verificationEmailSent = false;
      try {
        await sendEmailVerification(cred.user);
        verificationEmailSent = true;
      } catch {
        // Allow account creation to succeed even if verification email is throttled
      }
      await cred.user.getIdToken(true);
      await syncWithBackend({ displayName: fullName });
      setFirebaseUser(cred.user);
      return { user: cred.user, verificationEmailSent };
    } finally {
      suppressAuthStateSyncRef.current = false;
    }
  };

  const sendVerificationEmail = async () => {
    if (!isFirebaseConfigured || !auth?.currentUser) {
      throw new Error('You must be signed in to send a verification email.');
    }
    await sendEmailVerification(auth.currentUser);
  };

  const reloadUser = async () => {
    if (!auth?.currentUser) return null;
    await reload(auth.currentUser);
    await auth.currentUser.getIdToken(true);
    // Clone minimal verified state so React re-renders consumers immediately
    setFirebaseUser(Object.assign(Object.create(Object.getPrototypeOf(auth.currentUser)), auth.currentUser));
    await syncWithBackend();
    return auth.currentUser;
  };

  const resetPassword = async (email) => {
    if (!isFirebaseConfigured || !auth) {
      throw new Error('Firebase is not configured yet. Add your Firebase Web credentials to frontend/.env.');
    }
    await sendPasswordResetEmail(auth, email);
  };

  const logout = async () => {
    if (auth) await signOut(auth);
    setUserProfile(null);
    setFirebaseUser(null);
    setUnreadNotifications(0);
  };

  // Poll unread in-app notifications periodically while authenticated
  useEffect(() => {
    if (!firebaseUser) return undefined;
    const poll = () => {
      if (document.visibilityState === 'visible') {
        refreshUnreadCount();
      }
    };
    const interval = setInterval(poll, 30000);
    document.addEventListener('visibilitychange', poll);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [firebaseUser, refreshUnreadCount]);

  const value = {
    firebaseUser,
    emailVerified: Boolean(firebaseUser?.emailVerified),
    user: userProfile,
    setUser: setUserProfile,
    role: userProfile?.role || null,
    isAdmin: userProfile?.role === 'admin',
    canCreateMeetings: userProfile?.role === 'admin' || userProfile?.role === 'organizer',
    isAuthenticated: Boolean(firebaseUser),
    isFirebaseConfigured,
    systemStatus,
    backendError,
    unreadNotifications,
    setUnreadNotifications,
    refreshUnreadCount,
    refreshProfile: () => syncWithBackend(),
    fetchSystemStatus,
    loading,
    login,
    loginWithGoogle,
    register,
    sendVerificationEmail,
    reloadUser,
    resetPassword,
    logout,
    activeMeetingRole,
    setActiveMeetingRole,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
