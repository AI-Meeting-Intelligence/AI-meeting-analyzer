import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Plus, Search, Trash2, Bell, X, CheckSquare } from 'lucide-react';
import api, { getApiErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { TaskStatusBadge, PriorityBadge } from '../components/common/StatusBadge';
import EmptyState from '../components/common/EmptyState';
import { formatShortDate } from '../utils/formatters';

export default function ActionTrackerPage() {
  const [searchParams] = useSearchParams();
  const { systemStatus } = useAuth();
  const toast = useToast();

  const [tasks, setTasks] = useState([]);
  const [stats, setStats] = useState({ todo: 0, in_progress: 0, done: 0, openTotal: 0, openMeetingsCount: 0 });
  const [members, setMembers] = useState([]);
  const [meetings, setMeetings] = useState([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [assigneeFilter, setAssigneeFilter] = useState('all');
  const [meetingFilter, setMeetingFilter] = useState(searchParams.get('meeting') || 'all');
  const [priorityFilter, setPriorityFilter] = useState('all');

  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({
    title: '',
    description: '',
    meetingId: searchParams.get('meeting') || '',
    assigneeId: '',
    dueDate: '',
    priority: 'medium',
  });

  const loadTasks = useCallback(async () => {
    try {
      setLoading(true);
      const params = { limit: 100 };
      if (search.trim()) params.search = search.trim();
      if (statusFilter !== 'all') params.status = statusFilter;
      if (assigneeFilter !== 'all') params.assignee = assigneeFilter;
      if (meetingFilter !== 'all') params.meetingId = meetingFilter;
      if (priorityFilter !== 'all') params.priority = priorityFilter;
      const { data } = await api.get('/tasks', { params });
      setTasks(data.tasks || []);
      setStats(data.stats || { todo: 0, in_progress: 0, done: 0, openTotal: 0, openMeetingsCount: 0 });
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, assigneeFilter, meetingFilter, priorityFilter, toast]);

  useEffect(() => {
    const t = setTimeout(loadTasks, 200);
    return () => clearTimeout(t);
  }, [loadTasks]);

  useEffect(() => {
    (async () => {
      try {
        const [mRes, mtgRes] = await Promise.all([api.get('/auth/members'), api.get('/meetings?limit=100')]);
        setMembers(mRes.data.members || []);
        setMeetings(mtgRes.data.meetings || []);
      } catch {
        // Non-critical
      }
    })();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    try {
      await api.post('/tasks', {
        title: form.title.trim(),
        description: form.description.trim(),
        meetingId: form.meetingId || undefined,
        assigneeId: form.assigneeId || undefined,
        dueDate: form.dueDate || undefined,
        priority: form.priority,
      });
      toast.success('Action item added.');
      setShowModal(false);
      setForm({ title: '', description: '', meetingId: '', assigneeId: '', dueDate: '', priority: 'medium' });
      loadTasks();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const handleStatusChange = async (taskId, newStatus) => {
    try {
      await api.put(`/tasks/${taskId}`, { status: newStatus });
      loadTasks();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const handleDelete = async (taskId) => {
    try {
      await api.delete(`/tasks/${taskId}`);
      toast.success('Task removed.');
      loadTasks();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const handleRemind = async (taskId) => {
    try {
      const { data } = await api.post(`/tasks/${taskId}/remind`);
      toast.success(data.message);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };











  
  return (
    <div className="d-flex flex-column gap-4">
      <div>
        <div className="bf-eyebrow">Team follow-up</div>
        <h1 className="bf-page-title">Action tracker</h1>
        <p className="bf-page-subtitle">Review suggested tasks, assign owners, and track what gets done.</p>
      </div>

      {/* Stat Cards matching mockup */}
      <div className="row g-3">
        <div className="col-md-4">
          <div className="bf-card h-100">
            <div className="bf-card-body">
              <div style={{ fontSize: 13, color: '#64748b', fontWeight: 500 }}>Open items</div>
              <div className="bf-stat-value">{stats.openTotal}</div>
              <div style={{ fontSize: 12.5, color: '#7c8498' }}>Across {stats.openMeetingsCount} meetings</div>
            </div>
          </div>
        </div>
        <div className="col-md-4">
          <div className="bf-card h-100">
            <div className="bf-card-body">
              <div style={{ fontSize: 13, color: '#64748b', fontWeight: 500 }}>In progress</div>
              <div className="bf-stat-value">{stats.in_progress}</div>
              <div style={{ fontSize: 12.5, color: '#7c8498' }}>Owners are working on these</div>
            </div>
          </div>
        </div>
        <div className="col-md-4">
          <div className="bf-card h-100">
            <div className="bf-card-body">
              <div style={{ fontSize: 13, color: '#64748b', fontWeight: 500 }}>Completed</div>
              <div className="bf-stat-value">{stats.done}</div>
              <div style={{ fontSize: 12.5, color: '#7c8498' }}>Closed by the team</div>
            </div>
          </div>
        </div>
      </div>

      {/* Main table card */}
      <div className="bf-card">
        <div className="bf-card-body pb-3">
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
            <h4 className="bf-heading" style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>
              All action items
            </h4>
            <button type="button" className="btn-bf-primary" onClick={() => setShowModal(true)}>
              <Plus size={15} /> Add action item
            </button>
          </div>

          <div className="d-flex flex-wrap gap-2">
            <div className="bf-search-box" style={{ flex: 1, minWidth: 200 }}>
              <Search size={15} />
              <input
                className="bf-input"
                placeholder="Search action items..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select className="bf-select" style={{ width: 'auto', minWidth: 130 }} value={assigneeFilter} onChange={(e) => setAssigneeFilter(e.target.value)}>
              <option value="all">Owner · All</option>
              <option value="unassigned">Unassigned</option>
              {members.map((m) => (
                <option key={m._id} value={m._id}>{m.displayName}</option>
              ))}
            </select>
            <select className="bf-select" style={{ width: 'auto', minWidth: 130 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">Status · All</option>
              <option value="todo">To do</option>
              <option value="in_progress">In progress</option>
              <option value="done">Done</option>
              <option value="cancelled">Cancelled</option>
            </select>
            <select className="bf-select" style={{ width: 'auto', minWidth: 120 }} value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}>
              <option value="all">Priority · All</option>
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            <select className="bf-select" style={{ width: 'auto', minWidth: 140 }} value={meetingFilter} onChange={(e) => setMeetingFilter(e.target.value)}>
              <option value="all">Meeting · All</option>
              {meetings.map((m) => (
                <option key={m._id} value={m._id}>{m.title}</option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#7c8498' }}>Loading action items...</div>
        ) : tasks.length === 0 ? (
          <EmptyState
            icon={CheckSquare}
            title="No action items yet"
            description="Add a manual task above or analyze a meeting recording to automatically extract action items."
          />
        ) : (
          <div className="bf-table-wrap">
            <table className="bf-table">
              <thead>
                <tr>
                  <th>Action item</th>
                  <th>Source meeting</th>
                  <th>Assignee</th>
                  <th>Due</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th style={{ width: 90 }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((t) => (
                  <tr key={t._id}>
                    <td>
                      <div style={{ fontWeight: 600, color: '#15122b' }}>{t.title}</div>
                      {t.source === 'ai_extracted' && (
                        <div style={{ fontSize: 11.5, color: '#7c68ee' }}>AI extracted</div>
                      )}
                    </td>
                    <td>
                      {t.meeting ? (
                        <Link to={`/meetings/${t.meeting._id}`} style={{ color: '#475569', textDecoration: 'none', fontWeight: 500 }}>
                          {t.meeting.title}
                        </Link>
                      ) : (
                        <span style={{ color: '#94a3b8' }}>Manual</span>
                      )}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>{t.assignee?.displayName || t.assigneeName || <span style={{ color: '#94a3b8' }}>Unassigned</span>}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{t.dueDate ? formatShortDate(t.dueDate) : '—'}</td>
                    <td><PriorityBadge priority={t.priority} /></td>
                    <td>
                      <select
                        value={t.status}
                        onChange={(e) => handleStatusChange(t._id, e.target.value)}
                        style={{
                          border: '1px solid #e6e8f0',
                          borderRadius: 999,
                          padding: '3px 8px',
                          fontSize: 12,
                          fontWeight: 600,
                          background: '#fff',
                          cursor: 'pointer',
                        }}
                      >
                        <option value="todo">To do</option>
                        <option value="in_progress">In progress</option>
                        <option value="done">Done</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                    </td>
                    <td>
                      <div className="d-flex gap-1">
                        <button
                          type="button"
                          className="btn-bf-ghost"
                          style={{ padding: 5, opacity: systemStatus?.email?.configured ? 1 : 0.45 }}
                          title={systemStatus?.email?.configured ? 'Send reminder email' : 'Reminder emails are a future feature (SMTP not configured)'}
                          onClick={() => handleRemind(t._id)}
                        >
                          <Bell size={14} />
                        </button>
                        <button type="button" className="btn-bf-ghost" style={{ padding: 5, color: '#b91c1c' }} title="Delete task" onClick={() => handleDelete(t._id)}>
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Action Item Modal */}
      {showModal && (
        <div className="bf-modal-backdrop" onClick={() => setShowModal(false)}>
          <div className="bf-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: '18px 22px', borderBottom: '1px solid #e6e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h4 className="bf-heading" style={{ margin: 0, fontSize: 17 }}>Add action item</h4>
              <button type="button" className="btn-bf-ghost" onClick={() => setShowModal(false)}><X size={18} /></button>
            </div>
            <form onSubmit={handleCreate}>
              <div style={{ padding: '20px 22px' }} className="d-flex flex-column gap-3">
                <div>
                  <label className="bf-label">Task title</label>
                  <input className="bf-input" placeholder="e.g. Share updated onboarding checklist" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
                </div>
                <div>
                  <label className="bf-label">Description (optional)</label>
                  <textarea rows={2} className="bf-textarea" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
                </div>
                <div className="row g-3">
                  <div className="col-sm-6">
                    <label className="bf-label">Source meeting</label>
                    <select className="bf-select" value={form.meetingId} onChange={(e) => setForm({ ...form, meetingId: e.target.value })}>
                      <option value="">None (manual task)</option>
                      {meetings.map((m) => (
                        <option key={m._id} value={m._id}>{m.title}</option>
                      ))}
                    </select>
                  </div>
                  <div className="col-sm-6">
                    <label className="bf-label">Assignee</label>
                    <select className="bf-select" value={form.assigneeId} onChange={(e) => setForm({ ...form, assigneeId: e.target.value })}>
                      <option value="">Unassigned</option>
                      {members.map((m) => (
                        <option key={m._id} value={m._id}>{m.displayName}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="row g-3">
                  <div className="col-sm-6">
                    <label className="bf-label">Due date</label>
                    <input type="date" className="bf-input" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
                  </div>
                  <div className="col-sm-6">
                    <label className="bf-label">Priority</label>
                    <select className="bf-select" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                      <option value="urgent">Urgent</option>
                    </select>
                  </div>
                </div>
              </div>
              <div style={{ padding: '14px 22px', background: '#f8f9fc', borderTop: '1px solid #e6e8f0', display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button type="button" className="btn-bf-secondary" onClick={() => setShowModal(false)}>Cancel</button>
                <button type="submit" className="btn-bf-primary">Create task</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
