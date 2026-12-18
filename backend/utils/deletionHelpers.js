const { db } = require('../database/db');
const { logSystemEvent } = require('./systemLogger');

const USER_REFERENCE_CLEANUP_SQL = [
  'UPDATE audit_logs SET user_id = NULL WHERE user_id = ?',
  'UPDATE system_logs SET user_id = NULL WHERE user_id = ?',
  'UPDATE members SET approved_by = NULL WHERE approved_by = ?',
  'UPDATE bank_slips SET verified_by = NULL WHERE verified_by = ?',
  'UPDATE passbook_transactions SET recorded_by = NULL WHERE recorded_by = ?',
  'UPDATE payroll_deductions SET recorded_by = NULL WHERE recorded_by = ?',
  'UPDATE loans SET reviewed_by = NULL WHERE reviewed_by = ?',
  'UPDATE loans SET approved_by = NULL WHERE approved_by = ?',
  'UPDATE loan_schedule SET recorded_by = NULL WHERE recorded_by = ?',
  'UPDATE warnings SET issued_by = NULL WHERE issued_by = ?',
  'UPDATE financial_ledger SET recorded_by = NULL WHERE recorded_by = ?',
  'UPDATE financial_vouchers SET issued_by = NULL WHERE issued_by = ?',
  'UPDATE dividend_distributions SET distributed_by = NULL WHERE distributed_by = ?',
  'UPDATE audit_findings SET created_by = NULL WHERE created_by = ?',
  'UPDATE audit_findings SET resolved_by = NULL WHERE resolved_by = ?',
];

function normalizeIds(ids) {
  if (!Array.isArray(ids) || ids.length === 0) return null;

  const normalizedIds = ids.map(Number);
  if (!normalizedIds.every((id) => Number.isSafeInteger(id) && id > 0)) return null;
  return [...new Set(normalizedIds)];
}

function insertAuditLog(userId, action, entityType, entityId, details) {
  db.prepare(`
    INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details)
    VALUES (?, ?, ?, ?, ?)
  `).run(userId, action, entityType, entityId, details);
  logSystemEvent(db, userId, action, details);
}

function unlinkUserReferences(userId) {
  for (const sql of USER_REFERENCE_CLEANUP_SQL) {
    db.prepare(sql).run(userId);
  }
}

function deleteMemberRecords(memberId, actorUserId, { deleteLinkedUser = true } = {}) {
  db.prepare('DELETE FROM member_transaction_requests WHERE member_id = ?').run(memberId);
  db.prepare('DELETE FROM saving_withdrawal_requests WHERE member_id = ?').run(memberId);
  db.prepare('DELETE FROM saving_amount_change_requests WHERE member_id = ?').run(memberId);
  db.prepare('DELETE FROM bank_slips WHERE member_id = ?').run(memberId);
  db.prepare('DELETE FROM financial_vouchers WHERE member_id = ?').run(memberId);
  db.prepare('DELETE FROM payroll_approval_items WHERE member_id = ?').run(memberId);
  db.prepare(`
    DELETE FROM loan_schedule
    WHERE loan_id IN (SELECT id FROM loans WHERE member_id = ?)
  `).run(memberId);
  db.prepare(`
    DELETE FROM loan_guarantors
    WHERE loan_id IN (SELECT id FROM loans WHERE member_id = ?)
  `).run(memberId);
  db.prepare('DELETE FROM loans WHERE member_id = ?').run(memberId);
  db.prepare('DELETE FROM passbook_transactions WHERE member_id = ?').run(memberId);
  db.prepare('DELETE FROM payroll_deductions WHERE member_id = ?').run(memberId);
  db.prepare('DELETE FROM warnings WHERE member_id = ?').run(memberId);
  db.prepare('DELETE FROM dividend_distributions WHERE member_id = ?').run(memberId);
  db.prepare('UPDATE financial_ledger SET member_id = NULL WHERE member_id = ?').run(memberId);

  const member = db.prepare(`
    SELECT m.id, m.user_id, u.username
    FROM members m
    LEFT JOIN users u ON u.id = m.user_id
    WHERE m.id = ?
  `).get(memberId);
  if (!member) return null;

  db.prepare('UPDATE loan_guarantors SET guarantor_member_id = NULL WHERE guarantor_member_id = ?')
    .run(memberId);
  db.prepare('DELETE FROM members WHERE id = ?').run(memberId);

  if (
    deleteLinkedUser &&
    member.user_id &&
    Number(member.user_id) !== Number(actorUserId) &&
    member.username !== 'admin'
  ) {
    unlinkUserReferences(member.user_id);
    db.prepare('DELETE FROM users WHERE id = ?').run(member.user_id);
  }

  insertAuditLog(
    actorUserId,
    'DELETE_MEMBER',
    'members',
    memberId,
    `Deleted member ID ${memberId}`
  );
  return member;
}

module.exports = {
  deleteMemberRecords,
  insertAuditLog,
  normalizeIds,
  unlinkUserReferences,
};
