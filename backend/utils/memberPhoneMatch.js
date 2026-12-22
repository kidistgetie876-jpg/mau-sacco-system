const { normalizePhone } = require('./staffRecords');

function findApprovedMemberMatches(members, phone) {
  const normalizedPhone = normalizePhone(phone);
  if (!normalizedPhone) return [];

  return members.filter((member) => (
    ['approved', 'active'].includes(String(member.status ?? '').trim().toLowerCase()) &&
    normalizePhone(member.phone) === normalizedPhone
  ));
}

module.exports = { findApprovedMemberMatches };
