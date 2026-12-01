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
  for (const [key, value] of Object.entries(updates)) {
    if (key.startsWith('enable_') && !['0', '1'].includes(String(value))) {
      return res.status(400).json({ error: `${key} must be 1 (enabled) or 0 (disabled).` });
    }
  }
  if (Object.prototype.hasOwnProperty.call(updates, 'min_monthly_salary')) {
    const rawMinimumSalary = updates.min_monthly_salary;
    const minimumSalary = Number(rawMinimumSalary);
    if (
      String(rawMinimumSalary).trim() === '' ||
      !Number.isFinite(minimumSalary) ||
      minimumSalary < 0
    ) {
      return res.status(400).json({ error: 'Minimum monthly salary must be a non-negative number.' });
    }
  }
  if (Object.prototype.hasOwnProperty.call(updates, 'registration_fee')) {
    const rawRegistrationFee = updates.registration_fee;
    const registrationFee = Number(rawRegistrationFee);
    if (
      String(rawRegistrationFee).trim() === '' ||
      !Number.isFinite(registrationFee) ||
      registrationFee < 0
    ) {
      return res.status(400).json({ error: 'Registration fee must be a non-negative number.' });
    }
  }
  const stmt = db.prepare(`
    INSERT INTO system_settings (setting_key, setting_value)
    VALUES (?, ?)
    ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value
  `);

  db.exec('BEGIN');
  try {
    for (const [key, value] of Object.entries(updates)) {
      stmt.run(key, String(value));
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