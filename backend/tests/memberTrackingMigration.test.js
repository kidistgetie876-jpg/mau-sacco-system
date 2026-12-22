const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { initializeMemberTracking } = require('../database/memberTrackingMigration');

test('member tracking migration adds timestamps, backfills approval, and preserves first approval date', () => {
  const database = new DatabaseSync(':memory:');
  try {
    database.exec(`
      CREATE TABLE users (id INTEGER PRIMARY KEY, updated_at DATETIME);
      CREATE TABLE members (
        id INTEGER PRIMARY KEY,
        phone TEXT,
        status TEXT NOT NULL,
        joined_at DATETIME
      );
      CREATE TABLE passbook_transactions (id INTEGER PRIMARY KEY, tx_date DATETIME, amount REAL);
      CREATE TABLE member_transaction_requests (id INTEGER PRIMARY KEY, created_at DATETIME);
      CREATE TABLE saving_withdrawal_requests (id INTEGER PRIMARY KEY, created_at DATETIME);
      CREATE TABLE non_regular_saving_deposits (id INTEGER PRIMARY KEY, submitted_at DATETIME);

      INSERT INTO members (id, phone, status, joined_at)
      VALUES (1, '0912345678', 'Active', '2020-03-04 10:00:00'),
        (2, '0911111111', 'pending', '2024-01-01 10:00:00');
      INSERT INTO passbook_transactions (id, tx_date, amount)
      VALUES (1, '2020-03-05 10:00:00', 100);
      INSERT INTO member_transaction_requests (id, created_at)
      VALUES (1, '2020-03-06 10:00:00');
      INSERT INTO saving_withdrawal_requests (id, created_at)
      VALUES (1, '2020-03-07 10:00:00');
      INSERT INTO non_regular_saving_deposits (id, submitted_at)
      VALUES (1, '2020-03-08 10:00:00');
    `);

    initializeMemberTracking(database);
    initializeMemberTracking(database);

    const activeMember = database.prepare('SELECT * FROM members WHERE id = 1').get();
    const pendingMember = database.prepare('SELECT * FROM members WHERE id = 2').get();
    assert.equal(activeMember.approved_at, '2020-03-04 10:00:00');
    assert.equal(activeMember.updated_at, '2020-03-04 10:00:00');
    assert.equal(pendingMember.approved_at, null);
    assert.equal(
      database.prepare('SELECT updated_at FROM passbook_transactions WHERE id = 1').get().updated_at,
      '2020-03-05 10:00:00'
    );

    database.prepare('UPDATE members SET phone = ? WHERE id = 1').run('+251912345678');
    database.prepare('UPDATE members SET status = ? WHERE id = 1').run('suspended');
    database.prepare('UPDATE members SET status = ? WHERE id = 1').run('Active');
    const updatedMember = database.prepare('SELECT * FROM members WHERE id = 1').get();
    assert.equal(updatedMember.approved_at, '2020-03-04 10:00:00');
    assert.notEqual(updatedMember.updated_at, '2020-03-04 10:00:00');

    database.prepare(`
      INSERT INTO members (id, phone, status, joined_at) VALUES (3, '0912222222', 'active', CURRENT_TIMESTAMP)
    `).run();
    assert.ok(database.prepare('SELECT approved_at FROM members WHERE id = 3').get().approved_at);

    database.prepare(`
      INSERT INTO passbook_transactions (id, tx_date, amount) VALUES (2, CURRENT_TIMESTAMP, 50)
    `).run();
    assert.ok(database.prepare('SELECT updated_at FROM passbook_transactions WHERE id = 2').get().updated_at);

    const savingRequest = database.prepare(`
      INSERT INTO saving_amount_change_requests (
        member_id, phone, previous_amount, requested_amount
      ) VALUES (1, '0912345678', 100, 150)
    `).run();
    const requestId = Number(savingRequest.lastInsertRowid);
    const initialRequest = database.prepare(`
      SELECT updated_at FROM saving_amount_change_requests WHERE id = ?
    `).get(requestId);
    assert.ok(initialRequest.updated_at);

    database.prepare(`
      UPDATE saving_amount_change_requests SET status = 'approved' WHERE id = ?
    `).run(requestId);
    const approvedRequest = database.prepare(`
      SELECT approved_at, updated_at
      FROM saving_amount_change_requests WHERE id = ?
    `).get(requestId);
    assert.ok(approvedRequest.approved_at);
    assert.notEqual(approvedRequest.updated_at, initialRequest.updated_at);
  } finally {
    database.close();
  }
});
