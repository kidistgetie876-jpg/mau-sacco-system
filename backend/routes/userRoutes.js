const express = require('express');
const bcrypt = require('bcryptjs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');
const { parseValidatedImageDataUrl } = require('../utils/imageData');
const {
  deleteMemberRecords,
  insertAuditLog,
  normalizeIds,
  unlinkUserReferences,
} = require('../utils/deletionHelpers');

const router = express.Router();
const ALLOWED_ROLES = ['admin', 'chairperson', 'loan_committee', 'accountant', 'finance', 'auditor', 'member'];
const profilePhotoDirectory = path.join(__dirname, '..', 'uploads', 'profile-photos');
const profilePhotoUrlPrefix = '/uploads/profile-photos/';

router.post('/profile-photo', authenticateToken, async (req, res) => {
  const image = parseValidatedImageDataUrl(req.body?.imageData);
  if (!image) {
    return res.status(400).json({
      error: 'Choose a valid JPEG, PNG, or WebP image no larger than 5 MB.',
    });
  }

  const filename = `${req.user.id}-${randomBytes(16).toString('hex')}${image.extension}`;
  const imagePath = path.join(profilePhotoDirectory, filename);
  const profilePhotoUrl = `${profilePhotoUrlPrefix}${filename}`;

  await fs.mkdir(profilePhotoDirectory, { recursive: true });
  await fs.writeFile(imagePath, image.buffer, { flag: 'wx' });

  let transactionStarted = false;
  try {
    db.exec('BEGIN IMMEDIATE');
    transactionStarted = true;
    const updatedUser = db.prepare('UPDATE users SET profile_photo_url = ? WHERE id = ?')
      .run(profilePhotoUrl, req.user.id);
    if (updatedUser.changes !== 1) {
      const error = new Error('User account not found.');
      error.status = 404;
      throw error;
    }
    logAudit(req.user.id, 'UPDATE_PROFILE_PHOTO', 'users', req.user.id, 'Updated profile photo');
    db.exec('COMMIT');
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) {
      try {
        db.exec('ROLLBACK');
      } catch (rollbackError) {
        console.error('Failed to roll back profile photo update:', rollbackError);
      }
    }
    try {
      await fs.unlink(imagePath);
    } catch (cleanupError) {
      if (cleanupError.code !== 'ENOENT') {
        console.error('Failed to remove unsuccessful profile photo upload:', cleanupError);
      }
    }
    throw error;
  }

  const previousPhoto = req.user.profile_photo_url;
  if (typeof previousPhoto === 'string' && previousPhoto.startsWith(profilePhotoUrlPrefix)) {
    const previousFilename = previousPhoto.slice(profilePhotoUrlPrefix.length);
    if (previousFilename && previousFilename === path.basename(previousFilename)) {
      try {
        await fs.unlink(path.join(profilePhotoDirectory, previousFilename));
      } catch (error) {
        if (error.code !== 'ENOENT') {
          console.error('Failed to remove replaced profile photo:', error);
        }
      }
    }
  }

  res.json({ profile_photo_url: profilePhotoUrl });
});

router.get('/', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const users = db
    .prepare('SELECT id, username, full_name, email, role, is_active, created_at FROM users ORDER BY id DESC')
    .all();
  res.json(users);
});

router.put('/:id/email', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const userId = Number(req.params.id);
  const email = typeof req.body?.email === 'string'
    ? req.body.email.trim().toLowerCase()
    : '';
  if (!Number.isSafeInteger(userId) || userId < 1) {
    return res.status(400).json({ error: 'A valid user ID is required.' });
  }
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Enter a valid email address.' });
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const targetUser = db.prepare('SELECT id, role FROM users WHERE id = ?').get(userId);
    if (!targetUser) {
      db.exec('ROLLBACK');
      return res.status(404).json({ error: 'User account not found.' });
    }
    if (targetUser.role.trim().toLowerCase() !== 'admin') {
      db.exec('ROLLBACK');
      return res.status(400).json({ error: 'Only Admin account recovery emails can be edited here.' });
    }

    const duplicateEmail = db.prepare(`
      SELECT id FROM users
      WHERE lower(email) = ? AND lower(role) = 'admin' AND id != ?
    `).get(email, userId);
    if (duplicateEmail) {
      db.exec('ROLLBACK');
      return res.status(409).json({ error: 'That email is already assigned to another Admin.' });
    }

    db.prepare('UPDATE users SET email = ? WHERE id = ?').run(email, userId);
    db.prepare('DELETE FROM password_reset_codes WHERE user_id = ?').run(userId);
    logAudit(req.user.id, 'UPDATE_ADMIN_RECOVERY_EMAIL', 'users', userId, 'Admin recovery email updated.');
    db.exec('COMMIT');
    return res.json({ message: 'Admin recovery email updated.', email });
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
});

router.post('/', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const { username, password, full_name, role } = req.body;
  if (!username || !password || !full_name || !ALLOWED_ROLES.includes(role)) {
    return res.status(400).json({ error: 'Valid full name, username, password, and role are required.' });
  }

  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username.trim());
  if (existing) {
    return res.status(409).json({ error: 'Username already exists.' });
  }

  const hash = bcrypt.hashSync(password, 10);
  const result = db
    .prepare('INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, ?)')
    .run(username.trim(), hash, full_name.trim(), role);

  const newId = Number(result.lastInsertRowid);
  logAudit(req.user.id, 'CREATE_USER', 'users', newId, `Created ${role} user: ${username}`);

  res.status(201).json({ id: newId, username: username.trim(), full_name: full_name.trim(), role });
});

router.patch('/:id/status', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const userId = Number(req.params.id);
  if (userId === req.user.id) {
    return res.status(400).json({ error: 'You cannot deactivate your own admin account.' });
  }
  const { is_active } = req.body;
  db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(is_active ? 1 : 0, userId);
  logAudit(req.user.id, 'TOGGLE_USER_STATUS', 'users', userId, `is_active=${is_active ? 1 : 0}`);
  res.json({ message: `User account ${is_active ? 'activated' : 'deactivated'}.` });
});

router.patch('/:id/role', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const userId = Number(req.params.id);
  const { role } = req.body;
  if (!ALLOWED_ROLES.includes(role)) {
    return res.status(400).json({ error: 'Invalid role selected.' });
  }
  if (userId === req.user.id && role !== 'admin') {
    return res.status(400).json({ error: 'You cannot remove your own admin role.' });
  }

  db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, userId);
  logAudit(req.user.id, 'UPDATE_USER_ROLE', 'users', userId, `Assigned role: ${role}`);
  res.json({ message: `User role updated to ${role}.` });
});

router.patch('/:id/reset-password', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const userId = Number(req.params.id);
  const { newPassword } = req.body;
  if (!newPassword || newPassword.length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  }

  const hash = bcrypt.hashSync(newPassword, 10);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, userId);
  logAudit(req.user.id, 'ADMIN_RESET_PASSWORD', 'users', userId, 'Admin reset forgotten password');
  res.json({ message: 'Password reset successfully.' });
});

function deleteUsersTransaction(ids, actorUserId) {
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const userId of ids) {
      const targetUser = db.prepare('SELECT id, username FROM users WHERE id = ?').get(userId);
      if (!targetUser) {
        const error = new Error(`User ${userId} not found.`);
        error.status = 404;
        throw error;
      }
      if (Number(userId) === Number(actorUserId) || targetUser.username === 'admin') {
        const error = new Error('You cannot delete the current admin or the bootstrap admin account.');
        error.status = 400;
        throw error;
      }

      const linkedMember = db.prepare('SELECT id FROM members WHERE user_id = ?').get(userId);
      if (linkedMember) {
        deleteMemberRecords(linkedMember.id, actorUserId, { deleteLinkedUser: false });
      }

      unlinkUserReferences(userId);
      db.prepare('DELETE FROM users WHERE id = ?').run(userId);
      insertAuditLog(
        actorUserId,
        'DELETE_USER',
        'users',
        userId,
        `Deleted user account: ${targetUser.username}`
      );
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

router.delete('/:id', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const ids = normalizeIds([req.params.id]);
  if (!ids) return res.status(400).json({ error: 'A valid user ID is required.' });

  try {
    deleteUsersTransaction(ids, req.user.id);
    res.json({ message: 'User deleted successfully.', deleted: ids.length });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.post('/bulk-delete', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const ids = normalizeIds(req.body?.ids);
  if (!ids) return res.status(400).json({ error: 'A non-empty list of valid user IDs is required.' });

  try {
    deleteUsersTransaction(ids, req.user.id);
    res.json({ message: `${ids.length} user(s) deleted successfully.`, deleted: ids.length });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

module.exports = router;