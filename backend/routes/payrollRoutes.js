const express = require('express');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');

const router = express.Router();

router.get(
  '/',
  authenticateToken,
  authorizeRoles('accountant', 'chairperson', 'auditor'),
  (req, res) => {
    const period = req.query.period;
    if (period) {
      const approvalBatch = db.prepare(`
        SELECT id, status FROM payroll_approval_batches
        WHERE payroll_period = ? ORDER BY id DESC LIMIT 1
      `).get(period);
      if (approvalBatch && approvalBatch.status !== 'approved') {
        const rows = db.prepare(`
          SELECT i.id, b.payroll_period, i.member_id, i.ledger_no, i.staff_category,
            i.saving_amount, i.loan_repayment_amount, i.total_amount, i.remarks,
            m.full_name, m.member_code, b.status AS batch_status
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
          SELECT p.*, m.full_name, m.member_code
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
        b.status, b.created_at
      FROM payroll_approval_batches b
      LEFT JOIN payroll_approval_items i ON i.batch_id = b.id
      GROUP BY b.id
      UNION ALL
      SELECT NULL AS batch_id, p.payroll_period, COUNT(*) AS member_count,
        SUM(p.saving_amount) AS total_saving,
        SUM(p.loan_repayment_amount) AS total_loan,
        SUM(p.total_amount) AS grand_total,
        'approved' AS status, MAX(p.created_at) AS created_at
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

router.post('/process', authenticateToken, authorizeRoles('accountant'), (req, res) => {
  const payrollPeriod = String(req.body.payroll_period || '').trim();
  if (!payrollPeriod) {
    return res.status(400).json({ error: 'payroll_period (e.g. January/2026) is required.' });
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const existing = db.prepare(`
      SELECT id FROM payroll_approval_batches
      WHERE payroll_period = ? AND status IN ('pending', 'approved')
      UNION ALL
      SELECT id FROM payroll_deductions WHERE payroll_period = ?
      LIMIT 1
    `).get(payrollPeriod, payrollPeriod);
    if (existing) {
      db.exec('ROLLBACK');
      return res.status(409).json({ error: `Payroll for ${payrollPeriod} is already pending or approved.` });
    }

    const activeMembers = db.prepare("SELECT * FROM members WHERE status = 'active'").all();
    if (activeMembers.length === 0) {
      db.exec('ROLLBACK');
      return res.status(400).json({ error: 'No active members found.' });
    }
    const approvalItems = activeMembers.map((member) => {
      const savingAmt = Number(Number(member.monthly_regular_saving || 0).toFixed(2));
      const savingType =
        member.monthly_saving_type === 'non_regular_saving'
          ? 'non_regular_saving'
          : 'regular_saving';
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
      return {
        member_id: member.id,
        ledger_no: member.ledger_no || null,
        staff_category: member.staff_category,
        saving_account_type: savingType,
        saving_amount: savingAmt,
        loan_repayment_amount: loanAmt,
        loan_id: loanId,
        loan_schedule_id: loanScheduleId,
        total_amount: total,
        remarks: payrollPeriod,
      };
    });
    const grandTotal = Number(
      approvalItems.reduce((sum, item) => sum + item.total_amount, 0).toFixed(2)
    );
    const batch = db.prepare(`
      INSERT INTO payroll_approval_batches (
        payroll_period, member_count, total_amount, requested_by
      ) VALUES (?, ?, ?, ?)
    `).run(payrollPeriod, approvalItems.length, grandTotal, req.user.id);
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
      'SUBMIT_PAYROLL_FOR_APPROVAL',
      'payroll_approval_batches',
      batch.lastInsertRowid,
      `Submitted ${payrollPeriod} for ${activeMembers.length} members (${grandTotal} ETB)`
    );
    db.exec('COMMIT');
    return res.status(202).json({
      status: 'pending',
      batch_id: batch.lastInsertRowid,
      message: `Payroll for ${payrollPeriod} was submitted for approval. Balances and loans will update after approval.`,
      members_processed: activeMembers.length,
      grand_total: grandTotal,
    });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

router.get(
  '/pending-approval-batches',
  authenticateToken,
  authorizeRoles('accountant', 'chairperson'),
  (req, res) => {
    const batches = db.prepare(`
      SELECT b.id AS batch_id, b.payroll_period, b.member_count, b.total_amount,
        b.created_at, u.full_name AS requested_by_name
      FROM payroll_approval_batches b
      LEFT JOIN users u ON b.requested_by = u.id
      WHERE b.status = 'pending'
      ORDER BY b.created_at ASC, b.id ASC
    `).all();
    res.json(batches);
  }
);

router.post(
  '/:batchId/review',
  authenticateToken,
  authorizeRoles('accountant', 'chairperson'),
  (req, res) => {
    const batchId = Number(req.params.batchId);
    const decision = req.body.decision;
    if (!Number.isInteger(batchId) || batchId <= 0) {
      return res.status(400).json({ error: 'A valid payroll batch ID is required.' });
    }
    if (!['approve', 'reject'].includes(decision)) {
      return res.status(400).json({ error: 'Decision must be approve or reject.' });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      const batch = db.prepare(`
        SELECT * FROM payroll_approval_batches
        WHERE id = ? AND status = 'pending'
      `).get(batchId);
      if (!batch) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'This payroll batch is no longer pending.' });
      }

      if (decision === 'reject') {
        const rejectionReason = String(req.body.rejection_reason || '').trim();
        db.prepare(`
          UPDATE payroll_approval_batches
          SET status = 'rejected', rejection_reason = ?, reviewed_by = ?,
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
        return res.json({ status: 'rejected', batch_id: batchId });
      }

      const items = db.prepare(`
        SELECT * FROM payroll_approval_items WHERE batch_id = ? ORDER BY id ASC
      `).all(batchId);
      const preparedItems = [];
      for (const item of items) {
        const member = db.prepare('SELECT * FROM members WHERE id = ?').get(item.member_id);
        if (!member) {
          db.exec('ROLLBACK');
          return res.status(409).json({ error: `Member ${item.member_id} no longer exists.` });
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
          db.prepare(`
            INSERT INTO passbook_transactions (
              member_id, account_type, tx_type, amount, balance_after,
              payment_method, payroll_period, remarks, recorded_by
            ) VALUES (?, ?, 'deposit', ?, ?, 'payroll_deduction', ?, 'Monthly payroll saving', ?)
          `).run(
            member.id,
            item.saving_account_type,
            item.saving_amount,
            balanceAfter,
            batch.payroll_period,
            req.user.id
          );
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
            INSERT INTO financial_ledger (entry_type, category, amount, description, recorded_by)
            VALUES ('income', ?, ?, ?, ?)
          `).run(
            incomeCategory,
            installment.interest_amount,
            `Payroll ${batch.payroll_period} - ${loan.loan_code} #${installment.installment_no}`,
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
        UPDATE payroll_approval_batches
        SET status = 'approved', reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'pending'
      `).run(req.user.id, batchId);
      logAudit(
        req.user.id,
        'PAYROLL_BATCH_APPROVED',
        'payroll_approval_batches',
        batchId,
        `Approved and posted ${batch.payroll_period} for ${preparedItems.length} members (${batch.total_amount} ETB)`
      );
      db.exec('COMMIT');
      return res.json({
        status: 'approved',
        batch_id: batchId,
        message: `Payroll for ${batch.payroll_period} approved and posted.`,
      });
    } catch (err) {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: err.message });
    }
  }
);

module.exports = router;