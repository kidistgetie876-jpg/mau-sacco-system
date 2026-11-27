const express = require('express');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');

const router = express.Router();

router.get('/', authenticateToken, (req, res) => {
  const settings = db.prepare('SELECT * FROM system_settings').all();
  res.json(settings);
});

router.put('/', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const updates = req.body;
  const stmt = db.prepare('UPDATE system_settings SET setting_value = ? WHERE setting_key = ?');

  db.exec('BEGIN');
  try {
    for (const [key, value] of Object.entries(updates)) {
      stmt.run(String(value), key);
    }
    db.exec('COMMIT');
    logAudit(req.user.id, 'UPDATE_SETTINGS', 'system_settings', null, JSON.stringify(updates));
    res.json({ message: 'Settings updated successfully.' });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;