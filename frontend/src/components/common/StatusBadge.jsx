import React from 'react';

const MEETING_STATUS = {
  scheduled: { label: 'Scheduled', cls: 'bf-badge-muted' },
  uploaded: { label: 'Uploaded', cls: 'bf-badge-info' },
  queued: { label: 'Queued', cls: 'bf-badge-warning' },
  transcribing: { label: 'Transcribing', cls: 'bf-badge-warning' },
  analyzing: { label: 'Analyzing', cls: 'bf-badge-warning' },
  completed: { label: 'Ready', cls: 'bf-badge-success' },
  failed: { label: 'Failed', cls: 'bf-badge-danger' },
};

const TASK_STATUS = {
  todo: { label: 'To do', cls: 'bf-badge-primary' },
  in_progress: { label: 'In progress', cls: 'bf-badge-warning' },
  done: { label: 'Done', cls: 'bf-badge-success' },
  cancelled: { label: 'Cancelled', cls: 'bf-badge-muted' },
};

const PRIORITY = {
  low: { label: 'Low', cls: 'bf-badge-muted' },
  medium: { label: 'Medium', cls: 'bf-badge-info' },
  high: { label: 'High', cls: 'bf-badge-warning' },
  urgent: { label: 'Urgent', cls: 'bf-badge-danger' },
};

export function MeetingStatusBadge({ status, showDot = false }) {
  const cfg = MEETING_STATUS[status] || { label: status || 'Unknown', cls: 'bf-badge-muted' };
  return (
    <span className={`bf-badge ${cfg.cls}`}>
      {showDot && (
        <span
          style={{
            width: 6,
            height: 6,
            borderRadius: '50%',
            background: 'currentColor',
            display: 'inline-block',
          }}
        />
      )}
      {cfg.label}
    </span>
  );
}

export function TaskStatusBadge({ status }) {
  const cfg = TASK_STATUS[status] || { label: status || 'To do', cls: 'bf-badge-muted' };
  return <span className={`bf-badge ${cfg.cls}`}>{cfg.label}</span>;
}

export function PriorityBadge({ priority }) {
  const cfg = PRIORITY[priority] || { label: priority || 'Medium', cls: 'bf-badge-muted' };
  return <span className={`bf-badge ${cfg.cls}`}>{cfg.label}</span>;
}

export function SentimentBadge({ label }) {
  const positive = ['Positive', 'Constructive'].includes(label);
  const negative = ['Tense', 'Negative'].includes(label);
  const cls = positive ? 'bf-badge-success' : negative ? 'bf-badge-danger' : 'bf-badge-primary';
  return <span className={`bf-badge ${cls}`}>{label || 'Neutral'}</span>;
}

export function RoleBadge({ role }) {
  if (role === 'admin') return <span className="bf-badge bf-badge-primary">Admin</span>;
  if (role === 'organizer') return <span className="bf-badge bf-badge-muted">Meeting Organizer</span>;
  return <span className="bf-badge bf-badge-muted">Team Member</span>;
}
