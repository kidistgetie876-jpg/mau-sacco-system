const express = require('express');
const bcrypt = require('bcryptjs');
const { randomBytes } = require('crypto');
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
      s.field_of_study, s.qualification_level, s.staff_type, s.status,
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
      ? db.prepare('SELECT id, username, email, role, is_active FROM users WHERE id = ?').get(staff.user_id)
      : db.prepare(`
        SELECT id, username, email, role, is_active FROM users
        WHERE lower(trim(employee_id)) = lower(trim(?))
        LIMIT 1
      `).get(staff.employee_id);

    let account;
    let credentials = null;
    if (existingAccount) {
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
        staff.field_of_study,
        staff.qualification_level,
        staff.staff_type,
        staff.nationality,
        staff.joining_date,
        staff.monthly_salary,
        existingAccount.id
      );
      db.prepare('UPDATE university_staff SET user_id = ? WHERE id = ?')
        .run(existingAccount.id, staff.id);
      account = {
        id: existingAccount.id,
        username: existingAccount.username,
        email: existingAccount.email,
        role,
        is_active: existingAccount.is_active,
      };
    } else {
      let usernameBase = normalizeEmployeeId(staff.employee_id)
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 48);
      if (!usernameBase) usernameBase = 'staff';
      usernameBase = `staff-${usernameBase}`;
      const findUsername = db.prepare(`
        SELECT id FROM users WHERE lower(trim(username)) = lower(trim(?))
      `);
      let username = usernameBase;
      let suffix = 2;
      while (findUsername.get(username)) {
        username = `${usernameBase.slice(0, 63 - String(suffix).length)}-${suffix}`;
        suffix += 1;
      }

      const email = '';
      const password = randomBytes(16).toString('hex');
      const accountActive = staff.status.trim().toLowerCase() === 'active';
      const result = db.prepare(`
        INSERT INTO users (
          username, password_hash, full_name, email, employee_id, gender, phone_number,
          field_of_study, qualification_level, staff_type, nationality, joining_date,
          monthly_salary, status, role, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        username,
        bcrypt.hashSync(password, 10),
        staff.full_name,
        email,
        staff.employee_id,
        staff.gender,
        staff.phone_number,
        staff.field_of_study,
        staff.qualification_level,
        staff.staff_type,
        staff.nationality,
        staff.joining_date,
        staff.monthly_salary,
        accountActive ? 'Active' : 'Inactive',
        role,
        accountActive ? 1 : 0
      );
      const userId = Number(result.lastInsertRowid);
      db.prepare('UPDATE university_staff SET user_id = ? WHERE id = ?').run(userId, staff.id);
      account = { id: userId, username, email, role, is_active: accountActive ? 1 : 0 };
      credentials = {
        employee_id: staff.employee_id,
        full_name: staff.full_name,
        user_id: userId,
        username,
        email,
        password,
      };
    }

    logAudit(
      req.user.id,
      existingAccount ? 'ASSIGN_STAFF_ACCOUNT_ROLE' : 'CREATE_STAFF_ACCOUNT',
      'university_staff',
      staff.id,
      `Assigned ${role} role to university staff account ${account.id}`
    );
    db.exec('COMMIT');
    return res.json({
      message: existingAccount ? 'Staff account role updated.' : 'Staff account created.',
      account,
      credentials,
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
        validRows.push(validation.record);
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
      const updateStaff = db.prepare(`
        UPDATE university_staff SET
          employee_id = ?, full_name = ?, gender = ?, phone_number = ?, field_of_study = ?,
          qualification_level = ?, staff_type = ?, status = ?, nationality = ?,
          joining_date = ?, monthly_salary = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `);
      const insertStaff = db.prepare(`
        INSERT INTO university_staff (
          employee_id, full_name, gender, phone_number, field_of_study,
          qualification_level, staff_type, status, nationality, joining_date, monthly_salary
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const updateLinkedUser = db.prepare(`
        UPDATE users SET
          full_name = ?, employee_id = ?, gender = ?, phone_number = ?, field_of_study = ?,
          qualification_level = ?, staff_type = ?, nationality = ?, joining_date = ?,
          monthly_salary = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `);
      for (const staff of validRows) {
        const existing = findStaff.get(staff.employee_id);
        const staffStatus = existing?.status ?? staff.status;
        if (existing) {
          updateStaff.run(
            staff.employee_id,
            staff.full_name,
            staff.gender,
            staff.phone_number,
            staff.field_of_study,
            staff.qualification_level,
            staff.staff_type,
            staffStatus,
            staff.nationality,
            staff.joining_date,
            staff.monthly_salary,
            existing.id
          );
          updated += 1;
          if (existing.user_id) {
            updateLinkedUser.run(
              staff.full_name,
              staff.employee_id,
              staff.gender,
              staff.phone_number,
              staff.field_of_study,
              staff.qualification_level,
              staff.staff_type,
              staff.nationality,
              staff.joining_date,
              staff.monthly_salary,
              existing.user_id
            );
          }
        } else {
          insertStaff.run(
            staff.employee_id,
            staff.full_name,
            staff.gender,
            staff.phone_number,
            staff.field_of_study,
            staff.qualification_level,
            staff.staff_type,
            staffStatus,
            staff.nationality,
            staff.joining_date,
            staff.monthly_salary
          );
          inserted += 1;
        }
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
