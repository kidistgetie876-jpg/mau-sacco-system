const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { randomInt } = require('node:crypto');
const fs = require('node:fs');
const tls = require('node:tls');
const nodemailer = require('nodemailer');
const { db } = require('../database/db');
const { JWT_SECRET, authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');
const { getSystemStatus, lockdownResponse } = require('../utils/maintenanceMode');

const router = express.Router();
const RESET_CODE_TTL_MS = 15 * 60 * 1000;
const RESET_CODE_RESEND_DELAY_MS = 60 * 1000;
const RESET_CODE_MAX_ATTEMPTS = 5;
const RESET_CODE_MESSAGE = 'If an active account matches that email, a password reset code has been sent.';
const INVALID_RESET_CODE_MESSAGE = 'The verification code is invalid or expired.';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(value) {
  if (typeof value !== 'string') return '';
  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL_PATTERN.test(email) ? email : '';
}

function logSmtpError(context, error) {
  console.error(context, {
    code: error?.code,
  });
}

async function sendPasswordResetCode(email, code) {
  const host = process.env.SMTP_HOST?.trim() || 'smtp.gmail.com';
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.replace(/\s+/g, '');
  const from = process.env.SMTP_FROM?.trim();
  const smtpConfigured = Boolean(
    host && Number.isInteger(port) && port > 0 && port <= 65535 && user && pass && from
  );

  if (!smtpConfigured) {
    const error = new Error('Email delivery is not configured.');
    error.statusCode = 503;
    throw error;
  }

  const caFile = process.env.SMTP_CA_CERT?.trim();
  const tlsOptions = { rejectUnauthorized: true };
  if (caFile) tlsOptions.ca = [...tls.rootCertificates, fs.readFileSync(caFile)];
  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: { user, pass },
    tls: tlsOptions,
  });
  await transporter.sendMail({
    from,
    to: email,
    subject: 'MAU SACCO Password Reset Code',
    text: `Your MAU SACCO password reset code is ${code}. It expires in 15 minutes. If you did not request this, ignore this email.`,
    html: `<p>Your MAU SACCO password reset code is <strong>${code}</strong>.</p><p>It expires in 15 minutes. If you did not request this, ignore this email.</p>`,
  });
}

router.get('/admin/recovery-email', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const user = db.prepare('SELECT email FROM users WHERE id = ? AND role = ?').get(req.user.id, 'admin');
  if (!user) return res.status(404).json({ error: 'Admin account not found.' });
  res.json({ email: user.email || '' });
});

router.put('/admin/recovery-email', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (!email) return res.status(400).json({ error: 'Enter a valid recovery email address.' });

  const existingAdmin = db.prepare(`
    SELECT id FROM users
    WHERE lower(trim(email)) = ? AND id != ?
  `).get(email, req.user.id);
  if (existingAdmin) {
    return res.status(409).json({ error: 'That email is already assigned to another user.' });
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const updated = db.prepare(`
      UPDATE users SET email = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND role = 'admin' AND is_active = 1
    `).run(email, req.user.id);
    if (updated.changes !== 1) {
      db.exec('ROLLBACK');
      return res.status(404).json({ error: 'Active Admin account not found.' });
    }
    db.prepare('DELETE FROM password_reset_codes WHERE user_id = ?').run(req.user.id);
    logAudit(req.user.id, 'UPDATE_ADMIN_RECOVERY_EMAIL', 'users', req.user.id, 'Admin recovery email updated.');
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  return res.json({ message: 'Admin recovery email updated.', email });
});

async function requestPasswordReset(req, res) {
  const email = normalizeEmail(req.body?.email);
  if (!email) return res.status(400).json({ error: 'Enter a valid email address.' });

  const matchingUsers = db.prepare(`
    SELECT id FROM users
    WHERE lower(trim(email)) = ? AND is_active = 1
    ORDER BY id
    LIMIT 2
  `).all(email);
  if (matchingUsers.length !== 1) return res.json({ message: RESET_CODE_MESSAGE });
  const targetUser = matchingUsers[0];

  const existingCode = db.prepare(`
    SELECT sent_at FROM password_reset_codes WHERE user_id = ?
  `).get(targetUser.id);
  const lastSentAt = Date.parse(existingCode?.sent_at || '');
  if (Number.isFinite(lastSentAt) && Date.now() - lastSentAt < RESET_CODE_RESEND_DELAY_MS) {
    return res.json({ message: RESET_CODE_MESSAGE });
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const codeHash = bcrypt.hashSync(code, 10);
  const sentAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + RESET_CODE_TTL_MS).toISOString();
  db.prepare(`
    INSERT INTO password_reset_codes (user_id, code_hash, expires_at, sent_at, attempts)
    VALUES (?, ?, ?, ?, 0)
    ON CONFLICT(user_id) DO UPDATE SET
      code_hash = excluded.code_hash,
      expires_at = excluded.expires_at,
      sent_at = excluded.sent_at,
      attempts = 0
  `).run(targetUser.id, codeHash, expiresAt, sentAt);

  try {
    await sendPasswordResetCode(email, code);
  } catch (error) {
    db.prepare('DELETE FROM password_reset_codes WHERE user_id = ? AND code_hash = ?')
      .run(targetUser.id, codeHash);
    logSmtpError('[password-reset] Failed to send verification code:', error);
    return res.status(error.statusCode || 503).json({
      error: 'Unable to send a password reset email right now. Check the email service configuration or try again later.',
    });
  }

  return res.json({ message: RESET_CODE_MESSAGE });
}

function resetPasswordWithCode(req, res) {
  const email = normalizeEmail(req.body?.email);
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  const newPassword = req.body?.newPassword;
  if (!email || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: INVALID_RESET_CODE_MESSAGE });
  }
  if (typeof newPassword !== 'string' || newPassword.length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  }

  const matchingUsers = db.prepare(`
    SELECT id FROM users
    WHERE lower(trim(email)) = ? AND is_active = 1
    ORDER BY id
    LIMIT 2
  `).all(email);
  if (matchingUsers.length !== 1) {
    return res.status(400).json({ error: INVALID_RESET_CODE_MESSAGE });
  }
  const targetUser = matchingUsers[0];

  db.exec('BEGIN IMMEDIATE');
  try {
    const reset = db.prepare(`
      SELECT code_hash, expires_at, attempts
      FROM password_reset_codes WHERE user_id = ?
    `).get(targetUser.id);
    if (!reset) {
      db.exec('ROLLBACK');
      return res.status(400).json({ error: INVALID_RESET_CODE_MESSAGE });
    }

    if (!Number.isFinite(Date.parse(reset.expires_at)) || Date.parse(reset.expires_at) <= Date.now()) {
      db.prepare('DELETE FROM password_reset_codes WHERE user_id = ?').run(targetUser.id);
      db.exec('COMMIT');
      return res.status(400).json({ error: INVALID_RESET_CODE_MESSAGE });
    }

    if (reset.attempts >= RESET_CODE_MAX_ATTEMPTS) {
      db.prepare('DELETE FROM password_reset_codes WHERE user_id = ?').run(targetUser.id);
      db.exec('COMMIT');
      return res.status(429).json({ error: 'Too many verification attempts. Request a new code.' });
    }

    if (!bcrypt.compareSync(code, reset.code_hash)) {
      const attempts = reset.attempts + 1;
      if (attempts >= RESET_CODE_MAX_ATTEMPTS) {
        db.prepare('DELETE FROM password_reset_codes WHERE user_id = ?').run(targetUser.id);
      } else {
        db.prepare('UPDATE password_reset_codes SET attempts = ? WHERE user_id = ?')
          .run(attempts, targetUser.id);
      }
      db.exec('COMMIT');
      return res.status(attempts >= RESET_CODE_MAX_ATTEMPTS ? 429 : 400).json({
        error: attempts >= RESET_CODE_MAX_ATTEMPTS
          ? 'Too many verification attempts. Request a new code.'
          : INVALID_RESET_CODE_MESSAGE,
      });
    }

    const passwordHash = bcrypt.hashSync(newPassword, 10);
    const updated = db.prepare(`
      UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND lower(trim(email)) = ? AND is_active = 1
    `).run(passwordHash, targetUser.id, email);
    if (updated.changes !== 1) {
      db.prepare('DELETE FROM password_reset_codes WHERE user_id = ?').run(targetUser.id);
      db.exec('COMMIT');
      return res.status(400).json({ error: INVALID_RESET_CODE_MESSAGE });
    }

    db.prepare('DELETE FROM password_reset_codes WHERE user_id = ?').run(targetUser.id);
    logAudit(targetUser.id, 'USER_PASSWORD_RESET_EMAIL_CODE', 'users', targetUser.id, 'User password reset using email verification code.');
    db.exec('COMMIT');
    return res.json({ message: 'Password reset successfully. You can now sign in.' });
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

router.post('/forgot-password', requestPasswordReset);
router.post('/reset-password', resetPasswordWithCode);
router.post('/admin/forgot-password', requestPasswordReset);
router.post('/admin/reset-password', resetPasswordWithCode);

router.post('/login', (req, res) => {
  const { username, password } = req.body;
  const systemStatus = getSystemStatus(db);
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required.' });
  }

  const cleanUsername = username.trim();
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(cleanUsername);
  if (!user) {
    logAudit(null, 'LOGIN_FAILED', 'users', null, `Failed login for "${cleanUsername}" (unknown username)`);
    return res.status(401).json({ error: 'Invalid credentials.' });
  }

  const role = typeof user.role === 'string' ? user.role.trim().toLowerCase() : '';
  const valid = bcrypt.compareSync(password, user.password_hash);
  if (!valid) {
    logAudit(user.id, 'LOGIN_FAILED', 'users', user.id, `Wrong password attempt for "${cleanUsername}"`);
    return res.status(401).json({ error: 'Invalid credentials.' });
  }

  if (systemStatus.closed && role !== 'admin') {
    return res.status(503).json(lockdownResponse(systemStatus));
  }

  const membership = db.prepare('SELECT status FROM members WHERE user_id = ?').get(user.id);
  const membershipStatus = typeof membership?.status === 'string'
    ? membership.status.trim().toLocaleLowerCase()
    : '';
  if (membershipStatus === 'pending') {
    logAudit(user.id, 'LOGIN_FAILED', 'users', user.id, `Failed login for "${cleanUsername}" (membership pending approval)`);
    return res.status(403).json({
      error: 'Your membership application is pending Chairperson approval. You can log in after it is approved.',
    });
  }

  if (!user.is_active) {
    const error = membershipStatus === 'rejected'
      ? 'Your membership application was rejected. Please contact the SACCO Chairperson.'
      : 'Your account is inactive. Please contact the system administrator.';
    logAudit(user.id, 'LOGIN_FAILED', 'users', user.id, `Failed login for "${cleanUsername}" (inactive account)`);
    return res.status(403).json({ error });
  }

  const token = jwt.sign(
    { id: user.id, username: user.username, role },
    JWT_SECRET,
    { expiresIn: '12h' }
  );

  const memberProfile =
    role === 'member'
      ? db.prepare('SELECT * FROM members WHERE user_id = ?').get(user.id)
      : null;

  logAudit(user.id, 'LOGIN', 'users', user.id, `User ${user.username} (${role}) logged in`);

  res.json({
    systemClosed: systemStatus.closed,
    reason: systemStatus.reason,
    token,
    user: {
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      email: user.email || '',
      role,
      profile_photo_url: user.profile_photo_url,
    },
    memberProfile,
  });
});

router.get('/me', authenticateToken, (req, res) => {
  const memberProfile = db.prepare('SELECT * FROM members WHERE user_id = ?').get(req.user.id);
  res.json({ user: req.user, memberProfile: memberProfile || null });
});

router.post('/change-password', authenticateToken, (req, res) => {
  const currentPassword = req.body?.currentPassword;
  const newPassword = req.body?.newPassword;
  const confirmPassword = req.body?.confirmPassword;

  if (typeof currentPassword !== 'string' || currentPassword.length === 0) {
    return res.status(400).json({ error: 'Current password is required.' });
  }
  if (typeof newPassword !== 'string' || newPassword.length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  }
  if (typeof confirmPassword !== 'string' || newPassword !== confirmPassword) {
    return res.status(400).json({ error: 'New passwords do not match.' });
  }

  const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  if (!user) {
    return res.status(404).json({ error: 'User account not found.' });
  }
  if (!bcrypt.compareSync(currentPassword, user.password_hash)) {
    return res.status(400).json({ error: 'Current password is incorrect.' });
  }

  const newHash = bcrypt.hashSync(newPassword, 10);
  const updated = db.prepare('UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .run(newHash, req.user.id);
  if (updated.changes !== 1) {
    return res.status(404).json({ error: 'User account not found.' });
  }
  logAudit(req.user.id, 'CHANGE_PASSWORD', 'users', req.user.id, 'User changed own password');

  res.json({ message: 'Password updated successfully.' });
});

module.exports = router;