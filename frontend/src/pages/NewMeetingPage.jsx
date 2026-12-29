import React, { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Upload, X, FileAudio, FileVideo, UserPlus } from 'lucide-react';
import api, { getApiErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import ParticipantsModal from '../components/meetings/ParticipantsModal';
import { formatBytes } from '../utils/formatters';

const ALLOWED_EXTENSIONS = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac', '.mp4', '.webm', '.mov', '.avi', '.mkv'];
const MAX_MB = 250;

export default function NewMeetingPage() {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const fileInputRef = useRef(null);

  const [title, setTitle] = useState('');
  const [scheduledAt, setScheduledAt] = useState(() => new Date().toISOString().slice(0, 16));
  const [participants, setParticipants] = useState([]);
  const [showParticipantsModal, setShowParticipantsModal] = useState(false);
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');
  const [minSpeakers, setMinSpeakers] = useState(2);
  const [maxSpeakers, setMaxSpeakers] = useState(6);

  const [file, setFile] = useState(null);
  const [dragActive, setDragActive] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [stageLabel, setStageLabel] = useState('');

  const validateAndSetFile = (selected) => {
    if (!selected) return;
    const lowerName = (selected.name || '').toLowerCase();
    const extOk = ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
    if (!extOk) {
      toast.error('Unsupported file format. Please choose MP3, WAV, M4A, MP4, WebM, MOV, or similar.');
      return;
    }
    if (selected.size > MAX_MB * 1024 * 1024) {
      toast.error(`File exceeds the ${MAX_MB} MB limit.`);
      return;
    }
    setFile(selected);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragActive(false);
    const dropped = e.dataTransfer?.files?.[0];
    if (dropped) validateAndSetFile(dropped);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error('Please enter a meeting title.');
      return;
    }

    try {
      setSubmitting(true);
      setStageLabel('Creating meeting...');
      const { data: createData } = await api.post('/meetings', {
        title: title.trim(),
        scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : new Date().toISOString(),
        participants,
        description: description.trim(),
        tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
      });

      const meetingId = createData.meeting._id;

      if (file) {
        setStageLabel('Uploading recording to Cloudinary...');
        const formData = new FormData();
        formData.append('recording', file);
        formData.append('autoProcess', 'true');
        formData.append('minSpeakers', String(minSpeakers));
        formData.append('maxSpeakers', String(maxSpeakers));

        try {
          await api.post(`/meetings/${meetingId}/recording`, formData, {
            headers: { 'Content-Type': 'multipart/form-data' },
            timeout: 300000,
            onUploadProgress: (evt) => {
              if (evt.total) {
                setUploadProgress(Math.round((evt.loaded / evt.total) * 100));
              }
            },
          });
          toast.success('Meeting created, recording uploaded, and analysis queued!');
        } catch (uploadErr) {
          toast.error(`Meeting saved, but recording upload failed: ${getApiErrorMessage(uploadErr)}`);
        }
      } else {
        toast.success('Meeting created successfully.');
      }

      navigate(`/meetings/${meetingId}`);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSubmitting(false);
      setStageLabel('');
    }
  };

  return (
    <div className="d-flex flex-column gap-4">
      <div>
        <div className="bf-eyebrow">New recording</div>
        <h1 className="bf-page-title">New meeting</h1>
        <p className="bf-page-subtitle">Add a recording to generate a transcript, summary, and action items.</p>
      </div>

      <form onSubmit={handleSubmit}>
        <div className="row g-4">
          <div className="col-lg-8">
            <div className="bf-card">
              <div className="bf-card-body">
                <h4 className="bf-heading" style={{ fontSize: 18, fontWeight: 700, marginBottom: 20 }}>
                  Meeting details
                </h4>

                <div className="mb-3">
                  <label className="bf-label" htmlFor="mtg-title">Meeting title</label>
                  <input
                    id="mtg-title"
                    className="bf-input"
                    placeholder="e.g. Weekly product sync"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                  />
                </div>

                <div className="row g-3 mb-3">
                  <div className="col-md-6">
                    <label className="bf-label" htmlFor="mtg-date">Meeting date &amp; time</label>
                    <input
                      id="mtg-date"
                      type="datetime-local"
                      className="bf-input"
                      value={scheduledAt}
                      onChange={(e) => setScheduledAt(e.target.value)}
                    />
                  </div>
                  <div className="col-md-6">
                    <label className="bf-label">Meeting Admin (You)</label>
                    <input className="bf-input" value={user?.displayName || user?.email || ''} readOnly style={{ background: '#f8f9fc' }} />
                  </div>
                </div>

                <div className="mb-3">
                  <div className="d-flex align-items-center justify-content-between mb-1">
                    <label className="bf-label mb-0">
                      Participants ({participants.length + 1})
                    </label>
                    <button
                      type="button"
                      className="btn-bf-secondary"
                      style={{ padding: '4px 10px', fontSize: 12 }}
                      onClick={() => setShowParticipantsModal(true)}
                    >
                      <UserPlus size={13} /> Add Participants
                    </button>
                  </div>
                  {participants.length === 0 ? (
                    <div
                      style={{
                        border: '1px dashed #cbd5e1',
                        borderRadius: 10,
                        padding: '10px 14px',
                        fontSize: 12.5,
                        color: '#7c8498',
                        background: '#f8f9fc',
                      }}
                    >
                      Only you (Meeting Admin) are included so far. Click <strong>Add Participants</strong> to search and add registered workspace users as Organizers or Team Members.
                    </div>
                  ) : (
                    <div className="d-flex flex-wrap gap-2 mt-1">
                      {participants.map((p) => (
                        <span
                          key={p.user || p.email}
                          className="d-inline-flex align-items-center gap-2"
                          style={{
                            background: '#efecff',
                            color: '#3b2c99',
                            borderRadius: 999,
                            padding: '5px 10px',
                            fontSize: 12.5,
                            fontWeight: 600,
                          }}
                        >
                          <span>{p.name || p.email}</span>
                          <span style={{ fontSize: 11, opacity: 0.75 }}>({p.role === 'organizer' ? 'Organizer' : 'Employee'})</span>
                          <button
                            type="button"
                            onClick={() => setParticipants((prev) => prev.filter((item) => (item.user || item.email) !== (p.user || p.email)))}
                            style={{ background: 'none', border: 'none', padding: 0, color: '#5741d9', cursor: 'pointer', display: 'inline-flex' }}
                            aria-label={`Remove ${p.name || p.email}`}
                          >
                            <X size={13} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <div style={{ fontSize: 12, color: '#7c8498', marginTop: 5 }}>
                    Registered users are added directly with immediate access. External email invitations will be enabled once SMTP is configured.
                  </div>
                </div>

                <div className="mb-3">
                  <label className="bf-label" htmlFor="mtg-desc">Description (optional)</label>
                  <textarea
                    id="mtg-desc"
                    rows={4}
                    className="bf-textarea"
                    placeholder="Add the agenda or context for this meeting."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </div>

                <div className="row g-3 mb-4">
                  <div className="col-md-6">
                    <label className="bf-label" htmlFor="mtg-tags">Tags (optional)</label>
                    <input
                      id="mtg-tags"
                      className="bf-input"
                      placeholder="product, onboarding, q4"
                      value={tags}
                      onChange={(e) => setTags(e.target.value)}
                    />
                  </div>
                  <div className="col-md-3 col-6">
                    <label className="bf-label" htmlFor="min-sp">Min speakers</label>
                    <input
                      id="min-sp"
                      type="number"
                      min={1}
                      max={10}
                      className="bf-input"
                      value={minSpeakers}
                      onChange={(e) => setMinSpeakers(Number(e.target.value))}
                    />
                  </div>
                  <div className="col-md-3 col-6">
                    <label className="bf-label" htmlFor="max-sp">Max speakers</label>
                    <input
                      id="max-sp"
                      type="number"
                      min={1}
                      max={10}
                      className="bf-input"
                      value={maxSpeakers}
                      onChange={(e) => setMaxSpeakers(Number(e.target.value))}
                    />
                  </div>
                </div>

                {submitting && (
                  <div className="mb-3">
                    <div className="d-flex justify-content-between mb-1" style={{ fontSize: 12.5, fontWeight: 600, color: '#5741d9' }}>
                      <span>{stageLabel || 'Working...'}</span>
                      {file && <span>{uploadProgress}%</span>}
                    </div>
                    <div className="progress" style={{ height: 7, borderRadius: 999 }}>
                      <div
                        className="progress-bar"
                        style={{
                          width: `${file ? uploadProgress : 65}%`,
                          background: '#5741d9',
                          transition: 'width 0.2s ease',
                        }}
                      />
                    </div>
                  </div>
                )}

                <hr style={{ borderColor: '#eef0f6', margin: '18px 0' }} />

                <div className="d-flex justify-content-end gap-2">
                  <Link to="/meetings" className="btn-bf-secondary">Cancel</Link>
                  <button type="submit" className="btn-bf-primary" disabled={submitting}>
                    {submitting ? 'Processing...' : file ? 'Create & analyze' : 'Create meeting'}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="col-lg-4 d-flex flex-column gap-4">
            <div className="bf-card">
              <div className="bf-card-body">
                <h4 className="bf-heading" style={{ fontSize: 17, fontWeight: 700, marginBottom: 4 }}>
                  Recording
                </h4>
                <p style={{ fontSize: 13, color: '#7c8498', marginBottom: 16 }}>
                  Upload one audio or video recording.
                </p>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="audio/*,video/*,.mp3,.wav,.m4a,.mp4,.webm,.mov,.ogg,.flac,.mkv"
                  style={{ display: 'none' }}
                  onChange={(e) => validateAndSetFile(e.target.files?.[0])}
                />

                {!file ? (
                  <div
                    className={`bf-dropzone ${dragActive ? 'drag-active' : ''}`}
                    onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={handleDrop}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload size={22} color="#5741d9" style={{ marginBottom: 10 }} />
                    <div style={{ fontSize: 14, fontWeight: 700, color: '#15122b', marginBottom: 4 }}>
                      Drag and drop your recording
                    </div>
                    <div style={{ fontSize: 12, color: '#7c8498', marginBottom: 14 }}>
                      MP3, WAV, M4A, MP4, or WebM (max {MAX_MB} MB)
                    </div>
                    <button
                      type="button"
                      className="btn-bf-secondary"
                      onClick={(e) => {
                        e.stopPropagation();
                        fileInputRef.current?.click();
                      }}
                    >
                      Browse files
                    </button>
                  </div>
                ) : (
                  <div style={{ background: '#f8f9fc', border: '1px solid #e6e8f0', borderRadius: 12, padding: 14 }}>
                    <div className="d-flex align-items-center gap-3">
                      <div style={{ width: 38, height: 38, borderRadius: 10, background: '#efecff', color: '#5741d9', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        {file.type.startsWith('video/') ? <FileVideo size={18} /> : <FileAudio size={18} />}
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 600, color: '#15122b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {file.name}
                        </div>
                        <div style={{ fontSize: 12, color: '#7c8498' }}>{formatBytes(file.size)}</div>
                      </div>
                      <button
                        type="button"
                        className="btn-bf-ghost"
                        style={{ padding: 4 }}
                        onClick={() => setFile(null)}
                        disabled={submitting}
                      >
                        <X size={16} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="bf-card">
              <div className="bf-card-body">
                <h4 className="bf-heading" style={{ fontSize: 17, fontWeight: 700, marginBottom: 16 }}>
                  What happens next?
                </h4>
                <div className="d-flex flex-column gap-3">
                  {[
                    { num: '01', text: 'Transcribe the recording and separate speaker voices' },
                    { num: '02', text: 'Generate a summary, decisions, sentiment, and keywords' },
                    { num: '03', text: 'Extract action items for your team to review and track' },
                  ].map((step) => (
                    <div key={step.num} className="d-flex align-items-start gap-3">
                      <span
                        style={{
                          minWidth: 28,
                          height: 24,
                          borderRadius: 6,
                          background: '#efecff',
                          color: '#5741d9',
                          fontSize: 11.5,
                          fontWeight: 700,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {step.num}
                      </span>
                      <span style={{ fontSize: 13.5, color: '#475569', lineHeight: 1.45 }}>{step.text}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </form>

      <ParticipantsModal
        open={showParticipantsModal}
        onClose={() => setShowParticipantsModal(false)}
        organizer={user}
        participants={participants}
        canManage
        mode="draft"
        meetingTitle={title || 'New meeting'}
        onChange={(next) => setParticipants(next)}
      />
    </div>
  );
}
