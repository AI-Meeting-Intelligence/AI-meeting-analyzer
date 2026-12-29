import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause } from 'lucide-react';
import { formatTimestamp } from '../../utils/formatters';

// Deterministic visual waveform fallback when peaks have not been extracted yet
function defaultPeaks(count = 56) {
  return Array.from({ length: count }, (_, i) => {
    const wave = Math.sin(i * 0.35) * 0.35 + Math.cos(i * 0.8) * 0.2 + 0.55;
    return Math.max(0.18, Math.min(1, wave));
  });
}

export default function WaveformPlayer({
  mediaUrl,
  peaks = [],
  durationSeconds = 0,
  title = 'Back to the conversation.',
  subtitle = '',
  label = 'SOURCE RECORDING / 01',
  variant = 'dark',
  seekToTime = null,
  onTimeUpdate,
}) {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(durationSeconds || 0);

  const bars = useMemo(() => (peaks?.length >= 16 ? peaks : defaultPeaks(variant === 'compact' ? 32 : 56)), [peaks, variant]);

  useEffect(() => {
    setDuration(durationSeconds || 0);
  }, [durationSeconds]);

  useEffect(() => {
    if (seekToTime != null && audioRef.current) {
      audioRef.current.currentTime = Math.max(0, seekToTime);
      setCurrentTime(Math.max(0, seekToTime));
      audioRef.current.play().then(() => setPlaying(true)).catch(() => {});
    }
  }, [seekToTime]);

  const togglePlay = () => {
    if (!mediaUrl || !audioRef.current) return;
    if (playing) {
      audioRef.current.pause();
      setPlaying(false);
    } else {
      audioRef.current.play().then(() => setPlaying(true)).catch(() => {});
    }
  };

  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  const handleBarClick = (idx) => {
    const targetSec = ((idx + 0.5) / bars.length) * (duration || 0);
    setCurrentTime(targetSec);
    if (audioRef.current && mediaUrl) {
      audioRef.current.currentTime = targetSec;
    }
    if (onTimeUpdate) onTimeUpdate(targetSec);
  };

  if (variant === 'compact') {
    return (
      <div>
        {mediaUrl && (
          <audio
            ref={audioRef}
            src={mediaUrl}
            preload="metadata"
            onLoadedMetadata={(e) => setDuration(e.target.duration || durationSeconds)}
            onTimeUpdate={(e) => {
              setCurrentTime(e.target.currentTime);
              onTimeUpdate?.(e.target.currentTime);
            }}
            onEnded={() => setPlaying(false)}
          />
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button
            type="button"
            onClick={togglePlay}
            disabled={!mediaUrl}
            style={{
              width: 34,
              height: 34,
              borderRadius: 9,
              background: '#efecff',
              color: '#5741d9',
              border: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: mediaUrl ? 'pointer' : 'not-allowed',
              flexShrink: 0,
            }}
            aria-label={playing ? 'Pause recording' : 'Play recording'}
          >
            {playing ? <Pause size={15} fill="#5741d9" /> : <Play size={15} fill="#5741d9" style={{ marginLeft: 2 }} />}
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 3, height: 32, flex: 1 }}>
            {bars.map((amp, i) => {
              const active = i / bars.length <= progress;
              return (
                <div
                  key={i}
                  onClick={() => handleBarClick(i)}
                  style={{
                    flex: 1,
                    height: `${Math.round(amp * 100)}%`,
                    borderRadius: 3,
                    background: active ? '#5741d9' : '#d8d5eb',
                    cursor: mediaUrl ? 'pointer' : 'default',
                  }}
                />
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bf-hero-dark">
      {mediaUrl && (
        <audio
          ref={audioRef}
          src={mediaUrl}
          preload="metadata"
          onLoadedMetadata={(e) => setDuration(e.target.duration || durationSeconds)}
          onTimeUpdate={(e) => {
            setCurrentTime(e.target.currentTime);
            onTimeUpdate?.(e.target.currentTime);
          }}
          onEnded={() => setPlaying(false)}
        />
      )}
      <div className="row align-items-center g-4">
        <div className="col-lg-5">
          <div style={{ fontSize: 10.5, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.55)', fontWeight: 700, marginBottom: 8 }}>
            {label}
          </div>
          <h3 className="bf-heading" style={{ color: '#ffffff', fontSize: 22, fontWeight: 800, margin: '0 0 6px' }}>
            {title}
          </h3>
          {subtitle && (
            <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.65)' }}>{subtitle}</div>
          )}
        </div>
        <div className="col-lg-7">
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <button
              type="button"
              onClick={togglePlay}
              disabled={!mediaUrl}
              title={mediaUrl ? (playing ? 'Pause' : 'Play recording') : 'No recording uploaded yet'}
              style={{
                width: 42,
                height: 42,
                borderRadius: 12,
                background: '#644df0',
                color: '#ffffff',
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: mediaUrl ? 'pointer' : 'not-allowed',
                opacity: mediaUrl ? 1 : 0.55,
                flexShrink: 0,
              }}
              aria-label={playing ? 'Pause recording' : 'Play recording'}
            >
              {playing ? <Pause size={18} fill="white" /> : <Play size={18} fill="white" style={{ marginLeft: 2 }} />}
            </button>
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 3, height: 42 }}>
                {bars.map((amp, i) => {
                  const active = i / bars.length <= progress;
                  return (
                    <div
                      key={i}
                      onClick={() => handleBarClick(i)}
                      style={{
                        flex: 1,
                        height: `${Math.round(amp * 100)}%`,
                        borderRadius: 3,
                        background: active ? '#8d7bf7' : 'rgba(255,255,255,0.22)',
                        cursor: mediaUrl ? 'pointer' : 'default',
                        transition: 'background-color 0.1s ease',
                      }}
                    />
                  );
                })}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'rgba(255,255,255,0.6)', marginTop: 6, fontVariantNumeric: 'tabular-nums' }}>
                <span>{formatTimestamp(currentTime)}</span>
                <span>{formatTimestamp(duration)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
