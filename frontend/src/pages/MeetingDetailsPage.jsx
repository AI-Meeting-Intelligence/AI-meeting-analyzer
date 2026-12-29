import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Calendar,
  Clock,
  Users,
  UserPlus,
  Copy,
  Check,
  Hash,
  Share2,
  FileDown,
  LayoutGrid,
  FileText,
  Sparkles,
  MessageSquare,
  Upload,
  PlayCircle,
  Trash2,
  Edit3,
  AlertCircle,
  Archive,
  X,
} from 'lucide-react';
import api, { getApiErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { MeetingStatusBadge } from '../components/common/StatusBadge';
import ConfirmModal from '../components/common/ConfirmModal';
import OverviewTab from '../components/meetings/OverviewTab';
import TranscriptTab from '../components/meetings/TranscriptTab';
import AskAiTab from '../components/meetings/AskAiTab';
import CommentsTab from '../components/meetings/CommentsTab';
import ParticipantsSection from '../components/meetings/ParticipantsSection';
import { formatDate, formatDuration, getMeetingRoleLabel, getRoleBadgeClass } from '../utils/formatters';

export default function MeetingDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { systemStatus, setActiveMeetingRole } = useAuth();
  const toast = useToast();
  const fileInputRef = useRef(null);

  const [meeting, setMeeting] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('overview');
  const [seekTime, setSeekTime] = useState(null);

  const [processing, setProcessing] = useState(false);
  const [reanalyzing, setReanalyzing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);

  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [shareEmails, setShareEmails] = useState('');
  const [sendingEmail, setSendingEmail] = useState(false);

  const [showEditModal, setShowEditModal] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editDate, setEditDate] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [confirmDeleteRecording, setConfirmDeleteRecording] = useState(false);

  const loadMeeting = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const { data } = await api.get(`/meetings/${id}`);
      setMeeting(data.meeting);
    } catch (err) {
      if (!silent) toast.error(getApiErrorMessage(err));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [id, toast]);

  useEffect(() => {
    loadMeeting(false);
  }, [loadMeeting]);

  // Sync sidebar role display with current meeting context
  useEffect(() => {
    setActiveMeetingRole(meeting?.myRole || null);
    return () => {
      setActiveMeetingRole(null);
    };
  }, [meeting?.myRole, setActiveMeetingRole]);

  // Poll while processing
  useEffect(() => {
    if (!meeting || !['queued', 'transcribing', 'analyzing'].includes(meeting.status)) return;
    const interval = setInterval(async () => {
      try {
        const { data } = await api.get(`/meetings/${id}/status`);
        if (!['queued', 'transcribing', 'analyzing'].includes(data.status)) {
          loadMeeting(true);
        } else {
          setMeeting((prev) =>
            prev
              ? {
                  ...prev,
                  status: data.status,
                  processingProgress: data.processingProgress,
                  processingMessage: data.processingMessage,
                }
              : prev
          );
        }
      } catch {
        // Ignore transient polling error
      }
    }, 3500);
    return () => clearInterval(interval);
  }, [meeting, id, loadMeeting]);

  const handleUploadRecording = async (file) => {
    if (!file) return;
    const isReplacement = Boolean(meeting?.recording);
    const formData = new FormData();
    formData.append('recording', file);
    formData.append('autoProcess', 'true');
    try {
      setUploading(true);
      setUploadPct(0);
      await api.post(`/meetings/${id}/recording`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 300000,
        onUploadProgress: (evt) => evt.total && setUploadPct(Math.round((evt.loaded / evt.total) * 100)),
      });
      toast.success(
        isReplacement
          ? 'Recording replaced and analysis started!'
          : 'Recording uploaded and analysis started!'
      );
      loadMeeting(true);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not upload recording. Please try a valid MP3, WAV, or M4A file.'));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleStartProcessing = async () => {
    try {
      setProcessing(true);
      await api.post(`/meetings/${id}/process`);
      toast.success('Processing queued!');
      loadMeeting(true);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setProcessing(false);
    }
  };

  const handleReanalyze = async () => {
    try {
      setReanalyzing(true);
      await api.post(`/meetings/${id}/analyze`);
      toast.success('AI summary refreshed!');
      loadMeeting(true);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setReanalyzing(false);
    }
  };

  const handleExport = async (format, includeTranscript = false) => {
    setShowExportMenu(false);
    try {
      const response = await api.get(`/reports/${id}/${format}?includeTranscript=${includeTranscript}`, {
        responseType: 'blob',
      });
      const blob = new Blob([response.data]);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${meeting.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'meeting'}.${format}`;
      a.click();
      window.URL.revokeObjectURL(url);
      toast.success(`Downloaded ${format.toUpperCase()} report.`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not export report.'));
    }
  };

  const handleSendShareEmail = async (e) => {
    e.preventDefault();
    try {
      setSendingEmail(true);
      const { data } = await api.post(`/meetings/${id}/send-summary-email`, {
        recipients: shareEmails.trim() || undefined,
      });
      toast.success(data.message);
      setShowShareModal(false);
      setShareEmails('');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSendingEmail(false);
    }
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    try {
      await api.put(`/meetings/${id}`, {
        title: editTitle,
        description: editDesc,
        scheduledAt: editDate ? new Date(editDate).toISOString() : undefined,
      });
      toast.success('Meeting details updated.');
      setShowEditModal(false);
      loadMeeting(true);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const handleDeleteMeeting = async () => {
    try {
      await api.delete(`/meetings/${id}`);
      toast.success('Meeting deleted.');
      navigate('/meetings');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const handleArchiveMeeting = async () => {
    try {
      await api.post(`/meetings/${id}/archive`, { archived: true });
      toast.success('Meeting archived.');
      navigate('/meetings');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const handleDeleteRecording = async () => {
    try {
      await api.delete(`/meetings/${id}/recording`);
      toast.success('Recording deleted.');
      setConfirmDeleteRecording(false);
      loadMeeting(true);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  if (loading) {
    return <div style={{ padding: '60px 0', textAlign: 'center', color: '#7c8498' }}>Loading meeting details...</div>;
  }

  if (!meeting) {
    return (
      <div className="bf-card">
        <div className="bf-card-body text-center py-5">
          <h4 className="bf-heading">Meeting not found</h4>
          <p style={{ color: '#7c8498' }}>It may have been deleted or you may not have permission to view it.</p>
          <button type="button" className="btn-bf-primary" onClick={() => navigate('/meetings')}>Back to meetings</button>
        </div>
      </div>
    );
  }

  const handleCopyMeetingId = async () => {
    const code = meeting?.meetingCode;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = code;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedId(true);
    toast.success(`Meeting ID ${code} copied to clipboard.`);
    setTimeout(() => setCopiedId(false), 2000);
  };

  const permissions = meeting.permissions || {};
  const canManageRecording = Boolean(permissions.canManageRecording ?? meeting.canManage);
  const canDeleteRecording = Boolean(permissions.canDeleteRecording ?? meeting.canDeleteRecording);
  const canProcessRecording = Boolean(permissions.canProcessRecording ?? meeting.canManage);
  const canEditMeeting = Boolean(permissions.canEditMeeting ?? meeting.canEditMeeting);
  const canArchiveMeeting = Boolean(permissions.canArchiveMeeting ?? meeting.canArchiveMeeting);
  const canDeleteMeeting = Boolean(permissions.canDeleteMeeting ?? meeting.canDeleteMeeting);
  const canManageParticipants = Boolean(permissions.canManageParticipants ?? meeting.canManageParticipants);
  const totalParticipantCount = meeting.participantCount ?? ((meeting.participants?.length || 0) + 1);

  const isBusy = ['queued', 'transcribing', 'analyzing'].includes(meeting.status);
  const isNoAudioError =
    meeting.status === 'failed' &&
    /does not contain an audio stream/i.test(meeting.processingError || '');
  const canReplaceRecording =
    canManageRecording && meeting.recording && !isBusy && ['uploaded', 'failed'].includes(meeting.status);

  return (
    <div className="d-flex flex-column gap-4">
      {/* Header */}
      <div className="d-flex flex-wrap align-items-start justify-content-between gap-3">
        <div>
          <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
            <h1 className="bf-page-title" style={{ margin: 0 }}>{meeting.title}</h1>
            <MeetingStatusBadge status={meeting.status} showDot />
            {meeting.myRole && (
              <span className={`bf-badge ${getRoleBadgeClass(meeting.myRole)}`}>
                Your role: {getMeetingRoleLabel(meeting.myRole)}
              </span>
            )}
          </div>
          <div className="d-flex flex-wrap align-items-center gap-3" style={{ fontSize: 13, color: '#7c8498' }}>
            {meeting.meetingCode && (
              <span
                className="d-inline-flex align-items-center gap-1"
                style={{
                  background: '#f4f5f9',
                  border: '1px solid #e6e8f0',
                  color: '#15122b',
                  borderRadius: 8,
                  padding: '2px 8px',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                <Hash size={12} color="#5741d9" />
                {meeting.meetingCode}
                <button
                  type="button"
                  onClick={handleCopyMeetingId}
                  title="Copy Meeting ID"
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: '0 2px',
                    marginLeft: 2,
                    color: copiedId ? '#15803d' : '#5741d9',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                  }}
                >
                  {copiedId ? <Check size={13} /> : <Copy size={13} />}
                </button>
              </span>
            )}
            <span className="d-inline-flex align-items-center gap-1">
              <Calendar size={14} /> {formatDate(meeting.scheduledAt)}
            </span>
            <span className="d-inline-flex align-items-center gap-1">
              <Clock size={14} /> {formatDuration(meeting.durationSeconds)}
            </span>
            <button
              type="button"
              onClick={() => setActiveTab('participants')}
              className="d-inline-flex align-items-center gap-1"
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                color: '#5741d9',
                fontWeight: 600,
                fontSize: 13,
                cursor: 'pointer',
              }}
            >
              <Users size={14} />{' '}
              {totalParticipantCount}{' '}
              {totalParticipantCount === 1 ? 'participant' : 'participants'}
            </button>
          </div>
        </div>

        <div className="d-flex flex-wrap align-items-center gap-2">
          {canManageRecording && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,video/*,.mp3,.wav,.m4a,.mp4,.webm,.mov,.ogg,.flac,.mkv"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const selected = e.target.files?.[0];
                  e.target.value = '';
                  handleUploadRecording(selected);
                }}
              />
              {!meeting.recording && !isBusy && (
                <button
                  type="button"
                  className="btn-bf-primary"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                >
                  <Upload size={15} /> {uploading ? `Uploading ${uploadPct}%` : 'Upload recording'}
                </button>
              )}
              {canReplaceRecording && (
                <button
                  type="button"
                  className={isNoAudioError ? 'btn-bf-primary' : 'btn-bf-secondary'}
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading || processing}
                  title="Upload a replacement audio or video file (MP3, WAV, M4A, etc.)"
                >
                  <Upload size={15} /> {uploading ? `Uploading ${uploadPct}%` : 'Replace recording'}
                </button>
              )}
              {canProcessRecording && meeting.recording && !isBusy && ['uploaded', 'failed'].includes(meeting.status) && !isNoAudioError && (
                <button
                  type="button"
                  className="btn-bf-primary"
                  onClick={handleStartProcessing}
                  disabled={processing || uploading}
                >
                  <PlayCircle size={15} /> {meeting.status === 'failed' ? 'Retry analysis' : 'Run AI analysis'}
                </button>
              )}
            </>
          )}

          {canDeleteRecording && meeting.recording && !isBusy && (
            <button
              type="button"
              className="btn-bf-secondary"
              style={{ color: '#b45309' }}
              onClick={() => setConfirmDeleteRecording(true)}
              title="Delete recording"
            >
              Delete recording
            </button>
          )}

          {canEditMeeting && (
            <button
              type="button"
              className="btn-bf-secondary"
              onClick={() => {
                setEditTitle(meeting.title);
                setEditDesc(meeting.description || '');
                setEditDate(meeting.scheduledAt ? new Date(meeting.scheduledAt).toISOString().slice(0, 16) : '');
                setShowEditModal(true);
              }}
              title="Edit meeting"
            >
              <Edit3 size={14} />
            </button>
          )}

          {canArchiveMeeting && (
            <button
              type="button"
              className="btn-bf-secondary"
              onClick={() => setConfirmArchive(true)}
              title="Archive meeting"
            >
              <Archive size={14} />
            </button>
          )}

          {canDeleteMeeting && (
            <button
              type="button"
              className="btn-bf-secondary"
              style={{ color: '#b91c1c' }}
              onClick={() => setConfirmDelete(true)}
              title="Delete meeting"
            >
              <Trash2 size={14} />
            </button>
          )}

          {canManageParticipants && (
            <button
              type="button"
              className="btn-bf-secondary"
              onClick={() => setActiveTab('participants')}
            >
              <UserPlus size={14} /> Add Participants
            </button>
          )}

          <button type="button" className="btn-bf-secondary" onClick={() => setShowShareModal(true)} disabled={!meeting.summary}>
            <Share2 size={14} /> Share
          </button>

          <div className="position-relative">
            <button type="button" className="btn-bf-secondary" onClick={() => setShowExportMenu((v) => !v)}>
              <FileDown size={14} /> Export
            </button>
            {showExportMenu && (
              <div
                className="bf-card"
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 'calc(100% + 6px)',
                  minWidth: 230,
                  zIndex: 50,
                  boxShadow: '0 12px 30px rgba(21,18,43,0.14)',
                  padding: 6,
                }}
              >
                <button type="button" className="btn-bf-ghost w-100 justify-content-start" onClick={() => handleExport('pdf', false)}>
                  PDF — Summary &amp; tasks
                </button>
                <button type="button" className="btn-bf-ghost w-100 justify-content-start" onClick={() => handleExport('pdf', true)}>
                  PDF — Full with transcript
                </button>
                <button type="button" className="btn-bf-ghost w-100 justify-content-start" onClick={() => handleExport('docx', false)}>
                  DOCX — Summary &amp; tasks
                </button>
                <button type="button" className="btn-bf-ghost w-100 justify-content-start" onClick={() => handleExport('docx', true)}>
                  DOCX — Full with transcript
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Live processing status banner */}
      {isBusy && (
        <div className="bf-card" style={{ background: '#f5f3ff', borderColor: '#ddd6fe' }}>
          <div className="bf-card-body py-3">
            <div className="d-flex justify-content-between align-items-center mb-2">
              <span style={{ fontSize: 13.5, fontWeight: 600, color: '#5741d9' }}>
                {meeting.processingMessage || 'Processing meeting recording...'}
              </span>
              <span style={{ fontSize: 12.5, fontWeight: 700, color: '#5741d9' }}>{meeting.processingProgress || 15}%</span>
            </div>
            <div className="progress" style={{ height: 6, borderRadius: 999 }}>
              <div className="progress-bar progress-bar-striped progress-bar-animated" style={{ width: `${meeting.processingProgress || 15}%`, background: '#5741d9' }} />
            </div>
          </div>
        </div>
      )}

      {meeting.status === 'failed' && meeting.processingError && (
        <div className="bf-card" style={{ background: '#feecec', borderColor: '#fecaca' }}>
          <div className="bf-card-body py-3 d-flex flex-wrap align-items-center justify-content-between gap-3">
            <div className="d-flex align-items-start gap-3" style={{ flex: 1, minWidth: 240 }}>
              <AlertCircle size={18} color="#b91c1c" style={{ flexShrink: 0, marginTop: 2 }} />
              <div style={{ fontSize: 13.5, color: '#991b1b' }}>
                <div>
                  <strong>Processing failed:</strong> {meeting.processingError}
                </div>
                {isNoAudioError && (
                  <div style={{ fontSize: 12.5, marginTop: 4, opacity: 0.9 }}>
                    Please replace this recording with a file containing audio (such as MP3, WAV, or M4A). Your meeting details and other data will be preserved.
                  </div>
                )}
              </div>
            </div>
            {canReplaceRecording && (
              <button
                type="button"
                className="btn-bf-secondary"
                style={{ borderColor: '#fca5a5', color: '#991b1b', background: '#fff' }}
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading || processing}
              >
                <Upload size={14} /> {uploading ? `Uploading ${uploadPct}%` : 'Replace recording'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Underline tabs */}
      <div className="bf-tabs">
        <button type="button" className={`bf-tab ${activeTab === 'overview' ? 'active' : ''}`} onClick={() => setActiveTab('overview')}>
          <LayoutGrid size={15} /> Overview
        </button>
        <button type="button" className={`bf-tab ${activeTab === 'transcript' ? 'active' : ''}`} onClick={() => setActiveTab('transcript')}>
          <FileText size={15} /> Transcript
        </button>
        <button type="button" className={`bf-tab ${activeTab === 'ask' ? 'active' : ''}`} onClick={() => setActiveTab('ask')}>
          <Sparkles size={15} /> Ask AI
        </button>
        <button type="button" className={`bf-tab ${activeTab === 'comments' ? 'active' : ''}`} onClick={() => setActiveTab('comments')}>
          <MessageSquare size={15} /> Comments {meeting.commentCount > 0 ? `(${meeting.commentCount})` : ''}
        </button>
        <button type="button" className={`bf-tab ${activeTab === 'participants' ? 'active' : ''}`} onClick={() => setActiveTab('participants')}>
          <Users size={15} /> Participants ({totalParticipantCount})
        </button>
      </div>

      {/* Tab Body */}
      {activeTab === 'overview' && (
        <OverviewTab
          meeting={meeting}
          onSeek={(sec) => setSeekTime(sec)}
          onSwitchTab={(tab) => setActiveTab(tab)}
          onReanalyze={handleReanalyze}
          reanalyzing={reanalyzing}
        />
      )}
      {activeTab === 'transcript' && (
        <TranscriptTab
          meeting={meeting}
          initialSeekTime={seekTime}
          onTranscriptUpdated={() => loadMeeting(true)}
        />
      )}
      {activeTab === 'ask' && (
        <AskAiTab
          meeting={meeting}
          onJumpToTimestamp={(sec) => {
            setSeekTime(sec);
            setActiveTab('transcript');
          }}
        />
      )}
      {activeTab === 'comments' && <CommentsTab meeting={meeting} />}
      {activeTab === 'participants' && (
        <ParticipantsSection
          meeting={meeting}
          onMeetingUpdated={() => loadMeeting(true)}
        />
      )}

      {/* Share Summary Email Modal */}
      {showShareModal && (
        <div className="bf-modal-backdrop" onClick={() => setShowShareModal(false)}>
          <div className="bf-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: '18px 22px', borderBottom: '1px solid #e6e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h4 className="bf-heading" style={{ margin: 0, fontSize: 17 }}>Share meeting summary</h4>
              <button type="button" className="btn-bf-ghost" onClick={() => setShowShareModal(false)}><X size={18} /></button>
            </div>
            <form onSubmit={handleSendShareEmail}>
              <div style={{ padding: '20px 22px' }}>
                <label className="bf-label">Recipient email(s)</label>
                <input
                  className="bf-input"
                  placeholder="Leave blank to send to organizer & all participants"
                  value={shareEmails}
                  onChange={(e) => setShareEmails(e.target.value)}
                />
                <div style={{ fontSize: 12, color: '#7c8498', marginTop: 6 }}>
                  {systemStatus?.email?.configured
                    ? 'Separate multiple email addresses with commas. Uses your SMTP configuration in backend/.env.'
                    : 'Custom meeting summary emails are a planned future feature. SMTP/Nodemailer is intentionally not configured in the initial implementation.'}
                </div>
              </div>
              <div style={{ padding: '14px 22px', background: '#f8f9fc', borderTop: '1px solid #e6e8f0', display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button type="button" className="btn-bf-secondary" onClick={() => setShowShareModal(false)}>Cancel</button>
                <button type="submit" className="btn-bf-primary" disabled={sendingEmail || !systemStatus?.email?.configured}>
                  {sendingEmail ? 'Sending...' : 'Send summary email'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Meeting Modal */}
      {showEditModal && (
        <div className="bf-modal-backdrop" onClick={() => setShowEditModal(false)}>
          <div className="bf-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: '18px 22px', borderBottom: '1px solid #e6e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h4 className="bf-heading" style={{ margin: 0, fontSize: 17 }}>Edit meeting</h4>
              <button type="button" className="btn-bf-ghost" onClick={() => setShowEditModal(false)}><X size={18} /></button>
            </div>
            <form onSubmit={handleSaveEdit}>
              <div style={{ padding: '20px 22px' }} className="d-flex flex-column gap-3">
                <div>
                  <label className="bf-label">Title</label>
                  <input className="bf-input" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} required />
                </div>
                <div>
                  <label className="bf-label">Date &amp; time</label>
                  <input type="datetime-local" className="bf-input" value={editDate} onChange={(e) => setEditDate(e.target.value)} />
                </div>
                <div>
                  <label className="bf-label">Description</label>
                  <textarea rows={3} className="bf-textarea" value={editDesc} onChange={(e) => setEditDesc(e.target.value)} />
                </div>
              </div>
              <div style={{ padding: '14px 22px', background: '#f8f9fc', borderTop: '1px solid #e6e8f0', display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button type="button" className="btn-bf-secondary" onClick={() => setShowEditModal(false)}>Cancel</button>
                <button type="submit" className="btn-bf-primary">Save changes</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmArchive}
        title="Archive meeting"
        message={`Archive "${meeting.title}"? It will be moved out of the active meetings list while preserving all records.`}
        confirmLabel="Archive meeting"
        onConfirm={handleArchiveMeeting}
        onCancel={() => setConfirmArchive(false)}
      />

      <ConfirmModal
        open={confirmDeleteRecording}
        title="Delete recording"
        message={`Remove the uploaded recording from "${meeting.title}"? Meeting details and participant roles will remain intact.`}
        confirmLabel="Delete recording"
        danger
        onConfirm={handleDeleteRecording}
        onCancel={() => setConfirmDeleteRecording(false)}
      />

      <ConfirmModal
        open={confirmDelete}
        title="Delete meeting"
        message={`Are you sure you want to permanently delete "${meeting.title}" along with its recording, transcript, summary, comments, and action items?`}
        confirmLabel="Delete meeting"
        danger
        onConfirm={handleDeleteMeeting}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}
