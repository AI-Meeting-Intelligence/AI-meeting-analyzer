import React, { useEffect, useState, useCallback } from 'react';
import { Send, Reply, Edit2, Trash2, Check, X } from 'lucide-react';
import api, { getApiErrorMessage } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatRelativeTime, getInitials } from '../../utils/formatters';

export default function CommentsTab({ meeting }) {
  const { user, isAdmin } = useAuth();
  const toast = useToast();
  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [newContent, setNewContent] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState('');

  const fetchComments = useCallback(async () => {
    try {
      setLoading(true);
      const { data } = await api.get(`/meetings/${meeting._id}/comments`);
      setComments(data.comments || []);
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [meeting._id, toast]);

  useEffect(() => {
    fetchComments();
  }, [fetchComments]);

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!newContent.trim()) return;
    try {
      await api.post(`/meetings/${meeting._id}/comments`, { content: newContent.trim() });
      setNewContent('');
      fetchComments();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const handleReply = async (parentId) => {
    if (!replyText.trim()) return;
    try {
      await api.post(`/meetings/${meeting._id}/comments`, {
        content: replyText.trim(),
        parentCommentId: parentId,
      });
      setReplyTo(null);
      setReplyText('');
      fetchComments();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const handleEdit = async (commentId) => {
    if (!editText.trim()) return;
    try {
      await api.put(`/comments/${commentId}`, { content: editText.trim() });
      setEditingId(null);
      setEditText('');
      fetchComments();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const handleDelete = async (commentId) => {
    try {
      await api.delete(`/comments/${commentId}`);
      fetchComments();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    }
  };

  const topLevel = comments.filter((c) => !c.parentComment);
  const getReplies = (parentId) => comments.filter((c) => String(c.parentComment) === String(parentId));

  const renderComment = (c, isReply = false) => {
    const isAuthor = user && String(c.author?._id) === String(user._id);
    const canEdit = Boolean(isAuthor || isAdmin);
    const meetingAdminId = meeting.admin?._id || meeting.admin || meeting.organizer?._id || meeting.organizer;
    const authorIsMeetingAdmin = meetingAdminId && String(c.author?._id) === String(meetingAdminId);
    const isMeetingAdmin = meeting.myRole === 'admin';
    const isMeetingOrganizer = meeting.myRole === 'organizer';
    const canDelete = Boolean(
      canEdit || isMeetingAdmin || (isMeetingOrganizer && !authorIsMeetingAdmin)
    );

    return (
      <div
        key={c._id}
        style={{
          marginLeft: isReply ? 42 : 0,
          padding: '14px 16px',
          background: isReply ? '#f8f9fc' : '#ffffff',
          border: '1px solid #eef0f6',
          borderRadius: 12,
        }}
      >
        <div className="d-flex justify-content-between align-items-start gap-2 mb-2">
          <div className="d-flex align-items-center gap-2">
            <div className="bf-avatar" style={{ width: 30, height: 30, fontSize: 11, background: '#efecff', color: '#5741d9' }}>
              {getInitials(c.author?.displayName || c.author?.email)}
            </div>
            <div>
              <span style={{ fontSize: 13.5, fontWeight: 700, color: '#15122b' }}>{c.author?.displayName || 'Unknown'}</span>
              <span style={{ fontSize: 12, color: '#7c8498', marginLeft: 8 }}>
                {formatRelativeTime(c.createdAt)} {c.isEdited && '(edited)'}
              </span>
            </div>
          </div>
          <div className="d-flex gap-1">
            {!isReply && (
              <button type="button" className="btn-bf-ghost" style={{ padding: 4 }} title="Reply" onClick={() => setReplyTo(c._id)}>
                <Reply size={14} />
              </button>
            )}
            {canEdit && (
              <button
                type="button"
                className="btn-bf-ghost"
                style={{ padding: 4 }}
                title="Edit"
                onClick={() => {
                  setEditingId(c._id);
                  setEditText(c.content);
                }}
              >
                <Edit2 size={14} />
              </button>
            )}
            {canDelete && (
              <button type="button" className="btn-bf-ghost" style={{ padding: 4, color: '#b91c1c' }} title="Delete" onClick={() => handleDelete(c._id)}>
                <Trash2 size={14} />
              </button>
            )}
          </div>
        </div>

        {editingId === c._id ? (
          <div className="d-flex gap-2">
            <input className="bf-input" value={editText} onChange={(e) => setEditText(e.target.value)} />
            <button type="button" className="btn-bf-primary" onClick={() => handleEdit(c._id)}>
              <Check size={14} />
            </button>
            <button type="button" className="btn-bf-secondary" onClick={() => setEditingId(null)}>
              <X size={14} />
            </button>
          </div>
        ) : (
          <div style={{ fontSize: 14, color: '#334155', lineHeight: 1.55, whiteSpace: 'pre-line' }}>
            {c.content}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="bf-card">
      <div className="bf-card-body">
        <h4 className="bf-heading" style={{ fontSize: 18, fontWeight: 700, marginBottom: 4 }}>
          Comments &amp; notes
        </h4>
        <p style={{ fontSize: 13.5, color: '#7c8498', marginBottom: 20 }}>
          Discuss follow-ups, clarify decisions, and collaborate with meeting participants.
        </p>

        <form onSubmit={handleAdd} className="d-flex gap-2 mb-4">
          <input
            className="bf-input"
            placeholder="Add a comment or follow-up note..."
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
          />
          <button type="submit" className="btn-bf-primary" disabled={!newContent.trim()}>
            <Send size={14} /> Post
          </button>
        </form>

        {loading ? (
          <div style={{ color: '#7c8498', fontSize: 13.5 }}>Loading comments...</div>
        ) : topLevel.length === 0 ? (
          <div style={{ color: '#7c8498', fontSize: 13.5, textAlign: 'center', padding: '24px 0' }}>
            No comments yet. Start the discussion above.
          </div>
        ) : (
          <div className="d-flex flex-column gap-3">
            {topLevel.map((c) => (
              <div key={c._id} className="d-flex flex-column gap-2">
                {renderComment(c, false)}
                {getReplies(c._id).map((r) => renderComment(r, true))}
                {replyTo === c._id && (
                  <div className="d-flex gap-2" style={{ marginLeft: 42 }}>
                    <input
                      className="bf-input"
                      placeholder="Write a reply..."
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      autoFocus
                    />
                    <button type="button" className="btn-bf-primary" onClick={() => handleReply(c._id)}>
                      Reply
                    </button>
                    <button type="button" className="btn-bf-secondary" onClick={() => setReplyTo(null)}>
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
