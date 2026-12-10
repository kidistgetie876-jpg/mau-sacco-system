const express = require('express');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');
const { getSetting } = require('../utils/settingsHelper');
const { generateLoanSchedule } = require('../utils/loanCalculator');
const { insertAuditLog, normalizeIds } = require('../utils/deletionHelpers');
const { getActiveWorkflowAuthorization } = require('../utils/workflowAuthorizations');

const router = express.Router();

router.get('/', authenticateToken, (req, res) => {
  if (req.user.role === 'admin') {
    return res.json([]);
  }

  if (req.user.role === 'member') {
    const member = db.prepare('SELECT id FROM members WHERE user_id = ?').get(req.user.id);
    if (!member) return res.json([]);
    const myLoans = db
      .prepare(`
        SELECT l.*,
               (SELECT COUNT(*) FROM loan_schedule s WHERE s.loan_id = l.id AND s.is_paid = 0 AND s.due_date < date('now')) AS overdue_count
        FROM loans l WHERE l.member_id = ? ORDER BY l.id DESC
      `)
      .all(member.id);
    return res.json(myLoans);
  }

  const loans = db
    .prepare(`
      SELECT l.*, m.full_name, m.member_code, m.ledger_no, m.monthly_salary,
             m.regular_saving_balance, m.share_balance, m.warning_count, m.joined_at,
             (SELECT COUNT(*) FROM loan_schedule s WHERE s.loan_id = l.id AND s.is_paid = 0 AND s.due_date < date('now')) AS overdue_count
      FROM loans l
      JOIN members m ON l.member_id = m.id
      ORDER BY l.id DESC
    `)
    .all();
  res.json(loans);
});

router.get('/:id', authenticateToken, (req, res) => {
  if (req.user.role === 'admin') {
    return res.status(403).json({ error: 'System Admin cannot view cooperative loan records.' });
  }

  const loanId = Number(req.params.id);
  const loan = db
    .prepare(`
      SELECT l.*, m.full_name, m.member_code, m.ledger_no, m.department, m.monthly_salary,
             m.regular_saving_balance, m.share_balance, m.warning_count,
             u_rev.full_name AS reviewed_by_name, u_app.full_name AS approved_by_name
      FROM loans l
      JOIN members m ON l.member_id = m.id
      LEFT JOIN users u_rev ON l.reviewed_by = u_rev.id
      LEFT JOIN users u_app ON l.approved_by = u_app.id
      WHERE l.id = ?
    `)
    .get(loanId);

  if (!loan) return res.status(404).json({ error: 'Loan not found.' });

  if (req.user.role === 'member') {
    const member = db.prepare('SELECT id FROM members WHERE user_id = ?').get(req.user.id);
    if (!member || member.id !== loan.member_id) {
      return res.status(403).json({ error: 'Access denied.' });
    }
  }

  const guarantors = db.prepare('SELECT * FROM loan_guarantors WHERE loan_id = ?').all(loanId);
  const schedule = db
    .prepare('SELECT * FROM loan_schedule WHERE loan_id = ? ORDER BY installment_no ASC')
    .all(loanId);

  res.json({ loan, guarantors, schedule });
});

function deleteLoansTransaction(ids, actorUserId) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const placeholders = ids.map(() => '?').join(', ');
    const existingLoans = db
      .prepare(`SELECT id FROM loans WHERE id IN (${placeholders})`)
      .all(...ids);
    if (existingLoans.length !== ids.length) {
      const error = new Error('One or more selected loans were not found.');
      error.status = 404;
      throw error;
    }

    db.prepare(`DELETE FROM loan_schedule WHERE loan_id IN (${placeholders})`).run(...ids);
    db.prepare(`DELETE FROM loan_guarantors WHERE loan_id IN (${placeholders})`).run(...ids);
    db.prepare(`DELETE FROM loans WHERE id IN (${placeholders})`).run(...ids);
    for (const loanId of ids) {
      insertAuditLog(actorUserId, 'DELETE_LOAN', 'loans', loanId, `Deleted loan ID ${loanId}`);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

router.delete('/:id', authenticateToken, authorizeRoles('chairperson', 'loan_committee'), (req, res) => {
  const ids = normalizeIds([req.params.id]);
  if (!ids) return res.status(400).json({ error: 'A valid loan ID is required.' });

  try {
    deleteLoansTransaction(ids, req.user.id);
    res.json({ message: 'Loan deleted successfully.', deleted: ids.length });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.post(
  '/bulk-delete',
  authenticateToken,
  authorizeRoles('chairperson', 'loan_committee'),
  (req, res) => {
    const ids = normalizeIds(req.body?.ids);
    if (!ids) return res.status(400).json({ error: 'A non-empty list of valid loan IDs is required.' });

    try {
      deleteLoansTransaction(ids, req.user.id);
      res.json({ message: `${ids.length} loan(s) deleted successfully.`, deleted: ids.length });
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message });
    }
  }
);

router.post('/apply', authenticateToken, authorizeRoles('member', 'accountant'), (req, res) => {
  const {
    member_id,
    loan_type,
    requested_amount,
    term_months,
    purpose,
    existing_debts_note,
    collateral_type,
    collateral_details,
    spouse_name,
    witness_1,
    witness_2,
    witness_3,
    guarantors,
  } = req.body;

  const loanAuthorization = getActiveWorkflowAuthorization('LOAN');
  if (!loanAuthorization) {
    return res.status(409).json({
      error: 'Loan applications are closed. There is no active LOAN authorization from the Chairperson.',
      purpose: 'LOAN',
      status: 'closed',
    });
  }

  let targetMemberId = Number(member_id);
  if (req.user.role === 'member') {
    const ownMember = db.prepare('SELECT id FROM members WHERE user_id = ?').get(req.user.id);
    if (!ownMember) return res.status(400).json({ error: 'Member profile not found.' });
    targetMemberId = ownMember.id;
  }

  const member = db.prepare('SELECT * FROM members WHERE id = ?').get(targetMemberId);
  if (!member) return res.status(404).json({ error: 'Member not found.' });
  if (member.status !== 'active') return res.status(400).json({ error: 'Only active members can apply.' });

  const minMonths = getSetting('min_membership_months_for_loan');
  const joinedDate = new Date(member.joined_at);
  const now = new Date();
  const anniversaryDay = Math.min(
    joinedDate.getUTCDate(),
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate()
  );
  const calendarMonthsSinceJoin =
    (now.getUTCFullYear() - joinedDate.getUTCFullYear()) * 12 +
    now.getUTCMonth() - joinedDate.getUTCMonth() -
    (now.getUTCDate() < anniversaryDay ? 1 : 0);
  if (Number.isNaN(joinedDate.getTime())) {
    return res.status(500).json({ error: 'Member join date is invalid.' });
  }
  if (calendarMonthsSinceJoin < minMonths) {
    return res.status(400).json({
      error: `Member must save for at least ${minMonths} months before borrowing.`,
    });
  }

  const activeLoan = db
    .prepare(
      "SELECT id FROM loans WHERE member_id = ? AND status IN ('pending_committee','committee_reviewed','approved','disbursed')"
    )
    .get(member.id);
  if (activeLoan) {
    return res.status(400).json({ error: 'Member already has an active or pending loan.' });
  }

  const minTerm = getSetting('min_loan_months');
  const maxTerm = getSetting('max_loan_months');
  const months = Number(term_months);
  if (!Number.isSafeInteger(months) || months < minTerm || months > maxTerm) {
    return res.status(400).json({ error: `Loan term must be between ${minTerm} and ${maxTerm} months.` });
  }

  const multiplier = getSetting('loan_multiplier');
  const maxCap = getSetting('max_loan_cap');
  const ownCapital = Number((member.regular_saving_balance + member.share_balance).toFixed(2));
  const maxEligible = Math.min(ownCapital * multiplier, maxCap);
  const reqAmount = Number(requested_amount);

  if (!reqAmount || reqAmount <= 0 || reqAmount > maxEligible) {
    return res.status(400).json({
      error: `Requested amount exceeds maximum eligible limit of ${maxEligible.toLocaleString()} ETB.`,
    });
  }

  const coveredByOwn = Math.min(reqAmount, ownCapital);
  const extraGuaranteed = Number(Math.max(0, reqAmount - ownCapital).toFixed(2));
  const guarantorList = Array.isArray(guarantors) ? guarantors.slice(0, 3) : [];

  if (extraGuaranteed > 0 && collateral_type === 'self_capital') {
    return res.status(400).json({
      error: `Extra collateral/guarantor is required for ${extraGuaranteed.toLocaleString()} ETB above own capital.`,
    });
  }

  if (extraGuaranteed > 0 && collateral_type === 'guarantor' && guarantorList.length === 0) {
    return res.status(400).json({ error: 'Please provide at least 1 guarantor (up to 3).' });
  }

  const annualRate = getSetting('loan_interest_rate');
  const serviceRate = getSetting('interest_free_service_charge');
  if (loan_type && !['interest_15', 'interest_free_service_10'].includes(loan_type)) {
    return res.status(400).json({ error: 'Invalid loan type.' });
  }
  const selectedType = loan_type === 'interest_free_service_10' ? 'interest_free_service_10' : 'interest_15';
  if (member.interest_preference === 'interest_free' && selectedType === 'interest_15') {
    return res.status(400).json({
      error: `Members with an Interest-Free preference cannot apply for the ${annualRate}% interest loan.`,
    });
  }
  const loanTypeSetting =
    selectedType === 'interest_15' ? 'enable_interest_15_loan' : 'enable_interest_free_loan';
  if (getSetting(loanTypeSetting) !== 1) {
    return res.status(400).json({ error: 'This loan type is disabled in system settings.' });
  }

  const preview = generateLoanSchedule({
    principal: reqAmount,
    loanType: selectedType,
    annualInterestRate: annualRate,
    serviceChargeRate: serviceRate,
    termMonths: months,
  });

  db.exec('BEGIN IMMEDIATE');
  try {
    const activeAuthorization = getActiveWorkflowAuthorization('LOAN');
    if (!activeAuthorization) {
      db.exec('ROLLBACK');
      return res.status(409).json({
        error: 'Loan applications were closed before this application could be recorded.',
        purpose: 'LOAN',
        status: 'closed',
      });
    }
    const countRow = db.prepare('SELECT COUNT(*) AS count FROM loans').get();
    const loanCode = `LN-${new Date().getFullYear()}-${String(countRow.count + 1).padStart(4, '0')}`;

    const loanRes = db
      .prepare(`
        INSERT INTO loans (
          loan_code, member_id, loan_type, requested_amount, annual_interest_rate,
          service_charge_rate, term_months, purpose, existing_debts_note,
          collateral_type, collateral_details, own_capital_at_application,
          max_eligible_amount, covered_by_own_capital, extra_guaranteed_amount,
          monthly_installment, total_payable, remaining_balance,
          spouse_name, witness_1, witness_2, witness_3
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        loanCode,
        member.id,
        selectedType,
        reqAmount,
        selectedType === 'interest_15' ? annualRate : 0,
        selectedType === 'interest_free_service_10' ? serviceRate : 0,
        months,
        purpose,
        existing_debts_note || null,
        collateral_type,
        collateral_details || null,
        ownCapital,
        maxEligible,
        coveredByOwn,
        extraGuaranteed,
        preview.monthlyInstallment,
        preview.totalPayable,
        reqAmount,
        spouse_name || null,
        witness_1 || null,
        witness_2 || null,
        witness_3 || null
      );

    const loanId = Number(loanRes.lastInsertRowid);

    const insertGuarantor = db.prepare(`
      INSERT INTO loan_guarantors (
        loan_id, guarantor_name, guarantor_job, guarantor_workplace,
        guarantor_phone, guarantor_office_phone, guarantor_address,
        guarantor_salary, guarantor_spouse_name, guaranteed_amount, collateral_doc_ref
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const g of guarantorList) {
      if (!g.guarantor_name) continue;
      insertGuarantor.run(
        loanId,
        g.guarantor_name,
        g.guarantor_job || null,
        g.guarantor_workplace || null,
        g.guarantor_phone || null,
        g.guarantor_office_phone || null,
        g.guarantor_address || null,
        Number(g.guarantor_salary || 0),
        g.guarantor_spouse_name || null,
        Number(g.guaranteed_amount || extraGuaranteed),
        g.collateral_doc_ref || null
      );
    }

    db.exec('COMMIT');
    logAudit(req.user.id, 'APPLY_LOAN', 'loans', loanId, `${loanCode} requested ${reqAmount} ETB`);
    res.status(201).json({ id: loanId, loan_code: loanCode, preview });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

router.patch(
  '/:id/committee-review',
  authenticateToken,
  authorizeRoles('loan_committee'),
  (req, res) => {
    const loanId = Number(req.params.id);
    const { decision, approved_amount, committee_note, committee_members_names } = req.body;
    const loan = db.prepare('SELECT * FROM loans WHERE id = ?').get(loanId);
    if (!loan) return res.status(404).json({ error: 'Loan not found.' });
    if (loan.status !== 'pending_committee') {
      return res.status(400).json({ error: 'Loan is not pending committee review.' });
    }

    if (decision === 'request_docs') {
      if (!committee_note) {
        return res.status(400).json({ error: 'Please specify what additional documents are needed.' });
      }
      db.prepare(`
        UPDATE loans SET reviewed_by = ?, committee_request_docs = ?, committee_note = ?, committee_members_names = ?
        WHERE id = ?
      `).run(req.user.id, committee_note, committee_note, committee_members_names || null, loanId);
      logAudit(req.user.id, 'LOAN_COMMITTEE_REQUEST_DOCS', 'loans', loanId, committee_note);
      return res.json({ message: 'Additional document request recorded for the applicant.' });
    }

    if (decision === 'reject') {
      db.prepare(`
        UPDATE loans SET status = 'rejected', reviewed_by = ?, committee_note = ?, committee_members_names = ?, committee_request_docs = NULL
        WHERE id = ?
      `).run(req.user.id, committee_note || 'Rejected by Loan Committee', committee_members_names || null, loanId);
      logAudit(req.user.id, 'LOAN_COMMITTEE_REJECT', 'loans', loanId, committee_note);
      return res.json({ message: 'Loan rejected by Loan Committee.' });
    }

    const recAmount = Number(approved_amount || loan.requested_amount);
    db.prepare(`
      UPDATE loans SET status = 'committee_reviewed', approved_amount = ?, reviewed_by = ?,
      committee_note = ?, committee_members_names = ?, committee_request_docs = NULL WHERE id = ?
    `).run(recAmount, req.user.id, committee_note || null, committee_members_names || null, loanId);

    logAudit(req.user.id, 'LOAN_COMMITTEE_RECOMMEND', 'loans', loanId, `Recommended ${recAmount} ETB`);
    res.json({ message: 'Loan forwarded to Executive Chairperson for final authorization.' });
  }
);

router.patch(
  '/:id/followup',
  authenticateToken,
  authorizeRoles('loan_committee', 'accountant', 'chairperson'),
  (req, res) => {
    const loanId = Number(req.params.id);
    const { followup_note } = req.body;
    if (!followup_note) return res.status(400).json({ error: 'Follow-up note is required.' });

    db.prepare('UPDATE loans SET followup_note = ? WHERE id = ?').run(followup_note.trim(), loanId);
    logAudit(req.user.id, 'LOAN_FOLLOWUP', 'loans', loanId, followup_note.trim());
    res.json({ message: 'Loan follow-up note recorded.' });
  }
);

router.patch(
  '/:id/chairperson-decision',
  authenticateToken,
  authorizeRoles('chairperson'),
  (req, res) => {
    const loanId = Number(req.params.id);
    const { decision, chairperson_note } = req.body;
    const loan = db.prepare('SELECT * FROM loans WHERE id = ?').get(loanId);
    if (!loan) return res.status(404).json({ error: 'Loan not found.' });
    if (loan.status !== 'committee_reviewed') {
      return res.status(400).json({ error: 'Loan must be reviewed by Loan Committee first.' });
    }

    if (decision === 'return') {
      if (!chairperson_note) {
        return res.status(400).json({ error: 'Please specify the reason for returning to Loan Committee.' });
      }
      db.prepare(`
        UPDATE loans SET status = 'pending_committee', approved_by = ?, chairperson_note = ?
        WHERE id = ?
      `).run(req.user.id, chairperson_note, loanId);
      logAudit(req.user.id, 'LOAN_CHAIRPERSON_RETURN', 'loans', loanId, chairperson_note);
      return res.json({ message: 'Loan returned to Loan Committee for revision.' });
    }

    if (decision === 'reject') {
      if (!chairperson_note) {
        return res.status(400).json({ error: 'Please record a rejection reason.' });
      }
      db.prepare(`
        UPDATE loans SET status = 'rejected', approved_by = ?, chairperson_note = ?
        WHERE id = ?
      `).run(req.user.id, chairperson_note, loanId);
      logAudit(req.user.id, 'LOAN_CHAIRPERSON_REJECT', 'loans', loanId, chairperson_note);
      return res.json({ message: 'Loan rejected by Chairperson.' });
    }

    db.prepare(`
      UPDATE loans SET status = 'approved', approved_by = ?, chairperson_note = ?
      WHERE id = ?
    `).run(req.user.id, chairperson_note || 'Approved by Chairperson', loanId);
    logAudit(
      req.user.id,
      'LOAN_CHAIRPERSON_APPROVE',
      'loans',
      loanId,
      `Approved ${loan.approved_amount || loan.requested_amount} ETB`
    );
    res.json({ message: 'Loan approved by Chairperson. Forwarded to Accountant for bank disbursement.' });
  }
);

router.patch(
  '/:id/disburse',
  authenticateToken,
  authorizeRoles('accountant'),
  (req, res) => {
    const loanId = Number(req.params.id);
    const { start_date, disbursement_ref } = req.body;
    const bankReference = String(disbursement_ref || '').trim();
    if (!bankReference) {
      return res.status(400).json({ error: 'CBE bank disbursement reference is required.' });
    }
    if (bankReference.length > 100) {
      return res.status(400).json({ error: 'CBE bank reference must be 100 characters or fewer.' });
    }
    const loan = db.prepare('SELECT * FROM loans WHERE id = ?').get(loanId);
    if (!loan) return res.status(404).json({ error: 'Loan not found.' });
    if (loan.status !== 'approved') {
      return res.status(400).json({ error: 'Loan must be approved by Chairperson before disbursement.' });
    }

    const borrower = db.prepare('SELECT user_id FROM members WHERE id = ?').get(loan.member_id);
    if (borrower && borrower.user_id === req.user.id) {
      return res.status(403).json({ error: 'Accountant cannot disburse their own loan.' });
    }
    const finalPrincipal = Number(loan.approved_amount || loan.requested_amount);
    const loanStart = start_date || new Date().toISOString().slice(0, 10);
    const parsedStartDate = new Date(`${loanStart}T00:00:00.000Z`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(loanStart) ||
      Number.isNaN(parsedStartDate.getTime()) ||
      parsedStartDate.toISOString().slice(0, 10) !== loanStart
    ) {
      return res.status(400).json({ error: 'start_date must be a valid YYYY-MM-DD date.' });
    }

    const calc = generateLoanSchedule({
      principal: finalPrincipal,
      loanType: loan.loan_type,
      annualInterestRate: loan.annual_interest_rate,
      serviceChargeRate: loan.service_charge_rate,
      termMonths: loan.term_months,
      startDate: loanStart,
    });

    db.exec('BEGIN IMMEDIATE');
    try {
      const duplicateReference = db.prepare(
        'SELECT id FROM loans WHERE disbursement_ref = ? AND id != ?'
      ).get(bankReference, loanId);
      if (duplicateReference) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'This CBE bank reference is already linked to another loan.' });
      }

      const disbursementUpdate = db.prepare(`
        UPDATE loans SET status = 'disbursed', approved_amount = ?, monthly_installment = ?,
        total_payable = ?, remaining_balance = ?, start_date = ?, disbursement_ref = ?,
        disbursed_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'approved'
      `).run(
        finalPrincipal,
        calc.monthlyInstallment,
        calc.totalPayable,
        finalPrincipal,
        loanStart,
        bankReference,
        loanId
      );
      if (disbursementUpdate.changes !== 1) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'Loan status changed before disbursement could be posted.' });
      }

      const insertRow = db.prepare(`
        INSERT INTO loan_schedule (
          loan_id, installment_no, due_date, beginning_balance, principal_amount,
          interest_amount, total_payment, ending_balance, cumulative_interest
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const row of calc.schedule) {
        insertRow.run(
          loanId,
          row.installment_no,
          row.due_date,
          row.beginning_balance,
          row.principal_amount,
          row.interest_amount,
          row.total_payment,
          row.ending_balance,
          row.cumulative_interest
        );
      }

      logAudit(
        req.user.id,
        'LOAN_DISBURSED',
        'loans',
        loanId,
        `Disbursed ${finalPrincipal} ETB (CBE Ref: ${bankReference})`
      );
      db.exec('COMMIT');
      res.json({
        message: 'Loan disbursed and repayment schedule generated.',
        monthly_installment: calc.monthlyInstallment,
      });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err.message });
    }
  }
);

router.post('/:id/repay', authenticateToken, authorizeRoles('accountant'), (req, res) => {
  const loanId = Number(req.params.id);
  const { payment_method, payment_reference } = req.body;
  const method = payment_method || 'payroll_deduction';
  const paymentReference = String(payment_reference || '').trim();
  if (!['payroll_deduction', 'bank_transfer'].includes(method)) {
    return res.status(400).json({ error: 'Invalid loan repayment method.' });
  }
  if (method === 'bank_transfer' && !paymentReference) {
    return res.status(400).json({ error: 'Bank transfer reference is required for this repayment.' });
  }
  const loan = db.prepare('SELECT * FROM loans WHERE id = ?').get(loanId);
  if (!loan || loan.status !== 'disbursed') {
    return res.status(400).json({ error: 'Loan is not active for repayment.' });
  }

  const nextInstallment = db
    .prepare('SELECT * FROM loan_schedule WHERE loan_id = ? AND is_paid = 0 ORDER BY installment_no ASC LIMIT 1')
    .get(loanId);
  if (!nextInstallment) {
    return res.status(400).json({ error: 'All installments are already paid.' });
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const paymentUpdate = db.prepare(`
      UPDATE loan_schedule SET is_paid = 1, paid_at = CURRENT_TIMESTAMP,
      payment_method = ?, payment_reference = ?, recorded_by = ? WHERE id = ? AND is_paid = 0
    `).run(method, paymentReference || null, req.user.id, nextInstallment.id);
    if (paymentUpdate.changes !== 1) {
      db.exec('ROLLBACK');
      return res.status(409).json({ error: 'This installment has already been recorded.' });
    }

    const newRemaining = nextInstallment.ending_balance;
    const newStatus = newRemaining <= 0 ? 'completed' : 'disbursed';

    db.prepare('UPDATE loans SET remaining_balance = ?, status = ? WHERE id = ?').run(
      newRemaining,
      newStatus,
      loanId
    );

    const incomeCategory =
      loan.loan_type === 'interest_free_service_10' ? 'service_charge' : 'loan_interest';
    db.prepare(`
      INSERT INTO financial_ledger (entry_type, category, amount, description, recorded_by)
      VALUES ('income', ?, ?, ?, ?)
    `).run(
      incomeCategory,
      nextInstallment.interest_amount,
      `Loan ${loan.loan_code} installment #${nextInstallment.installment_no}`,
      req.user.id
    );

    logAudit(req.user.id, 'LOAN_REPAYMENT', 'loans', loanId, `Installment #${nextInstallment.installment_no}`);
    db.exec('COMMIT');
    res.json({
      message: `Installment #${nextInstallment.installment_no} recorded.`,
      remaining_balance: newRemaining,
      loan_status: newStatus,
    });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;