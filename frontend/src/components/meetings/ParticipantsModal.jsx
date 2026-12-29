import React, { useEffect, useState, useCallback } from 'react';
import { X, Search, UserPlus, Trash2, Users } from 'lucide-react';
import api, { getApiErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { getInitials } from '../../utils/formatters';

function getParticipantKey(p) {
  return String(p.user?._id || p.user || p.email || p.name || '').toLowerCase();
}

export default function ParticipantsModal({
  open,
  onClose,
  organizer,
  participants = [],
  canManage = false,
  mode = 'meeting', // 'meeting' (API calls) | 'draft' (NewMeetingPage local state)
  meetingId = null,
  meetingTitle = '',
  onChange = null, // called with updated participants list (and optional count)
}) {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('member');
  const [members, setMembers] = useState([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [busyId, setBusyId] = useState('');

  const loadMembers = useCallback(async (query) => {
    try {
      setLoadingMembers(true);
      const params = { limit: 30 };
      if (query.trim()) params.search = query.trim();
      const { data } = await api.get('/auth/members', { params });
      setMembers(data.members || []);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not load workspace users.'));
    } finally {
      setLoadingMembers(false);
    }
  }, [toast]);

  useEffect(() => {
    if (!open || !canManage) return;
    const timer = setTimeout(() => loadMembers(search), 200);
    return () => clearTimeout(timer);
  }, [open, canManage, search, loadMembers]);

  if (!open) return null;

  const orgId = organizer?._id ? String(organizer._id) : organizer ? String(organizer) : '';
  const orgEmail = (organizer?.email || '').toLowerCase();

  const existingIds = new Set(
    participants
      .map((p) => String(p.user?._id || p.user || ''))
      .filter(Boolean)
  );
  const existingEmails = new Set(
    participants
      .map((p) => (p.email || p.user?.email || '').toLowerCase())
      .filter(Boolean)
  );

  const isMemberAdded = (m) =>
    (m._id && existingIds.has(String(m._id))) ||
    (m.email && existingEmails.has(m.email.toLowerCase()));

  const isOrganizerMember = (m) =>
    (orgId && String(m._id) === orgId) ||
    (orgEmail && m.email && m.email.toLowerCase() === orgEmail);

  const handleAdd = async (member) => {
    if (isOrganizerMember(member)) {
      toast.info('The meeting Admin is already part of this meeting.');
      return;
    }
    if (isMemberAdded(member)) {
      toast.info(`${member.displayName} is already added.`);
      return;
    }

    if (mode === 'draft') {
      const next = [
        ...participants,
        {
          user: member._id,
          name: member.displayName,
          email: member.email,
          role,
          inviteStatus: 'added',
        },
      ];
      onChange?.(next);
      toast.success(`${member.displayName} added.`);
      return;
    }

    try {
      setBusyId(member._id);
      const { data } = await api.post(`/meetings/${meetingId}/participants`, {
        userId: member._id,
        role,
      });
      onChange?.(data.participants || [], data.participantCount);
      toast.success(data.message || `${member.displayName} added to this meeting.`);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setBusyId('');
    }
  };

  const handleRemove = async (p) => {
    const idOrEmail = p.user?._id || p.user || p.email;
    if (!idOrEmail) return;

    if (mode === 'draft') {
      const next = participants.filter((item) => getParticipantKey(item) !== getParticipantKey(p));
      onChange?.(next);
      return;
    }

    try {
      setBusyId(String(idOrEmail));
      const { data } = await api.delete(
        `/meetings/${meetingId}/participants/${encodeURIComponent(String(idOrEmail))}`
      );
      onChange?.(data.participants || [], data.participantCount);
      toast.success(data.message || 'Participant removed.');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setBusyId('');
    }
  };

  const displayCount = participants.filter((p) => {
    const pId = p.user?._id ? String(p.user._id) : p.user ? String(p.user) : '';
    const pEmail = (p.email || p.user?.email || '').toLowerCase();
    if (orgId && pId === orgId) return false;
    if (orgEmail && pEmail === orgEmail) return false;
    return true;
  }).length + (organizer ? 1 : 0);

  return (
    <div className="bf-modal-backdrop" onClick={onClose}>
      <div
        className="bf-modal"
        style={{ maxWidth: 620 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            padding: '18px 22px',
            borderBottom: '1px solid #e6e8f0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div className="d-flex align-items-center gap-2">
            <Users size={18} color="#5741d9" />
            <div>
              <h4 className="bf-heading" style={{ margin: 0, fontSize: 17 }}>
                Participants ({displayCount})
              </h4>
              {meetingTitle && (
                <div style={{ fontSize: 12, color: '#7c8498' }}>{meetingTitle}</div>
              )}
            </div>
          </div>
          <button type="button" className="btn-bf-ghost" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div style={{ padding: '18px 22px', maxHeight: '72vh', overflowY: 'auto' }} className="d-flex flex-column gap-4">
          {/* Search & add registered users (organizers/admins only) */}
          {canManage && (
            <div style={{ background: '#f8f9fc', border: '1px solid #e6e8f0', borderRadius: 12, padding: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#15122b', marginBottom: 8 }}>
                Add registered workspace users
              </div>
              <div className="d-flex flex-wrap gap-2 mb-2">
                <div className="bf-search-box" style={{ flex: 1, minWidth: 190 }}>
                  <Search size={14} />
                  <input
                    className="bf-input"
                    placeholder="Search users by name or email..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <select
                  className="bf-select"
                  style={{ width: 'auto', minWidth: 145 }}
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  aria-label="Participant role"
                >
                  <option value="member">Team Member (Employee)</option>
                  <option value="organizer">Organizer</option>
                </select>
              </div>
              <div style={{ fontSize: 11.5, color: '#7c8498', marginBottom: 10 }}>
                Registered users are added directly with immediate access. External email invitations will be available once SMTP is configured.
              </div>

              <div className="d-flex flex-column gap-2" style={{ maxHeight: 190, overflowY: 'auto' }}>
                {loadingMembers ? (
                  <div style={{ fontSize: 12.5, color: '#7c8498', padding: '10px 4px' }}>Searching users...</div>
                ) : members.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: '#7c8498', padding: '10px 4px' }}>
                    No registered users match your search.
                  </div>
                ) : (
                  members.map((m) => {
                    const isOrg = isOrganizerMember(m);
                    const isAdded = isMemberAdded(m);
                    return (
                      <div
                        key={m._id}
                        className="d-flex align-items-center justify-content-between gap-2"
                        style={{
                          padding: '8px 10px',
                          background: '#ffffff',
                          border: '1px solid #eef0f6',
                          borderRadius: 9,
                        }}
                      >
                        <div className="d-flex align-items-center gap-2" style={{ minWidth: 0 }}>
                          <div
                            style={{
                              width: 30,
                              height: 30,
                              borderRadius: '50%',
                              background: '#efecff',
                              color: '#5741d9',
                              fontSize: 11.5,
                              fontWeight: 700,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            {getInitials(m.displayName || m.email)}
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 13, fontWeight: 600, color: '#15122b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {m.displayName}
                            </div>
                            <div style={{ fontSize: 11.5, color: '#7c8498', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {m.email}
                            </div>
                          </div>
                        </div>
                        {isOrg ? (
                          <span style={{ fontSize: 11.5, fontWeight: 600, color: '#5741d9' }}>Admin</span>
                        ) : isAdded ? (
                          <span style={{ fontSize: 11.5, fontWeight: 600, color: '#15803d' }}>Added</span>
                        ) : (
                          <button
                            type="button"
                            className="btn-bf-secondary"
                            style={{ padding: '4px 10px', fontSize: 12 }}
                            onClick={() => handleAdd(m)}
                            disabled={busyId === m._id}
                          >
                            <UserPlus size={13} /> {busyId === m._id ? 'Adding...' : 'Add'}
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Current participants list */}
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#15122b', marginBottom: 8 }}>
              People in this meeting
            </div>
            <div className="d-flex flex-column">
              {organizer && (
                <div
                  className="d-flex align-items-center justify-content-between gap-2"
                  style={{ padding: '10px 0', borderBottom: '1px solid #eef0f6' }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 600, color: '#15122b' }}>
                      {organizer.displayName || organizer.name || 'Admin'}
                    </div>
                    <div style={{ fontSize: 12, color: '#7c8498' }}>{organizer.email || ''}</div>
                  </div>
                  <span
                    style={{
                      fontSize: 11.5,
                      fontWeight: 600,
                      padding: '3px 9px',
                      borderRadius: 999,
                      background: '#efecff',
                      color: '#5741d9',
                    }}
                  >
                    Admin
                  </span>
                </div>
              )}

              {participants.length === 0 ? (
                <div style={{ fontSize: 13, color: '#7c8498', padding: '14px 0' }}>
                  No additional participants added yet.
                </div>
              ) : (
                participants.map((p, idx) => {
                  const name = p.user?.displayName || p.name || p.email || 'Participant';
                  const email = p.user?.email || p.email || '';
                  const removeKey = String(p.user?._id || p.user || p.email || idx);
                  return (
                    <div
                      key={removeKey}
                      className="d-flex align-items-center justify-content-between gap-2"
                      style={{
                        padding: '10px 0',
                        borderBottom: idx === participants.length - 1 ? 'none' : '1px solid #eef0f6',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 600, color: '#15122b' }}>{name}</div>
                        <div style={{ fontSize: 12, color: '#7c8498' }}>
                          {email || 'No email recorded'}
                          {p.inviteStatus === 'pending_email' && ' · External email invite postponed'}
                        </div>
                      </div>
                      <div className="d-flex align-items-center gap-2">
                        <span
                          style={{
                            fontSize: 11.5,
                            fontWeight: 600,
                            padding: '3px 9px',
                            borderRadius: 999,
                            background: p.role === 'organizer' ? '#e0f2fe' : '#f1f5f9',
                            color: p.role === 'organizer' ? '#0369a1' : '#475569',
                          }}
                        >
                          {p.role === 'organizer' ? 'Organizer' : 'Employee'}
                        </span>
                        {canManage && (
                          <button
                            type="button"
                            className="btn-bf-ghost"
                            style={{ padding: 5, color: '#b91c1c' }}
                            title="Remove participant"
                            onClick={() => handleRemove(p)}
                            disabled={busyId === removeKey}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        <div
          style={{
            padding: '12px 22px',
            background: '#f8f9fc',
            borderTop: '1px solid #e6e8f0',
            display: 'flex',
            justifyContent: 'flex-end',
          }}
        >
          <button type="button" className="btn-bf-secondary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
