import React, { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Search, FileText, ArrowUpRight, ChevronRight, Plus } from 'lucide-react';
import api, { getApiErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { MeetingStatusBadge } from '../components/common/StatusBadge';
import EmptyState from '../components/common/EmptyState';
import { formatDate, formatDuration, getMeetingRoleLabel, getRoleBadgeClass } from '../utils/formatters';

export default function MeetingsPage() {
  const { canCreateMeetings } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [meetings, setMeetings] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);

  const loadMeetings = useCallback(async () => {
    try {
      setLoading(true);
      const params = { page, limit: 12 };
      if (search.trim()) params.search = search.trim();
      if (status !== 'all') params.status = status;
      if (dateFrom) params.dateFrom = dateFrom;
      if (dateTo) params.dateTo = dateTo;
      const { data } = await api.get('/meetings', { params });
      setMeetings(data.meetings || []);
      setPagination(data.pagination || { page: 1, pages: 1, total: 0 });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [page, search, status, dateFrom, dateTo, toast]);

  useEffect(() => {
    const timer = setTimeout(loadMeetings, 220);
    return () => clearTimeout(timer);
  }, [loadMeetings]);

  const latestCompleted = meetings.find((m) => m.status === 'completed') || meetings[0];

  return (
    <div className="d-flex flex-column gap-4">
      <div>
        <div className="bf-eyebrow">Meeting library</div>
        <h1 className="bf-page-title">Meetings</h1>
        <p className="bf-page-subtitle">Find past conversations, revisit decisions, and pick up where your team left off.</p>
      </div>

      {latestCompleted && (
        <div className="bf-hero-dark d-flex flex-wrap align-items-center justify-content-between gap-3">
          <div>
            <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.12em', color: 'rgba(255,255,255,0.58)', textTransform: 'uppercase', marginBottom: 6 }}>
              Latest analysis
            </div>
            <h2 className="bf-heading" style={{ color: '#ffffff', fontSize: 24, fontWeight: 800, margin: '0 0 6px' }}>
              {latestCompleted.title}
            </h2>
            <div style={{ fontSize: 13.5, color: 'rgba(255,255,255,0.72)' }}>
              {formatDate(latestCompleted.scheduledAt, { month: 'long', day: 'numeric' })}
              {' · '}
              {formatDuration(latestCompleted.durationSeconds)}
              {' · '}
              {latestCompleted.actionItemCount || 0} action items
            </div>
          </div>
          <Link to={`/meetings/${latestCompleted._id}`} className="btn-bf-primary">
            Open meeting <ArrowUpRight size={15} />
          </Link>
        </div>
      )}

      <div className="bf-card">
        <div className="bf-card-body pb-3">
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
            <h4 className="bf-heading" style={{ fontSize: 17, fontWeight: 700, margin: 0 }}>
              All recordings
            </h4>
          </div>
          <div className="d-flex flex-wrap gap-2">
            <div className="bf-search-box" style={{ flex: 1, minWidth: 220 }}>
              <Search size={15} />
              <input
                type="text"
                className="bf-input"
                placeholder="Search by title, Meeting ID, topic, or keyword..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              />
            </div>
            <select
              className="bf-select"
              style={{ width: 'auto', minWidth: 135 }}
              value={status}
              onChange={(e) => { setStatus(e.target.value); setPage(1); }}
            >
              <option value="all">Status: All</option>
              <option value="completed">Ready</option>
              <option value="transcribing">Transcribing</option>
              <option value="analyzing">Analyzing</option>
              <option value="queued">Queued</option>
              <option value="uploaded">Uploaded</option>
              <option value="scheduled">Scheduled</option>
              <option value="failed">Failed</option>
            </select>
            <input
              type="date"
              className="bf-input"
              style={{ width: 'auto' }}
              value={dateFrom}
              onChange={(e) => { setDateFrom(e.target.value); setPage(1); }}
              title="From date"
            />
            <input
              type="date"
              className="bf-input"
              style={{ width: 'auto' }}
              value={dateTo}
              onChange={(e) => { setDateTo(e.target.value); setPage(1); }}
              title="To date"
            />
          </div>
        </div>

        {loading ? (
          <div style={{ padding: '44px', textAlign: 'center', color: '#7c8498', fontSize: 14 }}>
            Loading meetings...
          </div>
        ) : meetings.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No meetings found"
            description={search || status !== 'all' ? 'Try adjusting your search or filter criteria.' : 'Create your first meeting and upload a recording to generate AI summaries and action items.'}
            action={
              canCreateMeetings ? (
                <Link to="/meetings/new" className="btn-bf-primary">
                  <Plus size={15} /> Create meeting
                </Link>
              ) : null
            }
          />
        ) : (
          <>
            <div className="bf-table-wrap">
              <table className="bf-table">
                <thead>
                  <tr>
                    <th>Meeting</th>
                    <th>Date</th>
                    <th>Duration</th>
                    <th>Admin</th>
                    <th>Your role</th>
                    <th>Status</th>
                    <th style={{ width: 40 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {meetings.map((m) => (
                    <tr key={m._id} className="bf-row-hover" onClick={() => navigate(`/meetings/${m._id}`)}>
                      <td>
                        <div className="d-flex align-items-center gap-3">
                          <div style={{ width: 32, height: 32, borderRadius: 8, background: '#efecff', color: '#5741d9', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                            <FileText size={15} />
                          </div>
                          <div>
                            <div style={{ fontWeight: 600, color: '#15122b' }}>{m.title}</div>
                            <div className="d-flex flex-wrap align-items-center gap-2" style={{ fontSize: 11.5, color: '#7c8498' }}>
                              {m.meetingCode && (
                                <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontWeight: 600, color: '#5741d9' }}>
                                  {m.meetingCode}
                                </span>
                              )}
                              {m.summary?.sentiment?.overallLabel && (
                                <span>
                                  {m.summary.sentiment.overallLabel} tone · {m.actionItemCount || 0} tasks
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>{formatDate(m.scheduledAt)}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{formatDuration(m.durationSeconds)}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{m.admin?.displayName || m.organizer?.displayName || '—'}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {m.myRole ? (
                          <span className={`bf-badge ${getRoleBadgeClass(m.myRole)}`}>
                            {getMeetingRoleLabel(m.myRole)}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <MeetingStatusBadge status={m.status} />
                      </td>
                      <td>
                        <ChevronRight size={16} color="#94a3b8" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="d-flex align-items-center justify-content-between px-4 py-3 border-top" style={{ fontSize: 13, color: '#7c8498' }}>
              <span>Showing {meetings.length} of {pagination.total} meetings</span>
              <div className="d-flex gap-1">
                {Array.from({ length: Math.min(pagination.pages, 6) }, (_, i) => i + 1).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPage(p)}
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 7,
                      border: 'none',
                      fontSize: 12.5,
                      fontWeight: 600,
                      background: p === pagination.page ? '#efecff' : 'transparent',
                      color: p === pagination.page ? '#5741d9' : '#64748b',
                      cursor: 'pointer',
                    }}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
