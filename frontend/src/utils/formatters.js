export function formatDuration(totalSeconds) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  if (!sec) return '—';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return s > 0 ? `${m}m ${s}s` : `${m} min`;
  return `${s} sec`;
}

export function formatTimestamp(totalSeconds) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatDate(dateValue, options = {}) {
  if (!dateValue) return '—';
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    ...options,
  });
}

export function formatShortDate(dateValue) {
  if (!dateValue) return 'No date';
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return 'No date';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function formatRelativeTime(dateValue) {
  if (!dateValue) return '';
  const d = new Date(dateValue);
  const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return formatShortDate(dateValue);
}

export function formatBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function getInitials(name = '') {
  return String(name || 'U')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((n) => n[0]?.toUpperCase() || '')
    .join('') || 'U';
}

export function getRoleLabel(role) {
  if (role === 'admin') return 'Admin';
  if (role === 'organizer') return 'Organizer';
  if (role === 'member' || role === 'participant' || role === 'viewer') return 'Employee';
  return 'Workspace User';
}

export function getMeetingRoleLabel(role) {
  if (role === 'admin') return 'Admin';
  if (role === 'organizer') return 'Organizer';
  if (role === 'member' || role === 'participant' || role === 'viewer') return 'Employee';
  return 'Workspace User';
}

export function getRoleBadgeClass(role) {
  if (role === 'admin') return 'bf-badge-primary';
  if (role === 'organizer') return 'bf-badge-info';
  return 'bf-badge-muted';
}

export function getFirebaseAuthError(code) {
  const map = {
    'auth/invalid-credential': 'Incorrect email or password. Please try again.',
    'auth/user-not-found': 'No account found with this email address.',
    'auth/wrong-password': 'Incorrect password. Please try again.',
    'auth/email-already-in-use': 'An account with this email already exists.',
    'auth/weak-password': 'Password must be at least 6 characters long.',
    'auth/invalid-email': 'Please enter a valid email address.',
    'auth/too-many-requests': 'Too many attempts. Please wait a moment and try again.',
    'auth/network-request-failed': 'Network error. Please check your internet connection.',
    'auth/user-disabled': 'This account has been disabled. Contact an administrator.',
    'auth/invalid-action-code': 'This link is invalid or has already been used.',
    'auth/expired-action-code': 'This link has expired. Please request a new one.',
    'auth/requires-recent-login': 'Please sign out and sign back in to complete this action.',
    'auth/popup-closed-by-user': 'Google sign-in was cancelled. Please try again when ready.',
    'auth/cancelled-popup-request': 'Google sign-in request was cancelled. Please try again.',
    'auth/popup-blocked': 'Pop-up was blocked by your browser. Please allow pop-ups for this site and try again.',
    'auth/unauthorized-domain': 'This domain is not authorized for Google sign-in. Add it in Firebase Console → Authentication → Settings → Authorized domains.',
    'auth/operation-not-allowed': 'Google sign-in is not enabled yet. Enable the Google provider in Firebase Console → Authentication → Sign-in method.',
    'auth/account-exists-with-different-credential': 'An account already exists with this email using a different sign-in method. Please sign in with your email and password.',
    'auth/web-storage-unsupported': 'Browser storage is disabled or unsupported. Enable cookies and site storage, then try again.',
    'auth/internal-error': 'Google sign-in encountered an unexpected error. Please try again.',
  };
  return map[code] || 'Authentication failed. Please check your details and try again.';
}
