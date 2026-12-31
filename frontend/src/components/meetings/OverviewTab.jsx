
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, CheckCircle2, RefreshCw } from 'lucide-react';
import WaveformPlayer from '../common/WaveformPlayer';
import { SentimentBadge, TaskStatusBadge } from '../common/StatusBadge';
import { formatDate, formatShortDate, formatTimestamp } from '../../utils/formatters';

export default function OverviewTab({ meeting, onSeek, onReanalyze, reanalyzing, onSwitchTab }) {
  const [summaryMode, setSummaryMode] = useState('short');

  const summary = meeting.summary;
  const actionItems = meeting.actionItems || [];
  const dist = summary?.sentiment?.distribution || {
    positive: 0,
    neutral: 100,
    negative: 0
  };

  // Recording details
  const recording = meeting.recording || {};
  const mediaUrl = recording.cloudinarySecureUrl || '';

  // Detect whether the uploaded file is a video
  const mimeType =
    recording.mimeType ||
    recording.mimetype ||
    recording.mime_type ||
    '';

  const isVideo =
    mimeType.startsWith('video/') ||
    recording.resourceType === 'video' ||
    recording.resource_type === 'video' ||
    /\/video\/upload\//i.test(mediaUrl) ||
    /\.(mp4|webm|mov|m4v)(?:$|[?#])/i.test(mediaUrl);

  return (
    <div className="d-flex flex-column gap-4">

      {/* Recording Player: Video or Audio */}
      {isVideo ? (
        <div className="bf-card">
          <div className="bf-card-body">
            <h4
              className="bf-heading"
              style={{
                fontSize: 17,
                fontWeight: 700,
                marginBottom: 16
              }}
            >
              Meeting Video
            </h4>

            {mediaUrl ? (
              <video
                controls
                playsInline
                preload="metadata"
                style={{
                  width: '100%',
                  maxHeight: 550,
                  borderRadius: 12,
                  backgroundColor: '#000',
                  display: 'block'
                }}
              >
                <source src={mediaUrl} />
                Your browser does not support video playback.
              </video>
            ) : (
              <p style={{ color: '#7c8498', fontSize: 13.5 }}>
                Video URL is not available.
              </p>
            )}
          </div>
        </div>
      ) : (
        <WaveformPlayer
          mediaUrl={mediaUrl}
          peaks={
            meeting.waveformPeaks?.length
              ? meeting.waveformPeaks
              : recording.waveformPeaks
          }
          durationSeconds={
            meeting.durationSeconds ||
            recording.durationSeconds ||
            0
          }
          title="Back to the conversation."
          subtitle={`${meeting.title} · ${formatDate(
            meeting.scheduledAt,
            {
              weekday: 'long',
              month: 'long',
              day: 'numeric'
            }
          )}`}
          label="SOURCE RECORDING / 01"
        />
      )}

      {/* No AI Summary */}
      {!summary ? (
        <div className="bf-card">
          <div className="bf-card-body d-flex flex-wrap align-items-center justify-content-between gap-3">
            <div>
              <h4
                className="bf-heading"
                style={{
                  fontSize: 17,
                  fontWeight: 700,
                  marginBottom: 4
                }}
              >
                No AI summary yet
              </h4>

              <p
                style={{
                  fontSize: 13.5,
                  color: '#7c8498',
                  margin: 0
                }}
              >
                {meeting.transcript
                  ? 'A transcript is available. Run Gemini analysis to generate a summary, decisions, sentiment, and action items.'
                  : 'Upload a recording and start processing to generate your transcript, summary, and action items.'}
              </p>
            </div>

            {meeting.transcript &&
              (meeting.permissions?.canReanalyze ?? meeting.canManage) && (
                <button
                  type="button"
                  className="btn-bf-primary"
                  onClick={onReanalyze}
                  disabled={reanalyzing}
                >
                  <RefreshCw size={15} />
                  {reanalyzing ? 'Analyzing...' : 'Generate AI summary'}
                </button>
              )}
          </div>
        </div>
      ) : (
        <div className="row g-4">

          {/* Left column: AI summary + Key points + Decisions */}
          <div className="col-lg-8 d-flex flex-column gap-4">

            {/* AI Summary */}
            <div className="bf-card">
              <div className="bf-card-body">

                <div className="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-3">
                  <h4
                    className="bf-heading"
                    style={{
                      fontSize: 17,
                      fontWeight: 700,
                      margin: 0
                    }}
                  >
                    AI summary
                  </h4>

                  <div
                    style={{
                      display: 'inline-flex',
                      background: '#f4f5f9',
                      borderRadius: 8,
                      padding: 3
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setSummaryMode('short')}
                      style={{
                        border: 'none',
                        borderRadius: 6,
                        padding: '4px 12px',
                        fontSize: 12.5,
                        fontWeight: 600,
                        background:
                          summaryMode === 'short'
                            ? '#efecff'
                            : 'transparent',
                        color:
                          summaryMode === 'short'
                            ? '#5741d9'
                            : '#64748b',
                        cursor: 'pointer'
                      }}
                    >
                      Short
                    </button>

                    <button
                      type="button"
                      onClick={() => setSummaryMode('detailed')}
                      style={{
                        border: 'none',
                        borderRadius: 6,
                        padding: '4px 12px',
                        fontSize: 12.5,
                        fontWeight: 600,
                        background:
                          summaryMode === 'detailed'
                            ? '#efecff'
                            : 'transparent',
                        color:
                          summaryMode === 'detailed'
                            ? '#5741d9'
                            : '#64748b',
                        cursor: 'pointer'
                      }}
                    >
                      Detailed
                    </button>
                  </div>
                </div>

                <div
                  style={{
                    fontSize: 14.5,
                    color: '#334155',
                    lineHeight: 1.68,
                    whiteSpace: 'pre-line'
                  }}
                >
                  {summaryMode === 'short'
                    ? summary.shortSummary || summary.overview
                    : summary.detailedSummary || summary.shortSummary}
                </div>

                {/* Key Discussion Points */}
                {summary.keyPoints?.length > 0 && (
                  <>
                    <hr
                      style={{
                        borderColor: '#eef0f6',
                        margin: '22px 0 18px'
                      }}
                    />

                    <h5
                      className="bf-heading"
                      style={{
                        fontSize: 15,
                        fontWeight: 700,
                        marginBottom: 14
                      }}
                    >
                      Key discussion points
                    </h5>

                    <div className="d-flex flex-column gap-3">
                      {summary.keyPoints.map((kp, idx) => (
                        <div
                          key={idx}
                          className="d-flex align-items-start gap-3"
                        >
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
                              marginTop: 1
                            }}
                          >
                            {String(idx + 1).padStart(2, '0')}
                          </span>

                          <div
                            style={{
                              fontSize: 14,
                              color: '#334155',
                              lineHeight: 1.5,
                              flex: 1
                            }}
                          >
                            {kp.text}
                          </div>

                          {kp.timestampSeconds != null && (
                            <button
                              type="button"
                              className="bf-timestamp-chip"
                              onClick={() => {
                                onSeek?.(kp.timestampSeconds);
                                onSwitchTab?.('transcript');
                              }}
                            >
                              {formatTimestamp(kp.timestampSeconds)}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {/* Important Conclusions */}
                {summary.conclusions?.length > 0 && (
                  <>
                    <hr
                      style={{
                        borderColor: '#eef0f6',
                        margin: '22px 0 18px'
                      }}
                    />

                    <h5
                      className="bf-heading"
                      style={{
                        fontSize: 15,
                        fontWeight: 700,
                        marginBottom: 12
                      }}
                    >
                      Important conclusions
                    </h5>

                    <div className="d-flex flex-column gap-2">
                      {summary.conclusions.map((c, idx) => (
                        <div
                          key={idx}
                          className="d-flex align-items-start gap-2"
                          style={{
                            fontSize: 13.5,
                            color: '#475569'
                          }}
                        >
                          <CheckCircle2
                            size={16}
                            color="#15803d"
                            style={{
                              flexShrink: 0,
                              marginTop: 2
                            }}
                          />
                          <span>{c}</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}

              </div>
            </div>

            {/* Decisions */}
            <div className="bf-card">
              <div className="bf-card-body">

                <div className="d-flex align-items-center justify-content-between mb-3">
                  <h4
                    className="bf-heading"
                    style={{
                      fontSize: 17,
                      fontWeight: 700,
                      margin: 0
                    }}
                  >
                    Decisions
                  </h4>

                  <span
                    style={{
                      fontSize: 12.5,
                      fontWeight: 600,
                      color: '#5741d9'
                    }}
                  >
                    {summary.decisions?.length || 0} confirmed
                  </span>
                </div>

                {summary.decisions?.length ? (
                  <div className="d-flex flex-column gap-3">
                    {summary.decisions.map((d, idx) => (
                      <div
                        key={idx}
                        className="d-flex align-items-start gap-3"
                      >
                        <button
                          type="button"
                          className="bf-timestamp-chip"
                          onClick={() => {
                            if (d.timestampSeconds != null) {
                              onSeek?.(d.timestampSeconds);
                              onSwitchTab?.('transcript');
                            }
                          }}
                        >
                          {d.timestampSeconds != null
                            ? formatTimestamp(d.timestampSeconds)
                            : String(idx + 1).padStart(2, '0')}
                        </button>

                        <div style={{ flex: 1 }}>
                          <div
                            style={{
                              fontSize: 14,
                              fontWeight: 600,
                              color: '#15122b'
                            }}
                          >
                            {d.description}
                          </div>

                          {d.rationale && (
                            <div
                              style={{
                                fontSize: 13,
                                color: '#64748b',
                                marginTop: 2
                              }}
                            >
                              {d.rationale}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p
                    style={{
                      fontSize: 13.5,
                      color: '#7c8498',
                      margin: 0
                    }}
                  >
                    No explicit decisions were detected in this meeting.
                  </p>
                )}

              </div>
            </div>
          </div>

          {/* Right column: Action items + Meeting tone + Topics */}
          <div className="col-lg-4 d-flex flex-column gap-4">

            {/* Action Items */}
            <div className="bf-card">
              <div className="bf-card-body">

                <div className="d-flex align-items-center justify-content-between mb-3">
                  <h4
                    className="bf-heading"
                    style={{
                      fontSize: 17,
                      fontWeight: 700,
                      margin: 0
                    }}
                  >
                    Action items
                  </h4>

                  <Link
                    to={`/action-tracker?meeting=${meeting._id}`}
                    style={{
                      fontSize: 12.5,
                      fontWeight: 600,
                      color: '#5741d9',
                      textDecoration: 'none',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3
                    }}
                  >
                    View all <ArrowUpRight size={13} />
                  </Link>
                </div>

                {actionItems.length ? (
                  <div className="d-flex flex-column">
                    {actionItems.slice(0, 6).map((item, i) => (
                      <div
                        key={item._id}
                        style={{
                          padding: '12px 0',
                          borderBottom:
                            i === Math.min(actionItems.length, 6) - 1
                              ? 'none'
                              : '1px solid #eef0f6',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontSize: 13.5,
                              fontWeight: 600,
                              color: '#15122b'
                            }}
                          >
                            {item.title}
                          </div>

                          <div
                            style={{
                              fontSize: 12,
                              color: '#7c8498',
                              marginTop: 2
                            }}
                          >
                            {item.assigneeName || 'Unassigned'}
                            {item.dueDate
                              ? ` · ${formatShortDate(item.dueDate)}`
                              : ''}
                          </div>
                        </div>

                        <TaskStatusBadge status={item.status} />
                      </div>
                    ))}
                  </div>
                ) : (
                  <p
                    style={{
                      fontSize: 13.5,
                      color: '#7c8498',
                      margin: 0
                    }}
                  >
                    No action items recorded yet.
                  </p>
                )}

              </div>
            </div>

            {/* Meeting Tone */}
            <div className="bf-card">
              <div className="bf-card-body">

                <h4
                  className="bf-heading"
                  style={{
                    fontSize: 17,
                    fontWeight: 700,
                    marginBottom: 14
                  }}
                >
                  Meeting tone
                </h4>

                <div className="d-flex align-items-center gap-2 mb-3">
                  <SentimentBadge label={summary.sentiment?.overallLabel} />
                  <span
                    style={{
                      fontSize: 13,
                      color: '#7c8498'
                    }}
                  >
                    Overall sentiment
                  </span>
                </div>

                <div className="bf-sentiment-bar mb-2">
                  <div
                    style={{
                      width: `${dist.positive}%`,
                      background: '#34a06d'
                    }}
                    title={`Positive ${dist.positive}%`}
                  />

                  <div
                    style={{
                      width: `${dist.neutral}%`,
                      background: '#a78bfa'
                    }}
                    title={`Neutral ${dist.neutral}%`}
                  />

                  <div
                    style={{
                      width: `${dist.negative}%`,
                      background: '#f59e0b'
                    }}
                    title={`Negative ${dist.negative}%`}
                  />
                </div>

                <div
                  className="d-flex justify-content-between"
                  style={{
                    fontSize: 11.5,
                    color: '#7c8498'
                  }}
                >
                  <span>Positive {dist.positive}%</span>
                  <span>Neutral {dist.neutral}%</span>
                  <span>Negative {dist.negative}%</span>
                </div>

                {summary.sentiment?.explanation && (
                  <p
                    style={{
                      fontSize: 12.5,
                      color: '#64748b',
                      marginTop: 12,
                      marginBottom: 0,
                      lineHeight: 1.5
                    }}
                  >
                    {summary.sentiment.explanation}
                  </p>
                )}

                <hr
                  style={{
                    borderColor: '#eef0f6',
                    margin: '18px 0 14px'
                  }}
                />

                {/* Topics and Keywords */}
                <div
                  style={{
                    fontSize: 13,
                    fontWeight: 700,
                    color: '#15122b',
                    marginBottom: 10
                  }}
                >
                  Topics &amp; keywords
                </div>

                <div className="d-flex flex-wrap gap-2">
                  {(summary.keywords?.length
                    ? summary.keywords
                    : summary.categories || []
                  ).map((kw, i) => (
                    <span
                      key={i}
                      style={{
                        background: '#efecff',
                        color: '#5741d9',
                        padding: '4px 10px',
                        borderRadius: 7,
                        fontSize: 12,
                        fontWeight: 600
                      }}
                    >
                      {kw}
                    </span>
                  ))}

                  {!summary.keywords?.length &&
                    !summary.categories?.length && (
                      <span
                        style={{
                          fontSize: 12.5,
                          color: '#7c8498'
                        }}
                      >
                        No keywords extracted.
                      </span>
                    )}
                </div>

              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
