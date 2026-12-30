import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Search, CheckCircle2, XCircle, ArrowUpRight, History } from 'lucide-react';
import api, { getApiErrorMessage } from '../services/api';
import { useToast } from '../context/ToastContext';
import { MeetingStatusBadge } from '../components/common/StatusBadge';
import EmptyState from '../components/common/EmptyState';
import { formatDate, formatDuration } from '../utils/formatters';
import AdminDashboardPage from './AdminDashboardPage';

export default function MeetingHistoryPage() {
  const toast = useToast();
  const [meetings, setMeetings] = useState([]);
  const [search, setSearch] = useState('');
  const [participant, setParticipant] = useState('');
  const [status, setStatus] = useState('all');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const params = { limit: 50, sortBy: 'scheduledAt', sortOrder: 'desc' };
      if (search.trim()) params.search = search.trim();
      if (participant.trim()) params.participant = participant.trim();
      if (status !== 'all') params.status = status;
      const { data } = await api.get('/meetings', { params });
      setMeetings(data.meetings || []);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [search, participant, status, toast]);

  useEffect(() => {
    const t = setTimeout(load, 220);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <div className="d-flex flex-column gap-4">
      <div>
        <div className="bf-eyebrow">Archive</div>
        <h1 className="bf-page-title">Meeting history</h1>
        <p className="bf-page-subtitle">Browse past meetings, organizers, participants, processing status, and summary availability.</p>
      </div>

      <div className="bf-card">
        <div className="bf-card-body pb-3">
          <div className="d-flex flex-wrap gap-2">
            <div className="bf-search-box" style={{ flex: 1, minWidth: 200 }}>
              <Search size={15} />
              <input className="bf-input" placeholder="Search title or keyword..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <input
              className="bf-input"
              style={{ width: 'auto', minWidth: 180 }}
              placeholder="Filter by participant..."
              value={participant}
              onChange={(e) => setParticipant(e.target.value)}
            />
            <select className="bf-select" style={{ width: 'auto', minWidth: 140 }} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="all">All statuses</option>
              <option value="completed">Ready</option>
              <option value="uploaded">Uploaded</option>
              <option value="transcribing">Transcribing</option>
              <option value="analyzing">Analyzing</option>
              <option value="failed">Failed</option>
              <option value="scheduled">Scheduled</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#7c8498' }}>Loading history...</div>
        ) : meetings.length === 0 ? (
          <EmptyState icon={History} title="No meeting history found" description="Past meetings will appear here once created." />
        ) : (
          <div className="bf-table-wrap">
            <table className="bf-table">
              <thead>
                <tr>
                  <th>Meeting</th>
                  <th>Date</th>
                  <th>Organizer</th>
                  <th>Participants</th>
                  <th>Duration</th>
                  <th>Status</th>
                  <th>Summary</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {meetings.map((m) => (
                  <tr key={m._id}>
                    <td style={{ fontWeight: 600, color: '#15122b' }}>{m.title}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{formatDate(m.scheduledAt)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{m.organizer?.displayName || '—'}</td>
                    <td>
                      <div style={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12.5 }}>
                        {(m.participants || []).map((p) => p.name || p.user?.displayName || p.email).filter(Boolean).join(', ') || 'Only organizer'}
                      </div>
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>{formatDuration(m.durationSeconds)}</td>
                    <td><MeetingStatusBadge status={m.status} /></td>
                    <td>
                      {m.hasSummary ? (
                        <span className="bf-badge bf-badge-success"><CheckCircle2 size={12} /> Available</span>
                      ) : (
                        <span className="bf-badge bf-badge-muted"><XCircle size={12} /> Pending</span>
                      )}
                    </td>
                    <td>
                      <Link to={`/meetings/${m._id}`} className="btn-bf-ghost" style={{ color: '#5741d9' }}>
                        Open <ArrowUpRight size={14} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
