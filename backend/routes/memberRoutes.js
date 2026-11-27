const express = require('express');
const bcrypt = require('bcryptjs');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');
const { getSetting } = require('../utils/settingsHelper');

const router = express.Router();

// List members
router.get(
  '/',
  authenticateToken,
  authorizeRoles('admin', 'chairperson', 'accountant', 'loan_committee', 'auditor'),
  (req, res) => {
    const members = db.prepare('SELECT * FROM members ORDER BY id DESC').all();
    res.json(members);
  }
);

// Register a new member (Accountant or Chairperson only)
router.post(
  '/',
  authenticateToken,
  authorizeRoles('chairperson', 'accountant'),
  (req, res) => {
    const {
      username,
      password,
      ledger_no,
      full_name,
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
      initial_shares,
      auto_approve,
    } = req.body;

    if (!full_name || !phone || !department || !monthly_salary || !username) {
      return res.status(400).json({ error: 'Required member fields are missing.' });
    }

    const regFee = getSetting('registration_fee', 50);
    const shareUnitPrice = getSetting('share_unit_price', 100);
    const shareQty = Number(initial_shares || 0);
    const shareAmount = shareQty * shareUnitPrice;

    db.exec('BEGIN');
    try {
      const existingUser = db.prepare('SELECT id FROM users WHERE username = ?').get(username.trim());
      if (existingUser) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'Username already exists.' });
      }

      const hash = bcrypt.hashSync(password || '123456', 10);
      const userRes = db
        .prepare('INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, ?)')
        .run(username.trim(), hash, full_name.trim(), 'member');
      const userId = Number(userRes.lastInsertRowid);

      const countRow = db.prepare('SELECT COUNT(*) AS count FROM members').get();
      const memberCode = `MAU-${String(countRow.count + 1).padStart(4, '0')}`;
      const status = auto_approve && req.user.role === 'chairperson' ? 'active' : 'pending';

      const memRes = db
        .prepare(`
          INSERT INTO members (
            user_id, ledger_no, member_code, full_name, phone, email, department,
            staff_category, employment_type, monthly_salary, monthly_regular_saving,
            registration_fee, bank_account, beneficiary_name, beneficiary_relation,
            share_count, share_balance, status, approved_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          userId,
          ledger_no || null,
          memberCode,
          full_name.trim(),
          phone.trim(),
          email || null,
          department.trim(),
          staff_category || 'academic',
          employment_type || 'permanent',
          Number(monthly_salary),
          Number(monthly_regular_saving || 100),
          regFee,
          bank_account || null,
          beneficiary_name || null,
          beneficiary_relation || null,
          shareQty,
          shareAmount,
          status,
          status === 'active' ? req.user.id : null
        );

      const memberId = Number(memRes.lastInsertRowid);

      db.prepare(`
        INSERT INTO financial_ledger (entry_type, category, amount, description, recorded_by)
        VALUES ('income', 'registration_fee', ?, ?, ?)
      `).run(regFee, `Registration fee for ${memberCode} (${full_name})`, req.user.id);

      if (shareQty > 0) {
        db.prepare(`
          INSERT INTO passbook_transactions (
            member_id, account_type, tx_type, unit_share_price, share_qty,
            amount, balance_after, payment_method, remarks, recorded_by
          ) VALUES (?, 'share', 'deposit', ?, ?, ?, ?, 'bank_transfer', 'Initial share purchase', ?)
        `).run(memberId, shareUnitPrice, shareQty, shareAmount, shareAmount, req.user.id);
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
    ledger_no,
    phone,
    department,
    staff_category,
    employment_type,
    monthly_salary,
    monthly_regular_saving,
    bank_account,
    beneficiary_name,
    beneficiary_relation,
  } = req.body;

  if (!full_name || !phone || !department || !monthly_salary) {
    return res.status(400).json({ error: 'Required fields are missing.' });
  }

  db.prepare(`
    UPDATE members
    SET full_name = ?, ledger_no = ?, phone = ?, department = ?,
        staff_category = ?, employment_type = ?, monthly_salary = ?,
        monthly_regular_saving = ?, bank_account = ?, beneficiary_name = ?, beneficiary_relation = ?
    WHERE id = ?
  `).run(
    full_name.trim(),
    ledger_no || null,
    phone.trim(),
    department.trim(),
    staff_category,
    employment_type,
    Number(monthly_salary),
    Number(monthly_regular_saving || 100),
    bank_account || null,
    beneficiary_name || null,
    beneficiary_relation || null,
    memberId
  );

  logAudit(req.user.id, 'UPDATE_MEMBER', 'members', memberId, `Updated profile for member ID ${memberId}`);
  res.json({ message: 'Member profile updated successfully.' });
});

// Approve / update member status (Chairperson only)
router.patch('/:id/approve', authenticateToken, authorizeRoles('chairperson'), (req, res) => {
  const memberId = Number(req.params.id);
  const { status } = req.body;
  if (!['active', 'suspended', 'resigned'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status.' });
  }

  db.prepare('UPDATE members SET status = ?, approved_by = ? WHERE id = ?').run(
    status,
    req.user.id,
    memberId
  );
  logAudit(req.user.id, 'UPDATE_MEMBER_STATUS', 'members', memberId, `Status changed to ${status}`);
  res.json({ message: `Member status updated to ${status}.` });
});

// 3-Strike Warning (Accountant or Chairperson)
router.post('/:id/warn', authenticateToken, authorizeRoles('accountant', 'chairperson'), (req, res) => {
  const memberId = Number(req.params.id);
  const { reason, notes } = req.body;
  const member = db.prepare('SELECT * FROM members WHERE id = ?').get(memberId);
  if (!member) return res.status(404).json({ error: 'Member not found.' });

  const maxWarnings = getSetting('max_warnings_before_dismissal', 3);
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