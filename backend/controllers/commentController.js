const Comment = require('../models/Comment');
const Meeting = require('../models/Meeting');
const {
  ApiError,
  asyncHandler,
  sanitizeText,
  getEffectiveMeetingRole,
  getMeetingAdminId,
  userCanAccessMeeting,
  userIsMeetingAdmin,
} = require('../utils/helpers');
const { createNotification, notifyMeetingUsers } = require('../services/notificationService');

// GET /api/meetings/:id/comments
const listComments = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id).select('admin organizer participants').lean();
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userCanAccessMeeting(req.user, meeting)) throw new ApiError(403, 'Access denied.');

  const comments = await Comment.find({ meeting: req.params.id, isDeleted: false })
    .populate('author', 'displayName email role avatarUrl')
    .sort({ createdAt: 1 })
    .lean();

  res.json({ success: true, comments });
});

// POST /api/meetings/:id/comments
const addComment = asyncHandler(async (req, res) => {
  const meeting = await Meeting.findById(req.params.id).select('title admin organizer participants').lean();
  if (!meeting) throw new ApiError(404, 'Meeting not found.');
  if (!userCanAccessMeeting(req.user, meeting)) throw new ApiError(403, 'Access denied.');

  const content = sanitizeText(req.body?.content || '', 2000);
  if (!content) throw new ApiError(400, 'Comment content cannot be empty.');

  const parentCommentId = req.body?.parentCommentId || null;
  let parentComment = null;
  if (parentCommentId) {
    parentComment = await Comment.findOne({ _id: parentCommentId, meeting: req.params.id, isDeleted: false });
    if (!parentComment) throw new ApiError(404, 'Parent comment not found.');
  }

  const comment = await Comment.create({
    meeting: req.params.id,
    author: req.user._id,
    content,
    parentComment: parentComment ? parentComment._id : null,
    timestampSeconds: req.body?.timestampSeconds != null ? Math.max(0, Number(req.body.timestampSeconds)) : null,
  });

  await comment.populate('author', 'displayName email role avatarUrl');

  if (parentComment && String(parentComment.author) !== String(req.user._id)) {
    await createNotification({
      recipient: parentComment.author,
      type: 'comment_reply',
      title: 'Reply to your comment',
      message: `${req.user.displayName} replied to your comment in "${meeting.title}".`,
      meeting: meeting._id,
      link: `/meetings/${meeting._id}`,
    });
  } else {
    await notifyMeetingUsers({
      meeting,
      excludeUserId: req.user._id,
      type: 'new_comment',
      title: 'New comment on meeting',
      message: `${req.user.displayName} commented on "${meeting.title}".`,
      link: `/meetings/${meeting._id}`,
    });
  }

  res.status(201).json({ success: true, comment });
});

// PUT /api/comments/:commentId
const updateComment = asyncHandler(async (req, res) => {
  const comment = await Comment.findById(req.params.commentId);
  if (!comment || comment.isDeleted) throw new ApiError(404, 'Comment not found.');

  if (String(comment.author) !== String(req.user._id) && req.user.role !== 'admin') {
    throw new ApiError(403, 'You can only edit your own comments.');
  }

  const content = sanitizeText(req.body?.content || '', 2000);
  if (!content) throw new ApiError(400, 'Comment content cannot be empty.');

  comment.content = content;
  comment.isEdited = true;
  comment.editedAt = new Date();
  await comment.save();
  await comment.populate('author', 'displayName email role avatarUrl');

  res.json({ success: true, comment });
});

// DELETE /api/comments/:commentId
const deleteComment = asyncHandler(async (req, res) => {
  const comment = await Comment.findById(req.params.commentId);
  if (!comment || comment.isDeleted) throw new ApiError(404, 'Comment not found.');

  const meeting = await Meeting.findById(comment.meeting).select('admin organizer participants').lean();
  const isAuthor = String(comment.author) === String(req.user._id);
  const isMeetingAdmin = meeting && userIsMeetingAdmin(req.user, meeting);
  const isMeetingOrganizer = meeting && getEffectiveMeetingRole(req.user, meeting) === 'organizer';
  const authorIsMeetingAdmin = meeting && String(comment.author) === getMeetingAdminId(meeting);
  const canDelete = isAuthor || req.user.role === 'admin' || isMeetingAdmin || (isMeetingOrganizer && !authorIsMeetingAdmin);

  if (!canDelete) {
    throw new ApiError(403, 'You do not have permission to delete this comment.');
  }

  comment.isDeleted = true;
  await comment.save();

  res.json({ success: true, message: 'Comment deleted.' });
});

module.exports = { listComments, addComment, updateComment, deleteComment };
