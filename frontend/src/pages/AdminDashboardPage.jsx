import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Search } from 'lucide-react';
import api, { getApiErrorMessage } from '../services/api';
import { useToast } from '../context/ToastContext';
import { formatRelativeTime } from '../utils/formatters';

export default function AdminDashboardPage() {
  const toast = useToast();
  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    try {
      setLoading(true);
      const [ovRes, uRes] = await Promise.all([
        api.get('/admin/overview'),
        api.get('/admin/users', { params: search.trim() ? { search: search.trim() } : {} }),
      ]);
      setOverview(ovRes.data);
      setUsers(uRes.data.users || []);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [search, toast]);

  useEffect(() => {
    const t = setTimeout(loadAll, 200);
    return () => clearTimeout(t);
  }, [loadAll]);

  const handleRoleChange = async (userId, role) => {
    try {
      await api.patch(`/admin/users/${userId}/role`, { role });
      toast.success('User role updated.');
      loadAll();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const handleToggleStatus = async (userId, isActive) => {
    try {
      await api.patch(`/admin/users/${userId}/status`, { isActive: !isActive });
      toast.success(`User ${!isActive ? 'activated' : 'deactivated'}.`);
      loadAll();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  if (loading && !overview) {
    return <div style={{ padding: 60, textAlign: 'center', color: '#7c8498' }}>Loading admin dashboard...</div>;
  }

  const stats = overview?.stats || {};
  const services = overview?.services || {};

  return (
    <div className="d-flex flex-column gap-4">
      <div>
        <div className="bf-eyebrow">Administration</div>
        <h1 className="bf-page-title">Admin dashboard</h1>
        <p className="bf-page-subtitle">Monitor workspace usage, manage user permissions, and check service integrations.</p>
      </div>

      {/* KPI Row */}
      <div className="row g-3">
        {[
          { label: 'Total users', val: stats.totalUsers || 0, sub: `${stats.activeUsers || 0} active` },
          { label: 'Total meetings', val: stats.totalMeetings || 0, sub: `${stats.completedMeetings || 0} completed` },
          { label: 'Recordings stored', val: stats.totalRecordings || 0, sub: `${stats.totalStorageMb || 0} MB` },
          { label: 'Task completion', val: `${stats.completedTasks || 0}/${stats.totalTasks || 0}`, sub: `${stats.pendingTasks || 0} pending` },
        ].map((kpi) => (
          <div key={kpi.label} className="col-6 col-lg-3">
            <div className="bf-card h-100">
              <div className="bf-card-body">
                <div style={{ fontSize: 13, color: '#64748b', fontWeight: 500 }}>{kpi.label}</div>
                <div className="bf-stat-value">{kpi.val}</div>
                <div style={{ fontSize: 12, color: '#7c8498' }}>{kpi.sub}</div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Service Integration Status */}
      <div className="bf-card">
        <div className="bf-card-body">
          <h4 className="bf-heading" style={{ fontSize: 17, fontWeight: 700, marginBottom: 14 }}>
            Connected services health
          </h4>
          <div className="row g-2">
            {Object.entries(services).map(([key, svc]) => (
              <div key={key} className="col-sm-6 col-lg-4">
                <div className="d-flex align-items-center justify-content-between p-2 px-3" style={{ background: '#f8f9fc', borderRadius: 10, border: '1px solid #eef0f6', fontSize: 13 }}>
                  <span style={{ fontWeight: 600, color: '#15122b' }}>{svc.label}</span>
                  {svc.configured ? (
                    <span className="bf-badge bf-badge-success"><CheckCircle2 size={12} /> Configured</span>
                  ) : (
                    <span className="bf-badge bf-badge-warning"><AlertCircle size={12} /> Setup needed</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* User Management */}
      <div className="bf-card">
        <div className="bf-card-body pb-3">
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
            <h4 className="bf-heading" style={{ fontSize: 17, fontWeight: 700, margin: 0 }}>User management</h4>
            <div className="bf-search-box" style={{ minWidth: 240 }}>
              <Search size={15} />
              <input className="bf-input" placeholder="Search users..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          </div>
        </div>
        <div className="bf-table-wrap">
          <table className="bf-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u._id}>
                  <td style={{ fontWeight: 600, color: '#15122b' }}>{u.displayName}</td>
                  <td>{u.email}</td>
                  <td>
                    <select
                      className="bf-select"
                      style={{ width: 'auto', padding: '4px 8px', fontSize: 12.5 }}
                      value={u.role}
                      onChange={(e) => handleRoleChange(u._id, e.target.value)}
                    >
                      <option value="admin">Admin</option>
                      <option value="organizer">Organizer</option>
                      <option value="member">Employee (Team Member)</option>
                    </select>
                  </td>
                  <td>
                    {u.isActive ? (
                      <span className="bf-badge bf-badge-success">Active</span>
                    ) : (
                      <span className="bf-badge bf-badge-danger">Disabled</span>
                    )}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn-bf-secondary"
                      style={{ padding: '4px 10px', fontSize: 12 }}
                      onClick={() => handleToggleStatus(u._id, u.isActive)}
                    >
                      {u.isActive ? 'Deactivate' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* System Activity Log */}
      <div className="bf-card">
        <div className="bf-card-body">
          <h4 className="bf-heading" style={{ fontSize: 17, fontWeight: 700, marginBottom: 14 }}>
            Recent system activity
          </h4>
          {(overview?.recentActivity || []).length === 0 ? (
            <p style={{ color: '#7c8498', fontSize: 13.5, margin: 0 }}>No activity recorded yet.</p>
          ) : (
            <div className="d-flex flex-column gap-2">
              {overview.recentActivity.slice(0, 15).map((log) => (
                <div key={log._id} className="d-flex justify-content-between align-items-center py-2 border-bottom" style={{ fontSize: 13 }}>
                  <span>
                    <strong style={{ color: '#15122b' }}>{log.user?.displayName || 'System'}</strong>{' '}
                    <span style={{ color: '#64748b' }}>— {log.action}</span>
                  </span>
                  <span style={{ color: '#94a3b8', fontSize: 12 }}>{formatRelativeTime(log.createdAt)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
