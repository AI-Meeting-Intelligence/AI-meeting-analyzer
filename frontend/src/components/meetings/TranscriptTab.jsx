import React, { useMemo, useState } from 'react';
import { Search, Edit3, Save, X, History, RotateCcw } from 'lucide-react';
import WaveformPlayer from '../common/WaveformPlayer';
import EmptyState from '../common/EmptyState';
import api, { getApiErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { formatTimestamp, formatDate } from '../../utils/formatters';

export default function TranscriptTab({ meeting, onTranscriptUpdated, initialSeekTime = null }) {
  const toast = useToast();
  const transcript = meeting.transcript;

  const [search, setSearch] = useState('');
  const [speakerFilter, setSpeakerFilter] = useState('all');
  const [activeSegId, setActiveSegId] = useState(null);
  const [seekTo, setSeekTo] = useState(initialSeekTime);

  const [editing, setEditing] = useState(false);
  const [draftSegments, setDraftSegments] = useState([]);
  const [draftSpeakers, setDraftSpeakers] = useState([]);
  const [changeNote, setChangeNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [showVersions, setShowVersions] = useState(false);

  const filteredSegments = useMemo(() => {
    const list = transcript?.segments || [];
    return list.filter((seg) => {
      if (speakerFilter !== 'all' && String(seg.speakerTag) !== speakerFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return seg.text.toLowerCase().includes(q) || seg.speakerLabel.toLowerCase().includes(q);
      }
      return true;
    });
  }, [transcript, search, speakerFilter]);

  const startEditing = () => {
    setDraftSegments((transcript?.segments || []).map((s) => ({ ...s })));
    setDraftSpeakers((transcript?.speakers || []).map((sp) => ({ ...sp })));
    setChangeNote('');
    setEditing(true);
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      const { data } = await api.put(`/meetings/${meeting._id}/transcript`, {
        segments: draftSegments,
        speakers: draftSpeakers,
        changeNote: changeNote || 'Updated transcript',
      });
      toast.success(data.message || 'Transcript saved.');
      setEditing(false);
      onTranscriptUpdated?.();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleRestore = async (versionNum) => {
    try {
      const { data } = await api.post(`/meetings/${meeting._id}/transcript/restore/${versionNum}`);
      toast.success(data.message);
      setShowVersions(false);
      onTranscriptUpdated?.();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  if (!transcript || !transcript.segments?.length) {
    return (
      <div className="bf-card">
        <EmptyState
          title="No transcript available yet"
          description="Upload a recording and run transcription to inspect speaker-diarized, timestamped conversation segments here."
        />
      </div>
    );
  }

  return (
    <div className="row g-4">
      <div className="col-lg-8">
        <div className="bf-card">
          <div className="bf-card-body">
            <div className="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-3">
              <div>
                <h4 className="bf-heading" style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>
                  Transcript
                </h4>
                <div style={{ fontSize: 12, color: '#7c8498', marginTop: 2 }}>
                  Version {transcript.version || 1} · {transcript.wordCount || 0} words
                  {transcript.provider && ` · ${transcript.provider === 'gemini' ? `Gemini${transcript.aiModel ? ` (${transcript.aiModel})` : ''}` : transcript.provider}`}
                  {transcript.chunkCount > 1 && ` · ${transcript.chunkCount} chunks`}
                  {transcript.isEdited && ' · Edited'}
                </div>
              </div>
              <div className="d-flex gap-2">
                {transcript.versions?.length > 0 && (
                  <button type="button" className="btn-bf-secondary" onClick={() => setShowVersions((v) => !v)}>
                    <History size={14} /> History ({transcript.versions.length})
                  </button>
                )}
                {(meeting.permissions?.canEditTranscript ?? meeting.canManage) && !editing && (
                  <button type="button" className="btn-bf-secondary" onClick={startEditing}>
                    <Edit3 size={14} /> Edit transcript
                  </button>
                )}
                {editing && (
                  <>
                    <button type="button" className="btn-bf-secondary" onClick={() => setEditing(false)} disabled={saving}>
                      <X size={14} /> Cancel
                    </button>
                    <button type="button" className="btn-bf-primary" onClick={handleSave} disabled={saving}>
                      <Save size={14} /> {saving ? 'Saving...' : 'Save changes'}
                    </button>
                  </>
                )}
              </div>
            </div>

            {showVersions && (
              <div className="mb-3 p-3" style={{ background: '#f8f9fc', borderRadius: 12, border: '1px solid #e6e8f0' }}>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Version history</div>
                <div className="d-flex flex-column gap-2">
                  {[...(transcript.versions || [])].reverse().map((v) => (
                    <div key={v.version} className="d-flex align-items-center justify-content-between" style={{ fontSize: 12.5 }}>
                      <span>
                        <strong>v{v.version}</strong> · {v.changeNote || 'Saved snapshot'} · {formatDate(v.editedAt)}
                      </span>
                      {(meeting.permissions?.canEditTranscript ?? meeting.canManage) && (
                        <button type="button" className="btn-bf-ghost" style={{ color: '#5741d9', padding: '2px 8px' }} onClick={() => handleRestore(v.version)}>
                          <RotateCcw size={13} /> Restore
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {editing ? (
              <div className="d-flex flex-column gap-3">
                <div>
                  <label className="bf-label">Rename detected speakers (optional)</label>
                  <div className="row g-2">
                    {draftSpeakers.map((sp, i) => (
                      <div key={sp.speakerTag} className="col-sm-6">
                        <input
                          className="bf-input"
                          placeholder={`Speaker ${sp.speakerTag} name`}
                          value={sp.displayName || sp.label}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraftSpeakers((prev) =>
                              prev.map((item, idx) => (idx === i ? { ...item, displayName: val } : item))
                            );
                          }}
                        />
                      </div>
                    ))}
                  </div>
                  <div style={{ fontSize: 11.5, color: '#7c8498', marginTop: 4 }}>
                    Note: Diarization separates voices automatically without knowing real-world identities. Update labels only when you know who spoke.
                  </div>
                </div>
                <div>
                  <label className="bf-label">Change note</label>
                  <input
                    className="bf-input"
                    placeholder="e.g. Fixed spelling and labeled Speaker 1"
                    value={changeNote}
                    onChange={(e) => setChangeNote(e.target.value)}
                  />
                </div>
                <div className="d-flex flex-column gap-2" style={{ maxHeight: 520, overflowY: 'auto' }}>
                  {draftSegments.map((seg, idx) => (
                    <div key={seg.segmentId || idx} className="d-flex gap-2 align-items-start">
                      <span className="bf-timestamp-chip" style={{ marginTop: 8 }}>{formatTimestamp(seg.startSeconds)}</span>
                      <textarea
                        rows={2}
                        className="bf-textarea"
                        value={seg.text}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDraftSegments((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, text: val } : s))
                          );
                        }}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <>
                <div className="d-flex flex-wrap gap-2 mb-3">
                  <div className="bf-search-box" style={{ flex: 1, minWidth: 200 }}>
                    <Search size={15} />
                    <input
                      className="bf-input"
                      placeholder="Search transcript..."
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                  <select
                    className="bf-select"
                    style={{ width: 'auto', minWidth: 150 }}
                    value={speakerFilter}
                    onChange={(e) => setSpeakerFilter(e.target.value)}
                  >
                    <option value="all">All speakers</option>
                    {(transcript.speakers || []).map((sp) => (
                      <option key={sp.speakerTag} value={String(sp.speakerTag)}>
                        {sp.displayName || sp.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="d-flex flex-column gap-1">
                  {filteredSegments.map((seg) => (
                    <div
                      key={seg.segmentId}
                      className={`bf-transcript-row ${activeSegId === seg.segmentId ? 'active' : ''}`}
                      onClick={() => setActiveSegId(seg.segmentId)}
                      style={{ cursor: 'pointer' }}
                    >
                      <div>
                        <button
                          type="button"
                          className="bf-timestamp-chip"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveSegId(seg.segmentId);
                            setSeekTo(seg.startSeconds);
                          }}
                        >
                          {formatTimestamp(seg.startSeconds)}
                        </button>
                      </div>
                      <div>
                        <div style={{ fontSize: 13.5, fontWeight: 700, color: '#15122b', marginBottom: 2 }}>
                          {seg.speakerLabel}
                        </div>
                        <div style={{ fontSize: 14, color: '#475569', lineHeight: 1.55 }}>{seg.text}</div>
                      </div>
                    </div>
                  ))}
                  {!filteredSegments.length && (
                    <p style={{ textAlign: 'center', color: '#7c8498', fontSize: 13.5, padding: '24px 0' }}>
                      No matching transcript segments found.
                    </p>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Right sidebar: Source recording + Identified speakers */}
      <div className="col-lg-4 d-flex flex-column gap-4">
        <div className="bf-card">
          <div className="bf-card-body">
            <h4 className="bf-heading" style={{ fontSize: 17, fontWeight: 700, marginBottom: 6 }}>
              Source recording
            </h4>
            <div style={{ fontSize: 12.5, color: '#7c8498', marginBottom: 14 }}>
              {meeting.title} · {formatTimestamp(meeting.durationSeconds || meeting.recording?.durationSeconds || 0)}
            </div>
            <WaveformPlayer
              variant="compact"
              mediaUrl={meeting.recording?.cloudinarySecureUrl}
              peaks={meeting.waveformPeaks?.length ? meeting.waveformPeaks : meeting.recording?.waveformPeaks}
              durationSeconds={meeting.durationSeconds || meeting.recording?.durationSeconds || 0}
              seekToTime={seekTo}
            />
          </div>
        </div>

        <div className="bf-card">
          <div className="bf-card-body">
            <div className="d-flex justify-content-between align-items-center mb-3">
              <h4 className="bf-heading" style={{ fontSize: 17, fontWeight: 700, margin: 0 }}>
                Detected speakers
              </h4>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: '#5741d9' }}>
                {transcript.speakers?.length || 0} voices
              </span>
            </div>
            <div className="d-flex flex-column">
              {(transcript.speakers || []).map((sp, i) => (
                <div
                  key={sp.speakerTag}
                  className="d-flex justify-content-between align-items-center"
                  style={{
                    padding: '11px 0',
                    borderBottom: i === transcript.speakers.length - 1 ? 'none' : '1px solid #eef0f6',
                    fontSize: 13.5,
                  }}
                >
                  <div className="d-flex align-items-center gap-2">
                    <span style={{ width: 8, height: 8, borderRadius: '50%', background: sp.color || '#5741d9' }} />
                    <span style={{ fontWeight: 600, color: '#15122b' }}>{sp.displayName || sp.label}</span>
                  </div>
                  <span style={{ fontSize: 12, color: '#7c8498' }}>
                    {sp.role || `${sp.segmentCount || 0} turns`}
                  </span>
                </div>
              ))}
            </div>
            <div style={{ fontSize: 11.5, color: '#7c8498', marginTop: 12, lineHeight: 1.45 }}>
              Speaker diarization distinguishes voices automatically without inventing real-world identities. Use <strong>Edit transcript</strong> to assign real participant names when known.
            </div>
            {transcript.diarizationNote && (
              <div style={{ fontSize: 11.5, color: '#92400e', background: '#fef3e2', border: '1px solid #fde68a', borderRadius: 8, padding: '8px 10px', marginTop: 10, lineHeight: 1.45 }}>
                {transcript.diarizationNote}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
