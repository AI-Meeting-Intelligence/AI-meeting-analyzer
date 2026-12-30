import React from 'react';
import BrandLogo from '../components/common/BrandLogo';

const PREVIEW_BARS = [
  24, 38, 52, 34, 66, 82, 46, 94, 72, 58, 88, 98, 62, 76, 48, 84,
  92, 60, 74, 42, 64, 80, 56, 36, 48, 70, 54, 38, 62, 78, 50, 44,
  68, 86, 58, 40, 52, 64, 38, 28,
];

export default function AuthLayout({ children }) {
  return (
    <div className="bf-auth-split">
      <div className="bf-auth-left">
        <div>
          <BrandLogo size={36} />
        </div>

        <div style={{ maxWidth: 440, margin: '40px 0' }}>
          <div
            style={{
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: '0.13em',
              color: 'rgba(255,255,255,0.62)',
              textTransform: 'uppercase',
              marginBottom: 18,
            }}
          >
            Meeting Intelligence
          </div>
          <h1
            className="bf-heading"
            style={{
              fontSize: 44,
              fontWeight: 800,
              color: '#ffffff',
              lineHeight: 1.08,
              marginBottom: 18,
            }}
          >
            Good meetings.
            <br />
            Clear next steps.
          </h1>
          <p style={{ fontSize: 15.5, color: 'rgba(255,255,255,0.72)', lineHeight: 1.6, marginBottom: 32 }}>
            Turn recordings into searchable transcripts, useful summaries, and action items your team can follow through on.
          </p>

          <div className="bf-waveform-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, fontWeight: 700, letterSpacing: '0.09em', color: 'rgba(255,255,255,0.6)', marginBottom: 18 }}>
              <span>01 / PRODUCT SYNC</span>
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>42:06</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 3, height: 64, marginBottom: 18 }}>
              {PREVIEW_BARS.map((h, i) => (
                <div
                  key={i}
                  style={{
                    flex: 1,
                    height: `${h}%`,
                    borderRadius: 3,
                    background: i < 24 ? '#8f7cf9' : 'rgba(255,255,255,0.22)',
                  }}
                />
              ))}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'rgba(255,255,255,0.82)' }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#34d399', display: 'inline-block' }} />
              Transcript, summary, and 3 action items ready
            </div>
          </div>
        </div>

        <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.14em', color: 'rgba(255,255,255,0.48)', textTransform: 'uppercase' }}>
          Record &nbsp;/&nbsp; Understand &nbsp;/&nbsp; Follow Through
        </div>
      </div>

      <div className="bf-auth-right">
        <div className="bf-auth-form-card">{children}</div>
      </div>
    </div>
  );
}
