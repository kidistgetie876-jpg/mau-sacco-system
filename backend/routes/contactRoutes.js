const express = require('express');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');
const { sendSmtpMail } = require('../utils/email');

const router = express.Router();
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NO_LINE_BREAKS = /^[^\r\n]*$/;

router.post('/contact', (req, res) => {
  const body = req.body || {};
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim() : '';
  const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
  const message = typeof body.message === 'string' ? body.message.trim() : '';

  const errors = {};
  if (!name || name.length > 120 || !NO_LINE_BREAKS.test(name)) {
    errors.name = 'Enter a name of 1 to 120 characters.';
  }
  if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    errors.email = 'Enter a valid email address.';
  }
  if (!subject || subject.length > 200 || !NO_LINE_BREAKS.test(subject)) {
    errors.subject = 'Enter a subject of 1 to 200 characters.';
  }
  if (!message || message.length > 5000) {
    errors.message = 'Enter a message of 1 to 5000 characters.';
  }
  if (Object.keys(errors).length > 0) {
    return res.status(400).json({ error: 'Please correct the contact form fields.', fields: errors });
  }

  const result = db.prepare(`
    INSERT INTO contact_messages (name, email, subject, message)
    VALUES (?, ?, ?, ?)
  `).run(name, email, subject, message);
  const saved = db.prepare(
    'SELECT id, status, created_at FROM contact_messages WHERE id = ?'
  ).get(result.lastInsertRowid);

  return res.status(201).json({ success: true, message: saved });
});

function listContactMessages(req, res) {
  const includeHidden = req.query.includeHidden === 'true';
  const visibilityFilter = includeHidden ? '' : 'WHERE is_hidden = 0';
  const messages = db.prepare(`
    SELECT id, name, email, subject, message, status, created_at, read_at, resolved_at,
           reply_message, reply_drafted_at, replied_at, is_hidden
    FROM contact_messages
    ${visibilityFilter}
    ORDER BY CASE status WHEN 'unread' THEN 0 WHEN 'read' THEN 1 WHEN 'Replied' THEN 2 ELSE 3 END, id DESC
    LIMIT 500
  `).all();
  return res.json({ messages });
}

router.get('/contact', authenticateToken, authorizeRoles('admin'), listContactMessages);
router.get('/contact-messages', authenticateToken, authorizeRoles('admin'), listContactMessages);

router.patch(
  '/contact/:id/hide',
  authenticateToken,
  authorizeRoles('admin'),
  (req, res) => {
    const messageId = Number(req.params.id);
    if (!Number.isSafeInteger(messageId) || messageId < 1) {
      return res.status(400).json({ error: 'Invalid contact message ID.' });
    }

    const result = db.prepare(`
      UPDATE contact_messages
      SET is_hidden = CASE is_hidden WHEN 0 THEN 1 ELSE 0 END
      WHERE id = ?
    `).run(messageId);
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Contact message not found.' });
    }

    const message = db.prepare(`
      SELECT id, name, email, subject, message, status, created_at, read_at, resolved_at,
             reply_message, reply_drafted_at, replied_at, is_hidden
      FROM contact_messages WHERE id = ?
    `).get(messageId);
    try {
      logAudit(
        req.user.id,
        message.is_hidden ? 'HIDE_CONTACT_REPLY' : 'UNHIDE_CONTACT_REPLY',
        'contact_message',
        messageId,
        message.is_hidden ? 'Hid sent reply' : 'Unhid sent reply'
      );
    } catch (error) {
      console.error('Unable to audit contact message visibility change:', { code: error.code });
    }
    return res.json({ success: true, message });
  }
);

router.delete(
  '/contact/:id',
  authenticateToken,
  authorizeRoles('admin'),
  (req, res) => {
    const messageId = Number(req.params.id);
    if (!Number.isSafeInteger(messageId) || messageId < 1) {
      return res.status(400).json({ error: 'Invalid contact message ID.' });
    }

    const result = db.prepare('DELETE FROM contact_messages WHERE id = ?').run(messageId);
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Contact message not found.' });
    }
    try {
      logAudit(req.user.id, 'DELETE_CONTACT_MESSAGE', 'contact_message', messageId, 'Permanently deleted contact inquiry');
    } catch (error) {
      console.error('Unable to audit contact message deletion:', { code: error.code });
    }
    return res.json({ success: true, id: messageId });
  }
);

router.patch(
  '/contact-messages/:id/status',
  authenticateToken,
  authorizeRoles('admin'),
  (req, res) => {
    const messageId = Number(req.params.id);
    const { status } = req.body || {};
    if (!Number.isSafeInteger(messageId) || messageId < 1) {
      return res.status(400).json({ error: 'Invalid contact message ID.' });
    }
    if (!['read', 'resolved'].includes(status)) {
      return res.status(400).json({ error: 'Status must be read or resolved.' });
    }

    const result = db.prepare(`
      UPDATE contact_messages
      SET status = ?,
          read_at = CASE WHEN ? IN ('read', 'resolved') THEN COALESCE(read_at, CURRENT_TIMESTAMP) ELSE read_at END,
          resolved_at = CASE WHEN ? = 'resolved' THEN COALESCE(resolved_at, CURRENT_TIMESTAMP) ELSE NULL END
      WHERE id = ?
    `).run(status, status, status, messageId);
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Contact message not found.' });
    }

    logAudit(req.user.id, 'UPDATE_CONTACT_MESSAGE_STATUS', 'contact_message', messageId, `Changed status to ${status}`);
    const message = db.prepare(`
      SELECT id, name, email, subject, message, status, created_at, read_at, resolved_at,
             reply_message, reply_drafted_at, replied_at, is_hidden
      FROM contact_messages WHERE id = ?
    `).get(messageId);
    return res.json({ success: true, message });
  }
);

router.post(
  '/contact/:id/reply',
  authenticateToken,
  authorizeRoles('admin'),
  async (req, res) => {
    const messageId = Number(req.params.id);
    const replyMessage = typeof req.body?.reply_message === 'string'
      ? req.body.reply_message.trim()
      : '';
    if (!Number.isSafeInteger(messageId) || messageId < 1) {
      return res.status(400).json({ error: 'Invalid contact message ID.' });
    }
    if (!replyMessage || replyMessage.length > 5000) {
      return res.status(400).json({ error: 'Reply must be between 1 and 5000 characters.' });
    }

    const inquiry = db.prepare(
      'SELECT id, email, subject, is_hidden FROM contact_messages WHERE id = ?'
    ).get(messageId);
    if (!inquiry) {
      return res.status(404).json({ error: 'Contact message not found.' });
    }
    const subject = `Re: ${inquiry.subject.replace(/[\r\n]+/g, ' ').trim()}`;
    const fallback = { to: inquiry.email, subject, body: replyMessage };
    try {
      await sendSmtpMail({
        to: inquiry.email,
        subject,
        text: replyMessage,
      });
    } catch (error) {
      if (error.code === 'SMTP_NOT_CONFIGURED') {
        return res.status(503).json({
          success: false,
          code: 'SMTP_NOT_CONFIGURED',
          error: 'SMTP email is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and SMTP_FROM.',
          fallback,
        });
      }
      console.error('Unable to send contact-message reply:', { code: error.code });
      return res.status(502).json({
        success: false,
        code: 'SMTP_SEND_FAILED',
        error: 'The reply email could not be sent. You can use the email draft instead.',
        fallback,
      });
    }

    let updatedMessage;
    try {
      const result = db.prepare(`
        UPDATE contact_messages
        SET reply_message = ?,
            replied_at = CURRENT_TIMESTAMP,
            reply_drafted_at = NULL,
            status = 'Replied'
        WHERE id = ?
      `).run(replyMessage, messageId);
      if (result.changes === 0) {
        return res.status(500).json({
          success: false,
          code: 'EMAIL_SENT_TRACKING_FAILED',
          sent: true,
          error: 'The email was sent, but its status could not be recorded.',
        });
      }
      updatedMessage = db.prepare(`
        SELECT id, name, email, subject, message, status, created_at, read_at, resolved_at,
               reply_message, reply_drafted_at, replied_at, is_hidden
        FROM contact_messages WHERE id = ?
      `).get(messageId);
    } catch (error) {
      console.error('Unable to record sent contact-message reply:', { code: error.code });
      return res.status(500).json({
        success: false,
        code: 'EMAIL_SENT_TRACKING_FAILED',
        sent: true,
        error: 'The email was sent, but its reply status could not be recorded.',
      });
    }

    try {
      logAudit(req.user.id, 'REPLY_TO_CONTACT_MESSAGE', 'contact_message', messageId, 'Sent email reply to contact inquiry');
    } catch (error) {
      console.error('Unable to audit contact-message reply:', { code: error.code });
    }

    return res.json({ success: true, sent: true, message: updatedMessage });
  }
);

router.patch(
  '/contact-messages/:id/reply',
  authenticateToken,
  authorizeRoles('admin'),
  (req, res) => {
    const messageId = Number(req.params.id);
    const replyMessage = typeof req.body?.reply_message === 'string'
      ? req.body.reply_message.trim()
      : '';
    if (!Number.isSafeInteger(messageId) || messageId < 1) {
      return res.status(400).json({ error: 'Invalid contact message ID.' });
    }
    if (!replyMessage || replyMessage.length > 5000) {
      return res.status(400).json({ error: 'Reply must be between 1 and 5000 characters.' });
    }

    const result = db.prepare(`
      UPDATE contact_messages
      SET reply_message = ?, reply_drafted_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(replyMessage, messageId);
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Contact message not found.' });
    }

    logAudit(req.user.id, 'SAVE_CONTACT_REPLY_DRAFT', 'contact_message', messageId, 'Prepared an email reply draft');
    const message = db.prepare(`
      SELECT id, name, email, subject, message, status, created_at, read_at, resolved_at,
             reply_message, reply_drafted_at, replied_at, is_hidden
      FROM contact_messages WHERE id = ?
    `).get(messageId);
    return res.json({ success: true, message });
  }
);

module.exports = router;
