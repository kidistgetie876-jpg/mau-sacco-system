const express = require('express');
const fs = require('fs');
const path = require('path');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');

const router = express.Router();
const dbDir = path.join(__dirname, '..', 'database');
const backupsDir = path.join(dbDir, 'backups');
const SYSTEM_LOG_ROLES = new Set([
  'admin',
  'chairperson',
  'loan_committee',
  'accountant',
  'finance',
  'auditor',
  'member',
]);
if (!fs.existsSync(backupsDir)) {
  fs.mkdirSync(backupsDir, { recursive: true });
}

function isValidDateFilter(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsedDate = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === value;
}

// 1. Admin Dashboard Monitoring Stats
router.get('/stats', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const totalUsers = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  const activeAccounts = db.prepare('SELECT COUNT(*) AS count FROM users WHERE is_active = 1').get().count;
  const activeMembers = db.prepare("SELECT COUNT(*) AS count FROM members WHERE status = 'active'").get().count;
  const totalMembers = db.prepare('SELECT COUNT(*) AS count FROM members').get().count;
  const failedLogins = db.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'LOGIN_FAILED'").get().count;
  const totalLogs = db.prepare('SELECT COUNT(*) AS count FROM audit_logs').get().count;

  res.json({
    total_users: totalUsers,
    total_system_accounts: activeAccounts,
    active_members: activeMembers,
    total_members: totalMembers,
    failed_logins: failedLogins,
    total_logs: totalLogs,
  });
});

// 2. System Activity & Security Logs
router.get('/logs', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const action = String(req.query.action || '').trim();
  const role = String(req.query.role || '').trim();
  const startDate = String(req.query.start_date || '').trim();
  const endDate = String(req.query.end_date || '').trim();
  if (role && !SYSTEM_LOG_ROLES.has(role)) {
    return res.status(400).json({ error: 'Invalid user role filter.' });
  }
  if ((startDate && !isValidDateFilter(startDate)) || (endDate && !isValidDateFilter(endDate))) {
    return res.status(400).json({ error: 'Date filters must be valid dates in YYYY-MM-DD format.' });
  }
  if (startDate && endDate && startDate > endDate) {
    return res.status(400).json({ error: 'The start date must be on or before the end date.' });
  }

  const conditions = [];
  const parameters = [];
  if (action) {
    conditions.push('LOWER(s.action) LIKE LOWER(?)');
    parameters.push(`%${action}%`);
  }
  if (role) {
    conditions.push('u.role = ?');
    parameters.push(role);
  }
  if (startDate) {
    conditions.push('date(s.created_at) >= date(?)');
    parameters.push(startDate);
  }
  if (endDate) {
    conditions.push('date(s.created_at) <= date(?)');
    parameters.push(endDate);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const logs = db.prepare(`
    SELECT s.id, s.user_id, s.action, s.details, s.ip_address, s.created_at,
           COALESCE(u.username, 'unknown') AS username, u.role
    FROM system_logs s
    LEFT JOIN users u ON s.user_id = u.id
    ${whereClause}
    ORDER BY s.id DESC
  `).all(...parameters);
  res.set('Cache-Control', 'no-store');
  res.json(logs);
});

// 3. List Saved Server Backups
router.get('/backups', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const files = fs
    .readdirSync(backupsDir)
    .filter((f) => f.endsWith('.db'))
    .map((f) => {
      const stat = fs.statSync(path.join(backupsDir, f));
      return {
        filename: f,
        size_kb: Math.round(stat.size / 1024),
        created_at: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  res.json(files);
});

// 4. Create Live SQLite Backup Snapshot
router.post('/backup', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = `mau_sacco_backup_${stamp}.db`;
  const targetPath = path.join(backupsDir, filename);

  db.exec(`VACUUM INTO '${targetPath.replace(/'/g, "''")}'`);
  logAudit(req.user.id, 'DB_BACKUP', 'system', null, `Created backup ${filename}`);
  res.status(201).json({ filename, message: `Backup ${filename} created.` });
});

// 5. Download a Backup File
router.get('/backups/:filename', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const safeName = path.basename(req.params.filename);
  const filePath = path.join(backupsDir, safeName);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Backup file not found.' });
  }
  logAudit(req.user.id, 'DB_BACKUP_DOWNLOAD', 'system', null, `Downloaded ${safeName}`);
  res.download(filePath, safeName);
});

// 6. Stage Database Recovery from Server Backup or Uploaded .db File
router.post('/restore-server', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const safeName = path.basename(req.body.filename || '');
  const srcPath = path.join(backupsDir, safeName);
  if (!safeName || !fs.existsSync(srcPath)) {
    return res.status(404).json({ error: 'Selected backup file not found.' });
  }
  fs.copyFileSync(srcPath, path.join(dbDir, 'pending_restore.db'));
  logAudit(req.user.id, 'DB_RESTORE_STAGED', 'system', null, `Staged restore from ${safeName}`);
  res.json({
    message: `Recovery from ${safeName} staged. Please restart the backend server once to apply it.`,
  });
});

router.post(
  '/restore-upload',
  authenticateToken,
  authorizeRoles('admin'),
  express.raw({ type: 'application/octet-stream', limit: '50mb' }),
  (req, res) => {
    const buf = req.body;
    const magic = Buffer.from('SQLite format 3\0');
    if (!Buffer.isBuffer(buf) || buf.length < 100 || !buf.subarray(0, 16).equals(magic)) {
      return res.status(400).json({ error: 'Invalid SQLite (.db) backup file.' });
    }
    fs.writeFileSync(path.join(dbDir, 'pending_restore.db'), buf);
    logAudit(req.user.id, 'DB_RESTORE_UPLOADED', 'system', null, 'Uploaded .db backup staged for restore');
    res.json({
      message: 'Uploaded backup validated & staged. Please restart the backend server once to apply it.',
    });
  }
);

module.exports = router;