import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import AuthLayout from '../layouts/AuthLayout';
import { useAuth } from '../context/AuthContext';
import { getFirebaseAuthError } from '../utils/formatters';

export default function ForgotPasswordPage() {
  const { resetPassword } = useAuth();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      setSubmitting(true);
      await resetPassword(email.trim());
      setSent(true);
    } catch (err) {
      setError(err.code ? getFirebaseAuthError(err.code) : err.message);
    } finally {
      setSubmitting(false);
    }
  };


















  
  return (
    <AuthLayout>
      <div className="bf-eyebrow mb-2">Account recovery</div>
      <h1 className="bf-heading" style={{ fontSize: 30, fontWeight: 800, marginBottom: 6 }}>
        Reset your password
      </h1>
      <p style={{ fontSize: 14, color: '#7c8498', marginBottom: 26 }}>
        Enter your email address and we&apos;ll send you a link to reset your password.
      </p>

      {sent ? (
        <div className="bf-card" style={{ background: '#e7f8ef', borderColor: '#bbf7d0' }}>
          <div className="bf-card-body d-flex gap-3 align-items-start">
            <CheckCircle2 size={20} color="#15803d" style={{ flexShrink: 0, marginTop: 2 }} />
            <div style={{ fontSize: 13.5, color: '#14532d' }}>
              <strong>Reset email sent.</strong> Check your inbox at <strong>{email}</strong> for instructions to choose a new password.
            </div>
          </div>
        </div>
      ) : (
        <>
          {error && (
            <div className="alert alert-danger py-2 px-3" style={{ fontSize: 13, borderRadius: 10 }}>
              {error}
            </div>
          )}
          <form onSubmit={handleSubmit}>
            <div className="mb-4">
              <label className="bf-label" htmlFor="reset-email">Work email</label>
              <input
                id="reset-email"
                type="email"
                className="bf-input"
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn-bf-primary w-100" style={{ padding: '11px 16px' }} disabled={submitting}>
              {submitting ? 'Sending link...' : 'Send reset link'}
            </button>
          </form>
        </>
      )}

      <div className="text-center mt-4" style={{ fontSize: 13.5, color: '#7c8498' }}>
        Remembered your password?{' '}
        <Link to="/login" style={{ color: '#5741d9', fontWeight: 600, textDecoration: 'none' }}>
          Back to sign in
        </Link>
      </div>
    </AuthLayout>
  );
}
