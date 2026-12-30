const Meeting = require('../models/Meeting');
const ActionItem = require('../models/ActionItem');
const Summary = require('../models/Summary');
const ActivityLog = require('../models/ActivityLog');
const { asyncHandler } = require('../utils/helpers');

// GET /api/analytics/overview
const getAnalyticsOverview = asyncHandler(async (req, res) => {
  const meetingMatch = { isArchived: false };
  if (req.user.role !== 'admin') {
    meetingMatch.$or = [
      { admin: req.user._id },
      { organizer: req.user._id },
      { 'participants.user': req.user._id },
      { 'participants.email': req.user.email.toLowerCase() },
    ];
  }

  const accessibleMeetings = await Meeting.find(meetingMatch)
    .select('_id scheduledAt durationSeconds status title')
    .sort({ scheduledAt: 1 })
    .lean();
  const meetingIds = accessibleMeetings.map((m) => m._id);

  const [tasks, summaries, recentActivity] = await Promise.all([
    ActionItem.find(
      req.user.role === 'admin'
        ? {}
        : { $or: [{ meeting: { $in: meetingIds } }, { assignee: req.user._id }, { createdBy: req.user._id }] }
    )
      .select('status priority dueDate createdAt completedAt')
      .lean(),
    Summary.find({ meeting: { $in: meetingIds } })
      .select('sentiment.overallLabel topics keywords decisions')
      .lean(),
    ActivityLog.find(req.user.role === 'admin' ? {} : { user: req.user._id })
      .populate('user', 'displayName email')
      .sort({ createdAt: -1 })
      .limit(12)
      .lean(),
  ]);

  const totalMeetings = accessibleMeetings.length;
  const completedMeetings = accessibleMeetings.filter((m) => m.status === 'completed').length;
  const totalDurationMinutes = Math.round(
    accessibleMeetings.reduce((acc, m) => acc + (m.durationSeconds || 0), 0) / 60
  );
  const avgDurationMinutes = totalMeetings ? Math.round(totalDurationMinutes / totalMeetings) : 0;

  const totalTasks = tasks.length;
  const completedTasks = tasks.filter((t) => t.status === 'done').length;
  const pendingTasks = tasks.filter((t) => ['todo', 'in_progress'].includes(t.status)).length;
  const overdueTasks = tasks.filter(
    (t) => ['todo', 'in_progress'].includes(t.status) && t.dueDate && new Date(t.dueDate) < new Date()
  ).length;

  // Group meetings by month (last 6 months)
  const monthlyMap = new Map();
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleString('en-US', { month: 'short' });
    monthlyMap.set(key, { key, month: label, meetings: 0, durationMinutes: 0, decisions: 0 });
  }
  for (const m of accessibleMeetings) {
    const d = new Date(m.scheduledAt);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (monthlyMap.has(key)) {
      const entry = monthlyMap.get(key);
      entry.meetings += 1;
      entry.durationMinutes += Math.round((m.durationSeconds || 0) / 60);
    }
  }

  // Meeting status breakdown
  const statusMap = new Map();
  for (const m of accessibleMeetings) {
    statusMap.set(m.status, (statusMap.get(m.status) || 0) + 1);
  }
  const statusBreakdown = Array.from(statusMap.entries()).map(([status, count]) => ({ status, count }));

  // Task status breakdown
  const taskStatusBreakdown = [
    { name: 'To do', key: 'todo', value: tasks.filter((t) => t.status === 'todo').length },
    { name: 'In progress', key: 'in_progress', value: tasks.filter((t) => t.status === 'in_progress').length },
    { name: 'Completed', key: 'done', value: completedTasks },
    { name: 'Cancelled', key: 'cancelled', value: tasks.filter((t) => t.status === 'cancelled').length },
  ];

  // Task priority breakdown
  const taskPriorityBreakdown = ['urgent', 'high', 'medium', 'low'].map((priority) => ({
    priority,
    count: tasks.filter((t) => t.priority === priority).length,
  }));

  // Sentiment breakdown
  const sentimentMap = new Map();
  for (const s of summaries) {
    const lbl = s.sentiment?.overallLabel || 'Neutral';
    sentimentMap.set(lbl, (sentimentMap.get(lbl) || 0) + 1);
  }
  const sentimentBreakdown = Array.from(sentimentMap.entries()).map(([name, value]) => ({ name, value }));

  // Top keywords
  const keywordMap = new Map();
  for (const s of summaries) {
    for (const kw of s.keywords || []) {
      const clean = kw.trim();
      if (!clean) continue;
      keywordMap.set(clean, (keywordMap.get(clean) || 0) + 1);
    }
  }
  const topKeywords = Array.from(keywordMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([keyword, count]) => ({ keyword, count }));

  const totalDecisions = summaries.reduce((acc, s) => acc + (s.decisions?.length || 0), 0);

  res.json({
    success: true,
    overview: {
      totalMeetings,
      completedMeetings,
      totalDurationMinutes,
      avgDurationMinutes,
      totalTasks,
      completedTasks,
      pendingTasks,
      overdueTasks,
      totalDecisions,
      completionRate: totalTasks ? Math.round((completedTasks / totalTasks) * 100) : 0,
    },
    trends: Array.from(monthlyMap.values()),
    statusBreakdown,
    taskStatusBreakdown,
    taskPriorityBreakdown,
    sentimentBreakdown,
    topKeywords,
    recentActivity,
  });
});

module.exports = { getAnalyticsOverview };
