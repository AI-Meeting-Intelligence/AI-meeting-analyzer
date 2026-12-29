import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import AuthLayout from '../layouts/AuthLayout';
import GoogleAuthButton, { AuthDivider } from '../components/common/GoogleAuthButton';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { getFirebaseAuthError } from '../utils/formatters';

export default function RegisterPage() {
  const { register, loginWithGoogle, isFirebaseConfigured } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from?.pathname || '/dashboard';

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const isBusy = submitting || googleLoading;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!fullName.trim()) {
      setError('Please enter your full name.');
      return;
    }
    if (password.length < 8) {
      setError('Please use a password with at least 8 characters.');
      return;
    }

    try {
      setSubmitting(true);
      const { verificationEmailSent } = await register(fullName.trim(), email.trim(), password);
      if (verificationEmailSent) {
        toast.success('Account created! A verification email has been sent to your inbox.');
      } else {
        toast.info('Account created! You can resend your email verification link from Settings.');
      }
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.code ? getFirebaseAuthError(err.code) : err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignup = async () => {
    setError('');
    try {
      setGoogleLoading(true);
      const { isNewUser } = await loginWithGoogle();
      if (isNewUser) {
        toast.success('Account created with Google! Welcome to Briefly.');
      } else {
        toast.success('Signed in with Google. Welcome back!');
      }
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.code ? getFirebaseAuthError(err.code) : err.message);
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <AuthLayout>
      <div className="bf-eyebrow mb-2">Get started</div>
      <h1 className="bf-heading" style={{ fontSize: 30, fontWeight: 800, marginBottom: 6 }}>
        Create your account
      </h1>
      <p style={{ fontSize: 14, color: '#7c8498', marginBottom: 26 }}>
        Set up your profile to join your team&apos;s workspace.
      </p>

      {!isFirebaseConfigured && (
        <div className="alert alert-warning py-2 px-3" style={{ fontSize: 13, borderRadius: 10 }}>
          Firebase Web credentials are not set yet. Copy <code>frontend/.env.example</code> to <code>frontend/.env</code> and add your Firebase config.
        </div>
      )}

      {error && (
        <div className="alert alert-danger py-2 px-3" role="alert" style={{ fontSize: 13, borderRadius: 10 }}>
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit}>
        <div className="mb-3">
          <label className="bf-label" htmlFor="reg-name">Full name</label>
          <input
            id="reg-name"
            type="text"
            className="bf-input"
            placeholder="Your first and last name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            disabled={isBusy}
            required
          />
        </div>

        <div className="mb-3">
          <label className="bf-label" htmlFor="reg-email">Work email</label>
          <input
            id="reg-email"
            type="email"
            className="bf-input"
            placeholder="you@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            disabled={isBusy}
            required
          />
        </div>

        <div className="mb-4">
          <label className="bf-label" htmlFor="reg-password">Password</label>
          <div style={{ position: 'relative' }}>
            <input
              id="reg-password"
              type={showPassword ? 'text' : 'password'}
              className="bf-input"
              style={{ paddingRight: 60 }}
              placeholder="Use at least 8 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              disabled={isBusy}
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              style={{
                position: 'absolute',
                right: 12,
                top: '50%',
                transform: 'translateY(-50%)',
                background: 'none',
                border: 'none',
                color: '#5741d9',
                fontSize: 12.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>

        <button type="submit" className="btn-bf-primary w-100" style={{ padding: '11px 16px', fontSize: 14.5 }} disabled={isBusy}>
          {submitting ? 'Creating account...' : 'Create account'}
        </button>
      </form>

      <AuthDivider text="OR" />

      <GoogleAuthButton
        onClick={handleGoogleSignup}
        loading={googleLoading}
        disabled={submitting}
        label="Continue with Google"
        loadingLabel="Connecting to Google..."
      />

      <div className="text-center mt-4" style={{ fontSize: 13.5, color: '#7c8498' }}>
        Already have an account?{' '}
        <Link to="/login" style={{ color: '#5741d9', fontWeight: 600, textDecoration: 'none' }}>
          Sign in
        </Link>
      </div>
    </AuthLayout>
  );
}
