import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Calendar, CheckSquare, Clock, Plus, Sparkles } from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, XAxis, Tooltip } from 'recharts';
import api, { getApiErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { MeetingStatusBadge, TaskStatusBadge } from '../components/common/StatusBadge';
import { formatDate, formatDuration, formatShortDate } from '../utils/formatters';

export default function DashboardPage() {
  const { user, canCreateMeetings } = useAuth();
  const toast = useToast();
  const [analytics, setAnalytics] = useState(null);
  const [meetings, setMeetings] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        const [aRes, mRes, tRes] = await Promise.all([
          api.get('/analytics/overview'),
          api.get('/meetings?limit=5'),
          api.get('/tasks?limit=5&status=todo'),
        ]);
        setAnalytics(aRes.data);
        setMeetings(mRes.data.meetings || []);
        setTasks(tRes.data.tasks || []);
      } catch (err) {
        toast.error(getApiErrorMessage(err));
      } finally {
        setLoading(false);
      }
    })();
  }, [toast]);

  const ov = analytics?.overview || {};
  const latest = meetings[0];

















  
  return (
    <div className="d-flex flex-column gap-4">
      <div className="d-flex flex-wrap justify-content-between align-items-end gap-3">
        <div>
          <div className="bf-eyebrow">Welcome back</div>
          <h1 className="bf-page-title">{user?.displayName ? `Hi, ${user.displayName.split(' ')[0]}` : 'Dashboard'}</h1>
          <p className="bf-page-subtitle">Here&apos;s what&apos;s happening across your meetings and follow-ups.</p>
        </div>
        {canCreateMeetings && (
          <Link to="/meetings/new" className="btn-bf-primary">
            <Plus size={15} /> New meeting
          </Link>
        )}
      </div>

      {/* KPI Row */}
      <div className="row g-3">
        <div className="col-6 col-lg-3">
          <div className="bf-card h-100">
            <div className="bf-card-body">
              <div className="d-flex justify-content-between align-items-center" style={{ fontSize: 13, color: '#64748b' }}>
                <span>Total meetings</span>
                <Calendar size={16} color="#5741d9" />
              </div>
              <div className="bf-stat-value">{loading ? '—' : ov.totalMeetings || 0}</div>
              <div style={{ fontSize: 12, color: '#7c8498' }}>{ov.completedMeetings || 0} analyzed</div>
            </div>
          </div>
        </div>
        <div className="col-6 col-lg-3">
          <div className="bf-card h-100">
            <div className="bf-card-body">
              <div className="d-flex justify-content-between align-items-center" style={{ fontSize: 13, color: '#64748b' }}>
                <span>Total duration</span>
                <Clock size={16} color="#5741d9" />
              </div>
              <div className="bf-stat-value">{loading ? '—' : `${ov.totalDurationMinutes || 0}m`}</div>
              <div style={{ fontSize: 12, color: '#7c8498' }}>Avg {ov.avgDurationMinutes || 0} min/meeting</div>
            </div>
          </div>
        </div>
        <div className="col-6 col-lg-3">
          <div className="bf-card h-100">
            <div className="bf-card-body">
              <div className="d-flex justify-content-between align-items-center" style={{ fontSize: 13, color: '#64748b' }}>
                <span>Open tasks</span>
                <CheckSquare size={16} color="#5741d9" />
              </div>
              <div className="bf-stat-value">{loading ? '—' : ov.pendingTasks || 0}</div>
              <div style={{ fontSize: 12, color: '#7c8498' }}>{ov.completedTasks || 0} completed ({ov.completionRate || 0}%)</div>
            </div>
          </div>
        </div>
        <div className="col-6 col-lg-3">
          <div className="bf-card h-100">
            <div className="bf-card-body">
              <div className="d-flex justify-content-between align-items-center" style={{ fontSize: 13, color: '#64748b' }}>
                <span>Decisions logged</span>
                <Sparkles size={16} color="#5741d9" />
              </div>
              <div className="bf-stat-value">{loading ? '—' : ov.totalDecisions || 0}</div>
              <div style={{ fontSize: 12, color: '#7c8498' }}>Confirmed by AI</div>
            </div>
          </div>
        </div>
      </div>

      {latest && (
        <div className="bf-hero-dark d-flex flex-wrap justify-content-between align-items-center gap-3">
          <div>
            <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.12em', color: 'rgba(255,255,255,0.58)', textTransform: 'uppercase', marginBottom: 6 }}>
              Most recent meeting
            </div>
            <h2 className="bf-heading" style={{ color: '#fff', fontSize: 22, fontWeight: 800, margin: '0 0 6px' }}>{latest.title}</h2>
            <div style={{ fontSize: 13.5, color: 'rgba(255,255,255,0.7)' }}>
              {formatDate(latest.scheduledAt)} · {formatDuration(latest.durationSeconds)} · {latest.actionItemCount || 0} action items
            </div>
          </div>
          <Link to={`/meetings/${latest._id}`} className="btn-bf-primary">
            Open meeting <ArrowUpRight size={15} />
          </Link>
        </div>
      )}

      <div className="row g-4">
        <div className="col-lg-7">
          <div className="bf-card h-100">
            <div className="bf-card-body">
              <div className="d-flex justify-content-between align-items-center mb-3">
                <h4 className="bf-heading" style={{ fontSize: 17, fontWeight: 700, margin: 0 }}>Recent meetings</h4>
                <Link to="/meetings" style={{ fontSize: 12.5, fontWeight: 600, color: '#5741d9', textDecoration: 'none' }}>View all</Link>
              </div>
              {meetings.length === 0 ? (
                <p style={{ fontSize: 13.5, color: '#7c8498', margin: 0 }}>No meetings yet. Create your first meeting to get started.</p>
              ) : (
                <div className="d-flex flex-column">
                  {meetings.map((m, i) => (
                    <Link
                      key={m._id}
                      to={`/meetings/${m._id}`}
                      style={{
                        textDecoration: 'none',
                        padding: '12px 0',
                        borderBottom: i === meetings.length - 1 ? 'none' : '1px solid #eef0f6',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 10,
                      }}
                    >
                      <div>
                        <div style={{ fontSize: 14, fontWeight: 600, color: '#15122b' }}>{m.title}</div>
                        <div style={{ fontSize: 12, color: '#7c8498' }}>{formatDate(m.scheduledAt)} · {m.organizer?.displayName || ''}</div>
                      </div>
                      <MeetingStatusBadge status={m.status} />
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="col-lg-5 d-flex flex-column gap-4">
          <div className="bf-card">
            <div className="bf-card-body">
              <div className="d-flex justify-content-between align-items-center mb-3">
                <h4 className="bf-heading" style={{ fontSize: 17, fontWeight: 700, margin: 0 }}>Meeting activity</h4>
                <Link to="/analytics" style={{ fontSize: 12.5, fontWeight: 600, color: '#5741d9', textDecoration: 'none' }}>Analytics</Link>
              </div>
              <div style={{ height: 155 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={analytics?.trends || []}>
                    <defs>
                      <linearGradient id="bfPurpleGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#5741d9" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#5741d9" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="month" axisLine={false} tickLine={false} fontSize={12} stroke="#7c8498" />
                    <Tooltip />
                    <Area type="monotone" dataKey="meetings" stroke="#5741d9" strokeWidth={2.5} fill="url(#bfPurpleGrad)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="bf-card">
            <div className="bf-card-body">
              <div className="d-flex justify-content-between align-items-center mb-3">
                <h4 className="bf-heading" style={{ fontSize: 17, fontWeight: 700, margin: 0 }}>Upcoming tasks</h4>
                <Link to="/action-tracker" style={{ fontSize: 12.5, fontWeight: 600, color: '#5741d9', textDecoration: 'none' }}>View all</Link>
              </div>
              {tasks.length === 0 ? (
                <p style={{ fontSize: 13.5, color: '#7c8498', margin: 0 }}>No open tasks right now.</p>
              ) : (
                <div className="d-flex flex-column gap-2">
                  {tasks.slice(0, 4).map((t) => (
                    <div key={t._id} className="d-flex justify-content-between align-items-center" style={{ fontSize: 13.5 }}>
                      <div>
                        <div style={{ fontWeight: 600, color: '#15122b' }}>{t.title}</div>
                        <div style={{ fontSize: 11.5, color: '#7c8498' }}>{t.assigneeName || 'Unassigned'} · {t.dueDate ? formatShortDate(t.dueDate) : 'No due date'}</div>
                      </div>
                      <TaskStatusBadge status={t.status} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
