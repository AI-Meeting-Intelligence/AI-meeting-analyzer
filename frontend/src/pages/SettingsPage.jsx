import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api, { getApiErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { RoleBadge } from '../components/common/StatusBadge';
import { formatRelativeTime, getFirebaseAuthError } from '../utils/formatters';

export default function SettingsPage() {
  const { user, setUser, emailVerified, sendVerificationEmail, reloadUser, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [verifyingBusy, setVerifyingBusy] = useState(false);

  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [jobTitle, setJobTitle] = useState(user?.jobTitle || '');
  const [department, setDepartment] = useState(user?.department || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [prefs, setPrefs] = useState({
    summaryReady: true,
    taskAssigned: true,
    deadlineReminders: true,
  });
  const [activity, setActivity] = useState(null);
  const [members, setMembers] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const [meRes, memRes] = await Promise.all([api.get('/auth/me'), api.get('/auth/members')]);
        const u = meRes.data.user;
        setDisplayName(u.displayName || '');
        setJobTitle(u.jobTitle || '');
        setDepartment(u.department || '');
        setBio(u.bio || '');
        setPrefs(u.emailNotifications || { summaryReady: true, taskAssigned: true, deadlineReminders: true });
        setActivity(meRes.data.activitySummary || null);
        setMembers(memRes.data.members || []);
      } catch (err) {
        toast.error(getApiErrorMessage(err));
      }
    })();
  }, [toast]);

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      setSaving(true);
      const { data } = await api.put('/auth/me', {
        displayName,
        jobTitle,
        department,
        bio,
        emailNotifications: prefs,
      });
      setUser(data.user);
      toast.success('Profile saved.');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="d-flex flex-column gap-4">
      <div>
        <div className="bf-eyebrow">Account &amp; access</div>
        <h1 className="bf-page-title">Workspace settings</h1>
        <p className="bf-page-subtitle">Manage your profile and see who can access your Briefly workspace.</p>
      </div>

      <div className="row g-4">
        <div className="col-lg-5">
          <div className="bf-card">
            <div className="bf-card-body">
              <h4 className="bf-heading" style={{ fontSize: 18, fontWeight: 700, marginBottom: 4 }}>
                Your profile
              </h4>
              <p style={{ fontSize: 13.5, color: '#7c8498', marginBottom: 20 }}>
                Update the details teammates see next to your meetings and tasks.
              </p>

              <form onSubmit={handleSave}>
                <div className="mb-3">
                  <label className="bf-label">Full name</label>
                  <input className="bf-input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} required />
                </div>
                <div className="mb-3">
                  <div className="d-flex align-items-center justify-content-between mb-1">
                    <label className="bf-label mb-0">Email address</label>
                    <span
                      style={{
                        fontSize: 11.5,
                        fontWeight: 600,
                        padding: '2px 8px',
                        borderRadius: 999,
                        background: emailVerified ? '#e7f8ef' : '#fef3e2',
                        color: emailVerified ? '#15803d' : '#92400e',
                      }}
                    >
                      {emailVerified ? 'Verified' : 'Not verified'}
                    </span>
                  </div>
                  <input className="bf-input" value={user?.email || ''} readOnly style={{ background: '#f8f9fc' }} />
                  {!emailVerified && (
                    <div className="d-flex gap-2 mt-2">
                      <button
                        type="button"
                        className="btn-bf-secondary"
                        style={{ padding: '4px 10px', fontSize: 12 }}
                        disabled={verifyingBusy}
                        onClick={async () => {
                          try {
                            setVerifyingBusy(true);
                            await sendVerificationEmail();
                            toast.success('Verification email sent. Check your inbox.');
                          } catch (err) {
                            toast.error(err.code ? getFirebaseAuthError(err.code) : err.message);
                          } finally {
                            setVerifyingBusy(false);
                          }
                        }}
                      >
                        Resend verification email
                      </button>
                      <button
                        type="button"
                        className="btn-bf-ghost"
                        style={{ padding: '4px 10px', fontSize: 12, color: '#5741d9' }}
                        disabled={verifyingBusy}
                        onClick={async () => {
                          try {
                            setVerifyingBusy(true);
                            const updated = await reloadUser();
                            if (updated?.emailVerified) toast.success('Email verified!');
                            else toast.info('Still unverified. Check your inbox link and try again.');
                          } catch (err) {
                            toast.error(err.message);
                          } finally {
                            setVerifyingBusy(false);
                          }
                        }}
                      >
                        Refresh status
                      </button>
                    </div>
                  )}
                </div>
                <div className="mb-3">
                  <label className="bf-label">Job title</label>
                  <input className="bf-input" placeholder="e.g. Product Lead" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} />
                </div>
                <div className="mb-3">
                  <label className="bf-label">Department</label>
                  <input className="bf-input" placeholder="e.g. Engineering" value={department} onChange={(e) => setDepartment(e.target.value)} />
                </div>
                <div className="mb-3">
                  <label className="bf-label">Bio</label>
                  <textarea rows={2} className="bf-textarea" placeholder="Short note about your role" value={bio} onChange={(e) => setBio(e.target.value)} />
                </div>

                <div className="mb-4 pt-2 border-top">
                  <div className="d-flex align-items-center justify-content-between mb-1">
                    <div style={{ fontSize: 13, fontWeight: 700 }}>Email notifications</div>
                    <span style={{ fontSize: 11, color: '#7c8498', fontWeight: 600 }}>Future feature</span>
                  </div>
                  <div style={{ fontSize: 12, color: '#7c8498', marginBottom: 10 }}>
                    In-app notifications are active. Custom SMTP email delivery is kept for a future phase.
                  </div>
                  <div className="form-check mb-2">
                    <input
                      id="pref-summary"
                      type="checkbox"
                      className="form-check-input"
                      checked={prefs.summaryReady}
                      onChange={(e) => setPrefs({ ...prefs, summaryReady: e.target.checked })}
                    />
                    <label htmlFor="pref-summary" className="form-check-label" style={{ fontSize: 13.5 }}>Meeting summary ready emails</label>
                  </div>
                  <div className="form-check mb-2">
                    <input
                      id="pref-task"
                      type="checkbox"
                      className="form-check-input"
                      checked={prefs.taskAssigned}
                      onChange={(e) => setPrefs({ ...prefs, taskAssigned: e.target.checked })}
                    />
                    <label htmlFor="pref-task" className="form-check-label" style={{ fontSize: 13.5 }}>Task assignment emails</label>
                  </div>
                  <div className="form-check">
                    <input
                      id="pref-deadline"
                      type="checkbox"
                      className="form-check-input"
                      checked={prefs.deadlineReminders}
                      onChange={(e) => setPrefs({ ...prefs, deadlineReminders: e.target.checked })}
                    />
                    <label htmlFor="pref-deadline" className="form-check-label" style={{ fontSize: 13.5 }}>Deadline reminder emails</label>
                  </div>
                </div>

                <div className="d-flex gap-2">
                  <button type="submit" className="btn-bf-primary" disabled={saving}>
                    {saving ? 'Saving...' : 'Save changes'}
                  </button>
                  <button type="button" className="btn-bf-secondary" onClick={handleSignOut}>
                    Sign out
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>

        <div className="col-lg-7 d-flex flex-column gap-4">
          <div className="bf-card">
            <div className="bf-card-body">
              <h4 className="bf-heading" style={{ fontSize: 18, fontWeight: 700, marginBottom: 4 }}>
                Members &amp; roles
              </h4>
              <p style={{ fontSize: 13.5, color: '#7c8498', marginBottom: 18 }}>
                View workspace roles. Only admins can change member access.
              </p>

              <div className="d-flex align-items-center gap-2 pb-3 mb-2" style={{ borderBottom: '1px solid #eef0f6', fontSize: 13.5 }}>
                <strong style={{ color: '#15122b' }}>Your role</strong>
                <RoleBadge role={user?.role} />
              </div>

              <div className="d-flex flex-column">
                {members.map((m, idx) => (
                  <div
                    key={m._id}
                    className="d-flex align-items-center justify-content-between"
                    style={{
                      padding: '12px 0',
                      borderBottom: idx === members.length - 1 ? 'none' : '1px solid #eef0f6',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 600, color: '#15122b' }}>{m.displayName}</div>
                      <div style={{ fontSize: 12, color: '#7c8498' }}>{m.email}</div>
                    </div>
                    <RoleBadge role={m.role} />
                  </div>
                ))}
              </div>

              <div style={{ fontSize: 12.5, color: '#7c8498', marginTop: 14, lineHeight: 1.5 }}>
                Admin: manage access &amp; system overview. Organizer: create and manage meetings. Team Member: view shared meetings and update assigned tasks.
              </div>
            </div>
          </div>

          {activity && (
            <div className="bf-card">
              <div className="bf-card-body">
                <h4 className="bf-heading" style={{ fontSize: 17, fontWeight: 700, marginBottom: 14 }}>
                  Your activity
                </h4>
                <div className="row g-3 mb-3">
                  <div className="col-6 col-sm-3">
                    <div style={{ fontSize: 12, color: '#7c8498' }}>Organized</div>
                    <div className="bf-heading" style={{ fontSize: 22, fontWeight: 800 }}>{activity.organizedCount}</div>
                  </div>
                  <div className="col-6 col-sm-3">
                    <div style={{ fontSize: 12, color: '#7c8498' }}>Joined</div>
                    <div className="bf-heading" style={{ fontSize: 22, fontWeight: 800 }}>{activity.participatedCount}</div>
                  </div>
                  <div className="col-6 col-sm-3">
                    <div style={{ fontSize: 12, color: '#7c8498' }}>Assigned tasks</div>
                    <div className="bf-heading" style={{ fontSize: 22, fontWeight: 800 }}>{activity.assignedTasksCount}</div>
                  </div>
                  <div className="col-6 col-sm-3">
                    <div style={{ fontSize: 12, color: '#7c8498' }}>Completed</div>
                    <div className="bf-heading" style={{ fontSize: 22, fontWeight: 800 }}>{activity.completedTasksCount}</div>
                  </div>
                </div>
                {activity.recentActivity?.length > 0 && (
                  <div className="d-flex flex-column gap-2 pt-2 border-top">
                    {activity.recentActivity.slice(0, 5).map((log) => (
                      <div key={log._id} className="d-flex justify-content-between" style={{ fontSize: 12.5, color: '#64748b' }}>
                        <span>{log.action.replace(/\./g, ' → ')}</span>
                        <span>{formatRelativeTime(log.createdAt)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
