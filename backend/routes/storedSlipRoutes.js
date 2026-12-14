const express = require('express');
const fs = require('node:fs/promises');
const path = require('node:path');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');

const router = express.Router();
const STORE_SLIP_ROLES = ['member', 'finance', 'accountant', 'chairperson'];
const bankSlipDocumentDirectory = path.join(__dirname, '..', 'uploads', 'bank-slips');

function getArchiveScope(req) {
  if (req.user.role === 'member') {
    const member = db.prepare('SELECT id FROM members WHERE user_id = ?').get(req.user.id);
    return member
      ? { sql: 's.member_id = ?', params: [Number(member.id)] }
      : null;
  }
  if (req.user.role === 'finance') {
    return {
      sql: "(s.source_type = 'payroll_deposit_proof' OR (s.source_type = 'official_receipt' AND s.payroll_batch_id IS NOT NULL))",
      params: [],
    };
  }
  return { sql: '1 = 1', params: [] };
}

function getScopedRecord(req, archiveId, scope) {
  return db.prepare(`
    SELECT s.*
    FROM stored_slips s
    WHERE s.id = ? AND ${scope.sql}
      AND NOT EXISTS (
        SELECT 1 FROM stored_slip_dismissals d
        WHERE d.stored_slip_id = s.id AND d.user_id = ?
      )
  `).get(archiveId, ...scope.params, req.user.id);
}

router.get(
  '/periods',
  authenticateToken,
  authorizeRoles(...STORE_SLIP_ROLES),
  (req, res) => {
    const scope = getArchiveScope(req);
    if (!scope) return res.status(404).json({ error: 'Member account not found.' });

    const periods = db.prepare(`
      SELECT s.archive_year AS year, s.archive_month AS month, COUNT(*) AS count
      FROM stored_slips s
      WHERE ${scope.sql}
        AND NOT EXISTS (
          SELECT 1 FROM stored_slip_dismissals d
          WHERE d.stored_slip_id = s.id AND d.user_id = ?
        )
      GROUP BY s.archive_year, s.archive_month
      ORDER BY s.archive_year DESC, s.archive_month DESC
    `).all(...scope.params, req.user.id);
    const years = [...new Set(periods.map((period) => Number(period.year)))];
    res.set('Cache-Control', 'private, no-store');
    res.json({ years, periods });
  }
);

router.get(
  '/',
  authenticateToken,
  authorizeRoles(...STORE_SLIP_ROLES),
  (req, res) => {
    const year = Number(req.query.year);
    const month = Number(req.query.month);
    if (
      !Number.isSafeInteger(year) || year < 1 || year > 9999 ||
      !Number.isSafeInteger(month) || month < 1 || month > 12
    ) {
      return res.status(400).json({ error: 'Select a valid archive year and month.' });
    }

    const scope = getArchiveScope(req);
    if (!scope) return res.status(404).json({ error: 'Member account not found.' });
    const slips = db.prepare(`
      SELECT s.*,
        batch.deduction_type AS payroll_deduction_type,
        batch.deposit_date AS payroll_deposit_date,
        submitter.full_name AS payroll_submitted_by_name,
        reviewer.full_name AS payroll_verified_by_name,
        COALESCE(s.account_type, receipt_transaction.account_type, source_bank_slip.account_type,
          CASE WHEN batch.deduction_type IN ('saving', 'both') THEN 'regular_saving' END
        ) AS resolved_account_type,
        COALESCE(s.transaction_type, receipt_transaction.tx_type, source_bank_slip.transaction_type,
          CASE WHEN receipt_voucher.voucher_type = 'payment' THEN 'withdrawal'
            WHEN s.source_type = 'payroll_deposit_proof'
              OR receipt_voucher.voucher_type = 'receipt'
              OR s.source_type = 'verified_bank_slip'
            THEN 'deposit' END
        ) AS resolved_transaction_type,
        CASE
          WHEN s.source_type = 'payroll_deposit_proof' THEN 'payroll_slip'
          WHEN s.source_type = 'official_receipt' THEN 'official_receipt'
          WHEN s.source_type = 'verified_bank_slip' THEN 'bank_slip'
          ELSE 'stored_document'
        END AS document_type
      FROM stored_slips s
      LEFT JOIN payroll_approval_batches batch ON batch.id = s.payroll_batch_id
      LEFT JOIN users submitter ON submitter.id = batch.submitted_by
      LEFT JOIN users reviewer ON reviewer.id = batch.reviewed_by
      LEFT JOIN financial_vouchers receipt_voucher
        ON s.source_type = 'official_receipt' AND receipt_voucher.id = s.source_id
      LEFT JOIN passbook_transactions receipt_transaction
        ON receipt_transaction.id = receipt_voucher.passbook_transaction_id
      LEFT JOIN bank_slips source_bank_slip
        ON s.source_type = 'verified_bank_slip' AND source_bank_slip.id = s.source_id
      WHERE ${scope.sql}
        AND s.archive_year = ? AND s.archive_month = ?
        AND NOT EXISTS (
          SELECT 1 FROM stored_slip_dismissals d
          WHERE d.stored_slip_id = s.id AND d.user_id = ?
        )
      ORDER BY COALESCE(s.issued_at, s.verified_at, s.created_at) DESC, s.id DESC
    `).all(...scope.params, year, month, req.user.id);
    res.set('Cache-Control', 'private, no-store');
    res.json(slips);
  }
);

router.get(
  '/:archiveId/document',
  authenticateToken,
  authorizeRoles(...STORE_SLIP_ROLES),
  async (req, res) => {
    const archiveId = Number(req.params.archiveId);
    if (!Number.isSafeInteger(archiveId) || archiveId <= 0) {
      return res.status(400).json({ error: 'A valid stored slip ID is required.' });
    }
    const scope = getArchiveScope(req);
    if (!scope) return res.status(404).json({ error: 'Member account not found.' });
    const storedSlip = getScopedRecord(req, archiveId, scope);
    if (!storedSlip?.bank_document_filename) {
      return res.status(404).json({ error: 'Stored bank document not found.' });
    }

    const filename = path.basename(storedSlip.bank_document_filename);
    if (filename !== storedSlip.bank_document_filename) {
      return res.status(404).json({ error: 'Stored bank document not found.' });
    }
    try {
      const file = await fs.readFile(path.join(bankSlipDocumentDirectory, filename));
      res.set({
        'Cache-Control': 'private, no-store',
        'Content-Disposition': 'inline',
        'Content-Type': storedSlip.bank_document_mime_type || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
      });
      return res.send(file);
    } catch (error) {
      if (error.code === 'ENOENT') {
        return res.status(404).json({ error: 'Stored bank document is no longer available.' });
      }
      return res.status(500).json({ error: 'Could not load stored bank document.' });
    }
  }
);

router.delete(
  '/:archiveId',
  authenticateToken,
  authorizeRoles(...STORE_SLIP_ROLES),
  (req, res) => {
    const archiveId = Number(req.params.archiveId);
    if (!Number.isSafeInteger(archiveId) || archiveId <= 0) {
      return res.status(400).json({ error: 'A valid stored slip ID is required.' });
    }
    const scope = getArchiveScope(req);
    if (!scope) return res.status(404).json({ error: 'Member account not found.' });

    let transactionStarted = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      transactionStarted = true;
      const storedSlip = getScopedRecord(req, archiveId, scope);
      if (!storedSlip) {
        db.exec('ROLLBACK');
        transactionStarted = false;
        return res.status(404).json({ error: 'Stored slip not found or already hidden from your archive.' });
      }
      db.prepare(`
        INSERT INTO stored_slip_dismissals (stored_slip_id, user_id, deleted_by_name)
        VALUES (?, ?, ?)
      `).run(archiveId, req.user.id, req.user.full_name || null);
      logAudit(
        req.user.id,
        'STORE_SLIP_HIDDEN',
        'stored_slips',
        archiveId,
        `Hid ${storedSlip.source_type} ${storedSlip.document_number || storedSlip.source_id} from this user's archive; financial source records were retained.`
      );
      db.exec('COMMIT');
      transactionStarted = false;
      return res.json({
        message: 'Slip removed from your Store Slip view. The archived and financial records remain preserved.',
        id: archiveId,
      });
    } catch (error) {
      if (transactionStarted) db.exec('ROLLBACK');
      return res.status(500).json({ error: error.message });
    }
  }
);

module.exports = router;
