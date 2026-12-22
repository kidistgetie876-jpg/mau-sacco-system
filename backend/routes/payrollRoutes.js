const express = require('express');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');
const { issueVoucher, voucherCategoryByAccount } = require('../utils/financialVouchers');
const { getSetting } = require('../utils/settingsHelper');
const { calculateRemainingPrincipal } = require('../utils/loanCalculator');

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

function normalizeDeductionType(value) {
  const deductionType = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (['share', 'saving', 'both', 'loan_repayment'].includes(deductionType)) {
    return deductionType;
  }
  if (['regular_saving', 'regular saving'].includes(deductionType)) return 'saving';
  if (['loan', 'loan repayment'].includes(deductionType)) return 'loan_repayment';
  return null;
}

function resolveEffectivePayrollDate(value) {
  const dateValue = typeof value === 'string' ? value.trim() : '';
  const slashDate = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dateValue);
  const effectiveDate = slashDate
    ? `${slashDate[3]}-${slashDate[2]}-${slashDate[1]}`
    : dateValue;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) return null;
  const parsedDate = new Date(`${effectiveDate}T00:00:00.000Z`);
  if (
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== effectiveDate
  ) {
    return null;
  }
  const year = Number(effectiveDate.slice(0, 4));
  const monthNumber = Number(effectiveDate.slice(5, 7));
  if (year < 1 || year > 9999 || monthNumber < 1 || monthNumber > 12) return null;
  return {
    effective_date: effectiveDate,
    month_name: CALENDAR_MONTHS[monthNumber - 1],
    budget_year: year,
    payroll_period: `${CALENDAR_MONTHS[monthNumber - 1]}/${year}`,
  };
}

function getExistingPayrollStatus(period, deductionType = null) {
  const existingBatch = deductionType
    ? db.prepare(`
      SELECT COALESCE(
        receipt_status,
        CASE WHEN status = 'pending' THEN workflow_stage ELSE status END
      ) AS existing_status
      FROM payroll_approval_batches
      WHERE payroll_period = ?
        AND deduction_type = ?
        AND (
          status = 'approved'
          OR (status = 'pending' AND workflow_stage IN ('authorized', 'submitted', 'approved'))
        )
      ORDER BY id DESC
      LIMIT 1
    `).get(period.payroll_period, deductionType)
    : db.prepare(`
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

  const postedComponentConditions = {
    share: 'COALESCE(share_amount, 0) > 0',
    saving: 'COALESCE(saving_amount, 0) > 0',
    both: '(COALESCE(share_amount, 0) > 0 OR COALESCE(saving_amount, 0) > 0)',
    loan_repayment: 'COALESCE(loan_repayment_amount, 0) > 0',
  };
  const alreadyPosted = deductionType
    ? db.prepare(`
      SELECT 1 AS exists_flag
      FROM payroll_deductions
      WHERE payroll_period = ? AND posted_to_ledger = 1
        AND ${postedComponentConditions[deductionType]}
      LIMIT 1
    `).get(period.payroll_period)
    : db.prepare(
      'SELECT 1 AS exists_flag FROM payroll_deductions WHERE payroll_period = ? LIMIT 1'
    ).get(period.payroll_period);
  return alreadyPosted ? 'approved' : null;
}

function calculatePayrollItems(payrollPeriod, { includeAllActive = false } = {}) {
  const activeMembers = db.prepare(`
    SELECT m.id, m.ledger_no, m.member_code, m.full_name, m.staff_category,
      COALESCE(NULLIF(m.monthly_salary, 0), u.monthly_salary, m.monthly_salary) AS monthly_salary,
      m.monthly_regular_saving, m.monthly_saving_percentage,
      m.requested_share_count, m.requested_share_amount, m.share_count, m.share_balance,
      EXISTS (
        SELECT 1 FROM passbook_transactions p
        WHERE p.member_id = m.id
          AND p.account_type = 'share' AND p.tx_type = 'deposit'
      ) AS has_share_purchase
    FROM members m
    LEFT JOIN users u ON u.id = m.user_id
    WHERE m.status = 'active'
    ORDER BY m.full_name COLLATE NOCASE ASC, m.id ASC
  `).all();
  const shareUnitPrice = getSetting('share_unit_price', { useDefault: true });
  const items = [];

  for (const member of activeMembers) {
    const monthlySalary = Number(member.monthly_salary || 0);
    if (!Number.isFinite(monthlySalary) || monthlySalary <= 0) {
      if (includeAllActive) {
        items.push({
          member_id: member.id,
          member_code: member.member_code,
          full_name: member.full_name,
          ledger_no: member.ledger_no || null,
          monthly_salary: member.monthly_salary,
          staff_category: member.staff_category,
          saving_account_type: 'regular_saving',
          saving_amount: 0,
          share_amount: 0,
          share_qty: 0,
          unit_share_price: 0,
          loan_repayment_amount: 0,
          loan_id: null,
          loan_schedule_id: null,
          total_amount: 0,
          remarks: payrollPeriod,
        });
      }
      continue;
    }
    const percentage = Number(member.monthly_saving_percentage);
    const savingAmt = Number((
      Number.isFinite(percentage) && percentage > 0
        ? monthlySalary * percentage / 100
        : Number(member.monthly_regular_saving || 0)
    ).toFixed(2));
    const alreadyHasShares = Number(member.share_count || 0) > 0
      || Number(member.share_balance || 0) > 0
      || Number(member.has_share_purchase) > 0;
    const shareQty = alreadyHasShares ? 0 : Number(member.requested_share_count || 0);
    const shareAmount = shareQty > 0
      ? Number((Number(member.requested_share_amount || shareQty * shareUnitPrice)).toFixed(2))
      : 0;
    const unitSharePrice = shareQty > 0
      ? Number((shareAmount / shareQty).toFixed(2))
      : 0;
    if (
      shareQty > 0 &&
      (
        !Number.isSafeInteger(shareQty) ||
        !Number.isFinite(shareAmount) ||
        shareAmount <= 0 ||
        !Number.isFinite(unitSharePrice) ||
        unitSharePrice <= 0 ||
        Math.round(shareAmount * 100) !== Math.round(shareQty * unitSharePrice * 100)
      )
    ) {
      throw new Error(`The initial share request for ${member.full_name} has an invalid quantity or amount. Payroll was not calculated.`);
    }
    if (savingAmt > monthlySalary) {
      throw new Error(`Regular saving deduction for ${member.full_name} exceeds monthly salary ${monthlySalary} ETB. Payroll was not calculated.`);
    }
    const loanInstallment = getNextLoanInstallment(member.id);
    const loanAmt = loanInstallment?.loan_repayment_amount || 0;

    const total = Number((savingAmt + shareAmount + loanAmt).toFixed(2));
    if (total > monthlySalary) {
      throw new Error(`Total payroll deductions for ${member.full_name} exceed monthly salary ${monthlySalary} ETB. Payroll was not calculated.`);
    }
    if (total <= 0 && !includeAllActive) continue;
    items.push({
      member_id: member.id,
      member_code: member.member_code,
      full_name: member.full_name,
      ledger_no: member.ledger_no || null,
      monthly_salary: monthlySalary,
      staff_category: member.staff_category,
      saving_account_type: 'regular_saving',
      saving_amount: savingAmt,
      share_amount: shareAmount,
      share_qty: shareQty,
      unit_share_price: unitSharePrice,
      loan_repayment_amount: loanAmt,
      loan_id: loanInstallment?.loan_id || null,
      loan_schedule_id: loanInstallment?.loan_schedule_id || null,
      total_amount: total,
      remarks: payrollPeriod,
    });
  }
  return items;
}

function getPayrollTotals(items) {
  return items.reduce((totals, item) => ({
    total_saving: Number((totals.total_saving + item.saving_amount).toFixed(2)),
    total_shares: Number((totals.total_shares + item.share_amount).toFixed(2)),
    total_loan: Number((totals.total_loan + item.loan_repayment_amount).toFixed(2)),
    grand_total: Number((totals.grand_total + item.total_amount).toFixed(2)),
  }), { total_saving: 0, total_shares: 0, total_loan: 0, grand_total: 0 });
}

function getNextLoanInstallment(memberId) {
  const activeLoan = db.prepare(`
    SELECT * FROM loans
    WHERE member_id = ? AND status = 'disbursed'
      AND NOT EXISTS (
        SELECT 1 FROM loan_repayment_records r
        WHERE r.loan_id = loans.id AND r.transfer_status = 'pending_accountant'
      )
    ORDER BY id DESC LIMIT 1
  `).get(memberId);
  if (!activeLoan) return null;

  const installment = db.prepare(`
    SELECT * FROM loan_schedule
    WHERE loan_id = ? AND is_paid = 0
    ORDER BY installment_no ASC LIMIT 1
  `).get(activeLoan.id);
  if (!installment) return null;

  return {
    loan_id: Number(activeLoan.id),
    loan_schedule_id: Number(installment.id),
    loan_repayment_amount: Number(Number(installment.total_payment).toFixed(2)),
  };
}

function getConfirmedLoanPrincipalPayments(loanId) {
  return db.prepare(`
    SELECT CASE WHEN r.repayment_type = 'installment'
      THEN COALESCE(s.principal_amount, 0) ELSE r.amount END AS principal_amount
    FROM loan_repayment_records r
    LEFT JOIN loan_schedule s ON s.id = r.loan_schedule_id
    WHERE r.loan_id = ? AND r.transfer_status = 'transferred'
  `).all(loanId);
}

function getRemainingPrincipalAfterInstallment(loan, installment) {
  return calculateRemainingPrincipal(
    Number(loan.principal_amount || loan.approved_amount || loan.requested_amount),
    [
      ...getConfirmedLoanPrincipalPayments(loan.id),
      { principal_amount: Number(installment.principal_amount) },
    ]
  );
}

function getPriorPeriodDeducted(memberId, payrollPeriod, {
  currentBatchId = null,
  currentBatchApproved = false,
  currentItem = {},
} = {}) {
  const priorAmounts = db.prepare(`
    WITH posted AS (
      SELECT
        SUM(total_amount) AS total_amount,
        SUM(share_amount) AS share_amount,
        SUM(saving_amount) AS saving_amount,
        SUM(loan_repayment_amount) AS loan_repayment_amount
      FROM payroll_deductions
      WHERE member_id = ? AND payroll_period = ? AND posted_to_ledger = 1
    ),
    approved AS (
      SELECT
        SUM(i.total_amount) AS total_amount,
        SUM(i.share_amount) AS share_amount,
        SUM(i.saving_amount) AS saving_amount,
        SUM(i.loan_repayment_amount) AS loan_repayment_amount
      FROM payroll_approval_items i
      JOIN payroll_approval_batches b ON b.id = i.batch_id
      WHERE i.member_id = ?
        AND b.payroll_period = ?
        AND (
          b.status = 'approved'
          OR b.workflow_stage = 'approved'
          OR b.receipt_status = 'reconciled_receipt_issued'
        )
        AND (? IS NULL OR b.id != ?)
    )
    SELECT
      MAX(0, COALESCE(posted.share_amount, 0) - ?) AS posted_share,
      MAX(0, COALESCE(posted.saving_amount, 0) - ?) AS posted_saving,
      MAX(0, COALESCE(posted.loan_repayment_amount, 0) - ?) AS posted_loan,
      MAX(0, COALESCE(posted.total_amount, 0) - ?) AS posted_total,
      COALESCE(approved.share_amount, 0) AS approved_share,
      COALESCE(approved.saving_amount, 0) AS approved_saving,
      COALESCE(approved.loan_repayment_amount, 0) AS approved_loan,
      COALESCE(approved.total_amount, 0) AS approved_total
    FROM posted CROSS JOIN approved
  `).get(
    memberId,
    payrollPeriod,
    memberId,
    payrollPeriod,
    currentBatchId,
    currentBatchId,
    currentBatchApproved ? Number(currentItem.share_amount || 0) : 0,
    currentBatchApproved ? Number(currentItem.saving_amount || 0) : 0,
    currentBatchApproved ? Number(currentItem.loan_repayment_amount || 0) : 0,
    currentBatchApproved ? Number(currentItem.total_amount || 0) : 0
  );
  const share = Math.max(Number(priorAmounts.posted_share), Number(priorAmounts.approved_share));
  const saving = Math.max(Number(priorAmounts.posted_saving), Number(priorAmounts.approved_saving));
  const loan = Math.max(Number(priorAmounts.posted_loan), Number(priorAmounts.approved_loan));
  const componentTotal = share + saving + loan;
  const total = componentTotal > 0
    ? componentTotal
    : Math.max(Number(priorAmounts.posted_total), Number(priorAmounts.approved_total));

  return {
    prior_period_deducted: Number(total.toFixed(2)),
    prior_share_deducted: Number(share.toFixed(2)),
    prior_saving_deducted: Number(saving.toFixed(2)),
    prior_loan_repayment_deducted: Number(loan.toFixed(2)),
  };
}

function payrollConflict(message) {
  const error = new Error(message);
  error.statusCode = 409;
  return error;
}

function postPayrollDeductions(batch, batchId, bankReference, userId, { issueMemberReceipts = false } = {}) {
  const batchCents = Math.round(Number(batch.total_amount) * 100);
  const effectiveDate = batch.effective_date || new Date().toISOString().slice(0, 10);
  const confirmedAt = db.prepare(
    'SELECT CURRENT_TIMESTAMP AS confirmed_at'
  ).get().confirmed_at;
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
  const loanRepayments = [];
  for (const item of items) {
    const member = db.prepare('SELECT * FROM members WHERE id = ?').get(item.member_id);
    if (!member || member.status !== 'active') {
      throw payrollConflict(`Member ${item.member_id} is no longer active. No payroll deductions were posted.`);
    }

    let loan = null;
    let installment = null;
    if (Number(item.share_qty || 0) > 0) {
      const existingSharePurchase = db.prepare(`
        SELECT id FROM passbook_transactions
        WHERE member_id = ? AND account_type = 'share' AND tx_type = 'deposit'
        LIMIT 1
      `).get(member.id);
      if (
        existingSharePurchase ||
        Number(member.share_count || 0) !== 0 ||
        Number(member.share_balance || 0) !== 0
      ) {
        throw payrollConflict(`Initial shares for ${member.full_name} have already been purchased. No payroll deductions were posted.`);
      }
      if (
        !Number.isSafeInteger(Number(item.share_qty)) ||
        Number(item.share_qty) <= 0 ||
        Number(item.share_amount) <= 0 ||
        Number(item.unit_share_price) <= 0 ||
        Math.round(Number(item.share_amount) * 100) !== Math.round(Number(item.share_qty) * Number(item.unit_share_price) * 100)
      ) {
        throw payrollConflict(`The initial share details for ${member.full_name} are invalid. No payroll deductions were posted.`);
      }
    }
    if (item.loan_schedule_id != null) {
      loan = db.prepare('SELECT * FROM loans WHERE id = ?').get(item.loan_id);
      installment = db.prepare('SELECT * FROM loan_schedule WHERE id = ?').get(item.loan_schedule_id);
      const nextInstallment = loan && db.prepare(`
        SELECT id FROM loan_schedule
        WHERE loan_id = ? AND is_paid = 0
        ORDER BY installment_no ASC LIMIT 1
      `).get(loan.id);
      const pendingRepayment = loan && db.prepare(`
        SELECT id FROM loan_repayment_records
        WHERE loan_id = ? AND transfer_status = 'pending_accountant'
        LIMIT 1
      `).get(loan.id);
      if (
        !loan ||
        loan.status !== 'disbursed' ||
        pendingRepayment ||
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
      const description = item.remarks || `Payroll ${batch.payroll_period} regular saving deduction`;
      const passbookTransaction = db.prepare(`
        INSERT INTO passbook_transactions (
          member_id, account_type, tx_type, amount, balance_after,
          payment_method, payroll_period, reference_no, remarks, recorded_by, tx_date
        ) VALUES (?, ?, 'deposit', ?, ?, 'payroll_deduction', ?, ?, ?, ?, ?)
      `).run(
        member.id,
        item.saving_account_type,
        item.saving_amount,
        balanceAfter,
        batch.payroll_period,
        bankReference,
        description,
        userId,
        effectiveDate
      );
      const category = voucherCategoryByAccount[item.saving_account_type];
      const ledgerEntry = db.prepare(`
        INSERT INTO financial_ledger (
          entry_type, category, amount, description, bank_reference, member_id,
          recorded_by, entry_date, affects_treasury
        ) VALUES ('income', ?, ?, ?, ?, ?, ?, ?, 0)
      `).run(
        category,
        item.saving_amount,
        description,
        bankReference,
        member.id,
        userId,
        effectiveDate
      );
      if (issueMemberReceipts) {
        const voucher = issueVoucher({
          transactionId: Number(passbookTransaction.lastInsertRowid),
          ledgerEntryId: Number(ledgerEntry.lastInsertRowid),
          memberId: member.id,
          accountType: item.saving_account_type,
          transactionType: 'deposit',
          amount: item.saving_amount,
          description,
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

    if (Number(item.share_qty || 0) > 0) {
      const shareBalanceAfter = Number(
        (Number(member.share_balance || 0) + Number(item.share_amount)).toFixed(2)
      );
      const updatedMember = db.prepare(`
        UPDATE members SET share_count = ?, share_balance = ?
        WHERE id = ? AND share_count = ? AND share_balance = ?
      `).run(
        Number(member.share_count || 0) + Number(item.share_qty),
        shareBalanceAfter,
        member.id,
        member.share_count,
        member.share_balance
      );
      if (updatedMember.changes !== 1) {
        throw payrollConflict(`Share balances for ${member.full_name} changed during payroll posting. No payroll deductions were posted.`);
      }
      const description = item.remarks || `Payroll ${batch.payroll_period} initial share purchase`;
      const passbookTransaction = db.prepare(`
        INSERT INTO passbook_transactions (
          member_id, account_type, tx_type, unit_share_price, share_qty,
          amount, balance_after, payment_method, payroll_period, reference_no,
          remarks, recorded_by, tx_date
        ) VALUES (?, 'share', 'deposit', ?, ?, ?, ?, 'payroll_deduction', ?, ?, ?, ?, ?)
      `).run(
        member.id,
        item.unit_share_price,
        item.share_qty,
        item.share_amount,
        shareBalanceAfter,
        batch.payroll_period,
        bankReference,
        description,
        userId,
        effectiveDate
      );
      const ledgerEntry = db.prepare(`
        INSERT INTO financial_ledger (
          entry_type, category, amount, description, bank_reference, member_id,
          recorded_by, entry_date, affects_treasury
        ) VALUES ('income', ?, ?, ?, ?, ?, ?, ?, 0)
      `).run(
        voucherCategoryByAccount.share,
        item.share_amount,
        description,
        bankReference,
        member.id,
        userId,
        effectiveDate
      );
      if (issueMemberReceipts) {
        const voucher = issueVoucher({
          transactionId: Number(passbookTransaction.lastInsertRowid),
          ledgerEntryId: Number(ledgerEntry.lastInsertRowid),
          memberId: member.id,
          accountType: 'share',
          transactionType: 'deposit',
          amount: item.share_amount,
          description,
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
        SET is_paid = 1, paid_at = ?,
            payment_method = 'payroll_deduction', recorded_by = ?
        WHERE id = ? AND is_paid = 0
      `).run(confirmedAt, userId, installment.id);
      if (paid.changes !== 1) {
        throw payrollConflict('Loan installment changed during payroll posting. No payroll deductions were posted.');
      }
      const remainingBalance = getRemainingPrincipalAfterInstallment(loan, installment);
      db.prepare('UPDATE loans SET remaining_balance = ?, status = ? WHERE id = ?').run(
        remainingBalance,
        remainingBalance <= 0 ? 'completed' : 'disbursed',
        loan.id
      );
      const principalLedger = db.prepare(`
        INSERT INTO financial_ledger (
          entry_type, category, amount, description, bank_reference, member_id,
          loan_id, loan_schedule_id, recorded_by, entry_date, affects_treasury
        ) VALUES ('income', 'loan_installment', ?, ?, ?, ?, ?, ?, ?, ?, 0)
      `).run(
        installment.principal_amount,
        `Payroll ${batch.payroll_period} - ${loan.loan_code} #${installment.installment_no} principal`,
        bankReference,
        member.id,
        loan.id,
        installment.id,
        userId,
        confirmedAt
      );
      const incomeCategory =
        loan.loan_type === 'interest_free_service_10' ? 'service_charge' : 'loan_interest';
      if (Number(installment.interest_amount) > 0) {
        db.prepare(`
          INSERT INTO financial_ledger (
            entry_type, category, amount, description, bank_reference, member_id,
            loan_id, loan_schedule_id, recorded_by, entry_date, affects_treasury
          ) VALUES ('income', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
        `).run(
          incomeCategory,
          installment.interest_amount,
          `Payroll ${batch.payroll_period} - ${loan.loan_code} #${installment.installment_no} interest`,
          bankReference,
          member.id,
          loan.id,
          installment.id,
          userId,
          confirmedAt
        );
      }
      loanRepayments.push({ item, member, loan, installment, remainingBalance, principalLedger });
    }

    db.prepare(`
      INSERT INTO payroll_deductions (
        payroll_period, member_id, ledger_no, staff_category,
        saving_amount, share_amount, share_qty, loan_repayment_amount, total_amount, remarks,
        posted_to_ledger, recorded_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      batch.payroll_period,
      member.id,
      item.ledger_no,
      item.staff_category,
      item.saving_amount,
      item.share_amount,
      item.share_qty,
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
  for (const { item, member, loan, installment, remainingBalance, principalLedger } of loanRepayments) {
    const record = db.prepare(`
      INSERT INTO loan_repayment_records (
        loan_id, member_id, loan_schedule_id, repayment_type, amount, payment_method,
        payroll_period, remaining_balance, transfer_status, transfer_reference,
        deducted_by, transferred_by, transferred_at
      ) VALUES (?, ?, ?, 'installment', ?, 'payroll_deduction', ?, ?, 'transferred', ?, ?, ?, ?)
    `).run(
      loan.id, member.id, installment.id, item.loan_repayment_amount,
      batch.payroll_period, remainingBalance, bankReference, userId, userId, confirmedAt
    );
    const voucher = issueVoucher({
      memberId: member.id,
      amount: Number(item.loan_repayment_amount),
      description: `Payroll ${batch.payroll_period} loan ${loan.loan_code} installment #${installment.installment_no}`,
      bankReference,
      issuedBy: userId,
      category: 'Loan Repayment',
      ledgerEntryId: Number(principalLedger.lastInsertRowid),
      payrollBatchId: batchId,
    });
    db.prepare('UPDATE loan_repayment_records SET receipt_voucher_id = ? WHERE id = ?')
      .run(voucher.id, Number(record.lastInsertRowid));
    vouchers.push({ ...voucher, member_name: member.full_name, member_code: member.member_code });
  }
  return {
    vouchers,
    member_count: preparedItems.length,
    treasury_ledger_entry_id: Number(treasuryEntry.lastInsertRowid),
  };
}

router.get(
  '/finance-roster',
  authenticateToken,
  authorizeRoles('finance'),
  (req, res) => {
    const period = resolvePayrollPeriod(req.query);
    if (!period) {
      return res.status(400).json({ error: 'Select a valid payroll month and budget year.' });
    }

    const rows = calculatePayrollItems(period.payroll_period, { includeAllActive: true });
    return res.json({ ...period, rows });
  }
);

router.get(
  '/deduction-request-roster',
  authenticateToken,
  authorizeRoles('chairperson'),
  (req, res) => {
    const period = resolveEffectivePayrollDate(req.query.effective_date);
    if (!period) {
      return res.status(400).json({ error: 'Select a valid effective date in YYYY-MM-DD or DD/MM/YYYY format.' });
    }
    const deductionType = normalizeDeductionType(req.query.deduction_type);
    if (!deductionType) {
      return res.status(400).json({ error: 'Choose Share, Saving, Both, or Loan Repayment for this salary deduction request.' });
    }

    const members = db.prepare(`
      SELECT m.id AS member_id, m.ledger_no, m.member_code, m.full_name,
        m.staff_category,
        COALESCE(NULLIF(m.monthly_salary, 0), u.monthly_salary, m.monthly_salary) AS monthly_salary,
        m.monthly_regular_saving, m.monthly_saving_percentage, m.requested_share_count,
        m.share_count, m.share_balance,
        EXISTS (
          SELECT 1 FROM passbook_transactions p
          WHERE p.member_id = m.id
            AND p.account_type = 'share' AND p.tx_type = 'deposit'
        ) AS has_share_purchase
      FROM members m
      LEFT JOIN users u ON u.id = m.user_id
      WHERE m.status = 'active'
      ORDER BY m.full_name COLLATE NOCASE ASC, m.id ASC
    `).all();
    const shareUnitPrice = Number(getSetting('share_unit_price', { useDefault: true }));
    const rows = members.map((member) => {
      const salary = member.monthly_salary == null ? null : Number(member.monthly_salary);
      const percentage = Number(member.monthly_saving_percentage);
      const suggestedSaving = Number((
        Number.isFinite(percentage) && percentage > 0 && Number.isFinite(salary)
          ? salary * percentage / 100
          : Number(member.monthly_regular_saving || 0)
      ).toFixed(2));
      const canPurchaseInitialShares = Number(member.share_count || 0) === 0
        && Number(member.share_balance || 0) === 0
        && Number(member.has_share_purchase) === 0;
      const loanInstallment = getNextLoanInstallment(member.member_id);
      return {
        ...member,
        monthly_salary: salary,
        ...getPriorPeriodDeducted(member.member_id, period.payroll_period),
        share_unit_price: shareUnitPrice,
        suggested_saving_amount: suggestedSaving,
        suggested_loan_repayment_amount: loanInstallment?.loan_repayment_amount || 0,
        suggested_share_qty: canPurchaseInitialShares
          ? Number(member.requested_share_count || 0)
          : 0,
        can_purchase_initial_shares: canPurchaseInitialShares,
      };
    });
    const existingStatus = getExistingPayrollStatus(period, deductionType);
    return res.json({
      ...period,
      deduction_type: deductionType,
      rows,
      can_submit: !existingStatus,
      existing_status: existingStatus,
    });
  }
);

router.get(
  '/preview',
  authenticateToken,
  authorizeRoles('chairperson', 'finance', 'accountant', 'auditor'),
  (req, res) => {
    const period = resolvePayrollPeriod(req.query);
    if (!period) {
      return res.status(400).json({ error: 'Select a valid payroll month and budget year.' });
    }

    const rows = calculatePayrollItems(period.payroll_period, { includeAllActive: true });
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
      const hasRequestedBatchId = Number.isSafeInteger(batchId) && batchId > 0;
      const approvalBatch = hasRequestedBatchId
        ? db.prepare('SELECT id, status, workflow_stage, receipt_status, effective_date, deduction_type FROM payroll_approval_batches WHERE id = ? AND payroll_period = ?').get(batchId, period)
        : db.prepare(`
          SELECT id, status, workflow_stage, receipt_status, effective_date, deduction_type FROM payroll_approval_batches
          WHERE payroll_period = ? ORDER BY id DESC LIMIT 1
        `).get(period);
      if (approvalBatch && (approvalBatch.status !== 'approved' || hasRequestedBatchId)) {
        const rows = db.prepare(`
          SELECT i.id, b.payroll_period, b.effective_date, b.deduction_type,
            i.member_id, i.ledger_no, i.staff_category,
            i.saving_amount, i.share_amount, i.share_qty, i.unit_share_price,
            i.loan_repayment_amount, i.total_amount, i.remarks,
            m.full_name, m.member_code,
            COALESCE(NULLIF(m.monthly_salary, 0), u.monthly_salary, m.monthly_salary) AS monthly_salary,
            COALESCE(
              b.receipt_status,
              CASE WHEN b.status = 'pending' THEN b.workflow_stage ELSE b.status END
            ) AS batch_status,
            b.deposit_reference, b.deposit_date, b.submitted_at,
            b.deposit_proof_type, b.finance_posted_at
          FROM payroll_approval_items i
          JOIN payroll_approval_batches b ON i.batch_id = b.id
          JOIN members m ON i.member_id = m.id
          LEFT JOIN users u ON u.id = m.user_id
          WHERE i.batch_id = ?
          ORDER BY i.staff_category ASC, i.id ASC
        `).all(approvalBatch.id);
        const currentBatchApproved = approvalBatch.status === 'approved';
        return res.json(rows.map((row) => ({
          ...row,
          ...getPriorPeriodDeducted(row.member_id, period, {
            currentBatchId: approvalBatch.id,
            currentBatchApproved,
            currentItem: row,
          }),
        })));
      }
      const rows = db
        .prepare(`
          SELECT p.payroll_period, p.member_id, MAX(p.ledger_no) AS ledger_no,
            MAX(p.staff_category) AS staff_category,
            SUM(p.saving_amount) AS saving_amount,
            SUM(p.share_amount) AS share_amount,
            SUM(p.share_qty) AS share_qty,
            0 AS unit_share_price,
            SUM(p.loan_repayment_amount) AS loan_repayment_amount,
            SUM(p.total_amount) AS total_amount,
            MAX(p.remarks) AS remarks, m.full_name, m.member_code,
            COALESCE(NULLIF(m.monthly_salary, 0), u.monthly_salary, m.monthly_salary) AS monthly_salary
          FROM payroll_deductions p
          JOIN members m ON p.member_id = m.id
          LEFT JOIN users u ON u.id = m.user_id
          WHERE p.payroll_period = ?
          GROUP BY p.payroll_period, p.member_id
          ORDER BY MAX(p.staff_category) ASC, p.member_id ASC
        `)
        .all(period);
      return res.json(rows);
    }

    let batches = db.prepare(`
      SELECT b.id AS batch_id, b.payroll_period, b.member_count,
        COALESCE(SUM(i.saving_amount), 0) AS total_saving,
        COALESCE(SUM(i.share_amount), 0) AS total_shares,
        COALESCE(SUM(i.loan_repayment_amount), 0) AS total_loan,
        COALESCE(SUM(i.total_amount), 0) AS grand_total,
        COALESCE(
          b.receipt_status,
          CASE WHEN b.status = 'pending' THEN b.workflow_stage ELSE b.status END
        ) AS status,
        b.workflow_stage, b.effective_date, b.deduction_type,
        b.deposit_reference, b.deposit_date, b.submitted_at,
        b.bank_reference, b.verified_amount, b.reviewed_at,
        b.finance_ledger_entry_id, reviewer.full_name AS reviewed_by_name,
        finance_user.full_name AS submitted_by_name,
        b.rejection_reason,
        b.created_at, b.receipt_status, b.deposit_proof_type, b.finance_posted_at,
        (
          SELECT v.voucher_no FROM financial_vouchers v
          WHERE v.payroll_batch_id = b.id AND v.member_id IS NULL
          ORDER BY v.id DESC LIMIT 1
        ) AS official_receipt_no
      FROM payroll_approval_batches b
      LEFT JOIN payroll_approval_items i ON i.batch_id = b.id
      LEFT JOIN users reviewer ON reviewer.id = b.reviewed_by
      LEFT JOIN users finance_user ON finance_user.id = b.submitted_by
      GROUP BY b.id
      UNION ALL
      SELECT NULL AS batch_id, p.payroll_period, COUNT(*) AS member_count,
        SUM(p.saving_amount) AS total_saving,
        SUM(p.share_amount) AS total_shares,
        SUM(p.loan_repayment_amount) AS total_loan,
        SUM(p.total_amount) AS grand_total,
        'approved' AS status, 'approved' AS workflow_stage,
        NULL AS effective_date, NULL AS deduction_type,
        NULL AS deposit_reference, NULL AS deposit_date, NULL AS submitted_at,
        NULL AS bank_reference, NULL AS verified_amount, NULL AS reviewed_at,
        NULL AS finance_ledger_entry_id, NULL AS reviewed_by_name,
        NULL AS submitted_by_name,
        NULL AS rejection_reason,
        MAX(p.created_at) AS created_at, NULL AS receipt_status,
        NULL AS deposit_proof_type, NULL AS finance_posted_at, NULL AS official_receipt_no
      FROM payroll_deductions p
      WHERE NOT EXISTS (
        SELECT 1 FROM payroll_approval_batches b
        WHERE b.payroll_period = p.payroll_period
      )
      GROUP BY p.payroll_period
      ORDER BY created_at DESC
    `).all();
    const includeMembers = ['1', 'true'].includes(String(req.query.include_members || '').toLowerCase());
    if (includeMembers) {
      const batchIds = batches
        .map((batch) => Number(batch.batch_id))
        .filter((batchId) => Number.isSafeInteger(batchId) && batchId > 0);
      const membersByBatch = new Map();
      if (batchIds.length > 0) {
        const placeholders = batchIds.map(() => '?').join(', ');
        const memberRows = db.prepare(`
          SELECT i.batch_id, i.member_id, i.ledger_no, i.staff_category,
            i.saving_amount, i.share_amount, i.share_qty, i.unit_share_price,
            i.loan_repayment_amount, i.total_amount,
            m.full_name, m.member_code, b.payroll_period,
            COALESCE(NULLIF(m.monthly_salary, 0), u.monthly_salary, m.monthly_salary) AS monthly_salary
          FROM payroll_approval_items i
          JOIN payroll_approval_batches b ON b.id = i.batch_id
          JOIN members m ON m.id = i.member_id
          LEFT JOIN users u ON u.id = m.user_id
          WHERE i.batch_id IN (${placeholders})
          ORDER BY i.batch_id ASC, i.staff_category ASC, i.id ASC
        `).all(...batchIds);
        const batchesById = new Map(
          batches.map((batch) => [Number(batch.batch_id), batch])
        );
        for (const member of memberRows) {
          const batch = batchesById.get(Number(member.batch_id));
          const batchMembers = membersByBatch.get(Number(member.batch_id)) || [];
          batchMembers.push({
            ...member,
            ...getPriorPeriodDeducted(member.member_id, member.payroll_period, {
              currentBatchId: member.batch_id,
              currentBatchApproved: ['approved', 'reconciled_receipt_issued'].includes(batch?.status),
              currentItem: member,
            }),
          });
          membersByBatch.set(Number(member.batch_id), batchMembers);
        }
      }

      const legacyPeriods = [...new Set(
        batches.filter((batch) => batch.batch_id == null).map((batch) => batch.payroll_period)
      )];
      const membersByPeriod = new Map();
      if (legacyPeriods.length > 0) {
        const placeholders = legacyPeriods.map(() => '?').join(', ');
        const memberRows = db.prepare(`
          SELECT p.payroll_period, p.member_id, p.ledger_no, p.staff_category,
            p.saving_amount, p.share_amount, p.share_qty, 0 AS unit_share_price,
            p.loan_repayment_amount, p.total_amount,
            m.full_name, m.member_code,
            COALESCE(NULLIF(m.monthly_salary, 0), u.monthly_salary, m.monthly_salary) AS monthly_salary
          FROM payroll_deductions p
          JOIN members m ON m.id = p.member_id
          LEFT JOIN users u ON u.id = m.user_id
          WHERE p.payroll_period IN (${placeholders})
            AND NOT EXISTS (
              SELECT 1 FROM payroll_approval_batches b
              WHERE b.payroll_period = p.payroll_period
            )
          ORDER BY p.payroll_period ASC, p.staff_category ASC, p.id ASC
        `).all(...legacyPeriods);
        for (const member of memberRows) {
          const periodMembers = membersByPeriod.get(member.payroll_period) || [];
          periodMembers.push(member);
          membersByPeriod.set(member.payroll_period, periodMembers);
        }
      }

      batches = batches.map((batch) => ({
        ...batch,
        members: batch.batch_id == null
          ? membersByPeriod.get(batch.payroll_period) || []
          : membersByBatch.get(Number(batch.batch_id)) || [],
      }));
    }
    res.json(batches);
  }
);

router.post('/process', authenticateToken, authorizeRoles(...PAYROLL_AUTHORIZATION_ROLES), (req, res) => {
  const period = resolveEffectivePayrollDate(req.body?.effective_date);
  if (!period) {
    return res.status(400).json({ error: 'Select a valid deduction effective date in YYYY-MM-DD or DD/MM/YYYY format.' });
  }
  const deductionType = normalizeDeductionType(req.body?.deduction_type);
  if (!deductionType) {
    return res.status(400).json({ error: 'Choose Share, Saving, Both, or Loan Repayment for this salary deduction request.' });
  }
  const requestedMembers = req.body?.members;
  if (!Array.isArray(requestedMembers) || requestedMembers.length === 0) {
    return res.status(400).json({ error: 'Select at least one active member for the salary deduction request.' });
  }
  const memberIds = requestedMembers.map((item) => Number(item?.member_id));
  if (memberIds.some((id) => !Number.isSafeInteger(id) || id <= 0)) {
    return res.status(400).json({ error: 'Every selected member must have a valid member ID.' });
  }
  if (new Set(memberIds).size !== memberIds.length) {
    return res.status(400).json({ error: 'A member can appear only once in a salary deduction request.' });
  }

  let transactionStarted = false;
  try {
    db.exec('BEGIN IMMEDIATE');
    transactionStarted = true;
    const existingStatus = getExistingPayrollStatus(period, deductionType);
    if (existingStatus) {
      db.exec('ROLLBACK');
      transactionStarted = false;
      return res.status(409).json({
        error: `Payroll for ${period.month_name} ${period.budget_year} has already been ${existingStatus}.`,
      });
    }

    const placeholders = memberIds.map(() => '?').join(', ');
    const selectedMembers = db.prepare(`
      SELECT m.id AS member_id, m.ledger_no, m.member_code, m.full_name,
        m.staff_category,
        COALESCE(NULLIF(m.monthly_salary, 0), u.monthly_salary, m.monthly_salary) AS monthly_salary,
        m.share_count, m.share_balance,
        EXISTS (
          SELECT 1 FROM passbook_transactions p
          WHERE p.member_id = m.id
            AND p.account_type = 'share' AND p.tx_type = 'deposit'
        ) AS has_share_purchase
      FROM members m
      LEFT JOIN users u ON u.id = m.user_id
      WHERE m.status = 'active' AND m.id IN (${placeholders})
    `).all(...memberIds);
    if (selectedMembers.length !== memberIds.length) {
      db.exec('ROLLBACK');
      transactionStarted = false;
      return res.status(409).json({ error: 'One or more selected members are no longer active. Refresh the member list and try again.' });
    }
    const memberById = new Map(selectedMembers.map((member) => [Number(member.member_id), member]));
    const shareUnitPrice = Number(getSetting('share_unit_price', { useDefault: true }));
    const approvalItems = [];
    for (let index = 0; index < requestedMembers.length; index += 1) {
      const requestItem = requestedMembers[index];
      const member = memberById.get(memberIds[index]);
      const salary = Number(member.monthly_salary);
      if (!Number.isFinite(salary) || salary <= 0) {
        throw Object.assign(
          new Error(`Monthly salary is missing or invalid for ${member.full_name}; no deduction was created.`),
          { statusCode: 400 }
        );
      }

      const shareQty = ['saving', 'loan_repayment'].includes(deductionType)
        ? 0
        : Number(requestItem.share_qty ?? 0);
      if (!Number.isSafeInteger(shareQty) || shareQty < 0) {
        throw Object.assign(new Error(`Enter a valid whole-number share quantity for ${member.full_name}.`), { statusCode: 400 });
      }
      const rawSavingAmount = ['share', 'loan_repayment'].includes(deductionType)
        ? 0
        : Number(requestItem.saving_amount ?? 0);
      if (!Number.isFinite(rawSavingAmount) || rawSavingAmount < 0) {
        throw Object.assign(new Error(`Enter a valid regular saving amount for ${member.full_name}.`), { statusCode: 400 });
      }
      const savingAmount = Number(rawSavingAmount.toFixed(2));
      const loanInstallment = deductionType === 'loan_repayment'
        ? getNextLoanInstallment(member.member_id)
        : null;
      const loanRepaymentAmount = loanInstallment?.loan_repayment_amount || 0;
      if (deductionType === 'loan_repayment' && !loanInstallment) {
        throw Object.assign(
          new Error(`No unpaid loan installment is available for ${member.full_name}.`),
          { statusCode: 400 }
        );
      }
      if (shareQty > 0) {
        if (!Number.isFinite(shareUnitPrice) || shareUnitPrice <= 0) {
          throw Object.assign(new Error('The configured share unit price is invalid; no deduction was created.'), { statusCode: 400 });
        }
        if (
          Number(member.share_count || 0) !== 0 ||
          Number(member.share_balance || 0) !== 0 ||
          Number(member.has_share_purchase) !== 0
        ) {
          throw Object.assign(
            new Error(`Initial shares for ${member.full_name} have already been purchased.`),
            { statusCode: 409 }
          );
        }
      }
      const shareAmount = Number((shareQty * shareUnitPrice).toFixed(2));
      const totalAmount = Number((savingAmount + shareAmount + loanRepaymentAmount).toFixed(2));
      if (totalAmount <= 0) {
        throw Object.assign(new Error(`Enter a positive deduction for ${member.full_name}.`), { statusCode: 400 });
      }
      const { prior_period_deducted: priorPeriodDeducted } = getPriorPeriodDeducted(
        member.member_id,
        period.payroll_period
      );
      if (priorPeriodDeducted + totalAmount > salary) {
        throw Object.assign(
          new Error(
            `The current deduction plus prior deductions for ${member.full_name} `
            + `(${(priorPeriodDeducted + totalAmount).toFixed(2)} ETB) exceeds monthly salary (${salary.toFixed(2)} ETB).`
          ),
          { statusCode: 400 }
        );
      }
      approvalItems.push({
        member_id: member.member_id,
        ledger_no: member.ledger_no || null,
        staff_category: member.staff_category,
        saving_account_type: 'regular_saving',
        saving_amount: savingAmount,
        share_amount: shareAmount,
        share_qty: shareQty,
        unit_share_price: shareQty > 0 ? shareUnitPrice : 0,
        loan_repayment_amount: loanRepaymentAmount,
        loan_id: loanInstallment?.loan_id || null,
        loan_schedule_id: loanInstallment?.loan_schedule_id || null,
        total_amount: totalAmount,
        remarks: `Chairperson salary deduction request (${deductionType}) effective ${period.effective_date}`,
      });
    }
    const { grand_total: grandTotal } = getPayrollTotals(approvalItems);
    const batch = db.prepare(`
      INSERT INTO payroll_approval_batches (
        payroll_period, effective_date, deduction_type, member_count, total_amount,
        requested_by, workflow_stage, receipt_status
      ) VALUES (?, ?, ?, ?, ?, ?, 'authorized', 'authorized')
    `).run(
      period.payroll_period,
      period.effective_date,
      deductionType,
      approvalItems.length,
      grandTotal,
      req.user.id
    );
    const insertItem = db.prepare(`
      INSERT INTO payroll_approval_items (
        batch_id, member_id, ledger_no, staff_category, saving_account_type,
        saving_amount, share_amount, share_qty, unit_share_price,
        loan_repayment_amount, loan_id, loan_schedule_id,
        total_amount, remarks
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const item of approvalItems) {
      insertItem.run(
        batch.lastInsertRowid,
        item.member_id,
        item.ledger_no,
        item.staff_category,
        item.saving_account_type,
        item.saving_amount,
        item.share_amount,
        item.share_qty,
        item.unit_share_price,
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
      `Authorized ${deductionType} salary deduction for ${period.payroll_period}, effective ${period.effective_date}, covering ${approvalItems.length} members (${grandTotal} ETB)`
    );
    db.exec('COMMIT');
    transactionStarted = false;
    return res.status(202).json({
      status: 'authorized',
      batch_id: Number(batch.lastInsertRowid),
      payroll_period: period.payroll_period,
      effective_date: period.effective_date,
      deduction_type: deductionType,
      message: `The ${period.payroll_period} salary deduction request was authorized and forwarded to Finance.`,
      members_processed: approvalItems.length,
      grand_total: grandTotal,
    });
  } catch (error) {
    if (transactionStarted) db.exec('ROLLBACK');
    return res.status(error.statusCode || 500).json({ error: error.message });
  }
});

router.post(
  '/:batchId/return',
  authenticateToken,
  authorizeRoles('finance'),
  (req, res) => {
    const batchId = Number(req.params.batchId);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (!Number.isSafeInteger(batchId) || batchId <= 0) {
      return res.status(400).json({ error: 'A valid payroll batch ID is required.' });
    }
    if (!reason || reason.length > 500) {
      return res.status(400).json({
        error: 'Enter a return reason of 1 to 500 characters.',
      });
    }

    let transactionStarted = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      transactionStarted = true;
      const batch = db.prepare(`
        SELECT id, payroll_period FROM payroll_approval_batches
        WHERE id = ? AND status = 'pending' AND workflow_stage = 'authorized'
          AND COALESCE(receipt_status, 'authorized') = 'authorized'
      `).get(batchId);
      if (!batch) {
        db.exec('ROLLBACK');
        transactionStarted = false;
        return res.status(409).json({
          error: 'This deduction order is no longer awaiting Finance submission.',
        });
      }

      const updated = db.prepare(`
        UPDATE payroll_approval_batches
        SET workflow_stage = 'rejected', receipt_status = 'returned',
            rejection_reason = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'pending' AND workflow_stage = 'authorized'
          AND COALESCE(receipt_status, 'authorized') = 'authorized'
      `).run(reason, req.user.id, batchId);
      if (updated.changes !== 1) {
        throw payrollConflict('This deduction order is no longer awaiting Finance submission.');
      }

      logAudit(
        req.user.id,
        'RETURN_PAYROLL_DEDUCTION_ORDER',
        'payroll_approval_batches',
        batchId,
        `Returned ${batch.payroll_period} payroll deduction order to Chairperson: ${reason}`
      );
      db.exec('COMMIT');
      transactionStarted = false;
      return res.json({
        status: 'returned',
        batch_id: batchId,
        message: `The ${batch.payroll_period} payroll deduction order was returned to the Chairperson.`,
      });
    } catch (error) {
      if (transactionStarted) db.exec('ROLLBACK');
      return res.status(error.statusCode || 500).json({ error: error.message });
    }
  }
);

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
      if (
        Object.prototype.hasOwnProperty.call(req.body || {}, 'effective_date') &&
        String(req.body.effective_date || '').trim() !== String(batch.effective_date || '')
      ) {
        db.exec('ROLLBACK');
        transactionStarted = false;
        return res.status(409).json({
          error: 'The Chairperson effective date is locked and cannot be changed by Finance.',
        });
      }
      if (batch.effective_date && depositDate < batch.effective_date) {
        db.exec('ROLLBACK');
        transactionStarted = false;
        return res.status(400).json({
          error: `Deposit Date cannot be before the Chairperson effective date (${batch.effective_date}).`,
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

      const updated = db.prepare(`
        UPDATE payroll_approval_batches
        SET workflow_stage = 'submitted',
            receipt_status = 'submitted_awaiting_receipt',
            deposit_reference = ?, deposit_date = ?, deposit_proof_type = 'system_generated',
            submitted_by = ?, submitted_at = CURRENT_TIMESTAMP,
            finance_posted_at = NULL, finance_ledger_entry_id = NULL
        WHERE id = ? AND status = 'pending' AND workflow_stage = 'authorized'
          AND COALESCE(receipt_status, 'authorized') = 'authorized'
      `).run(
        depositReference,
        depositDate,
        req.user.id,
        batchId
      );
      if (updated.changes !== 1) {
        throw payrollConflict('This deduction order is no longer awaiting Finance submission.');
      }
      logAudit(
        req.user.id,
        'SUBMIT_PAYROLL_FOR_APPROVAL',
        'payroll_approval_batches',
        batchId,
        `Submitted ${batch.payroll_period} with CBE reference ${depositReference} dated ${depositDate}; awaiting Accountant approval before posting ${batch.member_count} members and ${batch.total_amount} ETB.`
      );
      const depositProof = db.prepare(`
        SELECT b.id AS batch_id, b.payroll_period, b.member_count, b.total_amount,
          b.effective_date, b.deduction_type, b.deposit_reference, b.deposit_date,
          b.submitted_at, b.finance_posted_at,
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
        official_receipt_status: 'awaiting_accountant_approval',
        message: `The ${batch.payroll_period} payroll deduction batch was submitted with a generated CBE deposit proof slip. Member Passbooks and cooperative totals will be updated after Accountant approval.`,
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
        b.effective_date, b.deduction_type,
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

      const financePostedSubmission = batch.receipt_status === 'submitted_awaiting_receipt'
        && Boolean(batch.finance_posted_at || batch.finance_ledger_entry_id);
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

      if (batch.receipt_status === 'submitted_awaiting_receipt') {
        const posting = postPayrollDeductions(
          { ...batch, deposit_date: batch.deposit_date },
          batchId,
          bankReference,
          req.user.id,
          { issueMemberReceipts: true }
        );
        const officialReceipt = issueVoucher({
          memberId: null,
          amount: Number(batch.total_amount),
          description: `Official receipt for ${batch.payroll_period} payroll deposit submitted by Finance`,
          bankReference,
          issuedBy: req.user.id,
          category: 'Monthly Payroll Deposit',
          voucherType: 'receipt',
          ledgerEntryId: posting.treasury_ledger_entry_id,
          payrollBatchId: batchId,
        });
        const updated = db.prepare(`
          UPDATE payroll_approval_batches
          SET status = 'approved', workflow_stage = 'approved',
              receipt_status = 'reconciled_receipt_issued',
              reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP,
              bank_reference = ?, verified_amount = ?,
              finance_posted_at = CURRENT_TIMESTAMP, finance_ledger_entry_id = ?
          WHERE id = ? AND status = 'pending'
            AND workflow_stage = 'submitted' AND finance_posted_at IS NULL
        `).run(
          req.user.id,
          bankReference,
          roundedVerifiedAmount,
          posting.treasury_ledger_entry_id,
          batchId
        );
        if (updated.changes !== 1) {
          throw payrollConflict('This payroll batch has already been reconciled.');
        }
        logAudit(
          req.user.id,
          'PAYROLL_BATCH_APPROVED_AND_POSTED',
          'payroll_approval_batches',
          batchId,
          `Verified bank reference ${bankReference}; approved and posted ${batch.payroll_period} for ${posting.member_count} members (${batch.total_amount} ETB).`
        );
        db.exec('COMMIT');
        transactionStarted = false;
        return res.json({
          status: 'approved',
          batch_id: batchId,
          message: `Payroll for ${batch.payroll_period} was approved; member Passbooks and cooperative totals have been updated.`,
          official_receipt: officialReceipt,
          vouchers: posting.vouchers,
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
      const postedLoanRepayments = [];
      const confirmedAt = db.prepare(
        'SELECT CURRENT_TIMESTAMP AS confirmed_at'
      ).get().confirmed_at;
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
          const pendingRepayment = loan && db.prepare(`
            SELECT id FROM loan_repayment_records
            WHERE loan_id = ? AND transfer_status = 'pending_accountant'
            LIMIT 1
          `).get(loan.id);
          if (
            !loan ||
            loan.status !== 'disbursed' ||
            pendingRepayment ||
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
            SET is_paid = 1, paid_at = ?, payment_method = 'payroll_deduction',
                payment_reference = ?, recorded_by = ?
            WHERE id = ? AND is_paid = 0
          `).run(confirmedAt, bankReference, req.user.id, installment.id);
          if (paid.changes !== 1) {
            throw new Error('Loan installment changed during payroll approval.');
          }
          const remainingBalance = getRemainingPrincipalAfterInstallment(loan, installment);
          db.prepare('UPDATE loans SET remaining_balance = ?, status = ? WHERE id = ?').run(
            remainingBalance,
            remainingBalance <= 0 ? 'completed' : 'disbursed',
            loan.id
          );
          const principalLedger = db.prepare(`
            INSERT INTO financial_ledger (
              entry_type, category, amount, description, bank_reference, member_id,
              loan_id, loan_schedule_id, recorded_by, entry_date, affects_treasury
            ) VALUES ('income', 'loan_installment', ?, ?, ?, ?, ?, ?, ?, ?, 0)
          `).run(
            installment.principal_amount,
            `Payroll ${batch.payroll_period} - ${loan.loan_code} #${installment.installment_no} principal`,
            bankReference,
            member.id,
            loan.id,
            installment.id,
            req.user.id,
            confirmedAt
          );
          const incomeCategory =
            loan.loan_type === 'interest_free_service_10' ? 'service_charge' : 'loan_interest';
          if (Number(installment.interest_amount) > 0) {
            db.prepare(`
              INSERT INTO financial_ledger (
                entry_type, category, amount, description, bank_reference, member_id,
                loan_id, loan_schedule_id, recorded_by, entry_date, affects_treasury
              ) VALUES ('income', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
            `).run(
              incomeCategory,
              installment.interest_amount,
              `Payroll ${batch.payroll_period} - ${loan.loan_code} #${installment.installment_no} interest`,
              bankReference,
              member.id,
              loan.id,
              installment.id,
              req.user.id,
              confirmedAt
            );
          }
          postedLoanRepayments.push({ item, member, loan, installment, remainingBalance, principalLedger });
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
      for (const { item, member, loan, installment, remainingBalance, principalLedger } of postedLoanRepayments) {
        const record = db.prepare(`
          INSERT INTO loan_repayment_records (
            loan_id, member_id, loan_schedule_id, repayment_type, amount, payment_method,
            payroll_period, remaining_balance, transfer_status, transfer_reference,
            deducted_by, transferred_by, transferred_at
          ) VALUES (?, ?, ?, 'installment', ?, 'payroll_deduction', ?, ?, 'transferred', ?, ?, ?, ?)
        `).run(
          loan.id, member.id, installment.id, item.loan_repayment_amount,
          batch.payroll_period, remainingBalance, bankReference, req.user.id, req.user.id, confirmedAt
        );
        const voucher = issueVoucher({
          memberId: member.id,
          amount: Number(item.loan_repayment_amount),
          description: `Payroll ${batch.payroll_period} loan ${loan.loan_code} installment #${installment.installment_no}`,
          bankReference,
          issuedBy: req.user.id,
          category: 'Loan Repayment',
          ledgerEntryId: Number(principalLedger.lastInsertRowid),
          payrollBatchId: batchId,
        });
        db.prepare('UPDATE loan_repayment_records SET receipt_voucher_id = ? WHERE id = ?')
          .run(voucher.id, Number(record.lastInsertRowid));
        vouchers.push({ ...voucher, member_name: member.full_name, member_code: member.member_code });
      }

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
      SELECT b.id, b.payroll_period, b.status, b.receipt_status, b.bank_reference,
        b.deposit_reference, b.deposit_date, b.deduction_type,
        submitter.full_name AS submitted_by_name,
        reviewer.full_name AS verified_by_name
      FROM payroll_approval_batches b
      LEFT JOIN users submitter ON submitter.id = b.submitted_by
      LEFT JOIN users reviewer ON reviewer.id = b.reviewed_by
      WHERE b.id = ?
    `).get(batchId);
    if (!batch) return res.status(404).json({ error: 'Payroll batch not found.' });
    if (batch.status !== 'approved') {
      return res.status(409).json({ error: 'Official receipts are available only after Accountant verification.' });
    }
    const officialReceipt = db.prepare(`
      SELECT v.id, v.voucher_no, v.voucher_type, v.category, v.amount,
        v.description, v.bank_reference, v.issued_at, v.payroll_batch_id,
        b.payroll_period, b.deduction_type, b.deposit_date, b.deposit_reference,
        submitter.full_name AS submitted_by_name,
        reviewer.full_name AS verified_by_name,
        issuer.full_name AS issued_by_name
      FROM financial_vouchers v
      LEFT JOIN payroll_approval_batches b ON b.id = v.payroll_batch_id
      LEFT JOIN users submitter ON submitter.id = b.submitted_by
      LEFT JOIN users reviewer ON reviewer.id = b.reviewed_by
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