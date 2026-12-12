const express = require('express');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');
const { getSetting, getIntegerSetting } = require('../utils/settingsHelper');
const { logSystemEvent } = require('../utils/systemLogger');

const router = express.Router();

function parseDateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value
    ? null
    : parsed;
}

function daysBetweenDates(startDate, endDate) {
  return Math.round((endDate.getTime() - startDate.getTime()) / 86400000);
}

function getTreasurySummary() {
  const totals = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN entry_type = 'income' THEN amount ELSE 0 END), 0) AS total_income,
      COALESCE(SUM(CASE WHEN entry_type = 'expense' THEN amount ELSE 0 END), 0) AS total_expense
    FROM financial_ledger
    WHERE affects_treasury = 1
  `).get();
  const establishmentCapitalEntries = db.prepare(`
    SELECT id, entry_date, amount, bank_reference, description, category
    FROM financial_ledger
    WHERE entry_type = 'income'
      AND category = 'Establishment / Seed Capital'
      AND affects_treasury = 1
    ORDER BY entry_date DESC, id DESC
  `).all();
  return {
    total_income: Number(totals.total_income),
    total_expense: Number(totals.total_expense),
    net_balance: Number((totals.total_income - totals.total_expense).toFixed(2)),
    establishment_capital_total: Number(
      establishmentCapitalEntries.reduce((sum, entry) => sum + Number(entry.amount), 0).toFixed(2)
    ),
    establishment_capital_entries: establishmentCapitalEntries,
  };
}

router.get(
  '/ledger',
  authenticateToken,
  authorizeRoles('accountant', 'chairperson', 'auditor'),
  (req, res) => {
    const entries = db.prepare('SELECT * FROM financial_ledger ORDER BY id DESC').all();
    res.json(entries);
  }
);

router.get(
  ['/treasury-summary', '/reports/treasury-summary'],
  authenticateToken,
  authorizeRoles('finance', 'accountant', 'chairperson', 'auditor'),
  (req, res) => {
    res.json(getTreasurySummary());
  }
);

router.post('/ledger/establishment-capital', authenticateToken, authorizeRoles('finance'), (req, res) => {
  const { amount, entry_date, bank_reference, description } = req.body;
  const numericAmount = Number(amount);
  const roundedAmount = Number(numericAmount.toFixed(2));
  const parsedDate = parseDateOnly(entry_date);
  const normalizedReference = typeof bank_reference === 'string' ? bank_reference.trim() : '';
  const normalizedDescription = typeof description === 'string' ? description.trim() : '';

  if (
    !Number.isFinite(numericAmount) ||
    numericAmount <= 0 ||
    roundedAmount <= 0 ||
    !parsedDate ||
    !normalizedReference ||
    !normalizedDescription
  ) {
    return res.status(400).json({
      error: 'A positive amount, valid entry date, reference/voucher number, and source note are required.',
    });
  }

  const officialBankAccount = db.prepare(`
    SELECT
      (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_name') AS bank_name,
      (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_account_number') AS account_number,
      (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_account_name') AS account_name
  `).get();
  if (
    !officialBankAccount ||
    !officialBankAccount.bank_name?.trim() ||
    !officialBankAccount.account_number?.trim() ||
    !officialBankAccount.account_name?.trim()
  ) {
    return res.status(503).json({ error: 'The official SACCO deposit account is not fully configured.' });
  }
  const ledgerDescription = `${normalizedDescription}; Official deposit destination: ${officialBankAccount.account_name} / ${officialBankAccount.bank_name} / Account ${officialBankAccount.account_number}`;

  db.exec('BEGIN');
  try {
    const result = db.prepare(`
      INSERT INTO financial_ledger (
        entry_type, category, amount, description, bank_reference,
        affects_treasury, member_id, recorded_by, entry_date
      )
      VALUES ('income', 'Establishment / Seed Capital', ?, ?, ?, 1, NULL, ?, ?)
    `).run(
      roundedAmount,
      ledgerDescription,
      normalizedReference,
      req.user.id,
      parsedDate.toISOString().slice(0, 10)
    );

    const newId = Number(result.lastInsertRowid);
    logAudit(
      req.user.id,
      'ESTABLISHMENT_CAPITAL_ENTRY',
      'financial_ledger',
      newId,
      `${roundedAmount} ETB; reference ${normalizedReference}`
    );
    const treasurySummary = getTreasurySummary();
    db.exec('COMMIT');
    res.status(201).json({
      id: newId,
      message: 'Establishment / seed capital recorded in the cooperative treasury.',
      treasury_summary: treasurySummary,
    });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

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

router.get('/audit-logs', authenticateToken, authorizeRoles('auditor', 'chairperson', 'accountant', 'admin'), (req, res) => {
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

router.delete(
  '/audit-logs/clear',
  authenticateToken,
  authorizeRoles('admin', 'auditor'),
  (req, res) => {
    try {
      const clearAuditLogs = db.transaction(() => {
        const result = db.prepare('DELETE FROM audit_logs').run();
        logSystemEvent(
          db,
          req.user.id,
          'AUDIT_LOGS_CLEARED',
          `Deleted ${result.changes} audit log entries.`
        );
        return Number(result.changes);
      });
      const deletedCount = clearAuditLogs();
      res.json({ deleted_count: deletedCount, message: 'Audit logs cleared.' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

router.delete(
  '/audit-logs/:id',
  authenticateToken,
  authorizeRoles('admin', 'auditor'),
  (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'A valid audit log ID is required.' });
    }

    try {
      const deleteAuditLog = db.transaction(() => {
        const log = db.prepare('SELECT id FROM audit_logs WHERE id = ?').get(id);
        if (!log) return false;

        db.prepare('DELETE FROM audit_logs WHERE id = ?').run(id);
        logSystemEvent(db, req.user.id, 'AUDIT_LOG_DELETED', `Deleted audit log ${id}.`);
        return true;
      });
      if (!deleteAuditLog()) {
        return res.status(404).json({ error: 'Audit log not found.' });
      }
      res.json({ message: 'Audit log deleted.' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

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
        WHERE affects_treasury = 1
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
    const { fiscal_year, total_profit_pool, period_start, period_end } = req.body;
    const fiscalYear = typeof fiscal_year === 'string' ? fiscal_year.trim() : '';
    const poolAmount = Number(total_profit_pool);
    const maxDividendPeriodDays = getIntegerSetting('max_dividend_period_days');
    const dividendTaxRate = getSetting('dividend_tax_rate');
    const startDate = parseDateOnly(period_start);
    const endDate = parseDateOnly(period_end);
    if (!fiscalYear || !Number.isFinite(poolAmount) || poolAmount <= 0 || !startDate || !endDate) {
      return res.status(400).json({
        error: 'Fiscal year, valid period_start and period_end dates, and a positive profit pool amount are required.',
      });
    }
    const periodDays = daysBetweenDates(startDate, endDate);
    if (periodDays <= 0 || periodDays > maxDividendPeriodDays) {
      return res.status(400).json({
        error: `The dividend period must be between 1 and ${maxDividendPeriodDays} days.`,
      });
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
        .prepare("SELECT * FROM members WHERE status = 'active'")
        .all();
      if (eligibleMembers.length === 0) {
        db.exec('ROLLBACK');
        return res.status(400).json({ error: 'No active shareholders found for dividend distribution.' });
      }

      const shareTransactions = db.prepare(`
        SELECT member_id, tx_type, amount, date(tx_date) AS transaction_day
        FROM passbook_transactions
        WHERE account_type = 'share' AND date(tx_date) >= ? AND date(tx_date) < ?
        ORDER BY date(tx_date), id
      `).all(period_start, period_end);
      const transactionsByMember = new Map();
      for (const transaction of shareTransactions) {
        const transactions = transactionsByMember.get(transaction.member_id) || [];
        transactions.push(transaction);
        transactionsByMember.set(transaction.member_id, transactions);
      }

      const allocations = eligibleMembers.map((member) => {
        const postPeriodTransactions = db.prepare(`
          SELECT tx_type, amount, share_qty, date(tx_date) AS transaction_day
          FROM passbook_transactions
          WHERE member_id = ? AND account_type = 'share' AND date(tx_date) >= ?
        `).all(member.id, period_start);
        const balanceAtStart = Number(member.share_balance) - postPeriodTransactions.reduce(
          (sum, transaction) => sum + (
            transaction.tx_type === 'withdrawal' ? -Number(transaction.amount) : Number(transaction.amount)
          ),
          0
        );
        const periodEndShareCount = Number(member.share_count) - postPeriodTransactions
          .filter((transaction) => transaction.transaction_day >= period_end)
          .reduce(
            (sum, transaction) => sum + (
              transaction.tx_type === 'withdrawal'
                ? -Number(transaction.share_qty)
                : Number(transaction.share_qty)
            ),
            0
          );
        const dayChanges = new Map();
        for (const transaction of transactionsByMember.get(member.id) || []) {
          const change = transaction.tx_type === 'withdrawal'
            ? -Number(transaction.amount)
            : Number(transaction.amount);
          dayChanges.set(
            transaction.transaction_day,
            (dayChanges.get(transaction.transaction_day) || 0) + change
          );
        }

        let balance = balanceAtStart;
        let shareDays = 0;
        let daysHeld = 0;
        for (let day = new Date(startDate); day < endDate; day.setUTCDate(day.getUTCDate() + 1)) {
          const dayString = day.toISOString().slice(0, 10);
          balance = Number((balance + (dayChanges.get(dayString) || 0)).toFixed(2));
          if (balance > 0) {
            shareDays += balance;
            daysHeld += 1;
          }
        }
        const memberEta = shareDays / 30;
        const shareAmount = daysHeld > 0 ? shareDays / daysHeld : 0;
        return {
          member,
          shareCount: Math.max(0, periodEndShareCount),
          shareAmount,
          daysHeld,
          memberEta,
          cents: 0,
          remainder: 0,
        };
      }).filter((allocation) => allocation.memberEta > 0);
      const totalEta = allocations.reduce((sum, allocation) => sum + allocation.memberEta, 0);
      if (totalEta <= 0) {
        db.exec('ROLLBACK');
        return res.status(400).json({ error: 'No eligible share balances were held during the dividend period.' });
      }
      for (const allocation of allocations) {
        const exactCents = poolCents * (allocation.memberEta / totalEta);
        allocation.cents = Math.floor(exactCents);
        allocation.remainder = exactCents - allocation.cents;
      }
      const remainingCents = poolCents - allocations.reduce((sum, allocation) => sum + allocation.cents, 0);
      const remainderOrder = [...allocations].sort(
        (a, b) => b.remainder - a.remainder || a.member.id - b.member.id
      );
      for (let i = 0; i < remainingCents; i += 1) {
        remainderOrder[i].cents += 1;
      }

      for (const allocation of allocations) {
        const { member: m, memberEta } = allocation;
        const grossDividend = allocation.cents / 100;
        const taxCents = Math.round(allocation.cents * (dividendTaxRate / 100));
        const dividendTax = taxCents / 100;
        const payout = (allocation.cents - taxCents) / 100;

        const newRegBal = Number((m.regular_saving_balance + payout).toFixed(2));
        if (payout > 0) {
          db.prepare('UPDATE members SET regular_saving_balance = ? WHERE id = ?').run(newRegBal, m.id);

          db.prepare(`
            INSERT INTO passbook_transactions (
              member_id, account_type, tx_type, amount, balance_after,
              payment_method, payroll_period, remarks, recorded_by
            ) VALUES (?, 'regular_saving', 'dividend', ?, ?, 'system', ?, ?, ?)
          `).run(m.id, payout, newRegBal, fiscalYear, `Annual dividend (${fiscalYear})`, req.user.id);
        }

        db.prepare(`
          INSERT INTO dividend_distributions (
            fiscal_year, period_start, period_end, total_profit_pool, member_id,
            share_count, share_amount, days_held, member_eta, total_eta, share_weight,
            gross_dividend, dividend_tax, dividend_amount, distributed_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          fiscalYear,
          period_start,
          period_end,
          pool,
          m.id,
          allocation.shareCount,
          Number(allocation.shareAmount.toFixed(2)),
          allocation.daysHeld,
          Number(memberEta.toFixed(6)),
          Number(totalEta.toFixed(6)),
          Number(memberEta.toFixed(6)),
          grossDividend,
          dividendTax,
          payout,
          req.user.id
        );
      }

      db.prepare(`
        INSERT INTO financial_ledger (entry_type, category, amount, description, recorded_by)
        VALUES ('expense', 'dividend_payout', ?, ?, ?)
      `).run(pool, `Annual profit dividend distribution (${fiscalYear})`, req.user.id);

      logAudit(req.user.id, 'DISTRIBUTE_DIVIDEND', 'dividend_distributions', null, `${fiscalYear}: ${pool} ETB`);
      db.exec('COMMIT');
      res.status(201).json({
        message: `Distributed ${pool.toLocaleString()} ETB gross dividend across ${allocations.filter((allocation) => allocation.memberEta > 0).length} members; ${dividendTaxRate}% tax withheld.`,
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
          COALESCE(SUM(CASE WHEN gender = 'Male' THEN 1 ELSE 0 END), 0) AS male_members,
          COALESCE(SUM(CASE WHEN gender = 'Female' THEN 1 ELSE 0 END), 0) AS female_members,
          COALESCE(SUM(CASE WHEN monthly_saving_type = 'regular_saving' AND monthly_regular_saving > 0 THEN 1 ELSE 0 END), 0) AS regular_savers,
          COALESCE(SUM(CASE WHEN monthly_saving_type = 'non_regular_saving' THEN 1 ELSE 0 END), 0) AS non_regular_savers,
          COALESCE(SUM(CASE WHEN interest_preference = 'conventional' THEN 1 ELSE 0 END), 0) AS conventional_members,
          COALESCE(SUM(CASE WHEN interest_preference = 'interest_free' THEN 1 ELSE 0 END), 0) AS interest_free_members,
          COALESCE(SUM(regular_saving_balance), 0) AS total_regular_saving,
          COALESCE(SUM(non_regular_saving_balance), 0) AS total_non_regular_saving,
          COALESCE(SUM(share_balance), 0) AS total_share_capital,
          COALESCE(SUM(share_count), 0) AS total_shares_count
        FROM members
      `)
      .get();
    memberStats.total_share_capital = Number(
      (memberStats.total_shares_count * getSetting('share_unit_price')).toFixed(2)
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

    const ledgerStats = getTreasurySummary();

    const dividendTotals = db.prepare(`
      SELECT
        COALESCE(SUM(dividend_amount), 0) AS net_paid,
        COALESCE(SUM(gross_dividend), 0) AS gross_distributed,
        COALESCE(SUM(dividend_tax), 0) AS tax_withheld
      FROM dividend_distributions
    `).get();

    res.json({
      members: memberStats,
      loans: loanStats,
      repayments: repaymentStats,
      ledger: {
        ...ledgerStats,
        total_dividends_paid: dividendTotals.net_paid,
        total_gross_dividends: dividendTotals.gross_distributed,
        dividend_tax_withheld: dividendTotals.tax_withheld,
      },
    });
  }
);

module.exports = router;