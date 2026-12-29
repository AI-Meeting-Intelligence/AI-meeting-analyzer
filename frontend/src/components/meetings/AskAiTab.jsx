import React, { useEffect, useState, useRef } from 'react';
import { ArrowUp, Trash2, Sparkles } from 'lucide-react';
import api, { getApiErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { formatTimestamp } from '../../utils/formatters';

const SUGGESTED_QUESTIONS = [
  'What are the main discussion points?',
  'What decisions were made?',
  'What tasks were assigned?',
  'What problems remain unresolved?',
];

export default function AskAiTab({ meeting, onJumpToTimestamp }) {
  const toast = useToast();
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [question, setQuestion] = useState('');
  const [sending, setSending] = useState(false);
  const [selectedSources, setSelectedSources] = useState([]);
  const bottomRef = useRef(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        const { data } = await api.get(`/meetings/${meeting._id}/chat`);
        if (!active) return;
        setMessages(data.messages || []);
        const lastAi = [...(data.messages || [])].reverse().find((m) => m.role === 'assistant' && m.sources?.length);
        setSelectedSources(lastAi?.sources || []);
      } catch (err) {
        if (active) toast.error(getApiErrorMessage(err));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [meeting._id, toast]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, sending]);

  const sendQuestion = async (textToSend) => {
    const q = (textToSend ?? question).trim();
    if (!q || sending) return;
    setQuestion('');
    setSending(true);
    try {
      const { data } = await api.post(`/meetings/${meeting._id}/chat`, { question: q });
      setMessages(data.messages || []);
      setSelectedSources(data.assistantMessage?.sources || []);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSending(false);
    }
  };

  const handleClear = async () => {
    try {
      await api.delete(`/meetings/${meeting._id}/chat`);
      setMessages([]);
      setSelectedSources([]);
      toast.success('Chat history cleared.');
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const hasContent = Boolean(meeting.transcript || meeting.summary);

  return (
    <div className="row g-4">
      <div className="col-lg-8">
        <div className="bf-card">
          <div className="bf-card-body">
            <div className="d-flex justify-content-between align-items-start flex-wrap gap-2 pb-3 mb-3" style={{ borderBottom: '1px solid #eef0f6' }}>
              <div>
                <h4 className="bf-heading" style={{ fontSize: 18, fontWeight: 700, marginBottom: 4 }}>
                  Ask about this meeting
                </h4>
                <div style={{ fontSize: 13.5, color: '#7c8498' }}>
                  Get answers about the conversation, with timestamps you can check.
                </div>
              </div>
              <div className="d-flex align-items-center gap-2">
                <span className="bf-badge bf-badge-primary">Transcript grounded</span>
                {messages.length > 0 && (
                  <button type="button" className="btn-bf-ghost" onClick={handleClear} title="Clear conversation">
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            </div>

            {!hasContent ? (
              <div style={{ textAlign: 'center', padding: '42px 16px', color: '#7c8498', fontSize: 14 }}>
                <Sparkles size={26} color="#7c68ee" style={{ marginBottom: 10 }} />
                <div>Analyze a recording first to ask AI questions grounded in this meeting&apos;s transcript.</div>
              </div>
            ) : loading ? (
              <div style={{ padding: '40px 0', textAlign: 'center', color: '#7c8498' }}>Loading conversation...</div>
            ) : (
              <>
                <div className="d-flex flex-column gap-3 mb-4" style={{ minHeight: 220, maxHeight: 460, overflowY: 'auto', paddingRight: 4 }}>
                  {messages.length === 0 && (
                    <div style={{ textAlign: 'center', padding: '28px 12px', color: '#7c8498', fontSize: 13.5 }}>
                      Ask a question below or pick a quick prompt to explore this meeting.
                    </div>
                  )}

                  {messages.map((msg, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        justifyContent: msg.role === 'user' ? 'flex-end' : 'flex-start',
                      }}
                    >
                      {msg.role === 'user' ? (
                        <div
                          style={{
                            background: '#efecff',
                            color: '#15122b',
                            fontWeight: 600,
                            fontSize: 14,
                            padding: '11px 16px',
                            borderRadius: 12,
                            maxWidth: '82%',
                          }}
                        >
                          {msg.content}
                        </div>
                      ) : (
                        <div
                          style={{
                            background: '#f8f9fc',
                            border: '1px solid #eef0f6',
                            borderRadius: 14,
                            padding: '16px 18px',
                            width: '100%',
                          }}
                          onClick={() => msg.sources?.length && setSelectedSources(msg.sources)}
                        >
                          <div className="bf-heading" style={{ fontSize: 14, fontWeight: 800, color: '#15122b', marginBottom: 8 }}>
                            Briefly AI
                          </div>
                          <div style={{ fontSize: 14, color: '#334155', lineHeight: 1.6, whiteSpace: 'pre-line' }}>
                            {msg.content}
                          </div>
                          {msg.sources?.length > 0 && (
                            <div className="d-flex flex-wrap gap-2 mt-3">
                              {msg.sources.map((src, sIdx) => (
                                <button
                                  key={sIdx}
                                  type="button"
                                  className="bf-timestamp-chip"
                                  onClick={() => {
                                    setSelectedSources(msg.sources);
                                    if (src.timestampSeconds != null) onJumpToTimestamp?.(src.timestampSeconds);
                                  }}
                                >
                                  {src.timestampSeconds != null ? `${formatTimestamp(src.timestampSeconds)} · ` : ''}
                                  {src.speakerLabel || 'Source'}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                  {sending && (
                    <div style={{ fontSize: 13.5, color: '#5741d9', padding: '8px 0' }}>
                      Briefly AI is checking the transcript...
                    </div>
                  )}
                  <div ref={bottomRef} />
                </div>

                <div className="d-flex flex-wrap gap-2 mb-3">
                  {SUGGESTED_QUESTIONS.map((sq) => (
                    <button
                      key={sq}
                      type="button"
                      className="btn-bf-secondary"
                      style={{ fontSize: 12.5, padding: '6px 12px', fontWeight: 500 }}
                      onClick={() => sendQuestion(sq)}
                      disabled={sending}
                    >
                      {sq}
                    </button>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendQuestion();
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    border: '1px solid #d5d9e6',
                    borderRadius: 10,
                    padding: '6px 6px 6px 14px',
                    background: '#fff',
                  }}
                >
                  <input
                    type="text"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder="Ask a follow-up..."
                    style={{ border: 'none', outline: 'none', flex: 1, fontSize: 14 }}
                    disabled={sending}
                  />
                  <button type="submit" className="btn-bf-primary" style={{ padding: '7px 14px', fontSize: 13 }} disabled={sending || !question.trim()}>
                    Send <ArrowUp size={14} />
                  </button>
                </form>
                <div style={{ fontSize: 11.5, color: '#94a3b8', marginTop: 8 }}>
                  AI can miss context. Check the transcript before sharing.
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Right panel: Sources in this answer */}
      <div className="col-lg-4">
        <div className="bf-card">
          <div className="bf-card-body">
            <h4 className="bf-heading" style={{ fontSize: 17, fontWeight: 700, marginBottom: 14 }}>
              Sources in this answer
            </h4>
            {selectedSources.length > 0 ? (
              <div className="d-flex flex-column">
                {selectedSources.map((src, i) => (
                  <div
                    key={i}
                    style={{
                      padding: '12px 0',
                      borderBottom: i === selectedSources.length - 1 ? 'none' : '1px solid #eef0f6',
                    }}
                  >
                    <div className="d-flex align-items-center gap-2 mb-2">
                      {src.timestampSeconds != null && (
                        <button
                          type="button"
                          className="bf-timestamp-chip"
                          onClick={() => onJumpToTimestamp?.(src.timestampSeconds)}
                        >
                          {formatTimestamp(src.timestampSeconds)}
                        </button>
                      )}
                      <span style={{ fontSize: 13, fontWeight: 700, color: '#15122b' }}>
                        {src.speakerLabel || 'Transcript quote'}
                      </span>
                    </div>
                    <p style={{ fontSize: 13, color: '#64748b', lineHeight: 1.5, margin: 0 }}>
                      {src.excerpt}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p style={{ fontSize: 13, color: '#7c8498', margin: 0, lineHeight: 1.5 }}>
                Ask a question to see the exact transcript quotes and timestamps backing each answer.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
