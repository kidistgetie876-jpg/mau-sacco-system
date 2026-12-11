const express = require('express');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');
const { issueVoucher, voucherCategoryByAccount } = require('../utils/financialVouchers');

const router = express.Router();
const CALENDAR_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const PAYROLL_VIEW_ROLES = ['finance', 'accountant', 'chairperson', 'auditor'];
const PAYROLL_AUTHORIZATION_ROLES = ['chairperson'];
const PAYROLL_RECEIPT_ROLES = ['finance', 'accountant', 'chairperson', 'auditor'];

function resolvePayrollPeriod({ month_name: monthName, budget_year: budgetYear, payroll_period: payrollPeriod }) {
  if ((!monthName || budgetYear == null) && payrollPeriod) {
    const match = String(payrollPeriod).trim().match(/^([a-z]+)\s*[/.-]\s*(\d{4})$/i);
    if (match) {
      monthName = match[1];
      budgetYear = match[2];
    }
  }
  const canonicalMonth = CALENDAR_MONTHS.find(
    (month) => month.toLowerCase() === String(monthName || '').trim().toLowerCase()
  );
  const numericYear = Number(budgetYear);
  if (!canonicalMonth || !Number.isInteger(numericYear) || numericYear < 1 || numericYear > 9999) {
    return null;
  }
  return {
    month_name: canonicalMonth,
    budget_year: numericYear,
    payroll_period: `${canonicalMonth}/${numericYear}`,
  };
}

function getExistingPayrollStatus(period) {
  const existingBatch = db.prepare(`
    SELECT COALESCE(
      receipt_status,
      CASE WHEN status = 'pending' THEN workflow_stage ELSE status END
    ) AS existing_status
    FROM payroll_approval_batches
    WHERE payroll_period = ?
      AND (
        status = 'approved'
        OR (status = 'pending' AND workflow_stage IN ('authorized', 'submitted', 'approved'))
      )
    ORDER BY id DESC
    LIMIT 1
  `).get(period.payroll_period);
  if (existingBatch) return existingBatch.existing_status;

  const alreadyPosted = db.prepare(
    'SELECT 1 AS exists_flag FROM payroll_deductions WHERE payroll_period = ? LIMIT 1'
  ).get(period.payroll_period);
  return alreadyPosted ? 'approved' : null;
}

function calculatePayrollItems(payrollPeriod) {
  const activeMembers = db.prepare(`
    SELECT id, ledger_no, member_code, full_name, staff_category,
      monthly_salary, monthly_regular_saving, monthly_saving_percentage
    FROM members
    WHERE status = 'active'
    ORDER BY full_name COLLATE NOCASE ASC, id ASC
  `).all();
  const items = [];

  for (const member of activeMembers) {
    const monthlySalary = Number(member.monthly_salary || 0);
    if (!Number.isFinite(monthlySalary) || monthlySalary <= 0) continue;
    const percentage = Number(member.monthly_saving_percentage);
    const savingAmt = Number((
      Number.isFinite(percentage) && percentage > 0
        ? monthlySalary * percentage / 100
        : Number(member.monthly_regular_saving || 0)
    ).toFixed(2));
    if (savingAmt > monthlySalary) {
      throw new Error(`Regular saving deduction for ${member.full_name} exceeds monthly salary ${monthlySalary} ETB. Payroll was not calculated.`);
    }
    let loanAmt = 0;
    let loanId = null;
    let loanScheduleId = null;
    const activeLoan = db.prepare(
      "SELECT * FROM loans WHERE member_id = ? AND status = 'disbursed' LIMIT 1"
    ).get(member.id);

    if (activeLoan) {
      const nextInst = db.prepare(`
        SELECT * FROM loan_schedule
        WHERE loan_id = ? AND is_paid = 0
        ORDER BY installment_no ASC LIMIT 1
      `).get(activeLoan.id);
      if (nextInst) {
        loanAmt = Number(Number(nextInst.total_payment).toFixed(2));
        loanId = activeLoan.id;
        loanScheduleId = nextInst.id;
      }
    }

    const total = Number((savingAmt + loanAmt).toFixed(2));
    if (total <= 0) continue;
    items.push({
      member_id: member.id,
      member_code: member.member_code,
      full_name: member.full_name,
      ledger_no: member.ledger_no || null,
      monthly_salary: monthlySalary,
      staff_category: member.staff_category,
      saving_account_type: 'regular_saving',
      saving_amount: savingAmt,
      loan_repayment_amount: loanAmt,
      loan_id: loanId,
      loan_schedule_id: loanScheduleId,
      total_amount: total,
      remarks: payrollPeriod,
    });
  }
  return items;
}

function getPayrollTotals(items) {
  return items.reduce((totals, item) => ({
    total_saving: Number((totals.total_saving + item.saving_amount).toFixed(2)),
    total_loan: Number((totals.total_loan + item.loan_repayment_amount).toFixed(2)),
    grand_total: Number((totals.grand_total + item.total_amount).toFixed(2)),
  }), { total_saving: 0, total_loan: 0, grand_total: 0 });
}

function payrollConflict(message) {
  const error = new Error(message);
  error.statusCode = 409;
  return error;
}

function postPayrollDeductions(batch, batchId, bankReference, userId, { issueMemberReceipts = false } = {}) {
  const batchCents = Math.round(Number(batch.total_amount) * 100);
  const items = db.prepare(`
    SELECT * FROM payroll_approval_items WHERE batch_id = ? ORDER BY id ASC
  `).all(batchId);
  if (items.length !== Number(batch.member_count)) {
    throw payrollConflict('The payroll item count does not match the authorized member count. No entries were posted.');
  }
  const itemTotal = Number(items.reduce((sum, item) => sum + Number(item.total_amount), 0).toFixed(2));
  if (Math.round(itemTotal * 100) !== batchCents) {
    throw payrollConflict('The payroll item total does not match the batch total. No entries were posted.');
  }

  const preparedItems = [];
  for (const item of items) {
    const member = db.prepare('SELECT * FROM members WHERE id = ?').get(item.member_id);
    if (!member || member.status !== 'active') {
      throw payrollConflict(`Member ${item.member_id} is no longer active. No payroll deductions were posted.`);
    }

    let loan = null;
    let installment = null;
    if (item.loan_schedule_id != null) {
      loan = db.prepare('SELECT * FROM loans WHERE id = ?').get(item.loan_id);
      installment = db.prepare('SELECT * FROM loan_schedule WHERE id = ?').get(item.loan_schedule_id);
      const nextInstallment = loan && db.prepare(`
        SELECT id FROM loan_schedule
        WHERE loan_id = ? AND is_paid = 0
        ORDER BY installment_no ASC LIMIT 1
      `).get(loan.id);
      if (
        !loan ||
        loan.status !== 'disbursed' ||
        !installment ||
        Number(installment.loan_id) !== Number(loan.id) ||
        Number(installment.is_paid) !== 0 ||
        !nextInstallment ||
        Number(nextInstallment.id) !== Number(installment.id) ||
        Math.round(Number(installment.total_payment) * 100) !== Math.round(Number(item.loan_repayment_amount) * 100)
      ) {
        throw payrollConflict(`The pending loan installment for ${member.full_name} has changed. No payroll deductions were posted.`);
      }
    }
    preparedItems.push({ item, member, loan, installment });
  }

  const vouchers = [];
  for (const { item, member, loan, installment } of preparedItems) {
    if (item.saving_amount > 0) {
      const existingSavingEntry = db.prepare(`
        SELECT id FROM passbook_transactions
        WHERE member_id = ? AND account_type = 'regular_saving'
          AND tx_type = 'deposit' AND payment_method = 'payroll_deduction'
          AND payroll_period = ?
        LIMIT 1
      `).get(member.id, batch.payroll_period);
      if (existingSavingEntry) {
        throw payrollConflict(`Regular saving for ${member.full_name} was already posted for ${batch.payroll_period}. No duplicate deduction was applied.`);
      }
      const balanceColumn = item.saving_account_type === 'non_regular_saving'
        ? 'non_regular_saving_balance'
        : 'regular_saving_balance';
      const balanceAfter = Number(
        (Number(member[balanceColumn] ?? 0) + Number(item.saving_amount)).toFixed(2)
      );
      db.prepare(`UPDATE members SET ${balanceColumn} = ? WHERE id = ?`)
        .run(balanceAfter, member.id);
      const passbookTransaction = db.prepare(`
        INSERT INTO passbook_transactions (
          member_id, account_type, tx_type, amount, balance_after,
          payment_method, payroll_period, reference_no, remarks, recorded_by
        ) VALUES (?, ?, 'deposit', ?, ?, 'payroll_deduction', ?, ?, 'Monthly payroll saving', ?)
      `).run(
        member.id,
        item.saving_account_type,
        item.saving_amount,
        balanceAfter,
        batch.payroll_period,
        bankReference,
        userId
      );
      const category = voucherCategoryByAccount[item.saving_account_type];
      const ledgerEntry = db.prepare(`
        INSERT INTO financial_ledger (
          entry_type, category, amount, description, bank_reference, member_id,
          recorded_by, affects_treasury
        ) VALUES ('income', ?, ?, ?, ?, ?, ?, 0)
      `).run(
        category,
        item.saving_amount,
        `Payroll ${batch.payroll_period} regular saving deduction`,
        bankReference,
        member.id,
        userId
      );
      if (issueMemberReceipts) {
        const voucher = issueVoucher({
          transactionId: Number(passbookTransaction.lastInsertRowid),
          ledgerEntryId: Number(ledgerEntry.lastInsertRowid),
          memberId: member.id,
          accountType: item.saving_account_type,
          transactionType: 'deposit',
          amount: item.saving_amount,
          description: `Payroll ${batch.payroll_period} regular saving deduction`,
          bankReference,
          issuedBy: userId,
          payrollBatchId: batchId,
        });
        vouchers.push({
          ...voucher,
          member_name: member.full_name,
          member_code: member.member_code,
        });
      }
    }

    if (installment && loan) {
      const paid = db.prepare(`
        UPDATE loan_schedule
        SET is_paid = 1, paid_at = CURRENT_TIMESTAMP,
            payment_method = 'payroll_deduction', recorded_by = ?
        WHERE id = ? AND is_paid = 0
      `).run(userId, installment.id);
      if (paid.changes !== 1) {
        throw payrollConflict('Loan installment changed during payroll posting. No payroll deductions were posted.');
      }
      const remainingBalance = Number(installment.ending_balance);
      db.prepare('UPDATE loans SET remaining_balance = ?, status = ? WHERE id = ?').run(
        remainingBalance,
        remainingBalance <= 0 ? 'completed' : 'disbursed',
        loan.id
      );
      const incomeCategory =
        loan.loan_type === 'interest_free_service_10' ? 'service_charge' : 'loan_interest';
      db.prepare(`
        INSERT INTO financial_ledger (
          entry_type, category, amount, description, bank_reference, member_id,
          recorded_by, affects_treasury
        ) VALUES ('income', ?, ?, ?, ?, ?, ?, 0)
      `).run(
        incomeCategory,
        installment.interest_amount,
        `Payroll ${batch.payroll_period} - ${loan.loan_code} #${installment.installment_no}`,
        bankReference,
        member.id,
        userId
      );
    }

    db.prepare(`
      INSERT INTO payroll_deductions (
        payroll_period, member_id, ledger_no, staff_category,
        saving_amount, loan_repayment_amount, total_amount, remarks,
        posted_to_ledger, recorded_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      batch.payroll_period,
      member.id,
      item.ledger_no,
      item.staff_category,
      item.saving_amount,
      item.loan_repayment_amount,
      item.total_amount,
      item.remarks,
      userId
    );
  }

  const treasuryEntry = db.prepare(`
    INSERT INTO financial_ledger (
      entry_type, category, amount, description, bank_reference,
      recorded_by, entry_date, affects_treasury
    ) VALUES (
      'income', 'Monthly Payroll Deduction', ?, ?, ?, ?, ?, 1
    )
  `).run(
    batch.total_amount,
    `Monthly Payroll Deduction - ${batch.payroll_period} deposited to the MAU SACCO bank account`,
    bankReference,
    userId,
    batch.deposit_date || new Date().toISOString().slice(0, 10)
  );
  return {
    vouchers,
    member_count: preparedItems.length,
    treasury_ledger_entry_id: Number(treasuryEntry.lastInsertRowid),
  };
}

router.get(
  '/preview',
  authenticateToken,
  authorizeRoles('chairperson', 'finance', 'accountant', 'auditor'),
  (req, res) => {
    const period = resolvePayrollPeriod(req.query);
    if (!period) {
      return res.status(400).json({ error: 'Select a valid payroll month and budget year.' });
    }

    const rows = calculatePayrollItems(period.payroll_period);
    const totals = getPayrollTotals(rows);
    const existingStatus = getExistingPayrollStatus(period);
    res.json({
      ...period,
      rows,
      ...totals,
      can_submit: !existingStatus,
      existing_status: existingStatus,
    });
  }
);

router.get(
  '/',
  authenticateToken,
  authorizeRoles(...PAYROLL_VIEW_ROLES),
  (req, res) => {
    const period = req.query.period;
    if (period) {
      const batchId = Number(req.query.batch_id);
      const approvalBatch = Number.isSafeInteger(batchId) && batchId > 0
        ? db.prepare('SELECT id, status, workflow_stage, receipt_status FROM payroll_approval_batches WHERE id = ? AND payroll_period = ?').get(batchId, period)
        : db.prepare(`
          SELECT id, status, workflow_stage, receipt_status FROM payroll_approval_batches
          WHERE payroll_period = ? ORDER BY id DESC LIMIT 1
        `).get(period);
      if (approvalBatch && approvalBatch.status !== 'approved') {
        const rows = db.prepare(`
          SELECT i.id, b.payroll_period, i.member_id, i.ledger_no, i.staff_category,
            i.saving_amount, i.loan_repayment_amount, i.total_amount, i.remarks,
            m.full_name, m.member_code, m.monthly_salary,
            COALESCE(
              b.receipt_status,
              CASE WHEN b.status = 'pending' THEN b.workflow_stage ELSE b.status END
            ) AS batch_status,
            b.deposit_reference, b.deposit_date, b.submitted_at,
            b.deposit_proof_type, b.finance_posted_at
          FROM payroll_approval_items i
          JOIN payroll_approval_batches b ON i.batch_id = b.id
          JOIN members m ON i.member_id = m.id
          WHERE i.batch_id = ?
          ORDER BY i.staff_category ASC, i.id ASC
        `).all(approvalBatch.id);
        return res.json(rows);
      }
      const rows = db
        .prepare(`
          SELECT p.*, m.full_name, m.member_code, m.monthly_salary
          FROM payroll_deductions p
          JOIN members m ON p.member_id = m.id
          WHERE p.payroll_period = ?
          ORDER BY p.staff_category ASC, p.id ASC
        `)
        .all(period);
      return res.json(rows);
    }

    const batches = db.prepare(`
      SELECT b.id AS batch_id, b.payroll_period, b.member_count,
        COALESCE(SUM(i.saving_amount), 0) AS total_saving,
        COALESCE(SUM(i.loan_repayment_amount), 0) AS total_loan,
        COALESCE(SUM(i.total_amount), 0) AS grand_total,
        COALESCE(
          b.receipt_status,
          CASE WHEN b.status = 'pending' THEN b.workflow_stage ELSE b.status END
        ) AS status,
        b.workflow_stage, b.deposit_reference, b.deposit_date, b.submitted_at,
        b.created_at, b.receipt_status, b.deposit_proof_type,
        (
          SELECT v.voucher_no FROM financial_vouchers v
          WHERE v.payroll_batch_id = b.id AND v.member_id IS NULL
          ORDER BY v.id DESC LIMIT 1
        ) AS official_receipt_no
      FROM payroll_approval_batches b
      LEFT JOIN payroll_approval_items i ON i.batch_id = b.id
      GROUP BY b.id
      UNION ALL
      SELECT NULL AS batch_id, p.payroll_period, COUNT(*) AS member_count,
        SUM(p.saving_amount) AS total_saving,
        SUM(p.loan_repayment_amount) AS total_loan,
        SUM(p.total_amount) AS grand_total,
        'approved' AS status, 'approved' AS workflow_stage,
        NULL AS deposit_reference, NULL AS deposit_date, NULL AS submitted_at,
        MAX(p.created_at) AS created_at, NULL AS receipt_status,
        NULL AS deposit_proof_type, NULL AS official_receipt_no
      FROM payroll_deductions p
      WHERE NOT EXISTS (
        SELECT 1 FROM payroll_approval_batches b
        WHERE b.payroll_period = p.payroll_period
      )
      GROUP BY p.payroll_period
      ORDER BY created_at DESC
    `).all();
    res.json(batches);
  }
);

router.post('/process', authenticateToken, authorizeRoles(...PAYROLL_AUTHORIZATION_ROLES), (req, res) => {
  const period = resolvePayrollPeriod(req.body || {});
  if (!period) {
    return res.status(400).json({ error: 'Select a valid payroll month and budget year.' });
  }

  let transactionStarted = false;
  try {
    db.exec('BEGIN IMMEDIATE');
    transactionStarted = true;
    const existingStatus = getExistingPayrollStatus(period);
    if (existingStatus) {
      db.exec('ROLLBACK');
      transactionStarted = false;
      return res.status(409).json({
        error: `Payroll for ${period.month_name} ${period.budget_year} has already been ${existingStatus}.`,
      });
    }

    const approvalItems = calculatePayrollItems(period.payroll_period);
    if (approvalItems.length === 0) {
      db.exec('ROLLBACK');
      transactionStarted = false;
      return res.status(400).json({
        error: 'No active members have a positive saving commitment or payroll loan installment.',
      });
    }
    const { grand_total: grandTotal } = getPayrollTotals(approvalItems);
    const batch = db.prepare(`
      INSERT INTO payroll_approval_batches (
        payroll_period, member_count, total_amount, requested_by, workflow_stage, receipt_status
      ) VALUES (?, ?, ?, ?, 'authorized', 'authorized')
    `).run(period.payroll_period, approvalItems.length, grandTotal, req.user.id);
    const insertItem = db.prepare(`
      INSERT INTO payroll_approval_items (
        batch_id, member_id, ledger_no, staff_category, saving_account_type,
        saving_amount, loan_repayment_amount, loan_id, loan_schedule_id,
        total_amount, remarks
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const item of approvalItems) {
      insertItem.run(
        batch.lastInsertRowid,
        item.member_id,
        item.ledger_no,
        item.staff_category,
        item.saving_account_type,
        item.saving_amount,
        item.loan_repayment_amount,
        item.loan_id,
        item.loan_schedule_id,
        item.total_amount,
        item.remarks
      );
    }

    logAudit(
      req.user.id,
      'AUTHORIZE_PAYROLL_DEDUCTION_ORDER',
      'payroll_approval_batches',
      batch.lastInsertRowid,
      `Authorized ${period.payroll_period} for ${approvalItems.length} members (${grandTotal} ETB)`
    );
    db.exec('COMMIT');
    transactionStarted = false;
    return res.status(202).json({
      status: 'authorized',
      batch_id: Number(batch.lastInsertRowid),
      message: `The ${period.payroll_period} monthly deduction order was authorized and forwarded to Finance.`,
      members_processed: approvalItems.length,
      grand_total: grandTotal,
    });
  } catch (error) {
    if (transactionStarted) db.exec('ROLLBACK');
    return res.status(500).json({ error: error.message });
  }
});

router.post(
  '/:batchId/submit',
  authenticateToken,
  authorizeRoles('finance'),
  (req, res) => {
    const batchId = Number(req.params.batchId);
    const depositReference = typeof req.body?.deposit_reference === 'string'
      ? req.body.deposit_reference.trim()
      : '';
    const depositDate = typeof req.body?.deposit_date === 'string'
      ? req.body.deposit_date.trim()
      : '';
    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(depositDate)
      ? new Date(`${depositDate}T00:00:00.000Z`)
      : null;
    if (!Number.isSafeInteger(batchId) || batchId <= 0) {
      return res.status(400).json({ error: 'A valid payroll batch ID is required.' });
    }
    if (!depositReference || depositReference.length > 200) {
      return res.status(400).json({ error: 'Enter the CBE bank deposit reference.' });
    }
    if (!parsedDate || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== depositDate) {
      return res.status(400).json({ error: 'Enter a valid bank deposit date in YYYY-MM-DD format.' });
    }

    let transactionStarted = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      transactionStarted = true;
      const batch = db.prepare(`
        SELECT * FROM payroll_approval_batches
        WHERE id = ? AND status = 'pending' AND workflow_stage = 'authorized'
          AND COALESCE(receipt_status, 'authorized') = 'authorized'
      `).get(batchId);
      if (!batch) {
        db.exec('ROLLBACK');
        transactionStarted = false;
        return res.status(409).json({ error: 'This deduction order is no longer awaiting Finance submission.' });
      }
      const roleAuthorization = db.prepare(`
        SELECT id, reason
        FROM role_authorizations
        WHERE role = 'finance' AND period = ? AND status = 'open'
        ORDER BY id DESC LIMIT 1
      `).get(batch.payroll_period);
      if (!roleAuthorization) {
        db.exec('ROLLBACK');
        transactionStarted = false;
        return res.status(409).json({
          error: `No open Finance role authorization exists for ${batch.payroll_period}. Open access from the Chairperson Role & Month Authorization page.`,
        });
      }
      const duplicateReference = db.prepare(`
        SELECT id FROM payroll_approval_batches
        WHERE id != ? AND (
          deposit_reference = ? OR bank_reference = ?
        )
        LIMIT 1
      `).get(batchId, depositReference, depositReference);
      if (duplicateReference) {
        db.exec('ROLLBACK');
        transactionStarted = false;
        return res.status(409).json({ error: 'This bank deposit reference has already been used for another payroll batch.' });
      }

      const posting = postPayrollDeductions(
        { ...batch, deposit_date: depositDate },
        batchId,
        depositReference,
        req.user.id
      );
      const updated = db.prepare(`
        UPDATE payroll_approval_batches
        SET workflow_stage = 'submitted',
            receipt_status = 'submitted_awaiting_receipt',
            deposit_reference = ?, deposit_date = ?, deposit_proof_type = 'system_generated',
            submitted_by = ?, submitted_at = CURRENT_TIMESTAMP,
            finance_posted_at = CURRENT_TIMESTAMP, finance_ledger_entry_id = ?
        WHERE id = ? AND status = 'pending' AND workflow_stage = 'authorized'
          AND COALESCE(receipt_status, 'authorized') = 'authorized'
      `).run(
        depositReference,
        depositDate,
        req.user.id,
        posting.treasury_ledger_entry_id,
        batchId
      );
      if (updated.changes !== 1) {
        throw payrollConflict('This deduction order is no longer awaiting Finance submission.');
      }
      db.prepare(`
        UPDATE role_authorizations
        SET status = 'processed', processed_at = CURRENT_TIMESTAMP
        WHERE role = 'finance'
          AND period = ?
          AND status = 'open'
      `).run(batch.payroll_period);
      logAudit(
        req.user.id,
        'SUBMIT_PAYROLL_AND_POST_DEDUCTIONS',
        'payroll_approval_batches',
        batchId,
        `Submitted ${batch.payroll_period} with CBE reference ${depositReference} dated ${depositDate}; posted ${posting.member_count} members and ${batch.total_amount} ETB to treasury.`
      );
      const depositProof = db.prepare(`
        SELECT b.id AS batch_id, b.payroll_period, b.member_count, b.total_amount,
          b.deposit_reference, b.deposit_date, b.submitted_at, b.finance_posted_at,
          b.deposit_proof_type, u.full_name AS submitted_by_name
        FROM payroll_approval_batches b
        LEFT JOIN users u ON u.id = b.submitted_by
        WHERE b.id = ?
      `).get(batchId);
      db.exec('COMMIT');
      transactionStarted = false;
      return res.json({
        status: 'submitted_awaiting_receipt',
        batch_id: batchId,
        proof_type: 'system_generated',
        deposit_proof: depositProof,
        official_receipt: null,
        official_receipt_status: 'awaiting_accountant_verification',
        message: `The ${batch.payroll_period} payroll was posted with a generated CBE deposit proof slip and forwarded to the Accountant.`,
      });
    } catch (error) {
      if (transactionStarted) db.exec('ROLLBACK');
      return res.status(error.statusCode || 500).json({ error: error.message });
    }
  }
);

router.get(
  '/pending-approval-batches',
  authenticateToken,
  authorizeRoles('accountant', 'chairperson'),
  (req, res) => {
    const batches = db.prepare(`
      SELECT b.id AS batch_id, b.payroll_period, b.member_count, b.total_amount,
        b.deposit_reference, b.deposit_date, b.submitted_at,
        b.receipt_status, b.deposit_proof_type, b.finance_posted_at,
        COALESCE(b.receipt_status, b.workflow_stage) AS status,
        b.created_at, u.full_name AS requested_by_name,
        finance_user.full_name AS submitted_by_name
      FROM payroll_approval_batches b
      LEFT JOIN users u ON b.requested_by = u.id
      LEFT JOIN users finance_user ON b.submitted_by = finance_user.id
      WHERE b.status = 'pending' AND b.workflow_stage = 'submitted'
        AND (
          b.receipt_status = 'submitted_awaiting_receipt'
          OR b.receipt_status IS NULL
        )
      ORDER BY b.created_at ASC, b.id ASC
    `).all();
    res.json(batches);
  }
);

router.post(
  '/:batchId/review',
  authenticateToken,
  authorizeRoles('accountant'),
  (req, res) => {
    const batchId = Number(req.params.batchId);
    const decision = req.body?.decision;
    if (!Number.isInteger(batchId) || batchId <= 0) {
      return res.status(400).json({ error: 'A valid payroll batch ID is required.' });
    }
    if (!['approve', 'reject'].includes(decision)) {
      return res.status(400).json({ error: 'Decision must be approve or reject.' });
    }

    const rejectionReason = typeof req.body?.rejection_reason === 'string'
      ? req.body.rejection_reason.trim()
      : '';
    if (rejectionReason.length > 500) {
      return res.status(400).json({ error: 'The rejection reason cannot exceed 500 characters.' });
    }

    const bankReference = typeof req.body?.bank_reference === 'string'
      ? req.body.bank_reference.trim()
      : '';
    const verifiedAmount = Number(req.body?.verified_amount);
    const verifiedCents = Number.isFinite(verifiedAmount)
      ? Math.round(verifiedAmount * 100)
      : Number.NaN;
    const roundedVerifiedAmount = verifiedCents / 100;
    if (decision === 'approve') {
      if (!bankReference || bankReference.length > 200) {
        return res.status(400).json({ error: 'A valid bank statement reference is required.' });
      }
      if (!Number.isFinite(verifiedAmount) || verifiedAmount <= 0) {
        return res.status(400).json({ error: 'Enter the amount confirmed on the bank statement.' });
      }
    }

    let transactionStarted = false;
    const vouchers = [];
    try {
      db.exec('BEGIN IMMEDIATE');
      transactionStarted = true;
      const batch = db.prepare(`
        SELECT * FROM payroll_approval_batches
        WHERE id = ? AND status = 'pending' AND workflow_stage = 'submitted'
      `).get(batchId);
      if (!batch) {
        db.exec('ROLLBACK');
        transactionStarted = false;
        return res.status(409).json({ error: 'This payroll batch is no longer pending.' });
      }

      const financePostedSubmission = batch.receipt_status === 'submitted_awaiting_receipt';
      if (decision === 'reject') {
        if (financePostedSubmission) {
          db.exec('ROLLBACK');
          transactionStarted = false;
          return res.status(409).json({
            error: 'This payroll was already posted when Finance submitted it. It cannot be rejected without reversing member and treasury entries.',
          });
        }
        db.prepare(`
          UPDATE payroll_approval_batches
          SET status = 'rejected', workflow_stage = 'rejected',
              rejection_reason = ?, reviewed_by = ?,
              reviewed_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status = 'pending'
        `).run(rejectionReason || null, req.user.id, batchId);
        logAudit(
          req.user.id,
          'PAYROLL_BATCH_REJECTED',
          'payroll_approval_batches',
          batchId,
          `Rejected payroll for ${batch.payroll_period}${rejectionReason ? `: ${rejectionReason}` : ''}`
        );
        db.exec('COMMIT');
        transactionStarted = false;
        return res.json({ status: 'rejected', batch_id: batchId });
      }

      const batchCents = Math.round(Number(batch.total_amount) * 100);
      if (
        batch.deposit_reference &&
        batch.deposit_reference.trim() !== bankReference
      ) {
        db.exec('ROLLBACK');
        transactionStarted = false;
        return res.status(409).json({
          error: 'The confirmed bank reference must match the reference Finance submitted with the deduction breakdown.',
        });
      }
      if (verifiedCents !== batchCents) {
        db.exec('ROLLBACK');
        transactionStarted = false;
        return res.status(409).json({
          error: `The confirmed amount must match the payroll total of ${Number(batch.total_amount).toFixed(2)} ETB.`,
        });
      }
      const duplicateReference = db.prepare(`
        SELECT id FROM payroll_approval_batches
        WHERE bank_reference = ? AND status = 'approved' AND id != ?
        LIMIT 1
      `).get(bankReference, batchId);
      if (duplicateReference) {
        db.exec('ROLLBACK');
        transactionStarted = false;
        return res.status(409).json({ error: 'This bank reference has already been used for an approved payroll batch.' });
      }

      if (financePostedSubmission) {
        const depositLedgerEntry = db.prepare(`
          SELECT id, amount, bank_reference, affects_treasury
          FROM financial_ledger
          WHERE id = ?
        `).get(batch.finance_ledger_entry_id);
        if (
          !depositLedgerEntry ||
          Number(depositLedgerEntry.affects_treasury) !== 1 ||
          Math.round(Number(depositLedgerEntry.amount) * 100) !== batchCents ||
          depositLedgerEntry.bank_reference !== batch.deposit_reference
        ) {
          db.exec('ROLLBACK');
          transactionStarted = false;
          return res.status(409).json({
            error: 'The Finance payroll posting could not be matched to its treasury ledger entry.',
          });
        }

        const officialReceipt = issueVoucher({
          memberId: null,
          amount: Number(batch.total_amount),
          description: `Official receipt for ${batch.payroll_period} payroll deposit submitted by Finance`,
          bankReference,
          issuedBy: req.user.id,
          category: 'Monthly Payroll Deposit',
          voucherType: 'receipt',
          ledgerEntryId: Number(depositLedgerEntry.id),
          payrollBatchId: batchId,
        });
        const updated = db.prepare(`
          UPDATE payroll_approval_batches
          SET status = 'approved', workflow_stage = 'approved',
              receipt_status = 'reconciled_receipt_issued',
              reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP,
              bank_reference = ?, verified_amount = ?
          WHERE id = ? AND status = 'pending'
            AND receipt_status = 'submitted_awaiting_receipt'
        `).run(req.user.id, bankReference, roundedVerifiedAmount, batchId);
        if (updated.changes !== 1) {
          throw payrollConflict('This payroll batch has already been reconciled.');
        }
        logAudit(
          req.user.id,
          'PAYROLL_RECEIPT_ISSUED',
          'payroll_approval_batches',
          batchId,
          `Verified Finance deposit ${bankReference} and issued official receipt ${officialReceipt.voucher_no} for ${batch.payroll_period}.`
        );
        db.exec('COMMIT');
        transactionStarted = false;
        return res.json({
          status: 'reconciled_receipt_issued',
          batch_id: batchId,
          message: `The ${batch.payroll_period} deposit was verified and official receipt ${officialReceipt.voucher_no} was issued.`,
          official_receipt: officialReceipt,
          vouchers: [],
        });
      }

      const items = db.prepare(`
        SELECT * FROM payroll_approval_items WHERE batch_id = ? ORDER BY id ASC
      `).all(batchId);
      if (items.length !== Number(batch.member_count)) {
        db.exec('ROLLBACK');
        transactionStarted = false;
        return res.status(409).json({ error: 'The payroll item count does not match the authorized member count. No entries were posted.' });
      }
      const itemTotal = Number(items.reduce((sum, item) => sum + Number(item.total_amount), 0).toFixed(2));
      if (Math.round(itemTotal * 100) !== batchCents) {
        db.exec('ROLLBACK');
        transactionStarted = false;
        return res.status(409).json({ error: 'The payroll item total does not match the batch total. No entries were posted.' });
      }

      const preparedItems = [];
      for (const item of items) {
        const member = db.prepare('SELECT * FROM members WHERE id = ?').get(item.member_id);
        if (!member || member.status !== 'active') {
          db.exec('ROLLBACK');
          transactionStarted = false;
          return res.status(409).json({
            error: `Member ${item.member_id} is no longer active. No payroll deductions were posted.`,
          });
        }
        let loan = null;
        let installment = null;
        if (item.loan_schedule_id != null) {
          loan = db.prepare('SELECT * FROM loans WHERE id = ?').get(item.loan_id);
          installment = db.prepare('SELECT * FROM loan_schedule WHERE id = ?').get(item.loan_schedule_id);
          const nextInstallment = loan && db.prepare(`
            SELECT id FROM loan_schedule
            WHERE loan_id = ? AND is_paid = 0
            ORDER BY installment_no ASC LIMIT 1
          `).get(loan.id);
          if (
            !loan ||
            loan.status !== 'disbursed' ||
            !installment ||
            Number(installment.loan_id) !== Number(loan.id) ||
            Number(installment.is_paid) !== 0 ||
            !nextInstallment ||
            Number(nextInstallment.id) !== Number(installment.id)
          ) {
            db.exec('ROLLBACK');
            transactionStarted = false;
            return res.status(409).json({
              error: `The pending loan installment for ${member.full_name} has changed. No payroll deductions were posted.`,
            });
          }
        }
        preparedItems.push({ item, member, loan, installment });
      }

      for (const { item, member, loan, installment } of preparedItems) {
        if (item.saving_amount > 0) {
          const balanceColumn = item.saving_account_type === 'non_regular_saving'
            ? 'non_regular_saving_balance'
            : 'regular_saving_balance';
          const balanceAfter = Number(
            (Number(member[balanceColumn] ?? 0) + Number(item.saving_amount)).toFixed(2)
          );
          db.prepare(`UPDATE members SET ${balanceColumn} = ? WHERE id = ?`)
            .run(balanceAfter, member.id);
          const passbookTransaction = db.prepare(`
            INSERT INTO passbook_transactions (
              member_id, account_type, tx_type, amount, balance_after,
              payment_method, payroll_period, reference_no, remarks, recorded_by
            ) VALUES (?, ?, 'deposit', ?, ?, 'payroll_deduction', ?, ?, 'Monthly payroll saving', ?)
          `).run(
            member.id,
            item.saving_account_type,
            item.saving_amount,
            balanceAfter,
            batch.payroll_period,
            bankReference,
            req.user.id
          );
          const category = voucherCategoryByAccount[item.saving_account_type];
          const ledgerEntry = db.prepare(`
            INSERT INTO financial_ledger (
              entry_type, category, amount, description, bank_reference, member_id,
              recorded_by, affects_treasury
            ) VALUES ('income', ?, ?, ?, ?, ?, ?, 0)
          `).run(
            category,
            item.saving_amount,
            `Payroll ${batch.payroll_period} regular saving deduction`,
            bankReference,
            member.id,
            req.user.id
          );
          const voucher = issueVoucher({
            transactionId: Number(passbookTransaction.lastInsertRowid),
            ledgerEntryId: Number(ledgerEntry.lastInsertRowid),
            memberId: member.id,
            accountType: item.saving_account_type,
            transactionType: 'deposit',
            amount: item.saving_amount,
            description: `Payroll ${batch.payroll_period} regular saving deduction`,
            bankReference,
            issuedBy: req.user.id,
            payrollBatchId: batchId,
          });
          vouchers.push({
            ...voucher,
            member_name: member.full_name,
            member_code: member.member_code,
          });
        }

        if (installment && loan) {
          const paid = db.prepare(`
            UPDATE loan_schedule
            SET is_paid = 1, paid_at = CURRENT_TIMESTAMP,
                payment_method = 'payroll_deduction', recorded_by = ?
            WHERE id = ? AND is_paid = 0
          `).run(req.user.id, installment.id);
          if (paid.changes !== 1) {
            throw new Error('Loan installment changed during payroll approval.');
          }
          const remainingBalance = Number(installment.ending_balance);
          db.prepare('UPDATE loans SET remaining_balance = ?, status = ? WHERE id = ?').run(
            remainingBalance,
            remainingBalance <= 0 ? 'completed' : 'disbursed',
            loan.id
          );
          const incomeCategory =
            loan.loan_type === 'interest_free_service_10' ? 'service_charge' : 'loan_interest';
          db.prepare(`
            INSERT INTO financial_ledger (
              entry_type, category, amount, description, bank_reference, member_id,
              recorded_by, affects_treasury
            ) VALUES ('income', ?, ?, ?, ?, ?, ?, 0)
          `).run(
            incomeCategory,
            installment.interest_amount,
            `Payroll ${batch.payroll_period} - ${loan.loan_code} #${installment.installment_no}`,
            bankReference,
            member.id,
            req.user.id
          );
        }

        db.prepare(`
          INSERT INTO payroll_deductions (
            payroll_period, member_id, ledger_no, staff_category,
            saving_amount, loan_repayment_amount, total_amount, remarks,
            posted_to_ledger, recorded_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
        `).run(
          batch.payroll_period,
          member.id,
          item.ledger_no,
          item.staff_category,
          item.saving_amount,
          item.loan_repayment_amount,
          item.total_amount,
          item.remarks,
          req.user.id
        );
      }

      db.prepare(`
        INSERT INTO financial_ledger (
          entry_type, category, amount, description, bank_reference,
          recorded_by, entry_date, affects_treasury
        ) VALUES (
          'income', 'Monthly Payroll Deduction', ?, ?, ?, ?, ?, 1
        )
      `).run(
        batch.total_amount,
        `Monthly Payroll Deduction - ${batch.payroll_period} deposited to the MAU SACCO bank account`,
        bankReference,
        req.user.id,
        batch.deposit_date || new Date().toISOString().slice(0, 10)
      );

      db.prepare(`
        UPDATE payroll_approval_batches
        SET status = 'approved', workflow_stage = 'approved',
            reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP,
            bank_reference = ?, verified_amount = ?
        WHERE id = ? AND status = 'pending'
      `).run(req.user.id, bankReference, roundedVerifiedAmount, batchId);
      logAudit(
        req.user.id,
        'PAYROLL_BATCH_APPROVED',
        'payroll_approval_batches',
        batchId,
        `Verified bank reference ${bankReference}; approved and posted ${batch.payroll_period} for ${preparedItems.length} members (${batch.total_amount} ETB)`
      );
      db.exec('COMMIT');
      transactionStarted = false;
      return res.json({
        status: 'approved',
        batch_id: batchId,
        message: `Payroll for ${batch.payroll_period} verified and posted.`,
        vouchers,
      });
    } catch (error) {
      if (transactionStarted) db.exec('ROLLBACK');
      return res.status(error.statusCode || 500).json({ error: error.message });
    }
  }
);

router.get(
  '/:batchId/receipts',
  authenticateToken,
  authorizeRoles(...PAYROLL_RECEIPT_ROLES),
  (req, res) => {
    const batchId = Number(req.params.batchId);
    if (!Number.isSafeInteger(batchId) || batchId <= 0) {
      return res.status(400).json({ error: 'A valid payroll batch ID is required.' });
    }
    const batch = db.prepare(`
      SELECT id, payroll_period, status, receipt_status, bank_reference,
        deposit_reference, deposit_date
      FROM payroll_approval_batches WHERE id = ?
    `).get(batchId);
    if (!batch) return res.status(404).json({ error: 'Payroll batch not found.' });
    if (batch.status !== 'approved') {
      return res.status(409).json({ error: 'Official receipts are available only after Accountant verification.' });
    }
    const officialReceipt = db.prepare(`
      SELECT v.id, v.voucher_no, v.voucher_type, v.category, v.amount,
        v.description, v.bank_reference, v.issued_at,
        issuer.full_name AS issued_by_name
      FROM financial_vouchers v
      LEFT JOIN users issuer ON issuer.id = v.issued_by
      WHERE v.payroll_batch_id = ? AND v.member_id IS NULL
      ORDER BY v.id DESC
      LIMIT 1
    `).get(batchId) || null;
    const receipts = db.prepare(`
      SELECT v.id, v.voucher_no, v.voucher_type, v.category, v.amount,
        v.description, v.bank_reference, v.issued_at,
        m.member_code, m.full_name AS member_name,
        issuer.full_name AS issued_by_name
      FROM financial_vouchers v
      JOIN members m ON m.id = v.member_id
      LEFT JOIN users issuer ON issuer.id = v.issued_by
      WHERE (
        (v.payroll_batch_id = ? AND v.member_id IS NOT NULL)
        OR (
          v.payroll_batch_id IS NULL
          AND EXISTS (
            SELECT 1
            FROM passbook_transactions p
            WHERE p.id = v.passbook_transaction_id
              AND p.payment_method = 'payroll_deduction'
              AND p.payroll_period = ?
              AND p.reference_no = ?
          )
        )
      )
      ORDER BY v.id ASC
    `).all(batchId, batch.payroll_period, batch.bank_reference);
    res.set('Cache-Control', 'no-store');
    res.json({ batch, official_receipt: officialReceipt, receipts });
  }
);

module.exports = router;