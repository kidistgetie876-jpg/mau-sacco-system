const express = require('express');
const multer = require('multer');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');
const {
  normalizeEmployeeId,
  validateStaffRecord,
} = require('../utils/staffRecords');
const { decodeStaffWorkbookBuffer } = require('../utils/staffWorkbook');

const router = express.Router();
const ALLOWED_ROLES = ['admin', 'chairperson', 'loan_committee', 'accountant', 'finance', 'auditor', 'member'];
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 0 },
});
const parseStaffFile = (req, res, next) => {
  upload.single('file')(req, res, (error) => {
    if (!error) return next();
    const message = error.code === 'LIMIT_FILE_SIZE'
      ? 'The staff file must be no larger than 10 MB.'
      : error.code === 'LIMIT_UNEXPECTED_FILE'
        ? 'Upload exactly one file using the "file" field.'
        : error.message || 'The uploaded file could not be processed.';
    return res.status(400).json({ error: message });
  });
};

router.get('/', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const staff = db.prepare(`
    SELECT s.id, s.employee_id, s.full_name, s.gender, s.phone_number,
      s.field_of_study, s.qualification_level, s.staff_type, s.job_title, s.department, s.status,
      s.nationality, s.joining_date, s.monthly_salary,
      u.id AS account_user_id, u.username, u.email, u.role,
      u.is_active AS account_is_active
    FROM university_staff s
    LEFT JOIN users u ON u.id = s.user_id
    ORDER BY lower(s.full_name), s.id
  `).all();
  res.set('Cache-Control', 'no-store');
  return res.json(staff);
});

router.post('/:id/account', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const staffId = Number(req.params.id);
  const role = typeof req.body?.role === 'string' ? req.body.role.trim().toLowerCase() : '';
  if (!Number.isSafeInteger(staffId) || staffId < 1) {
    return res.status(400).json({ error: 'A valid university staff ID is required.' });
  }
  if (!ALLOWED_ROLES.includes(role)) {
    return res.status(400).json({ error: 'Choose a valid role for the staff account.' });
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const staff = db.prepare('SELECT * FROM university_staff WHERE id = ?').get(staffId);
    if (!staff) {
      db.exec('ROLLBACK');
      return res.status(404).json({ error: 'University staff record not found.' });
    }

    const existingAccount = staff.user_id
      ? db.prepare('SELECT id, username, email, employee_id, role, is_active FROM users WHERE id = ?').get(staff.user_id)
      : db.prepare(`
        SELECT id, username, email, employee_id, role, is_active FROM users
        WHERE lower(trim(employee_id)) = lower(trim(?))
        LIMIT 1
      `).get(staff.employee_id);

    if (!existingAccount) {
      db.exec('ROLLBACK');
      return res.status(409).json({
        error: 'Staff accounts are created only after Chairperson approval of a membership application.',
      });
    }

    db.prepare(`
      UPDATE users SET role = ?, full_name = ?, employee_id = ?, gender = ?,
        phone_number = ?, field_of_study = ?, qualification_level = ?,
        staff_type = ?, nationality = ?, joining_date = ?, monthly_salary = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      role,
      staff.full_name,
      staff.employee_id,
      staff.gender,
      staff.phone_number,
      staff.department || staff.field_of_study,
      staff.qualification_level,
      staff.job_title || staff.staff_type,
      staff.nationality,
      staff.joining_date,
      staff.monthly_salary,
      existingAccount.id
    );
    db.prepare('UPDATE university_staff SET user_id = ? WHERE id = ?')
      .run(existingAccount.id, staff.id);
    const account = {
      id: existingAccount.id,
      username: existingAccount.username,
      email: existingAccount.email,
      employee_id: staff.employee_id,
      role,
      is_active: existingAccount.is_active,
    };

    logAudit(
      req.user.id,
      'ASSIGN_STAFF_ACCOUNT_ROLE',
      'university_staff',
      staff.id,
      `Assigned ${role} role to university staff account ${account.id}`
    );
    db.exec('COMMIT');
    return res.json({
      message: 'Staff account role updated.',
      account,
    });
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch (rollbackError) {
      return res.status(500).json({
        error: `Staff account assignment failed and database rollback could not complete: ${rollbackError.message}`,
      });
    }
    return res.status(500).json({ error: `Staff account assignment failed: ${error.message}` });
  }
});

router.post(
  '/upload',
  authenticateToken,
  authorizeRoles('admin'),
  parseStaffFile,
  (req, res) => {
    let rows;
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'Choose an Excel or CSV file to upload.' });
      }
      rows = decodeStaffWorkbookBuffer(req.file.originalname, req.file.buffer);
    } catch (error) {
      return res.status(error.status || 400).json({ error: error.message });
    }

    const errors = [];
    const validRows = [];
    const seenEmployeeIds = new Set();
    for (const { rowNumber, record } of rows) {
      const validation = validateStaffRecord(record);
      const employeeKey = normalizeEmployeeId(validation.record.employee_id);
      if (employeeKey && seenEmployeeIds.has(employeeKey)) {
        validation.errors.push('employee_id appears more than once in this upload.');
      }
      if (!validation.errors.length) {
        seenEmployeeIds.add(employeeKey);
        validRows.push({ rowNumber, record: validation.record });
      } else {
        errors.push({ row: rowNumber, employee_id: validation.record.employee_id, errors: validation.errors });
      }
    }

    let inserted = 0;
    let updated = 0;
    db.exec('BEGIN IMMEDIATE');
    try {
      const findStaff = db.prepare(`
        SELECT id, user_id, status FROM university_staff
        WHERE lower(trim(employee_id)) = lower(trim(?))
      `);
      const findUser = db.prepare(`
        SELECT id FROM users
        WHERE lower(trim(employee_id)) = lower(trim(?))
        LIMIT 1
      `);
      const insertStaff = db.prepare(`
        INSERT INTO university_staff (
          employee_id, full_name, gender, phone_number, field_of_study,
          qualification_level, staff_type, job_title, department, status,
          nationality, joining_date, monthly_salary
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const { rowNumber, record: staff } of validRows) {
        const existing = findStaff.get(staff.employee_id);
        const existingUser = findUser.get(staff.employee_id);
        if (existing || existingUser) {
          errors.push({
            row: rowNumber,
            employee_id: staff.employee_id,
            errors: [`Employee ID ${staff.employee_id} already exists.`],
          });
          continue;
        }
        insertStaff.run(
          staff.employee_id,
          staff.full_name,
          staff.gender,
          staff.phone_number,
          staff.department,
          staff.qualification_level,
          staff.job_title || staff.staff_type,
          staff.job_title,
          staff.department,
          staff.status,
          staff.nationality,
          staff.joining_date,
          staff.monthly_salary
        );
        inserted += 1;
      }
      db.exec('COMMIT');
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch (rollbackError) {
        return res.status(500).json({
          error: `Staff upload failed and rollback could not complete: ${rollbackError.message}`,
        });
      }
      return res.status(500).json({ error: `Staff upload failed: ${error.message}` });
    }

    logAudit(
      req.user.id,
      'UNIVERSITY_STAFF_UPLOAD',
      'university_staff',
      null,
      `Inserted ${inserted}, updated ${updated}, invalid rows ${errors.length}`
    );
    return res.json({
      inserted,
      updated,
      invalid: errors.length,
      processed: rows.length,
      errors,
    });
  }
);

module.exports = router;
