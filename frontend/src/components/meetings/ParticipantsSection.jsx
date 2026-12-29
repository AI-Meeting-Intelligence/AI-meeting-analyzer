import React, { useCallback, useEffect, useState } from 'react';
import {
  ShieldCheck,
  UserCog,
  Users,
  Search,
  UserPlus,
  Trash2,
  ArrowRightLeft,
} from 'lucide-react';
import api, { getApiErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import ConfirmModal from '../common/ConfirmModal';
import { getInitials } from '../../utils/formatters';

function ParticipantAvatar({ person }) {
  const [imgFailed, setImgFailed] = useState(false);
  const name = person?.displayName || person?.name || person?.email || 'User';

  if (person?.avatarUrl && !imgFailed) {
    return (
      <img
        src={person.avatarUrl}
        alt={name}
        onError={() => setImgFailed(true)}
        style={{
          width: 38,
          height: 38,
          borderRadius: '50%',
          objectFit: 'cover',
          flexShrink: 0,
          border: '1px solid #e6e8f0',
        }}
      />
    );
  }

  return (
    <div
      style={{
        width: 38,
        height: 38,
        borderRadius: '50%',
        background: person?.role === 'admin' ? '#efecff' : person?.role === 'organizer' ? '#e0f2fe' : '#f1f5f9',
        color: person?.role === 'admin' ? '#5741d9' : person?.role === 'organizer' ? '#0369a1' : '#475569',
        fontSize: 13,
        fontWeight: 700,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      {getInitials(name)}
    </div>
  );
}

function buildGroupedFallback(meeting) {
  const adminRef = meeting?.admin || meeting?.organizer || null;
  const adminId = adminRef?._id ? String(adminRef._id) : adminRef ? String(adminRef) : '';
  const admin = adminRef
    ? {
        userId: adminId,
        displayName: adminRef.displayName || adminRef.name || adminRef.email || 'Admin',
        email: adminRef.email || '',
        avatarUrl: adminRef.avatarUrl || '',
        role: 'admin',
        roleLabel: 'Admin',
        isRegistered: true,
      }
    : null;

  const organizers = [];
  const members = [];
  const seen = new Set();
  if (adminId) seen.add(`id:${adminId}`);
  if (admin?.email) seen.add(`email:${admin.email.toLowerCase()}`);

  for (const p of meeting?.participants || []) {
    const pUser = p.user && typeof p.user === 'object' ? p.user : null;
    const pId = pUser?._id ? String(pUser._id) : p.user ? String(p.user) : '';
    const pEmail = (pUser?.email || p.email || '').toLowerCase();
    if (pId && seen.has(`id:${pId}`)) continue;
    if (!pId && pEmail && seen.has(`email:${pEmail}`)) continue;
    if (pId) seen.add(`id:${pId}`);
    if (pEmail) seen.add(`email:${pEmail}`);

    const role = p.role === 'organizer' ? 'organizer' : 'member';
    const item = {
      userId: pId || null,
      displayName: pUser?.displayName || p.name || pEmail || 'Employee',
      email: pEmail,
      avatarUrl: pUser?.avatarUrl || '',
      role,
      roleLabel: role === 'organizer' ? 'Organizer' : 'Employee',
      inviteStatus: p.inviteStatus || 'added',
      isRegistered: Boolean(pId),
    };
    if (role === 'organizer') organizers.push(item);
    else members.push(item);
  }

  return { admin, organizers, members, totalCount: (admin ? 1 : 0) + organizers.length + members.length };
}

export default function ParticipantsSection({ meeting, onMeetingUpdated }) {
  const toast = useToast();
  const canManageParticipants = Boolean(
    meeting?.permissions?.canManageParticipants ?? meeting?.canManageParticipants
  );
  const canTransferOwnership = Boolean(
    meeting?.permissions?.canTransferOwnership ?? meeting?.canTransferOwnership
  );

  const [search, setSearch] = useState('');
  const [selectedRole, setSelectedRole] = useState('member');
  const [directory, setDirectory] = useState([]);
  const [loadingDir, setLoadingDir] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [transferTarget, setTransferTarget] = useState(null);

  const grouped = meeting?.groupedParticipants || buildGroupedFallback(meeting);
  const totalCount = grouped.totalCount ?? meeting?.participantCount ?? 1;

  const loadDirectory = useCallback(async (query) => {
    try {
      setLoadingDir(true);
      const params = { limit: 30 };
      if (query.trim()) params.search = query.trim();
      const { data } = await api.get('/auth/members', { params });
      setDirectory(data.members || []);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not load registered users.'));
    } finally {
      setLoadingDir(false);
    }
  }, [toast]);

  useEffect(() => {
    if (!canManageParticipants) return undefined;
    const timer = setTimeout(() => loadDirectory(search), 220);
    return () => clearTimeout(timer);
  }, [canManageParticipants, search, loadDirectory]);

  const adminId = grouped.admin?.userId ? String(grouped.admin.userId) : '';
  const existingUserIds = new Set(
    [...grouped.organizers, ...grouped.members].map((p) => String(p.userId || '')).filter(Boolean)
  );
  const existingEmails = new Set(
    [...grouped.organizers, ...grouped.members].map((p) => (p.email || '').toLowerCase()).filter(Boolean)
  );

  const handleAdd = async (member) => {
    try {
      setBusyId(member._id);
      const { data } = await api.post(`/meetings/${meeting._id}/participants`, {
        userId: member._id,
        role: selectedRole,
      });
      toast.success(data.message || `${member.displayName} added.`);
      onMeetingUpdated?.();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setBusyId('');
    }
  };

  const handleRoleChange = async (person, nextRole) => {
    const idOrEmail = person.userId || person.email;
    if (!idOrEmail || nextRole === person.role) return;
    try {
      setBusyId(`role:${idOrEmail}`);
      const { data } = await api.patch(
        `/meetings/${meeting._id}/participants/${encodeURIComponent(String(idOrEmail))}/role`,
        { role: nextRole }
      );
      toast.success(data.message || 'Participant role updated.');
      onMeetingUpdated?.();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setBusyId('');
    }
  };

  const handleRemove = async (person) => {
    const idOrEmail = person.userId || person.email;
    if (!idOrEmail) return;
    try {
      setBusyId(`rm:${idOrEmail}`);
      const { data } = await api.delete(
        `/meetings/${meeting._id}/participants/${encodeURIComponent(String(idOrEmail))}`
      );
      toast.success(data.message || 'Participant removed.');
      onMeetingUpdated?.();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setBusyId('');
    }
  };

  const handleConfirmTransfer = async () => {
    if (!transferTarget?.userId) return;
    try {
      setBusyId(`tx:${transferTarget.userId}`);
      const { data } = await api.post(`/meetings/${meeting._id}/transfer-ownership`, {
        newAdminUserId: transferTarget.userId,
      });
      toast.success(data.message || 'Meeting ownership transferred.');
      setTransferTarget(null);
      onMeetingUpdated?.();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setBusyId('');
    }
  };

  const renderRow = (person, { isAdminRow = false } = {}) => {
    const key = person.userId || person.email || person.displayName;
    const isBusy =
      busyId === `role:${key}` || busyId === `rm:${key}` || busyId === `tx:${person.userId}`;
    const badgeClass =
      person.role === 'admin'
        ? 'bf-badge bf-badge-primary'
        : person.role === 'organizer'
        ? 'bf-badge bf-badge-info'
        : 'bf-badge bf-badge-muted';

    return (
      <div
        key={key}
        className="d-flex flex-wrap align-items-center justify-content-between gap-3"
        style={{
          padding: '12px 14px',
          background: '#ffffff',
          border: '1px solid #eef0f6',
          borderRadius: 12,
        }}
      >
        <div className="d-flex align-items-center gap-3" style={{ minWidth: 0, flex: 1 }}>
          <ParticipantAvatar person={person} />
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: 14,
                fontWeight: 600,
                color: '#15122b',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {person.displayName}
            </div>
            <div
              style={{
                fontSize: 12.5,
                color: '#7c8498',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {person.email || 'No email recorded'}
              {person.inviteStatus === 'pending_email' && ' · Pending email invite'}
            </div>
          </div>
        </div>

        <div className="d-flex flex-wrap align-items-center gap-2">
          {!isAdminRow && canManageParticipants ? (
            <select
              className="bf-select"
              style={{ width: 'auto', minWidth: 138, padding: '5px 10px', fontSize: 12.5 }}
              value={person.role}
              disabled={isBusy}
              aria-label={`Role for ${person.displayName}`}
              onChange={(e) => handleRoleChange(person, e.target.value)}
            >
              <option value="organizer">Organizer</option>
              <option value="member">Employee</option>
            </select>
          ) : (
            <span className={badgeClass}>
              {person.role === 'admin' ? 'Admin' : person.role === 'organizer' ? 'Organizer' : 'Employee'}
            </span>
          )}

          {!isAdminRow && canTransferOwnership && person.isRegistered && person.userId && (
            <button
              type="button"
              className="btn-bf-secondary"
              style={{ padding: '5px 9px', fontSize: 12 }}
              title={`Transfer Admin ownership to ${person.displayName}`}
              disabled={isBusy}
              onClick={() => setTransferTarget(person)}
            >
              <ArrowRightLeft size={13} />
              <span className="d-none d-sm-inline">Make Admin</span>
            </button>
          )}

          {!isAdminRow && canManageParticipants && (
            <button
              type="button"
              className="btn-bf-ghost"
              style={{ padding: 6, color: '#b91c1c' }}
              title={`Remove ${person.displayName}`}
              aria-label={`Remove ${person.displayName}`}
              disabled={isBusy}
              onClick={() => handleRemove(person)}
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="row g-4">
      <div className={canManageParticipants ? 'col-lg-7 d-flex flex-column gap-4' : 'col-12 d-flex flex-column gap-4'}>
        <div className="bf-card">
          <div className="bf-card-body d-flex flex-column gap-4">
            <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
              <div>
                <h4 className="bf-heading" style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>
                  Participants ({totalCount})
                </h4>
                <p style={{ fontSize: 13, color: '#7c8498', margin: '4px 0 0' }}>
                  Meeting-level roles govern access only within this meeting and do not change global account roles.
                </p>
              </div>
              <span className="bf-badge bf-badge-muted">
                Total: {totalCount} {totalCount === 1 ? 'person' : 'people'}
              </span>
            </div>

            {/* Admin Group */}
            <div>
              <div className="d-flex align-items-center gap-2 mb-2" style={{ fontSize: 12.5, fontWeight: 700, color: '#5741d9', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                <ShieldCheck size={14} /> Admin ({grouped.admin ? 1 : 0})
              </div>
              {grouped.admin ? (
                renderRow(grouped.admin, { isAdminRow: true })
              ) : (
                <div style={{ fontSize: 13, color: '#7c8498' }}>No meeting Admin assigned.</div>
              )}
            </div>

            {/* Organizers Group */}
            <div>
              <div className="d-flex align-items-center gap-2 mb-2" style={{ fontSize: 12.5, fontWeight: 700, color: '#0369a1', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                <UserCog size={14} /> Organizers ({grouped.organizers.length})
              </div>
              {grouped.organizers.length === 0 ? (
                <div style={{ fontSize: 13, color: '#7c8498', padding: '10px 12px', background: '#f8f9fc', borderRadius: 10 }}>
                  No additional Organizers assigned yet.
                </div>
              ) : (
                <div className="d-flex flex-column gap-2">
                  {grouped.organizers.map((p) => renderRow(p))}
                </div>
              )}
            </div>

            {/* Team Members Group */}
            <div>
              <div className="d-flex align-items-center gap-2 mb-2" style={{ fontSize: 12.5, fontWeight: 700, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                <Users size={14} /> Team Members ({grouped.members.length})
              </div>
              {grouped.members.length === 0 ? (
                <div style={{ fontSize: 13, color: '#7c8498', padding: '10px 12px', background: '#f8f9fc', borderRadius: 10 }}>
                  No Team Members (Employees) added yet.
                </div>
              ) : (
                <div className="d-flex flex-column gap-2">
                  {grouped.members.map((p) => renderRow(p))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Admin-only Add Participant panel */}
      {canManageParticipants && (
        <div className="col-lg-5">
          <div className="bf-card">
            <div className="bf-card-body">
              <h5 className="bf-heading" style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>
                Add registered user
              </h5>
              <p style={{ fontSize: 12.5, color: '#7c8498', marginBottom: 14 }}>
                Assign each added user as an <strong>Organizer</strong> or <strong>Team Member (Employee)</strong>. Only one Admin exists per meeting.
              </p>

              <div className="d-flex flex-column gap-2 mb-3">
                <div className="bf-search-box">
                  <Search size={14} />
                  <input
                    className="bf-input"
                    placeholder="Search registered users by name or email..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <select
                  className="bf-select"
                  value={selectedRole}
                  onChange={(e) => setSelectedRole(e.target.value)}
                  aria-label="Meeting role for added user"
                >
                  <option value="member">Team Member (Employee)</option>
                  <option value="organizer">Organizer</option>
                </select>
              </div>

              <div className="d-flex flex-column gap-2" style={{ maxHeight: 360, overflowY: 'auto' }}>
                {loadingDir ? (
                  <div style={{ fontSize: 13, color: '#7c8498', padding: '12px 0' }}>Searching workspace users...</div>
                ) : directory.length === 0 ? (
                  <div style={{ fontSize: 13, color: '#7c8498', padding: '12px 0' }}>No matching registered users found.</div>
                ) : (
                  directory.map((m) => {
                    const isCurrentAdmin = adminId && String(m._id) === adminId;
                    const alreadyAdded =
                      existingUserIds.has(String(m._id)) ||
                      (m.email && existingEmails.has(m.email.toLowerCase()));

                    return (
                      <div
                        key={m._id}
                        className="d-flex align-items-center justify-content-between gap-2"
                        style={{
                          padding: '9px 10px',
                          background: '#f8f9fc',
                          border: '1px solid #eef0f6',
                          borderRadius: 10,
                        }}
                      >
                        <div className="d-flex align-items-center gap-2" style={{ minWidth: 0 }}>
                          <ParticipantAvatar person={{ displayName: m.displayName, email: m.email, avatarUrl: m.avatarUrl, role: 'member' }} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 13, fontWeight: 600, color: '#15122b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {m.displayName}
                            </div>
                            <div style={{ fontSize: 11.5, color: '#7c8498', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {m.email}
                            </div>
                          </div>
                        </div>

                        {isCurrentAdmin ? (
                          <span className="bf-badge bf-badge-primary">Admin</span>
                        ) : alreadyAdded ? (
                          <span className="bf-badge bf-badge-success">Added</span>
                        ) : (
                          <button
                            type="button"
                            className="btn-bf-secondary"
                            style={{ padding: '4px 10px', fontSize: 12, flexShrink: 0 }}
                            disabled={busyId === m._id}
                            onClick={() => handleAdd(m)}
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
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(transferTarget)}
        title="Transfer meeting Admin ownership"
        message={
          transferTarget
            ? `Transfer Admin ownership of "${meeting.title}" to ${transferTarget.displayName}? You will remain in this meeting as an Organizer and will no longer have Admin-only controls.`
            : ''
        }
        confirmLabel="Transfer ownership"
        onConfirm={handleConfirmTransfer}
        onCancel={() => setTransferTarget(null)}
      />
    </div>
  );
}
