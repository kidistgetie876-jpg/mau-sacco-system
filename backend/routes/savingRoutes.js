const express = require('express');
const fs = require('node:fs/promises');
const path = require('node:path');
const multer = require('multer');
const { randomUUID } = require('node:crypto');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');
const { getSetting, getIntegerSetting } = require('../utils/settingsHelper');
const { normalizePhone } = require('../utils/staffRecords');
const { issueVoucher, voucherCategoryByAccount } = require('../utils/financialVouchers');
const {
  calculateSavingInterest,
  elapsedCalendarDaysBetween,
  getChairpersonSavingInterestPeriodState,
  getSavingInterestAccrualWindow,
  hasCompletedInterestMonth,
  parseSavingInterestPeriod,
  roundMoney,
} = require('../utils/savingInterest');
const {
  getActiveWorkflowAuthorization,
  getWorkflowAuthorization,
} = require('../utils/workflowAuthorizations');
const {
  ensureDefaultLoanAuthorization,
  isLoanApplicationAvailable,
} = require('../utils/loanAuthorizationDefaults');

const router = express.Router();
const transactionsRouter = express.Router();
const passbookRouter = express.Router();
const bankSlipDeletionRouter = express.Router();
const officialVoucherCategories = [
  'መደበኛ ቁጠባ',
  'መደበኛ ያልሆነ ቁጠባ',
  'እንቅስቃሴ ቁጠባ',
  'የጊዜ ገደብ ቁጠባ',
  'ድርሻ ዋና',
  'የብድር ወለድ',
  'መመዝገቢያ',
  'የብድር መ偿ወቻ',
  'ቅጣት',
  'ሌሎች',
];
const CALENDAR_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const DEFAULT_BANK_NAME = 'Commercial Bank of Ethiopia (CBE)';

function validateSavingAmount(member, amount) {
  if (!Number.isFinite(amount) || amount < 0 || amount > 1000000000) {
    return 'Enter a valid monthly saving amount.';
  }
  const minimumMonthlySaving = Number(getSetting('min_monthly_saving'));
  if (!Number.isFinite(minimumMonthlySaving) || minimumMonthlySaving < 0) {
    return 'The minimum monthly saving setting is invalid.';
  }
  if (amount > 0 && amount < minimumMonthlySaving) {
    return `Monthly saving must be 0 or at least ${minimumMonthlySaving} ETB.`;
  }
  const savingType = member.monthly_saving_type === 'non_regular_saving'
    ? 'non_regular_saving'
    : 'regular_saving';
  const savingSetting = savingType === 'regular_saving'
    ? 'enable_regular_saving'
    : 'enable_non_regular_saving';
  if (getSetting(savingSetting) !== 1) {
    return 'This saving type is disabled in system settings.';
  }
  if (amount > 0 && member.monthly_saving_type !== 'non_regular_saving') {
    const monthlySalary = Number(member.monthly_salary || 0);
    if (!Number.isFinite(monthlySalary) || monthlySalary <= 0) {
      return 'A valid member monthly salary is required for regular saving.';
    }
    if (amount > monthlySalary) {
      return `Monthly saving cannot exceed the member's monthly salary of ${monthlySalary.toLocaleString()} ETB.`;
    }
    if (Number(member.share_count || 0) <= 0 || Number(member.share_balance || 0) <= 0) {
      return 'At least one share must be held before a regular saving amount can be set.';
    }
  }
  return null;
}

function getEffectiveSavingAmount(member) {
  const salary = Number(member.monthly_salary || 0);
  const percentage = Number(member.monthly_saving_percentage);
  if (Number.isFinite(salary) && salary > 0 && Number.isFinite(percentage) && percentage > 0) {
    return Number((salary * percentage / 100).toFixed(2));
  }
  return Number(Number(member.monthly_regular_saving || 0).toFixed(2));
}

function parseCalendarTimestamp(value) {
  const date = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const timestamp = Date.parse(`${date}T00:00:00.000Z`);
  if (!Number.isFinite(timestamp)) return null;
  return new Date(timestamp).toISOString().slice(0, 10) === date ? timestamp : null;
}

function getMemberInterestAccrualWindow({
  member,
  periodStartDate,
  targetPeriod,
  effectiveDate,
  firstSavingForMember,
  lastInterestForMember,
}) {
  const firstSaving = firstSavingForMember.get(member.id);
  const lastInterest = lastInterestForMember.get(member.id);
  return getSavingInterestAccrualWindow({
    savingStartDate: firstSaving?.tx_date || member.joined_at || periodStartDate,
    savingPeriodValue: firstSaving?.payroll_period,
    lastInterestDate: lastInterest?.tx_date,
    lastInterestPeriodValue: lastInterest?.payroll_period,
    periodStartDate,
    targetPeriod,
    effectiveDate,
  });
}

const SYSTEM_BANK_REFERENCE_GLOB = 'CBE-REF-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9]';
const bankSlipDocumentDirectory = path.join(__dirname, '..', 'uploads', 'bank-slips');
const nonRegularDepositUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, callback) => {
    const allowedTypes = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
    if (!allowedTypes.has(file.mimetype)) {
      callback(new Error('Upload a PDF, JPEG, PNG, or WebP bank slip.'));
      return;
    }
    callback(null, true);
  },
}).single('bank_slip');

function handleNonRegularDepositUpload(req, res, next) {
  nonRegularDepositUpload(req, res, (error) => {
    if (error) {
      res.status(400).json({ error: error.message || 'Unable to upload the bank slip.' });
      return;
    }
    next();
  });
}

function hasValidBankSlipSignature(file) {
  const buffer = file?.buffer;
  if (!Buffer.isBuffer(buffer)) return false;
  if (file.mimetype === 'application/pdf') return buffer.subarray(0, 5).toString() === '%PDF-';
  if (file.mimetype === 'image/jpeg') {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (file.mimetype === 'image/png') {
    return buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (file.mimetype === 'image/webp') {
    return buffer.length >= 12 &&
      buffer.subarray(0, 4).toString() === 'RIFF' &&
      buffer.subarray(8, 12).toString() === 'WEBP';
  }
  return false;
}

function getMonthlyInterestPeriodQueue(now = new Date(), memberId = null) {
  const configuredPeriodRows = db.prepare(`
    SELECT authorization.period, authorization.status, authorization.opened_by,
      authorization.opened_at, authorization.reason,
      authorization.interest_start_date, authorization.interest_end_date,
      authorization.interest_credited_date, opener.full_name AS opened_by_name
    FROM workflow_authorizations authorization
    LEFT JOIN users opener ON opener.id = authorization.opened_by
    WHERE authorization.purpose = 'INTEREST'
      AND authorization.id = (
        SELECT MAX(latest.id) FROM workflow_authorizations latest
        WHERE latest.purpose = authorization.purpose AND latest.period = authorization.period
      )
    ORDER BY authorization.opened_at ASC, authorization.id ASC
  `).all();
  const configuredInterestPeriods = configuredPeriodRows.map((row) => {
    const period = parseSavingInterestPeriod(row.period);
    return period ? {
      ...row,
      month_name: period.month_name,
      budget_year: period.budget_year,
      purpose: 'INTEREST',
      interest_start_date:
        row.interest_start_date || row.authorized_start_date || row.start_date || period.startDate,
      interest_end_date: row.interest_end_date || row.end_date || period.endDate,
      interest_credited_date:
        row.interest_credited_date || row.credited_date || row.applied_date || period.endDate,
    } : null;
  }).filter(Boolean);
  const processedPeriodRows = db.prepare(`
    SELECT payroll_period FROM saving_interest_runs
    UNION
    SELECT payroll_period
    FROM passbook_transactions
    WHERE account_type = 'regular_saving'
      AND tx_type = 'interest'
      AND payroll_period IS NOT NULL
  `).all();
  const creditedPeriodQuery = memberId === null
    ? db.prepare(`
      SELECT DISTINCT payroll_period
      FROM passbook_transactions
      WHERE account_type = 'regular_saving'
        AND tx_type = 'interest'
        AND payroll_period IS NOT NULL
    `)
    : db.prepare(`
      SELECT DISTINCT payroll_period
      FROM passbook_transactions
      WHERE member_id = ?
        AND account_type = 'regular_saving'
        AND tx_type = 'interest'
        AND payroll_period IS NOT NULL
    `);
  const creditedPeriodRows = memberId === null
    ? creditedPeriodQuery.all()
    : creditedPeriodQuery.all(memberId);
  const periodState = getChairpersonSavingInterestPeriodState(
    configuredInterestPeriods,
    processedPeriodRows.map((row) => row.payroll_period),
    creditedPeriodRows.map((row) => row.payroll_period),
    now
  );
  const activePeriod = periodState.activePeriod;
  return {
    period_source: 'workflow_authorizations',
    current_eligible_period: activePeriod?.label || null,
    active_period: activePeriod?.label || null,
    active_period_details: activePeriod,
    active_period_processed: periodState.activePeriodProcessed,
    active_period_due: periodState.activePeriodDue,
    configuration_error: periodState.configurationError,
    configured_periods: periodState.configuredPeriods,
    unpaid_periods: periodState.unpaidPeriods,
    processed_periods: periodState.processedPeriods,
    credited_periods: periodState.creditedPeriods,
    no_active_period_message: activePeriod || periodState.configurationError
      ? null
      : 'No active INTEREST period opened by Chairperson',
  };
}

function getProcessedInterestPeriodLabels() {
  return db.prepare(`
    SELECT payroll_period FROM saving_interest_runs
    UNION
    SELECT payroll_period
    FROM passbook_transactions
    WHERE account_type = 'regular_saving'
      AND tx_type = 'interest'
      AND payroll_period IS NOT NULL
  `).all()
    .map((row) => parseSavingInterestPeriod(row.payroll_period)?.label)
    .filter(Boolean);
}

function isInterestPeriodProcessed(periodLabel) {
  return getProcessedInterestPeriodLabels().includes(periodLabel);
}

function getOfficialBankName() {
  const configuredName = db.prepare(`
    SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_name'
  `).get()?.setting_value;
  return typeof configuredName === 'string' && configuredName.trim()
    ? configuredName.trim()
    : DEFAULT_BANK_NAME;
}

function resolveTargetPeriod(monthName, budgetYear, payrollPeriod) {
  let resolvedMonth = monthName;
  let resolvedYear = budgetYear;
  if ((!resolvedMonth || resolvedYear == null) && payrollPeriod) {
    const parsedPeriod = parseSavingInterestPeriod(payrollPeriod);
    if (parsedPeriod) {
      return {
        month_name: parsedPeriod.month_name,
        budget_year: parsedPeriod.budget_year,
      };
    }
  }
  const monthValue = String(resolvedMonth || '').trim();
  const numericMonth = /^\d{1,2}$/.test(monthValue) ? Number(monthValue) : null;
  const monthIndex = numericMonth === null
    ? CALENDAR_MONTHS.findIndex((month) => month.toLowerCase() === monthValue.toLowerCase())
    : numericMonth - 1;
  const canonicalMonth = CALENDAR_MONTHS[monthIndex];
  const numericYear = Number(resolvedYear);
  if (
    !canonicalMonth ||
    monthIndex < 0 ||
    monthIndex >= CALENDAR_MONTHS.length ||
    !Number.isInteger(numericYear) ||
    numericYear < 1 ||
    numericYear > 9999
  ) {
    return null;
  }
  return { month_name: canonicalMonth, budget_year: numericYear };
}

function createSystemBankReference() {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const prefix = `CBE-REF-${date}-`;
  const row = db.prepare(`
    SELECT MAX(reference_number) AS last_number
    FROM (
      SELECT CAST(substr(system_reference, -4) AS INTEGER) AS reference_number
      FROM bank_slips WHERE system_reference LIKE ?
      UNION ALL
      SELECT CAST(substr(system_reference, -4) AS INTEGER) AS reference_number
      FROM non_regular_saving_deposits WHERE system_reference LIKE ?
    )
  `).get(`${prefix}%`, `${prefix}%`);
  const nextNumber = Number(row?.last_number || 0) + 1;
  if (nextNumber > 9999) {
    throw new Error('Daily bank slip reference limit exceeded.');
  }
  return `${prefix}${String(nextNumber).padStart(4, '0')}`;
}

function getMonthlyWindow(monthName, budgetYear) {
  const window = db.prepare(`
    SELECT id, month_name, budget_year, status, updated_at
    FROM monthly_windows WHERE month_name = ? AND budget_year = ?
  `).get(monthName, budgetYear);
  const authorization = getWorkflowAuthorization('SAVING', `${monthName}/${budgetYear}`);
  return {
    id: window?.id || null,
    month_name: monthName,
    budget_year: budgetYear,
    purpose: 'SAVING',
    status: window?.status || 'closed',
    is_open: window?.status === 'open',
    updated_at: window?.updated_at || null,
    opened_by: authorization?.opened_by || null,
    opened_by_name: authorization?.opened_by_name || null,
    opened_at: authorization?.opened_at || null,
    reason: authorization?.reason || null,
  };
}

function getRegularSavingWindow() {
  const regularSavingWindowDays = getIntegerSetting('regular_saving_window_days', {
    useDefault: true,
  });
  const current = db.prepare(`
    SELECT strftime('%Y-%m', 'now', 'localtime') AS period,
           CAST(strftime('%d', 'now', 'localtime') AS INTEGER) AS day_of_month,
           datetime('now', 'localtime') AS now_at,
           datetime('now', 'localtime', 'start of month', '+${regularSavingWindowDays} days') AS monthly_close_at
  `).get();
  const window = db.prepare('SELECT * FROM saving_windows WHERE period = ?').get(current.period);
  const openedBy = window?.opened_by
    ? db.prepare('SELECT full_name FROM users WHERE id = ?').get(window.opened_by)?.full_name || null
    : null;
  const isOpen = Boolean(
    window &&
    !window.closed_at &&
    current.now_at < window.closes_at
  );

  return {
    period: current.period,
    purpose: 'SAVING',
    is_open: isOpen,
    can_open: !window && current.day_of_month <= regularSavingWindowDays,
    opens_at: window?.opens_at || null,
    opened_at: window?.opened_at || window?.opens_at || null,
    closes_at: window?.closes_at || current.monthly_close_at,
    closed_at: window?.closed_at || null,
    opened_by: window?.opened_by || null,
    opened_by_name: openedBy,
    reason: window?.reason || null,
    closed_by: window?.closed_by || null,
    window_days: regularSavingWindowDays,
  };
}

router.get(
  '/window',
  authenticateToken,
  authorizeRoles('chairperson', 'accountant', 'member'),
  (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(getRegularSavingWindow());
  }
);

router.post('/window/open', authenticateToken, authorizeRoles('chairperson'), (req, res) => {
  const reason = String(req.body.reason || '').trim();
  if (!reason) {
    return res.status(400).json({ error: 'A reason is required to open a SAVING window.' });
  }
  if (reason.length > 500) {
    return res.status(400).json({ error: 'The authorization reason must be 500 characters or fewer.' });
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    const window = getRegularSavingWindow();
    if (!window.can_open) {
      db.exec('ROLLBACK');
      return res.status(400).json({
        error: window.opens_at || window.closed_at
          ? `The monthly saving window for ${window.period} has already been opened and cannot be reopened.`
          : `The monthly saving window can only be opened during the first ${window.window_days} days of the month.`,
      });
    }

    db.prepare(`
      INSERT INTO saving_windows (period, opens_at, opened_at, closes_at, purpose, opened_by, reason)
      VALUES (?, datetime('now', 'localtime'), datetime('now', 'localtime'), ?, 'SAVING', ?, ?)
    `).run(window.period, window.closes_at, req.user.id, reason);
    logAudit(
      req.user.id,
      'OPEN_REGULAR_SAVING_WINDOW',
      'saving_windows',
      null,
      `Opened SAVING window for ${window.period}; closes ${window.closes_at}; reason: ${reason}`
    );
    db.exec('COMMIT');
    res.status(201).json({
      message: `Regular saving window opened for ${window.period}. It closes automatically after the first ${window.window_days} days of the month.`,
      window: getRegularSavingWindow(),
    });
  } catch (error) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: error.message });
  }
});

router.post('/window/close', authenticateToken, authorizeRoles('chairperson'), (req, res) => {
  db.exec('BEGIN IMMEDIATE');
  try {
    const window = getRegularSavingWindow();
    if (!window.is_open) {
      db.exec('ROLLBACK');
      return res.status(409).json({ error: 'There is no active regular saving window to close.' });
    }

    db.prepare(`
      UPDATE saving_windows
      SET closed_at = datetime('now', 'localtime'), closed_by = ?
      WHERE period = ? AND closed_at IS NULL
    `).run(req.user.id, window.period);
    logAudit(
      req.user.id,
      'CLOSE_REGULAR_SAVING_WINDOW',
      'saving_windows',
      null,
      `Closed regular saving window for ${window.period}`
    );
    db.exec('COMMIT');
    res.json({
      message: `Regular saving window for ${window.period} is now closed.`,
      window: getRegularSavingWindow(),
    });
  } catch (error) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: error.message });
  }
});

router.get(
  '/vouchers',
  authenticateToken,
  authorizeRoles('accountant', 'chairperson', 'auditor'),
  (req, res) => {
    const vouchers = db.prepare(`
      SELECT v.*,
      'official_voucher' AS document_kind,
      COALESCE(m.member_code, CASE WHEN v.payroll_batch_id IS NOT NULL THEN 'PAYROLL' END) AS member_code,
      COALESCE(m.full_name, CASE WHEN v.payroll_batch_id IS NOT NULL THEN 'Finance / Monthly Payroll' END) AS member_name,
      b.payroll_period, b.deduction_type, b.deposit_date, b.deposit_reference,
      submitter.full_name AS submitted_by_name,
      reviewer.full_name AS verified_by_name,
      u.full_name AS issued_by_name, COALESCE(p.tx_date, v.issued_at) AS transaction_date
      FROM financial_vouchers v
      LEFT JOIN members m ON m.id = v.member_id
      LEFT JOIN payroll_approval_batches b ON b.id = v.payroll_batch_id
      LEFT JOIN users u ON u.id = v.issued_by
      LEFT JOIN users submitter ON submitter.id = b.submitted_by
      LEFT JOIN users reviewer ON reviewer.id = b.reviewed_by
      LEFT JOIN passbook_transactions p ON p.id = v.passbook_transaction_id
      ORDER BY v.id DESC
      LIMIT 500
    `).all();
    const payrollProofs = db.prepare(`
      SELECT b.id AS batch_id, b.payroll_period, b.deduction_type,
        b.member_count, b.total_amount, b.deposit_reference, b.deposit_date,
        b.submitted_at, b.receipt_status, b.deposit_proof_type,
        submitter.full_name AS submitted_by_name,
        reviewer.full_name AS verified_by_name
      FROM payroll_approval_batches b
      LEFT JOIN users submitter ON submitter.id = b.submitted_by
      LEFT JOIN users reviewer ON reviewer.id = b.reviewed_by
      WHERE b.deposit_proof_type = 'system_generated'
        AND b.receipt_status IN ('submitted_awaiting_receipt', 'reconciled_receipt_issued')
      ORDER BY b.submitted_at DESC, b.id DESC
      LIMIT 500
    `).all().map((proof) => ({
      ...proof,
      id: `finance-proof-${proof.batch_id}`,
      payroll_batch_id: proof.batch_id,
      document_kind: 'finance_bank_deposit_proof',
      voucher_no: proof.deposit_reference,
      voucher_type: 'deposit_proof',
      category: 'Monthly Payroll Deposit',
      amount: proof.total_amount,
      bank_reference: proof.deposit_reference,
      member_name: 'Finance / Monthly Payroll',
      issued_by_name: proof.submitted_by_name,
      issued_at: proof.submitted_at,
      transaction_date: proof.submitted_at,
    }));
    const documents = [...vouchers, ...payrollProofs].sort((left, right) => (
      Date.parse(right.transaction_date || right.issued_at || '') -
      Date.parse(left.transaction_date || left.issued_at || '')
    ));
    res.set('Cache-Control', 'no-store');
    res.json(documents);
  }
);

router.post('/vouchers', authenticateToken, authorizeRoles('accountant'), (req, res) => {
  const {
    voucher_type,
    official_category,
    category: legacyCategory,
    member_id,
    amount,
    description,
    bank_reference,
  } = req.body || {};
  const category = official_category ?? legacyCategory;
  const memberId = Number(member_id);
  const voucherAmount = Number(amount);
  const details = typeof description === 'string' ? description.trim() : '';
  const bankReference = typeof bank_reference === 'string' ? bank_reference.trim() : '';
  if (!['receipt', 'payment'].includes(voucher_type)) {
    return res.status(400).json({ error: 'Voucher type must be receipt or payment.' });
  }
  if (!officialVoucherCategories.includes(category)) {
    return res.status(400).json({ error: 'Select a valid MAU SACCO voucher category.' });
  }
  if (!Number.isSafeInteger(memberId) || memberId <= 0) {
    return res.status(400).json({ error: 'A valid member_id is required.' });
  }
  if (!Number.isFinite(voucherAmount) || voucherAmount <= 0) {
    return res.status(400).json({ error: 'Voucher amount must be greater than zero.' });
  }
  if (
    (description != null && typeof description !== 'string') ||
    (bank_reference != null && typeof bank_reference !== 'string')
  ) {
    return res.status(400).json({ error: 'Voucher description and bank reference must be text.' });
  }
  const roundedAmount = Number(voucherAmount.toFixed(2));
  if (roundedAmount <= 0) {
    return res.status(400).json({ error: 'Voucher amount must be at least 0.01 ETB.' });
  }

  let transactionStarted = false;
  try {
    db.exec('BEGIN IMMEDIATE');
    transactionStarted = true;
    const member = db.prepare('SELECT id FROM members WHERE id = ?').get(memberId);
    if (!member) {
      db.exec('ROLLBACK');
      transactionStarted = false;
      return res.status(404).json({ error: 'Member not found.' });
    }

    const entryType = voucher_type === 'receipt' ? 'income' : 'expense';
    const ledgerEntry = db.prepare(`
      INSERT INTO financial_ledger (
        entry_type, category, amount, description, bank_reference, recorded_by, member_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      entryType,
      category,
      roundedAmount,
      details || `${voucher_type === 'receipt' ? 'Receipt' : 'Payment'} voucher — ${category}`,
      bankReference || null,
      req.user.id,
      memberId
    );
    const voucher = issueVoucher({
      memberId,
      amount: roundedAmount,
      description: details,
      bankReference,
      issuedBy: req.user.id,
      category,
      voucherType: voucher_type,
      ledgerEntryId: Number(ledgerEntry.lastInsertRowid),
    });
    logAudit(
      req.user.id,
      'ISSUE_FINANCIAL_VOUCHER',
      'financial_vouchers',
      voucher.id,
      `${voucher.voucher_no}: ${category} ${roundedAmount} ETB`
    );
    db.exec('COMMIT');
    transactionStarted = false;
    return res.status(201).json({ message: 'Official voucher issued and ledger entry recorded.', voucher });
  } catch (error) {
    if (transactionStarted) {
      try {
        db.exec('ROLLBACK');
      } catch (rollbackError) {
        console.error('Failed to roll back voucher transaction:', rollbackError);
      }
    }
    return res.status(500).json({ error: error.message });
  }
});

router.get(
  '/monthly-windows',
  authenticateToken,
  authorizeRoles('chairperson', 'accountant', 'member'),
  (req, res) => {
    const budgetYear = Number(req.query.budget_year);
    if (!Number.isInteger(budgetYear) || budgetYear < 1 || budgetYear > 9999) {
      return res.status(400).json({ error: 'A valid budget_year is required.' });
    }
    res.set('Cache-Control', 'no-store');
    const savedWindows = db.prepare(`
      SELECT id, month_name, budget_year, status, updated_at
      FROM monthly_windows WHERE budget_year = ?
    `).all(budgetYear);
    const byMonth = new Map(savedWindows.map((window) => {
      const period = parseSavingInterestPeriod(`${window.month_name}/${window.budget_year}`);
      return [period?.month_name || window.month_name, window];
    }));
    res.json(CALENDAR_MONTHS.map((monthName) => {
      const saved = byMonth.get(monthName);
      const authorization = getWorkflowAuthorization('SAVING', `${monthName}/${budgetYear}`);
      const isOpen = ['open', 'active'].includes(
        String(saved?.status || '').trim().toLowerCase()
      );
      return {
        id: saved?.id || null,
        month_name: monthName,
        budget_year: budgetYear,
        purpose: 'SAVING',
        status: isOpen ? 'open' : 'closed',
        updated_at: saved?.updated_at || null,
        opened_by: authorization?.opened_by || null,
        opened_by_name: authorization?.opened_by_name || null,
        opened_at: authorization?.opened_at || null,
        reason: authorization?.reason || null,
      };
    }));
  }
);

router.put(
  '/monthly-windows/:budgetYear/:monthName',
  authenticateToken,
  authorizeRoles('chairperson'),
  (req, res) => {
    const target = resolveTargetPeriod(req.params.monthName, req.params.budgetYear);
    const status = req.body?.status;
    if (!target) {
      return res.status(400).json({ error: 'A valid calendar month and budget year are required.' });
    }
    if (!['open', 'closed'].includes(status)) {
      return res.status(400).json({ error: 'Window status must be open or closed.' });
    }
    const reason = String(req.body?.reason || '').trim();
    if (status === 'open' && !reason) {
      return res.status(400).json({ error: 'A reason is required to open a SAVING period.' });
    }
    if (reason.length > 500) {
      return res.status(400).json({ error: 'The authorization reason must be 500 characters or fewer.' });
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      const periodLabel = `${target.month_name}/${target.budget_year}`;
      if (status === 'open') {
        const otherOpenPeriod = db.prepare(`
          SELECT month_name, budget_year
          FROM monthly_windows
          WHERE lower(trim(status)) IN ('open', 'active')
            AND NOT (month_name = ? AND budget_year = ?)
          LIMIT 1
        `).get(target.month_name, target.budget_year);
        if (otherOpenPeriod) {
          db.exec('ROLLBACK');
          return res.status(409).json({
            error: `Close ${otherOpenPeriod.month_name}/${otherOpenPeriod.budget_year} before opening ${target.month_name}/${target.budget_year}. Only one saving period can be open at a time.`,
          });
        }
        const otherAuthorization = getActiveWorkflowAuthorization('SAVING');
        if (otherAuthorization && otherAuthorization.period !== periodLabel) {
          db.exec('ROLLBACK');
          return res.status(409).json({
            error: `Close the active SAVING authorization for ${otherAuthorization.period} before opening ${periodLabel}.`,
          });
        }
      }

      const existingWindow = db.prepare(`
        SELECT status FROM monthly_windows WHERE month_name = ? AND budget_year = ?
      `).get(target.month_name, target.budget_year);
      if (status === 'open' && existingWindow?.status !== 'open') {
        db.prepare(`
          INSERT INTO workflow_authorizations (
            purpose, period, status, opened_by, opened_at, reason
          ) VALUES ('SAVING', ?, 'open', ?, CURRENT_TIMESTAMP, ?)
        `).run(periodLabel, req.user.id, reason);
      } else if (status === 'closed') {
        db.prepare(`
          UPDATE workflow_authorizations
          SET status = 'closed', closed_by = ?, closed_at = CURRENT_TIMESTAMP
          WHERE id = (
            SELECT id FROM workflow_authorizations
            WHERE purpose = 'SAVING' AND period = ? AND status = 'open'
            ORDER BY id DESC LIMIT 1
          )
        `).run(req.user.id, periodLabel);
      }

      db.prepare(`
        INSERT INTO monthly_windows (month_name, budget_year, status, updated_at)
        VALUES (?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(month_name, budget_year) DO UPDATE SET
          status = excluded.status,
          updated_at = CURRENT_TIMESTAMP
      `).run(target.month_name, target.budget_year, status);
      const window = db.prepare(`
        SELECT id, month_name, budget_year, status, updated_at
        FROM monthly_windows WHERE month_name = ? AND budget_year = ?
      `).get(target.month_name, target.budget_year);
      const authorization = getWorkflowAuthorization('SAVING', periodLabel);
      logAudit(
        req.user.id,
        status === 'open' ? 'OPEN_MONTHLY_SAVING_WINDOW' : 'CLOSE_MONTHLY_SAVING_WINDOW',
        'monthly_windows',
        window.id,
        `${status === 'open' ? 'Opened' : 'Closed'} regular saving window for ${target.month_name}/${target.budget_year}`
      );
      db.exec('COMMIT');
      return res.json({
        message: `Regular saving window for ${target.month_name}/${target.budget_year} is ${status}.`,
        window: {
          ...window,
          purpose: 'SAVING',
          opened_by: authorization?.opened_by || null,
          opened_by_name: authorization?.opened_by_name || null,
          opened_at: authorization?.opened_at || null,
          reason: authorization?.reason || null,
        },
      });
    } catch (error) {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: error.message });
    }
  }
);

const getMemberPassbook = (req, res) => {
  if (req.user.role === 'admin') {
    return res.status(403).json({ error: 'System Admin cannot access member financial passbooks.' });
  }

  const memberId = Number(req.params.memberId);
  if (!Number.isSafeInteger(memberId) || memberId <= 0) {
    return res.status(400).json({ error: 'A valid member ID is required.' });
  }
  const member = db.prepare('SELECT * FROM members WHERE id = ?').get(memberId);
  if (!member) return res.status(404).json({ error: 'Member not found.' });

  if (req.user.role === 'member') {
    const authenticatedMember = db.prepare(`
      SELECT id, member_code FROM members WHERE user_id = ?
    `).get(req.user.id);
    if (
      !authenticatedMember ||
      Number(authenticatedMember.id) !== memberId ||
      authenticatedMember.member_code !== member.member_code
    ) {
      return res.status(403).json({ error: 'You can only view your own passbook.' });
    }
  }

  const savingTransactions = db
    .prepare(`
      SELECT pt.*, u.full_name AS recorded_by_name
      FROM passbook_transactions pt
      LEFT JOIN users u ON pt.recorded_by = u.id
      WHERE pt.member_id = ?
        AND EXISTS (
          SELECT 1 FROM members owner
          WHERE owner.id = pt.member_id AND owner.id = ? AND owner.member_code = ?
            AND (
              owner.approved_at IS NULL OR
              date(COALESCE(pt.tx_date, pt.updated_at)) >= date(owner.approved_at)
            )
        )
      ORDER BY pt.id DESC
    `)
    .all(memberId, member.id, member.member_code);

  const pendingTransactions = db.prepare(`
    SELECT r.id, r.member_id, r.account_type, r.tx_type, r.unit_share_price,
      r.share_qty, r.amount, NULL AS balance_after, r.payment_method,
      r.payroll_period, r.reference_no, COALESCE(r.rejection_reason, r.remarks) AS remarks,
      r.requested_by AS recorded_by, r.created_at AS tx_date,
      u.full_name AS recorded_by_name, r.status AS approval_status,
      CASE r.status
        WHEN 'pending' THEN CASE r.request_type
          WHEN 'saving_plan' THEN 'Pending Chairperson Approval'
          ELSE 'Pending Accountant / Bank Verification'
        END
        WHEN 'rejected' THEN 'Rejected'
      END AS approval_status_label
    FROM member_transaction_requests r
    LEFT JOIN users u ON r.requested_by = u.id
    WHERE r.member_id = ?
      AND EXISTS (
        SELECT 1 FROM members owner
        WHERE owner.id = r.member_id AND owner.id = ? AND owner.member_code = ?
          AND (
            owner.approved_at IS NULL OR
            date(COALESCE(r.created_at, r.updated_at)) >= date(owner.approved_at)
          )
      )
      AND r.status IN ('pending', 'rejected')
    ORDER BY r.id DESC
  `).all(memberId, member.id, member.member_code).map((transaction) => ({
    ...transaction,
    id: `request-${transaction.id}`,
  }));

  const registrationFeeTransactions = db.prepare(`
    SELECT fl.id, fl.member_id, 'registration_fee' AS account_type,
      'payment' AS tx_type, 0 AS unit_share_price, 0 AS share_qty,
      fl.amount, NULL AS balance_after, 'system' AS payment_method,
      NULL AS payroll_period, fl.bank_reference AS reference_no,
      fl.description AS remarks, fl.recorded_by, fl.entry_date AS tx_date,
      u.full_name AS recorded_by_name
    FROM financial_ledger fl
    LEFT JOIN users u ON fl.recorded_by = u.id
    WHERE fl.member_id = ?
      AND fl.category = 'registration_fee'
      AND fl.entry_type = 'income'
      AND EXISTS (
        SELECT 1 FROM members owner
        WHERE owner.id = fl.member_id AND owner.id = ? AND owner.member_code = ?
          AND (
            owner.approved_at IS NULL OR
            date(fl.entry_date) >= date(owner.approved_at)
          )
      )
    ORDER BY fl.entry_date DESC, fl.id DESC
  `).all(memberId, member.id, member.member_code).map((transaction) => ({
    ...transaction,
    id: `registration-fee-${transaction.id}`,
  }));
  const transactions = [...savingTransactions, ...pendingTransactions, ...registrationFeeTransactions]
    .sort((a, b) => (
      String(b.tx_date).localeCompare(String(a.tx_date)) ||
      Number(String(b.id).match(/\d+$/)?.[0] || 0) - Number(String(a.id).match(/\d+$/)?.[0] || 0)
    ));

  const regularSaving = roundMoney(member.regular_saving_balance ?? 0);
  const nonRegularSaving = roundMoney(member.non_regular_saving_balance ?? 0);
  const shareCapital = roundMoney(member.share_balance ?? 0);
  res.set('Cache-Control', 'no-store');
  res.json({
    source: 'sqlite',
    member: {
      ...member,
      regular_saving_balance: regularSaving,
      non_regular_saving_balance: nonRegularSaving,
      share_balance: shareCapital,
    },
    balance_summary: {
      total_balance: Number((regularSaving + nonRegularSaving + shareCapital).toFixed(2)),
      regular_saving: regularSaving,
      non_regular_saving: nonRegularSaving,
      share_capital: shareCapital,
      share_count: Number(member.share_count ?? 0),
    },
    transactions,
    saving_window: getRegularSavingWindow(),
  });
};

router.get(
  '/:memberId/passbook',
  authenticateToken,
  authorizeRoles('chairperson', 'accountant', 'member'),
  getMemberPassbook
);
passbookRouter.get(
  '/:memberId',
  authenticateToken,
  authorizeRoles('chairperson', 'accountant', 'member'),
  getMemberPassbook
);

const nonRegularDepositSelect = `
  SELECT deposit.*, member.full_name AS member_name, member.member_code,
    submitter.full_name AS submitted_by_name, verifier.full_name AS finance_verified_by_name,
    approver.full_name AS approved_by_name, voucher.voucher_no
  FROM non_regular_saving_deposits deposit
  JOIN members member ON member.id = deposit.member_id
  LEFT JOIN users submitter ON submitter.id = deposit.submitted_by
  LEFT JOIN users verifier ON verifier.id = deposit.finance_verified_by
  LEFT JOIN users approver ON approver.id = deposit.approved_by
  LEFT JOIN financial_vouchers voucher ON voucher.id = deposit.voucher_id
`;

router.post(
  '/non-regular-deposits',
  authenticateToken,
  authorizeRoles('member', 'accountant'),
  handleNonRegularDepositUpload,
  async (req, res) => {
    const transactionType = String(req.body.transaction_type || 'deposit').trim();
    const amount = roundMoney(Number(req.body.amount ?? req.body.deposit_amount));
    const effectiveDate = String(req.body.effective_deposit_date || req.body.effective_date || '').trim();
    const bankReference = String(req.body.bank_reference || '').trim();
    const notes = String(req.body.notes || '').trim();
    const memberId = req.user.role === 'member'
      ? Number(db.prepare('SELECT id FROM members WHERE user_id = ?').get(req.user.id)?.id)
      : Number(req.body.member_id);

    if (req.file && !hasValidBankSlipSignature(req.file)) return res.status(400).json({ error: 'The attached file does not match its declared PDF or image format.' });
    if (!['deposit', 'withdrawal'].includes(transactionType)) return res.status(400).json({ error: 'Choose deposit or withdrawal.' });
    if (!Number.isFinite(amount) || amount < 0.01) return res.status(400).json({ error: 'Enter an amount of at least 0.01.' });
    if (transactionType === 'deposit' && !req.file) return res.status(400).json({ error: 'Upload the bank slip for this deposit.' });
    if (!parseCalendarTimestamp(effectiveDate)) return res.status(400).json({ error: 'Enter a valid effective deposit date.' });
    if (!bankReference || bankReference.length > 200) return res.status(400).json({ error: 'Enter a bank reference of 200 characters or fewer.' });
    if (notes.length > 1000) return res.status(400).json({ error: 'Notes must be 1,000 characters or fewer.' });
    if (!Number.isSafeInteger(memberId) || memberId <= 0) return res.status(400).json({ error: 'Select a valid member passbook.' });
    if (getSetting('enable_non_regular_saving') !== 1) {
      return res.status(400).json({ error: 'Non-Regular Saving is disabled in system settings.' });
    }

    const member = db.prepare(`
      SELECT id, status, share_count, share_balance, non_regular_saving_balance FROM members WHERE id = ?
    `).get(memberId);
    if (!member || member.status !== 'active') {
      return res.status(400).json({ error: 'Transactions can only be submitted for active members.' });
    }
    if (
      transactionType === 'deposit' &&
      (Number(member.share_count || 0) <= 0 || Number(member.share_balance || 0) <= 0)
    ) {
      return res.status(400).json({ error: 'Purchase at least one share before submitting a saving deposit.' });
    }

    const extensionByMime = {
      'application/pdf': '.pdf',
      'image/jpeg': '.jpg',
      'image/png': '.png',
      'image/webp': '.webp',
    };
    const filename = req.file ? `${randomUUID()}${extensionByMime[req.file.mimetype]}` : '';
    const filePath = filename ? path.join(bankSlipDocumentDirectory, filename) : null;
    let transactionStarted = false;
    try {
      if (req.file) {
        await fs.mkdir(bankSlipDocumentDirectory, { recursive: true });
        await fs.writeFile(filePath, req.file.buffer, { flag: 'wx' });
      }
      db.exec('BEGIN IMMEDIATE');
      transactionStarted = true;
      if (transactionType === 'withdrawal') {
        const currentMember = db.prepare(`
          SELECT non_regular_saving_balance FROM members WHERE id = ?
        `).get(memberId);
        const pending = db.prepare(`
          SELECT COALESCE(SUM(amount), 0) AS amount
          FROM non_regular_saving_deposits
          WHERE member_id = ? AND transaction_type = 'withdrawal'
            AND status IN ('pending_accountant', 'pending_finance', 'finance_verified')
        `).get(memberId);
        const available = roundMoney(
          Number(currentMember?.non_regular_saving_balance || 0) - Number(pending?.amount || 0)
        );
        if (amount > available) {
          const error = new Error(`Requested withdrawal exceeds available Non-Regular Saving balance (${Math.max(0, available).toLocaleString()} ETB).`);
          error.statusCode = 400;
          throw error;
        }
      }
      const result = db.prepare(`
        INSERT INTO non_regular_saving_deposits (
          member_id, transaction_type, amount, effective_deposit_date, bank_reference, notes,
          attachment_filename, attachment_original_name, attachment_mime_type,
          attachment_size, system_reference, status, submitted_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_accountant', ?)
      `).run(
        memberId,
        transactionType,
        amount,
        effectiveDate,
        bankReference,
        notes || null,
        filename,
        req.file ? path.basename(req.file.originalname || 'bank-slip') : '',
        req.file?.mimetype || '',
        req.file?.size || 0,
        null,
        req.user.id
      );
      const depositId = Number(result.lastInsertRowid);
      logAudit(req.user.id, `NON_REGULAR_SAVING_${transactionType.toUpperCase()}_SUBMITTED`, 'non_regular_saving_deposits', depositId, `Submitted bank slip for ${amount}, member ${memberId}, bank reference ${bankReference}`);
      db.exec('COMMIT');
      transactionStarted = false;
      return res.status(201).json({
        message: `Non-Regular Saving ${transactionType} submission received and sent directly to the Accountant.`,
        id: depositId,
        status: 'pending_accountant',
      });
    } catch (error) {
      if (transactionStarted) {
        try {
          db.exec('ROLLBACK');
        } catch (rollbackError) {
          console.error('Failed to roll back Non-Regular Saving submission:', rollbackError);
        }
      }
      if (filePath) {
        try {
          await fs.unlink(filePath);
        } catch (cleanupError) {
          console.error('Unable to remove failed Non-Regular Saving attachment:', cleanupError);
        }
      }
      if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
      console.error('Non-Regular Saving transaction submission failed:', error);
      return res.status(500).json({
        error: `Unable to submit the Non-Regular Saving ${transactionType}.`,
      });
    }
  }
);

router.get('/my-non-regular-deposits', authenticateToken, authorizeRoles('member'), (req, res) => {
  const member = db.prepare('SELECT id FROM members WHERE user_id = ?').get(req.user.id);
  if (!member) return res.status(404).json({ error: 'Member profile not found.' });
  const deposits = db.prepare(`${nonRegularDepositSelect}
    WHERE deposit.member_id = ?
    ORDER BY deposit.submitted_at DESC, deposit.id DESC
  `).all(member.id);
  res.json(deposits);
});

router.get('/accountant/my-non-regular-deposits', authenticateToken, authorizeRoles('accountant'), (req, res) => {
  const deposits = db.prepare(`${nonRegularDepositSelect}
    WHERE deposit.submitted_by = ?
    ORDER BY deposit.submitted_at DESC, deposit.id DESC
  `).all(req.user.id);
  res.json(deposits);
});

router.get('/accountant/non-regular-deposits', authenticateToken, authorizeRoles('accountant'), (req, res) => {
  const deposits = db.prepare(`${nonRegularDepositSelect}
    WHERE deposit.status IN ('pending_accountant', 'pending_finance', 'finance_verified')
    ORDER BY deposit.submitted_at ASC, deposit.id ASC
  `).all();
  res.json(deposits);
});

router.get('/non-regular-deposits/:depositId/document', authenticateToken, authorizeRoles('member', 'accountant'), (req, res) => {
  const depositId = Number(req.params.depositId);
  const deposit = db.prepare(`
    SELECT id, member_id, attachment_filename, attachment_original_name, attachment_mime_type
    FROM non_regular_saving_deposits WHERE id = ?
  `).get(depositId);
  if (!deposit) return res.status(404).json({ error: 'Deposit attachment not found.' });
  if (!deposit.attachment_filename) return res.status(404).json({ error: 'No attachment was uploaded for this Bank Slip.' });
  if (req.user.role === 'member') {
    const member = db.prepare('SELECT id FROM members WHERE user_id = ?').get(req.user.id);
    if (Number(member?.id) !== Number(deposit.member_id)) return res.status(403).json({ error: 'You cannot view this attachment.' });
  }
  const filePath = path.join(bankSlipDocumentDirectory, path.basename(deposit.attachment_filename));
  res.setHeader('Content-Type', deposit.attachment_mime_type);
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(deposit.attachment_original_name)}"`);
  res.sendFile(filePath, (error) => {
    if (error && !res.headersSent) res.status(error.statusCode || 404).json({ error: 'Bank slip document is unavailable.' });
  });
});

router.post('/non-regular-deposits/:depositId/return', authenticateToken, authorizeRoles('accountant'), (req, res) => {
  const depositId = Number(req.params.depositId);
  const reason = String(req.body.reason || '').trim();
  if (!reason || reason.length > 1000) return res.status(400).json({ error: 'Provide a return reason of 1,000 characters or fewer.' });
  let transactionStarted = false;
  try {
    db.exec('BEGIN IMMEDIATE');
    transactionStarted = true;
    const result = db.prepare(`
      UPDATE non_regular_saving_deposits
      SET status = 'returned', decision_reason = ?
      WHERE id = ? AND status IN ('pending_accountant', 'pending_finance', 'finance_verified')
    `).run(reason, depositId);
    if (!result.changes) {
      db.exec('ROLLBACK');
      transactionStarted = false;
      return res.status(409).json({ error: 'This transaction is no longer awaiting Accountant approval.' });
    }
    logAudit(req.user.id, 'NON_REGULAR_SAVING_DEPOSIT_RETURNED', 'non_regular_saving_deposits', depositId, `Returned Bank Slip: ${reason}`);
    db.exec('COMMIT');
    transactionStarted = false;
    return res.json({ message: 'Bank Slip returned with the recorded reason.' });
  } catch (error) {
    if (transactionStarted) {
      try {
        db.exec('ROLLBACK');
      } catch (rollbackError) {
        console.error('Failed to roll back Non-Regular Saving return:', rollbackError);
      }
    }
    console.error('Non-Regular Saving return failed:', error);
    return res.status(500).json({ error: 'Unable to return the Non-Regular Saving transaction.' });
  }
});

router.post('/non-regular-deposits/:depositId/approve', authenticateToken, authorizeRoles('accountant'), (req, res) => {
  const depositId = Number(req.params.depositId);
  let transactionStarted = false;
  try {
    db.exec('BEGIN IMMEDIATE');
    transactionStarted = true;
    const deposit = db.prepare(`
      SELECT * FROM non_regular_saving_deposits WHERE id = ?
    `).get(depositId);
    if (!deposit || !['pending_accountant', 'pending_finance', 'finance_verified'].includes(deposit.status)) {
      const error = new Error('This Bank Slip is not awaiting Accountant approval.');
      error.statusCode = 409;
      throw error;
    }
    const member = db.prepare(`
      SELECT id, full_name, member_code, non_regular_saving_balance FROM members WHERE id = ?
    `).get(deposit.member_id);
    if (!member) {
      const error = new Error('Member passbook not found.');
      error.statusCode = 404;
      throw error;
    }
    const amount = roundMoney(Number(deposit.finance_verified_amount ?? deposit.amount));
    const bankReference = deposit.finance_bank_reference || deposit.bank_reference;
    const transactionType = deposit.transaction_type || 'deposit';
    const isWithdrawal = transactionType === 'withdrawal';
    const balanceAfter = roundMoney(
      Number(member.non_regular_saving_balance || 0) + (isWithdrawal ? -amount : amount)
    );
    if (balanceAfter < 0) {
      const error = new Error('Insufficient Non-Regular Saving balance to approve this withdrawal.');
      error.statusCode = 409;
      throw error;
    }
    const transactionResult = db.prepare(`
      INSERT INTO passbook_transactions (
        member_id, account_type, tx_type, amount, balance_after, payment_method,
        reference_no, remarks, recorded_by, tx_date
      ) VALUES (?, 'non_regular_saving', ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      deposit.member_id,
      transactionType,
      amount,
      balanceAfter,
      isWithdrawal ? 'system' : 'bank_transfer',
      bankReference,
      `Non-Regular Saving ${transactionType} approved; effective ${deposit.effective_deposit_date}`,
      req.user.id,
      deposit.effective_deposit_date
    );
    db.prepare(`
      UPDATE members SET non_regular_saving_balance = ? WHERE id = ?
    `).run(balanceAfter, deposit.member_id);
    const ledgerResult = db.prepare(`
      INSERT INTO financial_ledger (
        entry_type, category, amount, description, bank_reference,
        affects_treasury, member_id, recorded_by, entry_date
      ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)
    `).run(
      isWithdrawal ? 'expense' : 'income',
      isWithdrawal ? 'Non-Regular Saving Withdrawal' : 'Non-Regular Saving Deposit',
      amount,
      `Non-Regular Saving ${transactionType} — ${member.full_name} (${member.member_code})`,
      bankReference,
      deposit.member_id,
      req.user.id,
      deposit.effective_deposit_date
    );
    const voucher = issueVoucher({
      transactionId: Number(transactionResult.lastInsertRowid),
      memberId: deposit.member_id,
      accountType: 'non_regular_saving',
      transactionType,
      amount,
      description: `Non-Regular Saving ${transactionType} — effective ${deposit.effective_deposit_date}`,
      bankReference,
      issuedBy: req.user.id,
    });
    const statusResult = db.prepare(`
      UPDATE non_regular_saving_deposits
      SET status = 'approved', passbook_transaction_id = ?, ledger_entry_id = ?,
        voucher_id = ?, approved_by = ?, approved_at = CURRENT_TIMESTAMP
      WHERE id = ? AND status IN ('pending_accountant', 'pending_finance', 'finance_verified')
    `).run(transactionResult.lastInsertRowid, ledgerResult.lastInsertRowid, voucher.id, req.user.id, depositId);
    if (!statusResult.changes) {
      const error = new Error('This deposit is no longer awaiting Accountant approval.');
      error.statusCode = 409;
      throw error;
    }
    logAudit(
      req.user.id,
      `NON_REGULAR_SAVING_${transactionType.toUpperCase()}_APPROVED`,
      'non_regular_saving_deposits',
      depositId,
      `Issued ${voucher.voucher_type === 'receipt' ? 'Official Receipt' : 'Payment Voucher'} ${voucher.voucher_no}`
    );
    const result = { amount, balanceAfter, voucher, transactionType };
    db.exec('COMMIT');
    transactionStarted = false;
    res.json({
      message: transactionType === 'withdrawal'
        ? `Withdrawal approved. Payment Voucher ${result.voucher.voucher_no} issued.`
        : `Deposit approved. Official Receipt ${result.voucher.voucher_no} issued.`,
      voucher: result.voucher,
    });
  } catch (error) {
    if (transactionStarted) {
      try {
        db.exec('ROLLBACK');
      } catch (rollbackError) {
        console.error('Failed to roll back Non-Regular Saving approval:', rollbackError);
      }
    }
    if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
    console.error('Non-Regular Saving approval failed:', error);
    res.status(500).json({ error: 'Unable to approve the Non-Regular Saving transaction.' });
  }
});

router.get('/bank-slips', authenticateToken, authorizeRoles('member'), (req, res) => {
  const member = db.prepare(`
    SELECT id, status, monthly_regular_saving, monthly_saving_type
    FROM members WHERE user_id = ?
  `).get(req.user.id);
  if (!member) return res.status(404).json({ error: 'Member account not found.' });

  const slips = db.prepare(`
    SELECT s.*, m.member_code, m.full_name AS member_name,
      CASE
        WHEN m.bank_account IS NULL OR trim(m.bank_account) = '' THEN 'Not on file'
        WHEN length(trim(m.bank_account)) <= 4 THEN '****'
        ELSE '****' || substr(trim(m.bank_account), -4)
      END AS account_no,
      verifier.full_name AS verified_by_name,
      v.voucher_no, v.voucher_type, v.category AS voucher_category,
      v.amount AS voucher_amount, v.issued_at AS voucher_issued_at
    FROM bank_slips s
    JOIN members m ON m.id = s.member_id
    LEFT JOIN users verifier ON verifier.id = s.verified_by
    LEFT JOIN financial_vouchers v ON v.id = s.voucher_id
    WHERE s.member_id = ?
      AND s.system_reference GLOB ?
      AND s.transaction_type IN ('deposit', 'withdrawal')
      AND trim(COALESCE(m.member_code, '')) <> ''
      AND trim(COALESCE(m.full_name, '')) <> ''
    ORDER BY s.created_at DESC, s.id DESC
  `).all(member.id, SYSTEM_BANK_REFERENCE_GLOB);
  const shareUnitPrice = Number(getSetting('share_unit_price'));
  const visibleSlips = slips.reduce((result, slip) => {
    let expectedAmount = Number(slip.expected_amount);
    if ((!Number.isFinite(expectedAmount) || expectedAmount <= 0) && slip.status === 'draft') {
      if (slip.account_type === 'share') {
        const unitPrice = Number(slip.unit_share_price) > 0
          ? Number(slip.unit_share_price)
          : shareUnitPrice;
        expectedAmount = Number((Number(slip.share_qty) * unitPrice).toFixed(2));
      } else if (
        member.status === 'active' &&
        member.monthly_saving_type === slip.account_type
      ) {
        expectedAmount = Number(member.monthly_regular_saving);
      }
    }
    if (!Number.isFinite(expectedAmount) || expectedAmount <= 0) {
      if (slip.status === 'draft') {
        result.push({ ...slip, expected_amount: null });
      }
      return result;
    }
    result.push({ ...slip, expected_amount: expectedAmount });
    return result;
  }, []);
  res.set('Cache-Control', 'no-store');
  res.json(visibleSlips);
});

router.get(
  '/bank-slips/:slipId/document',
  authenticateToken,
  authorizeRoles('member', 'accountant'),
  async (req, res) => {
    const slipId = Number(req.params.slipId);
    if (!Number.isInteger(slipId) || slipId <= 0) {
      return res.status(400).json({ error: 'A valid bank slip ID is required.' });
    }

    const document = db.prepare(`
      SELECT s.bank_document_filename, s.bank_document_mime_type,
        m.user_id AS member_user_id
      FROM bank_slips s
      JOIN members m ON m.id = s.member_id
      WHERE s.id = ?
    `).get(slipId);
    if (
      !document ||
      !document.bank_document_filename ||
      (req.user.role === 'member' && Number(document.member_user_id) !== Number(req.user.id))
    ) {
      return res.status(404).json({ error: 'Bank slip document not found.' });
    }

    const filename = path.basename(document.bank_document_filename);
    if (filename !== document.bank_document_filename) {
      return res.status(404).json({ error: 'Bank slip document not found.' });
    }
    try {
      const file = await fs.readFile(path.join(bankSlipDocumentDirectory, filename));
      res.set({
        'Cache-Control': 'private, no-store',
        'Content-Disposition': 'inline',
        'Content-Type': document.bank_document_mime_type,
        'X-Content-Type-Options': 'nosniff',
      });
      return res.send(file);
    } catch (error) {
      if (error.code === 'ENOENT') {
        return res.status(404).json({ error: 'Bank slip document is no longer available.' });
      }
      return res.status(500).json({ error: 'Could not load bank slip document.' });
    }
  }
);

router.get('/my-vouchers', authenticateToken, authorizeRoles('member'), (req, res) => {
  const member = db.prepare('SELECT id FROM members WHERE user_id = ?').get(req.user.id);
  if (!member) return res.status(404).json({ error: 'Member account not found.' });
  const vouchers = db.prepare(`
    SELECT v.*, m.member_code, m.full_name AS member_name,
      u.full_name AS issued_by_name
    FROM financial_vouchers v
    JOIN members m ON m.id = v.member_id
    LEFT JOIN users u ON u.id = v.issued_by
    WHERE v.member_id = ?
    ORDER BY v.issued_at DESC, v.id DESC
  `).all(member.id);
  res.set('Cache-Control', 'no-store');
  res.json(vouchers);
});

router.post('/bank-slips', authenticateToken, authorizeRoles('member'), (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (
    Object.prototype.hasOwnProperty.call(body, 'amount') ||
    Object.prototype.hasOwnProperty.call(body, 'bank_reference') ||
    Object.prototype.hasOwnProperty.call(body, 'reference_no') ||
    Object.prototype.hasOwnProperty.call(body, 'description')
  ) {
    return res.status(400).json({
      error: 'Amounts, descriptions, and bank references are generated from system records or recorded by the Accountant after CBE statement reconciliation.',
    });
  }
  const { account_type: accountType } = body;
  if (!['regular_saving', 'non_regular_saving', 'share'].includes(accountType)) {
    return res.status(400).json({ error: 'Choose a supported deposit account type.' });
  }
  const member = db.prepare('SELECT * FROM members WHERE user_id = ?').get(req.user.id);
  if (!member) return res.status(404).json({ error: 'Member account not found.' });
  if (member.status !== 'active') {
    return res.status(400).json({ error: 'Only active members can submit deposit slips.' });
  }
  if (
    accountType === 'regular_saving' &&
    getSetting('enable_regular_saving') !== 1
  ) {
    return res.status(400).json({ error: 'Regular saving is disabled in system settings.' });
  }
  if (
    accountType === 'non_regular_saving' &&
    getSetting('enable_non_regular_saving') !== 1
  ) {
    return res.status(400).json({ error: 'Non-regular saving is disabled in system settings.' });
  }
  if (
    accountType !== 'share' &&
    (Number(member.share_count ?? 0) <= 0 || Number(member.share_balance ?? 0) <= 0)
  ) {
    return res.status(400).json({
      error: 'Purchase at least one share before submitting a saving deposit slip.',
    });
  }

  let targetPeriod = null;
  if (accountType === 'regular_saving') {
    targetPeriod = resolveTargetPeriod(body.month_name, body.budget_year);
    if (!targetPeriod) {
      return res.status(400).json({
        error: 'Select a target calendar month and budget year for regular savings.',
      });
    }
    const window = getMonthlyWindow(targetPeriod.month_name, targetPeriod.budget_year);
    if (!window.is_open) {
      return res.status(423).json({
        error: `The regular saving window for ${window.month_name}/${window.budget_year} is currently closed.`,
      });
    }
  }

  const shareQty = accountType === 'share' ? Number(body.share_qty) : 0;
  if (accountType === 'share' && (!Number.isSafeInteger(shareQty) || shareQty <= 0)) {
    return res.status(400).json({ error: 'Share quantity must be a positive whole number.' });
  }
  const committedShareCount = Number(member.requested_share_count);
  if (
    accountType === 'share' &&
    (!Number.isSafeInteger(committedShareCount) || committedShareCount <= 0 || shareQty !== committedShareCount)
  ) {
    return res.status(400).json({
      error: `Share quantity must match your approved commitment of ${Number.isSafeInteger(committedShareCount) ? committedShareCount : 0} shares. Submit a Share Commitment Change request to update it.`,
    });
  }
  const unitSharePrice = accountType === 'share' ? getSetting('share_unit_price') : null;
  const expectedAmount = accountType === 'share'
    ? Number((shareQty * unitSharePrice).toFixed(2))
    : Number(member.monthly_regular_saving);
  if (
    !Number.isFinite(expectedAmount) ||
    expectedAmount <= 0 ||
    (accountType !== 'share' && member.monthly_saving_type !== accountType)
  ) {
    return res.status(409).json({
      error: `An approved ${accountType.replace(/_/g, ' ')} monthly saving plan is required to create this slip.`,
    });
  }
  const balanceColumns = {
    regular_saving: 'regular_saving_balance',
    non_regular_saving: 'non_regular_saving_balance',
    share: 'share_balance',
  };
  const previousBalance = Number(member[balanceColumns[accountType]] ?? 0);
  const projectedBalance = Number((previousBalance + expectedAmount).toFixed(2));

  db.exec('BEGIN IMMEDIATE');
  try {
    if (accountType === 'share') {
      const currentCommitment = db.prepare(
        'SELECT requested_share_count FROM members WHERE id = ?'
      ).get(member.id);
      if (Number(currentCommitment?.requested_share_count) !== shareQty) {
        db.exec('ROLLBACK');
        return res.status(409).json({
          error: 'Your approved share commitment changed. Refresh the page and create a new share bank slip.',
        });
      }
    }
    const systemReference = createSystemBankReference();
    const result = db.prepare(`
      INSERT INTO bank_slips (
        system_reference, bank_name, member_id, account_type, transaction_type,
        share_qty, unit_share_price, month_name, budget_year, expected_amount,
        previous_balance, new_balance
      ) VALUES (?, ?, ?, ?, 'deposit', ?, ?, ?, ?, ?, ?, ?)
    `).run(
      systemReference,
      getOfficialBankName(),
      member.id,
      accountType,
      shareQty,
      unitSharePrice,
      targetPeriod?.month_name || null,
      targetPeriod?.budget_year || null,
      expectedAmount,
      previousBalance,
      projectedBalance
    );
    const slip = db.prepare(`
      SELECT s.*, m.member_code, m.full_name AS member_name,
        CASE
          WHEN m.bank_account IS NULL OR trim(m.bank_account) = '' THEN 'Not on file'
          WHEN length(trim(m.bank_account)) <= 4 THEN '****'
          ELSE '****' || substr(trim(m.bank_account), -4)
        END AS account_no
      FROM bank_slips s JOIN members m ON m.id = s.member_id
      WHERE s.id = ?
    `).get(result.lastInsertRowid);
    logAudit(
      req.user.id,
      'BANK_SLIP_CREATED',
      'bank_slips',
      slip.id,
      `Created reference-only ${accountType} deposit slip ${systemReference}`
    );
    db.exec('COMMIT');
    return res.status(201).json({
      message: 'Bank slip created. It is not proof of payment until the Accountant reconciles the CBE statement.',
      slip,
    });
  } catch (error) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: error.message });
  }
});

function deleteMemberDraftBankSlip(req, res) {
  const slipId = Number(req.params.slipId);
  if (!Number.isInteger(slipId) || slipId <= 0) {
    return res.status(400).json({ error: 'A valid bank slip ID is required.' });
  }

  let transactionStarted = false;
  try {
    db.exec('BEGIN IMMEDIATE');
    transactionStarted = true;
    const draft = db.prepare(`
      SELECT system_reference FROM bank_slips
      WHERE id = ? AND member_id = (SELECT id FROM members WHERE user_id = ?)
        AND status = 'draft' AND system_reference GLOB ?
    `).get(slipId, req.user.id, SYSTEM_BANK_REFERENCE_GLOB);
    if (!draft) {
      db.exec('ROLLBACK');
      transactionStarted = false;
      return res.status(404).json({ error: 'Draft bank slip not found or cannot be deleted.' });
    }

    const result = db.prepare(`
      DELETE FROM bank_slips
      WHERE id = ? AND member_id = (SELECT id FROM members WHERE user_id = ?)
        AND status = 'draft' AND system_reference GLOB ?
    `).run(slipId, req.user.id, SYSTEM_BANK_REFERENCE_GLOB);
    if (result.changes !== 1) {
      db.exec('ROLLBACK');
      transactionStarted = false;
      return res.status(404).json({ error: 'Draft bank slip not found or cannot be deleted.' });
    }

    logAudit(
      req.user.id,
      'BANK_SLIP_DELETED',
      'bank_slips',
      slipId,
      `Deleted draft system bank slip ${draft.system_reference}.`
    );
    db.exec('COMMIT');
    transactionStarted = false;
    return res.json({ message: 'Draft bank slip deleted.', deleted: slipId });
  } catch (error) {
    if (transactionStarted) {
      try {
        db.exec('ROLLBACK');
      } catch (rollbackError) {
        console.error('Failed to roll back bank slip deletion:', rollbackError);
      }
    }
    return res.status(500).json({ error: error.message });
  }
}

router.delete(
  '/bank-slips/:slipId',
  authenticateToken,
  authorizeRoles('member'),
  deleteMemberDraftBankSlip
);
bankSlipDeletionRouter.delete(
  '/:slipId',
  authenticateToken,
  authorizeRoles('member'),
  deleteMemberDraftBankSlip
);

router.post('/bank-slips/:slipId/submit', authenticateToken, authorizeRoles('member'), (req, res) => {
  const slipId = Number(req.params.slipId);
  if (!Number.isInteger(slipId) || slipId <= 0) {
    return res.status(400).json({ error: 'A valid bank slip ID is required.' });
  }
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (
    Object.prototype.hasOwnProperty.call(body, 'amount') ||
    Object.prototype.hasOwnProperty.call(body, 'bank_reference') ||
    Object.prototype.hasOwnProperty.call(body, 'reference_no') ||
    Object.prototype.hasOwnProperty.call(body, 'description')
  ) {
    return res.status(400).json({
      error: 'Submit the CBE deposit proof reference and date only; the Accountant records the reconciled bank reference.',
    });
  }
  const depositReference = typeof body.deposit_reference === 'string'
    ? body.deposit_reference.trim()
    : '';
  const depositDate = typeof body.deposit_date === 'string' ? body.deposit_date.trim() : '';
  if (
    (body.deposit_reference != null && typeof body.deposit_reference !== 'string') ||
    !depositReference ||
    depositReference.length > 200
  ) {
    return res.status(400).json({ error: 'Enter a CBE deposit reference of 1-200 characters.' });
  }
  const validDepositDate = /^\d{4}-\d{2}-\d{2}$/.test(depositDate)
    && !Number.isNaN(Date.parse(`${depositDate}T00:00:00.000Z`))
    && new Date(`${depositDate}T00:00:00.000Z`).toISOString().slice(0, 10) === depositDate;
  if ((body.deposit_date != null && typeof body.deposit_date !== 'string') || !validDepositDate) {
    return res.status(400).json({ error: 'Enter a valid deposit date.' });
  }

  const member = db.prepare('SELECT * FROM members WHERE user_id = ?').get(req.user.id);
  if (!member) return res.status(404).json({ error: 'Member account not found.' });
  if (member.status !== 'active') {
    return res.status(400).json({ error: 'Only active members can submit bank slips.' });
  }

  let transactionStarted = false;

  try {
    db.exec('BEGIN IMMEDIATE');
    transactionStarted = true;
    const draft = db.prepare(`
      SELECT * FROM bank_slips
      WHERE id = ? AND member_id = ? AND status = 'draft'
        AND transaction_type = 'deposit'
        AND system_reference GLOB ?
    `).get(slipId, member.id, SYSTEM_BANK_REFERENCE_GLOB);
    if (!draft) {
      db.exec('ROLLBACK');
      transactionStarted = false;
      return res.status(409).json({ error: 'This system bank slip cannot be submitted or is no longer a draft.' });
    }

    if (draft.account_type === 'share') {
      const currentCommitment = db.prepare(
        'SELECT requested_share_count FROM members WHERE id = ?'
      ).get(member.id);
      const committedShareCount = Number(currentCommitment?.requested_share_count);
      if (
        !Number.isSafeInteger(committedShareCount) ||
        committedShareCount <= 0 ||
        Number(draft.share_qty) !== committedShareCount
      ) {
        db.exec('ROLLBACK');
        transactionStarted = false;
        return res.status(409).json({
          error: `This draft no longer matches your approved commitment of ${Number.isSafeInteger(committedShareCount) ? committedShareCount : 0} shares. Create a new share bank slip.`,
        });
      }
    }

    let expectedAmount = Number(draft.expected_amount);
    let unitSharePrice = Number(draft.unit_share_price);
    if (!Number.isFinite(expectedAmount) || expectedAmount <= 0) {
      if (draft.account_type === 'share') {
        if (!Number.isFinite(unitSharePrice) || unitSharePrice <= 0) {
          unitSharePrice = Number(getSetting('share_unit_price'));
        }
        expectedAmount = Number((Number(draft.share_qty) * unitSharePrice).toFixed(2));
      } else if (member.monthly_saving_type === draft.account_type) {
        expectedAmount = Number(member.monthly_regular_saving);
      }
    }
    if (!Number.isFinite(expectedAmount) || expectedAmount <= 0) {
      db.exec('ROLLBACK');
      transactionStarted = false;
      return res.status(409).json({
        error: 'An active saving plan or share price is required to determine this slip amount.',
      });
    }
    if (
      draft.account_type === 'regular_saving' &&
      !resolveTargetPeriod(draft.month_name, draft.budget_year)
    ) {
      db.exec('ROLLBACK');
      transactionStarted = false;
      return res.status(409).json({
        error: 'This regular saving slip is missing its calendar period. Create a new system slip.',
      });
    }

    const balanceColumns = {
      regular_saving: 'regular_saving_balance',
      non_regular_saving: 'non_regular_saving_balance',
      share: 'share_balance',
    };
    const balanceColumn = balanceColumns[draft.account_type];
    if (!balanceColumn) {
      db.exec('ROLLBACK');
      transactionStarted = false;
      return res.status(409).json({ error: 'This slip has an unsupported deposit account type.' });
    }
    const previousBalance = Number(member[balanceColumn] ?? 0);
    const newBalance = Number((previousBalance + expectedAmount).toFixed(2));
    if (!Number.isFinite(previousBalance) || previousBalance < 0 || !Number.isFinite(newBalance)) {
      db.exec('ROLLBACK');
      transactionStarted = false;
      return res.status(409).json({ error: 'The member balance could not be verified for this slip.' });
    }

    const result = db.prepare(`
      UPDATE bank_slips
      SET status = 'submitted_for_verification', submitted_at = CURRENT_TIMESTAMP,
        deposit_reference = ?, deposit_date = ?,
        expected_amount = ?, unit_share_price = COALESCE(unit_share_price, ?),
        previous_balance = ?, new_balance = ?
      WHERE id = ? AND member_id = ? AND status = 'draft'
        AND transaction_type = 'deposit' AND system_reference GLOB ?
    `).run(
      depositReference,
      depositDate,
      expectedAmount,
      Number.isFinite(unitSharePrice) && unitSharePrice > 0 ? unitSharePrice : null,
      previousBalance,
      newBalance,
      slipId,
      member.id,
      SYSTEM_BANK_REFERENCE_GLOB
    );
    if (result.changes !== 1) {
      db.exec('ROLLBACK');
      transactionStarted = false;
      return res.status(409).json({ error: 'This bank slip cannot be submitted or is no longer a draft.' });
    }
    logAudit(
      req.user.id,
      'BANK_SLIP_SUBMITTED',
      'bank_slips',
      slipId,
      `Submitted system-generated bank slip ${draft.system_reference} for Accountant reconciliation.`
    );
    const slip = db.prepare(`
      SELECT s.*, m.member_code, m.full_name AS member_name,
        CASE
          WHEN m.bank_account IS NULL OR trim(m.bank_account) = '' THEN 'Not on file'
          WHEN length(trim(m.bank_account)) <= 4 THEN '****'
          ELSE '****' || substr(trim(m.bank_account), -4)
        END AS account_no
      FROM bank_slips s
      JOIN members m ON m.id = s.member_id
      WHERE s.id = ?
    `).get(slipId);
    db.exec('COMMIT');
    transactionStarted = false;
    return res.json({
      message: 'Bank slip sent to the Accountant for CBE statement reconciliation.',
      slip,
    });
  } catch (error) {
    if (transactionStarted) {
      try {
        db.exec('ROLLBACK');
      } catch (rollbackError) {
        console.error('Failed to roll back bank slip submission:', rollbackError);
      }
    }
    return res.status(500).json({ error: error.message });
  }
});

router.get(
  '/bank-slips/inbox',
  authenticateToken,
  authorizeRoles('accountant'),
  (req, res) => {
    const slips = db.prepare(`
      SELECT s.*, m.member_code, m.full_name AS member_name,
        CASE
          WHEN m.bank_account IS NULL OR trim(m.bank_account) = '' THEN 'Not on file'
          WHEN length(trim(m.bank_account)) <= 4 THEN '****'
          ELSE '****' || substr(trim(m.bank_account), -4)
        END AS account_no,
        verifier.full_name AS verified_by_name
      FROM bank_slips s
      JOIN members m ON m.id = s.member_id
      LEFT JOIN users verifier ON verifier.id = s.verified_by
      WHERE s.status IN ('submitted', 'submitted_for_verification', 'verified', 'vouchered')
        AND s.transaction_type IN ('deposit', 'withdrawal')
        AND s.system_reference GLOB ?
        AND s.expected_amount > 0
        AND trim(COALESCE(m.member_code, '')) <> ''
        AND trim(COALESCE(m.full_name, '')) <> ''
      ORDER BY CASE
        WHEN s.status IN ('submitted', 'submitted_for_verification') THEN 0
        WHEN s.status = 'verified' THEN 1
        ELSE 2
      END,
        s.submitted_at, s.id
    `).all(SYSTEM_BANK_REFERENCE_GLOB);
    res.set('Cache-Control', 'no-store');
    res.json(slips);
  }
);

router.post(
  '/bank-slips/:slipId/verify',
  authenticateToken,
  authorizeRoles('accountant'),
  (req, res) => {
    const slipId = Number(req.params.slipId);
    const amount = Number(req.body?.verified_amount);
    const bankReference = typeof req.body?.bank_reference === 'string'
      ? req.body.bank_reference.trim()
      : '';
    if (!Number.isInteger(slipId) || slipId <= 0) {
      return res.status(400).json({ error: 'A valid bank slip ID is required.' });
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000000) {
      return res.status(400).json({ error: 'Enter the positive amount confirmed on the CBE statement.' });
    }
    if (!bankReference || bankReference.length > 200) {
      return res.status(400).json({ error: 'Enter the actual bank reference shown on the CBE statement.' });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      const slip = db.prepare(`
        SELECT * FROM bank_slips
        WHERE id = ? AND status IN ('submitted', 'submitted_for_verification') AND transaction_type = 'deposit'
          AND system_reference GLOB ? AND expected_amount > 0
      `).get(slipId, SYSTEM_BANK_REFERENCE_GLOB);
      if (!slip) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'This bank slip is no longer awaiting verification.' });
      }
      const member = db.prepare('SELECT * FROM members WHERE id = ?').get(slip.member_id);
      if (!member || member.status !== 'active') {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'The member account is not active.' });
      }
      if (slip.account_type === 'regular_saving') {
        const window = getMonthlyWindow(slip.month_name, slip.budget_year);
        if (!window.is_open) {
          db.exec('ROLLBACK');
          return res.status(423).json({
            error: `The regular saving window for ${window.month_name}/${window.budget_year} is closed.`,
          });
        }
        if (Number(member.share_count ?? 0) <= 0 || Number(member.share_balance ?? 0) <= 0) {
          db.exec('ROLLBACK');
          return res.status(409).json({ error: 'The member must hold at least one share before regular savings can be posted.' });
        }
      }
      if (slip.account_type === 'share') {
        const expectedAmount = Number((Number(slip.share_qty) * Number(slip.unit_share_price)).toFixed(2));
        if (Number(amount.toFixed(2)) !== expectedAmount) {
          db.exec('ROLLBACK');
          return res.status(400).json({
            error: `The reconciled amount must equal ${expectedAmount.toFixed(2)} ETB for ${slip.share_qty} share(s).`,
          });
        }
      }
      let verifiedShareCount = null;
      if (slip.account_type === 'share') {
        const currentShareCount = Number(member.share_count ?? 0);
        const sharesBeingVerified = Number(slip.share_qty);
        if (
          !Number.isSafeInteger(currentShareCount) ||
          currentShareCount < 0 ||
          !Number.isSafeInteger(sharesBeingVerified) ||
          sharesBeingVerified <= 0 ||
          !Number.isSafeInteger(currentShareCount + sharesBeingVerified)
        ) {
          db.exec('ROLLBACK');
          return res.status(409).json({ error: 'The member share count cannot be updated safely.' });
        }
        verifiedShareCount = currentShareCount + sharesBeingVerified;
      }
      const reusedReference = db.prepare(`
        SELECT id FROM bank_slips
        WHERE bank_reference = ? AND id != ?
          AND transaction_type = 'deposit'
          AND status IN ('verified', 'vouchered')
        LIMIT 1
      `).get(bankReference, slipId);
      if (reusedReference) {
        db.exec('ROLLBACK');
        return res.status(409).json({
          error: 'This CBE bank reference has already been reconciled to another deposit slip.',
        });
      }
      const balanceColumns = {
        regular_saving: 'regular_saving_balance',
        non_regular_saving: 'non_regular_saving_balance',
        share: 'share_balance',
      };
      const previousBalance = Number(member[balanceColumns[slip.account_type]] ?? 0);
      const verifiedAmount = Number(amount.toFixed(2));
      const projectedNewBalance = Number((previousBalance + verifiedAmount).toFixed(2));
      const result = db.prepare(`
        UPDATE bank_slips
        SET status = 'verified', amount = ?, bank_reference = ?,
          previous_balance = ?, new_balance = ?,
          verified_by = ?, verified_at = CURRENT_TIMESTAMP, verification_note = NULL,
          share_balance_applied = ?
        WHERE id = ? AND status IN ('submitted', 'submitted_for_verification')
      `).run(
        verifiedAmount,
        bankReference,
        previousBalance,
        projectedNewBalance,
        req.user.id,
        slip.account_type === 'share' ? 1 : 0,
        slipId
      );
      if (result.changes !== 1) {
        throw new Error('Bank slip status changed while it was being verified.');
      }
      if (slip.account_type === 'share') {
        const memberUpdate = db.prepare(`
          UPDATE members SET share_count = ?, share_balance = ?
          WHERE id = ? AND share_count = ? AND share_balance = ?
        `).run(
          verifiedShareCount,
          projectedNewBalance,
          member.id,
          member.share_count,
          member.share_balance
        );
        if (memberUpdate.changes !== 1) {
          throw new Error('Member share capital changed while the bank slip was being reconciled.');
        }
      }
      logAudit(
        req.user.id,
        'BANK_SLIP_VERIFIED',
        'bank_slips',
        slipId,
        `Reconciled ${Number(amount.toFixed(2))} ETB against CBE reference ${bankReference}${slip.account_type === 'share' ? `; credited ${slip.share_qty} shares` : ''}`
      );
      const verifiedSlip = db.prepare('SELECT * FROM bank_slips WHERE id = ?').get(slipId);
      db.exec('COMMIT');
      return res.json({
        message: 'Bank slip reconciled against the CBE statement.',
        slip: verifiedSlip,
      });
    } catch (error) {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: error.message });
    }
  }
);

router.post(
  '/bank-slips/:slipId/reject',
  authenticateToken,
  authorizeRoles('accountant'),
  (req, res) => {
    const slipId = Number(req.params.slipId);
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
    if (!Number.isInteger(slipId) || slipId <= 0 || !note || note.length > 500) {
      return res.status(400).json({ error: 'Provide a valid slip ID and a rejection reason of 1-500 characters.' });
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      const slip = db.prepare(`
        SELECT id, member_id, account_type, amount, share_qty, share_balance_applied
        FROM bank_slips
        WHERE id = ? AND status IN ('submitted', 'submitted_for_verification', 'verified')
          AND transaction_type = 'deposit' AND system_reference GLOB ? AND expected_amount > 0
      `).get(slipId, SYSTEM_BANK_REFERENCE_GLOB);
      if (!slip) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'This bank slip cannot be rejected or has already been posted.' });
      }
      if (slip.account_type === 'share' && Number(slip.share_balance_applied) === 1) {
        const member = db.prepare('SELECT share_count, share_balance FROM members WHERE id = ?').get(slip.member_id);
        const currentShareCount = Number(member?.share_count);
        const currentShareBalance = Number(member?.share_balance);
        const reversedShareCount = currentShareCount - Number(slip.share_qty);
        const reversedShareBalance = Number((currentShareBalance - Number(slip.amount)).toFixed(2));
        if (
          !member ||
          !Number.isSafeInteger(currentShareCount) ||
          reversedShareCount < 0 ||
          !Number.isFinite(currentShareBalance) ||
          reversedShareBalance < 0
        ) {
          db.exec('ROLLBACK');
          return res.status(409).json({
            error: 'Member share capital has changed and this verified share slip cannot be safely reversed.',
          });
        }
        const reversal = db.prepare(`
          UPDATE members SET share_count = ?, share_balance = ?
          WHERE id = ? AND share_count = ? AND share_balance = ?
        `).run(
          reversedShareCount,
          reversedShareBalance,
          slip.member_id,
          member.share_count,
          member.share_balance
        );
        if (reversal.changes !== 1) {
          throw new Error('Member share capital changed while the verified slip was being rejected.');
        }
      }
      const result = db.prepare(`
        UPDATE bank_slips
        SET status = 'rejected', verification_note = ?
        WHERE id = ? AND status IN ('submitted', 'submitted_for_verification', 'verified') AND transaction_type = 'deposit'
          AND system_reference GLOB ? AND expected_amount > 0
      `).run(note, slipId, SYSTEM_BANK_REFERENCE_GLOB);
      if (result.changes !== 1) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'This bank slip cannot be rejected or has already been posted.' });
      }
      logAudit(req.user.id, 'BANK_SLIP_REJECTED', 'bank_slips', slipId, note);
      const rejectedSlip = db.prepare('SELECT * FROM bank_slips WHERE id = ?').get(slipId);
      db.exec('COMMIT');
      return res.json({
        message: 'Bank slip rejected.',
        slip: rejectedSlip,
      });
    } catch (error) {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: error.message });
    }
  }
);

const processSavingsTransaction = (
  req,
  res,
  approvalRequestId = null,
  bankSlipId = null,
  isInitialApplicationShare = false
) => {
  const {
    member_id, account_type, tx_type, amount, share_qty, payment_method,
    payroll_period, month_name, budget_year, reference_no, remarks, confirmed_amount,
  } = req.body;
  const memberId = Number(member_id);
  if (!Number.isInteger(memberId) || memberId <= 0) {
    return res.status(400).json({ error: 'A valid member_id is required.' });
  }
  if (!['regular_saving', 'non_regular_saving', 'share'].includes(account_type)) {
    return res.status(400).json({ error: 'Invalid account type.' });
  }
  if (!['deposit', 'withdrawal'].includes(tx_type)) {
    return res.status(400).json({ error: 'Transaction type must be deposit or withdrawal.' });
  }
  if (
    isInitialApplicationShare &&
    (account_type !== 'share' || tx_type !== 'deposit')
  ) {
    return res.status(400).json({ error: 'Initial application shares must be recorded as a share deposit.' });
  }
  if (req.user.role === 'member' && tx_type === 'deposit') {
    return res.status(403).json({
      error: 'Members cannot post deposits directly. Create and submit a reference-only bank slip for Accountant reconciliation.',
    });
  }
  if (approvalRequestId && tx_type === 'deposit') {
    return res.status(409).json({
      error: 'Legacy member deposit requests cannot be posted without CBE statement reconciliation. Ask the member to submit a bank slip.',
    });
  }
  if (bankSlipId && req.user.role !== 'accountant') {
    return res.status(403).json({ error: 'Only the Accountant can post a reconciled bank slip.' });
  }
  if (account_type === 'regular_saving' && tx_type === 'withdrawal') {
    return res.status(403).json({
      error: 'Withdrawals from Regular Saving are not permitted. Submit a withdrawal from Non-Regular Saving instead.',
    });
  }
  if (reference_no != null && typeof reference_no !== 'string') {
    return res.status(400).json({ error: 'Bank or payroll reference must be text.' });
  }
  const submittedBankReference = typeof reference_no === 'string' ? reference_no.trim() : '';
  if (submittedBankReference.length > 200) {
    return res.status(400).json({ error: 'Bank or payroll reference must be 200 characters or fewer.' });
  }
  const bankReference =
    req.user.role === 'member' && tx_type === 'withdrawal' ? '' : submittedBankReference;
  if (req.user.role === 'member') {
    const canPostSavings =
      ['regular_saving', 'non_regular_saving'].includes(account_type) &&
      ['deposit', 'withdrawal'].includes(tx_type);
    const canPurchaseShare = account_type === 'share' && tx_type === 'deposit';
    if (!canPostSavings && !canPurchaseShare) {
      return res.status(403).json({
        error: 'Members may deposit or withdraw savings, and may only deposit shares.',
      });
    }
  }
  const method = payment_method || 'payroll_deduction';
  if (!['payroll_deduction', 'bank_transfer', 'system'].includes(method)) {
    return res.status(400).json({ error: 'Invalid payment method.' });
  }
  if (req.user.role === 'member' && method !== 'bank_transfer') {
    return res.status(400).json({ error: 'Member-initiated transactions must use bank transfer.' });
  }
  const targetPeriod =
    account_type === 'regular_saving' || tx_type === 'withdrawal'
      ? resolveTargetPeriod(month_name, budget_year, payroll_period)
      : null;
  if (account_type === 'regular_saving' && !targetPeriod) {
    return res.status(400).json({
      error: 'Select a target calendar month and budget year for regular savings.',
    });
  }
  const transactionPayrollPeriod = targetPeriod
    ? `${targetPeriod.month_name}/${targetPeriod.budget_year}`
    : String(payroll_period || '').trim();
  if (
    account_type !== 'share' &&
    tx_type === 'deposit' &&
    method === 'payroll_deduction' &&
    !transactionPayrollPeriod
  ) {
    return res.status(400).json({ error: 'Payroll period is required for payroll saving deposits.' });
  }
  const savingSetting = {
    regular_saving: 'enable_regular_saving',
    non_regular_saving: 'enable_non_regular_saving',
  }[account_type];
  if (savingSetting && getSetting(savingSetting) !== 1) {
    return res.status(400).json({ error: 'This saving type is disabled in system settings.' });
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    let approvalRequest = null;
    if (approvalRequestId) {
      approvalRequest = db.prepare(`
        SELECT id, unit_share_price FROM member_transaction_requests
        WHERE id = ? AND status = 'pending' AND request_type = 'transaction'
      `).get(approvalRequestId);
      if (!approvalRequest) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'This member transaction request is no longer pending.' });
      }
    }
    let verifiedBankSlip = null;
    if (bankSlipId) {
      verifiedBankSlip = db.prepare(`
        SELECT * FROM bank_slips
        WHERE id = ? AND status = 'verified' AND transaction_type = 'deposit'
      `).get(bankSlipId);
      if (!verifiedBankSlip) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'This bank slip is no longer available for posting.' });
      }
    }
    const member = db.prepare('SELECT * FROM members WHERE id = ?').get(memberId);
    if (!member) {
      db.exec('ROLLBACK');
      return res.status(404).json({ error: 'Member not found.' });
    }
    if (req.user.role === 'member' && Number(member.user_id) !== Number(req.user.id)) {
      db.exec('ROLLBACK');
      return res.status(403).json({ error: 'You can only transact on your own account.' });
    }
    if (member.status !== 'active') {
      db.exec('ROLLBACK');
      return res.status(400).json({ error: 'Member is not active.' });
    }
    if (isInitialApplicationShare) {
      const requestedShareCount = Number(member.requested_share_count);
      if (
        !Number.isSafeInteger(requestedShareCount) ||
        requestedShareCount <= 0 ||
        Number(share_qty) !== requestedShareCount
      ) {
        db.exec('ROLLBACK');
        return res.status(409).json({
          error: 'The application share count is invalid or changed. Refresh the member list before recording payment.',
        });
      }
      const existingShareTransaction = db.prepare(`
        SELECT id FROM passbook_transactions
        WHERE member_id = ? AND account_type = 'share'
        LIMIT 1
      `).get(member.id);
      const existingShareLedger = db.prepare(`
        SELECT id FROM financial_ledger
        WHERE member_id = ? AND entry_type = 'income' AND category = 'share_capital'
        LIMIT 1
      `).get(member.id);
      const pendingShareRequest = db.prepare(`
        SELECT id FROM member_transaction_requests
        WHERE member_id = ? AND account_type = 'share'
          AND tx_type = 'deposit' AND status = 'pending'
        LIMIT 1
      `).get(member.id);
      const pendingShareSlip = db.prepare(`
        SELECT id FROM bank_slips
        WHERE member_id = ? AND account_type = 'share'
          AND transaction_type = 'deposit'
          AND status IN ('submitted', 'submitted_for_verification', 'verified')
        LIMIT 1
      `).get(member.id);
      const reusedBankReference = db.prepare(`
        SELECT id FROM financial_ledger
        WHERE lower(trim(bank_reference)) = lower(?)
        UNION ALL
        SELECT id FROM passbook_transactions
        WHERE lower(trim(reference_no)) = lower(?)
        UNION ALL
        SELECT id FROM bank_slips
        WHERE lower(trim(bank_reference)) = lower(?)
        LIMIT 1
      `).get(bankReference, bankReference, bankReference);
      if (
        Number(member.share_count) > 0 ||
        Number(member.share_balance) > 0 ||
        existingShareTransaction ||
        existingShareLedger ||
        pendingShareRequest ||
        pendingShareSlip ||
        reusedBankReference
      ) {
        db.exec('ROLLBACK');
        return res.status(409).json({
          error: reusedBankReference
            ? 'This bank/CBE reference has already been used. Verify the original entry before retrying.'
            : 'Share capital is already recorded or a share purchase is awaiting verification for this member.',
        });
      }
    }
    if (
      tx_type === 'withdrawal' &&
      ['regular_saving', 'non_regular_saving'].includes(account_type)
    ) {
      const withdrawalThreshold = getSetting('withdrawal_saving_limit_threshold');
      const availableSavings = Number((
        Number(member.regular_saving_balance ?? 0) +
        Number(member.non_regular_saving_balance ?? 0)
      ).toFixed(2));
      if (availableSavings < withdrawalThreshold) {
        db.exec('ROLLBACK');
        return res.status(400).json({
          error: `Combined savings must be at least ${withdrawalThreshold.toLocaleString()} ETB before a withdrawal.`,
        });
      }
    }
    const memberHasInitialShares =
      Number(member.share_count ?? 0) > 0 && Number(member.share_balance ?? 0) > 0;
    if (
      (req.user.role === 'member' || approvalRequestId || verifiedBankSlip) &&
      ['regular_saving', 'non_regular_saving'].includes(account_type) &&
      !memberHasInitialShares
    ) {
      db.exec('ROLLBACK');
      return res.status(400).json({
        error: 'Please purchase your initial share(s) first before starting savings.',
      });
    }
    let monthlyWindow =
      account_type === 'regular_saving'
        ? getMonthlyWindow(targetPeriod.month_name, targetPeriod.budget_year)
        : null;
    if (monthlyWindow && !monthlyWindow.is_open) {
      db.exec('ROLLBACK');
      return res.status(423).json({
        error: `The regular saving window for ${monthlyWindow.month_name}/${monthlyWindow.budget_year} is currently closed. Please wait for the chairperson to open it.`,
      });
    }
    if (account_type === 'regular_saving' && tx_type === 'deposit' && !memberHasInitialShares) {
      db.exec('ROLLBACK');
      return res.status(400).json({
        error: 'Member must purchase at least 1 share before starting regular saving.',
      });
    }

    const shareUnitPrice = verifiedBankSlip
      ? Number(verifiedBankSlip.unit_share_price)
      : approvalRequest
        ? Number(approvalRequest.unit_share_price)
        : getSetting('share_unit_price');
    const qty = account_type === 'share'
      ? isInitialApplicationShare
        ? Number(member.requested_share_count)
        : Number(share_qty)
      : 0;
    if (account_type === 'share' && (!Number.isSafeInteger(qty) || qty <= 0)) {
      db.exec('ROLLBACK');
      return res.status(400).json({ error: 'Share quantity must be a positive whole number.' });
    }
    const rawAmount = account_type === 'share' ? qty * shareUnitPrice : Number(amount);
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      db.exec('ROLLBACK');
      return res.status(400).json({ error: 'Amount must be greater than zero.' });
    }
    const txAmount = Number(rawAmount.toFixed(2));
    if (txAmount <= 0) {
      db.exec('ROLLBACK');
      return res.status(400).json({ error: 'Amount must be at least 0.01 ETB.' });
    }
    if (
      isInitialApplicationShare &&
      (
        confirmed_amount == null ||
        String(confirmed_amount).trim() === '' ||
        !Number.isFinite(Number(confirmed_amount)) ||
        Number(Number(confirmed_amount).toFixed(2)) !== txAmount
      )
    ) {
      db.exec('ROLLBACK');
      return res.status(409).json({
        error: 'The verified payment amount no longer matches the current share price. Refresh and verify the bank amount again.',
      });
    }
    if (
      verifiedBankSlip &&
      (
        Number(verifiedBankSlip.member_id) !== member.id ||
        verifiedBankSlip.account_type !== account_type ||
        Number(verifiedBankSlip.amount) !== txAmount ||
        verifiedBankSlip.bank_reference !== bankReference ||
        (account_type === 'share' && Number(verifiedBankSlip.share_qty) !== qty)
      )
    ) {
      db.exec('ROLLBACK');
      return res.status(409).json({ error: 'Verified slip data changed. Refresh the inbox and try again.' });
    }

    if (req.user.role === 'member') {
      if (
        tx_type === 'withdrawal' &&
        txAmount > Number((
          Number(member.regular_saving_balance ?? 0) +
          Number(member.non_regular_saving_balance ?? 0)
        ).toFixed(2))
      ) {
        db.exec('ROLLBACK');
        return res.status(400).json({ error: 'Insufficient combined savings balance for withdrawal.' });
      }
      if (
        tx_type === 'withdrawal' &&
        account_type === 'non_regular_saving' &&
        txAmount > Number(member.non_regular_saving_balance ?? 0)
      ) {
        if (!targetPeriod) {
          db.exec('ROLLBACK');
          return res.status(400).json({
            error: 'Select a target calendar month and budget year to withdraw from Regular savings.',
          });
        }
        monthlyWindow = getMonthlyWindow(targetPeriod.month_name, targetPeriod.budget_year);
        if (!monthlyWindow.is_open) {
          db.exec('ROLLBACK');
          return res.status(423).json({
            error: `The regular saving window for ${monthlyWindow.month_name}/${monthlyWindow.budget_year} is currently closed. Please wait for the chairperson to open it.`,
          });
        }
      }
      const result = db.prepare(`
        INSERT INTO member_transaction_requests (
          member_id, account_type, tx_type, amount, unit_share_price, share_qty,
          payment_method, payroll_period, reference_no, remarks, requested_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        member.id,
        account_type,
        tx_type,
        txAmount,
        account_type === 'share' ? shareUnitPrice : 0,
        account_type === 'share' ? qty : 0,
        method,
        transactionPayrollPeriod || null,
        bankReference || null,
        remarks || null,
        req.user.id
      );
      logAudit(
        req.user.id,
        'PASSBOOK_TX_REQUEST',
        'members',
        member.id,
        `${account_type} ${tx_type} request #${result.lastInsertRowid}: ${txAmount} ETB${targetPeriod ? ` for ${targetPeriod.month_name}/${targetPeriod.budget_year}` : ''}${bankReference ? `; bank reference ${bankReference}` : ''}`
      );
      db.exec('COMMIT');
      return res.status(202).json({
        status: 'pending',
        status_label: 'Pending Accountant / Bank Verification',
        request_id: result.lastInsertRowid,
        amount: txAmount,
        message: 'Transaction submitted for accountant / bank verification. Your balances will update after it is approved.',
      });
    }

    const balanceColumns = {
      regular_saving: 'regular_saving_balance',
      non_regular_saving: 'non_regular_saving_balance',
      share: 'share_balance',
    };
    const balanceColumn = balanceColumns[account_type];
    const currentBalance = Number(member[balanceColumn] ?? 0);
    const shareCapitalAppliedAtVerification = Boolean(
      account_type === 'share' &&
      verifiedBankSlip &&
      Number(verifiedBankSlip.share_balance_applied) === 1
    );
    if (account_type === 'share' && tx_type === 'withdrawal' && qty > member.share_count) {
      db.exec('ROLLBACK');
      return res.status(400).json({ error: 'Insufficient share balance for withdrawal.' });
    }
    const balanceUpdates = {};
    let ledgerTransactions;
    if (
      tx_type === 'withdrawal' &&
      ['regular_saving', 'non_regular_saving'].includes(account_type)
    ) {
      const otherAccountType =
        account_type === 'regular_saving' ? 'non_regular_saving' : 'regular_saving';
      const selectedBalance = Number(member[balanceColumn] ?? 0);
      const otherBalance = Number(member[balanceColumns[otherAccountType]] ?? 0);
      const selectedAvailable = Math.max(0, selectedBalance);
      const otherAvailable = Math.max(0, otherBalance);
      const totalAvailable = Number((selectedAvailable + otherAvailable).toFixed(2));
      if (txAmount > totalAvailable) {
        db.exec('ROLLBACK');
        return res.status(400).json({ error: 'Insufficient combined savings balance for withdrawal.' });
      }

      const selectedDebit = Math.min(txAmount, selectedAvailable);
      const otherDebit = Number((txAmount - selectedDebit).toFixed(2));
      if (otherDebit > 0 && otherAccountType === 'regular_saving') {
        if (getSetting('enable_regular_saving') !== 1) {
          db.exec('ROLLBACK');
          return res.status(400).json({ error: 'Regular saving is disabled in system settings.' });
        }
        if (!targetPeriod) {
          db.exec('ROLLBACK');
          return res.status(400).json({
            error: 'Select a target calendar month and budget year to withdraw from Regular savings.',
          });
        }
        monthlyWindow = getMonthlyWindow(targetPeriod.month_name, targetPeriod.budget_year);
        if (!monthlyWindow.is_open) {
          db.exec('ROLLBACK');
          return res.status(423).json({
            error: `The regular saving window for ${monthlyWindow.month_name}/${monthlyWindow.budget_year} is currently closed. Please wait for the chairperson to open it.`,
          });
        }
      }

      const selectedBalanceAfter = Number((selectedBalance - selectedDebit).toFixed(2));
      const otherBalanceAfter = Number((otherBalance - otherDebit).toFixed(2));
      balanceUpdates[account_type] = selectedBalanceAfter;
      ledgerTransactions = [];
      if (selectedDebit > 0) {
        ledgerTransactions.push({
          account_type,
          amount: selectedDebit,
          balance_after: selectedBalanceAfter,
        });
      }
      if (otherDebit > 0) {
        balanceUpdates[otherAccountType] = otherBalanceAfter;
        ledgerTransactions.push({
          account_type: otherAccountType,
          amount: otherDebit,
          balance_after: otherBalanceAfter,
        });
      }
    } else {
      if (tx_type === 'withdrawal' && txAmount > currentBalance) {
        db.exec('ROLLBACK');
        return res.status(400).json({ error: 'Insufficient balance for withdrawal.' });
      }
      const newBalance = shareCapitalAppliedAtVerification
        ? Number(verifiedBankSlip.new_balance)
        : Number(
          (tx_type === 'withdrawal' ? currentBalance - txAmount : currentBalance + txAmount).toFixed(2)
        );
      if (!shareCapitalAppliedAtVerification) {
        balanceUpdates[account_type] = newBalance;
      }
      ledgerTransactions = [{
        account_type,
        amount: txAmount,
        balance_after: newBalance,
      }];
    }

    for (const [updatedAccountType, updatedBalance] of Object.entries(balanceUpdates)) {
      db.prepare(`UPDATE members SET ${balanceColumns[updatedAccountType]} = ? WHERE id = ?`)
        .run(updatedBalance, member.id);
    }
    if (account_type === 'share' && qty > 0 && !shareCapitalAppliedAtVerification) {
      const newQty = tx_type === 'withdrawal' ? member.share_count - qty : member.share_count + qty;
      db.prepare('UPDATE members SET share_count = ? WHERE id = ?').run(newQty, member.id);
    }

    const insertTransaction = db.prepare(`
      INSERT INTO passbook_transactions (
        member_id, account_type, tx_type, unit_share_price, share_qty,
        amount, balance_after, payment_method, payroll_period, reference_no, remarks, recorded_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const issuedVouchers = [];
    let bankSlipTransactionId = null;
    let bankSlipVoucherId = null;
    let bankSlipPreviousBalance = null;
    let bankSlipNewBalance = null;
    const bankPayrollNote =
      approvalRequestId && tx_type === 'deposit' ? 'Bank Payroll Deduction' : null;
    for (const transaction of ledgerTransactions) {
      const transactionRemarks = bankPayrollNote || (
        transaction.account_type === account_type
          ? remarks || null
          : [
              remarks,
              `Additional amount debited from ${transaction.account_type.replace(/_/g, ' ')}`,
            ].filter(Boolean).join(' — ')
      );
      const insertedTransaction = insertTransaction.run(
        member.id,
        transaction.account_type,
        tx_type,
        transaction.account_type === 'share' ? shareUnitPrice : 0,
        transaction.account_type === 'share' ? qty : 0,
        transaction.amount,
        transaction.balance_after,
        method,
        transactionPayrollPeriod || null,
        bankReference || null,
        transactionRemarks,
        req.user.id
      );
      if (['deposit', 'withdrawal'].includes(tx_type)) {
        const voucher = issueVoucher({
          transactionId: Number(insertedTransaction.lastInsertRowid),
          memberId: member.id,
          accountType: transaction.account_type,
          transactionType: tx_type,
          amount: transaction.amount,
          description: transactionRemarks,
          bankReference,
          issuedBy: req.user.id,
        });
        issuedVouchers.push(voucher);
        if (verifiedBankSlip) {
          bankSlipTransactionId = Number(insertedTransaction.lastInsertRowid);
          bankSlipVoucherId = Number(voucher.id);
          bankSlipPreviousBalance = Number((Number(transaction.balance_after) - Number(transaction.amount)).toFixed(2));
          bankSlipNewBalance = Number(transaction.balance_after);
        } else if (tx_type === 'withdrawal') {
          const systemReference = createSystemBankReference();
          db.prepare(`
            INSERT INTO bank_slips (
              system_reference, bank_name, member_id, account_type, transaction_type,
              share_qty, month_name, budget_year, expected_amount, amount,
              previous_balance, new_balance, bank_reference, status,
              verified_by, verified_at, passbook_transaction_id, voucher_id
            ) VALUES (?, ?, ?, ?, 'withdrawal', ?, ?, ?, ?, ?, ?, ?, ?, 'vouchered', ?, CURRENT_TIMESTAMP, ?, ?)
          `).run(
            systemReference,
            getOfficialBankName(),
            member.id,
            transaction.account_type,
            transaction.account_type === 'share' ? qty : 0,
            targetPeriod?.month_name || null,
            targetPeriod?.budget_year || null,
            transaction.amount,
            transaction.amount,
            Number((Number(transaction.balance_after) + Number(transaction.amount)).toFixed(2)),
            transaction.balance_after,
            bankReference || null,
            req.user.id,
            Number(insertedTransaction.lastInsertRowid),
            Number(voucher.id)
          );
        }
      }
    }

    if (verifiedBankSlip) {
      const postedSlip = db.prepare(`
        UPDATE bank_slips
        SET status = 'vouchered', passbook_transaction_id = ?, voucher_id = ?,
          previous_balance = ?, new_balance = ?
        WHERE id = ? AND status = 'verified'
      `).run(
        bankSlipTransactionId,
        bankSlipVoucherId,
        bankSlipPreviousBalance,
        bankSlipNewBalance,
        verifiedBankSlip.id
      );
      if (postedSlip.changes !== 1) {
        throw new Error('Verified bank slip status changed before voucher posting completed.');
      }
      logAudit(
        req.user.id,
        'BANK_SLIP_POSTED',
        'bank_slips',
        verifiedBankSlip.id,
        `Posted reconciled bank slip ${verifiedBankSlip.system_reference} as voucher ${issuedVouchers[0]?.voucher_no || ''}`
      );
    }

    if (account_type === 'share' && tx_type === 'deposit') {
      const shareCapitalDescription = isInitialApplicationShare
        ? `Initial share purchase verified from membership application (${qty} share${qty === 1 ? '' : 's'}) for ${member.member_code} (${member.full_name})`
        : `Share capital purchase (${qty} share${qty === 1 ? '' : 's'}) for ${member.member_code} (${member.full_name})`;
      db.prepare(`
        INSERT INTO financial_ledger (
          entry_type, category, amount, description, bank_reference, recorded_by, member_id,
          affects_treasury
        ) VALUES ('income', 'share_capital', ?, ?, ?, ?, ?, 1)
      `).run(
        txAmount,
        shareCapitalDescription,
        bankReference || null,
        req.user.id,
        member.id
      );
    }

    const ledgerSummary = ledgerTransactions
      .map((transaction) => `${transaction.account_type}: ${transaction.amount}`)
      .join(', ');
    logAudit(
      req.user.id,
      'PASSBOOK_TX',
      'members',
      member.id,
      `${account_type} ${tx_type}: ${txAmount}; ledger entries ${ledgerSummary}${bankPayrollNote ? `; note: ${bankPayrollNote}` : ''}${bankReference ? `; bank reference ${bankReference}` : ''}${monthlyWindow ? ` during saving window ${monthlyWindow.month_name}/${monthlyWindow.budget_year}` : ''}`
    );
    if (approvalRequestId) {
      const reviewed = db.prepare(`
        UPDATE member_transaction_requests
        SET status = 'approved', reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'pending'
      `).run(req.user.id, approvalRequestId);
      if (reviewed.changes !== 1) {
        throw new Error('Member transaction request status changed during approval.');
      }
    }
    const totalBalanceAfter = Number((
      Number(balanceUpdates.regular_saving ?? member.regular_saving_balance ?? 0) +
      Number(balanceUpdates.non_regular_saving ?? member.non_regular_saving_balance ?? 0) +
      Number(balanceUpdates.share ?? member.share_balance ?? 0)
    ).toFixed(2));
    const postedBankSlip = verifiedBankSlip
      ? db.prepare('SELECT * FROM bank_slips WHERE id = ?').get(verifiedBankSlip.id)
      : undefined;
    db.exec('COMMIT');
    res.status(201).json({
      message: 'Transaction recorded.',
      amount: txAmount,
      balance_after: balanceUpdates[account_type] ??
        (shareCapitalAppliedAtVerification ? Number(verifiedBankSlip.new_balance) : undefined),
      total_balance_after: totalBalanceAfter,
      debit_breakdown: tx_type === 'withdrawal' ? ledgerTransactions : undefined,
      vouchers: issuedVouchers,
      bank_slip: postedBankSlip,
    });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
};

router.post(
  '/members/:memberId/initial-shares',
  authenticateToken,
  authorizeRoles('finance', 'accountant', 'chairperson'),
  (req, res) => {
    const memberId = Number(req.params.memberId);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const shareQty = Number(body.share_qty);
    const confirmedAmount = Number(body.confirmed_amount);
    const referenceNo = typeof body.reference_no === 'string' ? body.reference_no.trim() : '';
    const note = typeof body.remarks === 'string' ? body.remarks.trim() : '';

    if (!Number.isSafeInteger(memberId) || memberId <= 0) {
      return res.status(400).json({ error: 'A valid member ID is required.' });
    }
    if (!Number.isSafeInteger(shareQty) || shareQty <= 0) {
      return res.status(400).json({ error: 'A valid application share count is required.' });
    }
    if (!Number.isFinite(confirmedAmount) || confirmedAmount <= 0) {
      return res.status(400).json({ error: 'Confirm the verified initial share payment amount.' });
    }
    if (!referenceNo || referenceNo.length > 200) {
      return res.status(400).json({ error: 'A bank/CBE reference of 1-200 characters is required.' });
    }
    if (body.confirmed !== true) {
      return res.status(400).json({ error: 'Confirm that the payment was reconciled against the bank record.' });
    }
    if (note.length > 500) {
      return res.status(400).json({ error: 'Remarks must be 500 characters or fewer.' });
    }

    return processSavingsTransaction({
      user: req.user,
      body: {
        member_id: memberId,
        account_type: 'share',
        tx_type: 'deposit',
        share_qty: shareQty,
        payment_method: 'bank_transfer',
        reference_no: referenceNo,
        remarks: [
          'Initial share purchase verified from membership application',
          note,
        ].filter(Boolean).join(' — '),
        confirmed_amount: confirmedAmount,
        confirmed: true,
      },
    }, res, null, null, true);
  }
);

router.post(
  '/bank-slips/:slipId/post',
  authenticateToken,
  authorizeRoles('accountant'),
  (req, res) => {
    const slipId = Number(req.params.slipId);
    if (!Number.isInteger(slipId) || slipId <= 0) {
      return res.status(400).json({ error: 'A valid bank slip ID is required.' });
    }
    const slip = db.prepare(`
      SELECT * FROM bank_slips
      WHERE id = ? AND status = 'verified' AND transaction_type = 'deposit'
    `).get(slipId);
    if (!slip) {
      return res.status(409).json({ error: 'Select a bank slip reconciled against the CBE statement.' });
    }
    return processSavingsTransaction({
      user: req.user,
      body: {
        member_id: slip.member_id,
        account_type: slip.account_type,
        tx_type: 'deposit',
        amount: slip.amount,
        share_qty: slip.share_qty,
        payment_method: 'bank_transfer',
        payroll_period: slip.month_name && slip.budget_year
          ? `${slip.month_name}/${slip.budget_year}`
          : '',
        month_name: slip.month_name,
        budget_year: slip.budget_year,
        reference_no: slip.bank_reference,
        remarks: `CBE-reconciled deposit from bank slip ${slip.system_reference}`,
      },
    }, res, null, slip.id);
  }
);

router.post(
  '/transaction',
  authenticateToken,
  authorizeRoles('accountant', 'chairperson', 'member'),
  (req, res) => processSavingsTransaction(req, res)
);

const handleTransactionType = (txType) => (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  return processSavingsTransaction({
    user: req.user,
    body: { ...body, tx_type: txType },
  }, res);
};

transactionsRouter.post(
  '/deposit',
  authenticateToken,
  authorizeRoles('accountant', 'chairperson', 'member'),
  handleTransactionType('deposit')
);
transactionsRouter.post(
  '/withdrawal',
  authenticateToken,
  authorizeRoles('accountant', 'chairperson', 'member'),
  handleTransactionType('withdrawal')
);

router.get(
  '/pending-transactions',
  authenticateToken,
  authorizeRoles('accountant', 'chairperson'),
  (req, res) => {
    const requests = db.prepare(`
      SELECT r.*, m.member_code, m.full_name AS member_name,
        m.monthly_regular_saving AS current_monthly_regular_saving,
        u.full_name AS requested_by_name
      FROM member_transaction_requests r
      JOIN members m ON r.member_id = m.id
      LEFT JOIN users u ON r.requested_by = u.id
      WHERE r.status = 'pending'
        AND (? = 'chairperson' OR r.request_type != 'saving_plan')
      ORDER BY r.created_at ASC, r.id ASC
    `).all(req.user.role);
    res.json(requests);
  }
);

router.get(
  '/amount-change-requests',
  authenticateToken,
  authorizeRoles('member', 'chairperson'),
  (req, res) => {
    if (req.user.role === 'member') {
      const member = db.prepare(`
        SELECT m.id, m.status, m.phone, m.monthly_regular_saving,
          m.monthly_saving_percentage,
          COALESCE(NULLIF(m.monthly_salary, 0), u.monthly_salary, m.monthly_salary) AS monthly_salary
        FROM members m
        LEFT JOIN users u ON u.id = m.user_id
        WHERE m.user_id = ?
      `).get(req.user.id);
      if (!member) {
        return res.status(404).json({ error: 'Your member record could not be found.' });
      }
      const requests = db.prepare(`
        SELECT r.id, r.phone, r.previous_amount, r.requested_amount, r.status,
          r.approved_at, r.reviewed_at, r.rejection_reason, r.created_at,
          m.member_code, m.full_name AS member_name, m.phone AS member_phone,
          m.monthly_regular_saving AS current_amount
        FROM saving_amount_change_requests r
        JOIN members m ON m.id = r.member_id
        WHERE r.member_id = ?
        ORDER BY r.created_at DESC, r.id DESC
      `).all(member.id);
      return res.json({
        current_amount: getEffectiveSavingAmount(member),
        phone: member.phone,
        member_status: member.status,
        requests,
      });
    }

    const requests = db.prepare(`
      SELECT r.id, r.phone, r.previous_amount, r.requested_amount, r.status,
        r.approved_at, r.reviewed_at, r.rejection_reason, r.created_at,
        r.phone_verified_at, m.id AS member_id, m.member_code,
        m.full_name AS member_name, m.phone AS member_phone,
        m.monthly_regular_saving, m.monthly_saving_percentage,
        COALESCE(NULLIF(m.monthly_salary, 0), member_user.monthly_salary, m.monthly_salary) AS monthly_salary,
        requester.full_name AS requester_name
      FROM saving_amount_change_requests r
      JOIN members m ON m.id = r.member_id
      LEFT JOIN users requester ON requester.id = r.requested_by
      LEFT JOIN users member_user ON member_user.id = m.user_id
      ORDER BY
        CASE r.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,
        r.created_at DESC, r.id DESC
    `).all().map((request) => ({
      ...request,
      current_amount: getEffectiveSavingAmount(request),
    }));
    return res.json({ requests });
  }
);

router.post(
  '/amount-change-requests',
  authenticateToken,
  authorizeRoles('member'),
  (req, res) => {
    const rawAmount = req.body?.requested_amount;
    if (
      !['number', 'string'].includes(typeof rawAmount) ||
      String(rawAmount).trim() === ''
    ) {
      return res.status(400).json({ error: 'Enter the new monthly saving amount.' });
    }
    const requestedAmount = Number(rawAmount);
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    const normalizedPhone = normalizePhone(phone);
    if (!normalizedPhone) {
      return res.status(400).json({ error: 'Enter a valid Ethiopian mobile phone number.' });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      const member = db.prepare(`
        SELECT m.id, m.user_id, m.member_code, m.full_name, m.phone, m.status,
          m.monthly_regular_saving, m.monthly_saving_type, m.monthly_saving_percentage,
          COALESCE(NULLIF(m.monthly_salary, 0), u.monthly_salary, m.monthly_salary) AS monthly_salary,
          m.share_count, m.share_balance
        FROM members m
        LEFT JOIN users u ON u.id = m.user_id
        WHERE m.user_id = ?
      `).get(req.user.id);
      if (!member) {
        db.exec('ROLLBACK');
        return res.status(404).json({ error: 'Your member record could not be found.' });
      }
      if (!['active', 'approved'].includes(String(member.status || '').trim().toLowerCase())) {
        db.exec('ROLLBACK');
        return res.status(403).json({ error: 'Only approved active members can request a saving amount change.' });
      }
      if (normalizedPhone !== normalizePhone(member.phone)) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'The phone number must match your approved member record.' });
      }
      const amountError = validateSavingAmount(member, requestedAmount);
      if (amountError) {
        db.exec('ROLLBACK');
        return res.status(400).json({ error: amountError });
      }

      const previousAmount = getEffectiveSavingAmount(member);
      const roundedPreviousAmount = Number(previousAmount.toFixed(2));
      const roundedRequestedAmount = Number(requestedAmount.toFixed(2));
      if (roundedPreviousAmount === roundedRequestedAmount) {
        db.exec('ROLLBACK');
        return res.status(400).json({ error: 'The requested saving amount must differ from the current amount.' });
      }
      const existingRequest = db.prepare(`
        SELECT id FROM saving_amount_change_requests
        WHERE member_id = ? AND status = 'pending'
        LIMIT 1
      `).get(member.id);
      if (existingRequest) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'You already have a pending saving amount change request.' });
      }
      const existingSavingPlanRequest = db.prepare(`
        SELECT id FROM member_transaction_requests
        WHERE member_id = ? AND request_type = 'saving_plan' AND status = 'pending'
        LIMIT 1
      `).get(member.id);
      if (existingSavingPlanRequest) {
        db.exec('ROLLBACK');
        return res.status(409).json({
          error: 'A monthly saving plan request is already pending for this member.',
        });
      }

      const result = db.prepare(`
        INSERT INTO saving_amount_change_requests (
          member_id, requested_by, phone, previous_amount, requested_amount
        ) VALUES (?, ?, ?, ?, ?)
      `).run(
        member.id,
        req.user.id,
        phone,
        roundedPreviousAmount,
        roundedRequestedAmount
      );
      logAudit(
        req.user.id,
        'SAVING_AMOUNT_CHANGE_REQUEST',
        'saving_amount_change_requests',
        result.lastInsertRowid,
        `Member ${member.member_code} requested monthly saving change from ${roundedPreviousAmount} ETB to ${roundedRequestedAmount} ETB`
      );
      db.exec('COMMIT');
      return res.status(201).json({
        request_id: result.lastInsertRowid,
        status: 'pending',
        previous_amount: roundedPreviousAmount,
        requested_amount: roundedRequestedAmount,
        message: 'Saving amount change request submitted for Chairperson approval.',
      });
    } catch (error) {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: error.message });
    }
  }
);

router.post(
  '/amount-change-requests/:requestId/review',
  authenticateToken,
  authorizeRoles('chairperson'),
  (req, res) => {
    const requestId = Number(req.params.requestId);
    const decision = req.body?.decision;
    const verifiedPhone = typeof req.body?.verified_phone === 'string'
      ? req.body.verified_phone.trim()
      : '';
    const rejectionReason = typeof req.body?.rejection_reason === 'string'
      ? req.body.rejection_reason.trim()
      : '';
    if (!Number.isSafeInteger(requestId) || requestId < 1) {
      return res.status(400).json({ error: 'A valid saving amount request ID is required.' });
    }
    if (!['approve', 'reject'].includes(decision)) {
      return res.status(400).json({ error: 'Decision must be approve or reject.' });
    }
    if (decision === 'approve' && !normalizePhone(verifiedPhone)) {
      return res.status(400).json({ error: 'Enter the member phone number to verify before approval.' });
    }
    if (decision === 'reject' && (
      !rejectionReason ||
      rejectionReason.length > 500 ||
      /[\u0000-\u001f\u007f]/.test(rejectionReason)
    )) {
      return res.status(400).json({ error: 'Enter a rejection reason of 500 characters or fewer.' });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      const request = db.prepare(`
        SELECT r.*, m.member_code, m.full_name, m.phone AS member_phone,
        m.status AS member_status, m.monthly_regular_saving, m.monthly_saving_percentage,
        COALESCE(NULLIF(m.monthly_salary, 0), member_user.monthly_salary, m.monthly_salary) AS monthly_salary,
        m.monthly_saving_type, m.share_count, m.share_balance
        FROM saving_amount_change_requests r
        JOIN members m ON m.id = r.member_id
        LEFT JOIN users member_user ON member_user.id = m.user_id
        WHERE r.id = ? AND r.status = 'pending'
      `).get(requestId);
      if (!request) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'This saving amount request is no longer pending.' });
      }

      if (decision === 'approve') {
        if (!['active', 'approved'].includes(String(request.member_status || '').trim().toLowerCase())) {
          db.exec('ROLLBACK');
          return res.status(409).json({ error: 'Only active approved members can have saving amounts changed.' });
        }
        const normalizedMemberPhone = normalizePhone(request.member_phone);
        const normalizedRequestPhone = normalizePhone(request.phone);
        if (
          !normalizedMemberPhone ||
          normalizePhone(verifiedPhone) !== normalizedMemberPhone ||
          normalizedRequestPhone !== normalizedMemberPhone
        ) {
          db.exec('ROLLBACK');
          return res.status(409).json({
            error: 'The verified phone must match both the member record and the phone submitted with the request.',
          });
        }
        if (
          getEffectiveSavingAmount(request) !== Number(Number(request.previous_amount).toFixed(2))
        ) {
          db.exec('ROLLBACK');
          return res.status(409).json({
            error: 'The member saving amount changed after this request was submitted. Submit a new request.',
          });
        }
        const amountError = validateSavingAmount(request, Number(request.requested_amount));
        if (amountError) {
          db.exec('ROLLBACK');
          return res.status(409).json({ error: amountError });
        }

        db.prepare(`
          UPDATE members
          SET monthly_regular_saving = ?, monthly_saving_percentage = NULL,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(Number(request.requested_amount), request.member_id);
        db.prepare(`
          UPDATE saving_amount_change_requests
          SET status = 'approved', approved_by = ?, approved_at = CURRENT_TIMESTAMP,
            phone_verified_by = ?, phone_verified_at = CURRENT_TIMESTAMP,
            reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status = 'pending'
        `).run(req.user.id, req.user.id, req.user.id, requestId);
        logAudit(
          req.user.id,
          'SAVING_AMOUNT_CHANGE_APPROVED',
          'saving_amount_change_requests',
          requestId,
          `Approved member ${request.member_code} monthly saving change from ${Number(request.previous_amount)} ETB to ${Number(request.requested_amount)} ETB after phone verification`
        );
        const approvedAt = db.prepare(`
          SELECT approved_at FROM saving_amount_change_requests WHERE id = ?
        `).get(requestId).approved_at;
        db.exec('COMMIT');
        return res.json({
          request_id: requestId,
          status: 'approved',
          approved_at: approvedAt,
          effective_from: approvedAt,
          message: `Saving amount approved. ${Number(request.requested_amount)} ETB will apply to future savings deductions.`,
        });
      }

      db.prepare(`
        UPDATE saving_amount_change_requests
        SET status = 'rejected', rejection_reason = ?, reviewed_by = ?,
          reviewed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'pending'
      `).run(rejectionReason, req.user.id, requestId);
      logAudit(
        req.user.id,
        'SAVING_AMOUNT_CHANGE_REJECTED',
        'saving_amount_change_requests',
        requestId,
        `Rejected member ${request.member_code} saving amount change request: ${rejectionReason}`
      );
      db.exec('COMMIT');
      return res.json({
        request_id: requestId,
        status: 'rejected',
        message: 'Saving amount change request rejected.',
      });
    } catch (error) {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: error.message });
    }
  }
);

router.get(
  '/withdrawal-requests',
  authenticateToken,
  authorizeRoles('member', 'chairperson', 'accountant'),
  (req, res) => {
    const memberFilter = req.user.role === 'member' ? 'AND m.user_id = ?' : '';
    const statusFilter = req.user.role === 'accountant'
      ? "AND r.status = 'Approved' AND r.disbursed_at IS NULL"
      : '';
    const requests = db.prepare(`
      SELECT r.*, m.member_code, m.full_name AS member_name,
        m.regular_saving_balance, m.non_regular_saving_balance,
        reviewer.full_name AS reviewed_by_name,
        disburser.full_name AS disbursed_by_name,
        v.voucher_no
      FROM saving_withdrawal_requests r
      JOIN members m ON r.member_id = m.id
      LEFT JOIN users reviewer ON r.reviewed_by = reviewer.id
      LEFT JOIN users disburser ON r.disbursed_by = disburser.id
      LEFT JOIN financial_vouchers v ON r.voucher_id = v.id
      WHERE 1 = 1 ${memberFilter} ${statusFilter}
      ORDER BY
        CASE r.status WHEN 'Pending' THEN 0 WHEN 'Approved' THEN 1 ELSE 2 END,
        r.created_at DESC, r.id DESC
    `).all(...(req.user.role === 'member' ? [req.user.id] : []));
    res.json(requests);
  }
);

router.post(
  '/withdrawal-requests',
  authenticateToken,
  authorizeRoles('member'),
  (req, res) => res.status(403).json({
    error: 'Withdrawals from Regular Saving are not permitted. Submit a withdrawal from Non-Regular Saving instead.',
  })
);

router.post(
  '/withdrawal-requests/:requestId/review',
  authenticateToken,
  authorizeRoles('chairperson'),
  (req, res) => {
    const requestId = Number(req.params.requestId);
    const decision = req.body.decision;
    const reviewNote = decision === 'approve' && typeof req.body.review_note === 'string'
      ? req.body.review_note.trim()
      : '';
    const rejectionReason = decision === 'reject'
      ? String(req.body.rejection_reason ?? req.body.review_note ?? '').trim()
      : '';
    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({ error: 'A valid withdrawal request ID is required.' });
    }
    if (!['approve', 'reject'].includes(decision)) {
      return res.status(400).json({ error: 'Decision must be approve or reject.' });
    }
    if (decision === 'reject' && !rejectionReason) {
      return res.status(400).json({ error: 'A reason is required when rejecting a withdrawal request.' });
    }
    if (decision === 'approve') {
      return res.status(403).json({
        error: 'Withdrawals from Regular Saving are not permitted. Submit a withdrawal from Non-Regular Saving instead.',
      });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      const request = db.prepare(`
        SELECT r.*, m.status AS member_status, m.regular_saving_balance,
          m.non_regular_saving_balance
        FROM saving_withdrawal_requests r
        JOIN members m ON r.member_id = m.id
        WHERE r.id = ? AND r.status = 'Pending'
      `).get(requestId);
      if (!request) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'This withdrawal request is no longer pending.' });
      }
      let thresholdException = Boolean(request.threshold_exception);
      const nextStatus = decision === 'approve' ? 'Approved' : 'Rejected';
      db.prepare(`
        UPDATE saving_withdrawal_requests
        SET status = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP, review_note = ?,
            rejection_reason = ?,
            threshold_exception = CASE WHEN ? = 'Approved' THEN ? ELSE threshold_exception END
        WHERE id = ? AND status = 'Pending'
      `).run(
        nextStatus,
        req.user.id,
        reviewNote || null,
        rejectionReason || null,
        nextStatus,
        thresholdException ? 1 : 0,
        requestId
      );
      logAudit(
        req.user.id,
        decision === 'approve' ? 'SAVING_WITHDRAWAL_APPROVED' : 'SAVING_WITHDRAWAL_REJECTED',
        'saving_withdrawal_requests',
        requestId,
        `${decision === 'approve' ? 'Approved' : 'Rejected'} ${Number(request.amount).toLocaleString()} ETB request for member ${request.member_id}${reviewNote || rejectionReason ? `: ${reviewNote || rejectionReason}` : ''}`
      );
      db.exec('COMMIT');
      return res.json({
        request_id: requestId,
        status: nextStatus,
        message: decision === 'approve'
          ? 'Request approved and queued for Accountant disbursement.'
          : 'Request rejected.',
      });
    } catch (error) {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: error.message });
    }
  }
);

router.post(
  '/withdrawal-requests/:requestId/disburse',
  authenticateToken,
  authorizeRoles('accountant'),
  (req, res) => {
    const requestId = Number(req.params.requestId);
    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({ error: 'A valid withdrawal request ID is required.' });
    }
    return res.status(403).json({
      error: 'Withdrawals from Regular Saving are not permitted. Submit a withdrawal from Non-Regular Saving instead.',
    });
  }
);

router.post(
  '/transaction-requests/:requestId/review',
  authenticateToken,
  authorizeRoles('accountant', 'chairperson'),
  (req, res) => {
    const requestId = Number(req.params.requestId);
    const decision = req.body.decision;
    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({ error: 'A valid transaction request ID is required.' });
    }
    if (!['approve', 'reject'].includes(decision)) {
      return res.status(400).json({ error: 'Decision must be approve or reject.' });
    }

    if (decision === 'reject') {
      const rejectionReason = String(req.body.rejection_reason || '').trim();
      db.exec('BEGIN IMMEDIATE');
      try {
        const request = db.prepare(`
          SELECT id, member_id, request_type FROM member_transaction_requests
          WHERE id = ? AND status = 'pending'
        `).get(requestId);
        if (!request) {
          db.exec('ROLLBACK');
          return res.status(409).json({ error: 'This member transaction request is no longer pending.' });
        }
        if (request.request_type === 'saving_plan' && req.user.role !== 'chairperson') {
          db.exec('ROLLBACK');
          return res.status(403).json({ error: 'Regular saving plan changes require Chairperson approval.' });
        }
        db.prepare(`
          UPDATE member_transaction_requests
          SET status = 'rejected', rejection_reason = ?, reviewed_by = ?,
              reviewed_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status = 'pending'
        `).run(rejectionReason || null, req.user.id, requestId);
        logAudit(
          req.user.id,
          'MEMBER_TRANSACTION_REJECTED',
          'members',
          request.member_id,
          `Rejected member ${request.request_type} request #${requestId}${rejectionReason ? `: ${rejectionReason}` : ''}`
        );
        db.exec('COMMIT');
        return res.json({ status: 'rejected', request_id: requestId });
      } catch (err) {
        db.exec('ROLLBACK');
        return res.status(500).json({ error: err.message });
      }
    }

    const request = db.prepare(`
      SELECT * FROM member_transaction_requests
      WHERE id = ? AND status = 'pending'
    `).get(requestId);
    if (!request) {
      return res.status(409).json({ error: 'This member transaction request is no longer pending.' });
    }
    if (request.account_type === 'regular_saving' && request.tx_type === 'withdrawal') {
      return res.status(403).json({
        error: 'Withdrawals from Regular Saving are not permitted. Submit a withdrawal from Non-Regular Saving instead.',
      });
    }
    if (request.request_type === 'saving_plan' && req.user.role !== 'chairperson') {
      return res.status(403).json({ error: 'Regular saving plan changes require Chairperson approval.' });
    }

    if (request.request_type === 'saving_plan') {
      db.exec('BEGIN IMMEDIATE');
      try {
        const currentRequest = db.prepare(`
          SELECT * FROM member_transaction_requests
          WHERE id = ? AND status = 'pending' AND request_type = 'saving_plan'
        `).get(requestId);
        if (!currentRequest) {
          db.exec('ROLLBACK');
          return res.status(409).json({ error: 'This member transaction request is no longer pending.' });
        }
        const member = db.prepare('SELECT * FROM members WHERE id = ?').get(currentRequest.member_id);
        if (!member || member.status !== 'active') {
          db.exec('ROLLBACK');
          return res.status(400).json({ error: 'Only active members can start a saving plan.' });
        }
        const amountChangeRequest = db.prepare(`
          SELECT id FROM saving_amount_change_requests
          WHERE member_id = ? AND status = 'pending'
          LIMIT 1
        `).get(member.id);
        if (amountChangeRequest) {
          db.exec('ROLLBACK');
          return res.status(409).json({
            error: 'A saving amount change request is pending. Review it before approving another saving plan change.',
          });
        }
        if (!['regular_saving', 'non_regular_saving'].includes(currentRequest.account_type)) {
          db.exec('ROLLBACK');
          return res.status(400).json({ error: 'Invalid saving type in request.' });
        }
        const savingSetting = currentRequest.account_type === 'regular_saving'
          ? 'enable_regular_saving'
          : 'enable_non_regular_saving';
        if (getSetting(savingSetting) !== 1) {
          db.exec('ROLLBACK');
          return res.status(400).json({ error: 'This saving type is disabled in system settings.' });
        }
        const savingAmount = Number(currentRequest.monthly_regular_saving);
        const minimumMonthlySaving = getSetting('min_monthly_saving');
        if (
          !Number.isFinite(savingAmount) ||
          savingAmount < 0 ||
          (savingAmount > 0 && savingAmount < minimumMonthlySaving)
        ) {
          db.exec('ROLLBACK');
          return res.status(400).json({
            error: `Monthly saving plan must be 0 or at least ${minimumMonthlySaving} ETB.`,
          });
        }
        if (
          savingAmount > 0 &&
          (Number(member.share_count ?? 0) <= 0 || Number(member.share_balance ?? 0) <= 0)
        ) {
          db.exec('ROLLBACK');
          return res.status(400).json({
            error: 'Member must purchase at least 1 share before starting a saving plan.',
          });
        }
        db.prepare(`
          UPDATE members
          SET monthly_regular_saving = ?, monthly_saving_type = ?, interest_preference = ?
          WHERE id = ?
        `).run(
          savingAmount,
          currentRequest.account_type,
          currentRequest.interest_preference || member.interest_preference || 'conventional',
          member.id
        );
        const reviewed = db.prepare(`
          UPDATE member_transaction_requests
          SET status = 'approved', reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status = 'pending'
        `).run(req.user.id, requestId);
        if (reviewed.changes !== 1) {
          throw new Error('Member saving plan request status changed during approval.');
        }
        logAudit(
          req.user.id,
          'SAVING_PLAN_APPROVED',
          'members',
          member.id,
          `Approved monthly ${currentRequest.account_type} payroll deduction for ${currentRequest.payroll_period || 'no target period'} to ${savingAmount} ETB from request #${requestId}; member salary ${Number(member.monthly_salary || 0)} ETB; execution remains with Finance payroll`
        );
        db.exec('COMMIT');
        return res.json({
          status: 'approved',
          request_id: requestId,
          message: `Monthly payroll deduction approved at ${savingAmount} ETB. The new amount will apply to future payroll deductions.`,
        });
      } catch (err) {
        db.exec('ROLLBACK');
        return res.status(500).json({ error: err.message });
      }
    }

    return processSavingsTransaction({
      user: req.user,
      body: {
        member_id: request.member_id,
        account_type: request.account_type,
        tx_type: request.tx_type,
        amount: request.amount,
        share_qty: request.share_qty,
        payment_method: request.payment_method,
        payroll_period: request.payroll_period,
        reference_no: request.reference_no,
        remarks: request.remarks,
      },
    }, res, requestId);
  }
);

router.patch(
  '/:memberId/saving-plan',
  authenticateToken,
  authorizeRoles('member'),
  (req, res) => {
    const memberId = Number(req.params.memberId);
    if (!Number.isInteger(memberId) || memberId <= 0) {
      return res.status(400).json({ error: 'A valid member ID is required.' });
    }
    if (req.body.reference_no != null && typeof req.body.reference_no !== 'string') {
      return res.status(400).json({ error: 'Bank or payroll reference must be text.' });
    }
    const submittedBankReference = typeof req.body.reference_no === 'string'
      ? req.body.reference_no.trim()
      : '';
    if (submittedBankReference.length > 200) {
      return res.status(400).json({ error: 'Bank or payroll reference must be 200 characters or fewer.' });
    }
    const bankReference = req.user.role === 'member' ? '' : submittedBankReference;

    db.exec('BEGIN IMMEDIATE');
    try {
      const member = db.prepare('SELECT * FROM members WHERE id = ?').get(memberId);
      if (!member) {
        db.exec('ROLLBACK');
        return res.status(404).json({ error: 'Member not found.' });
      }
      if (req.user.role === 'member' && Number(member.user_id) !== Number(req.user.id)) {
        db.exec('ROLLBACK');
        return res.status(403).json({ error: 'You can only update your own saving plan.' });
      }
      if (member.status !== 'active') {
        db.exec('ROLLBACK');
        return res.status(400).json({ error: 'Only active members can start a saving plan.' });
      }
      const memberHasInitialShares =
        Number(member.share_count ?? 0) > 0 && Number(member.share_balance ?? 0) > 0;
      const requestedMonthlySaving = Number(req.body.monthly_regular_saving);
      if (req.user.role === 'member' && !memberHasInitialShares && requestedMonthlySaving > 0) {
        db.exec('ROLLBACK');
        return res.status(400).json({
          error: 'Please purchase your initial share(s) first before starting savings.',
        });
      }
      const rawSavingPlan = req.body.monthly_regular_saving;
      const monthlyRegularSaving = Number(rawSavingPlan);
      const savingType = req.body.account_type || 'regular_saving';
      const minimumMonthlySaving = getSetting('min_monthly_saving');
      const interestPreference =
        req.body.interest_preference ?? member.interest_preference ?? 'conventional';
      const targetPeriod = savingType === 'regular_saving'
        ? resolveTargetPeriod(
            req.body.month_name,
            req.body.budget_year,
            req.body.payroll_period
          )
        : null;
      const balanceColumns = {
        regular_saving: 'regular_saving_balance',
        non_regular_saving: 'non_regular_saving_balance',
      };
      const balanceColumn = balanceColumns[savingType];
      if (
        rawSavingPlan == null ||
        String(rawSavingPlan).trim() === '' ||
        !Number.isFinite(monthlyRegularSaving) ||
        monthlyRegularSaving < 0 ||
        (monthlyRegularSaving > 0 && monthlyRegularSaving < minimumMonthlySaving)
      ) {
        db.exec('ROLLBACK');
        return res.status(400).json({
          error: `Monthly saving plan must be 0 or at least ${minimumMonthlySaving} ETB.`,
        });
      }
      if (!balanceColumn) {
        db.exec('ROLLBACK');
        return res.status(400).json({ error: 'Invalid saving type.' });
      }
      if (!['conventional', 'interest_free'].includes(interestPreference)) {
        db.exec('ROLLBACK');
        return res.status(400).json({ error: 'Invalid savings interest preference.' });
      }
      const savingSetting = {
        regular_saving: 'enable_regular_saving',
        non_regular_saving: 'enable_non_regular_saving',
      }[savingType];
      if (getSetting(savingSetting) !== 1) {
        db.exec('ROLLBACK');
        return res.status(400).json({ error: 'This saving type is disabled in system settings.' });
      }
      if (savingType === 'regular_saving' && !targetPeriod) {
        db.exec('ROLLBACK');
        return res.status(400).json({
          error: 'Select a target calendar month and budget year for regular savings.',
        });
      }
      const monthlyWindow = targetPeriod
        ? getMonthlyWindow(targetPeriod.month_name, targetPeriod.budget_year)
        : null;
      if (monthlyWindow && !monthlyWindow.is_open && req.user.role !== 'member') {
        db.exec('ROLLBACK');
        return res.status(423).json({
          error: `The regular saving window for ${monthlyWindow.month_name}/${monthlyWindow.budget_year} is currently closed. Please wait for the chairperson to open it.`,
        });
      }
      if (savingType === 'regular_saving' && monthlyRegularSaving > 0 && !memberHasInitialShares) {
        db.exec('ROLLBACK');
        return res.status(400).json({
          error: 'Member must purchase at least 1 share before starting a regular saving plan.',
        });
      }

      if (savingType === 'regular_saving') {
        const monthlySalary = Number(member.monthly_salary || 0);
        if (!Number.isFinite(monthlySalary) || monthlySalary <= 0) {
          db.exec('ROLLBACK');
          return res.status(400).json({ error: 'A valid member monthly salary is required before requesting a regular saving deduction.' });
        }
        if (monthlyRegularSaving > monthlySalary) {
          db.exec('ROLLBACK');
          return res.status(400).json({
            error: `Monthly saving deduction cannot exceed the member's monthly salary of ${monthlySalary.toLocaleString()} ETB.`,
          });
        }
      }

      const existingPendingPlan = savingType === 'regular_saving'
        ? db.prepare(`
            SELECT id FROM member_transaction_requests
            WHERE member_id = ? AND request_type = 'saving_plan'
              AND account_type = 'regular_saving' AND status = 'pending'
              AND payroll_period = ?
            LIMIT 1
          `).get(memberId, targetPeriod ? `${targetPeriod.month_name}/${targetPeriod.budget_year}` : null)
        : null;
      if (existingPendingPlan) {
        db.exec('ROLLBACK');
        return res.status(409).json({
          error: `A regular saving deduction request already exists for ${targetPeriod.month_name}/${targetPeriod.budget_year}.`,
        });
      }

      const savingAmount = Number(monthlyRegularSaving.toFixed(2));
      const savingTypeLabel =
        savingType === 'regular_saving' ? 'Regular Saving' : 'Non-Regular Saving';
      if (req.user.role === 'member' || savingType === 'regular_saving') {
        const pendingAmountChange = db.prepare(`
          SELECT id FROM saving_amount_change_requests
          WHERE member_id = ? AND status = 'pending'
          LIMIT 1
        `).get(memberId);
        if (pendingAmountChange) {
          db.exec('ROLLBACK');
          return res.status(409).json({
            error: 'A saving amount change request is pending Chairperson approval.',
          });
        }
        const result = db.prepare(`
          INSERT INTO member_transaction_requests (
            member_id, request_type, account_type, tx_type, amount, payment_method,
            payroll_period, reference_no, remarks, monthly_regular_saving, interest_preference, requested_by
          ) VALUES (?, 'saving_plan', ?, 'deposit', ?, 'bank_transfer', ?, ?, ?, ?, ?, ?)
        `).run(
          memberId,
          savingType,
          savingAmount,
          targetPeriod ? `${targetPeriod.month_name}/${targetPeriod.budget_year}` : null,
          bankReference || null,
          'Regular saving payroll deduction request; no passbook entry until Finance processes payroll',
          savingAmount,
          interestPreference,
          req.user.id
        );
        logAudit(
          req.user.id,
          'SAVING_PLAN_REQUEST',
          'members',
          memberId,
          `Monthly ${savingTypeLabel} payroll deduction change request #${result.lastInsertRowid}: ${savingAmount} ETB${targetPeriod ? ` for ${targetPeriod.month_name}/${targetPeriod.budget_year}` : ''}; interest preference: ${interestPreference}${bankReference ? `; bank reference ${bankReference}` : ''}`
        );
        db.exec('COMMIT');
        return res.status(202).json({
          status: 'pending',
          status_label: 'Pending Chairperson Approval',
          request_id: result.lastInsertRowid,
          message: `Monthly ${savingTypeLabel} payroll deduction request for ${savingAmount} ETB is pending Chairperson approval. Finance will execute it once in payroll.`,
          reference_no: bankReference || null,
          monthly_regular_saving: savingAmount,
          monthly_saving_type: savingType,
          interest_preference: interestPreference,
        });
      }
      if (savingType === 'regular_saving') {
        db.exec('ROLLBACK');
        return res.status(409).json({
          error: 'Regular saving is request-only. Finance executes the approved monthly deduction once in payroll.',
        });
      }

      const balanceAfter = Number((member[balanceColumn] + savingAmount).toFixed(2));
      db.prepare(`
        UPDATE members
        SET monthly_regular_saving = ?, monthly_saving_type = ?, interest_preference = ?,
            ${balanceColumn} = ?
        WHERE id = ?
      `).run(savingAmount, savingType, interestPreference, balanceAfter, memberId);
      logAudit(
        req.user.id,
        'UPDATE_SAVING_PLAN',
        'members',
        memberId,
        `Monthly ${savingTypeLabel} plan set to ${savingAmount} ETB${targetPeriod ? ` for ${targetPeriod.month_name}/${targetPeriod.budget_year}` : ''}; interest preference: ${interestPreference}`
      );
      db.exec('COMMIT');
      res.json({
        message: savingAmount > 0
          ? `Monthly saving plan updated and ${savingAmount} ETB deposited to ${savingTypeLabel}.`
          : 'Monthly saving plan stopped; no deposit was recorded.',
        monthly_regular_saving: savingAmount,
        monthly_saving_type: savingType,
        interest_preference: interestPreference,
        amount: savingAmount,
        balance_after: balanceAfter,
      });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err.message });
    }
  }
);

router.get(
  '/interest-windows',
  authenticateToken,
  authorizeRoles('chairperson', 'accountant'),
  (req, res) => {
    const budgetYear = Number(req.query.budget_year);
    if (!Number.isInteger(budgetYear) || budgetYear < 1 || budgetYear > 9999) {
      return res.status(400).json({ error: 'A valid budget_year is required.' });
    }
    const queue = getMonthlyInterestPeriodQueue();
    const configuredByMonth = new Map(
      queue.configured_periods
        .filter((period) => Number(period.budget_year) === budgetYear)
        .map((period) => [period.month_name, period])
    );
    const processedPeriods = new Set(getProcessedInterestPeriodLabels());
    res.set('Cache-Control', 'no-store');
    res.json(CALENDAR_MONTHS.map((monthName) => {
      const period = configuredByMonth.get(monthName);
      const label = `${monthName}/${budgetYear}`;
      return {
        purpose: 'INTEREST',
        period: label,
        month_name: monthName,
        budget_year: budgetYear,
        status: period?.status || 'closed',
        active: Boolean(period?.active),
        processed: processedPeriods.has(label),
        opened_by: period?.opened_by || null,
        opened_by_name: period?.opened_by_name || null,
        opened_at: period?.opened_at || null,
        reason: period?.reason || null,
        interest_start_date: period?.interest_start_date || null,
        authorized_start_date: period?.interest_start_date || null,
        start_date: period?.interest_start_date || null,
        interest_end_date: period?.interest_end_date || null,
        end_date: period?.interest_end_date || null,
        interest_credited_date: period?.interest_credited_date || null,
        credited_date: period?.interest_credited_date || null,
      };
    }));
  }
);

router.put(
  '/interest-windows/:budgetYear/:monthName',
  authenticateToken,
  authorizeRoles('chairperson'),
  (req, res) => {
    const target = resolveTargetPeriod(req.params.monthName, req.params.budgetYear);
    const status = req.body?.status;
    const reason = String(req.body?.reason || '').trim();
    const interestStartDate = String(
      req.body?.interest_start_date ||
      req.body?.authorized_start_date ||
      req.body?.start_date ||
      ''
    ).trim();
    const interestEndDate = String(
      req.body?.interest_end_date || req.body?.end_date || ''
    ).trim();
    const interestCreditedDate = String(
      req.body?.interest_credited_date ||
      req.body?.credited_date ||
      req.body?.applied_date ||
      ''
    ).trim();
    if (!target) {
      return res.status(400).json({ error: 'A valid calendar month and budget year are required.' });
    }
    if (!['open', 'closed'].includes(status)) {
      return res.status(400).json({ error: 'Window status must be open or closed.' });
    }
    if (status === 'open' && !reason) {
      return res.status(400).json({ error: 'A reason is required to open an INTEREST period.' });
    }
    if (reason.length > 500) {
      return res.status(400).json({ error: 'The authorization reason must be 500 characters or fewer.' });
    }
    if (status === 'open') {
      if (
        parseCalendarTimestamp(interestStartDate) === null ||
        parseCalendarTimestamp(interestEndDate) === null ||
        parseCalendarTimestamp(interestCreditedDate) === null
      ) {
        return res.status(400).json({
          error: 'Enter valid Start Date, End Date, and Interest Credited Date values.',
        });
      }
      if (interestStartDate >= interestEndDate) {
        return res.status(400).json({ error: 'End Date must be after Start Date.' });
      }
      if (interestCreditedDate < interestEndDate) {
        return res.status(400).json({ error: 'Interest Credited Date must be on or after End Date.' });
      }
    }

    const periodLabel = `${target.month_name}/${target.budget_year}`;
    db.exec('BEGIN IMMEDIATE');
    try {
      if (status === 'open' && isInterestPeriodProcessed(periodLabel)) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: `Interest for ${periodLabel} has already been processed.` });
      }
      const activeAuthorization = getActiveWorkflowAuthorization('INTEREST');
      if (status === 'open' && activeAuthorization && activeAuthorization.period !== periodLabel) {
        db.exec('ROLLBACK');
        return res.status(409).json({
          error: `Close the active INTEREST authorization for ${activeAuthorization.period} before opening ${periodLabel}.`,
        });
      }
      if (status === 'closed') {
        if (!activeAuthorization || activeAuthorization.period !== periodLabel) {
          db.exec('ROLLBACK');
          return res.status(409).json({ error: `No open INTEREST authorization exists for ${periodLabel}.` });
        }
        db.prepare(`
          UPDATE workflow_authorizations
          SET status = 'closed', closed_by = ?, closed_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status = 'open'
        `).run(req.user.id, activeAuthorization.id);
      } else if (activeAuthorization) {
        db.prepare(`
          UPDATE workflow_authorizations
          SET reason = ?, interest_start_date = ?, interest_end_date = ?,
              interest_credited_date = ?, opened_by = ?, opened_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status = 'open'
        `).run(
          reason,
          interestStartDate,
          interestEndDate,
          interestCreditedDate,
          req.user.id,
          activeAuthorization.id
        );
      } else {
        db.prepare(`
          INSERT INTO workflow_authorizations (
            purpose, period, status, opened_by, opened_at, reason,
            interest_start_date, interest_end_date, interest_credited_date
          ) VALUES ('INTEREST', ?, 'open', ?, CURRENT_TIMESTAMP, ?, ?, ?, ?)
        `).run(
          periodLabel,
          req.user.id,
          reason,
          interestStartDate,
          interestEndDate,
          interestCreditedDate
        );
      }

      const action = status === 'open' ? 'OPEN_INTEREST_PERIOD' : 'CLOSE_INTEREST_PERIOD';
      const authorization = getWorkflowAuthorization('INTEREST', periodLabel);
      const authorizedStartDate = authorization?.interest_start_date || target.startDate;
      const authorizedEndDate = authorization?.interest_end_date || target.endDate;
      const authorizedCreditedDate =
        authorization?.interest_credited_date || target.endDate;
      logAudit(req.user.id, action, 'workflow_authorizations', authorization?.id || null, `${action} ${periodLabel}${reason ? `: ${reason}` : ''}`);
      db.exec('COMMIT');
      return res.json({
        message: `INTEREST authorization for ${periodLabel} is ${status}.`,
        authorization: {
          ...authorization,
          purpose: 'INTEREST',
          period: periodLabel,
          interest_start_date: authorizedStartDate,
          authorized_start_date: authorizedStartDate,
          start_date: authorizedStartDate,
          interest_end_date: authorizedEndDate,
          end_date: authorizedEndDate,
          interest_credited_date: authorizedCreditedDate,
          credited_date: authorizedCreditedDate,
          month_name: target.month_name,
          budget_year: target.budget_year,
          status,
          active: status === 'open',
        },
      });
    } catch (error) {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: error.message });
    }
  }
);

router.get(
  '/loan-authorization',
  authenticateToken,
  authorizeRoles('member', 'accountant', 'chairperson'),
  (req, res) => {
    const availability = isLoanApplicationAvailable(db);
    if (availability.available) ensureDefaultLoanAuthorization(db);
    const active = getActiveWorkflowAuthorization('LOAN');
    const authorization = active || getWorkflowAuthorization('LOAN', 'APPLICATIONS');
    res.set('Cache-Control', 'no-store');
    return res.json({
      purpose: 'LOAN',
      period: 'APPLICATIONS',
      status: active && availability.available ? 'open' : authorization?.status || 'closed',
      active: Boolean(active && availability.available),
      authorized: Boolean(active),
      has_authorization: Boolean(authorization),
      available: availability.available,
      reason_code: availability.reasonCode,
      opened_by: authorization?.opened_by || null,
      opened_by_name: authorization?.opened_by_name || null,
      opened_at: authorization?.opened_at || null,
      reason: authorization?.reason || null,
    });
  }
);

router.put(
  '/loan-authorization',
  authenticateToken,
  authorizeRoles('chairperson'),
  (req, res) => {
    const status = req.body?.status;
    const reason = String(req.body?.reason || '').trim();
    if (!['open', 'closed'].includes(status)) {
      return res.status(400).json({ error: 'Authorization status must be open or closed.' });
    }
    if (status === 'open' && !reason) {
      return res.status(400).json({ error: 'A reason is required to open LOAN applications.' });
    }
    if (reason.length > 500) {
      return res.status(400).json({ error: 'The authorization reason must be 500 characters or fewer.' });
    }

    if (status === 'open') {
      const availability = isLoanApplicationAvailable(db);
      if (!availability.available) {
        return res.status(409).json({
          error: availability.reasonCode === 'module_disabled'
            ? 'Loan applications are unavailable because the loan module is disabled.'
            : availability.reasonCode === 'system_lockdown'
              ? 'Loan applications are unavailable while the system is locked down.'
              : 'Loan applications are unavailable because member loan access is disabled.',
          code: availability.reasonCode,
        });
      }
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      const activeAuthorization = getActiveWorkflowAuthorization('LOAN');
      if (status === 'open' && activeAuthorization) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'LOAN applications are already open.' });
      }
      if (status === 'closed') {
        if (!activeAuthorization) {
          db.exec('ROLLBACK');
          return res.status(409).json({ error: 'LOAN applications are already closed.' });
        }
        db.prepare(`
          UPDATE workflow_authorizations
          SET status = 'closed', closed_by = ?, closed_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status = 'open'
        `).run(req.user.id, activeAuthorization.id);
      } else {
        db.prepare(`
          INSERT INTO workflow_authorizations (
            purpose, period, status, opened_by, opened_at, reason
          ) VALUES ('LOAN', 'APPLICATIONS', 'open', ?, CURRENT_TIMESTAMP, ?)
        `).run(req.user.id, reason);
      }

      const authorization = getWorkflowAuthorization('LOAN', 'APPLICATIONS');
      const action = status === 'open' ? 'OPEN_LOAN_APPLICATIONS' : 'CLOSE_LOAN_APPLICATIONS';
      logAudit(req.user.id, action, 'workflow_authorizations', authorization?.id || null, `${action}${reason ? `: ${reason}` : ''}`);
      db.exec('COMMIT');
      return res.json({
        message: `LOAN applications are ${status}.`,
        authorization: {
          ...authorization,
          purpose: 'LOAN',
          period: 'APPLICATIONS',
          status,
          active: status === 'open',
        },
      });
    } catch (error) {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: error.message });
    }
  }
);

router.get('/role-authorizations', authenticateToken, authorizeRoles('chairperson'), (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT authorization.*, opener.full_name AS opened_by_name,
        closer.full_name AS closed_by_name
      FROM role_authorizations authorization
      LEFT JOIN users opener ON opener.id = authorization.opened_by
      LEFT JOIN users closer ON closer.id = authorization.closed_by
      ORDER BY authorization.opened_at DESC, authorization.id DESC
    `).all();
    res.set('Cache-Control', 'no-store');
    return res.json(rows.map((row) => ({
      ...row,
      start_date: row.start_date ?? null,
      end_date: row.end_date ?? null,
      credited_date: row.credited_date ?? null,
      reason: row.reason ?? '',
      status: row.status || 'open',
    })));
  } catch (error) {
    console.error('[GET /api/savings/role-authorizations] Database query failed:', error);
    return res.status(500).json({ error: 'Could not load role authorizations.' });
  }
});

const openRoleAuthorization = (req, res) => {
  const role = typeof req.body?.role === 'string' ? req.body.role.trim().toLowerCase() : '';
  const monthName = typeof req.body?.month_name === 'string' ? req.body.month_name.trim() : '';
  const rawBudgetYear = req.body?.budget_year;
  const budgetYear = rawBudgetYear === null || rawBudgetYear === undefined || rawBudgetYear === ''
    ? NaN
    : Number(rawBudgetYear);
  if (req.body?.reason != null && typeof req.body.reason !== 'string') {
    return res.status(400).json({ error: 'Reason must be text.' });
  }
  const reason = req.body?.reason?.trim() || 'Authorization opened by Chairperson.';
  const allowedRoles = ['accountant', 'finance', 'member', 'loan_committee', 'auditor', 'chairperson'];
  const targetPeriod = resolveTargetPeriod(monthName, budgetYear);

  if (!allowedRoles.includes(role)) {
    return res.status(400).json({ error: 'A valid target role is required.' });
  }
  if (!targetPeriod) {
    return res.status(400).json({ error: 'A valid month and budget year are required.' });
  }
  if (!reason || reason.length > 500) {
    return res.status(400).json({ error: 'A reason of 500 characters or fewer is required.' });
  }

  const period = `${targetPeriod.month_name}/${targetPeriod.budget_year}`;
  const targetTabs = {
    accountant: 'savings',
    finance: 'payroll',
    member: 'savings',
    loan_committee: 'loans',
    auditor: 'ledger',
    chairperson: 'dashboard',
  };

  let transactionStarted = false;
  try {
    db.exec('BEGIN IMMEDIATE');
    transactionStarted = true;
    const existing = db.prepare(`
      SELECT * FROM role_authorizations
      WHERE lower(trim(role)) = lower(?) AND period = ?
      ORDER BY id DESC LIMIT 1
    `).get(role, period);
    if (existing && existing.status !== 'closed') {
      db.exec('ROLLBACK');
      return res.status(409).json({
        error: `A ${role} authorization already exists for ${period}${existing.status === 'processed' ? ' and this month/role has already been processed.' : '.'}`,
      });
    }
    const isReopening = Boolean(existing);

    let authorizationId;
    if (existing) {
      authorizationId = existing.id;
      db.prepare(`
        UPDATE role_authorizations
        SET month_name = ?, budget_year = ?, reason = ?, status = 'open',
          opened_by = ?, opened_at = CURRENT_TIMESTAMP,
          closed_by = NULL, closed_at = NULL, processed_at = NULL
        WHERE id = ?
      `).run(
        targetPeriod.month_name,
        targetPeriod.budget_year,
        reason,
        req.user.id,
        authorizationId
      );
    } else {
      const result = db.prepare(`
        INSERT INTO role_authorizations (
          role, month_name, budget_year, period, reason, status,
          opened_by, opened_at
        ) VALUES (?, ?, ?, ?, ?, 'open', ?, CURRENT_TIMESTAMP)
        ON CONFLICT(role, period) DO NOTHING
      `).run(
        role,
        targetPeriod.month_name,
        targetPeriod.budget_year,
        period,
        reason,
        req.user.id
      );
      if (Number(result.changes) === 0) {
        db.exec('ROLLBACK');
        return res.status(409).json({
          error: `A ${role} authorization already exists for ${period}.`,
        });
      }
      const savedAuthorization = db.prepare(`
        SELECT id FROM role_authorizations WHERE role = ? AND period = ?
      `).get(role, period);
      authorizationId = savedAuthorization?.id;
      if (!authorizationId) {
        throw new Error(`Could not find the saved ${role} authorization for ${period}.`);
      }
    }
    const title = `${role.replace(/_/g, ' ')} authorization · ${period}`;
    const detail = `Month: ${period}. Opened by Chairperson. Reason: ${reason}`;
    db.prepare(`
      INSERT INTO role_notifications (
        authorization_id, role, title, detail, target_tab,
        month_name, budget_year, period, reason, opened_by, opened_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    `).run(
      authorizationId,
      role,
      title,
      detail,
      targetTabs[role],
      targetPeriod.month_name,
      targetPeriod.budget_year,
      period,
      reason,
      req.user.id
    );

    logAudit(
      req.user.id,
      isReopening ? 'REOPEN_ROLE_MONTH_AUTHORIZATION' : 'OPEN_ROLE_MONTH_AUTHORIZATION',
      'role_authorizations',
      authorizationId,
      `${isReopening ? 'Reopened' : 'Opened'} ${role} authorization for ${period}: ${reason}`
    );
    const authorization = db.prepare(`
      SELECT authorization.*, opener.full_name AS opened_by_name
      FROM role_authorizations authorization
      LEFT JOIN users opener ON opener.id = authorization.opened_by
      WHERE authorization.id = ?
    `).get(authorizationId);
    const responseAuthorization = {
      ...authorization,
      start_date: authorization.start_date ?? null,
      end_date: authorization.end_date ?? null,
      credited_date: authorization.credited_date ?? null,
      reason: authorization.reason ?? '',
      status: authorization.status || 'open',
    };
    db.exec('COMMIT');
    transactionStarted = false;
    return res.status(isReopening ? 200 : 201).json({
      message: `${role.replace(/_/g, ' ')} authorization ${isReopening ? 'reopened' : 'opened'} for ${period}. Notification sent.`,
      authorization: responseAuthorization,
    });
  } catch (error) {
    if (transactionStarted) {
      try {
        db.exec('ROLLBACK');
      } catch (rollbackError) {
        console.error(`[${req.method} /api/savings/role-authorizations] Rollback failed:`, rollbackError);
      }
    }
    console.error(`[${req.method} /api/savings/role-authorizations] Database operation failed:`, error);
    if (
      String(error.message || '').includes(
        'UNIQUE constraint failed: role_authorizations.role, role_authorizations.period'
      )
    ) {
      return res.status(409).json({
        error: `A ${role} authorization already exists for ${period}.`,
      });
    }
    return res.status(500).json({ error: 'Could not open role authorization.' });
  }
};

router.put('/role-authorizations', authenticateToken, authorizeRoles('chairperson'), openRoleAuthorization);
router.post('/role-authorizations', authenticateToken, authorizeRoles('chairperson'), openRoleAuthorization);

router.patch('/role-authorizations/:authorizationId/close', authenticateToken, authorizeRoles('chairperson'), (req, res) => {
  const authorizationId = Number(req.params.authorizationId);
  if (!Number.isSafeInteger(authorizationId) || authorizationId <= 0) {
    return res.status(400).json({ error: 'A valid authorization ID is required.' });
  }
  const reason = String(req.body?.reason || '').trim();
  db.exec('BEGIN IMMEDIATE');
  try {
    const authorization = db.prepare('SELECT * FROM role_authorizations WHERE id = ?').get(authorizationId);
    if (!authorization) {
      db.exec('ROLLBACK');
      return res.status(404).json({ error: 'Authorization not found.' });
    }
    if (authorization.status === 'closed') {
      db.exec('ROLLBACK');
      return res.status(409).json({ error: 'This authorization is already closed.' });
    }
    if (authorization.status === 'processed') {
      db.exec('ROLLBACK');
      return res.status(409).json({ error: 'A processed authorization cannot be closed or reopened.' });
    }
    db.prepare(`
      UPDATE role_authorizations
      SET status = 'closed', closed_by = ?, closed_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(req.user.id, authorizationId);
    logAudit(req.user.id, 'CLOSE_ROLE_MONTH_AUTHORIZATION', 'role_authorizations', authorizationId, `Closed ${authorization.role} authorization for ${authorization.period}${reason ? `: ${reason}` : ''}`);
    db.exec('COMMIT');
    return res.json({ message: `${authorization.role} authorization for ${authorization.period} is closed.` });
  } catch (error) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: error.message });
  }
});

router.get('/role-notifications', authenticateToken, (req, res) => {
  const rows = db.prepare(`
    SELECT notification.*, opener.full_name AS opened_by_name
    FROM role_notifications notification
    LEFT JOIN users opener ON opener.id = notification.opened_by
    JOIN role_authorizations authorization ON authorization.id = notification.authorization_id
    WHERE notification.role = ?
      AND authorization.status = 'open'
    ORDER BY notification.created_at DESC, notification.id DESC
  `).all(req.user.role);
  res.set('Cache-Control', 'no-store');
  return res.json(rows);
});

router.patch('/role-notifications/:notificationId/read', authenticateToken, (req, res) => {
  const notificationId = Number(req.params.notificationId);
  if (!Number.isSafeInteger(notificationId) || notificationId <= 0) {
    return res.status(400).json({ error: 'A valid notification ID is required.' });
  }
  db.prepare(`
    UPDATE role_notifications
    SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP)
    WHERE id = ? AND role = ?
  `).run(notificationId, req.user.role);
  return res.json({ message: 'Notification marked as read.' });
});

router.get('/monthly-interest-periods', authenticateToken, authorizeRoles('accountant'), (req, res) => {
  try {
    const rawMemberId = req.query.memberId ?? req.query.member_id;
    let memberId = null;
    if (rawMemberId !== undefined) {
      if (typeof rawMemberId !== 'string' || !/^[1-9]\d*$/.test(rawMemberId)) {
        return res.status(400).json({ error: 'memberId must be a positive member ID.' });
      }
      memberId = Number(rawMemberId);
      if (!Number.isSafeInteger(memberId)) {
        return res.status(400).json({ error: 'memberId must be a positive member ID.' });
      }
      const member = db.prepare('SELECT id FROM members WHERE id = ?').get(memberId);
      if (!member) {
        return res.status(404).json({ error: 'Member not found.' });
      }
    }

    res.set('Cache-Control', 'no-store');
    res.json(getMonthlyInterestPeriodQueue(new Date(), memberId));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/monthly-interest-preview', authenticateToken, authorizeRoles('accountant'), (req, res) => {
  const periodQueue = getMonthlyInterestPeriodQueue(new Date());
  if (!periodQueue.active_period) {
    return res.status(409).json({ error: 'No active INTEREST period opened by Chairperson', ...periodQueue });
  }
  const period = parseSavingInterestPeriod(periodQueue.active_period);
  const interestStartDate = periodQueue.active_period_details.interest_start_date;
  const interestEndDate = periodQueue.active_period_details.interest_end_date;
  const interestCreditedDate = periodQueue.active_period_details.interest_credited_date;
  const authorizedPeriodDays = elapsedCalendarDaysBetween(interestStartDate, interestEndDate);
  if (
    authorizedPeriodDays === null ||
    authorizedPeriodDays <= 0 ||
    parseCalendarTimestamp(interestCreditedDate) === null ||
    interestCreditedDate < interestEndDate
  ) {
    return res.status(409).json({
      error: 'The active INTEREST authorization has invalid dates. Ask the Chairperson to configure it again.',
      ...periodQueue,
    });
  }

  const annualRate = getSetting('saving_interest_rate', { useDefault: true });
  const activeMembers = db.prepare("SELECT * FROM members WHERE status = 'active'").all();
  const firstSavingForMember = db.prepare(`
    SELECT payroll_period, tx_date FROM passbook_transactions
    WHERE member_id = ? AND account_type = 'regular_saving' AND tx_type = 'deposit' AND amount > 0
    ORDER BY tx_date ASC, id ASC LIMIT 1
  `);
  const lastInterestForMember = db.prepare(`
    SELECT payroll_period, tx_date FROM passbook_transactions
    WHERE member_id = ? AND account_type = 'regular_saving' AND tx_type = 'interest'
    ORDER BY tx_date DESC, id DESC LIMIT 1
  `);
  const members = [];
  const skipped = [];
  for (const member of activeMembers) {
    const savingAmount = roundMoney(member.regular_saving_balance ?? 0);
    if (member.interest_preference !== 'conventional') {
      skipped.push({ member_code: member.member_code, full_name: member.full_name, reason: 'not_conventional' });
      continue;
    }
    if (!Number.isFinite(savingAmount) || savingAmount <= 0) {
      skipped.push({ member_code: member.member_code, full_name: member.full_name, reason: 'zero_balance' });
      continue;
    }
    const accrualWindow = getMemberInterestAccrualWindow({
      member,
      periodStartDate: interestStartDate,
      targetPeriod: period,
      effectiveDate: interestEndDate,
      firstSavingForMember,
      lastInterestForMember,
    });
    if (!accrualWindow.accrualStartDate) {
      skipped.push({
        member_code: member.member_code,
        full_name: member.full_name,
        reason: accrualWindow.reason,
      });
      continue;
    }
    const days = accrualWindow.eligibleDays;
    if (!hasCompletedInterestMonth(days)) {
      skipped.push({
        member_code: member.member_code,
        full_name: member.full_name,
        reason: 'minimum_month_not_completed',
        start_date: accrualWindow.accrualStartDate,
        end_date: interestEndDate,
        days,
      });
      continue;
    }
    const interest = calculateSavingInterest(savingAmount, annualRate, days);
    members.push({
      member_code: member.member_code,
      full_name: member.full_name,
      start_date: accrualWindow.accrualStartDate,
      authorized_start_date: interestStartDate,
      anchor_date: accrualWindow.accrualStartDate,
      end_date: interestEndDate,
      eligible_days: days,
      saving_amount_etb: savingAmount,
      balance_before_etb: savingAmount,
      interest_etb: interest,
      balance_after_etb: roundMoney(savingAmount + interest),
    });
  }
  return res.json({
    period: period.label,
    interest_start_date: interestStartDate,
    authorized_start_date: interestStartDate,
    start_date: interestStartDate,
    interest_end_date: interestEndDate,
    end_date: interestEndDate,
    interest_credited_date: interestCreditedDate,
    credited_date: interestCreditedDate,
    end_date: interestEndDate,
    authorized_period_days: authorizedPeriodDays,
    eligible_member_count: members.length,
    annual_rate_percent: annualRate,
    members,
    skipped,
    total_interest_etb: roundMoney(members.reduce((sum, member) => sum + member.interest_etb, 0)),
  });
});

router.post('/run-monthly-interest', authenticateToken, authorizeRoles('accountant'), (req, res) => {
  const requestedPeriodValue = req.body?.payroll_period;
  const requestedPeriod = requestedPeriodValue == null || requestedPeriodValue === ''
    ? null
    : parseSavingInterestPeriod(requestedPeriodValue);
  if (requestedPeriodValue != null && requestedPeriodValue !== '' && !requestedPeriod) {
    return res.status(400).json({ error: 'Enter a valid payroll period in Month/YYYY format.' });
  }
  if (getSetting('enable_regular_saving') !== 1) {
    return res.status(400).json({ error: 'Regular saving is disabled in system settings.' });
  }
  const annualRate = getSetting('saving_interest_rate', { useDefault: true });
  const runAt = new Date();
  const runAtIso = runAt.toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    const periodQueue = getMonthlyInterestPeriodQueue(runAt);
    if (periodQueue.configuration_error) {
      db.exec('ROLLBACK');
      return res.status(409).json({
        error: periodQueue.configuration_error,
        ...periodQueue,
      });
    }
    if (!periodQueue.active_period) {
      db.exec('ROLLBACK');
      return res.status(409).json({
        error: 'No active INTEREST period opened by Chairperson',
        ...periodQueue,
      });
    }
    const period = parseSavingInterestPeriod(periodQueue.active_period);
    if (requestedPeriod && requestedPeriod.label !== period.label) {
      db.exec('ROLLBACK');
      return res.status(409).json({
        error: `The active Chairperson INTEREST authorization is ${period.label}.`,
        ...periodQueue,
      });
    }
    // The active INTEREST authorization is the Chairperson's approval for this Accountant batch.
    const activeAuthorization = periodQueue.active_period_details;
    const interestStartDate = activeAuthorization.interest_start_date;
    const interestEndDate = activeAuthorization.interest_end_date;
    const interestCreditedDate = activeAuthorization.interest_credited_date;
    const interestDays = elapsedCalendarDaysBetween(interestStartDate, interestEndDate);
    if (
      interestDays === null ||
      interestDays <= 0 ||
      parseCalendarTimestamp(interestCreditedDate) === null ||
      interestCreditedDate < interestEndDate
    ) {
      db.exec('ROLLBACK');
      return res.status(409).json({
        error: 'The active INTEREST authorization has invalid dates. Ask the Chairperson to configure it again.',
        ...periodQueue,
      });
    }
    const payrollPeriod = period.label;
    const accrualEndDate = interestEndDate;
    const creditDate = interestCreditedDate;
    const creditedAt = `${interestCreditedDate}T00:00:00.000Z`;

    const existingRun = db.prepare(`
      SELECT payroll_period, credited_at FROM saving_interest_runs
      WHERE lower(trim(payroll_period)) = lower(?)
        OR substr(COALESCE(NULLIF(interest_credited_date, ''), credited_at, ''), 1, 10) = ?
    `)
      .get(payrollPeriod, creditDate);
    const existingInterestTransaction = db.prepare(`
      SELECT id
      FROM passbook_transactions
      WHERE account_type = 'regular_saving'
        AND tx_type = 'interest'
        AND (
          lower(trim(payroll_period)) = lower(?)
          OR substr(COALESCE(tx_date, ''), 1, 10) = ?
        )
      LIMIT 1
    `).get(payrollPeriod, creditDate);
    if (existingRun || existingInterestTransaction) {
      db.exec('ROLLBACK');
      return res.status(409).json({
        error: `Interest for ${payrollPeriod} or credited date ${creditDate} has already been processed. It cannot be run again, even if an INTEREST authorization is reopened.`,
        ...periodQueue,
      });
    }
    const activeMembers = db
      .prepare("SELECT * FROM members WHERE status = 'active'")
      .all();
    const firstSavingForMember = db.prepare(`
      SELECT payroll_period, tx_date
      FROM passbook_transactions
      WHERE member_id = ?
        AND account_type = 'regular_saving'
        AND tx_type = 'deposit'
        AND amount > 0
      ORDER BY tx_date ASC, id ASC
      LIMIT 1
    `);
    const lastInterestForMember = db.prepare(`
      SELECT payroll_period, tx_date
      FROM passbook_transactions
      WHERE member_id = ? AND account_type = 'regular_saving' AND tx_type = 'interest'
      ORDER BY tx_date DESC, id DESC
      LIMIT 1
    `);
    let totalInterestPaid = 0;
    let membersEligible = 0;
    let membersCredited = 0;
    let membersSkipped = 0;
    const skippedReasons = {
      not_conventional: 0,
      zero_balance: 0,
      already_credited: 0,
      out_of_order_period: 0,
      saving_period_not_started: 0,
      invalid_saving_start_date: 0,
      invalid_last_credit_date: 0,
      invalid_saving_period: 0,
      days_not_elapsed: 0,
      minimum_month_not_completed: 0,
      rounded_to_zero: 0,
    };
    const eligibleMemberDetails = [];
    const creditedMemberDetails = [];
    const skipMember = (reason) => {
      membersSkipped += 1;
      skippedReasons[reason] += 1;
    };

    for (const m of activeMembers) {
      if (m.interest_preference !== 'conventional') {
        skipMember('not_conventional');
        continue;
      }
      const regularSavingBalance = roundMoney(m.regular_saving_balance ?? 0);
      if (!Number.isFinite(regularSavingBalance) || regularSavingBalance <= 0) {
        skipMember('zero_balance');
        continue;
      }

      const accrualWindow = getMemberInterestAccrualWindow({
        member: m,
        periodStartDate: interestStartDate,
        targetPeriod: period,
        effectiveDate: interestEndDate,
        firstSavingForMember,
        lastInterestForMember,
      });
      if (!accrualWindow.accrualStartDate) {
        skipMember(accrualWindow.reason);
        continue;
      }
      const memberDays = accrualWindow.eligibleDays;
      const memberStartDate = accrualWindow.accrualStartDate;
      if (!hasCompletedInterestMonth(memberDays)) {
        skipMember('minimum_month_not_completed');
        continue;
      }
      membersEligible += 1;
      const interest = calculateSavingInterest(regularSavingBalance, annualRate, memberDays);
      const eligibleMember = {
        full_name: m.full_name,
        member_code: m.member_code,
        start_date: memberStartDate,
        authorized_start_date: interestStartDate,
        anchor_date: memberStartDate,
        end_date: accrualEndDate,
        accrual_start_date: memberStartDate,
        eligible_days: memberDays,
        saving_amount_etb: regularSavingBalance,
        balance_before_etb: regularSavingBalance,
        interest_etb: interest,
        balance_after_etb: roundMoney(regularSavingBalance + interest),
        credited: interest > 0,
      };
      eligibleMemberDetails.push(eligibleMember);
      if (interest <= 0) {
        skipMember('rounded_to_zero');
        continue;
      }
      const newBal = roundMoney(regularSavingBalance + interest);
      membersCredited += 1;
      creditedMemberDetails.push(eligibleMember);

      db.prepare('UPDATE members SET regular_saving_balance = ? WHERE id = ?').run(newBal, m.id);
      db.prepare(`
        INSERT INTO passbook_transactions (
          member_id, account_type, tx_type, amount, balance_after,
          payment_method, payroll_period, reference_no, remarks, recorded_by, tx_date
        ) VALUES (?, 'regular_saving', 'interest', ?, ?, 'system', ?, ?, ?, ?, ?)
      `).run(
        m.id,
        interest,
        newBal,
        payrollPeriod,
        `INT-${period.label.replace('/', '-')}-${m.member_code}`,
        `Interest for ${memberDays} days (${memberStartDate} to ${accrualEndDate}) at ${annualRate}% p.a.`,
        req.user.id,
        `${creditDate}T00:00:00.000Z`
      );
      totalInterestPaid = roundMoney(totalInterestPaid + interest);
    }
    const roundedTotalInterest = roundMoney(totalInterestPaid);
    const periodTotals = db.prepare(`
      SELECT COUNT(DISTINCT member_id) AS members_credited,
        COALESCE(SUM(amount), 0) AS total_interest
      FROM passbook_transactions
      WHERE account_type = 'regular_saving'
        AND tx_type = 'interest'
        AND lower(trim(payroll_period)) = lower(?)
    `).get(payrollPeriod);
    const recordedTotalInterest = roundMoney(periodTotals.total_interest);
    db.prepare(`
      INSERT INTO saving_interest_runs (
        payroll_period, members_credited, total_interest, recorded_by, last_run_at, credited_at,
        interest_start_date, interest_end_date, interest_credited_date
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      payrollPeriod,
      periodTotals.members_credited,
      recordedTotalInterest,
      req.user.id,
      runAtIso,
      membersCredited > 0 ? creditedAt : null,
      interestStartDate,
      interestEndDate,
      interestCreditedDate
    );
    db.prepare(`
      UPDATE role_authorizations
      SET status = 'processed', processed_at = ?
      WHERE role = 'accountant' AND period = ? AND status = 'open'
    `).run(runAtIso, payrollPeriod);

    if (roundedTotalInterest > 0) {
      db.prepare(`
        INSERT INTO financial_ledger (
          entry_type, category, amount, description, affects_treasury, recorded_by
        ) VALUES ('expense', 'Interest', ?, ?, 1, ?)
      `).run(roundedTotalInterest, `Monthly regular saving interest for ${payrollPeriod}`, req.user.id);
    }
    logAudit(
      req.user.id,
      'MONTHLY_INTEREST_RUN',
      'passbook_transactions',
      null,
      `Eligible ${membersEligible}, credited ${membersCredited}, and skipped ${membersSkipped} active members at ${annualRate}% for ${payrollPeriod}; members needed at least 30 elapsed days through ${interestEndDate}; credited ${interestCreditedDate} using a 360-day year`
    );
    const updatedPeriodQueue = getMonthlyInterestPeriodQueue(runAt);
    db.exec('COMMIT');
    res.json({
      message: `Saving interest batch for ${payrollPeriod} complete: ${membersCredited} credited, ${membersSkipped} skipped.`,
      period: payrollPeriod,
      current_eligible_period: updatedPeriodQueue.current_eligible_period,
      active_period: updatedPeriodQueue.active_period,
      run_at: runAtIso,
      effective_date: creditDate,
      interest_start_date: interestStartDate,
      authorized_start_date: interestStartDate,
      start_date: interestStartDate,
      interest_end_date: interestEndDate,
      end_date: interestEndDate,
      interest_credited_date: interestCreditedDate,
      credited_date: interestCreditedDate,
      accrual_end_date: accrualEndDate,
      annual_rate_percent: annualRate,
      credited_at: membersCredited > 0 ? creditedAt : null,
      period_days: interestDays,
      authorized_period_days: interestDays,
      members_eligible: membersEligible,
      members_credited: membersCredited,
      members_skipped: membersSkipped,
      skipped_reasons: skippedReasons,
      total_interest_etb: roundedTotalInterest,
      treasury_expense_etb: roundedTotalInterest,
      treasury_expense_recorded: roundedTotalInterest > 0,
      eligible_member_details: eligibleMemberDetails,
      credited_member_details: creditedMemberDetails,
      unpaid_periods: updatedPeriodQueue.unpaid_periods,
      period_queue: updatedPeriodQueue,
    });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

router.transactionsRouter = transactionsRouter;
router.passbookRouter = passbookRouter;

module.exports = router;
module.exports.bankSlipDeletionRouter = bankSlipDeletionRouter;