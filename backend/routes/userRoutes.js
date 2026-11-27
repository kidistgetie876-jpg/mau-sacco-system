const express = require('express');
const bcrypt = require('bcryptjs');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');

const router = express.Router();
const ALLOWED_ROLES = ['admin', 'chairperson', 'loan_committee', 'accountant', 'auditor', 'member'];

router.get('/', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const users = db
    .prepare('SELECT id, username, full_name, role, is_active, created_at FROM users ORDER BY id DESC')
    .all();
  res.json(users);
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

module.exports = router;