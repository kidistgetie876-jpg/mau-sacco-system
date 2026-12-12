const express = require('express');
const fs = require('node:fs/promises');
const path = require('node:path');
const { backup } = require('node:sqlite');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');
const { getSystemStatus } = require('../utils/maintenanceMode');
const {
  RESET_TARGETS_BY_ROLE,
  applyResetPlan,
  buildResetPlan,
  getProtectedSnapshot,
  getResetSummary,
} = require('../utils/dataReset');
const {
  getSystemAccessControls,
  saveSystemAccessControls,
  validateAccessControlUpdate,
} = require('../utils/systemAccessControls');

const router = express.Router();
const DEFAULT_TITLE = 'System Under Maintenance';
const resetBackupDirectory = path.join(__dirname, '..', 'database', 'backups');

async function createVerifiedResetBackup() {
  await fs.mkdir(resetBackupDirectory, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(resetBackupDirectory, `mau_sacco_selective_reset_${timestamp}.db`);
  try {
    await fs.access(backupPath);
    throw new Error(`Backup path already exists: ${backupPath}`);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  await backup(db, backupPath);

  const { DatabaseSync } = require('node:sqlite');
  const backupDatabase = new DatabaseSync(backupPath, { readOnly: true });
  try {
    const integrity = backupDatabase.prepare('PRAGMA integrity_check').get().integrity_check;
    if (integrity !== 'ok') throw new Error(`Backup integrity check failed: ${integrity}`);
  } finally {
    backupDatabase.close();
  }
  return backupPath;
}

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

router.get(
  '/reset-data/summary',
  authenticateToken,
  authorizeRoles('admin', 'chairperson'),
  (req, res) => {
    const allowedTargets = RESET_TARGETS_BY_ROLE[req.user.role] || [];
    const requestedTargets = typeof req.query.targets === 'string'
      ? req.query.targets.split(',').filter(Boolean)
      : [];
    if (
      new Set(requestedTargets).size !== requestedTargets.length ||
      requestedTargets.some((target) => !allowedTargets.includes(target))
    ) {
      return res.status(400).json({ error: 'The reset summary contains an invalid category selection.' });
    }
    res.set('Cache-Control', 'no-store');
    return res.json(getResetSummary(db, req.user.role, requestedTargets));
  }
);

router.post(
  '/reset-data',
  authenticateToken,
  authorizeRoles('admin', 'chairperson'),
  async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const { targets } = body;
    if (
      body.confirmed !== true ||
      !Array.isArray(targets) ||
      !targets.length ||
      targets.some((target) => typeof target !== 'string') ||
      new Set(targets).size !== targets.length
    ) {
      return res.status(400).json({
        error: 'Select at least one cleanup category and confirm that you understand the selected records will be removed.',
      });
    }

    const allowedTargets = RESET_TARGETS_BY_ROLE[req.user.role] || [];
    if (targets.some((target) => !allowedTargets.includes(target))) {
      return res.status(403).json({ error: 'Your role is not permitted to clear one or more selected categories.' });
    }

    let plan;
    try {
      plan = buildResetPlan(db, targets);
    } catch (error) {
      return res.status(error.status || 500).json({ error: error.message });
    }
    const affectedCount =
      plan.ledgerIds.length +
      plan.reportTables.reduce((count, table) => count + table.count, 0) +
      plan.payrollBatchIds.length +
      plan.warningIds.length +
      Number(plan.warningCounterCount || 0) +
      plan.pendingMemberIds.length;
    if (!affectedCount) {
      const summary = getResetSummary(db, req.user.role, targets);
      return res.json({
        message: 'No eligible records were found in the selected categories.',
        targets,
        deleted: {},
        summary,
        financial_balances: summary.ledger_treasury || null,
      });
    }

    let backupPath;
    try {
      backupPath = await createVerifiedResetBackup();
    } catch (error) {
      return res.status(500).json({ error: `A verified backup could not be created; no data was cleared. ${error.message}` });
    }

    const snapshotBefore = getProtectedSnapshot(db, targets);
    let transactionOpen = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      transactionOpen = true;
      const lockedPlan = buildResetPlan(db, targets);
      if (lockedPlan.signature !== plan.signature) {
        throw Object.assign(new Error('Data changed during preflight. Nothing was cleared; refresh the preview and try again.'), {
          status: 409,
        });
      }

      const deleted = applyResetPlan(db, lockedPlan);
      const foreignKeyViolations = db.prepare('PRAGMA foreign_key_check').all();
      if (foreignKeyViolations.length) {
        throw new Error(`Foreign-key validation failed with ${foreignKeyViolations.length} violation(s).`);
      }
      if (getProtectedSnapshot(db, targets) !== snapshotBefore) {
        throw new Error('A protected users, staff, settings, or current-member record changed. The reset was rolled back.');
      }

      logAudit(
        req.user.id,
        'SELECTIVE_DATA_RESET',
        'system_data',
        null,
        JSON.stringify({ targets, deleted })
      );
      db.exec('COMMIT');
      transactionOpen = false;

      const summary = getResetSummary(db, req.user.role, targets);
      return res.json({
        message: 'Selected data categories were cleared successfully.',
        targets,
        deleted,
        summary,
        financial_balances: summary.ledger_treasury || null,
        backup_file: path.basename(backupPath),
      });
    } catch (error) {
      if (transactionOpen) {
        try {
          db.exec('ROLLBACK');
        } catch (rollbackError) {
          return res.status(500).json({
            error: `Data reset failed and rollback could not complete: ${rollbackError.message}`,
          });
        }
      }
      return res.status(error.status || 500).json({ error: error.message });
    }
  }
);

module.exports = router;
