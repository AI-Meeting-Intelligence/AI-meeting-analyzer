import React, { useEffect, useState } from 'react';
import { FileDown, FileText } from 'lucide-react';
import api, { getApiErrorMessage } from '../services/api';
import { useToast } from '../context/ToastContext';
import { MeetingStatusBadge } from '../components/common/StatusBadge';
import EmptyState from '../components/common/EmptyState';
import { formatDate } from '../utils/formatters';

export default function ReportsPage() {
  const toast = useToast();
  const [meetings, setMeetings] = useState([]);
  const [includeTranscript, setIncludeTranscript] = useState(true);
  const [loading, setLoading] = useState(true);
  const [downloadingId, setDownloadingId] = useState('');

  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        const { data } = await api.get('/meetings?limit=100');
        setMeetings(data.meetings || []);
      } catch (err) {
        toast.error(getApiErrorMessage(err));
      } finally {
        setLoading(false);
      }
    })();
  }, [toast]);

  const handleExport = async (meeting, format) => {
    const key = `${meeting._id}-${format}`;
    try {
      setDownloadingId(key);
      const response = await api.get(
        `/reports/${meeting._id}/${format}?includeTranscript=${includeTranscript}`,
        { responseType: 'blob' }
      );
      const blob = new Blob([response.data]);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${meeting.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'meeting'}.${format}`;
      a.click();
      window.URL.revokeObjectURL(url);
      toast.success(`Exported ${format.toUpperCase()} report for "${meeting.title}".`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Export failed.'));
    } finally {
      setDownloadingId('');
    }
  };

  return (
    <div className="d-flex flex-column gap-4">
      <div className="d-flex flex-wrap justify-content-between align-items-end gap-3">
        <div>
          <div className="bf-eyebrow">Exports</div>
          <h1 className="bf-page-title">Reports</h1>
          <p className="bf-page-subtitle">Download formatted PDF and DOCX reports containing summaries, decisions, action items, and transcripts.</p>
        </div>
        <div className="form-check form-switch">
          <input
            id="include-tx"
            type="checkbox"
            className="form-check-input"
            checked={includeTranscript}
            onChange={(e) => setIncludeTranscript(e.target.checked)}
          />
          <label htmlFor="include-tx" className="form-check-label" style={{ fontSize: 13.5, fontWeight: 500 }}>
            Include full transcript in exports
          </label>
        </div>
      </div>

      <div className="bf-card">
        {loading ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#7c8498' }}>Loading meetings...</div>
        ) : meetings.length === 0 ? (
          <EmptyState icon={FileText} title="No meetings available to export" description="Create and analyze meetings to generate downloadable PDF and DOCX reports." />
        ) : (
          <div className="bf-table-wrap">
            <table className="bf-table">
              <thead>
                <tr>
                  <th>Meeting</th>
                  <th>Date</th>
                  <th>Status</th>
                  <th>Action items</th>
                  <th style={{ width: 220 }}>Download report</th>
                </tr>
              </thead>
              <tbody>
                {meetings.map((m) => (
                  <tr key={m._id}>
                    <td style={{ fontWeight: 600, color: '#15122b' }}>{m.title}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{formatDate(m.scheduledAt)}</td>
                    <td><MeetingStatusBadge status={m.status} /></td>
                    <td>{m.actionItemCount || 0}</td>
                    <td>
                      <div className="d-flex gap-2">
                        <button
                          type="button"
                          className="btn-bf-secondary"
                          style={{ padding: '5px 11px', fontSize: 12.5 }}
                          disabled={downloadingId === `${m._id}-pdf`}
                          onClick={() => handleExport(m, 'pdf')}
                        >
                          <FileDown size={13} /> PDF
                        </button>
                        <button
                          type="button"
                          className="btn-bf-secondary"
                          style={{ padding: '5px 11px', fontSize: 12.5 }}
                          disabled={downloadingId === `${m._id}-docx`}
                          onClick={() => handleExport(m, 'docx')}
                        >
                          <FileDown size={13} /> DOCX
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
    </div>
  );
}
