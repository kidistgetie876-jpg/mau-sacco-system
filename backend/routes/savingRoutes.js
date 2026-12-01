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

  const savingTransactions = db
    .prepare(`
      SELECT pt.*, u.full_name AS recorded_by_name
      FROM passbook_transactions pt
      LEFT JOIN users u ON pt.recorded_by = u.id
      WHERE pt.member_id = ?
      ORDER BY pt.id DESC
    `)
    .all(memberId);

  const registrationFeeTransactions = db.prepare(`
    SELECT fl.id, fl.member_id, 'registration_fee' AS account_type,
      'payment' AS tx_type, 0 AS unit_share_price, 0 AS share_qty,
      fl.amount, NULL AS balance_after, 'system' AS payment_method,
      NULL AS payroll_period, fl.bank_reference AS reference_no,
      fl.description AS remarks, fl.recorded_by, fl.entry_date AS tx_date,
      u.full_name AS recorded_by_name
    FROM financial_ledger fl
    LEFT JOIN users u ON fl.recorded_by = u.id
    WHERE fl.member_id = ? AND fl.category = 'registration_fee' AND fl.entry_type = 'income'
    ORDER BY fl.entry_date DESC, fl.id DESC
  `).all(memberId).map((transaction) => ({
    ...transaction,
    id: `registration-fee-${transaction.id}`,
  }));
  const transactions = [...savingTransactions, ...registrationFeeTransactions]
    .sort((a, b) => String(b.tx_date).localeCompare(String(a.tx_date)) || String(b.id).localeCompare(String(a.id)));

  res.json({ member, transactions });
});

router.post('/transaction', authenticateToken, authorizeRoles('accountant', 'member'), (req, res) => {
  const {
    member_id, account_type, tx_type, amount, share_qty, payment_method,
    payroll_period, reference_no, remarks,
  } = req.body;
  const memberId = Number(member_id);
  if (!Number.isInteger(memberId) || memberId <= 0) {
    return res.status(400).json({ error: 'A valid member_id is required.' });
  }
  if (!['regular_saving', 'non_regular_saving', 'share'].includes(account_type)) {
    return res.status(400).json({ error: 'Invalid account type.' });
  }
  if (!['deposit', 'withdrawal'].includes(tx_type)) {
    return res.status(400).json({ error: 'Transaction type must be deposit or withdrawal.' });
  }
  if (
    req.user.role === 'member' &&
    (account_type !== 'share' || tx_type !== 'deposit')
  ) {
    return res.status(403).json({ error: 'Members can only purchase shares through this endpoint.' });
  }
  const method = payment_method || 'payroll_deduction';
  if (!['payroll_deduction', 'bank_transfer', 'system'].includes(method)) {
    return res.status(400).json({ error: 'Invalid payment method.' });
  }
  if (req.user.role === 'member' && method !== 'bank_transfer') {
    return res.status(400).json({ error: 'Member share purchases must use bank transfer.' });
  }
  const savingSetting = {
    regular_saving: 'enable_regular_saving',
    non_regular_saving: 'enable_non_regular_saving',
  }[account_type];
  if (savingSetting && getSetting(savingSetting, 1) !== 1) {
    return res.status(400).json({ error: 'This saving type is disabled in system settings.' });
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const member = db.prepare('SELECT * FROM members WHERE id = ?').get(memberId);
    if (!member) {
      db.exec('ROLLBACK');
      return res.status(404).json({ error: 'Member not found.' });
    }
    if (req.user.role === 'member' && Number(member.user_id) !== Number(req.user.id)) {
      db.exec('ROLLBACK');
      return res.status(403).json({ error: 'You can only purchase shares for your own account.' });
    }
    if (member.status !== 'active') {
      db.exec('ROLLBACK');
      return res.status(400).json({ error: 'Member is not active.' });
    }
    if (account_type === 'regular_saving' && tx_type === 'deposit' && member.share_count < 1) {
      db.exec('ROLLBACK');
      return res.status(400).json({
        error: 'Member must purchase at least 1 share before starting regular saving.',
      });
    }
    if (account_type === 'regular_saving' && tx_type === 'withdrawal') {
      db.exec('ROLLBACK');
      return res.status(400).json({
        error: 'Regular saving cannot be withdrawn while membership is active.',
      });
    }

    const shareUnitPrice = getSetting('share_unit_price', 100);
    const qty = account_type === 'share' ? Number(share_qty) : 0;
    if (account_type === 'share' && (!Number.isSafeInteger(qty) || qty <= 0)) {
      db.exec('ROLLBACK');
      return res.status(400).json({ error: 'Share quantity must be a positive whole number.' });
    }
    const rawAmount = account_type === 'share' ? qty * shareUnitPrice : Number(amount);
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      db.exec('ROLLBACK');
      return res.status(400).json({ error: 'Amount must be greater than zero.' });
    }
    const txAmount = Number(rawAmount.toFixed(2));
    if (txAmount <= 0) {
      db.exec('ROLLBACK');
      return res.status(400).json({ error: 'Amount must be at least 0.01 ETB.' });
    }

    const balanceColumns = {
      regular_saving: 'regular_saving_balance',
      non_regular_saving: 'non_regular_saving_balance',
      share: 'share_balance',
    };
    const balanceColumn = balanceColumns[account_type];
    const currentBalance = member[balanceColumn];
    if (account_type === 'share' && tx_type === 'withdrawal' && qty > member.share_count) {
      db.exec('ROLLBACK');
      return res.status(400).json({ error: 'Insufficient share balance for withdrawal.' });
    }
    if (tx_type === 'withdrawal' && txAmount > currentBalance) {
      db.exec('ROLLBACK');
      return res.status(400).json({ error: 'Insufficient balance for withdrawal.' });
    }
    const newBalance = Number(
      (tx_type === 'withdrawal' ? currentBalance - txAmount : currentBalance + txAmount).toFixed(2)
    );

    db.prepare(`UPDATE members SET ${balanceColumn} = ? WHERE id = ?`).run(newBalance, member.id);
    if (account_type === 'share' && qty > 0) {
      const newQty = tx_type === 'withdrawal' ? member.share_count - qty : member.share_count + qty;
      db.prepare('UPDATE members SET share_count = ? WHERE id = ?').run(newQty, member.id);
    }

    db.prepare(`
      INSERT INTO passbook_transactions (
        member_id, account_type, tx_type, unit_share_price, share_qty,
        amount, balance_after, payment_method, payroll_period, reference_no, remarks, recorded_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      member.id,
      account_type,
      tx_type,
      account_type === 'share' ? shareUnitPrice : 0,
      qty,
      txAmount,
      newBalance,
      method,
      payroll_period || null,
      reference_no || null,
      remarks || null,
      req.user.id
    );

    if (account_type === 'share' && tx_type === 'deposit') {
      db.prepare(`
        INSERT INTO financial_ledger (
          entry_type, category, amount, description, bank_reference, recorded_by, member_id
        ) VALUES ('income', 'share_capital', ?, ?, ?, ?, ?)
      `).run(
        txAmount,
        `Share capital purchase (${qty} share${qty === 1 ? '' : 's'}) for ${member.member_code} (${member.full_name})`,
        reference_no || null,
        req.user.id,
        member.id
      );
    }

    logAudit(req.user.id, 'PASSBOOK_TX', 'members', member.id, `${account_type} ${tx_type}: ${txAmount}`);
    db.exec('COMMIT');
    res.status(201).json({ message: 'Transaction recorded.', amount: txAmount, balance_after: newBalance });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

router.patch(
  '/:memberId/saving-plan',
  authenticateToken,
  authorizeRoles('accountant', 'member'),
  (req, res) => {
    const memberId = Number(req.params.memberId);
    if (!Number.isInteger(memberId) || memberId <= 0) {
      return res.status(400).json({ error: 'A valid member ID is required.' });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      const member = db.prepare('SELECT * FROM members WHERE id = ?').get(memberId);
      if (!member) {
        db.exec('ROLLBACK');
        return res.status(404).json({ error: 'Member not found.' });
      }
      if (req.user.role === 'member' && Number(member.user_id) !== Number(req.user.id)) {
        db.exec('ROLLBACK');
        return res.status(403).json({ error: 'You can only update your own saving plan.' });
      }
      if (member.status !== 'active') {
        db.exec('ROLLBACK');
        return res.status(400).json({ error: 'Only active members can start a saving plan.' });
      }
      const rawSavingPlan = req.body.monthly_regular_saving;
      const monthlyRegularSaving = Number(rawSavingPlan);
      const savingType = req.body.account_type || 'regular_saving';
      const interestPreference =
        req.body.interest_preference ?? member.interest_preference ?? 'conventional';
      const balanceColumns = {
        regular_saving: 'regular_saving_balance',
        non_regular_saving: 'non_regular_saving_balance',
      };
      const balanceColumn = balanceColumns[savingType];
      if (
        rawSavingPlan == null ||
        String(rawSavingPlan).trim() === '' ||
        !Number.isFinite(monthlyRegularSaving) ||
        monthlyRegularSaving < 100
      ) {
        db.exec('ROLLBACK');
        return res.status(400).json({ error: 'Monthly saving plan must be at least 100 ETB.' });
      }
      if (!balanceColumn) {
        db.exec('ROLLBACK');
        return res.status(400).json({ error: 'Invalid saving type.' });
      }
      if (!['conventional', 'interest_free'].includes(interestPreference)) {
        db.exec('ROLLBACK');
        return res.status(400).json({ error: 'Invalid savings interest preference.' });
      }
      const savingSetting = {
        regular_saving: 'enable_regular_saving',
        non_regular_saving: 'enable_non_regular_saving',
      }[savingType];
      if (getSetting(savingSetting, 1) !== 1) {
        db.exec('ROLLBACK');
        return res.status(400).json({ error: 'This saving type is disabled in system settings.' });
      }
      if (savingType === 'regular_saving' && member.share_count < 1) {
        db.exec('ROLLBACK');
        return res.status(400).json({
          error: 'Member must purchase at least 1 share before starting a regular saving plan.',
        });
      }

      const savingAmount = Number(monthlyRegularSaving.toFixed(2));
      const savingTypeLabel =
        savingType === 'regular_saving' ? 'Regular Saving' : 'Non-Regular Saving';
      const balanceAfter = Number((member[balanceColumn] + savingAmount).toFixed(2));
      db.prepare(`
        UPDATE members
        SET monthly_regular_saving = ?, monthly_saving_type = ?, interest_preference = ?,
            ${balanceColumn} = ?
        WHERE id = ?
      `).run(savingAmount, savingType, interestPreference, balanceAfter, memberId);
      db.prepare(`
        INSERT INTO passbook_transactions (
          member_id, account_type, tx_type, amount, balance_after,
          payment_method, remarks, recorded_by
        ) VALUES (?, ?, 'deposit', ?, ?, 'system', ?, ?)
      `).run(
        memberId,
        savingType,
        savingAmount,
        balanceAfter,
        'Monthly saving plan contribution',
        req.user.id
      );
      logAudit(
        req.user.id,
        'UPDATE_SAVING_PLAN',
        'members',
        memberId,
        `Monthly ${savingTypeLabel} plan set to ${savingAmount} ETB; contribution posted; interest preference: ${interestPreference}`
      );
      db.exec('COMMIT');
      res.json({
        message: `Monthly saving plan updated and ${savingAmount} ETB deposited to ${savingTypeLabel}.`,
        monthly_regular_saving: savingAmount,
        monthly_saving_type: savingType,
        interest_preference: interestPreference,
        amount: savingAmount,
        balance_after: balanceAfter,
      });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err.message });
    }
  }
);

router.post('/run-monthly-interest', authenticateToken, authorizeRoles('accountant'), (req, res) => {
  const payrollPeriod = String(req.body.payroll_period || '').trim();
  if (!payrollPeriod) {
    return res.status(400).json({ error: 'payroll_period is required to prevent duplicate monthly interest runs.' });
  }
  if (getSetting('enable_regular_saving', 1) !== 1) {
    return res.status(400).json({ error: 'Regular saving is disabled in system settings.' });
  }
  const annualRate = getSetting('saving_interest_rate', 7);
  const monthlyRate = annualRate / 100 / 12;

  db.exec('BEGIN IMMEDIATE');
  try {
    const existingRun = db.prepare('SELECT payroll_period FROM saving_interest_runs WHERE payroll_period = ?')
      .get(payrollPeriod);
    const legacyRun = db.prepare(`
      SELECT id FROM passbook_transactions
      WHERE tx_type = 'interest' AND payroll_period = ? LIMIT 1
    `).get(payrollPeriod);
    if (existingRun || legacyRun) {
      db.exec('ROLLBACK');
      return res.status(409).json({ error: `Saving interest for ${payrollPeriod} has already been applied.` });
    }

    const activeMembers = db
      .prepare("SELECT * FROM members WHERE status = 'active' AND regular_saving_balance > 0")
      .all();
    let totalInterestPaid = 0;
    let membersCredited = 0;
    for (const m of activeMembers) {
      if (m.interest_preference === 'interest_free') continue;
      const interest = Number((m.regular_saving_balance * monthlyRate).toFixed(2));
      if (interest <= 0) continue;
      const newBal = Number((m.regular_saving_balance + interest).toFixed(2));
      membersCredited += 1;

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
        payrollPeriod,
        `Monthly saving interest (${annualRate}% p.a.)`,
        req.user.id
      );
      totalInterestPaid += interest;
    }
    const roundedTotalInterest = Number(totalInterestPaid.toFixed(2));
    db.prepare(`
      INSERT INTO saving_interest_runs (payroll_period, members_credited, total_interest, recorded_by)
      VALUES (?, ?, ?, ?)
    `).run(payrollPeriod, membersCredited, roundedTotalInterest, req.user.id);
    if (roundedTotalInterest > 0) {
      db.prepare(`
        INSERT INTO financial_ledger (entry_type, category, amount, description, recorded_by)
        VALUES ('expense', 'saving_interest', ?, ?, ?)
      `).run(roundedTotalInterest, `Monthly regular saving interest for ${payrollPeriod}`, req.user.id);
    }
    logAudit(
      req.user.id,
      'MONTHLY_INTEREST_RUN',
      'passbook_transactions',
      null,
      `Applied ${annualRate}% interest to ${membersCredited} members for ${payrollPeriod}`
    );
    db.exec('COMMIT');
    res.json({
      message: 'Monthly saving interest applied.',
      members_credited: membersCredited,
      total_interest_etb: roundedTotalInterest,
    });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;