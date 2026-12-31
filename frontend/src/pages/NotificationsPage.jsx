import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck, Trash2, Check } from 'lucide-react';
import api, { getApiErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import EmptyState from '../components/common/EmptyState';
import { formatRelativeTime } from '../utils/formatters';

export default function NotificationsPage() {
  const { setUnreadNotifications, notificationRevision } = useAuth();
  const toast = useToast();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const { data } = await api.get(`/notifications?limit=60&unreadOnly=${unreadOnly}`);
      setNotifications(data.notifications || []);
      setUnreadCount(data.unreadCount || 0);
      setUnreadNotifications(data.unreadCount || 0);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [unreadOnly, setUnreadNotifications, toast]);

  useEffect(() => {
    load();
  }, [load, notificationRevision]);

  const markRead = async (id) => {
    try {
      const { data } = await api.patch(`/notifications/${id}/read`);
      setNotifications((prev) => prev.map((n) => (n._id === id ? { ...n, isRead: true } : n)));
      setUnreadCount(data.unreadCount);
      setUnreadNotifications(data.unreadCount);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const markAllRead = async () => {
    try {
      await api.patch('/notifications/read-all');
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
      setUnreadNotifications(0);
      toast.success('All notifications marked as read.');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const remove = async (id) => {
    try {
      const { data } = await api.delete(`/notifications/${id}`);
      setNotifications((prev) => prev.filter((n) => n._id !== id));
      setUnreadCount(data.unreadCount);
      setUnreadNotifications(data.unreadCount);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  return (
    <div className="d-flex flex-column gap-4">
      <div className="d-flex flex-wrap justify-content-between align-items-end gap-3">
        <div>
          <div className="bf-eyebrow">Updates</div>
          <h1 className="bf-page-title">Notifications</h1>
          <p className="bf-page-subtitle">
            {unreadCount > 0 ? `You have ${unreadCount} unread notification(s).` : 'You are all caught up.'}
          </p>
        </div>
        <div className="d-flex gap-2">
          <button type="button" className="btn-bf-secondary" onClick={() => setUnreadOnly((v) => !v)}>
            {unreadOnly ? 'Show all' : 'Unread only'}
          </button>
          {unreadCount > 0 && (
            <button type="button" className="btn-bf-primary" onClick={markAllRead}>
              <CheckCheck size={15} /> Mark all read
            </button>
          )}
        </div>
      </div>

      <div className="bf-card">
        {loading ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#7c8498' }}>Loading notifications...</div>
        ) : notifications.length === 0 ? (
          <EmptyState icon={Bell} title="No notifications" description="Updates about meeting summaries, task assignments, deadlines, and comments will show up here." />
        ) : (
          <div>
            {notifications.map((n, i) => (
              <div
                key={n._id}
                style={{
                  padding: '16px 22px',
                  borderBottom: i === notifications.length - 1 ? 'none' : '1px solid #eef0f6',
                  background: n.isRead ? '#ffffff' : '#f7f5ff',
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 14,
                }}
              >
                <div style={{ flex: 1 }}>
                  <div className="d-flex align-items-center gap-2 mb-1">
                    {!n.isRead && <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#5741d9' }} />}
                    <span style={{ fontSize: 14, fontWeight: 700, color: '#15122b' }}>{n.title}</span>
                    <span style={{ fontSize: 12, color: '#7c8498' }}>{formatRelativeTime(n.createdAt)}</span>
                  </div>
                  <div style={{ fontSize: 13.5, color: '#475569' }}>{n.message}</div>
                  {n.link && (
                    <Link to={n.link} style={{ fontSize: 12.5, fontWeight: 600, color: '#5741d9', textDecoration: 'none', display: 'inline-block', marginTop: 6 }}>
                      View details →
                    </Link>
                  )}
                </div>
                <div className="d-flex gap-1">
                  {!n.isRead && (
                    <button type="button" className="btn-bf-ghost" style={{ padding: 6 }} title="Mark as read" onClick={() => markRead(n._id)}>
                      <Check size={15} />
                    </button>
                  )}
                  <button type="button" className="btn-bf-ghost" style={{ padding: 6, color: '#b91c1c' }} title="Delete" onClick={() => remove(n._id)}>
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
