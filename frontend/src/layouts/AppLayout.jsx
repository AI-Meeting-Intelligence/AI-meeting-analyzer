import React, { useState } from 'react';
import { NavLink, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutGrid,
  CheckSquare,
  Settings,
  Plus,
  LogOut,
  Menu,
  X,
  BarChart3,
  Bell,
  FileText,
  ShieldCheck,
  History,
  Home,
  ChevronRight,
} from 'lucide-react';
import BrandLogo from '../components/common/BrandLogo';
import SetupBanner from '../components/common/SetupBanner';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { getInitials, getRoleLabel, getMeetingRoleLabel, getFirebaseAuthError } from '../utils/formatters';

function buildBreadcrumbs(pathname) {
  const parts = pathname.split('/').filter(Boolean);
  if (!parts.length) return ['Dashboard'];
  const map = {
    dashboard: 'Dashboard',
    meetings: 'Meetings',
    new: 'New meeting',
    'action-tracker': 'Action tracker',
    tasks: 'Tasks',
    history: 'Meeting history',
    analytics: 'Analytics',
    notifications: 'Notifications',
    reports: 'Reports',
    settings: 'Settings',
    profile: 'Profile',
    admin: 'Admin dashboard',
  };
  return parts.map((p) => map[p] || (p.length === 24 ? 'Meeting details' : p));
}

export default function AppLayout({ children }) {
  const {
    firebaseUser,
    emailVerified,
    sendVerificationEmail,
    reloadUser,
    user,
    isAdmin,
    canCreateMeetings,
    unreadNotifications,
    activeMeetingRole,
    logout,
  } = useAuth();
  const displayRoleLabel = activeMeetingRole ? getMeetingRoleLabel(activeMeetingRole) : getRoleLabel(user?.role);
  const toast = useToast();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [verifyingBusy, setVerifyingBusy] = useState(false);
  const [verifyBannerDismissed, setVerifyBannerDismissed] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const handleResendVerification = async () => {
    try {
      setVerifyingBusy(true);
      await sendVerificationEmail();
      toast.success('Verification email sent. Check your inbox.');
    } catch (err) {
      toast.error(err.code ? getFirebaseAuthError(err.code) : err.message);
    } finally {
      setVerifyingBusy(false);
    }
  };

  const handleCheckVerified = async () => {
    try {
      setVerifyingBusy(true);
      const updated = await reloadUser();
      if (updated?.emailVerified) {
        toast.success('Your email address is verified!');
      } else {
        toast.info('Email not verified yet. Please click the link in your inbox and try again.');
      }
    } catch (err) {
      toast.error(err.message || 'Could not refresh verification status.');
    } finally {
      setVerifyingBusy(false);
    }
  };

  const breadcrumbs = buildBreadcrumbs(location.pathname);

  const handleSignOut = async () => {
    await logout();
    navigate('/login');
  };

  const navLinkClass = ({ isActive }) => `bf-nav-link ${isActive ? 'active' : ''}`;

  return (
    <div className="bf-shell">
      <div
        className={`bf-sidebar-backdrop ${sidebarOpen ? 'open' : ''}`}
        onClick={() => setSidebarOpen(false)}
      />

      <aside className={`bf-sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="bf-sidebar-top d-flex align-items-center justify-content-between">
          <Link to="/meetings" style={{ textDecoration: 'none' }}>
            <BrandLogo showTagline size={34} />
          </Link>
          <button
            type="button"
            className="d-lg-none"
            onClick={() => setSidebarOpen(false)}
            style={{ background: 'none', border: 'none', color: '#fff', padding: 4 }}
            aria-label="Close navigation"
          >
            <X size={20} />
          </button>
        </div>

        <div className="bf-workspace-pill">
          <div className="bf-workspace-icon">
            <LayoutGrid size={16} />
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Briefly Workspace
            </div>
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)' }}>
              {displayRoleLabel}
            </div>
          </div>
        </div>

        <div className="bf-nav-section">Workspace</div>
        <ul className="bf-nav-list" onClick={() => setSidebarOpen(false)}>
          <li>
            <NavLink to="/dashboard" className={navLinkClass}>
              <Home size={16} />
              Dashboard
            </NavLink>
          </li>
          <li>
            <NavLink to="/meetings" end={false} className={navLinkClass}>
              <LayoutGrid size={16} />
              Meetings
            </NavLink>
          </li>
          <li>
            <NavLink to="/action-tracker" className={navLinkClass}>
              <CheckSquare size={16} />
              Action tracker
            </NavLink>
          </li>
          <li>
            <NavLink to="/history" className={navLinkClass}>
              <History size={16} />
              History
            </NavLink>
          </li>
          <li>
            <NavLink to="/analytics" className={navLinkClass}>
              <BarChart3 size={16} />
              Analytics
            </NavLink>
          </li>
          <li>
            <NavLink to="/reports" className={navLinkClass}>
              <FileText size={16} />
              Reports
            </NavLink>
          </li>
          <li>
            <NavLink to="/notifications" className={navLinkClass}>
              <Bell size={16} />
              Notifications
              {unreadNotifications > 0 && (
                <span className="bf-nav-badge">{unreadNotifications > 99 ? '99+' : unreadNotifications}</span>
              )}
            </NavLink>
          </li>
          {isAdmin && (
            <li>
              <NavLink to="/admin" className={navLinkClass}>
                <ShieldCheck size={16} />
                Admin
              </NavLink>
            </li>
          )}
          <li>
            <NavLink to="/settings" className={navLinkClass}>
              <Settings size={16} />
              Settings
            </NavLink>
          </li>
        </ul>

        <div className="bf-sidebar-footer">
          <div className="bf-avatar">{getInitials(user?.displayName || user?.email)}</div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {user?.displayName || 'Workspace User'}
            </div>
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.52)' }}>
              {displayRoleLabel}
            </div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            title="Sign out"
            style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.65)', padding: 6, borderRadius: 8, cursor: 'pointer' }}
          >
            <LogOut size={16} />
          </button>
        </div>
      </aside>

      <div className="bf-main">
        <header className="bf-topbar">
          <div className="d-flex align-items-center gap-2">
            <button
              type="button"
              className="d-lg-none btn-bf-ghost"
              style={{ padding: 6 }}
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
            >
              <Menu size={20} />
            </button>
            <div className="bf-breadcrumb">
              <span>Workspace</span>
              {breadcrumbs.map((crumb, idx) => (
                <React.Fragment key={idx}>
                  <ChevronRight size={14} />
                  {idx === breadcrumbs.length - 1 ? <strong>{crumb}</strong> : <span>{crumb}</span>}
                </React.Fragment>
              ))}
            </div>
          </div>

          <div className="d-flex align-items-center gap-2">
            <Link
              to="/notifications"
              className="btn-bf-ghost position-relative"
              title="Notifications"
              style={{ padding: '7px 9px' }}
            >
              <Bell size={18} />
              {unreadNotifications > 0 && (
                <span
                  style={{
                    position: 'absolute',
                    top: 4,
                    right: 4,
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: '#5741d9',
                  }}
                />
              )}
            </Link>
            {canCreateMeetings && (
              <Link to="/meetings/new" className="btn-bf-primary">
                <Plus size={15} />
                <span className="d-none d-sm-inline">New meeting</span>
              </Link>
            )}
          </div>
        </header>

        <main className="bf-content">
          <SetupBanner />
          {firebaseUser && !emailVerified && !verifyBannerDismissed && (
            <div
              style={{
                background: '#f5f3ff',
                border: '1px solid #ddd6fe',
                color: '#3b2c99',
                borderRadius: 12,
                padding: '12px 16px',
                marginBottom: 20,
                display: 'flex',
                flexWrap: 'wrap',
                gap: 12,
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: 13,
              }}
            >
              <div>
                <strong>Verify your email:</strong> Please confirm <strong>{firebaseUser.email}</strong> via the link sent to your inbox.
              </div>
              <div className="d-flex flex-wrap gap-2">
                <button type="button" className="btn-bf-secondary" style={{ padding: '4px 10px', fontSize: 12 }} onClick={handleResendVerification} disabled={verifyingBusy}>
                  Resend email
                </button>
                <button type="button" className="btn-bf-primary" style={{ padding: '4px 10px', fontSize: 12 }} onClick={handleCheckVerified} disabled={verifyingBusy}>
                  I&apos;ve verified
                </button>
                <button type="button" className="btn-bf-ghost" style={{ padding: '4px 8px', fontSize: 12 }} onClick={() => setVerifyBannerDismissed(true)} aria-label="Dismiss verification reminder">
                  <X size={14} />
                </button>
              </div>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
