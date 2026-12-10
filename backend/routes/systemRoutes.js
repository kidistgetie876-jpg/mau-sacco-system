const express = require('express');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');
const { getSystemStatus } = require('../utils/maintenanceMode');
const {
  getSystemAccessControls,
  saveSystemAccessControls,
  validateAccessControlUpdate,
} = require('../utils/systemAccessControls');

const router = express.Router();
const DEFAULT_TITLE = 'System Under Maintenance';

function validateOptionalText(value, field, maxLength) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || value.trim().length > maxLength) {
    return `${field} must be text with ${maxLength} characters or fewer.`;
  }
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    return `${field} cannot contain control characters.`;
  }
  return null;
}

router.get('/status', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(getSystemStatus(db));
});

router.get('/access-controls', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(getSystemAccessControls(db));
});

router.put('/access-controls', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const validationError = validateAccessControlUpdate(req.body);
  if (validationError) return res.status(400).json({ error: validationError });

  const accessControls = saveSystemAccessControls(db, req.body);
  logAudit(req.user.id, 'UPDATE_SYSTEM_ACCESS_CONTROLS', 'system_access_controls', null);
  return res.json({ message: 'System access controls updated.', accessControls });
});

router.post('/lockdown', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const body = req.body || {};
  const { isSystemClosed } = body;
  if (typeof isSystemClosed !== 'boolean') {
    return res.status(400).json({ error: 'isSystemClosed must be true or false.' });
  }

  const titleError = validateOptionalText(body.customTitle, 'customTitle', 160);
  const subtitleError = validateOptionalText(body.customSubtitle, 'customSubtitle', 500);
  if (titleError || subtitleError) {
    return res.status(400).json({ error: titleError || subtitleError });
  }
  const customTitle = typeof body.customTitle === 'string' ? body.customTitle.trim() : '';
  const customSubtitle = typeof body.customSubtitle === 'string' ? body.customSubtitle.trim() : '';

  if (!isSystemClosed) {
    db.prepare(`
      UPDATE maintenance_mode
      SET is_system_closed = 0,
          closure_reason = NULL,
          closed_at = NULL,
          closed_by = NULL,
          custom_title = ?,
          custom_subtitle = ?
      WHERE id = 1
    `).run(customTitle || null, customSubtitle || null);
    logAudit(req.user.id, 'SYSTEM_REOPENED', 'maintenance_mode', 1, 'System reopened by administrator.');
    return res.json({ message: 'System reopened successfully.', status: getSystemStatus(db) });
  }

  const reason = typeof req.body.closureReason === 'string'
    ? req.body.closureReason.trim()
    : '';
  if (!reason) {
    return res.status(400).json({ error: 'A closure reason is required before closing the system.' });
  }
  if (reason.length > 1000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(reason)) {
    return res.status(400).json({ error: 'Closure reason must be 1000 characters or fewer and cannot contain control characters.' });
  }

  const title = customTitle || DEFAULT_TITLE;
  const subtitle = customSubtitle ||
    `We are temporarily unavailable while ${reason}. Please check back soon.`;
  const closedAt = new Date().toISOString();
  db.prepare(`
    UPDATE maintenance_mode
    SET is_system_closed = 1,
        closure_reason = ?,
        closed_at = ?,
        closed_by = ?,
        custom_title = ?,
        custom_subtitle = ?
    WHERE id = 1
  `).run(reason, closedAt, req.user.username, customTitle || null, customSubtitle || null);
  logAudit(req.user.id, 'SYSTEM_CLOSED', 'maintenance_mode', 1, JSON.stringify({
    reason,
    title,
    subtitle,
  }));

  return res.json({ message: 'System closed successfully.', status: getSystemStatus(db) });
});

router.put('/lockdown', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const body = req.body || {};
  if (typeof body.customTitle !== 'string' || typeof body.customSubtitle !== 'string') {
    return res.status(400).json({ error: 'customTitle and customSubtitle must be text.' });
  }
  const titleError = validateOptionalText(body.customTitle, 'customTitle', 160);
  const subtitleError = validateOptionalText(body.customSubtitle, 'customSubtitle', 500);
  if (titleError || subtitleError) {
    return res.status(400).json({ error: titleError || subtitleError });
  }

  db.prepare(`
    UPDATE maintenance_mode
    SET custom_title = ?, custom_subtitle = ?
    WHERE id = 1
  `).run(body.customTitle.trim() || null, body.customSubtitle.trim() || null);
  logAudit(req.user.id, 'UPDATE_SYSTEM_HEADER', 'maintenance_mode', 1);
  return res.json({ message: 'System header text updated.', status: getSystemStatus(db) });
});

module.exports = router;
