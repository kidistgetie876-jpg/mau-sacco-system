const express = require('express');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');
const { getSetting } = require('../utils/settingsHelper');

const router = express.Router();

router.get('/:memberId/passbook', authenticateToken, (req, res) => {
  if (req.user.role === 'admin') {
    return res.status(403).json({ error: 'System Admin cannot access member financial passbooks.' });
  }

  const memberId = Number(req.params.memberId);
  const member = db.prepare('SELECT * FROM members WHERE id = ?').get(memberId);
  if (!member) return res.status(404).json({ error: 'Member not found.' });

  if (req.user.role === 'member' && member.user_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only view your own passbook.' });
  }

  const transactions = db
    .prepare(`
      SELECT pt.*, u.full_name AS recorded_by_name
      FROM passbook_transactions pt
      LEFT JOIN users u ON pt.recorded_by = u.id
      WHERE pt.member_id = ?
      ORDER BY pt.id DESC
    `)
    .all(memberId);

  res.json({ member, transactions });
});

router.post('/transaction', authenticateToken, authorizeRoles('accountant'), (req, res) => {
  const { member_id, account_type, tx_type, amount, share_qty, payment_method, payroll_period, remarks } =
    req.body;

  const member = db.prepare('SELECT * FROM members WHERE id = ?').get(Number(member_id));
  if (!member) return res.status(404).json({ error: 'Member not found.' });
  if (member.status !== 'active') return res.status(400).json({ error: 'Member is not active.' });

  if (account_type === 'regular_saving' && tx_type === 'withdrawal') {
    return res.status(400).json({
      error: 'Regular saving cannot be withdrawn while membership is active.',
    });
  }

  const shareUnitPrice = getSetting('share_unit_price', 100);
  const qty = Number(share_qty || 0);
  const txAmount = account_type === 'share' && qty > 0 ? qty * shareUnitPrice : Number(amount);

  if (!txAmount || txAmount <= 0) {
    return res.status(400).json({ error: 'Amount must be greater than zero.' });
  }

  let currentBalance = 0;
  let balanceColumn = '';
  if (account_type === 'regular_saving') {
    currentBalance = member.regular_saving_balance;
    balanceColumn = 'regular_saving_balance';
  } else if (account_type === 'non_regular_saving') {
    currentBalance = member.non_regular_saving_balance;
    balanceColumn = 'non_regular_saving_balance';
  } else if (account_type === 'share') {
    currentBalance = member.share_balance;
    balanceColumn = 'share_balance';
  } else {
    return res.status(400).json({ error: 'Invalid account type.' });
  }

  if (tx_type === 'withdrawal' && txAmount > currentBalance) {
    return res.status(400).json({ error: 'Insufficient balance for withdrawal.' });
  }

  const newBalance = tx_type === 'withdrawal' ? currentBalance - txAmount : currentBalance + txAmount;

  db.exec('BEGIN');
  try {
    db.prepare(`UPDATE members SET ${balanceColumn} = ? WHERE id = ?`).run(newBalance, member.id);
    if (account_type === 'share' && qty > 0) {
      const newQty = tx_type === 'withdrawal' ? member.share_count - qty : member.share_count + qty;
      db.prepare('UPDATE members SET share_count = ? WHERE id = ?').run(newQty, member.id);
    }

    db.prepare(`
      INSERT INTO passbook_transactions (
        member_id, account_type, tx_type, unit_share_price, share_qty,
        amount, balance_after, payment_method, payroll_period, remarks, recorded_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      member.id,
      account_type,
      tx_type,
      account_type === 'share' ? shareUnitPrice : 0,
      qty,
      txAmount,
      newBalance,
      payment_method || 'payroll_deduction',
      payroll_period || null,
      remarks || null,
      req.user.id
    );

    db.exec('COMMIT');
    logAudit(req.user.id, 'PASSBOOK_TX', 'members', member.id, `${account_type} ${tx_type}: ${txAmount}`);
    res.status(201).json({ message: 'Transaction recorded.', balance_after: newBalance });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

router.post('/run-monthly-interest', authenticateToken, authorizeRoles('accountant'), (req, res) => {
  const { payroll_period } = req.body;
  const annualRate = getSetting('saving_interest_rate', 7);
  const monthlyRate = annualRate / 100 / 12;

  const activeMembers = db
    .prepare("SELECT * FROM members WHERE status = 'active' AND regular_saving_balance > 0")
    .all();

  db.exec('BEGIN');
  try {
    let totalInterestPaid = 0;
    for (const m of activeMembers) {
      const interest = Number((m.regular_saving_balance * monthlyRate).toFixed(2));
      if (interest <= 0) continue;
      const newBal = Number((m.regular_saving_balance + interest).toFixed(2));

      db.prepare('UPDATE members SET regular_saving_balance = ? WHERE id = ?').run(newBal, m.id);
      db.prepare(`
        INSERT INTO passbook_transactions (
          member_id, account_type, tx_type, amount, balance_after,
          payment_method, payroll_period, remarks, recorded_by
        ) VALUES (?, 'regular_saving', 'interest', ?, ?, 'system', ?, ?, ?)
      `).run(
        m.id,
        interest,
        newBal,
        payroll_period || null,
        `Monthly saving interest (${annualRate}% p.a.)`,
        req.user.id
      );
      totalInterestPaid += interest;
    }
    db.exec('COMMIT');
    logAudit(
      req.user.id,
      'MONTHLY_INTEREST_RUN',
      'passbook_transactions',
      null,
      `Applied ${annualRate}% interest to ${activeMembers.length} members`
    );
    res.json({
      message: 'Monthly saving interest applied.',
      members_credited: activeMembers.length,
      total_interest_etb: Number(totalInterestPaid.toFixed(2)),
    });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;