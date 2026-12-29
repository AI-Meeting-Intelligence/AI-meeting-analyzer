const nodemailer = require('nodemailer');
const { env } = require('../config/env');
const { isValidEmail, formatTimestamp } = require('../utils/helpers');

let cachedTransporter = null;

function isEmailConfigured() {
  return Boolean(env.smtp.host && env.smtp.user && env.smtp.pass);
}

function getTransporter() {
  if (!isEmailConfigured()) return null;
  if (cachedTransporter) return cachedTransporter;

  cachedTransporter = nodemailer.createTransport({
    host: env.smtp.host,
    port: env.smtp.port,
    secure: env.smtp.secure,
    auth: {
      user: env.smtp.user,
      pass: env.smtp.pass,
    },
  });
  return cachedTransporter;
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function wrapEmailLayout(title, bodyHtml) {
  return `
    <div style="font-family: Inter, Arial, sans-serif; background:#f8f9fc; padding:32px 16px; color:#15122b;">
      <div style="max-width:600px; margin:0 auto; background:#ffffff; border-radius:16px; border:1px solid #e6e8f0; overflow:hidden;">
        <div style="background:#181332; padding:24px 28px; color:#ffffff;">
          <div style="font-size:18px; font-weight:700; letter-spacing:-0.02em;">Briefly</div>
          <div style="font-size:11px; opacity:0.7; letter-spacing:0.1em; margin-top:4px;">MEETING INTELLIGENCE</div>
        </div>
        <div style="padding:28px;">
          <h2 style="margin:0 0 16px; font-size:20px; color:#15122b;">${escapeHtml(title)}</h2>
          ${bodyHtml}
        </div>
        <div style="padding:16px 28px; background:#f8f9fc; border-top:1px solid #e6e8f0; font-size:12px; color:#64748b;">
          Sent by ${escapeHtml(env.smtp.fromName)}. Manage email preferences in your Workspace settings.
        </div>
      </div>
    </div>
  `;
}

async function sendEmail({ to, subject, html, text }) {
  if (!isEmailConfigured()) {
    return {
      sent: false,
      reason: 'Custom meeting and task emails are disabled in the initial setup (SMTP is a planned future feature).',
    };
  }

  const recipients = (Array.isArray(to) ? to : [to])
    .map((e) => String(e || '').trim().toLowerCase())
    .filter(isValidEmail);

  if (!recipients.length) {
    return { sent: false, reason: 'No valid recipient email addresses provided.' };
  }

  const transporter = getTransporter();
  const from = env.smtp.fromEmail
    ? `"${env.smtp.fromName}" <${env.smtp.fromEmail}>`
    : env.smtp.user;

  const info = await transporter.sendMail({
    from,
    to: recipients.join(', '),
    subject,
    text: text || '',
    html,
  });

  return { sent: true, messageId: info.messageId, recipients };
}

async function sendMeetingSummaryEmail({ recipients, meeting, summary, actionItems = [] }) {
  const link = `${env.frontendUrl}/meetings/${meeting._id}`;
  const keyPointsHtml = (summary?.keyPoints || [])
    .slice(0, 6)
    .map((kp) => `<li style="margin-bottom:6px;">${escapeHtml(kp.text)}</li>`)
    .join('');

  const decisionsHtml = (summary?.decisions || [])
    .slice(0, 6)
    .map(
      (d) =>
        `<li style="margin-bottom:6px;"><strong>${d.timestampSeconds != null ? `[${formatTimestamp(d.timestampSeconds)}] ` : ''}</strong>${escapeHtml(d.description)}</li>`
    )
    .join('');

  const tasksHtml = (actionItems || [])
    .slice(0, 10)
    .map((t) => {
      const owner = t.assigneeName ? ` — ${escapeHtml(t.assigneeName)}` : '';
      const due = t.dueDate ? ` (Due: ${new Date(t.dueDate).toLocaleDateString()})` : '';
      return `<li style="margin-bottom:6px;">${escapeHtml(t.title)}${owner}${due}</li>`;
    })
    .join('');

  const html = wrapEmailLayout(
    `Meeting Summary: ${meeting.title}`,
    `
      <p style="font-size:14px; color:#475569; margin:0 0 16px;">
        <strong>Date:</strong> ${new Date(meeting.scheduledAt).toLocaleString()}<br/>
        <strong>Sentiment:</strong> ${escapeHtml(summary?.sentiment?.overallLabel || 'Neutral')}
      </p>
      <h3 style="font-size:15px; margin:18px 0 8px;">Short Summary</h3>
      <p style="font-size:14px; line-height:1.6; color:#334155;">${escapeHtml(summary?.shortSummary || 'Summary unavailable.')}</p>
      ${keyPointsHtml ? `<h3 style="font-size:15px; margin:18px 0 8px;">Key Discussion Points</h3><ul style="font-size:14px; color:#334155; padding-left:20px;">${keyPointsHtml}</ul>` : ''}
      ${decisionsHtml ? `<h3 style="font-size:15px; margin:18px 0 8px;">Decisions</h3><ul style="font-size:14px; color:#334155; padding-left:20px;">${decisionsHtml}</ul>` : ''}
      ${tasksHtml ? `<h3 style="font-size:15px; margin:18px 0 8px;">Action Items</h3><ul style="font-size:14px; color:#334155; padding-left:20px;">${tasksHtml}</ul>` : ''}
      <div style="margin-top:24px;">
        <a href="${link}" style="display:inline-block; background:#5741d9; color:#ffffff; text-decoration:none; padding:10px 18px; border-radius:8px; font-weight:600; font-size:14px;">Open meeting in Briefly</a>
      </div>
    `
  );

  return sendEmail({
    to: recipients,
    subject: `Meeting Summary: ${meeting.title}`,
    html,
    text: `Summary for ${meeting.title}\n\n${summary?.shortSummary || ''}\n\nView: ${link}`,
  });
}

async function sendTaskAssignmentEmail({ recipientEmail, recipientName, task, meetingTitle }) {
  const link = `${env.frontendUrl}/action-tracker`;
  const dueText = task.dueDate ? new Date(task.dueDate).toLocaleDateString() : 'No deadline set';

  const html = wrapEmailLayout(
    `New Task Assigned: ${task.title}`,
    `
      <p style="font-size:14px; color:#334155;">Hi ${escapeHtml(recipientName || 'there')},</p>
      <p style="font-size:14px; color:#334155;">You have been assigned an action item${meetingTitle ? ` from <strong>${escapeHtml(meetingTitle)}</strong>` : ''}:</p>
      <div style="background:#f8f9fc; border:1px solid #e6e8f0; border-radius:12px; padding:16px; margin:16px 0;">
        <div style="font-weight:700; font-size:15px; margin-bottom:6px;">${escapeHtml(task.title)}</div>
        ${task.description ? `<p style="font-size:13px; color:#475569; margin:0 0 8px;">${escapeHtml(task.description)}</p>` : ''}
        <div style="font-size:13px; color:#64748b;">Priority: <strong style="text-transform:capitalize;">${escapeHtml(task.priority)}</strong> · Due: <strong>${escapeHtml(dueText)}</strong></div>
      </div>
      <a href="${link}" style="display:inline-block; background:#5741d9; color:#ffffff; text-decoration:none; padding:10px 18px; border-radius:8px; font-weight:600; font-size:14px;">View in Action Tracker</a>
    `
  );

  return sendEmail({
    to: recipientEmail,
    subject: `Task Assigned: ${task.title}`,
    html,
    text: `You have been assigned: ${task.title}. Priority: ${task.priority}. Due: ${dueText}. View: ${link}`,
  });
}

async function sendDeadlineReminderEmail({ recipientEmail, recipientName, task, meetingTitle }) {
  const link = `${env.frontendUrl}/action-tracker`;
  const dueText = task.dueDate ? new Date(task.dueDate).toLocaleDateString() : 'Soon';

  const html = wrapEmailLayout(
    `Deadline Reminder: ${task.title}`,
    `
      <p style="font-size:14px; color:#334155;">Hi ${escapeHtml(recipientName || 'there')},</p>
      <p style="font-size:14px; color:#334155;">Friendly reminder that the following task${meetingTitle ? ` from <strong>${escapeHtml(meetingTitle)}</strong>` : ''} is due on <strong>${escapeHtml(dueText)}</strong>:</p>
      <div style="background:#fef3e2; border:1px solid #fde68a; border-radius:12px; padding:16px; margin:16px 0;">
        <div style="font-weight:700; font-size:15px;">${escapeHtml(task.title)}</div>
        <div style="font-size:13px; color:#92400e; margin-top:4px;">Status: ${escapeHtml(task.status)} · Priority: ${escapeHtml(task.priority)}</div>
      </div>
      <a href="${link}" style="display:inline-block; background:#5741d9; color:#ffffff; text-decoration:none; padding:10px 18px; border-radius:8px; font-weight:600; font-size:14px;">Update Task Status</a>
    `
  );

  return sendEmail({
    to: recipientEmail,
    subject: `Reminder: "${task.title}" due ${dueText}`,
    html,
    text: `Reminder: ${task.title} is due on ${dueText}. Update at ${link}`,
  });
}

module.exports = {
  isEmailConfigured,
  sendEmail,
  sendMeetingSummaryEmail,
  sendTaskAssignmentEmail,
  sendDeadlineReminderEmail,
};
