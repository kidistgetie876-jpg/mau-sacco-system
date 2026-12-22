const express = require('express');
const bcrypt = require('bcryptjs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');
const { parseValidatedImageDataUrl } = require('../utils/imageData');
const {
  deleteMemberRecords,
  insertAuditLog,
  normalizeIds,
  unlinkUserReferences,
} = require('../utils/deletionHelpers');
const { normalizePhone } = require('../utils/staffRecords');
const { findApprovedMemberMatches } = require('../utils/memberPhoneMatch');

const router = express.Router();
const ALLOWED_ROLES = ['admin', 'chairperson', 'loan_committee', 'accountant', 'finance', 'auditor', 'member'];
const profilePhotoDirectory = path.join(__dirname, '..', 'uploads', 'profile-photos');
const profilePhotoUrlPrefix = '/uploads/profile-photos/';

function findApprovedMembersByPhone(phone) {
  const members = db.prepare(`
    SELECT id, phone, status, user_id
    FROM members
    WHERE lower(trim(status)) IN ('approved', 'active')
  `).all();
  return findApprovedMemberMatches(members, phone);
}

function resolveMemberForUser(userId, phone, linkedMember = null) {
  const normalizedPhone = normalizePhone(phone);
  if (!normalizedPhone) {
    return { error: 'A valid Ethiopian mobile phone number is required for a member account.', status: 400 };
  }

  if (linkedMember) {
    const conflictingMatch = findApprovedMembersByPhone(normalizedPhone)
      .some((member) => Number(member.id) !== Number(linkedMember.id));
    if (conflictingMatch) {
      return {
        error: 'This phone number already matches another approved member record.',
        status: 409,
      };
    }
    return { member: linkedMember, phone: normalizedPhone };
  }

  const matches = findApprovedMembersByPhone(normalizedPhone);
  if (matches.length === 0) {
    return {
      error: 'No approved member record matches this phone number. Check the member phone and approval status.',
      status: 409,
    };
  }
  if (matches.length > 1) {
    return {
      error: 'More than one approved member record matches this phone number. Resolve the duplicate member phone first.',
      status: 409,
    };
  }
  if (
    matches[0].user_id != null &&
    (userId == null || Number(matches[0].user_id) !== Number(userId))
  ) {
    return { error: 'This approved member is already linked to another user account.', status: 409 };
  }
  return { member: matches[0], phone: normalizedPhone };
}

async function updateProfilePhoto(req, res) {
  const image = parseValidatedImageDataUrl(req.body?.imageData);
  if (!image) {
    return res.status(400).json({
      error: 'Choose a valid JPEG, PNG, or WebP image no larger than 5 MB.',
    });
  }

  const filename = `${req.user.id}-${randomBytes(16).toString('hex')}${image.extension}`;
  const imagePath = path.join(profilePhotoDirectory, filename);
  const profilePhotoUrl = `${profilePhotoUrlPrefix}${filename}`;

  await fs.mkdir(profilePhotoDirectory, { recursive: true });
  await fs.writeFile(imagePath, image.buffer, { flag: 'wx' });

  let transactionStarted = false;
  let updatedUser;
  try {
    db.exec('BEGIN IMMEDIATE');
    transactionStarted = true;
    const updated = db.prepare('UPDATE users SET profile_photo_url = ? WHERE id = ?')
      .run(profilePhotoUrl, req.user.id);
    if (updated.changes !== 1) {
      const error = new Error('User account not found.');
      error.status = 404;
      throw error;
    }
    updatedUser = db.prepare(`
      SELECT id, username, full_name, email, role, is_active, profile_photo_url
      FROM users WHERE id = ?
    `).get(req.user.id);
    if (!updatedUser) {
      throw new Error('Updated user profile could not be loaded.');
    }
    logAudit(req.user.id, 'UPDATE_PROFILE_PHOTO', 'users', req.user.id, 'Updated profile photo');
    db.exec('COMMIT');
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) {
      try {
        db.exec('ROLLBACK');
      } catch (rollbackError) {
        console.error('Failed to roll back profile photo update:', rollbackError);
      }
    }
    try {
      await fs.unlink(imagePath);
    } catch (cleanupError) {
      if (cleanupError.code !== 'ENOENT') {
        console.error('Failed to remove unsuccessful profile photo upload:', cleanupError);
      }
    }
    throw error;
  }

  const previousPhoto = req.user.profile_photo_url;
  if (typeof previousPhoto === 'string' && previousPhoto.startsWith(profilePhotoUrlPrefix)) {
    const previousFilename = previousPhoto.slice(profilePhotoUrlPrefix.length);
    if (previousFilename && previousFilename === path.basename(previousFilename)) {
      try {
        await fs.unlink(path.join(profilePhotoDirectory, previousFilename));
      } catch (error) {
        if (error.code !== 'ENOENT') {
          console.error('Failed to remove replaced profile photo:', error);
        }
      }
    }
  }

  res.json({ user: updatedUser, profile_photo_url: updatedUser.profile_photo_url });
}

router.post(['/profile-photo', '/profile/photo'], authenticateToken, updateProfilePhoto);
router.patch('/profile/photo', authenticateToken, updateProfilePhoto);

router.get('/profile', authenticateToken, (req, res) => {
  res.json({ user: req.user });
});

router.get('/next-employee-id', authenticateToken, authorizeRoles('admin'), (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    return res.json({ nextEmployeeId: nextEmployeeId() });
  } catch (error) {
    return res.status(500).json({ error: `Could not determine the next employee ID: ${error.message}` });
  }
});

router.get('/', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const users = db
    .prepare(`
      SELECT users.id, users.username, users.full_name, users.email, users.employee_id,
        users.phone_number, users.role, users.is_active, users.profile_photo_url,
        users.created_at, users.updated_at,
        members.approved_at AS member_approved_at,
        members.updated_at AS member_updated_at,
        (members.id IS NOT NULL) AS has_member_record
      FROM users
      LEFT JOIN members ON members.user_id = users.id
      ORDER BY users.id DESC
    `)
    .all();
  res.set('Cache-Control', 'no-store');
  res.json(users);
});

function updateUsername(req, res) {
  const userId = Number(req.params.id);
  if (!Number.isSafeInteger(userId) || userId < 1) {
    return res.status(400).json({ error: 'A valid user ID is required.' });
  }
  if (Number(req.user.id) !== userId && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'You can only update your own username.' });
  }

  const username = typeof req.body?.username === 'string'
    ? req.body.username.trim().toLowerCase()
    : '';
  if (!/^[a-z0-9_.-]{3,32}$/.test(username)) {
    return res.status(400).json({
      error: 'Username must be 3–32 characters and contain only letters, numbers, dots, underscores, or hyphens.',
    });
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const targetUser = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
    if (!targetUser) {
      db.exec('ROLLBACK');
      return res.status(404).json({ error: 'User account not found.' });
    }

    const duplicateUsername = db.prepare(`
      SELECT id FROM users
      WHERE lower(trim(username)) = ? AND id != ?
    `).get(username, userId);
    if (duplicateUsername) {
      db.exec('ROLLBACK');
      return res.status(409).json({ error: 'That username is already assigned to another user.' });
    }

    db.prepare('UPDATE users SET username = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
      .run(username, userId);
    logAudit(req.user.id, 'UPDATE_USER_USERNAME', 'users', userId, 'User username updated.');
    db.exec('COMMIT');
    return res.json({ message: 'Username updated successfully.', username });
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch (rollbackError) {
      return res.status(500).json({
        error: `Username update failed and database rollback could not complete: ${rollbackError.message}`,
      });
    }
    return res.status(500).json({ error: `Username update failed: ${error.message}` });
  }
}

router.route('/:id/username')
  .put(authenticateToken, updateUsername)
  .patch(authenticateToken, updateUsername);

router.put('/:id/email', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const userId = Number(req.params.id);
  const email = typeof req.body?.email === 'string'
    ? req.body.email.trim().toLowerCase()
    : '';
  if (!Number.isSafeInteger(userId) || userId < 1) {
    return res.status(400).json({ error: 'A valid user ID is required.' });
  }
  if (email.length > 254 || !/^[^\s@]+@(mkau\.edu\.et|gmail\.com)$/i.test(email)) {
    return res.status(400).json({
      error: 'Enter a valid email address ending in @mkau.edu.et or @gmail.com.',
    });
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const targetUser = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
    if (!targetUser) {
      db.exec('ROLLBACK');
      return res.status(404).json({ error: 'User account not found.' });
    }

    const duplicateEmail = db.prepare(`
      SELECT id FROM users
      WHERE lower(trim(email)) = ? AND id != ?
    `).get(email, userId);
    if (duplicateEmail) {
      db.exec('ROLLBACK');
      return res.status(409).json({ error: 'That email is already assigned to another user.' });
    }

    db.prepare('UPDATE users SET email = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
      .run(email, userId);
    db.prepare('DELETE FROM password_reset_codes WHERE user_id = ?').run(userId);
    logAudit(req.user.id, 'UPDATE_USER_EMAIL', 'users', userId, 'User email updated.');
    db.exec('COMMIT');
    return res.json({ message: 'User email updated.', email });
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
});

function updateUserAccount(req, res) {
  const userId = Number(req.params.id);
  if (!Number.isSafeInteger(userId) || userId < 1) {
    return res.status(400).json({ error: 'A valid user ID is required.' });
  }

  const fullName = typeof req.body?.full_name === 'string' ? req.body.full_name.trim() : '';
  const username = typeof req.body?.username === 'string'
    ? req.body.username.trim().toLowerCase()
    : '';
  const submittedEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const email = submittedEmail || null;
  const employeeIdKey = Object.prototype.hasOwnProperty.call(req.body || {}, 'employee_id')
    ? 'employee_id'
    : Object.prototype.hasOwnProperty.call(req.body || {}, 'employeeId')
      ? 'employeeId'
      : null;
  const hasEmployeeId = employeeIdKey !== null;
  const submittedEmployeeId = hasEmployeeId && typeof req.body[employeeIdKey] === 'string'
    ? req.body[employeeIdKey].trim()
    : '';
  const hasPhoneNumber = Object.prototype.hasOwnProperty.call(req.body || {}, 'phone_number');
  if (hasPhoneNumber && req.body.phone_number != null && typeof req.body.phone_number !== 'string') {
    return res.status(400).json({ error: 'Phone number must be text.' });
  }
  const submittedPhoneNumber = hasPhoneNumber && typeof req.body.phone_number === 'string'
    ? req.body.phone_number.trim()
    : '';
  const normalizedSubmittedPhone = submittedPhoneNumber
    ? normalizePhone(submittedPhoneNumber)
    : null;
  if (!normalizedSubmittedPhone) {
    return res.status(400).json({ error: 'Enter a valid Ethiopian mobile phone number.' });
  }
  const role = req.body?.role;
  const status = req.body?.status;
  if (
    !fullName ||
    fullName.length > 200 ||
    /[\u0000-\u001f\u007f]/.test(fullName)
  ) {
    return res.status(400).json({ error: 'Full name is required and must be 200 characters or fewer.' });
  }
  if (!/^[a-z0-9_.-]{3,32}$/.test(username)) {
    return res.status(400).json({
      error: 'Username must be 3–32 characters and contain only letters, numbers, dots, underscores, or hyphens.',
    });
  }
  if (!email || email.length > 254 || !/^[^\s@]+@(mkau\.edu\.et|gmail\.com)$/i.test(email)) {
    return res.status(400).json({
      error: 'A valid email address ending in @mkau.edu.et or @gmail.com is required.',
    });
  }
  if (
    !hasEmployeeId ||
    typeof req.body[employeeIdKey] !== 'string' ||
    !submittedEmployeeId ||
      submittedEmployeeId.length > 64 ||
      /[\u0000-\u001f\u007f]/.test(submittedEmployeeId)
  ) {
    return res.status(400).json({ error: 'Employee ID is required, must be 64 characters or fewer, and contain no control characters.' });
  }
  const employeeId = hasEmployeeId ? submittedEmployeeId || null : undefined;
  if (!ALLOWED_ROLES.includes(role)) {
    return res.status(400).json({ error: 'Choose a valid user role.' });
  }
  if (!['active', 'disabled'].includes(status)) {
    return res.status(400).json({ error: 'Status must be Active or Disabled.' });
  }

  const isActive = status === 'active';
  if (userId === Number(req.user.id) && !isActive) {
    return res.status(400).json({ error: 'You cannot disable your own admin account.' });
  }
  if (userId === Number(req.user.id) && role !== 'admin') {
    return res.status(400).json({ error: 'You cannot remove your own admin role.' });
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const targetUser = db.prepare(`
      SELECT id, username, role, is_active, email, employee_id, phone_number
      FROM users
      WHERE id = ?
    `).get(userId);
    if (!targetUser) {
      db.exec('ROLLBACK');
      return res.status(404).json({ error: 'User account not found.' });
    }

    const duplicateUsername = db.prepare(`
      SELECT id FROM users WHERE lower(trim(username)) = ? AND id != ?
    `).get(username, userId);
    if (duplicateUsername) {
      db.exec('ROLLBACK');
      return res.status(409).json({ error: 'That username is already assigned to another user.' });
    }
    if (email) {
      const duplicateEmail = db.prepare(`
        SELECT id FROM users WHERE lower(trim(email)) = ? AND id != ?
      `).get(email, userId);
      if (duplicateEmail) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'That email is already assigned to another user.' });
      }
    }
    if (employeeId) {
      const duplicateEmployeeId = db.prepare(`
        SELECT id FROM users
        WHERE lower(trim(employee_id)) = lower(trim(?)) AND id != ?
      `).get(employeeId, userId);
      if (duplicateEmployeeId) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'That employee ID is already assigned to another user.' });
      }
      const duplicateStaffEmployeeId = db.prepare(`
        SELECT id FROM university_staff
        WHERE lower(trim(employee_id)) = lower(trim(?))
          AND (user_id IS NULL OR user_id != ?)
        LIMIT 1
      `).get(employeeId, userId);
      if (duplicateStaffEmployeeId) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'That employee ID is already assigned to a university staff record.' });
      }
    }

    const linkedMember = db.prepare(`
      SELECT id, phone, status FROM members WHERE user_id = ?
    `).get(userId);
    let phoneNumber = hasPhoneNumber ? normalizedSubmittedPhone : targetUser.phone_number;
    let memberToLink = null;
    if (role === 'member') {
      let memberPhone = hasPhoneNumber
        ? normalizedSubmittedPhone
        : normalizePhone(targetUser.phone_number);
      if (!hasPhoneNumber && !memberPhone && linkedMember) {
        memberPhone = normalizePhone(linkedMember.phone);
      }
      const link = resolveMemberForUser(userId, memberPhone, linkedMember);
      if (link.error) {
        db.exec('ROLLBACK');
        return res.status(link.status).json({ error: link.error });
      }
      memberToLink = link.member;
      phoneNumber = link.phone;
    }

    const leavesActiveAdminRole =
      targetUser.role === 'admin' &&
      Number(targetUser.is_active) === 1 &&
      (role !== 'admin' || !isActive);
    if (leavesActiveAdminRole) {
      const activeAdmins = db.prepare(`
        SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_active = 1
      `).get().count;
      if (Number(activeAdmins) <= 1) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'The last active admin account must remain active with the Admin role.' });
      }
    }

    db.prepare(`
      UPDATE users
      SET full_name = ?, username = ?, email = ?, employee_id = ?, role = ?, is_active = ?,
          status = ?, phone_number = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      fullName,
      username,
      email,
      employeeId === undefined ? targetUser.employee_id : employeeId,
      role,
      isActive ? 1 : 0,
      isActive ? 'Active' : 'Inactive',
      phoneNumber,
      userId
    );
    if (role === 'member') {
      const linked = db.prepare(`
        UPDATE members
        SET user_id = ?, phone = ?,
            approved_at = CASE
              WHEN lower(trim(status)) IN ('approved', 'active')
                THEN COALESCE(approved_at, CURRENT_TIMESTAMP)
              ELSE approved_at
            END,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND (user_id IS NULL OR user_id = ?)
      `).run(userId, phoneNumber, memberToLink.id, userId);
      if (linked.changes !== 1) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'The member record could not be linked to this user account.' });
      }
    } else if (linkedMember) {
      db.prepare('UPDATE members SET user_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?')
        .run(linkedMember.id, userId);
    }
    db.prepare(`
      UPDATE university_staff SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?
    `).run(isActive ? 'Active' : 'Inactive', userId);
    if (email !== (targetUser.email || null)) {
      db.prepare('DELETE FROM password_reset_codes WHERE user_id = ?').run(userId);
    }
    logAudit(req.user.id, 'UPDATE_USER_ACCOUNT', 'users', userId, `Updated account details for ${username}.`);
    const updatedUser = db.prepare(`
      SELECT id, username, full_name, email, employee_id, phone_number, role, is_active,
        profile_photo_url, created_at
      FROM users WHERE id = ?
    `).get(userId);
    db.exec('COMMIT');
    return res.json({ message: 'User account updated successfully.', user: updatedUser });
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch (rollbackError) {
      return res.status(500).json({
        error: `User account update failed and database rollback could not complete: ${rollbackError.message}`,
      });
    }
    if (/UNIQUE constraint failed: users\.(username|email)/i.test(error.message)) {
      return res.status(409).json({ error: 'Username or email is already assigned to another user.' });
    }
    if (/idx_users_employee_id/i.test(error.message)) {
      return res.status(409).json({ error: 'That employee ID is already assigned to another user.' });
    }
    return res.status(500).json({ error: `User account could not be updated: ${error.message}` });
  }
}

router.route('/:id')
  .put(authenticateToken, authorizeRoles('admin'), updateUserAccount)
  .patch(authenticateToken, authorizeRoles('admin'), updateUserAccount);

function nextEmployeeId() {
  const existingEmployeeIds = db.prepare(`
    SELECT employee_id FROM users WHERE employee_id IS NOT NULL
    UNION ALL
    SELECT employee_id FROM university_staff WHERE employee_id IS NOT NULL
  `).all();
  let highestNumber = 0;
  for (const { employee_id: employeeId } of existingEmployeeIds) {
    const match = typeof employeeId === 'string' && employeeId.trim().match(/^MAU(\d+)$/i);
    if (match) highestNumber = Math.max(highestNumber, Number(match[1]));
  }
  if (!Number.isSafeInteger(highestNumber + 1)) {
    throw new Error('The next MAU employee ID exceeds the supported numeric range.');
  }

  let nextNumber = highestNumber + 1;
  let candidate;
  const isAssigned = db.prepare(`
    SELECT 1 FROM users WHERE lower(trim(employee_id)) = lower(trim(?))
    UNION ALL
    SELECT 1 FROM university_staff WHERE lower(trim(employee_id)) = lower(trim(?))
    LIMIT 1
  `);
  while (true) {
    candidate = `MAU${String(nextNumber).padStart(5, '0')}`;
    if (!isAssigned.get(candidate, candidate)) return candidate;
    nextNumber += 1;
    if (!Number.isSafeInteger(nextNumber)) {
      throw new Error('The next MAU employee ID exceeds the supported numeric range.');
    }
  }
}

router.post('/', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const body = req.body || {};
  const { username, password, full_name, role } = body;
  if (
    typeof username !== 'string' ||
    typeof password !== 'string' ||
    typeof full_name !== 'string' ||
    !username.trim() ||
    !password ||
    !full_name.trim() ||
    !ALLOWED_ROLES.includes(role)
  ) {
    return res.status(400).json({ error: 'Valid full name, username, password, and role are required.' });
  }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!email || email.length > 254 || !/^[^\s@]+@(mkau\.edu\.et|gmail\.com)$/i.test(email)) {
    return res.status(400).json({
      error: 'A valid email address ending in @mkau.edu.et or @gmail.com is required.',
    });
  }
  if (body.phone_number != null && typeof body.phone_number !== 'string') {
    return res.status(400).json({ error: 'Phone number must be text.' });
  }
  const submittedPhoneNumber = typeof body.phone_number === 'string'
    ? body.phone_number.trim()
    : '';
  const normalizedPhone = submittedPhoneNumber ? normalizePhone(submittedPhoneNumber) : null;
  if (!normalizedPhone) {
    return res.status(400).json({ error: 'Enter a valid Ethiopian mobile phone number.' });
  }
  const cleanUsername = username.trim();
  const cleanFullName = full_name.trim();
  const submittedEmployeeId = body.employee_id ?? body.employeeId;
  if (
    typeof submittedEmployeeId !== 'string' ||
    !submittedEmployeeId.trim() ||
      submittedEmployeeId.trim().length > 64 ||
      /[\u0000-\u001f\u007f]/.test(submittedEmployeeId)
  ) {
    return res.status(400).json({ error: 'Employee ID is required, must be 64 characters or fewer, and contain no control characters.' });
  }
  const cleanEmployeeId = submittedEmployeeId.trim();

  db.exec('BEGIN IMMEDIATE');
  try {
    const existing = db.prepare(`
      SELECT id FROM users WHERE lower(trim(username)) = lower(trim(?))
    `).get(cleanUsername);
    if (existing) {
      db.exec('ROLLBACK');
      return res.status(409).json({ error: 'Username already exists.' });
    }
    const pendingApplicationUsername = db.prepare(`
      SELECT id FROM members
      WHERE status = 'pending' AND lower(trim(application_username)) = lower(trim(?))
      LIMIT 1
    `).get(cleanUsername);
    if (pendingApplicationUsername) {
      db.exec('ROLLBACK');
      return res.status(409).json({
        error: 'This username is reserved by a pending membership application. The account will be created after Chairperson approval.',
      });
    }

    const existingEmail = db.prepare(`
      SELECT id FROM users WHERE lower(trim(email)) = lower(trim(?))
    `).get(email);
    if (existingEmail) {
      db.exec('ROLLBACK');
      return res.status(409).json({ error: 'That email is already assigned to another user.' });
    }

    let memberToLink = null;
    if (role === 'member') {
      const link = resolveMemberForUser(null, normalizedPhone);
      if (link.error) {
        db.exec('ROLLBACK');
        return res.status(link.status).json({ error: link.error });
      }
      memberToLink = link.member;
    }

    const employeeId = cleanEmployeeId;
    if (employeeId) {
      const duplicateEmployeeId = db.prepare(`
        SELECT 1 FROM users WHERE lower(trim(employee_id)) = lower(trim(?))
        UNION ALL
        SELECT 1 FROM university_staff WHERE lower(trim(employee_id)) = lower(trim(?))
        LIMIT 1
      `).get(employeeId, employeeId);
      if (duplicateEmployeeId) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'That employee ID is already assigned to a user or staff record.' });
      }
    }

    const hash = bcrypt.hashSync(password, 10);
    const result = db.prepare(`
      INSERT INTO users (username, password_hash, full_name, email, employee_id, role, phone_number)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(cleanUsername, hash, cleanFullName, email, employeeId, role, normalizedPhone);
    const newId = Number(result.lastInsertRowid);
    if (memberToLink) {
      const linked = db.prepare(`
        UPDATE members
        SET user_id = ?, phone = ?, approved_at = COALESCE(approved_at, CURRENT_TIMESTAMP),
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND user_id IS NULL
          AND lower(trim(status)) IN ('approved', 'active')
      `).run(newId, normalizedPhone, memberToLink.id);
      if (linked.changes !== 1) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'The member record could not be linked to this user account.' });
      }
    }
    const createdUser = db.prepare(`
      SELECT id, username, full_name, email, employee_id, phone_number, role, is_active,
        profile_photo_url, created_at
      FROM users WHERE id = ?
    `).get(newId);
    const nextEmployeeIdValue = nextEmployeeId();
    logAudit(req.user.id, 'CREATE_USER', 'users', newId, `Created ${role} user: ${cleanUsername}`);
    db.exec('COMMIT');
    return res.status(201).json({
      message: employeeId
        ? `User account created with employee ID ${employeeId}.`
        : 'Member user account created and linked to the approved member record.',
      user: createdUser,
      next_employee_id: nextEmployeeIdValue,
      ...createdUser,
    });
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch (rollbackError) {
      return res.status(500).json({
        error: `User account creation failed and database rollback could not complete: ${rollbackError.message}`,
      });
    }
    if (/UNIQUE constraint failed: users\.username/i.test(error.message)) {
      return res.status(409).json({ error: 'Username already exists.' });
    }
    if (/idx_users_employee_id|idx_university_staff_employee_id/i.test(error.message)) {
      return res.status(409).json({ error: 'That employee ID is already assigned to a user or staff record.' });
    }
    return res.status(500).json({ error: `User account could not be created: ${error.message}` });
  }
});

router.patch('/:id/status', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const userId = Number(req.params.id);
  if (userId === req.user.id) {
    return res.status(400).json({ error: 'You cannot deactivate your own admin account.' });
  }
  const { is_active } = req.body;
  if (typeof is_active !== 'boolean') {
    return res.status(400).json({ error: 'Account status must be true or false.' });
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    const accountStatus = is_active ? 'Active' : 'Inactive';
    const result = db.prepare(`
      UPDATE users SET is_active = ?, status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
    `)
      .run(is_active ? 1 : 0, accountStatus, userId);
    if (!result.changes) {
      db.exec('ROLLBACK');
      return res.status(404).json({ error: 'User account not found.' });
    }
    db.prepare(`
      UPDATE university_staff SET status = ?, updated_at = CURRENT_TIMESTAMP
      WHERE user_id = ?
    `).run(is_active ? 'Active' : 'Inactive', userId);
    logAudit(req.user.id, 'TOGGLE_USER_STATUS', 'users', userId, `is_active=${is_active ? 1 : 0}`);
    db.exec('COMMIT');
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch (rollbackError) {
      return res.status(500).json({
        error: `Account status could not be updated, and the database rollback failed: ${rollbackError.message}`,
      });
    }
    return res.status(500).json({ error: `Account status could not be updated: ${error.message}` });
  }
  res.json({ message: `User account ${is_active ? 'activated' : 'deactivated'}.` });
});

router.patch('/:id/role', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const userId = Number(req.params.id);
  const { role } = req.body;
  if (!Number.isSafeInteger(userId) || userId < 1) {
    return res.status(400).json({ error: 'A valid user ID is required.' });
  }
  if (!ALLOWED_ROLES.includes(role)) {
    return res.status(400).json({ error: 'Invalid role selected.' });
  }
  if (userId === req.user.id && role !== 'admin') {
    return res.status(400).json({ error: 'You cannot remove your own admin role.' });
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const targetUser = db.prepare(`
      SELECT id, phone_number FROM users WHERE id = ?
    `).get(userId);
    if (!targetUser) {
      db.exec('ROLLBACK');
      return res.status(404).json({ error: 'User account not found.' });
    }

    const linkedMember = db.prepare(`
      SELECT id, phone, status FROM members WHERE user_id = ?
    `).get(userId);
    let memberToLink = null;
    let phoneNumber = targetUser.phone_number;
    if (role === 'member') {
      const link = resolveMemberForUser(
        userId,
        normalizePhone(targetUser.phone_number) || linkedMember?.phone,
        linkedMember
      );
      if (link.error) {
        db.exec('ROLLBACK');
        return res.status(link.status).json({ error: link.error });
      }
      memberToLink = link.member;
      phoneNumber = link.phone;
    }

    db.prepare(`
      UPDATE users SET role = ?, phone_number = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
    `).run(role, phoneNumber, userId);
    if (role === 'member') {
      const linked = db.prepare(`
        UPDATE members
        SET user_id = ?, phone = ?,
            approved_at = CASE
              WHEN lower(trim(status)) IN ('approved', 'active')
                THEN COALESCE(approved_at, CURRENT_TIMESTAMP)
              ELSE approved_at
            END,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND (user_id IS NULL OR user_id = ?)
      `).run(userId, phoneNumber, memberToLink.id, userId);
      if (linked.changes !== 1) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'The member record could not be linked to this user account.' });
      }
    } else if (linkedMember) {
      db.prepare('UPDATE members SET user_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?')
        .run(linkedMember.id, userId);
    }
    logAudit(req.user.id, 'UPDATE_USER_ROLE', 'users', userId, `Assigned role: ${role}`);
    db.exec('COMMIT');
    return res.json({ message: `User role updated to ${role}.` });
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch (rollbackError) {
      return res.status(500).json({
        error: `User role update failed and database rollback could not complete: ${rollbackError.message}`,
      });
    }
    return res.status(500).json({ error: `User role could not be updated: ${error.message}` });
  }
});

router.patch('/:id/reset-password', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const userId = Number(req.params.id);
  if (!Number.isSafeInteger(userId) || userId < 1) {
    return res.status(400).json({ error: 'A valid user ID is required.' });
  }

  const requestedPassword = req.body?.newPassword;
  if (requestedPassword !== undefined && (
    typeof requestedPassword !== 'string' || requestedPassword.length < 6
  )) {
    return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  }
  const temporaryPassword = requestedPassword ?? randomBytes(18).toString('base64url');
  const hash = bcrypt.hashSync(temporaryPassword, 10);
  let transactionStarted = false;
  try {
    db.exec('BEGIN IMMEDIATE');
    transactionStarted = true;
    const targetUser = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
    if (!targetUser) {
      db.exec('ROLLBACK');
      transactionStarted = false;
      return res.status(404).json({ error: 'User account not found.' });
    }

    const userColumns = new Set(
      db.prepare('PRAGMA table_info(users)').all().map((column) => column.name)
    );
    if (!userColumns.has('password_hash')) {
      throw new Error('The users table is missing the password_hash column.');
    }
    const updatedAtClause = userColumns.has('updated_at') ? ', updated_at = CURRENT_TIMESTAMP' : '';
    const updated = db.prepare(`
      UPDATE users SET password_hash = ?${updatedAtClause} WHERE id = ?
    `).run(hash, userId);
    if (updated.changes !== 1) {
      throw new Error('The user password could not be updated.');
    }

    const hasResetCodeTable = db.prepare(`
      SELECT 1 AS exists_flag
      FROM sqlite_master
      WHERE type = 'table' AND name = 'password_reset_codes'
    `).get();
    if (hasResetCodeTable) {
      db.prepare('DELETE FROM password_reset_codes WHERE user_id = ?').run(userId);
    }
    logAudit(req.user.id, 'ADMIN_RESET_PASSWORD', 'users', userId, 'Admin generated a temporary password.');
    db.exec('COMMIT');
    transactionStarted = false;
    return res.json({
      message: 'Temporary password generated and saved. Share it securely with the user.',
      temporaryPassword,
    });
  } catch (error) {
    if (transactionStarted) {
      try {
        db.exec('ROLLBACK');
      } catch (rollbackError) {
        console.error('Password reset rollback failed:', rollbackError);
        return res.status(500).json({
          error: 'Password reset failed and the database could not roll back the change.',
        });
      }
    }
    console.error('Password reset failed:', error);
    return res.status(500).json({ error: 'Password reset failed. Check the backend logs for details.' });
  }
});

function deleteUsersTransaction(ids, actorUserId) {
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const userId of ids) {
      const targetUser = db.prepare('SELECT id, username FROM users WHERE id = ?').get(userId);
      if (!targetUser) {
        const error = new Error(`User ${userId} not found.`);
        error.status = 404;
        throw error;
      }
      if (Number(userId) === Number(actorUserId) || targetUser.username === 'admin') {
        const error = new Error('You cannot delete the current admin or the bootstrap admin account.');
        error.status = 400;
        throw error;
      }

      const linkedMember = db.prepare('SELECT id FROM members WHERE user_id = ?').get(userId);
      if (linkedMember) {
        deleteMemberRecords(linkedMember.id, actorUserId, { deleteLinkedUser: false });
      }

      unlinkUserReferences(userId);
      db.prepare('DELETE FROM users WHERE id = ?').run(userId);
      insertAuditLog(
        actorUserId,
        'DELETE_USER',
        'users',
        userId,
        `Deleted user account: ${targetUser.username}`
      );
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

router.delete('/:id', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const ids = normalizeIds([req.params.id]);
  if (!ids) return res.status(400).json({ error: 'A valid user ID is required.' });

  let transactionStarted = false;
  try {
    const [userId] = ids;
    db.exec('BEGIN IMMEDIATE');
    transactionStarted = true;
    const targetUser = db.prepare(`
      SELECT id, username, role, is_active FROM users WHERE id = ?
    `).get(userId);
    if (!targetUser) {
      db.exec('ROLLBACK');
      transactionStarted = false;
      return res.status(404).json({ error: 'User account not found.' });
    }
    if (userId === Number(req.user.id)) {
      db.exec('ROLLBACK');
      transactionStarted = false;
      return res.status(400).json({ error: 'You cannot delete your own account.' });
    }
    if (targetUser.username === 'admin') {
      db.exec('ROLLBACK');
      transactionStarted = false;
      return res.status(400).json({ error: 'The bootstrap admin account cannot be deleted. Disable another account instead.' });
    }
    if (targetUser.role === 'admin' && Number(targetUser.is_active) === 1) {
      const activeAdmins = db.prepare(`
        SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_active = 1
      `).get().count;
      if (Number(activeAdmins) <= 1) {
        db.exec('ROLLBACK');
        transactionStarted = false;
        return res.status(409).json({ error: 'The last active admin account cannot be deleted.' });
      }
    }
    const linkedMember = db.prepare('SELECT id FROM members WHERE user_id = ? LIMIT 1').get(userId);
    if (linkedMember) {
      db.exec('ROLLBACK');
      transactionStarted = false;
      return res.status(409).json({
        error: 'This account is linked to a SACCO member record and cannot be permanently deleted without removing member history. Disable it instead.',
      });
    }
    const hasAuditHistory = db.prepare(`
      SELECT 1 AS exists_flag
      FROM audit_logs
      WHERE user_id = ?
      UNION ALL
      SELECT 1 AS exists_flag
      FROM system_logs
      WHERE user_id = ?
      LIMIT 1
    `).get(userId, userId);
    if (hasAuditHistory) {
      db.exec('ROLLBACK');
      transactionStarted = false;
      return res.status(409).json({
        error: 'This account has audit or system history that must remain attributable and cannot be permanently deleted. Disable it instead.',
      });
    }

    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    insertAuditLog(
      req.user.id,
      'DELETE_USER',
      'users',
      userId,
      `Deleted user account: ${targetUser.username}`
    );
    db.exec('COMMIT');
    transactionStarted = false;
    res.json({ message: 'User deleted successfully.', deleted: ids.length });
  } catch (error) {
    if (transactionStarted) {
      try {
        db.exec('ROLLBACK');
      } catch (rollbackError) {
        return res.status(500).json({
          error: `User deletion failed and database rollback could not complete: ${rollbackError.message}`,
        });
      }
    }
    const hasForeignKeyError = /FOREIGN KEY constraint failed/i.test(error.message);
    res.status(hasForeignKeyError ? 409 : error.status || 500).json({
      error: hasForeignKeyError
        ? 'This account is still referenced by SACCO records and cannot be permanently deleted. Disable it instead.'
        : error.message,
    });
  }
});

router.post('/bulk-delete', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const ids = normalizeIds(req.body?.ids);
  if (!ids) return res.status(400).json({ error: 'A non-empty list of valid user IDs is required.' });

  try {
    deleteUsersTransaction(ids, req.user.id);
    res.json({ message: `${ids.length} user(s) deleted successfully.`, deleted: ids.length });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

module.exports = router;