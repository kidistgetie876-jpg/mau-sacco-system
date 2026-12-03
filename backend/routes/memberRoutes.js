const express = require('express');
const bcrypt = require('bcryptjs');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');
const { getSetting } = require('../utils/settingsHelper');
const { deleteMemberRecords, normalizeIds } = require('../utils/deletionHelpers');
const { parseValidatedImageDataUrl } = require('../utils/imageData');

const router = express.Router();

function isValidMauPhone(phone) {
  if (typeof phone !== 'string') return false;
  const normalizedPhone = phone.trim().replace(/[\s().-]/g, '');
  return /^(?:0|\+?251)[79]\d{8}$/.test(normalizedPhone);
}

function nextMemberCode() {
  let nextNumber = db.prepare('SELECT COUNT(*) AS count FROM members').get().count + 1;
  let memberCode = `MAU-${String(nextNumber).padStart(4, '0')}`;
  while (db.prepare('SELECT id FROM members WHERE member_code = ?').get(memberCode)) {
    nextNumber += 1;
    memberCode = `MAU-${String(nextNumber).padStart(4, '0')}`;
  }
  return memberCode;
}

router.get('/registration-fee', (req, res) => {
  const registrationFee = getSetting('registration_fee');
  const minimumMonthlySalary = getSetting('min_monthly_salary');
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
  });
});

router.post('/apply', (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const {
    full_name,
    gender,
    interest_preference,
    employee_id,
    username,
    password,
    phone,
    email,
    department,
    staff_category,
    employment_type,
    monthly_salary,
    bank_account,
    beneficiary_name,
    beneficiary_relation,
    id_card_photo,
    back_id_photo,
    selfie_photo,
    registration_fee,
  } = body;

  const requiredValues = [full_name, employee_id, phone, department, username];
  if (
    requiredValues.some((value) => typeof value !== 'string' || !value.trim()) ||
    typeof password !== 'string' ||
    !password.trim()
  ) {
    return res.status(400).json({ error: 'Full name, employee ID, phone, department, username, and password are required.' });
  }
  const interestPreference = interest_preference || 'conventional';
  if (!['Male', 'Female'].includes(gender)) {
    return res.status(400).json({ error: 'Gender must be Male or Female.' });
  }
  if (!['conventional', 'interest_free'].includes(interestPreference)) {
    return res.status(400).json({ error: 'Interest preference must be conventional or interest_free.' });
  }
  if (employee_id.trim().length > 64 || /[\u0000-\u001f\u007f]/.test(employee_id)) {
    return res.status(400).json({ error: 'Employee ID must be 64 characters or fewer and cannot contain control characters.' });
  }
  if (!isValidMauPhone(phone)) {
    return res.status(400).json({ error: 'Enter a valid Ethiopian mobile phone number, such as 0912345678 or +251912345678.' });
  }
  if (
    (staff_category && !['academic', 'admin'].includes(staff_category)) ||
    (employment_type && !['permanent', 'contract'].includes(employment_type))
  ) {
    return res.status(400).json({ error: 'Staff category or employment type is invalid.' });
  }
  if ([email, bank_account, beneficiary_name, beneficiary_relation].some(
    (value) => value != null && typeof value !== 'string'
  )) {
    return res.status(400).json({ error: 'Optional application details must be text.' });
  }

  const minSalary = getSetting('min_monthly_salary');
  if (!Number.isFinite(minSalary) || minSalary < 0) {
    return res.status(500).json({ error: 'The minimum monthly salary setting is invalid.' });
  }
  const salary = Number(monthly_salary);
  if (
    !['number', 'string'].includes(typeof monthly_salary) ||
    monthly_salary == null ||
    String(monthly_salary).trim() === '' ||
    !Number.isFinite(salary) ||
    salary < minSalary
  ) {
    return res.status(400).json({
      error: `Monthly salary must be at least ${minSalary} ETB.`,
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
    const cleanEmployeeId = employee_id.trim();
    if (db.prepare('SELECT id FROM users WHERE username = ?').get(cleanUsername)) {
      db.exec('ROLLBACK');
      return res.status(409).json({ error: 'Username already exists.' });
    }
    if (db.prepare(`
      SELECT id FROM members
      WHERE employee_id = ? COLLATE NOCASE AND status IN ('pending', 'active')
    `).get(cleanEmployeeId)) {
      db.exec('ROLLBACK');
      return res.status(409).json({ error: 'An active or pending membership application already exists for this employee ID.' });
    }

    const userResult = db.prepare(`
      INSERT INTO users (username, password_hash, full_name, role, is_active)
      VALUES (?, ?, ?, 'member', 0)
    `).run(cleanUsername, bcrypt.hashSync(password, 10), full_name.trim());
    const userId = Number(userResult.lastInsertRowid);
    const memberCode = nextMemberCode();
    db.prepare(`
      INSERT INTO members (
        user_id, employee_id, member_code, full_name, gender, interest_preference,
        phone, email, department, staff_category, employment_type, monthly_salary, monthly_regular_saving,
        registration_fee, bank_account, beneficiary_name, beneficiary_relation,
        status, id_card_photo, back_id_photo, selfie_photo
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 'pending', ?, ?, ?)
    `).run(
      userId,
      cleanEmployeeId,
      memberCode,
      full_name.trim(),
      gender,
      interestPreference,
      phone.trim(),
      email?.trim() || null,
      department.trim(),
      staff_category || 'academic',
      employment_type || 'permanent',
      salary,
      registrationFee,
      bank_account?.trim() || null,
      beneficiary_name?.trim() || null,
      beneficiary_relation?.trim() || null,
      id_card_photo,
      back_id_photo,
      selfie_photo
    );

    db.exec('COMMIT');
    res.status(201).json({
      message: 'Your MAU SACCO membership application was submitted successfully.',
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
    res.status(duplicateUsername ? 409 : 500).json({
      error: duplicateUsername ? 'Username already exists.' : error.message,
    });
  }
});

router.get('/application-status', (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!query) return res.status(400).json({ error: 'Enter your employee ID, phone number, or member code.' });

  const application = db.prepare(`
    SELECT m.member_code, m.full_name, m.employee_id, m.department, m.status,
           m.rejection_reason, m.joined_at, u.username
    FROM members m
    LEFT JOIN users u ON u.id = m.user_id
    WHERE m.employee_id = ? COLLATE NOCASE
       OR m.phone = ?
       OR m.member_code = ? COLLATE NOCASE
    ORDER BY m.id DESC
    LIMIT 1
  `).get(query, query, query);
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

router.get('/:id', authenticateToken, authorizeRoles('chairperson'), (req, res) => {
  const memberId = Number(req.params.id);
  if (!Number.isSafeInteger(memberId) || memberId <= 0) {
    return res.status(400).json({ error: 'A valid member ID is required.' });
  }
  const member = db.prepare(`
    SELECT m.*, u.username
    FROM members m
    LEFT JOIN users u ON u.id = m.user_id
    WHERE m.id = ?
  `).get(memberId);
  if (!member) return res.status(404).json({ error: 'Member not found.' });
  res.json(member);
});

// List members
router.get(
  '/',
  authenticateToken,
  authorizeRoles('admin', 'chairperson', 'accountant', 'loan_committee', 'auditor'),
  (req, res) => {
    const members = db.prepare(`
      SELECT m.id, m.user_id, m.ledger_no, m.employee_id, m.member_code, m.full_name,
             m.gender, m.marital_status, m.job_title, m.department, m.staff_category,
             m.employment_type, m.phone, m.office_phone, m.email, m.zone, m.woreda,
             m.town, m.kebele, m.house_no, m.monthly_salary, m.annual_income_estimate,
             m.monthly_regular_saving, m.monthly_saving_type, m.interest_preference,
             m.registration_fee, m.bank_account,
             m.beneficiary_name, m.beneficiary_relation, m.regular_saving_balance,
             m.non_regular_saving_balance, m.share_count, m.share_balance,
             m.warning_count, m.status, m.approved_by, m.joined_at, m.terminated_at,
             u.username
      FROM members m
      LEFT JOIN users u ON u.id = m.user_id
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
    const {
      username,
      password,
      ledger_no,
      full_name,
      gender,
      interest_preference,
      phone,
      email,
      department,
      employee_id,
      staff_category,
      employment_type,
      monthly_salary,
      bank_account,
      beneficiary_name,
      beneficiary_relation,
      auto_approve,
    } = req.body;

    if (employee_id != null && typeof employee_id !== 'string') {
      return res.status(400).json({ error: 'Employee ID must be text.' });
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
    if ([full_name, phone, department, username].some(
      (value) => typeof value !== 'string' || !value.trim()
    )) {
      return res.status(400).json({ error: 'Required member fields are missing.' });
    }
    if (!['Male', 'Female'].includes(gender)) {
      return res.status(400).json({ error: 'Gender must be Male or Female.' });
    }
    if (!['conventional', 'interest_free'].includes(interest_preference || 'conventional')) {
      return res.status(400).json({ error: 'Interest preference must be conventional or interest_free.' });
    }

    const regFee = getSetting('registration_fee');

    db.exec('BEGIN IMMEDIATE');
    try {
      const existingUser = db.prepare('SELECT id FROM users WHERE username = ?').get(username.trim());
      if (existingUser) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'Username already exists.' });
      }

      const memberCode = nextMemberCode();
      const status = auto_approve && req.user.role === 'chairperson' ? 'active' : 'pending';
      if (employee_id?.trim()) {
        const duplicateEmployee = db.prepare(`
          SELECT id FROM members
          WHERE employee_id = ? COLLATE NOCASE AND status IN ('pending', 'active')
        `).get(employee_id.trim());
        if (duplicateEmployee) {
          db.exec('ROLLBACK');
          return res.status(409).json({ error: 'An active or pending member already exists for this employee ID.' });
        }
      }

      const hash = bcrypt.hashSync(password || '123456', 10);
      const userRes = db
        .prepare('INSERT INTO users (username, password_hash, full_name, role, is_active) VALUES (?, ?, ?, ?, ?)')
        .run(username.trim(), hash, full_name.trim(), 'member', status === 'active' ? 1 : 0);
      const userId = Number(userRes.lastInsertRowid);

      const memRes = db
        .prepare(`
          INSERT INTO members (
            user_id, ledger_no, employee_id, member_code, full_name, gender, interest_preference,
            phone, email, department, staff_category, employment_type, monthly_salary, monthly_regular_saving,
            registration_fee, bank_account, beneficiary_name, beneficiary_relation,
            share_count, share_balance, status, approved_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          userId,
          ledger_no || null,
          employee_id?.trim() || null,
          memberCode,
          full_name.trim(),
          gender,
          interest_preference || 'conventional',
          phone.trim(),
          email || null,
          department.trim(),
          staff_category || 'academic',
          employment_type || 'permanent',
          salary,
          0,
          regFee,
          bank_account || null,
          beneficiary_name || null,
          beneficiary_relation || null,
          0,
          0,
          status,
          status === 'active' ? req.user.id : null
        );

      const memberId = Number(memRes.lastInsertRowid);

      if (status === 'active') {
        db.prepare(`
          INSERT INTO financial_ledger (entry_type, category, amount, description, recorded_by, member_id)
          VALUES ('income', 'registration_fee', ?, ?, ?, ?)
        `).run(regFee, `Registration fee for ${memberCode} (${full_name})`, req.user.id, memberId);
      }

      db.exec('COMMIT');
      logAudit(req.user.id, 'REGISTER_MEMBER', 'members', memberId, `Registered ${memberCode}`);
      res.status(201).json({ id: memberId, member_code: memberCode, status });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err.message });
    }
  }
);

// Update / Edit Member (Chairperson or Accountant)
router.put('/:id', authenticateToken, authorizeRoles('chairperson', 'accountant'), (req, res) => {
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
  } = req.body;

  if (employee_id != null && typeof employee_id !== 'string') {
    return res.status(400).json({ error: 'Employee ID must be text.' });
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
    .prepare('SELECT id, status, share_count, monthly_regular_saving FROM members WHERE id = ?')
    .get(memberId);
  if (!existingMember) return res.status(404).json({ error: 'Member not found.' });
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
      WHERE employee_id = ? COLLATE NOCASE
        AND status IN ('pending', 'active')
        AND id != ?
    `).get(cleanEmployeeId, memberId);
    if (duplicateEmployee) {
      return res.status(409).json({ error: 'An active or pending member already exists for this employee ID.' });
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

  db.prepare(`
    UPDATE members
    SET full_name = ?, gender = ?, interest_preference = ?, ledger_no = ?, employee_id = ?, phone = ?, email = ?, department = ?,
        staff_category = ?, employment_type = ?, monthly_salary = ?,
        monthly_regular_saving = ?, bank_account = ?, beneficiary_name = ?, beneficiary_relation = ?
    WHERE id = ?
  `).run(
    full_name.trim(),
    gender,
    interest_preference,
    ledger_no || null,
    cleanEmployeeId,
    phone.trim(),
    email || null,
    department.trim(),
    staff_category,
    employment_type,
    salary,
    monthlyRegularSaving,
    bank_account || null,
    beneficiary_name || null,
    beneficiary_relation || null,
    memberId
  );

  logAudit(req.user.id, 'UPDATE_MEMBER', 'members', memberId, `Updated profile for member ID ${memberId}`);
  res.json({ message: 'Member profile updated successfully.' });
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

// Approve / update member status (Chairperson only)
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

    let agreedRegistrationFee;
    if (member.status === 'pending' && status === 'active') {
      agreedRegistrationFee = Number(member.registration_fee);
      if (!Number.isFinite(agreedRegistrationFee) || agreedRegistrationFee < 0) {
        db.exec('ROLLBACK');
        return res.status(500).json({ error: 'The application registration fee is invalid.' });
      }
    }

    const reason = status === 'rejected' ? rejection_reason?.trim() || null : null;
    db.prepare(`
      UPDATE members
      SET status = ?, approved_by = ?, rejection_reason = ?
      WHERE id = ?
    `).run(status, req.user.id, reason, memberId);

    if (member.user_id && status === 'active') {
      db.prepare('UPDATE users SET is_active = 1 WHERE id = ?').run(member.user_id);
    } else if (member.user_id && status === 'rejected') {
      db.prepare('UPDATE users SET is_active = 0 WHERE id = ?').run(member.user_id);
    }

    if (member.status === 'pending' && status === 'active') {
      db.prepare(`
        INSERT INTO financial_ledger (entry_type, category, amount, description, recorded_by, member_id)
        VALUES ('income', 'registration_fee', ?, ?, ?, ?)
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

// 3-Strike Warning (Accountant or Chairperson)
router.post('/:id/warn', authenticateToken, authorizeRoles('accountant', 'chairperson'), (req, res) => {
  const memberId = Number(req.params.id);
  const { reason, notes } = req.body;
  const member = db.prepare('SELECT * FROM members WHERE id = ?').get(memberId);
  if (!member) return res.status(404).json({ error: 'Member not found.' });

  const maxWarnings = getSetting('max_warnings_before_dismissal');
  const nextWarning = Math.min(member.warning_count + 1, maxWarnings);
  const newStatus = nextWarning >= maxWarnings ? 'dismissed' : member.status;

  db.exec('BEGIN');
  try {
    db.prepare(`
      INSERT INTO warnings (member_id, reason, warning_number, notes, issued_by)
      VALUES (?, ?, ?, ?, ?)
    `).run(memberId, reason || 'missed_saving', nextWarning, notes || null, req.user.id);

    db.prepare('UPDATE members SET warning_count = ?, status = ? WHERE id = ?').run(
      nextWarning,
      newStatus,
      memberId
    );
    db.exec('COMMIT');

    logAudit(req.user.id, 'ISSUE_WARNING', 'members', memberId, `Warning #${nextWarning}`);
    res.json({
      warning_number: nextWarning,
      status: newStatus,
      message:
        newStatus === 'dismissed'
          ? '3rd strike reached. Member has been dismissed.'
          : `Warning #${nextWarning} issued.`,
    });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

// Member Exit Settlement (Accountant or Chairperson)
router.post(
  '/:id/settle-exit',
  authenticateToken,
  authorizeRoles('accountant', 'chairperson'),
  (req, res) => {
    const memberId = Number(req.params.id);
    const member = db.prepare('SELECT * FROM members WHERE id = ?').get(memberId);
    if (!member) return res.status(404).json({ error: 'Member not found.' });
    if (member.status === 'resigned') {
      return res.status(400).json({ error: 'Member account is already settled and closed.' });
    }

    const debtRow = db
      .prepare("SELECT COALESCE(SUM(remaining_balance), 0) AS debt FROM loans WHERE member_id = ? AND status IN ('approved', 'disbursed')")
      .get(memberId);
    const activeDebt = Number(debtRow.debt || 0);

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

      if (activeDebt > 0) {
        db.prepare(`
          UPDATE loans SET remaining_balance = 0, status = 'completed'
          WHERE member_id = ? AND status IN ('approved', 'disbursed')
        `).run(memberId);
        db.prepare(`
          UPDATE loan_schedule SET is_paid = 1, paid_at = CURRENT_TIMESTAMP, payment_method = 'settlement', recorded_by = ?
          WHERE loan_id IN (SELECT id FROM loans WHERE member_id = ?) AND is_paid = 0
        `).run(req.user.id, memberId);
      }

      db.prepare(`
        UPDATE members
        SET regular_saving_balance = 0, non_regular_saving_balance = 0,
            share_count = 0, share_balance = 0,
            status = 'resigned', terminated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(memberId);

      if (member.user_id) {
        db.prepare('UPDATE users SET is_active = 0 WHERE id = ?').run(member.user_id);
      }

      db.exec('COMMIT');
      logAudit(
        req.user.id,
        'MEMBER_EXIT_SETTLEMENT',
        'members',
        memberId,
        `Gross: ${grossCapital}, Loan deducted: ${activeDebt}, Net payout: ${netPayout}`
      );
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