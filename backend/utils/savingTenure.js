const regularSavingDepositFilter = `
  account_type = 'regular_saving'
  AND tx_type = 'deposit'
  AND amount > 0
`;

function getRegularSavingDepositMonths(db, memberId) {
  const result = db.prepare(`
    SELECT COUNT(DISTINCT strftime('%Y-%m', tx_date)) AS saving_months
    FROM passbook_transactions
    WHERE member_id = ?
      AND ${regularSavingDepositFilter}
  `).get(memberId);
  return Number(result?.saving_months || 0);
}

function getRegularSavingDepositMonthsByMember(db) {
  const rows = db.prepare(`
    SELECT member_id, COUNT(DISTINCT strftime('%Y-%m', tx_date)) AS saving_months
    FROM passbook_transactions
    WHERE ${regularSavingDepositFilter}
    GROUP BY member_id
  `).all();

  return new Map(rows.map(({ member_id, saving_months }) => [
    member_id,
    Number(saving_months),
  ]));
}

module.exports = {
  getRegularSavingDepositMonths,
  getRegularSavingDepositMonthsByMember,
};
