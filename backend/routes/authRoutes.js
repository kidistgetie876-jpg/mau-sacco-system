const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { db } = require('../database/db');
const { JWT_SECRET, authenticateToken, logAudit } = require('../middleware/auth');

const router = express.Router();

router.post('/login', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required.' });
  }

  const cleanUsername = username.trim();
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(cleanUsername);
  if (!user || !user.is_active) {
    logAudit(user?.id || null, 'LOGIN_FAILED', 'users', user?.id || null, `Failed login for "${cleanUsername}" (inactive or unknown)`);
    return res.status(401).json({ error: 'Invalid credentials or inactive account.' });
  }

  const valid = bcrypt.compareSync(password, user.password_hash);
  if (!valid) {
    logAudit(user.id, 'LOGIN_FAILED', 'users', user.id, `Wrong password attempt for "${cleanUsername}"`);
    return res.status(401).json({ error: 'Invalid credentials.' });
  }

  const token = jwt.sign(
    { id: user.id, username: user.username, role: user.role },
    JWT_SECRET,
    { expiresIn: '12h' }
  );

  const memberProfile =
    user.role === 'member'
      ? db.prepare('SELECT * FROM members WHERE user_id = ?').get(user.id)
      : null;

  logAudit(user.id, 'LOGIN', 'users', user.id, `User ${user.username} (${user.role}) logged in`);

  res.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      role: user.role,
    },
    memberProfile,
  });
});

router.get('/me', authenticateToken, (req, res) => {
  const memberProfile = db.prepare('SELECT * FROM members WHERE user_id = ?').get(req.user.id);
  res.json({ user: req.user, memberProfile: memberProfile || null });
});

router.post('/change-password', authenticateToken, (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword || newPassword.length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  }

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!bcrypt.compareSync(currentPassword, user.password_hash)) {
    return res.status(400).json({ error: 'Current password is incorrect.' });
  }

  const newHash = bcrypt.hashSync(newPassword, 10);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, req.user.id);
  logAudit(req.user.id, 'CHANGE_PASSWORD', 'users', req.user.id, 'User changed own password');

  res.json({ message: 'Password updated successfully.' });
});

module.exports = router;