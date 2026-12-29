import React from 'react';

export default function BrandLogo({ dark = false, showTagline = false, size = 34 }) {
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 11 }}>
      <div
        style={{
          width: size,
          height: size,
          borderRadius: 10,
          background: 'linear-gradient(135deg, #6b56f5 0%, #5741d9 100%)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: '0 4px 12px rgba(87, 65, 217, 0.35)',
          flexShrink: 0,
        }}
      >
        <svg width={size * 0.58} height={size * 0.58} viewBox="0 0 24 24" fill="none">
          <rect x="2" y="9" width="2.6" height="6" rx="1.3" fill="white" fillOpacity="0.85" />
          <rect x="6.5" y="5" width="2.6" height="14" rx="1.3" fill="white" />
          <rect x="11" y="2.5" width="2.6" height="19" rx="1.3" fill="white" />
          <rect x="15.5" y="6.5" width="2.6" height="11" rx="1.3" fill="white" fillOpacity="0.9" />
          <rect x="20" y="9.5" width="2.6" height="5" rx="1.3" fill="white" fillOpacity="0.8" />
        </svg>
      </div>
      <div style={{ lineHeight: 1.05 }}>
        <div
          className="bf-heading"
          style={{
            fontSize: size >= 34 ? 19 : 17,
            fontWeight: 800,
            color: dark ? '#15122b' : '#ffffff',
            letterSpacing: '-0.03em',
          }}
        >
          Briefly
        </div>
        {showTagline && (
          <div
            style={{
              fontSize: 8.5,
              fontWeight: 700,
              letterSpacing: '0.13em',
              color: dark ? '#7c8498' : 'rgba(255,255,255,0.52)',
              marginTop: 3,
              textTransform: 'uppercase',
            }}
          >
            Meeting Intelligence
          </div>
        )}
      </div>
    </div>
  );
}
