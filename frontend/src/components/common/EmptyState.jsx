import React from 'react';

export default function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div style={{ textAlign: 'center', padding: '52px 24px' }}>
      {Icon && (
        <div
          style={{
            width: 52,
            height: 52,
            borderRadius: 14,
            background: '#efecff',
            color: '#5741d9',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: 16,
          }}
        >
          <Icon size={24} />
        </div>
      )}
      <h4 className="bf-heading" style={{ fontSize: 17, fontWeight: 700, marginBottom: 6 }}>
        {title}
      </h4>
      {description && (
        <p style={{ fontSize: 13.5, color: '#7c8498', maxWidth: 420, margin: '0 auto 18px' }}>
          {description}
        </p>
      )}
      {action}
    </div>
  );
}
