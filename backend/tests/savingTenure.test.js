const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const {
  getRegularSavingDepositMonths,
  getRegularSavingDepositMonthsByMember,
} = require('../utils/savingTenure');

function createDatabase() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE passbook_transactions (
      member_id INTEGER NOT NULL,
      account_type TEXT NOT NULL,
      tx_type TEXT NOT NULL,
      amount REAL NOT NULL,
      tx_date TEXT NOT NULL
    );
  `);
  return db;
}

test('saving tenure counts distinct months with positive regular-saving deposits only', () => {
  const db = createDatabase();
  try {
    const insert = db.prepare(`
      INSERT INTO passbook_transactions
        (member_id, account_type, tx_type, amount, tx_date)
      VALUES (?, ?, ?, ?, ?)
    `);
    insert.run(1, 'regular_saving', 'deposit', 100, '2026-01-04');
    insert.run(1, 'regular_saving', 'deposit', 50, '2026-01-20');
    insert.run(1, 'regular_saving', 'deposit', 100, '2026-02-04');
    insert.run(1, 'regular_saving', 'deposit', 0, '2026-03-04');
    insert.run(1, 'regular_saving', 'withdrawal', 100, '2026-04-04');
    insert.run(1, 'regular_saving', 'interest', 10, '2026-05-04');
    insert.run(1, 'non_regular_saving', 'deposit', 100, '2026-06-04');
    insert.run(1, 'share', 'deposit', 100, '2026-07-04');
    insert.run(2, 'regular_saving', 'deposit', 100, '2026-01-04');

    assert.equal(getRegularSavingDepositMonths(db, 1), 2);
    assert.equal(getRegularSavingDepositMonths(db, 3), 0);
    const monthsByMember = getRegularSavingDepositMonthsByMember(db);
    assert.equal(monthsByMember.size, 2);
    assert.equal(monthsByMember.get(1), 2);
    assert.equal(monthsByMember.get(2), 1);
  } finally {
    db.close();
  }
});
