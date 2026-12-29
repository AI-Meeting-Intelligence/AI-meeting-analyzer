import React from 'react';
import { X } from 'lucide-react';

export default function ConfirmModal({ open, title, message, confirmLabel = 'Confirm', danger = false, onConfirm, onCancel, loading = false }) {
  if (!open) return null;

  return (
    <div className="bf-modal-backdrop" onClick={onCancel}>
      <div className="bf-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 430 }}>
        <div style={{ padding: '20px 24px', borderBottom: '1px solid #e6e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h4 className="bf-heading" style={{ fontSize: 17, fontWeight: 700, margin: 0 }}>{title}</h4>
          <button type="button" onClick={onCancel} className="btn-bf-ghost" style={{ padding: 4 }}>
            <X size={18} />
          </button>
        </div>
        <div style={{ padding: '20px 24px', fontSize: 14, color: '#475569', lineHeight: 1.55 }}>
          {message}
        </div>
        <div style={{ padding: '14px 24px', background: '#f8f9fc', borderTop: '1px solid #e6e8f0', display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" className="btn-bf-secondary" onClick={onCancel} disabled={loading}>
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={danger ? 'btn btn-danger' : 'btn-bf-primary'}
            style={danger ? { borderRadius: 8, fontWeight: 600, fontSize: 13.5, padding: '8px 16px' } : undefined}
          >
            {loading ? 'Working...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
