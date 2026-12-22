const express = require('express');
const bcrypt = require('bcryptjs');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');
const { getSetting } = require('../utils/settingsHelper');
const { getMemberWarningTransition } = require('../utils/memberWarnings');
const { deleteMemberRecords, normalizeIds } = require('../utils/deletionHelpers');
const { parseValidatedImageDataUrl } = require('../utils/imageData');
const { validateTextField, validateTextFields } = require('../utils/textValidation');
const {
  formatPhoneNumber,
  getStaffRecordMismatches,
  normalizeEmployeeId,
  normalizeFullName,
  normalizeGender,
  normalizePhone,
} = require('../utils/staffRecords');

const router = express.Router();
const SHARE_PRICE = 100;

function getShareUnitPrice() {
  const shareUnitPrice = getSetting('share_unit_price');
  if (shareUnitPrice <= 0) {
    const error = new Error('The share unit price setting must be greater than zero.');
    error.status = 503;
    throw error;
  }
  return shareUnitPrice;
}

function isValidMauPhone(phone) {
  return typeof phone === 'string' && normalizePhone(phone) !== null;
}

function findActiveUniversityStaff({ employeeId }) {
  const normalizedEmployeeId = normalizeEmployeeId(employeeId);
  if (!normalizedEmployeeId) return null;
  const staff = db.prepare(`
    SELECT employee_id, user_id, full_name, gender, phone_number, monthly_salary,
      job_title, department, field_of_study, staff_type, status
    FROM university_staff
    WHERE lower(trim(employee_id)) = ?
    LIMIT 1
  `).get(normalizedEmployeeId);
  if (
    !staff ||
    String(staff.status).trim().toLocaleLowerCase() !== 'active'
  ) {
    return null;
  }
  return staff;
}

function findActiveStaffForApproval(
  employeeId,
  fullName,
  gender,
  phone,
  monthlySalary,
  jobTitle,
  department
) {
  const normalizedEmployeeId = normalizeEmployeeId(employeeId);
  const normalizedGender = normalizeGender(gender);
  if (!normalizedEmployeeId || !normalizedGender) return null;
  const staff = db.prepare(`
    SELECT employee_id, user_id, full_name, gender, phone_number, monthly_salary,
      job_title, department, field_of_study, staff_type, status
    FROM university_staff
    WHERE lower(trim(employee_id)) = ?
    LIMIT 1
  `).get(normalizedEmployeeId);
  if (!staff) return null;
  const normalizedStaffPhone = normalizePhone(staff.phone_number);
  const normalizedApplicantPhone = normalizePhone(phone);
  if (
    String(staff.status).trim().toLocaleLowerCase() !== 'active' ||
    normalizeFullName(staff.full_name) !== normalizeFullName(fullName) ||
    normalizeGender(staff.gender) !== normalizedGender ||
    !normalizedStaffPhone ||
    normalizedStaffPhone !== normalizedApplicantPhone ||
    !Number.isFinite(Number(staff.monthly_salary)) ||
    getStaffRecordMismatches(staff, { fullName, monthlySalary, jobTitle, department }).length > 0
  ) {
    return null;
  }
  return staff;
}

function findExistingMembershipOrAccount(employeeId, staffUserId = null) {
  const normalizedEmployeeId = normalizeEmployeeId(employeeId);
  if (!normalizedEmployeeId) return null;

  const membership = db.prepare(`
    SELECT id FROM members WHERE lower(trim(employee_id)) = ? LIMIT 1
  `).get(normalizedEmployeeId);
  if (membership) return 'membership';

  const account = staffUserId != null
    ? db.prepare(`
      SELECT id FROM users
      WHERE id = ? OR lower(trim(employee_id)) = ?
      LIMIT 1
    `).get(staffUserId, normalizedEmployeeId)
    : db.prepare(`
      SELECT id FROM users WHERE lower(trim(employee_id)) = ? LIMIT 1
    `).get(normalizedEmployeeId);
  return account ? 'account' : null;
}

function findUsernameConflict(username) {
  const normalizedUsername = String(username ?? '').trim().toLocaleLowerCase();
  if (!normalizedUsername) return null;
  const existingUser = db.prepare(`
    SELECT u.id,
      EXISTS (
        SELECT 1 FROM members m
        WHERE m.user_id = u.id AND m.status = 'pending'
      ) AS is_pending_application
    FROM users u
    WHERE lower(trim(u.username)) = ?
    LIMIT 1
  `).get(normalizedUsername);
  if (existingUser) return existingUser;
  const pendingApplication = db.prepare(`
    SELECT 1 FROM members
    WHERE status = 'pending' AND lower(trim(application_username)) = ?
    LIMIT 1
  `).get(normalizedUsername);
  return pendingApplication ? { id: null, is_pending_application: 1 } : null;
}

function nullableNumber(value) {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function getPendingMembershipApplications() {
  return db.prepare(`
    SELECT m.id, m.member_code, m.full_name, m.employee_id,
      COALESCE(u.username, m.application_username) AS username,
      m.joined_at AS submitted_at, m.status, m.phone, m.gender, m.department,
      m.job_title, m.monthly_salary, s.monthly_salary AS verified_monthly_salary,
      m.interest_preference, m.zone, m.woreda, m.town, m.kebele, m.house_no,
      m.monthly_regular_saving AS monthly_saving,
      m.monthly_saving_percentage,
      m.requested_share_count AS requested_shares_count,
      m.requested_share_amount AS requested_shares_amount,
      m.registration_fee, m.beneficiary_name, m.beneficiary_relation,
      s.phone_number AS verified_staff_phone,
      s.status AS verified_staff_status,
      m.id_card_photo AS front_id_photo_url,
      m.back_id_photo AS back_id_photo_url,
      m.selfie_photo AS live_selfie_photo_url
    FROM members m
    LEFT JOIN users u ON u.id = m.user_id
    LEFT JOIN university_staff s
      ON lower(trim(s.employee_id)) = lower(trim(m.employee_id))
    WHERE m.status = 'pending'
    ORDER BY m.joined_at ASC, m.id ASC
  `).all().map((row) => {
    const application = {
      id: row.id,
      member_code: row.member_code,
      full_name: row.full_name,
      employee_id: row.employee_id,
      username: row.username,
      submitted_at: row.submitted_at,
      status: row.status,
      phone: row.phone,
      gender: row.gender,
      department: row.department,
      job_title: row.job_title,
      monthly_salary: nullableNumber(row.monthly_salary),
      verified_monthly_salary: nullableNumber(row.verified_monthly_salary),
      interest_preference: row.interest_preference,
      address: {
        zone: row.zone || null,
        woreda: row.woreda || null,
        town: row.town || null,
        kebele: row.kebele || null,
        house_no: row.house_no || null,
      },
      monthly_saving: nullableNumber(row.monthly_saving),
      monthly_saving_percentage: nullableNumber(row.monthly_saving_percentage),
      requested_shares_count: nullableNumber(row.requested_shares_count),
      requested_shares_amount: nullableNumber(row.requested_shares_amount),
      registration_fee: nullableNumber(row.registration_fee),
      beneficiary: {
        name: row.beneficiary_name || null,
        relation: row.beneficiary_relation || null,
      },
      verified_staff_phone: row.verified_staff_phone,
      verified_staff_status: row.verified_staff_status,
      front_id_photo_url: row.front_id_photo_url || null,
      back_id_photo_url: row.back_id_photo_url || null,
      live_selfie_photo_url: row.live_selfie_photo_url || null,
    };
    return {
      ...application,
      approval_eligible: Boolean(
        findActiveStaffForApproval(
          application.employee_id,
          application.full_name,
          application.gender,
          application.phone,
          application.monthly_salary,
          application.job_title,
          application.department
        )
      ),
    };
  });
}

function nextMemberCode() {
  const sequence = db.prepare('SELECT last_value FROM member_code_sequence WHERE id = 1').get();
  if (!sequence) throw new Error('Member code sequence is not initialized.');
  const highestCurrentCode = db.prepare(`
    SELECT COALESCE(MAX(CAST(SUBSTR(member_code, 5) AS INTEGER)), 0) AS highest
    FROM members
    WHERE member_code GLOB 'MAU-[0-9]*'
  `).get().highest;
  const nextNumber = Math.max(Number(sequence.last_value), Number(highestCurrentCode)) + 1;
  db.prepare('UPDATE member_code_sequence SET last_value = ? WHERE id = 1').run(nextNumber);
  return `MAU-${String(nextNumber).padStart(4, '0')}`;
}

router.get('/registration-fee', (req, res) => {
  const registrationFee = getSetting('registration_fee');
  const minimumMonthlySalary = getSetting('min_monthly_salary');
  const shareUnitPrice = getShareUnitPrice();
  if (!Number.isFinite(registrationFee) || registrationFee < 0) {
    return res.status(500).json({ error: 'The registration fee setting is invalid.' });
  }
  if (!Number.isFinite(minimumMonthlySalary) || minimumMonthlySalary < 0) {
    return res.status(500).json({ error: 'The minimum monthly salary setting is invalid.' });
  }
  res.set('Cache-Control', 'no-store');
  res.json({
    registration_fee: registrationFee,
    min_monthly_salary: minimumMonthlySalary,
    share_unit_price: shareUnitPrice,
  });
});

router.post('/eligibility', (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const {
    employee_id: employeeId,
    full_name: fullName,
    gender,
    phone_number: phoneNumber,
    username,
    monthly_salary: monthlySalary,
    job_title: jobTitle,
    department,
  } = body;
  const phone = phoneNumber ?? body.phone;
  if (typeof employeeId !== 'string' || !employeeId.trim()) {
    return res.status(400).json({ error: 'Employee ID is required.' });
  }
  if (typeof fullName !== 'string' || !fullName.trim()) {
    return res.status(400).json({ error: 'Full Name is required.' });
  }
  if (typeof gender !== 'string' || !normalizeGender(gender)) {
    return res.status(400).json({ error: 'Select Male or Female for Gender.' });
  }
  if (typeof phone !== 'string' || !phone.trim()) {
    return res.status(400).json({ error: 'Phone Number is required.' });
  }
  if (!isValidMauPhone(phone)) {
    return res.status(400).json({
      error: 'Phone Number must be a 10-digit Ethiopian mobile number starting with 09 or 07, or use +251 format.',
    });
  }
  if (typeof username !== 'string' || !username.trim()) {
    return res.status(400).json({ error: 'Username is required.' });
  }
  if (
    username.trim().length > 200 ||
    /[\u0000-\u001f\u007f]/.test(username)
  ) {
    return res.status(400).json({ error: 'Username must be 200 characters or fewer and cannot contain control characters.' });
  }
  if (
    !['number', 'string'].includes(typeof monthlySalary) ||
    String(monthlySalary).trim() === '' ||
    !Number.isFinite(Number(monthlySalary)) ||
    Number(monthlySalary) < 0
  ) {
    return res.status(400).json({ error: 'Enter a valid Monthly Salary.' });
  }
  if (typeof jobTitle !== 'string' || !jobTitle.trim()) {
    return res.status(400).json({ error: 'Job Title / Position is required.' });
  }
  if (typeof department !== 'string' || !department.trim()) {
    return res.status(400).json({ error: 'Department is required.' });
  }
  res.set('Cache-Control', 'no-store');
  const normalizedEmployeeId = normalizeEmployeeId(employeeId);
  const staff = db.prepare(`
    SELECT employee_id, user_id, full_name, gender, phone_number, monthly_salary,
      job_title, department, field_of_study, staff_type, status
    FROM university_staff
    WHERE lower(trim(employee_id)) = ?
    LIMIT 1
  `).get(normalizedEmployeeId);
  if (!staff) {
    return res.json({
      eligible: false,
      error: 'Employee ID was not found in the university staff database.',
    });
  }
  if (String(staff.status).trim().toLocaleLowerCase() !== 'active') {
    return res.json({ eligible: false, error: 'The university staff record is not active.' });
  }
  if (normalizeGender(staff.gender) !== normalizeGender(gender)) {
    return res.json({ eligible: false, error: 'Gender does not match the university staff record.' });
  }
  if (normalizePhone(staff.phone_number) !== normalizePhone(phone)) {
    return res.json({ eligible: false, error: 'Phone Number does not match the university staff record.' });
  }
  const mismatchedFields = getStaffRecordMismatches(staff, {
    fullName,
    monthlySalary,
    jobTitle,
    department,
  });
  if (mismatchedFields.length) {
    return res.json({
      eligible: false,
      error: `The following fields do not match the official staff record: ${mismatchedFields.join(', ')}.`,
      mismatched_fields: mismatchedFields,
    });
  }
  const existing = findExistingMembershipOrAccount(employeeId, staff.user_id);
  if (existing === 'membership') {
    return res.json({
      eligible: false,
      error: 'A membership request or membership record already exists for this employee ID.',
    });
  }
  if (existing === 'account') {
    return res.json({
      eligible: false,
      error: 'A staff account is already linked to this employee ID. Contact the SACCO Admin.',
    });
  }
  const usernameConflict = findUsernameConflict(username);
  if (usernameConflict) {
    return res.json({
      eligible: false,
      error: usernameConflict.is_pending_application
        ? 'That username is reserved by a pending membership application. Choose another username.'
        : 'That username is already taken. Choose another username.',
    });
  }
  return res.json({
    eligible: true,
    monthly_salary: Number(staff.monthly_salary),
  });
});

router.get(
  '/admin-queue',
  authenticateToken,
  authorizeRoles('chairperson'),
  (req, res) => {
    const applications = db.prepare(`
      SELECT m.id, m.member_code, m.employee_id, m.full_name, m.gender, m.phone,
        m.monthly_salary AS submitted_monthly_salary, m.department, m.job_title,
        m.joined_at, s.phone_number AS verified_phone_number,
        s.monthly_salary AS verified_monthly_salary, s.status AS staff_status
      FROM members m
      LEFT JOIN university_staff s
        ON lower(trim(s.employee_id)) = lower(trim(m.employee_id))
      WHERE m.status = 'pending'
      ORDER BY m.joined_at ASC, m.id ASC
    `).all();
    res.set('Cache-Control', 'no-store');
    return res.json(applications.map((application) => ({
      ...application,
      approval_eligible: Boolean(
        findActiveStaffForApproval(
          application.employee_id,
          application.full_name,
          application.gender,
          application.phone,
          application.submitted_monthly_salary,
          application.job_title,
          application.department
        )
      ),
    })));
  }
);

router.get(
  '/chairperson-queue/count',
  authenticateToken,
  authorizeRoles('chairperson'),
  (req, res) => {
    const count = db.prepare(`
      SELECT COUNT(*) AS count FROM members WHERE status = 'pending'
    `).get().count;
    res.set('Cache-Control', 'no-store');
    return res.json({ count: Number(count) });
  }
);

router.get(
  '/chairperson-queue',
  authenticateToken,
  authorizeRoles('chairperson'),
  (req, res) => {
    res.set('Cache-Control', 'no-store');
    return res.json(getPendingMembershipApplications());
  }
);

router.get(
  '/share-commitments',
  authenticateToken,
  authorizeRoles('member', 'chairperson', 'finance', 'admin'),
  (req, res) => {
    let memberId;
    let currentCommitment = null;
    if (req.user.role === 'member') {
      const member = db.prepare(`
        SELECT id, requested_share_count, requested_share_amount
        FROM members
        WHERE user_id = ?
      `).get(req.user.id);
      if (!member) return res.status(404).json({ error: 'Your member record could not be found.' });
      memberId = member.id;
      currentCommitment = {
        share_count: member.requested_share_count,
        share_value: member.requested_share_amount,
      };
    }

    const requests = db.prepare(`
      SELECT id, member_id, member_code_snapshot, member_name_snapshot,
             requester_name_snapshot, previous_share_count, previous_share_amount,
             requested_share_count, requested_share_amount, direction, reason, status,
             requested_at, decision_note, chairperson_name_snapshot, decided_at,
             applied_by_name_snapshot, applied_at
      FROM share_commitment_requests
      WHERE (? IS NULL OR member_id = ?)
      ORDER BY id DESC
    `).all(memberId ?? null, memberId ?? null);
    res.set('Cache-Control', 'no-store');
    res.json({ current_commitment: currentCommitment, requests });
  }
);

router.post(
  '/share-commitments',
  authenticateToken,
  authorizeRoles('member'),
  (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const { requested_share_count, reason } = body;
    const shareCount = Number(requested_share_count);
    if (
      !['number', 'string'].includes(typeof requested_share_count) ||
      String(requested_share_count).trim() === '' ||
      !Number.isSafeInteger(shareCount) ||
      shareCount < 0 ||
      shareCount > 1000000
    ) {
      return res.status(400).json({ error: 'Enter a whole number of shares between 0 and 1,000,000.' });
    }
    if (
      typeof reason !== 'string' ||
      !reason.trim() ||
      reason.trim().length > 1000 ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(reason)
    ) {
      return res.status(400).json({ error: 'Provide a reason of 1,000 characters or fewer.' });
    }

    let requestId;
    db.exec('BEGIN IMMEDIATE');
    try {
      const member = db.prepare(`
        SELECT id, member_code, full_name, status, requested_share_count, requested_share_amount
        FROM members
        WHERE user_id = ?
      `).get(req.user.id);
      if (!member) {
        db.exec('ROLLBACK');
        return res.status(404).json({ error: 'Your member record could not be found.' });
      }
      if (member.status !== 'active') {
        db.exec('ROLLBACK');
        return res.status(403).json({ error: 'Only active members may request commitment changes.' });
      }
      const openRequest = db.prepare(`
        SELECT id FROM share_commitment_requests
        WHERE member_id = ? AND status IN ('pending', 'approved')
      `).get(member.id);
      if (openRequest) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'A commitment change is already awaiting approval or processing.' });
      }

      const previousShareCount = Number(member.requested_share_count);
      const previousShareAmount = Number(member.requested_share_amount);
      if (shareCount === previousShareCount) {
        db.exec('ROLLBACK');
        return res.status(400).json({ error: 'The requested commitment must differ from the current commitment.' });
      }
      const requestedShareAmount = Number((shareCount * SHARE_PRICE).toFixed(2));
      const result = db.prepare(`
        INSERT INTO share_commitment_requests (
          member_id, member_code_snapshot, member_name_snapshot, requested_by,
          requester_name_snapshot, previous_share_count, previous_share_amount,
          requested_share_count, requested_share_amount, direction, reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        member.id,
        member.member_code,
        member.full_name,
        req.user.id,
        req.user.full_name,
        previousShareCount,
        previousShareAmount,
        shareCount,
        requestedShareAmount,
        shareCount > previousShareCount ? 'increase' : 'decrease',
        reason.trim()
      );
      requestId = Number(result.lastInsertRowid);
      logAudit(
        req.user.id,
        'SHARE_COMMITMENT_REQUEST',
        'share_commitment_requests',
        requestId,
        `${member.member_code}: ${previousShareCount} to ${shareCount} shares; ${reason.trim()}`
      );
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: error.message || 'Failed to submit commitment change request.' });
    }

    res.status(201).json({ id: requestId, status: 'pending' });
  }
);

router.post(
  '/share-commitments/:id/decision',
  authenticateToken,
  authorizeRoles('chairperson'),
  (req, res) => {
    const requestId = Number(req.params.id);
    const { decision, decision_note } = req.body || {};
    const note = typeof decision_note === 'string' ? decision_note.trim() : '';
    if (!Number.isSafeInteger(requestId) || requestId <= 0) {
      return res.status(400).json({ error: 'A valid commitment request ID is required.' });
    }
    if (!['approve', 'reject'].includes(decision)) {
      return res.status(400).json({ error: 'Choose approve or reject.' });
    }
    if (decision === 'reject' && (!note || note.length > 1000)) {
      return res.status(400).json({ error: 'A rejection reason of 1,000 characters or fewer is required.' });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      const request = db.prepare(`
        SELECT id, member_id, member_code_snapshot,
               previous_share_count, previous_share_amount,
               requested_share_count, requested_share_amount, reason
        FROM share_commitment_requests
        WHERE id = ? AND status = 'pending'
      `).get(requestId);
      if (!request) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'This request is no longer awaiting Chairperson review.' });
      }
      let status = 'rejected';
      if (decision === 'approve') {
        const member = db.prepare(`
          SELECT status, requested_share_count, requested_share_amount
          FROM members WHERE id = ?
        `).get(request.member_id);
        if (!member || member.status !== 'active') {
          db.exec('ROLLBACK');
          return res.status(409).json({ error: 'The member is no longer active; the commitment was not changed.' });
        }
        if (
          Number(member.requested_share_count) !== Number(request.previous_share_count) ||
          Number(member.requested_share_amount) !== Number(request.previous_share_amount)
        ) {
          db.exec('ROLLBACK');
          return res.status(409).json({ error: 'The current commitment no longer matches this request.' });
        }
        const updateResult = db.prepare(`
          UPDATE members
          SET requested_share_count = ?, requested_share_amount = ?
          WHERE id = ? AND requested_share_count = ? AND requested_share_amount = ?
        `).run(
          request.requested_share_count,
          request.requested_share_amount,
          request.member_id,
          request.previous_share_count,
          request.previous_share_amount
        );
        if (updateResult.changes !== 1) {
          db.exec('ROLLBACK');
          return res.status(409).json({ error: 'The member commitment changed before this approval could be applied.' });
        }
        status = 'completed';
      }
      db.prepare(`
        UPDATE share_commitment_requests
        SET status = ?, decision_note = ?, decision_by = ?,
            chairperson_name_snapshot = ?, decided_at = CURRENT_TIMESTAMP,
            applied_by = CASE WHEN ? = 'completed' THEN ? ELSE applied_by END,
            applied_by_name_snapshot = CASE WHEN ? = 'completed' THEN ? ELSE applied_by_name_snapshot END,
            applied_at = CASE WHEN ? = 'completed' THEN CURRENT_TIMESTAMP ELSE applied_at END
        WHERE id = ? AND status = 'pending'
      `).run(
        status,
        note || null,
        req.user.id,
        req.user.full_name,
        status,
        req.user.id,
        status,
        req.user.full_name,
        status,
        requestId
      );
      logAudit(
        req.user.id,
        decision === 'approve' ? 'SHARE_COMMITMENT_APPROVE' : 'SHARE_COMMITMENT_REJECT',
        'share_commitment_requests',
        requestId,
        `${request.member_code_snapshot}: ${request.previous_share_count} to ${request.requested_share_count} shares; ${note || request.reason}`
      );
      db.exec('COMMIT');
      res.json({ id: requestId, status });
    } catch (error) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: error.message || 'Failed to record Chairperson decision.' });
    }
  }
);

router.post(
  '/share-commitments/:id/apply',
  authenticateToken,
  authorizeRoles('finance', 'admin'),
  (req, res) => {
    const requestId = Number(req.params.id);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const { requested_share_count, requested_share_amount } = body;
    if (!Number.isSafeInteger(requestId) || requestId <= 0) {
      return res.status(400).json({ error: 'A valid commitment request ID is required.' });
    }
    const shareCount = Number(requested_share_count);
    const shareAmount = Number(requested_share_amount);
    if (
      !['number', 'string'].includes(typeof requested_share_count) ||
      String(requested_share_count).trim() === '' ||
      !Number.isSafeInteger(shareCount) ||
      shareCount < 0 ||
      shareCount > 1000000 ||
      !['number', 'string'].includes(typeof requested_share_amount) ||
      String(requested_share_amount).trim() === '' ||
      !Number.isFinite(shareAmount) ||
      shareAmount < 0 ||
      Number(shareAmount.toFixed(2)) !== shareAmount
    ) {
      return res.status(400).json({ error: 'Enter a valid committed share count and value.' });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      const request = db.prepare(`
        SELECT * FROM share_commitment_requests
        WHERE id = ? AND status = 'approved'
      `).get(requestId);
      if (!request) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'Only Chairperson-approved requests may be applied.' });
      }
      if (
        shareCount !== Number(request.requested_share_count) ||
        shareAmount !== Number(request.requested_share_amount)
      ) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'The committed value must exactly match the Chairperson-approved request.' });
      }
      if (!request.member_id) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'The member record no longer exists.' });
      }
      const member = db.prepare(`
        SELECT status, requested_share_count, requested_share_amount
        FROM members WHERE id = ?
      `).get(request.member_id);
      if (!member || member.status !== 'active') {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'The member is no longer active; the commitment was not changed.' });
      }
      if (
        Number(member.requested_share_count) !== Number(request.previous_share_count) ||
        Number(member.requested_share_amount) !== Number(request.previous_share_amount)
      ) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'The current commitment no longer matches this approved request.' });
      }

      const updateResult = db.prepare(`
        UPDATE members
        SET requested_share_count = ?, requested_share_amount = ?
        WHERE id = ? AND requested_share_count = ? AND requested_share_amount = ?
      `).run(
        request.requested_share_count,
        shareAmount,
        request.member_id,
        request.previous_share_count,
        request.previous_share_amount
      );
      if (updateResult.changes !== 1) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'The member commitment changed before this update could be applied.' });
      }
      db.prepare(`
        UPDATE share_commitment_requests
        SET status = 'completed', applied_by = ?,
            applied_by_name_snapshot = ?, applied_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'approved'
      `).run(req.user.id, req.user.full_name, requestId);
      logAudit(
        req.user.id,
        'SHARE_COMMITMENT_APPLY',
        'share_commitment_requests',
        requestId,
        `${request.member_code_snapshot}: ${request.previous_share_count} to ${request.requested_share_count} shares; approved by ${request.chairperson_name_snapshot}; requested because: ${request.reason}`
      );
      db.exec('COMMIT');
      res.json({ id: requestId, status: 'completed' });
    } catch (error) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: error.message || 'Failed to apply approved commitment change.' });
    }
  }
);

router.post('/apply', (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const {
    full_name,
    employee_id,
    gender,
    interest_preference,
    job_title,
    department,
    zone,
    woreda,
    kebele,
    house_no,
    phone,
    username,
    password,
    monthly_saving_mode,
    monthly_regular_saving,
    monthly_salary,
    monthly_saving_percentage,
    requested_share_count,
    requested_share_amount,
    beneficiary_name,
    beneficiary_relation,
    id_card_photo,
    back_id_photo,
    selfie_photo,
    registration_fee,
  } = body;

  const requiredValues = [
    full_name,
    employee_id,
    gender,
    interest_preference,
    job_title,
    department,
    zone,
    woreda,
    kebele,
    house_no,
    phone,
    username,
    beneficiary_name,
    beneficiary_relation,
  ];
  if (
    requiredValues.some((value) => typeof value !== 'string' || !value.trim()) ||
    typeof password !== 'string' ||
    !password.trim()
  ) {
    return res.status(400).json({
      error: 'Complete all required staff, gender, interest preference, address, beneficiary, username, and password fields.',
    });
  }
  const normalizedGender = normalizeGender(gender);
  if (!normalizedGender) {
    return res.status(400).json({ error: 'Choose Male or Female for gender.' });
  }
  const applicationGender = normalizedGender === 'male' ? 'Male' : 'Female';
  if (!['conventional', 'interest_free'].includes(interest_preference)) {
    return res.status(400).json({ error: 'Choose Conventional (With Interest) or Interest-Free.' });
  }
  const employeeIdError = validateTextField(employee_id.trim(), 'Employee ID', 64);
  if (employeeIdError) return res.status(400).json({ error: employeeIdError });
  const applicationTextError = validateTextFields([
    ['Full Name', full_name],
    ['Job Title / Position', job_title],
    ['Department', department],
    ['Zone', zone],
    ['Woreda', woreda],
    ['Kebele', kebele],
    ['House No.', house_no],
    ['Phone Number', phone],
    ['Username', username],
    ['Beneficiary Name', beneficiary_name],
    ['Beneficiary Relation', beneficiary_relation],
  ]);
  if (applicationTextError) return res.status(400).json({ error: applicationTextError });
  if (!isValidMauPhone(phone)) {
    return res.status(400).json({ error: 'Enter a valid Ethiopian mobile phone number, such as 0912345678 or +251912345678.' });
  }
  const verifiedStaff = findActiveUniversityStaff({
    employeeId: employee_id,
    fullName: full_name,
    gender,
    phone,
  });
  if (!verifiedStaff) {
    const staffRecord = db.prepare(`
      SELECT status FROM university_staff
      WHERE lower(trim(employee_id)) = ?
      LIMIT 1
    `).get(normalizeEmployeeId(employee_id));
    return res.status(403).json({
      error: staffRecord
        ? 'This Employee ID does not have an active official university staff record.'
        : 'Employee ID was not found in the official University Staff Database.',
    });
  }

  if (!['amount', 'percentage'].includes(monthly_saving_mode)) {
    return res.status(400).json({ error: 'Choose a monthly saving amount or salary percentage.' });
  }
  const minSalary = getSetting('min_monthly_salary');
  if (!Number.isFinite(minSalary) || minSalary < 0) {
    return res.status(500).json({ error: 'The minimum monthly salary setting is invalid.' });
  }
  const submittedSalary = Number(monthly_salary);
  if (
    !['number', 'string'].includes(typeof monthly_salary) ||
    !Number.isFinite(submittedSalary) ||
    submittedSalary < 0 ||
    submittedSalary > 1000000000
  ) {
    return res.status(400).json({
      error: 'Enter a valid non-negative monthly salary.',
    });
  }
  const mismatchedFields = getStaffRecordMismatches(verifiedStaff, {
    fullName: full_name,
    gender,
    phone,
    monthlySalary: submittedSalary,
    jobTitle: job_title,
    department,
  });
  if (mismatchedFields.length) {
    return res.status(409).json({
      error: `The following fields do not match the official staff record: ${mismatchedFields.join(', ')}.`,
      mismatched_fields: mismatchedFields,
    });
  }
  const salary = Number(verifiedStaff.monthly_salary);
  if (salary < minSalary) {
    return res.status(400).json({
      error: `Verified monthly salary must be at least ${minSalary} ETB.`,
    });
  }
  let monthlyRegularSaving;
  let monthlySavingPercentage = null;
  if (monthly_saving_mode === 'percentage') {
    monthlySavingPercentage = Number(monthly_saving_percentage);
    if (
      !['number', 'string'].includes(typeof monthly_saving_percentage) ||
      !Number.isFinite(monthlySavingPercentage) ||
      monthlySavingPercentage <= 0 ||
      monthlySavingPercentage > 100
    ) {
      return res.status(400).json({ error: 'Monthly saving percentage must be greater than 0 and no more than 100.' });
    }
    monthlyRegularSaving = Number((salary * monthlySavingPercentage / 100).toFixed(2));
  } else {
    monthlyRegularSaving = Number(monthly_regular_saving);
    if (
      !['number', 'string'].includes(typeof monthly_regular_saving) ||
      !Number.isFinite(monthlyRegularSaving) ||
      monthlyRegularSaving <= 0 ||
      monthlyRegularSaving > 1000000000
    ) {
      return res.status(400).json({ error: 'Monthly regular saving amount must be greater than 0 ETB.' });
    }
  }
  if (!Number.isFinite(monthlyRegularSaving) || monthlyRegularSaving <= 0) {
    return res.status(400).json({ error: 'The monthly saving commitment must result in a positive ETB amount.' });
  }

  const shareCount = Number(requested_share_count);
  if (
    !['number', 'string'].includes(typeof requested_share_count) ||
    !Number.isSafeInteger(shareCount) ||
    shareCount <= 0 ||
    shareCount > 1000000
  ) {
    return res.status(400).json({ error: 'Enter a valid positive number of shares.' });
  }
  const shareUnitPrice = getShareUnitPrice();
  const calculatedShareAmount = Number((shareCount * shareUnitPrice).toFixed(2));
  const submittedShareAmount = Number(requested_share_amount);
  if (
    !['number', 'string'].includes(typeof requested_share_amount) ||
    !Number.isFinite(submittedShareAmount) ||
    submittedShareAmount <= 0
  ) {
    return res.status(400).json({ error: 'The share amount is required.' });
  }
  if (Number(submittedShareAmount.toFixed(2)) !== calculatedShareAmount) {
    return res.status(400).json({
      error: `Share amount must equal ${shareUnitPrice} ETB per share.`,
    });
  }
  if (
    !parseValidatedImageDataUrl(id_card_photo) ||
    !parseValidatedImageDataUrl(back_id_photo) ||
    !parseValidatedImageDataUrl(selfie_photo)
  ) {
    return res.status(400).json({
      error: 'Front and back ID card photos and a live selfie must be valid JPEG, PNG, or WebP images no larger than 5 MB each.',
    });
  }

  const registrationFee = getSetting('registration_fee');
  if (!Number.isFinite(registrationFee) || registrationFee < 0) {
    return res.status(500).json({ error: 'The registration fee setting is invalid.' });
  }
  const agreedRegistrationFee = Number(registration_fee);
  if (
    registration_fee == null ||
    String(registration_fee).trim() === '' ||
    !Number.isFinite(agreedRegistrationFee) ||
    agreedRegistrationFee < 0
  ) {
    return res.status(400).json({ error: 'The current registration fee agreement is required.' });
  }
  if (agreedRegistrationFee !== registrationFee) {
    return res.status(409).json({
      error: 'The registration fee changed while completing your application. Close and reopen the form to review and agree to the current fee.',
    });
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const cleanUsername = username.trim();
    const submittedEmployeeId = employee_id.trim();
    const currentVerifiedStaff = findActiveUniversityStaff({
      employeeId: submittedEmployeeId,
      fullName: full_name,
      gender,
      phone,
    });
    if (!currentVerifiedStaff) {
      db.exec('ROLLBACK');
      const currentStaffRecord = db.prepare(`
        SELECT status FROM university_staff
        WHERE lower(trim(employee_id)) = ?
        LIMIT 1
      `).get(normalizeEmployeeId(submittedEmployeeId));
      return res.status(403).json({
        error: currentStaffRecord
          ? 'This Employee ID no longer has an active official university staff record.'
          : 'Employee ID was not found in the official University Staff Database.',
      });
    }
    const cleanEmployeeId = currentVerifiedStaff.employee_id.trim();
    const changedOfficialFields = getStaffRecordMismatches(currentVerifiedStaff, {
      fullName: full_name,
      gender,
      phone,
      monthlySalary: submittedSalary,
      jobTitle: job_title,
      department,
    });
    if (changedOfficialFields.length) {
      db.exec('ROLLBACK');
      return res.status(409).json({
        error: `The following fields no longer match the official staff record: ${changedOfficialFields.join(', ')}. Review your staff details and submit again.`,
        mismatched_fields: changedOfficialFields,
      });
    }
    const existing = findExistingMembershipOrAccount(
      cleanEmployeeId,
      currentVerifiedStaff.user_id
    );
    if (existing === 'membership') {
      db.exec('ROLLBACK');
      return res.status(409).json({
        error: 'A membership request or membership record already exists for this employee ID.',
      });
    }
    if (existing === 'account') {
      db.exec('ROLLBACK');
      return res.status(409).json({
        error: 'A staff account is already linked to this employee ID. Contact the SACCO Admin.',
      });
    }

    const usernameConflict = findUsernameConflict(cleanUsername);
    if (usernameConflict) {
      db.exec('ROLLBACK');
      return res.status(409).json({
        error: usernameConflict.is_pending_application
          ? 'That username is reserved by a pending membership application. Choose another username.'
          : 'That username is already taken. Choose another username.',
      });
    }

    const memberCode = nextMemberCode();
    db.prepare(`
      INSERT INTO members (
        employee_id, member_code, full_name, gender, interest_preference, job_title, department,
        phone, zone, woreda, kebele, house_no, monthly_salary, monthly_regular_saving,
        monthly_saving_percentage, registration_fee, requested_share_count, requested_share_amount,
        beneficiary_name, beneficiary_relation, status, id_card_photo, back_id_photo, selfie_photo,
        application_username, application_password_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)
    `).run(
      cleanEmployeeId,
      memberCode,
      full_name.trim(),
      applicationGender,
      interest_preference,
      job_title.trim(),
      department.trim(),
      formatPhoneNumber(currentVerifiedStaff.phone_number),
      zone.trim(),
      woreda.trim(),
      kebele.trim(),
      house_no.trim(),
      salary,
      monthlyRegularSaving,
      monthlySavingPercentage,
      registrationFee,
      shareCount,
      calculatedShareAmount,
      beneficiary_name.trim(),
      beneficiary_relation.trim(),
      id_card_photo,
      back_id_photo,
      selfie_photo,
      cleanUsername,
      bcrypt.hashSync(password, 10)
    );

    db.exec('COMMIT');
    res.status(201).json({
      message: 'Your MAU SACCO membership application was submitted successfully. Your user account will be created after Chairperson approval.',
      member_code: memberCode,
      employee_id: cleanEmployeeId,
      status: 'pending',
    });
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch (rollbackError) {
      return res.status(500).json({
        error: `Application could not be saved, and the database rollback failed: ${rollbackError.message}`,
      });
    }

    const duplicateUsername = error.code === 'ERR_SQLITE_ERROR' &&
      error.message.startsWith('UNIQUE constraint failed: users.username');
    const duplicateEmployee = error.code === 'ERR_SQLITE_ERROR' &&
      error.message.includes('idx_members_employee_id_unique');
    res.status(duplicateUsername || duplicateEmployee ? 409 : 500).json({
      error: duplicateUsername
        ? 'Username already exists.'
        : duplicateEmployee
          ? 'A membership record already exists for this employee ID.'
          : error.message,
    });
  }
});

router.get('/application-status', (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!query) return res.status(400).json({ error: 'Enter your employee ID, phone number, or member code.' });

  const application = db.prepare(`
    SELECT m.member_code, m.full_name, m.employee_id, m.department, m.status,
           m.rejection_reason, m.joined_at, COALESCE(u.username, m.application_username) AS username
    FROM members m
    LEFT JOIN users u ON u.id = m.user_id
    WHERE lower(trim(m.employee_id)) = ?
       OR m.phone = ?
       OR m.phone = ?
       OR m.member_code = ? COLLATE NOCASE
    ORDER BY m.id DESC
    LIMIT 1
  `).get(normalizeEmployeeId(query), query, formatPhoneNumber(query), query);
  if (!application) return res.status(404).json({ error: 'No membership application was found for that information.' });
  res.json(application);
});

router.get('/:id/warnings', authenticateToken, authorizeRoles('member'), (req, res) => {
  const memberId = Number(req.params.id);
  if (!Number.isSafeInteger(memberId) || memberId <= 0) {
    return res.status(400).json({ error: 'A valid member ID is required.' });
  }

  const member = db.prepare('SELECT id, user_id FROM members WHERE id = ?').get(memberId);
  if (!member) return res.status(404).json({ error: 'Member not found.' });
  if (member.user_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only view warnings for your own membership.' });
  }

  const warnings = db.prepare(`
    SELECT w.id, w.warning_number, w.reason, w.notes, w.issued_at,
           u.full_name AS issued_by_name
    FROM warnings w
    LEFT JOIN users u ON u.id = w.issued_by
    WHERE w.member_id = ?
    ORDER BY w.warning_number DESC, w.issued_at DESC, w.id DESC
  `).all(memberId);

  res.set('Cache-Control', 'no-store');
  res.json(warnings);
});

router.get('/:id/exit-preview', authenticateToken, authorizeRoles('chairperson'), (req, res) => {
  const memberId = Number(req.params.id);
  if (!Number.isSafeInteger(memberId) || memberId <= 0) {
    return res.status(400).json({ error: 'A valid member ID is required.' });
  }

  const member = db.prepare(`
    SELECT id, member_code, full_name, status, warning_count, registration_fee,
           regular_saving_balance, non_regular_saving_balance, share_count, share_balance
    FROM members
    WHERE id = ?
  `).get(memberId);
  if (!member) return res.status(404).json({ error: 'Member not found.' });
  if (member.status === 'resigned') {
    return res.status(400).json({ error: 'Member account is already settled and closed.' });
  }

  const loanDebt = Number(db.prepare(`
    SELECT COALESCE(SUM(remaining_balance), 0) AS balance
    FROM loans
    WHERE member_id = ? AND status IN ('approved', 'disbursed')
  `).get(memberId).balance || 0);
  const warnings = db.prepare(`
    SELECT w.warning_number, w.reason, w.notes, w.issued_at,
           u.full_name AS issued_by_name
    FROM warnings w
    LEFT JOIN users u ON u.id = w.issued_by
    WHERE w.member_id = ?
    ORDER BY w.warning_number ASC, w.issued_at ASC, w.id ASC
  `).all(memberId);
  const warningCount = Math.max(
    Number(member.warning_count) || 0,
    ...warnings.map((warning) => Number(warning.warning_number) || 0)
  );
  const regularSavings = Number(member.regular_saving_balance || 0);
  const nonRegularSavings = Number(member.non_regular_saving_balance || 0);
  const shareBalance = Number(member.share_balance || 0);
  const grossCapital = Number((regularSavings + nonRegularSavings + shareBalance).toFixed(2));
  const netPayout = Number((grossCapital - loanDebt).toFixed(2));

  res.set('Cache-Control', 'no-store');
  return res.json({
    member: {
      id: member.id,
      member_code: member.member_code,
      full_name: member.full_name,
      status: member.status,
      warning_count: warningCount,
    },
    regular_savings: regularSavings,
    non_regular_savings: nonRegularSavings,
    share_count: Number(member.share_count || 0),
    share_balance: shareBalance,
    active_loan_balance: loanDebt,
    registration_fee_retained: Number(member.registration_fee || 0),
    gross_capital: grossCapital,
    net_payout: netPayout,
    can_settle: netPayout >= 0,
    warning_history: warnings,
  });
});

router.get('/:id', authenticateToken, authorizeRoles('chairperson', 'accountant', 'finance'), (req, res) => {
  const memberId = Number(req.params.id);
  if (!Number.isSafeInteger(memberId) || memberId <= 0) {
    return res.status(400).json({ error: 'A valid member ID is required.' });
  }
  const memberRecord = db.prepare(`
    SELECT m.*, u.username
    FROM members m
    LEFT JOIN users u ON u.id = m.user_id
    WHERE m.id = ?
  `).get(memberId);
  if (!memberRecord) return res.status(404).json({ error: 'Member not found.' });
  const member = { ...memberRecord };
  delete member.application_password_hash;
  const applicationUsername = member.application_username;
  delete member.application_username;
  res.json({ ...member, username: member.username || applicationUsername || null });
});

// List members
router.get(
  '/',
  authenticateToken,
  authorizeRoles('admin', 'chairperson', 'accountant', 'finance', 'loan_committee', 'auditor'),
  (req, res) => {
    const pendingFilter = req.user.role === 'admin' ? '' : "WHERE m.status != 'pending'";
    const members = db.prepare(`
      SELECT m.id, m.user_id, m.ledger_no, m.employee_id, m.member_code, m.full_name,
             m.gender, m.marital_status, m.job_title, m.department, m.staff_category,
             m.employment_type, m.phone, m.office_phone, m.email, m.zone, m.woreda,
             m.town, m.kebele, m.house_no, m.monthly_salary, m.annual_income_estimate,
             m.monthly_regular_saving, m.monthly_saving_percentage, m.monthly_saving_type, m.interest_preference,
             m.registration_fee, m.bank_account,
             m.requested_share_count, m.requested_share_amount,
             m.beneficiary_name, m.beneficiary_relation, m.regular_saving_balance,
             m.non_regular_saving_balance, m.share_count, m.share_balance,
             m.warning_count, m.status, m.approved_by, m.joined_at, m.terminated_at,
             u.username
      FROM members m
      LEFT JOIN users u ON u.id = m.user_id
      ${pendingFilter}
      ORDER BY m.id DESC
    `).all();
    res.json(members);
  }
);

// Register a new member (Chairperson only)
router.post(
  '/',
  authenticateToken,
  authorizeRoles('chairperson'),
  (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const {
      username,
      password,
      full_name,
      gender,
      interest_preference,
      phone,
      employee_id,
      job_title,
      department,
      zone,
      woreda,
      kebele,
      house_no,
      monthly_saving_mode,
      monthly_regular_saving,
      monthly_salary,
      monthly_saving_percentage,
      requested_share_count,
      requested_share_amount,
      registration_fee,
      beneficiary_name,
      beneficiary_relation,
      start_date,
      auto_approve,
    } = body;

    const requiredTextFields = [
      full_name,
      employee_id,
      job_title,
      department,
      zone,
      woreda,
      kebele,
      house_no,
      phone,
      username,
      beneficiary_name,
      beneficiary_relation,
    ];
    if (
      requiredTextFields.some((value) => typeof value !== 'string' || !value.trim()) ||
      typeof password !== 'string' ||
      !password.trim()
    ) {
      return res.status(400).json({ error: 'Complete all required staff, address, account, and beneficiary fields.' });
    }
    const employeeIdError = validateTextField(employee_id.trim(), 'Employee ID', 64);
    if (employeeIdError) return res.status(400).json({ error: employeeIdError });
    const applicationTextError = validateTextFields([
      ['Full Name', full_name],
      ['Job Title / Position', job_title],
      ['Department', department],
      ['Zone', zone],
      ['Woreda', woreda],
      ['Kebele', kebele],
      ['House No.', house_no],
      ['Phone Number', phone],
      ['Username', username],
      ['Beneficiary Name', beneficiary_name],
      ['Beneficiary Relation', beneficiary_relation],
    ]);
    if (applicationTextError) return res.status(400).json({ error: applicationTextError });
    if (!isValidMauPhone(phone)) {
      return res.status(400).json({ error: 'Enter a valid Ethiopian mobile phone number.' });
    }
    if (!['Male', 'Female'].includes(gender)) {
      return res.status(400).json({ error: 'Gender must be Male or Female.' });
    }
    if (!['conventional', 'interest_free'].includes(interest_preference)) {
      return res.status(400).json({ error: 'Interest preference must be conventional or interest_free.' });
    }

    if (!['amount', 'percentage'].includes(monthly_saving_mode)) {
      return res.status(400).json({ error: 'Choose a monthly saving amount or salary percentage.' });
    }
    const minSalary = getSetting('min_monthly_salary');
    if (!Number.isFinite(minSalary) || minSalary < 0) {
      return res.status(500).json({ error: 'The minimum monthly salary setting is invalid.' });
    }
    const salary = Number(monthly_salary);
    if (
      !['number', 'string'].includes(typeof monthly_salary) ||
      !Number.isFinite(salary) ||
      salary < minSalary ||
      salary > 1000000000
    ) {
      return res.status(400).json({ error: `Monthly salary must be at least ${minSalary} ETB.` });
    }
    const verifiedStaff = findActiveUniversityStaff({ employeeId: employee_id });
    if (!verifiedStaff) {
      const staffRecord = db.prepare(`
        SELECT status FROM university_staff
        WHERE lower(trim(employee_id)) = ?
        LIMIT 1
      `).get(normalizeEmployeeId(employee_id));
      return res.status(403).json({
        error: staffRecord
          ? 'This Employee ID does not have an active official university staff record.'
          : 'Employee ID was not found in the official University Staff Database.',
      });
    }
    const mismatchedFields = getStaffRecordMismatches(verifiedStaff, {
      fullName: full_name,
      gender,
      phone,
      monthlySalary: salary,
      jobTitle: job_title,
      department,
    });
    if (mismatchedFields.length) {
      return res.status(409).json({
        error: `The following fields do not match the official staff record: ${mismatchedFields.join(', ')}.`,
        mismatched_fields: mismatchedFields,
      });
    }
    let monthlyRegularSaving;
    let monthlySavingPercentage = null;
    if (monthly_saving_mode === 'percentage') {
      monthlySavingPercentage = Number(monthly_saving_percentage);
      if (
        !['number', 'string'].includes(typeof monthly_saving_percentage) ||
        !Number.isFinite(monthlySavingPercentage) ||
        monthlySavingPercentage <= 0 ||
        monthlySavingPercentage > 100
      ) {
        return res.status(400).json({ error: 'Monthly saving percentage must be greater than 0 and no more than 100.' });
      }
      monthlyRegularSaving = Number((salary * monthlySavingPercentage / 100).toFixed(2));
    } else {
      monthlyRegularSaving = Number(monthly_regular_saving);
      if (
        !['number', 'string'].includes(typeof monthly_regular_saving) ||
        !Number.isFinite(monthlyRegularSaving) ||
        monthlyRegularSaving <= 0 ||
        monthlyRegularSaving > 1000000000
      ) {
        return res.status(400).json({ error: 'Monthly regular saving amount must be greater than 0 ETB.' });
      }
    }
    if (!Number.isFinite(monthlyRegularSaving) || monthlyRegularSaving <= 0 || monthlyRegularSaving > 1000000000) {
      return res.status(400).json({ error: 'The monthly saving commitment must result in a positive ETB amount.' });
    }

    const shareCount = Number(requested_share_count);
    if (
      !['number', 'string'].includes(typeof requested_share_count) ||
      !Number.isSafeInteger(shareCount) ||
      shareCount <= 0 ||
      shareCount > 1000000
    ) {
      return res.status(400).json({ error: 'Enter a valid positive number of shares.' });
    }
    const shareUnitPrice = getShareUnitPrice();
    const shareAmount = Number((shareCount * shareUnitPrice).toFixed(2));
    const submittedShareAmount = Number(requested_share_amount);
    if (
      !['number', 'string'].includes(typeof requested_share_amount) ||
      !Number.isFinite(submittedShareAmount) ||
      Number(submittedShareAmount.toFixed(2)) !== shareAmount
    ) {
      return res.status(400).json({ error: `Share amount must equal ${shareUnitPrice} ETB per share.` });
    }

    const regFee = getSetting('registration_fee');
    const agreedRegistrationFee = Number(registration_fee);
    if (!Number.isFinite(regFee) || regFee < 0) {
      return res.status(500).json({ error: 'The registration fee setting is invalid.' });
    }
    if (
      registration_fee == null ||
      String(registration_fee).trim() === '' ||
      !Number.isFinite(agreedRegistrationFee) ||
      agreedRegistrationFee < 0
    ) {
      return res.status(400).json({ error: 'The current registration fee agreement is required.' });
    }
    if (agreedRegistrationFee !== regFee) {
      return res.status(409).json({
        error: 'The registration fee changed. Refresh the form to review and agree to the current fee.',
      });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      const currentVerifiedStaff = findActiveUniversityStaff({ employeeId: employee_id });
      if (!currentVerifiedStaff) {
        db.exec('ROLLBACK');
        return res.status(409).json({
          error: 'The official University Staff Database record could not be re-verified. Refresh staff details and try again.',
        });
      }
      const changedOfficialFields = getStaffRecordMismatches(currentVerifiedStaff, {
        fullName: full_name,
        gender,
        phone,
        monthlySalary: salary,
        jobTitle: job_title,
        department,
      });
      if (changedOfficialFields.length) {
        db.exec('ROLLBACK');
        return res.status(409).json({
          error: `The following fields no longer match the official staff record: ${changedOfficialFields.join(', ')}. Review staff details and submit again.`,
          mismatched_fields: changedOfficialFields,
        });
      }
      const existingUser = db.prepare('SELECT id FROM users WHERE username = ?').get(username.trim());
      if (existingUser) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'Username already exists.' });
      }
      const reservedUsername = db.prepare(`
        SELECT id FROM members
        WHERE status = 'pending' AND lower(trim(application_username)) = lower(trim(?))
        LIMIT 1
      `).get(username.trim());
      if (reservedUsername) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'That username is reserved by a pending membership application.' });
      }

      const memberCode = nextMemberCode();
      const status = auto_approve === true ? 'active' : 'pending';
      const duplicateEmployee = db.prepare(`
        SELECT id FROM members
        WHERE lower(trim(employee_id)) = lower(trim(?))
      `).get(employee_id.trim());
      if (duplicateEmployee) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'A membership record already exists for this employee ID.' });
      }

      const validStartDate = /^\d{4}-\d{2}-\d{2}$/.test(String(start_date || '').trim())
        ? String(start_date).trim()
        : null;
      if (start_date != null && String(start_date).trim() !== '' && !validStartDate) {
        db.exec('ROLLBACK');
        return res.status(400).json({ error: 'Start date must be a valid YYYY-MM-DD date.' });
      }

      const passwordHash = bcrypt.hashSync(password, 10);
      let userId = null;
      if (status === 'active') {
        const userRes = db.prepare(`
          INSERT INTO users (username, password_hash, full_name, role, is_active, status)
          VALUES (?, ?, ?, 'member', ?, ?)
        `).run(username.trim(), passwordHash, full_name.trim(), 1, 'Active');
        userId = Number(userRes.lastInsertRowid);
      }

      const memRes = db.prepare(`
        INSERT INTO members (
          user_id, employee_id, member_code, full_name, gender, interest_preference, job_title, department,
          phone, zone, woreda, kebele, house_no, monthly_salary, monthly_regular_saving,
          monthly_saving_percentage, registration_fee, requested_share_count, requested_share_amount,
          beneficiary_name, beneficiary_relation, status, approved_by, joined_at,
          application_username, application_password_hash
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        userId,
        employee_id.trim(),
        memberCode,
        full_name.trim(),
        gender,
        interest_preference,
        job_title.trim(),
        department.trim(),
        phone.trim(),
        zone.trim(),
        woreda.trim(),
        kebele.trim(),
        house_no.trim(),
        salary,
        monthlyRegularSaving,
        monthlySavingPercentage,
        regFee,
        shareCount,
        shareAmount,
        beneficiary_name.trim(),
        beneficiary_relation.trim(),
        status,
        status === 'active' ? req.user.id : null,
        validStartDate ? `${validStartDate}T00:00:00.000Z` : new Date().toISOString(),
        status === 'pending' ? username.trim() : null,
        status === 'pending' ? passwordHash : null
      );

      const memberId = Number(memRes.lastInsertRowid);

      if (status === 'active') {
        db.prepare(`
          INSERT INTO financial_ledger (
            entry_type, category, amount, description, recorded_by, member_id, affects_treasury
          )
          VALUES ('income', 'registration_fee', ?, ?, ?, ?, 1)
        `).run(regFee, `Registration fee for ${memberCode} (${full_name})`, req.user.id, memberId);
      }

      db.exec('COMMIT');
      logAudit(req.user.id, 'REGISTER_MEMBER', 'members', memberId, `Registered ${memberCode}`);
      res.status(201).json({ id: memberId, member_code: memberCode, status });
    } catch (err) {
      db.exec('ROLLBACK');
      const duplicateEmployee = err.code === 'ERR_SQLITE_ERROR' &&
        err.message.includes('idx_members_employee_id_unique');
      res.status(duplicateEmployee ? 409 : 500).json({
        error: duplicateEmployee
          ? 'A membership record already exists for this employee ID.'
          : err.message,
      });
    }
  }
);

// Update / Edit Member (Chairperson or Accountant)
router.put('/:id', authenticateToken, authorizeRoles('chairperson', 'accountant', 'finance'), (req, res) => {
  const commitmentFields = ['requested_share_count', 'requested_share_amount'];
  if (
    req.body &&
    commitmentFields.some((field) => Object.prototype.hasOwnProperty.call(req.body, field))
  ) {
    return res.status(403).json({
      error: 'Committed shares and value can only be changed through the approved share commitment workflow.',
    });
  }
  const memberId = Number(req.params.id);
  const {
    full_name,
    gender,
    interest_preference,
    ledger_no,
    employee_id,
    phone,
    email,
    department,
    staff_category,
    employment_type,
    monthly_salary,
    monthly_regular_saving,
    bank_account,
    beneficiary_name,
    beneficiary_relation,
    start_date,
  } = req.body;

  const normalizedMemberPhone = formatPhoneNumber(phone);
  if (employee_id != null && typeof employee_id !== 'string') {
    return res.status(400).json({ error: 'Employee ID must be text.' });
  }
  if (!normalizedMemberPhone) {
    return res.status(400).json({ error: 'Enter a valid Ethiopian mobile phone number.' });
  }
  const minSalary = getSetting('min_monthly_salary');
  if (!Number.isFinite(minSalary) || minSalary < 0) {
    return res.status(500).json({ error: 'The minimum monthly salary setting is invalid.' });
  }
  const salary = Number(monthly_salary);
  if (
    !monthly_salary ||
    String(monthly_salary).trim() === '' ||
    !Number.isFinite(salary) ||
    salary < minSalary
  ) {
    return res.status(400).json({
    error: 'Registration denied: Monthly salary must be at least ' + minSalary + ' ETB.',
    });
  }
  if (start_date != null && String(start_date).trim() !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(String(start_date).trim())) {
    return res.status(400).json({ error: 'Start date must be a valid YYYY-MM-DD date.' });
  }
  if ([full_name, phone, department].some(
    (value) => typeof value !== 'string' || !value.trim()
  )) {
    return res.status(400).json({ error: 'Required fields are missing.' });
  }
  if (!['Male', 'Female'].includes(gender)) {
    return res.status(400).json({ error: 'Gender must be Male or Female.' });
  }
  if (!['conventional', 'interest_free'].includes(interest_preference)) {
    return res.status(400).json({ error: 'Interest preference must be conventional or interest_free.' });
  }

  const existingMember = db
    .prepare('SELECT id, user_id, status, share_count, monthly_regular_saving FROM members WHERE id = ?')
    .get(memberId);
  if (!existingMember) return res.status(404).json({ error: 'Member not found.' });
  if (
    req.user.role === 'member' ||
    req.user.role !== 'chairperson' &&
    monthly_salary != null &&
    String(monthly_salary).trim() !== '' &&
    Number(monthly_salary) !== Number(db.prepare('SELECT monthly_salary FROM members WHERE id = ?').get(memberId)?.monthly_salary || 0)
  ) {
    return res.status(403).json({ error: 'Monthly salary changes are restricted exclusively to Chairperson.' });
  }
  if (
    req.user.role === 'accountant' &&
    monthly_regular_saving != null &&
    Number(monthly_regular_saving) !== Number(existingMember.monthly_regular_saving)
  ) {
    return res.status(403).json({ error: 'Monthly payroll saving changes require Chairperson approval.' });
  }
  if (!['active', 'pending'].includes(existingMember.status)) {
    return res.status(400).json({ error: 'Only active or pending members can be edited.' });
  }
  const cleanEmployeeId = employee_id?.trim() || null;
  if (cleanEmployeeId) {
    const duplicateEmployee = db.prepare(`
      SELECT id FROM members
      WHERE lower(trim(employee_id)) = lower(trim(?))
        AND id != ?
    `).get(cleanEmployeeId, memberId);
    if (duplicateEmployee) {
      return res.status(409).json({ error: 'A membership record already exists for this employee ID.' });
    }
  }

  let monthlyRegularSaving = existingMember.monthly_regular_saving;
  if (monthly_regular_saving != null && String(monthly_regular_saving).trim() !== '') {
    monthlyRegularSaving = Number(monthly_regular_saving);
    const minimumMonthlySaving = getSetting('min_monthly_saving');
    if (
      !Number.isFinite(monthlyRegularSaving) ||
      monthlyRegularSaving < 0 ||
      (monthlyRegularSaving > 0 &&
        monthlyRegularSaving < minimumMonthlySaving &&
        monthlyRegularSaving !== existingMember.monthly_regular_saving)
    ) {
      return res.status(400).json({
        error: `Monthly saving plan must be 0 or at least ${minimumMonthlySaving} ETB.`,
      });
    }
    if (
      monthlyRegularSaving > 0 &&
      monthlyRegularSaving >= minimumMonthlySaving &&
      monthlyRegularSaving !== existingMember.monthly_regular_saving &&
      existingMember.share_count < 1
    ) {
      return res.status(400).json({
        error: 'Member must purchase at least 1 share before starting a regular saving plan.',
      });
    }
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`
      UPDATE members
      SET full_name = ?, gender = ?, interest_preference = ?, ledger_no = ?, employee_id = ?, phone = ?, email = ?, department = ?,
          staff_category = ?, employment_type = ?, monthly_salary = ?,
          monthly_regular_saving = ?, bank_account = ?, beneficiary_name = ?, beneficiary_relation = ?,
          joined_at = COALESCE(?, joined_at), updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      full_name.trim(),
      gender,
      interest_preference,
      ledger_no || null,
      cleanEmployeeId,
      normalizedMemberPhone,
      email || null,
      department.trim(),
      staff_category,
      employment_type,
      salary,
      monthlyRegularSaving,
      bank_account || null,
      beneficiary_name || null,
      beneficiary_relation || null,
      start_date ? `${String(start_date).trim()}T00:00:00.000Z` : null,
      memberId
    );
    if (existingMember.user_id) {
      db.prepare(`
        UPDATE users SET phone_number = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
      `).run(normalizedMemberPhone, existingMember.user_id);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: `Member profile could not be updated: ${error.message}` });
  }

  logAudit(req.user.id, 'UPDATE_MEMBER', 'members', memberId, `Updated profile for member ID ${memberId}`);
  res.json({ message: 'Member profile updated successfully.' });
});

router.get('/:id/salary-history', authenticateToken, authorizeRoles('chairperson'), (req, res) => {
  const memberId = Number(req.params.id);
  if (!Number.isSafeInteger(memberId) || memberId <= 0) {
    return res.status(400).json({ error: 'A valid member ID is required.' });
  }
  const member = db.prepare('SELECT id, member_code, full_name, approved_at FROM members WHERE id = ?').get(memberId);
  if (!member) return res.status(404).json({ error: 'Member not found.' });
  const history = db.prepare(`
    SELECT salary_update.id, salary_update.member_id,
      salary_update.previous_salary, salary_update.new_salary,
      salary_update.updated_by, salary_update.reason, salary_update.updated_at,
      updater.full_name AS updated_by_name
    FROM member_salary_updates salary_update
    LEFT JOIN users updater ON updater.id = salary_update.updated_by
    WHERE salary_update.member_id = ?
      AND (
        ? IS NULL OR date(salary_update.updated_at) >= date(?)
      )
    ORDER BY salary_update.updated_at DESC, salary_update.id DESC
  `).all(memberId, member.approved_at, member.approved_at);
  return res.json({ member, history });
});

router.patch('/:id/monthly-salary', authenticateToken, authorizeRoles('chairperson'), (req, res) => {
  const memberId = Number(req.params.id);
  if (!Number.isSafeInteger(memberId) || memberId <= 0) {
    return res.status(400).json({ error: 'A valid member ID is required.' });
  }
  const salaryValue = req.body?.monthly_salary;
  const reason = String(req.body?.reason || '').trim();
  if (!reason) {
    return res.status(400).json({ error: 'A reason/note is required for a salary update.' });
  }
  if (reason.length > 500) {
    return res.status(400).json({ error: 'Salary update reason must be 500 characters or fewer.' });
  }
  const salary = Number(salaryValue);
  const minSalary = getSetting('min_monthly_salary');
  if (
    !['number', 'string'].includes(typeof salaryValue) ||
    String(salaryValue).trim() === '' ||
    !Number.isFinite(salary) ||
    salary < minSalary ||
    salary > 1000000000
  ) {
    return res.status(400).json({ error: `Monthly salary must be at least ${minSalary} ETB and no more than 1,000,000,000 ETB.` });
  }
  const member = db.prepare(`
    SELECT id, user_id, employee_id, full_name, monthly_salary
    FROM members WHERE id = ?
  `).get(memberId);
  if (!member) return res.status(404).json({ error: 'Member not found.' });
  if (Number(member.monthly_salary) === salary) {
    return res.json({ message: 'Monthly salary is unchanged.', monthly_salary: salary });
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('UPDATE members SET monthly_salary = ? WHERE id = ?').run(salary, memberId);
    if (member.user_id) {
      db.prepare(`
        UPDATE users SET monthly_salary = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
      `).run(salary, member.user_id);
      db.prepare(`
        UPDATE university_staff SET monthly_salary = ?, updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ? OR lower(trim(employee_id)) = lower(trim(?))
      `).run(salary, member.user_id, member.employee_id || '');
    }
    db.prepare(`
      INSERT INTO member_salary_updates (
        member_id, previous_salary, new_salary, updated_by, reason, updated_at
      ) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    `).run(memberId, Number(member.monthly_salary || 0), salary, req.user.id, reason);
    logAudit(
      req.user.id,
      'UPDATE_MEMBER_MONTHLY_SALARY',
      'members',
      memberId,
      `Changed monthly salary for ${member.full_name}: previous_salary=${Number(member.monthly_salary || 0)}, new_salary=${salary}, updated_by=${req.user.full_name}, reason=${reason}`
    );
    db.exec('COMMIT');
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch (rollbackError) {
      return res.status(500).json({
        error: `Monthly salary update failed and database rollback could not complete: ${rollbackError.message}`,
      });
    }
    return res.status(500).json({ error: `Monthly salary update failed: ${error.message}` });
  }
  res.json({ message: `Monthly salary updated to ${salary.toLocaleString()} ETB.`, monthly_salary: salary });
});

function deleteMembersTransaction(ids, actorUserId) {
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const memberId of ids) {
      const memberExists = db.prepare('SELECT id FROM members WHERE id = ?').get(memberId);
      if (!memberExists) {
        const error = new Error(`Member ${memberId} not found.`);
        error.status = 404;
        throw error;
      }
      deleteMemberRecords(memberId, actorUserId);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

router.delete('/:id', authenticateToken, authorizeRoles('chairperson', 'admin'), (req, res) => {
  const ids = normalizeIds([req.params.id]);
  if (!ids) return res.status(400).json({ error: 'A valid member ID is required.' });

  try {
    deleteMembersTransaction(ids, req.user.id);
    res.json({ message: 'Member deleted successfully.', deleted: ids.length });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.post(
  '/bulk-delete',
  authenticateToken,
  authorizeRoles('chairperson', 'admin'),
  (req, res) => {
    const ids = normalizeIds(req.body?.ids);
    if (!ids) return res.status(400).json({ error: 'A non-empty list of valid member IDs is required.' });

    try {
      deleteMembersTransaction(ids, req.user.id);
      res.json({ message: `${ids.length} member(s) deleted successfully.`, deleted: ids.length });
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message });
    }
  }
);

// Approve / update member status
router.patch('/:id/approve', authenticateToken, authorizeRoles('chairperson'), (req, res) => {
  const memberId = Number(req.params.id);
  const { status, rejection_reason } = req.body || {};
  if (!['active', 'rejected', 'suspended', 'resigned'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status.' });
  }
  if (rejection_reason != null && typeof rejection_reason !== 'string') {
    return res.status(400).json({ error: 'Rejection reason must be text.' });
  }

  db.exec('BEGIN IMMEDIATE');
  let member;
  try {
    member = db.prepare('SELECT * FROM members WHERE id = ?').get(memberId);
    if (!member) {
      db.exec('ROLLBACK');
      return res.status(404).json({ error: 'Member not found.' });
    }
    const verifiedStaff = status === 'active'
      ? findActiveStaffForApproval(
        member.employee_id,
        member.full_name,
        member.gender,
        member.phone,
        member.monthly_salary,
        member.job_title,
        member.department
      )
      : null;
    if (status === 'active' && !verifiedStaff) {
      db.exec('ROLLBACK');
      return res.status(409).json({
        error: 'This request cannot be approved because the applicant is not an active match in the university staff database.',
      });
    }
    if (
      status === 'active' &&
      verifiedStaff.user_id != null &&
      Number(verifiedStaff.user_id) !== Number(member.user_id)
    ) {
      db.exec('ROLLBACK');
      return res.status(409).json({
        error: 'This university staff record is already linked to another user account.',
      });
    }

    let agreedRegistrationFee;
    if (member.status === 'pending' && status === 'active') {
      agreedRegistrationFee = Number(member.registration_fee);
      if (!Number.isFinite(agreedRegistrationFee) || agreedRegistrationFee < 0) {
        db.exec('ROLLBACK');
        return res.status(500).json({ error: 'The application registration fee is invalid.' });
      }
    }

    const reason = status === 'rejected' ? rejection_reason?.trim() || null : null;
    let approvedUserId = member.user_id;
    if (status === 'active' && !approvedUserId) {
      if (!member.application_username || !member.application_password_hash) {
        db.exec('ROLLBACK');
        return res.status(409).json({
          error: 'This application has no pending credentials from which to create an approved user account.',
        });
      }
      const usernameConflict = db.prepare(`
        SELECT id FROM users WHERE lower(trim(username)) = lower(trim(?)) LIMIT 1
      `).get(member.application_username);
      if (usernameConflict) {
        db.exec('ROLLBACK');
        return res.status(409).json({
          error: 'The requested username is no longer available. Reject the application and ask the applicant to submit a new one.',
        });
      }
      const userResult = db.prepare(`
        INSERT INTO users (
          username, password_hash, full_name, role, is_active, status, employee_id, gender,
          phone_number, monthly_salary
        ) VALUES (?, ?, ?, 'member', 1, 'Active', ?, ?, ?, ?)
      `).run(
        member.application_username,
        member.application_password_hash,
        member.full_name,
        member.employee_id,
        member.gender,
        formatPhoneNumber(verifiedStaff.phone_number),
        Number(verifiedStaff.monthly_salary)
      );
      approvedUserId = Number(userResult.lastInsertRowid);
      db.prepare(`
        UPDATE university_staff SET user_id = ?
        WHERE lower(trim(employee_id)) = ? AND user_id IS NULL
      `).run(approvedUserId, normalizeEmployeeId(member.employee_id));
    }

    if (verifiedStaff) {
      db.prepare(`
        UPDATE members
        SET status = ?, approved_by = ?, rejection_reason = ?, phone = ?, monthly_salary = ?,
              user_id = ?, application_username = NULL, application_password_hash = NULL,
              approved_at = CASE WHEN ? = 'active' THEN COALESCE(approved_at, CURRENT_TIMESTAMP) ELSE approved_at END,
              updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(
        status,
        req.user.id,
        reason,
        formatPhoneNumber(verifiedStaff.phone_number),
        Number(verifiedStaff.monthly_salary),
        approvedUserId,
        status,
        memberId
      );
    } else {
      db.prepare(`
        UPDATE members
        SET status = ?, approved_by = ?, rejection_reason = ?,
            application_password_hash = CASE WHEN ? = 'rejected' THEN NULL ELSE application_password_hash END,
            approved_at = CASE WHEN ? = 'active' THEN COALESCE(approved_at, CURRENT_TIMESTAMP) ELSE approved_at END,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(status, req.user.id, reason, status, status, memberId);
    }

    if (approvedUserId && status === 'active') {
      db.prepare(`
        UPDATE users SET is_active = 1, status = 'Active', updated_at = CURRENT_TIMESTAMP,
          phone_number = COALESCE(?, phone_number),
          monthly_salary = COALESCE(?, monthly_salary)
        WHERE id = ?
      `).run(
        verifiedStaff ? formatPhoneNumber(verifiedStaff.phone_number) : null,
        verifiedStaff ? Number(verifiedStaff.monthly_salary) : null,
        approvedUserId
      );
    } else if (member.user_id && status === 'rejected') {
      db.prepare(`
        UPDATE users SET is_active = 0, status = 'Inactive', updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(member.user_id);
    }

    if (member.status === 'pending' && status === 'active') {
      db.prepare(`
        INSERT INTO financial_ledger (
          entry_type, category, amount, description, recorded_by, member_id, affects_treasury
        )
        VALUES ('income', 'registration_fee', ?, ?, ?, ?, 1)
      `).run(
        agreedRegistrationFee,
        `Registration fee for ${member.member_code} (${member.full_name})`,
        req.user.id,
        memberId
      );
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: error.message });
  }

  logAudit(
    req.user.id,
    'UPDATE_MEMBER_STATUS',
    'members',
    memberId,
    `Status changed to ${status}${status === 'rejected' && rejection_reason?.trim() ? `: ${rejection_reason.trim()}` : ''}`
  );
  res.json({ message: `Member status updated to ${status}.` });
});

// Three strikes dismiss a member; exit settlement remains a separate Chairperson action.
router.post('/:id/warn', authenticateToken, authorizeRoles('accountant', 'chairperson'), (req, res) => {
  const memberId = Number(req.params.id);
  if (!Number.isSafeInteger(memberId) || memberId <= 0) {
    return res.status(400).json({ error: 'A valid member ID is required.' });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const { reason, notes } = body;
  const allowedReasons = ['missed_saving', 'missed_loan_repayment', 'other'];
  if (!allowedReasons.includes(reason)) {
    return res.status(400).json({ error: 'Choose a valid warning reason.' });
  }
  if (notes != null && typeof notes !== 'string') {
    return res.status(400).json({ error: 'Warning notes must be text.' });
  }
  const cleanNotes = typeof notes === 'string' ? notes.trim() : '';
  if (
    cleanNotes.length > 1000 ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(cleanNotes)
  ) {
    return res.status(400).json({ error: 'Warning notes must be 1,000 characters or fewer and cannot contain control characters.' });
  }
  if (reason === 'other' && !cleanNotes) {
    return res.status(400).json({ error: 'Add a note when the warning reason is Other.' });
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const member = db.prepare('SELECT id, status, warning_count FROM members WHERE id = ?').get(memberId);
    if (!member) {
      db.exec('ROLLBACK');
      return res.status(404).json({ error: 'Member not found.' });
    }
    if (member.status !== 'active') {
      db.exec('ROLLBACK');
      return res.status(409).json({ error: 'Warnings can only be issued to active members.' });
    }

    const latestWarning = db.prepare(`
      SELECT COALESCE(MAX(warning_number), 0) AS warning_count
      FROM warnings
      WHERE member_id = ?
    `).get(memberId);
    const warningTransition = getMemberWarningTransition(
      member.warning_count,
      latestWarning.warning_count
    );
    if (!warningTransition) {
      db.exec('ROLLBACK');
      return res.status(409).json({
        error: 'The member has already reached the third warning. Review Exit / Settle to close the account.',
      });
    }

    const { warningNumber: nextWarning, status: newStatus } = warningTransition;
    db.prepare(`
      INSERT INTO warnings (member_id, reason, warning_number, notes, issued_by)
      VALUES (?, ?, ?, ?, ?)
    `).run(memberId, reason, nextWarning, cleanNotes || null, req.user.id);
    db.prepare('UPDATE members SET warning_count = ?, status = ? WHERE id = ?').run(
      nextWarning,
      newStatus,
      memberId
    );

    logAudit(
      req.user.id,
      'ISSUE_WARNING',
      'members',
      memberId,
      `Warning #${nextWarning}: ${reason}${cleanNotes ? ` — ${cleanNotes}` : ''}`
    );
    db.exec('COMMIT');

    return res.json({
      warning_number: nextWarning,
      warning_count: nextWarning,
      status: newStatus,
      message: nextWarning === 3
        ? 'Third warning recorded. The member is dismissed; the Chairperson must review Exit / Settle to close the account and settle balances.'
        : `Warning #${nextWarning} of 3 issued.`,
    });
  } catch (err) {
    db.exec('ROLLBACK');
    return res.status(500).json({ error: err.message });
  }
});

// Membership exit decisions and settlement are reserved for the Chairperson.
router.post(
  '/:id/settle-exit',
  authenticateToken,
  authorizeRoles('chairperson'),
  (req, res) => {
    const memberId = Number(req.params.id);
    const member = db.prepare('SELECT * FROM members WHERE id = ?').get(memberId);
    if (!member) return res.status(404).json({ error: 'Member not found.' });
    if (member.status === 'resigned') {
      return res.status(400).json({ error: 'Member account is already settled and closed.' });
    }

    const debtRow = db
      .prepare(`
        SELECT COALESCE(SUM(CASE WHEN l.disbursed_at IS NULL
          THEN l.remaining_balance
          ELSE MAX(0, ROUND(
            COALESCE(NULLIF(l.principal_amount, 0), l.approved_amount, l.requested_amount) -
            COALESCE((
              SELECT SUM(CASE WHEN r.repayment_type = 'installment'
                THEN COALESCE(s.principal_amount, 0) ELSE r.amount END)
              FROM loan_repayment_records r
              LEFT JOIN loan_schedule s ON s.id = r.loan_schedule_id
              WHERE r.loan_id = l.id AND r.transfer_status = 'transferred'
            ), 0), 2
          ))
        END), 0) AS debt
        FROM loans l
        WHERE l.member_id = ? AND l.status IN ('approved', 'disbursed')
      `)
      .get(memberId);
    const activeDebt = Number(debtRow.debt || 0);

    if (activeDebt > 0) {
      return res.status(409).json({
        error: 'Outstanding loan principal must be confirmed as repaid by an Accountant before member exit settlement.',
      });
    }

    const grossCapital = Number(
      (member.regular_saving_balance + member.non_regular_saving_balance + member.share_balance).toFixed(2)
    );
    const netPayout = Number((grossCapital - activeDebt).toFixed(2));

    if (netPayout < 0) {
      return res.status(400).json({
        error: `Unpaid loan debt (${activeDebt.toLocaleString()} ETB) exceeds member capital (${grossCapital.toLocaleString()} ETB).`,
      });
    }

    db.exec('BEGIN');
    try {
      const accounts = [
        { type: 'regular_saving', bal: member.regular_saving_balance },
        { type: 'non_regular_saving', bal: member.non_regular_saving_balance },
        { type: 'share', bal: member.share_balance },
      ];

      for (const acc of accounts) {
        if (acc.bal > 0) {
          db.prepare(`
            INSERT INTO passbook_transactions (
              member_id, account_type, tx_type, amount, balance_after,
              payment_method, remarks, recorded_by
            ) VALUES (?, ?, 'settlement', ?, 0, 'bank_transfer', ?, ?)
          `).run(
            memberId,
            acc.type,
            acc.bal,
            `Exit settlement (Reg. fee ${member.registration_fee} ETB retained)`,
            req.user.id
          );
        }
      }

      db.prepare(`
        UPDATE members
        SET regular_saving_balance = 0, non_regular_saving_balance = 0,
            share_count = 0, share_balance = 0,
            status = 'resigned', terminated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(memberId);

      if (member.user_id) {
        db.prepare(`
          UPDATE users SET is_active = 0, status = 'Inactive', updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(member.user_id);
      }

      logAudit(
        req.user.id,
        'MEMBER_EXIT_SETTLEMENT',
        'members',
        memberId,
        `Gross: ${grossCapital}, Loan deducted: ${activeDebt}, Net payout: ${netPayout}`
      );
      db.exec('COMMIT');
      res.json({
        message: `Exit settled for ${member.full_name}. Net payout: ${netPayout.toLocaleString()} ETB (Loan deducted: ${activeDebt.toLocaleString()} ETB; ${member.registration_fee} ETB reg. fee retained).`,
        net_payout: netPayout,
      });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err.message });
    }
  }
);

module.exports = router;