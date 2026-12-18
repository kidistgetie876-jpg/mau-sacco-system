const express = require('express');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles } = require('../middleware/auth');
const { getSetting } = require('../utils/settingsHelper');
const { sqlTimestampOrder } = require('../utils/sqlTimestampOrder');

const router = express.Router();

router.get('/dashboard', authenticateToken, authorizeRoles('accountant'), (req, res) => {
  const savings = db.prepare(`
    SELECT
      COALESCE(SUM(regular_saving_balance + non_regular_saving_balance), 0) AS total_savings,
      COALESCE(SUM(share_count), 0) AS total_share_count
    FROM members
  `).get();
  const shareUnitPrice = getSetting('share_unit_price');
  const loans = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN disbursed_at IS NOT NULL
        THEN COALESCE(NULLIF(principal_amount, 0), approved_amount, requested_amount)
        ELSE 0 END), 0) AS total_disbursed,
      COALESCE(SUM(CASE WHEN status = 'disbursed' THEN remaining_balance ELSE 0 END), 0) AS outstanding_balance
    FROM loans
  `).get();
  const repayments = db.prepare(`
    SELECT
      COALESCE((SELECT SUM(total_payment) FROM loan_schedule WHERE is_paid = 1), 0) +
      COALESCE((SELECT SUM(amount) FROM loan_repayment_records
        WHERE transfer_status = 'transferred' AND loan_schedule_id IS NULL), 0) AS total_repaid
  `).get();
  const pending = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM members WHERE status = 'pending') +
      (SELECT COUNT(*) FROM loans WHERE status IN ('pending_committee', 'committee_reviewed', 'approved'))
      AS pending_transactions
  `).get();

  res.json({
    total_savings: Number(savings.total_savings),
    total_share_count: Number(savings.total_share_count),
    share_unit_price: shareUnitPrice,
    total_share_capital: Number((savings.total_share_count * shareUnitPrice).toFixed(2)),
    total_loan_disbursed: Number(loans.total_disbursed),
    total_loan_repaid: Number(repayments.total_repaid),
    outstanding_loan_balance: Number(loans.outstanding_balance),
    pending_transactions: Number(pending.pending_transactions),
  });
});

router.get(
  '/daily-transactions',
  authenticateToken,
  authorizeRoles('accountant', 'chairperson', 'auditor', 'admin'),
  (req, res) => {
    const date = req.query.date == null || String(req.query.date).trim() === ''
      ? null
      : String(req.query.date).trim();
    const parsedDate = date ? new Date(`${date}T00:00:00.000Z`) : null;
    if (date && (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== date
    )) {
      return res.status(400).json({ error: 'date must be a valid YYYY-MM-DD date.' });
    }

    const transactions = db.prepare(`
      WITH all_transactions AS (
      SELECT p.id AS id, p.tx_date AS transaction_date, 'passbook' AS source,
        account_type AS category, tx_type AS transaction_type, amount,
        reference_no AS reference, remarks AS description, m.full_name, m.member_code
      FROM passbook_transactions p
      JOIN members m ON m.id = p.member_id
      UNION ALL
      SELECT f.id, f.entry_date AS transaction_date, 'ledger' AS source,
        f.category, f.entry_type AS transaction_type, f.amount,
        f.bank_reference AS reference, f.description, m.full_name, m.member_code
      FROM financial_ledger f
      LEFT JOIN members m ON m.id = f.member_id
      WHERE NOT (
        f.loan_schedule_id IS NULL
        AND lower(f.category) IN ('loan_interest', 'service_charge')
        AND lower(COALESCE(f.description, '')) LIKE 'payroll % - % #%'
      )
      UNION ALL
      SELECT l.id, l.disbursed_at AS transaction_date, 'loan_disbursement' AS source,
        'loan_principal' AS category, 'disbursement' AS transaction_type,
        COALESCE(NULLIF(l.principal_amount, 0), l.approved_amount, l.requested_amount) AS amount,
        l.disbursement_ref AS reference,
        'Loan ' || l.loan_code AS description, m.full_name, m.member_code
      FROM loans l
      JOIN members m ON m.id = l.member_id
      WHERE l.disbursed_at IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM financial_ledger f
          WHERE f.loan_id = l.id AND f.category = 'loan_principal'
        )
      UNION ALL
      SELECT s.id, s.paid_at AS transaction_date, 'loan_repayment' AS source,
        'loan_installment' AS category, 'repayment' AS transaction_type, s.total_payment AS amount,
        s.payment_reference AS reference,
        'Loan ' || l.loan_code || ' installment #' || s.installment_no AS description,
        m.full_name, m.member_code
      FROM loan_schedule s
      JOIN loans l ON l.id = s.loan_id
      JOIN members m ON m.id = l.member_id
      WHERE s.is_paid = 1
        AND EXISTS (
          SELECT 1 FROM loan_repayment_records r
          WHERE r.loan_schedule_id = s.id AND r.transfer_status = 'transferred'
        )
        AND NOT EXISTS (
          SELECT 1 FROM financial_ledger f
          WHERE f.loan_schedule_id = s.id AND f.category = 'loan_installment'
        )
      )
      SELECT * FROM all_transactions
      WHERE ? IS NULL OR date(transaction_date) = ?
      ORDER BY ${sqlTimestampOrder('transaction_date')} DESC, id DESC, source ASC
    `).all(date, date);

    res.json(transactions);
  }
);

module.exports = router;
