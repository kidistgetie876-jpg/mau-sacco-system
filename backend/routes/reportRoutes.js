const express = require('express');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');
const { getSetting } = require('../utils/settingsHelper');

const router = express.Router();

router.get(
  '/ledger',
  authenticateToken,
  authorizeRoles('accountant', 'chairperson', 'auditor'),
  (req, res) => {
    const entries = db.prepare('SELECT * FROM financial_ledger ORDER BY id DESC').all();
    res.json(entries);
  }
);

router.post('/ledger', authenticateToken, authorizeRoles('accountant'), (req, res) => {
  const { entry_type, category, amount, description, bank_reference } = req.body;
  const numericAmount = Number(amount);
  const roundedAmount = Number(numericAmount.toFixed(2));
  const normalizedCategory = typeof category === 'string' ? category.trim() : '';
  if (
    !['income', 'expense'].includes(entry_type) ||
    !normalizedCategory ||
    !Number.isFinite(numericAmount) ||
    numericAmount <= 0 ||
    roundedAmount <= 0
  ) {
    return res.status(400).json({ error: 'entry_type, category, and amount are required.' });
  }

  db.exec('BEGIN');
  try {
    const result = db
      .prepare(`
        INSERT INTO financial_ledger (entry_type, category, amount, description, bank_reference, recorded_by)
        VALUES (?, ?, ?, ?, ?, ?)
      `)
      .run(
        entry_type,
        normalizedCategory,
        roundedAmount,
        typeof description === 'string' && description.trim() ? description.trim() : null,
        typeof bank_reference === 'string' && bank_reference.trim() ? bank_reference.trim() : null,
        req.user.id
      );

    const newId = Number(result.lastInsertRowid);
    logAudit(req.user.id, 'LEDGER_ENTRY', 'financial_ledger', newId, `${entry_type}: ${numericAmount}`);
    db.exec('COMMIT');
    res.status(201).json({ id: newId, message: 'Ledger entry recorded.' });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

router.get('/audit-logs', authenticateToken, authorizeRoles('auditor', 'chairperson'), (req, res) => {
  const logs = db
    .prepare(`
      SELECT a.*, u.username, u.role
      FROM audit_logs a
      LEFT JOIN users u ON a.user_id = u.id
      ORDER BY a.id DESC
      LIMIT 200
    `)
    .all();
  res.json(logs);
});

router.get(
  '/audit-findings',
  authenticateToken,
  authorizeRoles('auditor', 'chairperson', 'accountant', 'loan_committee'),
  (req, res) => {
    const findings = db
      .prepare(`
        SELECT f.*, u1.full_name AS created_by_name, u2.full_name AS resolved_by_name
        FROM audit_findings f
        LEFT JOIN users u1 ON f.created_by = u1.id
        LEFT JOIN users u2 ON f.resolved_by = u2.id
        ORDER BY f.status ASC, f.id DESC
      `)
      .all();
    res.json(findings);
  }
);

router.post('/audit-findings', authenticateToken, authorizeRoles('auditor'), (req, res) => {
  const { title, severity, target_type, description } = req.body;
  if (!title || !description) {
    return res.status(400).json({ error: 'Title and description are required.' });
  }

  const result = db
    .prepare(`
      INSERT INTO audit_findings (title, severity, target_type, description, created_by)
      VALUES (?, ?, ?, ?, ?)
    `)
    .run(title.trim(), severity || 'warning', target_type || 'general', description.trim(), req.user.id);

  const id = Number(result.lastInsertRowid);
  logAudit(req.user.id, 'CREATE_AUDIT_FINDING', 'audit_findings', id, `${severity || 'warning'}: ${title}`);
  res.status(201).json({ id, message: 'Audit finding submitted.' });
});

router.patch(
  '/audit-findings/:id/resolve',
  authenticateToken,
  authorizeRoles('auditor', 'chairperson'),
  (req, res) => {
    const id = Number(req.params.id);
    db.prepare(`
      UPDATE audit_findings
      SET status = 'resolved', resolved_by = ?, resolved_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(req.user.id, id);
    logAudit(req.user.id, 'RESOLVE_AUDIT_FINDING', 'audit_findings', id, 'Marked as resolved');
    res.json({ message: 'Audit finding marked as resolved.' });
  }
);

router.get(
  '/audit-reconciliation',
  authenticateToken,
  authorizeRoles('auditor', 'chairperson', 'accountant'),
  (req, res) => {
    const memReg = db.prepare('SELECT COALESCE(SUM(regular_saving_balance), 0) AS total FROM members').get().total;
    const pbReg = db
      .prepare(`
        SELECT COALESCE(SUM(CASE WHEN tx_type = 'withdrawal' THEN -amount ELSE amount END), 0) AS total
        FROM passbook_transactions WHERE account_type = 'regular_saving'
      `)
      .get().total;

    const memShares = db.prepare('SELECT COALESCE(SUM(share_balance), 0) AS total FROM members').get().total;
    const pbShares = db
      .prepare(`
        SELECT COALESCE(SUM(CASE WHEN tx_type = 'withdrawal' THEN -amount ELSE amount END), 0) AS total
        FROM passbook_transactions WHERE account_type = 'share'
      `)
      .get().total;

    const loansMissingGuarantor = db
      .prepare(`
        SELECT l.loan_code, m.full_name, l.extra_guaranteed_amount
        FROM loans l
        JOIN members m ON l.member_id = m.id
        LEFT JOIN loan_guarantors lg ON l.id = lg.loan_id
        WHERE l.extra_guaranteed_amount > 0 AND l.collateral_type = 'guarantor' AND l.status != 'rejected'
        GROUP BY l.id
        HAVING COUNT(lg.id) = 0
      `)
      .all();

    const unactionedWarnings = db
      .prepare("SELECT member_code, full_name, warning_count FROM members WHERE warning_count >= 3 AND status = 'active'")
      .all();

    const ledgerTotals = db
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN entry_type = 'income' THEN amount ELSE 0 END), 0) AS total_income,
          COALESCE(SUM(CASE WHEN entry_type = 'expense' THEN amount ELSE 0 END), 0) AS total_expense
        FROM financial_ledger
      `)
      .get();

    logAudit(req.user.id, 'RUN_RECONCILIATION', 'system', null, 'Auditor ran automated reconciliation check');

    res.json({
      regular_saving_match: Math.abs(memReg - pbReg) < 0.01,
      member_regular_total: memReg,
      passbook_regular_total: pbReg,
      share_match: Math.abs(memShares - pbShares) < 0.01,
      member_share_total: memShares,
      passbook_share_total: pbShares,
      loans_missing_guarantor: loansMissingGuarantor,
      unactioned_3strike_members: unactionedWarnings,
      ledger_income: ledgerTotals.total_income,
      ledger_expense: ledgerTotals.total_expense,
      checked_at: new Date().toISOString(),
    });
  }
);

router.get(
  '/dividends',
  authenticateToken,
  authorizeRoles('accountant', 'chairperson', 'auditor'),
  (req, res) => {
    const rows = db
      .prepare(`
        SELECT d.*, m.member_code, m.full_name
        FROM dividend_distributions d
        JOIN members m ON d.member_id = m.id
        ORDER BY d.id DESC
      `)
      .all();
    res.json(rows);
  }
);

router.post(
  '/dividends/distribute',
  authenticateToken,
  authorizeRoles('accountant', 'chairperson'),
  (req, res) => {
    const { fiscal_year, total_profit_pool } = req.body;
    const fiscalYear = typeof fiscal_year === 'string' ? fiscal_year.trim() : '';
    const poolAmount = Number(total_profit_pool);
    if (!fiscalYear || !Number.isFinite(poolAmount) || poolAmount <= 0) {
      return res.status(400).json({ error: 'Fiscal year and positive profit pool amount are required.' });
    }
    const poolCents = Math.round(poolAmount * 100);
    if (poolCents <= 0) {
      return res.status(400).json({ error: 'Dividend pool must be at least 0.01 ETB.' });
    }
    const pool = poolCents / 100;

    db.exec('BEGIN IMMEDIATE');
    try {
      const exists = db
        .prepare('SELECT id FROM dividend_distributions WHERE fiscal_year = ? LIMIT 1')
        .get(fiscalYear);
      if (exists) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: `Dividend for ${fiscalYear} has already been distributed.` });
      }

      const eligibleMembers = db
        .prepare("SELECT * FROM members WHERE status = 'active' AND share_count > 0")
        .all();
      if (eligibleMembers.length === 0) {
        db.exec('ROLLBACK');
        return res.status(400).json({ error: 'No active shareholders found for dividend distribution.' });
      }

      const totalShares = eligibleMembers.reduce((sum, member) => sum + member.share_count, 0);
      const allocations = eligibleMembers.map((member) => {
        const weight = member.share_count / totalShares;
        const exactCents = poolCents * weight;
        const baseCents = Math.floor(exactCents);
        return { member, weight, cents: baseCents, remainder: exactCents - baseCents };
      });
      const remainingCents = poolCents - allocations.reduce((sum, allocation) => sum + allocation.cents, 0);
      const remainderOrder = [...allocations].sort(
        (a, b) => b.remainder - a.remainder || a.member.id - b.member.id
      );
      for (let i = 0; i < remainingCents; i += 1) {
        remainderOrder[i].cents += 1;
      }

      for (const allocation of allocations) {
        const { member: m, weight } = allocation;
        const payout = allocation.cents / 100;
        if (payout <= 0) continue;

        const newRegBal = Number((m.regular_saving_balance + payout).toFixed(2));
        db.prepare('UPDATE members SET regular_saving_balance = ? WHERE id = ?').run(newRegBal, m.id);

        db.prepare(`
          INSERT INTO passbook_transactions (
            member_id, account_type, tx_type, amount, balance_after,
            payment_method, payroll_period, remarks, recorded_by
          ) VALUES (?, 'regular_saving', 'dividend', ?, ?, 'system', ?, ?, ?)
        `).run(m.id, payout, newRegBal, fiscalYear, `Annual dividend (${fiscalYear})`, req.user.id);

        db.prepare(`
          INSERT INTO dividend_distributions (
            fiscal_year, total_profit_pool, member_id, share_weight, dividend_amount, distributed_by
          ) VALUES (?, ?, ?, ?, ?, ?)
        `).run(fiscalYear, pool, m.id, Number((weight * 100).toFixed(2)), payout, req.user.id);
      }

      db.prepare(`
        INSERT INTO financial_ledger (entry_type, category, amount, description, recorded_by)
        VALUES ('expense', 'dividend_payout', ?, ?, ?)
      `).run(pool, `Annual profit dividend distribution (${fiscalYear})`, req.user.id);

      logAudit(req.user.id, 'DISTRIBUTE_DIVIDEND', 'dividend_distributions', null, `${fiscalYear}: ${pool} ETB`);
      db.exec('COMMIT');
      res.status(201).json({
        message: `Distributed ${pool.toLocaleString()} ETB dividend across ${allocations.filter((allocation) => allocation.cents > 0).length} members.`,
      });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err.message });
    }
  }
);

router.get(
  '/reports/summary',
  authenticateToken,
  authorizeRoles('chairperson', 'accountant', 'auditor'),
  (req, res) => {
    const memberStats = db
      .prepare(`
        SELECT
          COUNT(*) AS total_members,
          COALESCE(SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END), 0) AS active_members,
          COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_members,
          COALESCE(SUM(CASE WHEN status = 'dismissed' THEN 1 ELSE 0 END), 0) AS dismissed_members,
          COALESCE(SUM(CASE WHEN status = 'resigned' THEN 1 ELSE 0 END), 0) AS resigned_members,
          COALESCE(SUM(CASE WHEN staff_category = 'academic' THEN 1 ELSE 0 END), 0) AS academic_members,
          COALESCE(SUM(CASE WHEN staff_category = 'admin' THEN 1 ELSE 0 END), 0) AS admin_members,
          COALESCE(SUM(regular_saving_balance), 0) AS total_regular_saving,
          COALESCE(SUM(non_regular_saving_balance), 0) AS total_non_regular_saving,
          COALESCE(SUM(share_balance), 0) AS total_share_capital,
          COALESCE(SUM(share_count), 0) AS total_shares_count
        FROM members
      `)
      .get();
    memberStats.total_share_capital = Number(
      (memberStats.total_shares_count * getSetting('share_unit_price', 100)).toFixed(2)
    );

    const loanStats = db
      .prepare(`
        SELECT
          COUNT(*) AS total_loans,
          COALESCE(SUM(CASE WHEN status = 'pending_committee' THEN 1 ELSE 0 END), 0) AS pending_committee_loans,
          COALESCE(SUM(CASE WHEN status = 'committee_reviewed' THEN 1 ELSE 0 END), 0) AS pending_chairperson_loans,
          COALESCE(SUM(CASE WHEN status IN ('approved', 'disbursed', 'completed') THEN 1 ELSE 0 END), 0) AS approved_loans,
          COALESCE(SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END), 0) AS awaiting_disbursement,
          COALESCE(SUM(CASE WHEN status = 'disbursed' THEN 1 ELSE 0 END), 0) AS active_disbursed_loans,
          COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0) AS completed_loans,
          COALESCE(SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END), 0) AS rejected_loans,
          COALESCE(SUM(CASE WHEN disbursed_at IS NOT NULL THEN COALESCE(approved_amount, requested_amount) ELSE 0 END), 0) AS total_disbursed_amount,
          COALESCE(SUM(CASE WHEN status = 'disbursed' THEN remaining_balance ELSE 0 END), 0) AS total_outstanding_balance
        FROM loans
      `)
      .get();

    const repaymentStats = db
      .prepare(`
        SELECT
          COUNT(*) AS paid_installments,
          COALESCE(SUM(principal_amount), 0) AS total_repaid_principal,
          COALESCE(SUM(interest_amount), 0) AS total_repaid_interest,
          COALESCE(SUM(total_payment), 0) AS total_repaid_amount
        FROM loan_schedule WHERE is_paid = 1
      `)
      .get();

    const ledgerStats = db
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN entry_type = 'income' THEN amount ELSE 0 END), 0) AS total_income,
          COALESCE(SUM(CASE WHEN entry_type = 'expense' THEN amount ELSE 0 END), 0) AS total_expense
        FROM financial_ledger
      `)
      .get();

    const totalDividends = db
      .prepare('SELECT COALESCE(SUM(dividend_amount), 0) AS total FROM dividend_distributions')
      .get().total;

    res.json({
      members: memberStats,
      loans: loanStats,
      repayments: repaymentStats,
      ledger: {
        ...ledgerStats,
        net_balance: Number((ledgerStats.total_income - ledgerStats.total_expense).toFixed(2)),
        total_dividends_paid: totalDividends,
      },
    });
  }
);

module.exports = router;