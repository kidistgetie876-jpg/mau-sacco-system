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

    const batches = db
      .prepare(`
        SELECT payroll_period, COUNT(*) AS member_count,
               SUM(saving_amount) AS total_saving,
               SUM(loan_repayment_amount) AS total_loan,
               SUM(total_amount) AS grand_total,
               MIN(posted_to_ledger) AS all_posted
        FROM payroll_deductions
        GROUP BY payroll_period
        ORDER BY MAX(id) DESC
      `)
      .all();
    res.json(batches);
  }
);

router.post('/process', authenticateToken, authorizeRoles('accountant'), (req, res) => {
  const { payroll_period } = req.body;
  if (!payroll_period) {
    return res.status(400).json({ error: 'payroll_period (e.g. Hidar/2019) is required.' });
  }

  const existing = db
    .prepare('SELECT id FROM payroll_deductions WHERE payroll_period = ? LIMIT 1')
    .get(payroll_period.trim());
  if (existing) {
    return res.status(409).json({ error: `Payroll for ${payroll_period} already processed.` });
  }

  const activeMembers = db.prepare("SELECT * FROM members WHERE status = 'active'").all();
  if (activeMembers.length === 0) {
    return res.status(400).json({ error: 'No active members found.' });
  }

  db.exec('BEGIN');
  try {
    let grandTotal = 0;

    for (const m of activeMembers) {
      const savingAmt = Number(m.monthly_regular_saving || 0);
      let loanAmt = 0;

      const activeLoan = db
        .prepare("SELECT * FROM loans WHERE member_id = ? AND status = 'disbursed' LIMIT 1")
        .get(m.id);

      if (activeLoan) {
        const nextInst = db
          .prepare(
            'SELECT * FROM loan_schedule WHERE loan_id = ? AND is_paid = 0 ORDER BY installment_no ASC LIMIT 1'
          )
          .get(activeLoan.id);

        if (nextInst) {
          loanAmt = nextInst.total_payment;
          db.prepare(`
            UPDATE loan_schedule SET is_paid = 1, paid_at = CURRENT_TIMESTAMP,
            payment_method = 'payroll_deduction', recorded_by = ? WHERE id = ?
          `).run(req.user.id, nextInst.id);

          const rem = nextInst.ending_balance;
          db.prepare('UPDATE loans SET remaining_balance = ?, status = ? WHERE id = ?').run(
            rem,
            rem <= 0 ? 'completed' : 'disbursed',
            activeLoan.id
          );

          db.prepare(`
            INSERT INTO financial_ledger (entry_type, category, amount, description, recorded_by)
            VALUES ('income', 'loan_interest', ?, ?, ?)
          `).run(
            nextInst.interest_amount,
            `Payroll ${payroll_period} - ${activeLoan.loan_code} #${nextInst.installment_no}`,
            req.user.id
          );
        }
      }

      if (savingAmt > 0) {
        const newSavingBal = Number((m.regular_saving_balance + savingAmt).toFixed(2));
        db.prepare('UPDATE members SET regular_saving_balance = ? WHERE id = ?').run(newSavingBal, m.id);
        db.prepare(`
          INSERT INTO passbook_transactions (
            member_id, account_type, tx_type, amount, balance_after,
            payment_method, payroll_period, remarks, recorded_by
          ) VALUES (?, 'regular_saving', 'deposit', ?, ?, 'payroll_deduction', ?, 'Monthly payroll saving', ?)
        `).run(m.id, savingAmt, newSavingBal, payroll_period.trim(), req.user.id);
      }

      const total = Number((savingAmt + loanAmt).toFixed(2));
      grandTotal += total;

      db.prepare(`
        INSERT INTO payroll_deductions (
          payroll_period, member_id, ledger_no, staff_category,
          saving_amount, loan_repayment_amount, total_amount,
          remarks, posted_to_ledger, recorded_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
      `).run(
        payroll_period.trim(),
        m.id,
        m.ledger_no || null,
        m.staff_category,
        savingAmt,
        loanAmt,
        total,
        payroll_period.trim(),
        req.user.id
      );
    }

    db.exec('COMMIT');
    logAudit(
      req.user.id,
      'PROCESS_PAYROLL',
      'payroll_deductions',
      null,
      `Processed ${payroll_period} for ${activeMembers.length} members (${grandTotal} ETB)`
    );
    res.status(201).json({
      message: `Payroll for ${payroll_period} processed and posted to passbooks & loans.`,
      members_processed: activeMembers.length,
      grand_total: Number(grandTotal.toFixed(2)),
    });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;