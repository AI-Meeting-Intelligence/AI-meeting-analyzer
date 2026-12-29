import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export default function SetupBanner() {
  const { systemStatus, isFirebaseConfigured, backendError } = useAuth();

  const missing = [];
  if (!isFirebaseConfigured) missing.push('Firebase Web Config (frontend/.env)');
  if (systemStatus) {
    Object.values(systemStatus).forEach((s) => {
      if (!s.configured && !s.optional && s.label !== 'Background Job Queue') {
        missing.push(s.label);
      }
    });
  }

  if (!backendError && missing.length === 0) return null;

  return (
    <div
      style={{
        background: '#fef3e2',
        border: '1px solid #fcd34d',
        color: '#92400e',
        borderRadius: 12,
        padding: '12px 16px',
        marginBottom: 20,
        display: 'flex',
        gap: 12,
        alignItems: 'flex-start',
        fontSize: 13,
      }}
    >
      <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
      <div>
        <strong>Configuration needed:</strong>{' '}
        {backendError
          ? backendError
          : `The following external services still need credentials in your local .env file: ${missing.join(', ')}.`}
        <span style={{ opacity: 0.85 }}> See <code>docs/SETUP_GUIDE.md</code> for step-by-step instructions.</span>
      </div>
    </div>
  );
}
