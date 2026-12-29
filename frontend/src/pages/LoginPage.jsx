import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import AuthLayout from '../layouts/AuthLayout';
import GoogleAuthButton, { AuthDivider } from '../components/common/GoogleAuthButton';
import { useAuth } from '../context/AuthContext';
import { getFirebaseAuthError } from '../utils/formatters';

export default function LoginPage() {
  const { login, loginWithGoogle, isFirebaseConfigured } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from?.pathname || '/dashboard';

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
    if (!email.trim() || !password) {
      setError('Please enter your email address and password.');
      return;
    }

    try {
      setSubmitting(true);
      await login(email.trim(), password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.code ? getFirebaseAuthError(err.code) : err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    try {
      setGoogleLoading(true);
      await loginWithGoogle();
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.code ? getFirebaseAuthError(err.code) : err.message);
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <AuthLayout>
      <div className="bf-eyebrow mb-2">Welcome back</div>
      <h1 className="bf-heading" style={{ fontSize: 30, fontWeight: 800, marginBottom: 6 }}>
        Sign in to Briefly
      </h1>
      <p style={{ fontSize: 14, color: '#7c8498', marginBottom: 26 }}>
        Pick up where your team left off.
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
          <label className="bf-label" htmlFor="login-email">Work email</label>
          <input
            id="login-email"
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

        <div className="mb-2">
          <label className="bf-label" htmlFor="login-password">Password</label>
          <div style={{ position: 'relative' }}>
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              className="bf-input"
              style={{ paddingRight: 60 }}
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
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

        <div className="text-end mb-4">
          <Link to="/forgot-password" style={{ fontSize: 13, fontWeight: 600, color: '#5741d9', textDecoration: 'none' }}>
            Forgot password?
          </Link>
        </div>

        <button type="submit" className="btn-bf-primary w-100" style={{ padding: '11px 16px', fontSize: 14.5 }} disabled={isBusy}>
          {submitting ? 'Signing in...' : 'Sign in'}
        </button>
      </form>

      <AuthDivider text="OR" />

      <GoogleAuthButton
        onClick={handleGoogleSignIn}
        loading={googleLoading}
        disabled={submitting}
        label="Continue with Google"
        loadingLabel="Signing in with Google..."
      />

      <div className="text-center mt-4" style={{ fontSize: 13.5, color: '#7c8498' }}>
        New to Briefly?{' '}
        <Link to="/register" style={{ color: '#5741d9', fontWeight: 600, textDecoration: 'none' }}>
          Create an account
        </Link>
      </div>
    </AuthLayout>
  );
}
