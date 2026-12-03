const express = require('express');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');
const { getSetting, getIntegerSetting } = require('../utils/settingsHelper');

const router = express.Router();
const transactionsRouter = express.Router();
const passbookRouter = express.Router();
const officialVoucherCategories = [
  'ዕጣ',
  'መደበኛ ቁጠባ',
  'መደበኛ ያልሆነ ቁጠባ',
  'ተንቀሳቃሽ ቁጠባ',
  'የጊዜ ገደብ ቁጠባ',
  'ብድር ዋና',
  'የብድር ወለድ',
  'መመዝገቢያ',
  'የብድር መድህን',
  'ቅጣት',
];
const CALENDAR_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function resolveTargetPeriod(monthName, budgetYear, payrollPeriod) {
  let resolvedMonth = monthName;
  let resolvedYear = budgetYear;
  if ((!resolvedMonth || resolvedYear == null) && payrollPeriod) {
    const match = String(payrollPeriod).trim().match(/^([a-z]+)\s*[/.-]\s*(\d{4})$/i);
    if (match) {
      resolvedMonth = match[1];
      resolvedYear = match[2];
    }
  }
  const canonicalMonth = CALENDAR_MONTHS.find(
    (month) => month.toLowerCase() === String(resolvedMonth || '').trim().toLowerCase()
  );
  const numericYear = Number(resolvedYear);
  if (!canonicalMonth || !Number.isInteger(numericYear) || numericYear < 1 || numericYear > 9999) {
    return null;
  }
  return { month_name: canonicalMonth, budget_year: numericYear };
}

function getMonthlyWindow(monthName, budgetYear) {
  const window = db.prepare(`
    SELECT id, month_name, budget_year, status, updated_at
    FROM monthly_windows WHERE month_name = ? AND budget_year = ?
  `).get(monthName, budgetYear);
  return {
    id: window?.id || null,
    month_name: monthName,
    budget_year: budgetYear,
    status: window?.status || 'closed',
    is_open: window?.status === 'open',
    updated_at: window?.updated_at || null,
  };
}

function getRegularSavingWindow() {
  const regularSavingWindowDays = getIntegerSetting('regular_saving_window_days');
  const current = db.prepare(`
    SELECT strftime('%Y-%m', 'now', 'localtime') AS period,
           CAST(strftime('%d', 'now', 'localtime') AS INTEGER) AS day_of_month,
           datetime('now', 'localtime') AS now_at,
           datetime('now', 'localtime', 'start of month', '+${regularSavingWindowDays} days') AS monthly_close_at
  `).get();
  const window = db.prepare('SELECT * FROM saving_windows WHERE period = ?').get(current.period);
  const isOpen = Boolean(
    window &&
    !window.closed_at &&
    current.now_at < window.closes_at
  );

  return {
    period: current.period,
    is_open: isOpen,
    can_open: !window && current.day_of_month <= regularSavingWindowDays,
    opens_at: window?.opens_at || null,
    closes_at: window?.closes_at || current.monthly_close_at,
    closed_at: window?.closed_at || null,
    opened_by: window?.opened_by || null,
    closed_by: window?.closed_by || null,
    window_days: regularSavingWindowDays,
  };
}

const voucherCategoryByAccount = {
  share: 'ዕጣ',
  regular_saving: 'መደበኛ ቁጠባ',
  non_regular_saving: 'መደበኛ ያልሆነ ቁጠባ',
};

function issueVoucher({
  transactionId,
  memberId,
  accountType,
  transactionType,
  amount,
  description,
  bankReference,
  issuedBy,
  category,
  voucherType: requestedVoucherType,
  ledgerEntryId = null,
}) {
  const voucherType = requestedVoucherType || (transactionType === 'withdrawal' ? 'payment' : 'receipt');
  const latest = db.prepare(`
    SELECT MAX(CAST(voucher_no AS INTEGER)) AS number
    FROM financial_vouchers
    WHERE voucher_type = ?
  `).get(voucherType);
  const documentedLastNumber = voucherType === 'receipt' ? 442 : 384;
  const nextNumber = Math.max(Number(latest.number || 0), documentedLastNumber) + 1;
  const voucherNo = String(nextNumber).padStart(4, '0');
  const result = db.prepare(`
    INSERT INTO financial_vouchers (
      voucher_no, voucher_type, category, passbook_transaction_id, ledger_entry_id, member_id,
      amount, description, bank_reference, issued_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    voucherNo,
    voucherType,
    category || voucherCategoryByAccount[accountType],
    transactionId,
    ledgerEntryId,
    memberId,
    amount,
    description || null,
    bankReference || null,
    issuedBy
  );
  return {
    id: Number(result.lastInsertRowid),
    voucher_no: voucherNo,
    voucher_type: voucherType,
    category: category || voucherCategoryByAccount[accountType],
    amount,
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
      INSERT INTO saving_windows (period, opens_at, closes_at, opened_by)
      VALUES (?, datetime('now', 'localtime'), ?, ?)
    `).run(window.period, window.closes_at, req.user.id);
    logAudit(
      req.user.id,
      'OPEN_REGULAR_SAVING_WINDOW',
      'saving_windows',
      null,
      `Opened regular saving window for ${window.period}; closes ${window.closes_at}`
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
      SELECT v.*, m.member_code, m.full_name AS member_name,
      u.full_name AS issued_by_name, COALESCE(p.tx_date, v.issued_at) AS transaction_date
      FROM financial_vouchers v
      JOIN members m ON m.id = v.member_id
      LEFT JOIN users u ON u.id = v.issued_by
    LEFT JOIN passbook_transactions p ON p.id = v.passbook_transaction_id
      ORDER BY v.id DESC
      LIMIT 500
    `).all();
    res.json(vouchers);
  }
);

router.post('/vouchers', authenticateToken, authorizeRoles('accountant'), (req, res) => {
  const { voucher_type, category, member_id, amount, description, bank_reference } = req.body || {};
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

  db.exec('BEGIN IMMEDIATE');
  try {
  const member = db.prepare('SELECT id FROM members WHERE id = ?').get(memberId);
  if (!member) {
    db.exec('ROLLBACK');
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
  logAudit(req.user.id, 'ISSUE_FINANCIAL_VOUCHER', 'financial_vouchers', voucher.id, `${voucher.voucher_no}: ${category} ${roundedAmount} ETB`);
  db.exec('COMMIT');
  res.status(201).json({ message: 'Official voucher issued and ledger entry recorded.', voucher });
  } catch (error) {
  db.exec('ROLLBACK');
  res.status(500).json({ error: error.message });
  }
});

router.get(
  '/monthly-windows',
  authenticateToken,
  authorizeRoles('admin', 'chairperson', 'accountant', 'member'),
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
    const byMonth = new Map(savedWindows.map((window) => [window.month_name, window]));
    res.json(CALENDAR_MONTHS.map((monthName) => {
      const saved = byMonth.get(monthName);
      return {
        id: saved?.id || null,
        month_name: monthName,
        budget_year: budgetYear,
        status: saved?.status || 'closed',
        updated_at: saved?.updated_at || null,
      };
    }));
  }
);

router.put(
  '/monthly-windows/:budgetYear/:monthName',
  authenticateToken,
  authorizeRoles('admin', 'accountant'),
  (req, res) => {
    const target = resolveTargetPeriod(req.params.monthName, req.params.budgetYear);
    const status = req.body.status;
    if (!target) {
      return res.status(400).json({ error: 'A valid calendar month and budget year are required.' });
    }
    if (!['open', 'closed'].includes(status)) {
      return res.status(400).json({ error: 'Window status must be open or closed.' });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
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
        window,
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
  const member = db.prepare('SELECT * FROM members WHERE id = ?').get(memberId);
  if (!member) return res.status(404).json({ error: 'Member not found.' });

  if (req.user.role === 'member' && member.user_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only view your own passbook.' });
  }

  const savingTransactions = db
    .prepare(`
      SELECT pt.*, u.full_name AS recorded_by_name
      FROM passbook_transactions pt
      LEFT JOIN users u ON pt.recorded_by = u.id
      WHERE pt.member_id = ?
      ORDER BY pt.id DESC
    `)
    .all(memberId);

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
    WHERE r.member_id = ? AND r.status IN ('pending', 'rejected')
    ORDER BY r.id DESC
  `).all(memberId).map((transaction) => ({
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
    WHERE fl.member_id = ? AND fl.category = 'registration_fee' AND fl.entry_type = 'income'
    ORDER BY fl.entry_date DESC, fl.id DESC
  `).all(memberId).map((transaction) => ({
    ...transaction,
    id: `registration-fee-${transaction.id}`,
  }));
  const transactions = [...savingTransactions, ...pendingTransactions, ...registrationFeeTransactions]
    .sort((a, b) => (
      String(b.tx_date).localeCompare(String(a.tx_date)) ||
      Number(String(b.id).match(/\d+$/)?.[0] || 0) - Number(String(a.id).match(/\d+$/)?.[0] || 0)
    ));

  const regularSaving = Number(member.regular_saving_balance ?? 0);
  const nonRegularSaving = Number(member.non_regular_saving_balance ?? 0);
  const shareCapital = Number(member.share_balance ?? 0);
  res.set('Cache-Control', 'no-store');
  res.json({
    source: 'sqlite',
    member,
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

router.get('/:memberId/passbook', authenticateToken, getMemberPassbook);
passbookRouter.get('/:memberId', authenticateToken, getMemberPassbook);

const processSavingsTransaction = (req, res, approvalRequestId = null) => {
  const {
    member_id, account_type, tx_type, amount, share_qty, payment_method,
    payroll_period, month_name, budget_year, reference_no, remarks,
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
  if (account_type === 'regular_saving' && tx_type === 'withdrawal') {
    return res.status(403).json({
      error: 'Regular savings withdrawals require a member request, Chairperson approval, and Accountant disbursement.',
    });
  }
  if (reference_no != null && typeof reference_no !== 'string') {
    return res.status(400).json({ error: 'Bank or payroll reference must be text.' });
  }
  const bankReference = typeof reference_no === 'string' ? reference_no.trim() : '';
  if (bankReference.length > 200) {
    return res.status(400).json({ error: 'Bank or payroll reference must be 200 characters or fewer.' });
  }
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
      (req.user.role === 'member' || approvalRequestId) &&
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

    const shareUnitPrice = approvalRequest
      ? Number(approvalRequest.unit_share_price)
      : getSetting('share_unit_price');
    const qty = account_type === 'share' ? Number(share_qty) : 0;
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
      const newBalance = Number(
        (tx_type === 'withdrawal' ? currentBalance - txAmount : currentBalance + txAmount).toFixed(2)
      );
      balanceUpdates[account_type] = newBalance;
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
    if (account_type === 'share' && qty > 0) {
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
        issuedVouchers.push(issueVoucher({
          transactionId: Number(insertedTransaction.lastInsertRowid),
          memberId: member.id,
          accountType: transaction.account_type,
          transactionType: tx_type,
          amount: transaction.amount,
          description: transactionRemarks,
          bankReference,
          issuedBy: req.user.id,
        }));
      }
    }

    if (account_type === 'share' && tx_type === 'deposit') {
      db.prepare(`
        INSERT INTO financial_ledger (
          entry_type, category, amount, description, bank_reference, recorded_by, member_id
        ) VALUES ('income', 'share_capital', ?, ?, ?, ?, ?)
      `).run(
        txAmount,
        `Share capital purchase (${qty} share${qty === 1 ? '' : 's'}) for ${member.member_code} (${member.full_name})`,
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
    db.exec('COMMIT');
    res.status(201).json({
      message: 'Transaction recorded.',
      amount: txAmount,
      balance_after: balanceUpdates[account_type],
      total_balance_after: totalBalanceAfter,
      debit_breakdown: tx_type === 'withdrawal' ? ledgerTransactions : undefined,
      vouchers: issuedVouchers,
    });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
};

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
  (req, res) => {
    const amount = Number(req.body.amount);
    const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
    const requestedDate = typeof req.body.requested_date === 'string'
      ? req.body.requested_date.trim()
      : '';
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: 'Withdrawal amount must be greater than zero.' });
    }
    if (!reason || reason.length > 1000) {
      return res.status(400).json({ error: 'A reason of 1 to 1000 characters is required.' });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedDate) ||
      Number.isNaN(Date.parse(`${requestedDate}T00:00:00Z`)) ||
      new Date(`${requestedDate}T00:00:00Z`).toISOString().slice(0, 10) !== requestedDate) {
      return res.status(400).json({ error: 'A valid request date in YYYY-MM-DD format is required.' });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      const member = db.prepare(`
        SELECT id, status, regular_saving_balance, non_regular_saving_balance
        FROM members WHERE user_id = ?
      `).get(req.user.id);
      if (!member || member.status !== 'active') {
        db.exec('ROLLBACK');
        return res.status(403).json({ error: 'Only active members may request a savings withdrawal.' });
      }
      if (getSetting('enable_regular_saving') !== 1) {
        db.exec('ROLLBACK');
        return res.status(400).json({ error: 'Regular saving is disabled in system settings.' });
      }
      const committed = db.prepare(`
        SELECT COALESCE(SUM(amount), 0) AS amount
        FROM saving_withdrawal_requests
        WHERE member_id = ? AND (
          status = 'Pending' OR (status = 'Approved' AND disbursed_at IS NULL)
        )
      `).get(member.id);
      const available = Number((
        Number(member.regular_saving_balance || 0) - Number(committed.amount || 0)
      ).toFixed(2));
      const txAmount = Number(amount.toFixed(2));
      if (txAmount <= 0 || txAmount > available) {
        db.exec('ROLLBACK');
        return res.status(400).json({
          error: `Requested amount exceeds available regular savings (${Math.max(0, available).toLocaleString()} ETB).`,
        });
      }

      const threshold = getSetting('withdrawal_saving_limit_threshold');
      const remainingCombinedSavings = Number((
        Number(member.regular_saving_balance || 0) +
        Number(member.non_regular_saving_balance || 0) - txAmount
        - Number(committed.amount || 0)
      ).toFixed(2));
      const thresholdException = remainingCombinedSavings < threshold ? 1 : 0;
      const result = db.prepare(`
        INSERT INTO saving_withdrawal_requests (
          member_id, amount, reason, requested_date, threshold_exception
        ) VALUES (?, ?, ?, ?, ?)
      `).run(member.id, txAmount, reason, requestedDate, thresholdException);
      logAudit(
        req.user.id,
        'SAVING_WITHDRAWAL_REQUESTED',
        'saving_withdrawal_requests',
        Number(result.lastInsertRowid),
        `Member ${member.id} requested ${txAmount} ETB from regular savings${thresholdException ? ' (below configured savings threshold)' : ''}`
      );
      db.exec('COMMIT');
      return res.status(201).json({
        request_id: Number(result.lastInsertRowid),
        status: 'Pending',
        threshold_exception: Boolean(thresholdException),
        message: 'Withdrawal request submitted for Chairperson review.',
      });
    } catch (error) {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: error.message });
    }
  }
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
      if (decision === 'approve') {
        if (request.member_status !== 'active') {
          db.exec('ROLLBACK');
          return res.status(400).json({ error: 'Only active members may have withdrawal requests approved.' });
        }
        const otherApprovedCommitments = db.prepare(`
          SELECT COALESCE(SUM(amount), 0) AS amount
          FROM saving_withdrawal_requests
          WHERE member_id = ? AND status = 'Approved'
            AND disbursed_at IS NULL AND id != ?
        `).get(request.member_id, requestId);
        const currentThreshold = getSetting('withdrawal_saving_limit_threshold');
        thresholdException =
          Number(request.regular_saving_balance || 0) +
          Number(request.non_regular_saving_balance || 0) -
          Number(otherApprovedCommitments.amount || 0) -
          Number(request.amount) < currentThreshold;
        if (thresholdException && !reviewNote) {
          db.exec('ROLLBACK');
          return res.status(400).json({ error: 'A Chairperson review note is required to approve a threshold exception.' });
        }
        const available = Number((
          Number(request.regular_saving_balance || 0) - Number(otherApprovedCommitments.amount || 0)
        ).toFixed(2));
        if (Number(request.amount) > available) {
          db.exec('ROLLBACK');
          return res.status(409).json({ error: 'Insufficient uncommitted regular savings to approve this request.' });
        }
      }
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

    db.exec('BEGIN IMMEDIATE');
    try {
      const request = db.prepare(`
        SELECT r.*, m.full_name, m.member_code, m.regular_saving_balance
        FROM saving_withdrawal_requests r
        JOIN members m ON r.member_id = m.id
        WHERE r.id = ? AND r.status = 'Approved' AND r.disbursed_at IS NULL
      `).get(requestId);
      if (!request) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'Only an approved, undistributed request can be paid.' });
      }
      const amount = Number(Number(request.amount).toFixed(2));
      const balanceAfter = Number((Number(request.regular_saving_balance || 0) - amount).toFixed(2));
      if (balanceAfter < 0) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'Insufficient regular savings balance to disburse this request.' });
      }
      db.prepare(`
        UPDATE members SET regular_saving_balance = ? WHERE id = ?
      `).run(balanceAfter, request.member_id);
      const transaction = db.prepare(`
        INSERT INTO passbook_transactions (
          member_id, account_type, tx_type, amount, balance_after,
          payment_method, reference_no, remarks, recorded_by
        ) VALUES (?, 'regular_saving', 'withdrawal', ?, ?, 'system', ?, ?, ?)
      `).run(
        request.member_id,
        amount,
        balanceAfter,
        `WR-${String(requestId).padStart(6, '0')}`,
        `Chairperson-approved withdrawal request #${requestId}: ${request.reason}`,
        req.user.id
      );
      const voucher = issueVoucher({
        transactionId: Number(transaction.lastInsertRowid),
        memberId: request.member_id,
        accountType: 'regular_saving',
        transactionType: 'withdrawal',
        amount,
        description: `Regular savings withdrawal for ${request.full_name} (${request.member_code}); request #${requestId}`,
        bankReference: `WR-${String(requestId).padStart(6, '0')}`,
        issuedBy: req.user.id,
        category: 'መደበኛ ቁጠባ',
      });
      db.prepare(`
        UPDATE saving_withdrawal_requests
        SET disbursed_by = ?, disbursed_at = CURRENT_TIMESTAMP, voucher_id = ?
        WHERE id = ? AND status = 'Approved' AND disbursed_at IS NULL
      `).run(req.user.id, voucher.id, requestId);
      logAudit(
        req.user.id,
        'SAVING_WITHDRAWAL_DISBURSED',
        'saving_withdrawal_requests',
        requestId,
        `Disbursed ${amount} ETB to member ${request.member_id} using Payment Voucher ${voucher.voucher_no}`
      );
      db.exec('COMMIT');
      return res.status(201).json({
        message: 'Withdrawal disbursed and Payment Voucher generated.',
        request_id: requestId,
        amount,
        balance_after: balanceAfter,
        voucher,
      });
    } catch (error) {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: error.message });
    }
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
        error: 'Regular savings withdrawals must use the Chairperson-approved withdrawal request workflow.',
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
          `Approved monthly ${currentRequest.account_type} payroll deduction change to ${savingAmount} ETB from request #${requestId}`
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
  authorizeRoles('accountant', 'member'),
  (req, res) => {
    const memberId = Number(req.params.memberId);
    if (!Number.isInteger(memberId) || memberId <= 0) {
      return res.status(400).json({ error: 'A valid member ID is required.' });
    }
    if (req.body.reference_no != null && typeof req.body.reference_no !== 'string') {
      return res.status(400).json({ error: 'Bank or payroll reference must be text.' });
    }
    const bankReference = typeof req.body.reference_no === 'string'
      ? req.body.reference_no.trim()
      : '';
    if (bankReference.length > 200) {
      return res.status(400).json({ error: 'Bank or payroll reference must be 200 characters or fewer.' });
    }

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

      const savingAmount = Number(monthlyRegularSaving.toFixed(2));
      const savingTypeLabel =
        savingType === 'regular_saving' ? 'Regular Saving' : 'Non-Regular Saving';
      if (req.user.role === 'member') {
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
          'Regular saving payroll deduction change request',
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
          message: `Monthly ${savingTypeLabel} payroll deduction change to ${savingAmount} ETB submitted for Chairperson approval.`,
          reference_no: bankReference || null,
          monthly_regular_saving: savingAmount,
          monthly_saving_type: savingType,
          interest_preference: interestPreference,
        });
      }
      const balanceAfter = Number((member[balanceColumn] + savingAmount).toFixed(2));
      db.prepare(`
        UPDATE members
        SET monthly_regular_saving = ?, monthly_saving_type = ?, interest_preference = ?,
            ${balanceColumn} = ?
        WHERE id = ?
      `).run(savingAmount, savingType, interestPreference, balanceAfter, memberId);
      let voucher = null;
      if (savingAmount > 0) {
            const insertedTransaction = db.prepare(`
              INSERT INTO passbook_transactions (
                member_id, account_type, tx_type, amount, balance_after,
                payment_method, payroll_period, remarks, recorded_by
              ) VALUES (?, ?, 'deposit', ?, ?, 'system', ?, ?, ?)
            `).run(
              memberId,
              savingType,
              savingAmount,
              balanceAfter,
              targetPeriod ? `${targetPeriod.month_name}/${targetPeriod.budget_year}` : null,
              'Monthly saving plan contribution',
              req.user.id
            );
            voucher = issueVoucher({
              transactionId: Number(insertedTransaction.lastInsertRowid),
              memberId,
              accountType: savingType,
              transactionType: 'deposit',
              amount: savingAmount,
              description: 'Monthly saving plan contribution',
              bankReference,
              issuedBy: req.user.id,
            });
      }
      logAudit(
        req.user.id,
        'UPDATE_SAVING_PLAN',
        'members',
        memberId,
        `Monthly ${savingTypeLabel} plan set to ${savingAmount} ETB${targetPeriod ? ` for ${targetPeriod.month_name}/${targetPeriod.budget_year}` : ''}${savingAmount > 0 ? '; contribution posted' : '; payroll deduction stopped'}; interest preference: ${interestPreference}`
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
        vouchers: voucher ? [voucher] : [],
      });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err.message });
    }
  }
);

router.post('/run-monthly-interest', authenticateToken, authorizeRoles('accountant'), (req, res) => {
  const payrollPeriod = String(req.body.payroll_period || '').trim();
  if (!payrollPeriod) {
    return res.status(400).json({ error: 'payroll_period is required to prevent duplicate monthly interest runs.' });
  }
  if (getSetting('enable_regular_saving') !== 1) {
    return res.status(400).json({ error: 'Regular saving is disabled in system settings.' });
  }
  const annualRate = getSetting('saving_interest_rate');
  const daysHeld = 30;

  db.exec('BEGIN IMMEDIATE');
  try {
    const existingRun = db.prepare('SELECT payroll_period FROM saving_interest_runs WHERE payroll_period = ?')
      .get(payrollPeriod);
    const legacyRun = db.prepare(`
      SELECT id FROM passbook_transactions
      WHERE tx_type = 'interest' AND payroll_period = ? LIMIT 1
    `).get(payrollPeriod);
    if (existingRun || legacyRun) {
      db.exec('ROLLBACK');
      return res.status(409).json({ error: `Saving interest for ${payrollPeriod} has already been applied.` });
    }

    const activeMembers = db
      .prepare("SELECT * FROM members WHERE status = 'active' AND regular_saving_balance > 0")
      .all();
    let totalInterestPaid = 0;
    let membersCredited = 0;
    for (const m of activeMembers) {
      if (m.interest_preference === 'interest_free') continue;
      const interest = Number(
        ((m.regular_saving_balance * (annualRate / 100) * daysHeld) / 360).toFixed(2)
      );
      if (interest <= 0) continue;
      const newBal = Number((m.regular_saving_balance + interest).toFixed(2));
      membersCredited += 1;

      db.prepare('UPDATE members SET regular_saving_balance = ? WHERE id = ?').run(newBal, m.id);
      db.prepare(`
        INSERT INTO passbook_transactions (
          member_id, account_type, tx_type, amount, balance_after,
          payment_method, payroll_period, remarks, recorded_by
        ) VALUES (?, 'regular_saving', 'interest', ?, ?, 'system', ?, ?, ?)
      `).run(
        m.id,
        interest,
        newBal,
        payrollPeriod,
        `Monthly saving interest (${annualRate}% p.a.)`,
        req.user.id
      );
      totalInterestPaid += interest;
    }
    const roundedTotalInterest = Number(totalInterestPaid.toFixed(2));
    db.prepare(`
      INSERT INTO saving_interest_runs (payroll_period, members_credited, total_interest, recorded_by)
      VALUES (?, ?, ?, ?)
    `).run(payrollPeriod, membersCredited, roundedTotalInterest, req.user.id);
    if (roundedTotalInterest > 0) {
      db.prepare(`
        INSERT INTO financial_ledger (entry_type, category, amount, description, recorded_by)
        VALUES ('expense', 'saving_interest', ?, ?, ?)
      `).run(roundedTotalInterest, `Monthly regular saving interest for ${payrollPeriod}`, req.user.id);
    }
    logAudit(
      req.user.id,
      'MONTHLY_INTEREST_RUN',
      'passbook_transactions',
      null,
      `Applied ${annualRate}% interest to ${membersCredited} members for ${payrollPeriod}`
    );
    db.exec('COMMIT');
    res.json({
      message: 'Monthly saving interest applied.',
      members_credited: membersCredited,
      total_interest_etb: roundedTotalInterest,
    });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

router.transactionsRouter = transactionsRouter;
router.passbookRouter = passbookRouter;

module.exports = router;