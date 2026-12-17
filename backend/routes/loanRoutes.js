const express = require('express');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');
const { getSetting, getIntegerSetting } = require('../utils/settingsHelper');
const {
  calculateMaxEligibleLoanAmount,
  getCompletedMembershipMonths,
  generateLoanSchedule,
  getLoanSalaryInstallmentLimit,
  isLoanInstallmentWithinSalaryLimit,
} = require('../utils/loanCalculator');
const { insertAuditLog, normalizeIds } = require('../utils/deletionHelpers');
const { getActiveWorkflowAuthorization } = require('../utils/workflowAuthorizations');
const {
  ensureDefaultLoanAuthorization,
  isLoanApplicationAvailable,
} = require('../utils/loanAuthorizationDefaults');
<<<<<<< HEAD
=======
const {
  getRegularSavingDepositMonths,
  getRegularSavingDepositMonthsByMember,
} = require('../utils/savingTenure');
>>>>>>> 4ab1f7b (Update feature by Genanew)

const router = express.Router();

function isValidISODate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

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
             m.monthly_regular_saving, m.regular_saving_balance, m.non_regular_saving_balance,
             m.share_count, m.share_balance, m.warning_count, m.joined_at,
             m.status AS member_status,
             m.job_title, m.department, m.phone, m.office_phone, m.zone, m.woreda,
             m.town, m.kebele, m.house_no,
             (SELECT COUNT(*) FROM loan_schedule s WHERE s.loan_id = l.id AND s.is_paid = 0 AND s.due_date < date('now')) AS overdue_count
      FROM loans l
      JOIN members m ON l.member_id = m.id
      ORDER BY l.id DESC
    `)
    .all();
  const savingMonthsByMember = getRegularSavingDepositMonthsByMember(db);
  res.json(loans.map((loan) => ({
    ...loan,
    saving_months: savingMonthsByMember.get(loan.member_id) || 0,
  })));
});

router.get('/:id', authenticateToken, (req, res) => {
  if (req.user.role === 'admin') {
    return res.status(403).json({ error: 'System Admin cannot view cooperative loan records.' });
  }

  const loanId = Number(req.params.id);
  const loan = db
    .prepare(`
      SELECT l.*, m.full_name, m.member_code, m.ledger_no, m.department, m.job_title,
             m.monthly_salary, m.monthly_regular_saving, m.regular_saving_balance,
             m.non_regular_saving_balance, m.share_count, m.share_balance, m.warning_count,
             m.joined_at,
             m.status AS member_status,
             m.phone, m.office_phone, m.zone, m.woreda, m.town, m.kebele, m.house_no,
             u_rev.full_name AS reviewed_by_name, u_app.full_name AS approved_by_name
      FROM loans l
      JOIN members m ON l.member_id = m.id
      LEFT JOIN users u_rev ON l.reviewed_by = u_rev.id
      LEFT JOIN users u_app ON l.approved_by = u_app.id
      WHERE l.id = ?
    `)
    .get(loanId);

  if (!loan) return res.status(404).json({ error: 'Loan not found.' });
  loan.saving_months = getRegularSavingDepositMonths(db, loan.member_id);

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

router.post('/preview', authenticateToken, authorizeRoles('member'), (req, res) => {
  const availability = isLoanApplicationAvailable(db);
  if (!availability.available) {
    return res.status(403).json({
      error: availability.reasonCode === 'module_disabled'
        ? 'Loan applications are unavailable because the loan module is disabled.'
        : availability.reasonCode === 'system_lockdown'
          ? 'Loan applications are unavailable while the system is locked down.'
        : 'Loan applications are unavailable because member loan access is disabled.',
      code: availability.reasonCode,
    });
  }
  ensureDefaultLoanAuthorization(db);
  if (!getActiveWorkflowAuthorization('LOAN')) {
    return res.status(403).json({
      error: 'Loan applications are closed by the Chairperson.',
      code: 'loan_authorization_closed',
    });
  }

  const member = db.prepare('SELECT * FROM members WHERE user_id = ?').get(req.user.id);
  if (!member) return res.status(400).json({ error: 'Member profile not found.' });

<<<<<<< HEAD
  const { loan_type, requested_amount, term_months } = req.body;
=======
  const { loan_type, requested_amount, term_months, start_date } = req.body;
  const scheduleStartDate = start_date || new Date().toISOString().slice(0, 10);
  if (!isValidISODate(scheduleStartDate)) {
    return res.status(400).json({ error: 'start_date must be a valid YYYY-MM-DD date.' });
  }
>>>>>>> 4ab1f7b (Update feature by Genanew)
  const loanType = String(loan_type || '');
  if (!['interest_15', 'interest_free_service_10'].includes(loanType)) {
    return res.status(400).json({ error: 'Invalid loan type.' });
  }

  const minTerm = getSetting('min_loan_months');
  const maxTerm = getSetting('max_loan_months');
  const months = Number(term_months);
  if (!Number.isSafeInteger(months) || months < minTerm || months > maxTerm) {
    return res.status(400).json({ error: `Loan term must be between ${minTerm} and ${maxTerm} months.` });
  }

  const amount = Number(requested_amount);
  const ownCapital = Number(member.regular_saving_balance || 0) + Number(member.share_balance || 0);
  const maxEligible = calculateMaxEligibleLoanAmount(
    ownCapital,
    getSetting('loan_multiplier'),
    getSetting('max_loan_cap')
  );
  if (!Number.isFinite(amount) || amount <= 0 || amount > maxEligible) {
    return res.status(400).json({
      error: `Requested amount exceeds maximum eligible limit of ${maxEligible.toLocaleString()} ETB.`,
    });
  }

  const typeSetting = loanType === 'interest_15'
    ? 'enable_interest_15_loan'
    : 'enable_interest_free_loan';
  if (getSetting(typeSetting) !== 1) {
    return res.status(400).json({ error: 'This loan type is disabled in system settings.' });
  }

<<<<<<< HEAD
  const preview = generateLoanSchedule({
    principal: amount,
    loanType,
    annualInterestRate: loanType === 'interest_15' ? getSetting('loan_interest_rate') : 0,
    serviceChargeRate: loanType === 'interest_free_service_10'
      ? getSetting('interest_free_service_charge')
      : 0,
    termMonths: months,
  });
  res.json(preview);
=======
  const annualInterestRate = loanType === 'interest_15' ? getSetting('loan_interest_rate') : 0;
  const serviceChargeRate = loanType === 'interest_free_service_10'
    ? getSetting('interest_free_service_charge')
    : 0;
  const preview = generateLoanSchedule({
    principal: amount,
    loanType,
    annualInterestRate,
    serviceChargeRate,
    termMonths: months,
    startDate: scheduleStartDate,
  });
  res.json({
    ...preview,
    applicableRate: loanType === 'interest_15' ? annualInterestRate : serviceChargeRate,
  });
>>>>>>> 4ab1f7b (Update feature by Genanew)
});

router.post('/apply', authenticateToken, authorizeRoles('member'), (req, res) => {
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
    declaration_no_other_active_loan,
    declaration_proper_use,
    guarantors,
  } = req.body;

  const availability = isLoanApplicationAvailable(db);
  if (!availability.available) {
    return res.status(403).json({
      error: availability.reasonCode === 'module_disabled'
        ? 'Loan applications are unavailable because the loan module is disabled.'
        : availability.reasonCode === 'system_lockdown'
          ? 'Loan applications are unavailable while the system is locked down.'
        : 'Loan applications are unavailable because member loan access is disabled.',
      code: availability.reasonCode,
    });
  }
  ensureDefaultLoanAuthorization(db);
  const loanAuthorization = getActiveWorkflowAuthorization('LOAN');
  if (!loanAuthorization) {
    return res.status(409).json({
      error: 'Loan applications are closed by the Chairperson.',
      code: 'loan_authorization_closed',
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
  const calendarMonthsSinceJoin = getCompletedMembershipMonths(member.joined_at);
  if (calendarMonthsSinceJoin == null) {
    return res.status(500).json({ error: 'Member join date is invalid.' });
  }
  if (calendarMonthsSinceJoin < minMonths) {
    return res.status(400).json({
      error: `Member must complete at least ${minMonths} months of membership before borrowing.`,
    });
  }

  const maxActiveLoans = getIntegerSetting('max_active_loans_per_member');
  const activeLoanCount = db.prepare(
    "SELECT COUNT(*) AS count FROM loans WHERE member_id = ? AND status IN ('pending_committee','committee_reviewed','approved','disbursed')"
  ).get(member.id).count;
  if (activeLoanCount >= maxActiveLoans) {
    return res.status(400).json({
      error: `Member has reached the configured limit of ${maxActiveLoans} active or pending loan(s).`,
    });
  }

  const minTerm = getSetting('min_loan_months');
  const maxTerm = getSetting('max_loan_months');
  const months = Number(term_months);
  if (!Number.isSafeInteger(months) || months < minTerm || months > maxTerm) {
    return res.status(400).json({ error: `Loan term must be between ${minTerm} and ${maxTerm} months.` });
  }

  const multiplier = getSetting('loan_multiplier');
  const maxCap = getSetting('max_loan_cap');
  const ownCapital = Number((Number(member.regular_saving_balance || 0) + Number(member.share_balance || 0)).toFixed(2));
  const maxEligible = calculateMaxEligibleLoanAmount(ownCapital, multiplier, maxCap);
  const reqAmount = Number(requested_amount);

  if (!reqAmount || reqAmount <= 0 || reqAmount > maxEligible) {
    return res.status(400).json({
      error: `Requested amount exceeds maximum eligible limit of ${maxEligible.toLocaleString()} ETB.`,
    });
  }

  const coveredByOwn = Math.min(reqAmount, ownCapital);
  const extraGuaranteed = Number(Math.max(0, reqAmount - ownCapital).toFixed(2));
  const maxGuarantors = getIntegerSetting('max_loan_guarantors');
  const guarantorList = Array.isArray(guarantors) ? guarantors : [];
  if (guarantorList.length > maxGuarantors) {
    return res.status(400).json({
      error: `No more than ${maxGuarantors} guarantor(s) may be submitted under current policy.`,
    });
  }

  if (extraGuaranteed > 0 && collateral_type === 'self_capital') {
    return res.status(400).json({
      error: `Extra collateral/guarantor is required for ${extraGuaranteed.toLocaleString()} ETB above own capital.`,
    });
  }

  if (extraGuaranteed > 0 && collateral_type === 'guarantor' && maxGuarantors === 0) {
    return res.status(400).json({ error: 'Guarantor collateral is disabled in current policy settings.' });
  }
  if (extraGuaranteed > 0 && collateral_type === 'guarantor' && guarantorList.length === 0) {
    return res.status(400).json({ error: `Please provide at least 1 guarantor (up to ${maxGuarantors}).` });
  }

  const annualRate = getSetting('loan_interest_rate');
  const serviceRate = getSetting('interest_free_service_charge');
  const loanPurpose = String(purpose || '').trim();
  if (!loanPurpose) {
    return res.status(400).json({ error: 'Loan purpose is required.' });
  }
<<<<<<< HEAD
=======
  if (declaration_no_other_active_loan !== true || declaration_proper_use !== true) {
    return res.status(400).json({ error: 'Both loan application declarations must be acknowledged.' });
  }
>>>>>>> 4ab1f7b (Update feature by Genanew)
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
  const salaryLimitPercent = getSetting('loan_salary_deduction_limit_percent');
  const salaryInstallmentLimit = getLoanSalaryInstallmentLimit(member.monthly_salary, salaryLimitPercent);
<<<<<<< HEAD
  if (!isLoanInstallmentWithinSalaryLimit(preview.monthlyInstallment, member.monthly_salary, salaryLimitPercent)) {
=======
  if (!isLoanInstallmentWithinSalaryLimit(preview.maxMonthlyInstallment, member.monthly_salary, salaryLimitPercent)) {
>>>>>>> 4ab1f7b (Update feature by Genanew)
    return res.status(400).json({
      error: `Estimated monthly installment exceeds the configured salary limit of ${salaryLimitPercent}% (${salaryInstallmentLimit.toLocaleString()} ETB).`,
    });
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const activeAvailability = isLoanApplicationAvailable(db);
    if (!activeAvailability.available) {
      db.exec('ROLLBACK');
      return res.status(403).json({
        error: activeAvailability.reasonCode === 'module_disabled'
          ? 'Loan applications are unavailable because the loan module is disabled.'
          : activeAvailability.reasonCode === 'system_lockdown'
            ? 'Loan applications are unavailable while the system is locked down.'
          : 'Loan applications are unavailable because member loan access is disabled.',
        code: activeAvailability.reasonCode,
      });
    }
    const activeAuthorization = getActiveWorkflowAuthorization('LOAN');
    if (!activeAuthorization) {
      db.exec('ROLLBACK');
      return res.status(409).json({
        error: 'Loan applications were closed before this application could be recorded.',
        code: 'loan_authorization_closed',
        purpose: 'LOAN',
        status: 'closed',
      });
    }
    const loanYear = new Date().getFullYear();
    const loanCodePrefix = `LN-${loanYear}-`;
    const yearCodes = db.prepare('SELECT loan_code FROM loans WHERE loan_code LIKE ?')
      .all(`${loanCodePrefix}%`);
    const nextCodeNumber = yearCodes.reduce((highest, row) => {
      const suffix = row.loan_code.slice(loanCodePrefix.length);
      return /^\d+$/.test(suffix) ? Math.max(highest, Number(suffix)) : highest;
    }, 0) + 1;
    const loanCode = `${loanCodePrefix}${String(nextCodeNumber).padStart(4, '0')}`;

    const loanRes = db
      .prepare(`
        INSERT INTO loans (
          loan_code, member_id, loan_type, requested_amount, annual_interest_rate,
          service_charge_rate, term_months, purpose, existing_debts_note,
          collateral_type, collateral_details, own_capital_at_application,
          max_eligible_amount, covered_by_own_capital, extra_guaranteed_amount,
          monthly_installment, total_payable, remaining_balance, status,
<<<<<<< HEAD
          spouse_name, witness_1, witness_2, witness_3
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_committee', ?, ?, ?, ?)
=======
          spouse_name, witness_1, witness_2, witness_3,
          declaration_no_other_active_loan, declaration_proper_use
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_committee', ?, ?, ?, ?, ?, ?)
>>>>>>> 4ab1f7b (Update feature by Genanew)
      `)
      .run(
        loanCode,
        member.id,
        selectedType,
        reqAmount,
        selectedType === 'interest_15' ? annualRate : 0,
        selectedType === 'interest_free_service_10' ? serviceRate : 0,
        months,
        loanPurpose,
        existing_debts_note || null,
        collateral_type,
        collateral_details || null,
        ownCapital,
        maxEligible,
        coveredByOwn,
        extraGuaranteed,
        preview.monthlyInstallment,
        preview.totalPayable,
        0,
        spouse_name || null,
        witness_1 || null,
        witness_2 || null,
        witness_3 || null,
        Number(declaration_no_other_active_loan),
        Number(declaration_proper_use)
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
<<<<<<< HEAD
    const { decision, approved_amount, committee_note, committee_members_names } = req.body;
=======
    const {
      decision,
      approved_amount,
      committee_note,
      committee_members_names,
      committee_meeting_date,
    } = req.body;
>>>>>>> 4ab1f7b (Update feature by Genanew)
    if (!['recommend', 'reject', 'request_docs'].includes(decision)) {
      return res.status(400).json({ error: 'Invalid Loan Committee decision.' });
    }
    const loan = db.prepare(`
      SELECT l.*, m.user_id AS applicant_user_id
      FROM loans l JOIN members m ON m.id = l.member_id
      WHERE l.id = ?
    `).get(loanId);
    if (!loan) return res.status(404).json({ error: 'Loan not found.' });
    if (loan.status !== 'pending_committee') {
      return res.status(400).json({ error: 'Loan is not pending committee review.' });
    }
    if (loan.applicant_user_id === req.user.id) {
      return res.status(403).json({ error: 'You cannot review your own loan application.' });
    }
    if (!String(committee_members_names || '').trim()) {
      return res.status(400).json({ error: 'Committee member names are required.' });
    }
<<<<<<< HEAD
=======
    if (!isValidISODate(committee_meeting_date)) {
      return res.status(400).json({ error: 'Committee meeting date must be a valid YYYY-MM-DD date.' });
    }
>>>>>>> 4ab1f7b (Update feature by Genanew)

    if (decision === 'request_docs') {
      if (!String(committee_note || '').trim()) {
        return res.status(400).json({ error: 'Please specify what additional documents are needed.' });
      }
      const requestUpdate = db.prepare(`
<<<<<<< HEAD
        UPDATE loans SET reviewed_by = ?, committee_request_docs = ?, committee_note = ?, committee_members_names = ?
        WHERE id = ? AND status = 'pending_committee'
      `).run(req.user.id, committee_note.trim(), committee_note.trim(), committee_members_names.trim(), loanId);
=======
        UPDATE loans SET reviewed_by = ?, committee_request_docs = ?, committee_note = ?,
        committee_members_names = ?, committee_meeting_date = ?
        WHERE id = ? AND status = 'pending_committee'
      `).run(
        req.user.id,
        committee_note.trim(),
        committee_note.trim(),
        committee_members_names.trim(),
        committee_meeting_date,
        loanId
      );
>>>>>>> 4ab1f7b (Update feature by Genanew)
      if (requestUpdate.changes !== 1) {
        return res.status(409).json({ error: 'Loan status changed before the document request could be recorded.' });
      }
      logAudit(req.user.id, 'LOAN_COMMITTEE_REQUEST_DOCS', 'loans', loanId, committee_note);
      return res.json({ message: 'Additional document request recorded for the applicant.' });
    }

    if (decision === 'reject') {
      if (!String(committee_note || '').trim()) {
        return res.status(400).json({ error: 'Committee remarks are required when rejecting an application.' });
      }
      const rejectUpdate = db.prepare(`
<<<<<<< HEAD
        UPDATE loans SET status = 'rejected', reviewed_by = ?, committee_note = ?, committee_members_names = ?, committee_request_docs = NULL
        WHERE id = ? AND status = 'pending_committee'
      `).run(req.user.id, committee_note.trim(), committee_members_names.trim(), loanId);
=======
        UPDATE loans SET status = 'rejected', reviewed_by = ?, committee_note = ?,
        committee_members_names = ?, committee_meeting_date = ?, committee_request_docs = NULL
        WHERE id = ? AND status = 'pending_committee'
      `).run(
        req.user.id,
        committee_note.trim(),
        committee_members_names.trim(),
        committee_meeting_date,
        loanId
      );
>>>>>>> 4ab1f7b (Update feature by Genanew)
      if (rejectUpdate.changes !== 1) {
        return res.status(409).json({ error: 'Loan status changed before the committee decision could be recorded.' });
      }
      logAudit(req.user.id, 'LOAN_COMMITTEE_REJECT', 'loans', loanId, committee_note);
      return res.json({ message: 'Loan rejected by Loan Committee.' });
    }

    if (!String(committee_note || '').trim()) {
      return res.status(400).json({ error: 'Committee remarks are required when recommending an application.' });
    }
    const recAmount = Number(approved_amount || loan.requested_amount);
    const member = db.prepare('SELECT * FROM members WHERE id = ?').get(loan.member_id);
    if (!member) return res.status(404).json({ error: 'Member not found.' });
    if (member.status !== 'active') return res.status(400).json({ error: 'Only active members can apply.' });
    const minMembershipMonths = getSetting('min_membership_months_for_loan');
    const membershipMonths = getCompletedMembershipMonths(member?.joined_at);
    if (membershipMonths == null) {
      return res.status(500).json({ error: 'Member join date is invalid.' });
    }
    if (membershipMonths < minMembershipMonths) {
      return res.status(400).json({
        error: `Member must complete at least ${minMembershipMonths} months of membership before borrowing.`,
      });
    }
<<<<<<< HEAD
=======
    const minSavingMonths = getIntegerSetting('min_saving_months');
    const savingMonths = getRegularSavingDepositMonths(db, member.id);
    if (savingMonths < minSavingMonths) {
      return res.status(400).json({
        error: `Member must complete at least ${minSavingMonths} months of saving before a loan can be recommended.`,
      });
    }
>>>>>>> 4ab1f7b (Update feature by Genanew)
    const ownCapital = Number(member.regular_saving_balance || 0) + Number(member.share_balance || 0);
    const maxEligible = calculateMaxEligibleLoanAmount(
      ownCapital,
      getSetting('loan_multiplier'),
      getSetting('max_loan_cap')
    );
    if (!Number.isFinite(recAmount) || recAmount <= 0 || recAmount > loan.requested_amount || recAmount > maxEligible) {
      return res.status(400).json({ error: 'Recommended amount must be positive and within the requested and eligible limits.' });
    }
    if (loan.term_months < getSetting('min_loan_months') || loan.term_months > getSetting('max_loan_months')) {
      return res.status(400).json({ error: 'Loan term is outside the current policy range.' });
    }
    const loanTypeSetting = loan.loan_type === 'interest_15'
      ? 'enable_interest_15_loan'
      : 'enable_interest_free_loan';
    if (getSetting(loanTypeSetting) !== 1) {
      return res.status(400).json({ error: 'This loan type is disabled in current policy settings.' });
    }
    const annualRate = loan.loan_type === 'interest_15' ? getSetting('loan_interest_rate') : 0;
    const serviceRate = loan.loan_type === 'interest_free_service_10'
      ? getSetting('interest_free_service_charge')
      : 0;
    const recommendationPreview = generateLoanSchedule({
      principal: recAmount,
      loanType: loan.loan_type,
      annualInterestRate: annualRate,
      serviceChargeRate: serviceRate,
      termMonths: loan.term_months,
    });
    const salaryLimitPercent = getSetting('loan_salary_deduction_limit_percent');
    const salaryLimit = getLoanSalaryInstallmentLimit(member.monthly_salary, salaryLimitPercent);
<<<<<<< HEAD
    if (!isLoanInstallmentWithinSalaryLimit(recommendationPreview.monthlyInstallment, member.monthly_salary, salaryLimitPercent)) {
=======
    if (!isLoanInstallmentWithinSalaryLimit(recommendationPreview.maxMonthlyInstallment, member.monthly_salary, salaryLimitPercent)) {
>>>>>>> 4ab1f7b (Update feature by Genanew)
      return res.status(400).json({
        error: `Recommended installment exceeds the configured salary limit of ${salaryLimitPercent}% (${salaryLimit.toLocaleString()} ETB).`,
      });
    }
    const recommendationUpdate = db.prepare(`
      UPDATE loans SET status = 'committee_reviewed', approved_amount = ?, reviewed_by = ?,
      annual_interest_rate = ?, service_charge_rate = ?, monthly_installment = ?, total_payable = ?,
<<<<<<< HEAD
      committee_note = ?, committee_members_names = ?, committee_request_docs = NULL
=======
      committee_note = ?, committee_members_names = ?, committee_request_docs = NULL,
      committee_meeting_date = ?
>>>>>>> 4ab1f7b (Update feature by Genanew)
      WHERE id = ? AND status = 'pending_committee'
    `).run(
      recAmount,
      req.user.id,
      annualRate,
      serviceRate,
      recommendationPreview.monthlyInstallment,
      recommendationPreview.totalPayable,
      committee_note.trim(),
      committee_members_names.trim(),
<<<<<<< HEAD
=======
      committee_meeting_date,
>>>>>>> 4ab1f7b (Update feature by Genanew)
      loanId
    );
    if (recommendationUpdate.changes !== 1) {
      return res.status(409).json({ error: 'Loan status changed before the recommendation could be recorded.' });
    }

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
    if (!['approve', 'return', 'reject'].includes(decision)) {
      return res.status(400).json({ error: 'Invalid Chairperson decision.' });
    }
    const loan = db.prepare(`
      SELECT l.*, m.user_id AS applicant_user_id
      FROM loans l JOIN members m ON m.id = l.member_id
      WHERE l.id = ?
    `).get(loanId);
    if (!loan) return res.status(404).json({ error: 'Loan not found.' });
    if (loan.status !== 'committee_reviewed') {
      return res.status(400).json({ error: 'Loan must be reviewed by Loan Committee first.' });
    }
    if (loan.applicant_user_id === req.user.id) {
      return res.status(403).json({ error: 'You cannot decide your own loan application.' });
    }

    if (decision === 'return') {
      if (!chairperson_note) {
        return res.status(400).json({ error: 'Please specify the reason for returning to Loan Committee.' });
      }
      const returnUpdate = db.prepare(`
        UPDATE loans SET status = 'pending_committee', approved_by = ?, chairperson_note = ?
        WHERE id = ? AND status = 'committee_reviewed'
      `).run(req.user.id, chairperson_note.trim(), loanId);
      if (returnUpdate.changes !== 1) {
        return res.status(409).json({ error: 'Loan status changed before the Chairperson decision could be recorded.' });
      }
      logAudit(req.user.id, 'LOAN_CHAIRPERSON_RETURN', 'loans', loanId, chairperson_note);
      return res.json({ message: 'Loan returned to Loan Committee for revision.' });
    }

    if (decision === 'reject') {
      if (!chairperson_note) {
        return res.status(400).json({ error: 'Please record a rejection reason.' });
      }
      const rejectUpdate = db.prepare(`
        UPDATE loans SET status = 'rejected', approved_by = ?, chairperson_note = ?
        WHERE id = ? AND status = 'committee_reviewed'
      `).run(req.user.id, chairperson_note.trim(), loanId);
      if (rejectUpdate.changes !== 1) {
        return res.status(409).json({ error: 'Loan status changed before the Chairperson decision could be recorded.' });
      }
      logAudit(req.user.id, 'LOAN_CHAIRPERSON_REJECT', 'loans', loanId, chairperson_note);
      return res.json({ message: 'Loan rejected by Chairperson.' });
    }

    const borrower = db.prepare('SELECT * FROM members WHERE id = ?').get(loan.member_id);
    if (!borrower) return res.status(404).json({ error: 'Member not found.' });
    if (borrower.status !== 'active') return res.status(400).json({ error: 'Only active members can apply.' });
    const minMembershipMonths = getSetting('min_membership_months_for_loan');
    const membershipMonths = getCompletedMembershipMonths(borrower.joined_at);
    if (membershipMonths == null) {
      return res.status(500).json({ error: 'Member join date is invalid.' });
    }
    if (membershipMonths < minMembershipMonths) {
      return res.status(400).json({
        error: `Member must complete at least ${minMembershipMonths} months of membership before borrowing.`,
      });
    }
    const minimumTerm = getSetting('min_loan_months');
    const maximumTerm = getSetting('max_loan_months');
    if (loan.term_months < minimumTerm || loan.term_months > maximumTerm) {
      return res.status(400).json({ error: 'Loan term is outside the current policy range.' });
    }
    const finalPrincipal = Number(loan.approved_amount || loan.requested_amount);
    const currentEligibleLimit = calculateMaxEligibleLoanAmount(
      Number(borrower.regular_saving_balance || 0) + Number(borrower.share_balance || 0),
      getSetting('loan_multiplier'),
      getSetting('max_loan_cap')
    );
    if (!Number.isFinite(finalPrincipal) || finalPrincipal <= 0 || finalPrincipal > currentEligibleLimit) {
      return res.status(400).json({ error: 'Approved amount exceeds the current eligible loan limit.' });
    }
    const loanTypeSetting = loan.loan_type === 'interest_15'
      ? 'enable_interest_15_loan'
      : 'enable_interest_free_loan';
    if (getSetting(loanTypeSetting) !== 1) {
      return res.status(400).json({ error: 'This loan type is disabled in current policy settings.' });
    }
    const annualRate = loan.loan_type === 'interest_15' ? getSetting('loan_interest_rate') : 0;
    const serviceRate = loan.loan_type === 'interest_free_service_10'
      ? getSetting('interest_free_service_charge')
      : 0;
    const preview = generateLoanSchedule({
      principal: finalPrincipal,
      loanType: loan.loan_type,
      annualInterestRate: annualRate,
      serviceChargeRate: serviceRate,
      termMonths: loan.term_months,
    });
    const salaryLimitPercent = getSetting('loan_salary_deduction_limit_percent');
<<<<<<< HEAD
    if (!isLoanInstallmentWithinSalaryLimit(preview.monthlyInstallment, borrower.monthly_salary, salaryLimitPercent)) {
=======
    if (!isLoanInstallmentWithinSalaryLimit(preview.maxMonthlyInstallment, borrower.monthly_salary, salaryLimitPercent)) {
>>>>>>> 4ab1f7b (Update feature by Genanew)
      const salaryLimit = getLoanSalaryInstallmentLimit(borrower.monthly_salary, salaryLimitPercent);
      return res.status(400).json({
        error: `Recommended installment exceeds the configured salary limit of ${salaryLimitPercent}% (${salaryLimit.toLocaleString()} ETB).`,
      });
    }

    const approvalUpdate = db.prepare(`
      UPDATE loans SET status = 'approved', approved_by = ?, chairperson_note = ?,
      annual_interest_rate = ?, service_charge_rate = ?, monthly_installment = ?, total_payable = ?
      WHERE id = ? AND status = 'committee_reviewed'
    `).run(
      req.user.id,
      chairperson_note || 'Approved by Chairperson',
      annualRate,
      serviceRate,
      preview.monthlyInstallment,
      preview.totalPayable,
      loanId
    );
    if (approvalUpdate.changes !== 1) {
      return res.status(409).json({ error: 'Loan status changed before the Chairperson decision could be recorded.' });
    }
    logAudit(
      req.user.id,
      'LOAN_CHAIRPERSON_APPROVE',
      'loans',
      loanId,
      `Approved ${loan.approved_amount || loan.requested_amount} ETB`
    );
    res.json({ message: 'Loan approved by Chairperson. Forwarded to Accountant/Finance for bank disbursement.' });
  }
);

router.patch(
  '/:id/disburse',
  authenticateToken,
  authorizeRoles('accountant', 'finance'),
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

    const borrower = db.prepare('SELECT * FROM members WHERE id = ?').get(loan.member_id);
    if (!borrower) return res.status(404).json({ error: 'Member not found.' });
    if (borrower.status !== 'active') return res.status(400).json({ error: 'Only active members can apply.' });
    if (borrower && borrower.user_id === req.user.id) {
      return res.status(403).json({ error: 'Loan disbursement staff cannot disburse their own loan.' });
    }
    const minMembershipMonths = getSetting('min_membership_months_for_loan');
    const membershipMonths = getCompletedMembershipMonths(borrower.joined_at);
    if (membershipMonths == null) {
      return res.status(500).json({ error: 'Member join date is invalid.' });
    }
    if (membershipMonths < minMembershipMonths) {
      return res.status(400).json({
        error: `Member must complete at least ${minMembershipMonths} months of membership before borrowing.`,
      });
    }
    const finalPrincipal = Number(loan.approved_amount || loan.requested_amount);
    const currentMinTerm = getSetting('min_loan_months');
    const currentMaxTerm = getSetting('max_loan_months');
    if (loan.term_months < currentMinTerm || loan.term_months > currentMaxTerm) {
      return res.status(400).json({ error: 'Loan term is outside the current policy range.' });
    }
    const currentMaxEligible = calculateMaxEligibleLoanAmount(
      Number(borrower.regular_saving_balance || 0) + Number(borrower.share_balance || 0),
      getSetting('loan_multiplier'),
      getSetting('max_loan_cap')
    );
    if (finalPrincipal > currentMaxEligible) {
      return res.status(400).json({ error: 'Approved amount exceeds the current eligible loan limit.' });
    }
    const loanTypeSetting = loan.loan_type === 'interest_15'
      ? 'enable_interest_15_loan'
      : 'enable_interest_free_loan';
    if (getSetting(loanTypeSetting) !== 1) {
      return res.status(400).json({ error: 'This loan type is disabled in current policy settings.' });
    }
    const annualRate = loan.loan_type === 'interest_15' ? getSetting('loan_interest_rate') : 0;
    const serviceRate = loan.loan_type === 'interest_free_service_10'
      ? getSetting('interest_free_service_charge')
      : 0;
    const salaryLimitPercent = getSetting('loan_salary_deduction_limit_percent');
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
      annualInterestRate: annualRate,
      serviceChargeRate: serviceRate,
      termMonths: loan.term_months,
      startDate: loanStart,
    });
<<<<<<< HEAD
    if (!isLoanInstallmentWithinSalaryLimit(calc.monthlyInstallment, borrower.monthly_salary, salaryLimitPercent)) {
=======
    if (!isLoanInstallmentWithinSalaryLimit(calc.maxMonthlyInstallment, borrower.monthly_salary, salaryLimitPercent)) {
>>>>>>> 4ab1f7b (Update feature by Genanew)
      const salaryLimit = getLoanSalaryInstallmentLimit(borrower.monthly_salary, salaryLimitPercent);
      return res.status(400).json({
        error: `Estimated monthly installment exceeds the configured salary limit of ${salaryLimitPercent}% (${salaryLimit.toLocaleString()} ETB).`,
      });
    }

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
        UPDATE loans SET status = 'disbursed', approved_amount = ?, annual_interest_rate = ?,
        service_charge_rate = ?, monthly_installment = ?,
        total_payable = ?, remaining_balance = ?, start_date = ?, disbursement_ref = ?,
        disbursed_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'approved'
      `).run(
        finalPrincipal,
        annualRate,
        serviceRate,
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
          interest_amount, total_payment, ending_balance, cumulative_interest, days
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
          row.cumulative_interest,
          row.days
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

router.post('/:id/repay', authenticateToken, authorizeRoles('accountant', 'finance'), (req, res) => {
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
  const borrower = db.prepare('SELECT user_id FROM members WHERE id = ?').get(loan.member_id);
  if (borrower?.user_id === req.user.id) {
    return res.status(403).json({ error: 'Loan finance staff cannot record repayment for their own loan.' });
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