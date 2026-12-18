const express = require('express');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');
const { getSetting, getIntegerSetting } = require('../utils/settingsHelper');
const { logSystemEvent } = require('../utils/systemLogger');
const { buildSaccoLedgerResponse } = require('../utils/saccoLedger');
const { sqlTimestampOrder } = require('../utils/sqlTimestampOrder');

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

function getSaccoLedgerEvents() {
  const events = [];
  // Linked payroll totals and loan-interest fragments are expanded into their underlying cash movements.
  const financialEntries = db.prepare(`
    SELECT f.id, f.entry_type, f.category, f.amount, f.description,
      f.bank_reference, f.entry_date, m.full_name AS member_name,
      m.member_code,
      COALESCE(
        NULLIF(interest_run.interest_credited_date, '') || 'T00:00:00',
        f.entry_date
      ) AS transaction_at
    FROM financial_ledger f
    LEFT JOIN members m ON m.id = f.member_id
    LEFT JOIN saving_interest_runs interest_run
      ON lower(trim(f.category)) = 'interest'
      AND lower(trim(interest_run.payroll_period)) = lower(trim(
        substr(f.description, length('Monthly regular saving interest for ') + 1)
      ))
    WHERE f.affects_treasury = 1
      AND NOT (
        lower(trim(f.category)) = 'monthly payroll deduction'
        AND EXISTS (
          SELECT 1 FROM payroll_approval_batches batch
          WHERE batch.finance_ledger_entry_id = f.id
            AND batch.status = 'approved'
        )
      )
      AND NOT (
        lower(trim(f.category)) IN ('loan_interest', 'service_charge')
        AND f.loan_schedule_id IS NULL
        AND (
          lower(COALESCE(f.description, '')) LIKE 'loan % installment #%'
          OR lower(COALESCE(f.description, '')) LIKE 'payroll % - % #%'
        )
      )
      AND NOT EXISTS (
        SELECT 1 FROM non_regular_saving_deposits deposit
        WHERE deposit.ledger_entry_id = f.id
      )
    ORDER BY f.entry_date ASC, f.id ASC
  `).all();
  for (const entry of financialEntries) {
    const category = String(entry.category || '').trim().toLowerCase();
    const description = String(entry.description || '');
    const isSavingInterest =
      category === 'interest' &&
      description.toLowerCase().startsWith('monthly regular saving interest for ');
    let displayCategory = 'Other Income';
    if (['establishment / seed capital', 'seed / establishment capital'].includes(category)) {
      displayCategory = 'Seed / Establishment Capital';
    } else if (category === 'share_capital') {
      displayCategory = 'Share Deduction';
    } else if (isSavingInterest) {
      displayCategory = 'Saving Interest Paid';
    } else if (category === 'monthly payroll deduction') {
      displayCategory = 'Monthly Payroll Deduction';
    } else if (category.endsWith('_fee') || category === 'registration_fee') {
      displayCategory = 'Expense / Fee';
    } else if (entry.entry_type === 'expense') {
      displayCategory = 'Expense / Fee';
    } else if (['loan_installment', 'loan_interest', 'service_charge'].includes(category)) {
      displayCategory = 'Loan Repayment';
    } else if (category === 'loan_principal') {
      displayCategory = 'Loan Disbursed';
    } else if (category === 'loan repayment') {
      displayCategory = 'Loan Repayment';
    }
    events.push({
      id: `financial-ledger:${entry.id}`,
      transaction_at: entry.transaction_at,
      category: displayCategory,
      direction: entry.entry_type === 'expense' ? 'outflow' : 'inflow',
      amount: entry.amount,
      description: entry.description,
      reference: entry.bank_reference,
      member_name: entry.member_name,
      member_code: entry.member_code,
    });
  }

  const payrollItems = db.prepare(`
    SELECT item.id, batch.payroll_period, item.saving_amount, item.saving_account_type,
      item.share_amount, batch.id AS batch_id, batch.deposit_date,
      batch.deposit_reference, batch.bank_reference,
      treasury.entry_date AS ledger_entry_date,
      treasury.bank_reference AS ledger_reference,
      member.full_name AS member_name, member.member_code
    FROM payroll_approval_batches batch
    JOIN payroll_approval_items item ON item.batch_id = batch.id
    JOIN financial_ledger treasury ON treasury.id = batch.finance_ledger_entry_id
      AND treasury.affects_treasury = 1
      AND lower(trim(treasury.category)) = 'monthly payroll deduction'
    JOIN members member ON member.id = item.member_id
    WHERE batch.status = 'approved'
    ORDER BY batch.deposit_date, batch.id, item.id
  `).all();
  for (const item of payrollItems) {
    const transactionAt = item.deposit_date || item.ledger_entry_date;
    const reference = item.deposit_reference || item.bank_reference || item.ledger_reference;
    if (Number(item.share_amount) > 0) {
      events.push({
        id: `payroll-share:${item.batch_id}:${item.id}`,
        transaction_at: transactionAt,
        category: 'Share Deduction',
        direction: 'inflow',
        amount: item.share_amount,
        description: `Payroll ${item.payroll_period} share deduction — ${item.member_name} (${item.member_code})`,
        reference,
        member_name: item.member_name,
        member_code: item.member_code,
      });
    }
    if (Number(item.saving_amount) > 0) {
      const isRegularSaving = item.saving_account_type === 'regular_saving';
      events.push({
        id: `payroll-saving:${item.batch_id}:${item.id}`,
        transaction_at: transactionAt,
        category: isRegularSaving ? 'Regular Saving Deposit' : 'Non-Regular Saving Deposit',
        direction: 'inflow',
        amount: item.saving_amount,
        description: `Payroll ${item.payroll_period} saving deposit — ${item.member_name} (${item.member_code})`,
        reference,
        member_name: item.member_name,
        member_code: item.member_code,
      });
    }
  }

  const passbookEntries = db.prepare(`
    SELECT pt.id, pt.tx_date, pt.account_type,
      pt.tx_type, pt.amount, pt.reference_no,
      pt.remarks, member.full_name AS member_name, member.member_code
    FROM passbook_transactions pt
    JOIN members member ON member.id = pt.member_id
    WHERE pt.payment_method <> 'payroll_deduction'
      AND (
        (
          pt.account_type IN ('regular_saving', 'non_regular_saving')
          AND pt.tx_type IN ('deposit', 'withdrawal', 'settlement')
        )
        OR (
          pt.account_type = 'share'
          AND pt.tx_type IN ('withdrawal', 'settlement')
        )
      )
    ORDER BY pt.tx_date, pt.id
  `).all();
  for (const entry of passbookEntries) {
    const isSettlement = entry.tx_type === 'settlement';
    const isOutflow = entry.tx_type !== 'deposit';
    let category = 'Member Settlement';
    if (!isSettlement && entry.account_type === 'share') category = 'Share Withdrawal';
    if (!isSettlement && entry.account_type === 'regular_saving') {
      category = isOutflow ? 'Regular Saving Withdrawal' : 'Regular Saving Deposit';
    }
    if (!isSettlement && entry.account_type === 'non_regular_saving') {
      category = isOutflow ? 'Non-Regular Saving Withdrawal' : 'Non-Regular Saving Deposit';
    }
    events.push({
      id: `passbook:${entry.id}`,
      transaction_at: entry.tx_date,
      category,
      direction: isOutflow ? 'outflow' : 'inflow',
      amount: entry.amount,
      description: entry.remarks,
      reference: entry.reference_no,
      member_name: entry.member_name,
      member_code: entry.member_code,
    });
  }

  const loanDisbursements = db.prepare(`
    SELECT loan.id, loan.loan_code, loan.disbursed_at, loan.disbursement_ref,
      COALESCE(NULLIF(loan.principal_amount, 0), loan.approved_amount, loan.requested_amount) AS amount,
      member.full_name AS member_name, member.member_code
    FROM loans loan
    JOIN members member ON member.id = loan.member_id
    WHERE loan.disbursed_at IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM financial_ledger ledger
        WHERE ledger.loan_id = loan.id AND ledger.category = 'loan_principal'
      )
    ORDER BY loan.disbursed_at, loan.id
  `).all();
  for (const loan of loanDisbursements) {
    events.push({
      id: `loan-disbursement:${loan.id}`,
      transaction_at: loan.disbursed_at,
      category: 'Loan Disbursed',
      direction: 'outflow',
      amount: loan.amount,
      description: `Loan ${loan.loan_code} disbursed — ${loan.member_name} (${loan.member_code})`,
      reference: loan.disbursement_ref,
      member_name: loan.member_name,
      member_code: loan.member_code,
    });
  }

  const loanRepayments = db.prepare(`
    SELECT schedule.id, schedule.installment_no,
      CASE WHEN schedule.payment_method = 'settlement'
        THEN schedule.principal_amount ELSE schedule.total_payment
      END AS total_payment,
      schedule.paid_at, schedule.payment_method, schedule.payment_reference,
      loan.loan_code, member.full_name AS member_name, member.member_code,
      batch.deposit_date, batch.deposit_reference, treasury.bank_reference AS ledger_reference
    FROM loan_schedule schedule
    JOIN loans loan ON loan.id = schedule.loan_id
    JOIN members member ON member.id = loan.member_id
    LEFT JOIN payroll_approval_items item ON item.loan_schedule_id = schedule.id
    LEFT JOIN payroll_approval_batches batch ON batch.id = item.batch_id
    LEFT JOIN financial_ledger treasury ON treasury.id = batch.finance_ledger_entry_id
    WHERE schedule.is_paid = 1
      AND schedule.total_payment > 0
      AND EXISTS (
        SELECT 1 FROM loan_repayment_records repayment
        WHERE repayment.loan_schedule_id = schedule.id
          AND repayment.transfer_status = 'transferred'
      )
      AND NOT EXISTS (
        SELECT 1 FROM financial_ledger ledger
        WHERE ledger.loan_schedule_id = schedule.id
          AND ledger.category = 'loan_installment' AND ledger.affects_treasury = 1
      )
      AND (
        schedule.payment_method = 'bank_transfer'
        OR schedule.payment_method = 'settlement'
        OR schedule.payment_method IS NULL
        OR (
          schedule.payment_method = 'payroll_deduction'
          AND (
            batch.id IS NULL
            OR (batch.status = 'approved' AND treasury.affects_treasury = 1)
          )
        )
      )
    ORDER BY COALESCE(batch.deposit_date, schedule.paid_at), schedule.id
  `).all();
  for (const repayment of loanRepayments) {
    events.push({
      id: `loan-repayment:${repayment.id}`,
      transaction_at: repayment.deposit_date || repayment.paid_at,
      category: 'Loan Repayment',
      direction: 'inflow',
      amount: repayment.total_payment,
      description: `Loan ${repayment.loan_code} installment #${repayment.installment_no} — ${repayment.member_name} (${repayment.member_code})`,
      reference: repayment.deposit_reference || repayment.payment_reference || repayment.ledger_reference,
      member_name: repayment.member_name,
      member_code: repayment.member_code,
    });
  }
  return events;
}

function parseActivityBookFilters(query) {
  const month = String(query.month || '').trim();
  if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return { error: 'month must use YYYY-MM format.' };
  }
  const fromDate = String(query.from_date || '').trim();
  const toDate = String(query.to_date || '').trim();
  if ((fromDate && !parseDateOnly(fromDate)) || (toDate && !parseDateOnly(toDate))) {
    return { error: 'from_date and to_date must be valid YYYY-MM-DD dates.' };
  }
  if (fromDate && toDate && fromDate > toDate) {
    return { error: 'from_date cannot be after to_date.' };
  }
  const search = String(query.search || '').trim();
  if (search.length > 120) {
    return { error: 'search must be 120 characters or fewer.' };
  }
  return {
    filters: {
      month,
      from_date: fromDate,
      to_date: toDate,
      category: String(query.category || '').trim(),
      search,
    },
  };
}

router.get(
  '/ledger',
  authenticateToken,
  authorizeRoles('accountant', 'chairperson', 'auditor'),
  (req, res) => {
    const entries = db.prepare(`
      SELECT * FROM financial_ledger
      ORDER BY ${sqlTimestampOrder('entry_date')} DESC, id DESC
    `).all();
    res.json(entries);
  }
);

router.get(
  '/ledger/activity-book',
  authenticateToken,
  authorizeRoles('finance', 'accountant', 'chairperson', 'auditor'),
  (req, res) => {
    const parsedFilters = parseActivityBookFilters(req.query);
    if (parsedFilters.error) return res.status(400).json({ error: parsedFilters.error });
    res.set('Cache-Control', 'no-store');
    return res.json(buildSaccoLedgerResponse(getSaccoLedgerEvents(), parsedFilters.filters));
  }
);

router.get(
  '/ledger/activity-book/summary',
  authenticateToken,
  authorizeRoles('finance', 'accountant', 'chairperson', 'auditor'),
  (req, res) => {
    const query = { ...req.query };
    if (!query.month) query.month = new Date().toISOString().slice(0, 7);
    const parsedFilters = parseActivityBookFilters(query);
    if (parsedFilters.error) return res.status(400).json({ error: parsedFilters.error });
    const activityBook = buildSaccoLedgerResponse(getSaccoLedgerEvents(), parsedFilters.filters);
    res.set('Cache-Control', 'no-store');
    return res.json({
      filters: activityBook.filters,
      summary: activityBook.summary,
    });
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
      ORDER BY ${sqlTimestampOrder('a.created_at')} DESC, a.id DESC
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
          COALESCE(SUM(CASE WHEN disbursed_at IS NOT NULL
            THEN COALESCE(NULLIF(principal_amount, 0), approved_amount, requested_amount)
            ELSE 0 END), 0) AS total_disbursed_amount,
          COALESCE(SUM(CASE WHEN status = 'disbursed' THEN remaining_balance ELSE 0 END), 0) AS total_outstanding_balance
        FROM loans
      `)
      .get();

    const repaymentStats = db
      .prepare(`
        SELECT
          SUM(CASE WHEN total_payment > 0 THEN 1 ELSE 0 END) + COALESCE((SELECT COUNT(*) FROM loan_repayment_records
            WHERE transfer_status = 'transferred' AND loan_schedule_id IS NULL), 0) AS paid_installments,
          COALESCE(SUM(principal_amount), 0) + COALESCE((SELECT SUM(amount) FROM loan_repayment_records
            WHERE transfer_status = 'transferred' AND loan_schedule_id IS NULL), 0) AS total_repaid_principal,
          COALESCE(SUM(interest_amount), 0) AS total_repaid_interest,
          COALESCE(SUM(total_payment), 0) + COALESCE((SELECT SUM(amount) FROM loan_repayment_records
            WHERE transfer_status = 'transferred' AND loan_schedule_id IS NULL), 0) AS total_repaid_amount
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