const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const {
  applyResetPlan,
  buildResetPlan,
  getProtectedSnapshot,
  getResetSummary,
} = require('../utils/dataReset');

function createDatabase() {
  const database = new DatabaseSync(':memory:');
  database.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT NOT NULL);
    CREATE TABLE university_staff (id INTEGER PRIMARY KEY, employee_id TEXT NOT NULL);
    CREATE TABLE system_settings (setting_key TEXT PRIMARY KEY, setting_value TEXT NOT NULL);
    CREATE TABLE audit_logs (
      id INTEGER PRIMARY KEY,
      action TEXT NOT NULL,
      entity_type TEXT,
      entity_id INTEGER
    );
    CREATE TABLE system_logs (
      id INTEGER PRIMARY KEY,
      action TEXT NOT NULL,
      details TEXT
    );
    CREATE TABLE audit_findings (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL
    );
    CREATE TABLE members (
      id INTEGER PRIMARY KEY,
      full_name TEXT NOT NULL,
      warning_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL
    );
    CREATE TABLE financial_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entry_type TEXT NOT NULL,
      category TEXT NOT NULL,
      amount REAL NOT NULL,
      affects_treasury INTEGER NOT NULL DEFAULT 1,
      member_id INTEGER REFERENCES members(id),
      recorded_by INTEGER REFERENCES users(id)
    );
    CREATE TABLE payroll_approval_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      status TEXT NOT NULL,
      workflow_stage TEXT NOT NULL DEFAULT 'submitted',
      finance_posted_at TEXT,
      finance_ledger_entry_id INTEGER REFERENCES financial_ledger(id)
    );
    CREATE TABLE payroll_approval_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_id INTEGER NOT NULL REFERENCES payroll_approval_batches(id) ON DELETE CASCADE
    );
    CREATE TABLE financial_vouchers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ledger_entry_id INTEGER REFERENCES financial_ledger(id),
      payroll_batch_id INTEGER
    );
    CREATE TABLE stored_slips (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payroll_batch_id INTEGER
    );
    CREATE TABLE warnings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL REFERENCES members(id),
      reason TEXT NOT NULL,
      warning_number INTEGER NOT NULL
    );
    CREATE TABLE member_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL REFERENCES members(id)
    );
  `);
  return database;
}

test('admin ledger reset preserves registration fees, accounts, staff, settings, and members', () => {
  const database = createDatabase();
  try {
    database.exec(`
      INSERT INTO users VALUES (1, 'admin');
      INSERT INTO university_staff VALUES (1, 'MAU-001');
      INSERT INTO system_settings VALUES ('currency', 'ETB');
      INSERT INTO audit_logs VALUES (1, 'LEDGER_ENTRY', 'financial_ledger', 1);
      INSERT INTO system_logs VALUES (1, 'LEDGER_ENTRY', 'financial ledger created');
      INSERT INTO audit_findings VALUES (1, 'Keep audit findings');
      INSERT INTO members VALUES (1, 'Active member', 0, 'active');
      INSERT INTO financial_ledger (entry_type, category, amount) VALUES ('income', 'test', 125);
      INSERT INTO financial_ledger (entry_type, category, amount) VALUES ('expense', 'test', 25);
      INSERT INTO financial_ledger (entry_type, category, amount, member_id)
        VALUES ('income', 'registration_fee', 50, 1);
    `);

    const summary = getResetSummary(database, 'admin');
    assert.equal(summary.ledger_treasury.count, 2);
    assert.equal(summary.ledger_treasury.total_income, 175);
    assert.equal(summary.ledger_treasury.total_expense, 25);
    assert.equal(summary.ledger_treasury.preserved_registration_fee_count, 1);
    assert.equal(summary.ledger_treasury.preserved_registration_fee_total, 50);
    const chairpersonSummary = getResetSummary(database, 'chairperson');
    assert.equal(chairpersonSummary.ledger_treasury.count, 2);
    assert.equal(chairpersonSummary.reports.count, 0);

    const plan = buildResetPlan(database, ['ledger_treasury']);
    const auditSnapshot = getProtectedSnapshot(database, ['ledger_treasury']);
    const deleted = applyResetPlan(database, plan);
    assert.equal(deleted.ledger_treasury, 2);
    assert.equal(getProtectedSnapshot(database, ['ledger_treasury']), auditSnapshot);
    assert.equal(getResetSummary(database, 'admin').ledger_treasury.count, 0);
    assert.equal(getResetSummary(database, 'admin').ledger_treasury.total_income, 50);
    assert.equal(getResetSummary(database, 'admin').ledger_treasury.treasury_balance, 50);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM financial_ledger WHERE category = 'registration_fee'").get().count, 1);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM users').get().count, 1);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM university_staff').get().count, 1);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM system_settings').get().count, 1);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM audit_logs').get().count, 1);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM system_logs').get().count, 1);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM audit_findings').get().count, 1);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM members WHERE status = 'active'").get().count, 1);
  } finally {
    database.close();
  }
});

test('ledger reset refuses to remove entries referenced by vouchers', () => {
  const database = createDatabase();
  try {
    database.exec(`
      INSERT INTO financial_ledger (entry_type, category, amount) VALUES ('income', 'test', 25);
      INSERT INTO financial_vouchers (ledger_entry_id) VALUES (1);
    `);
    assert.throws(
      () => buildResetPlan(database, ['ledger_treasury']),
      (error) => error.status === 409 && /referenced/.test(error.message)
    );
  } finally {
    database.close();
  }
});

test('chairperson can clear warnings with pending applications while preserving active member status', () => {
  const database = createDatabase();
  try {
    database.exec(`
      INSERT INTO users VALUES (1, 'chairperson');
      INSERT INTO members VALUES (1, 'Active member', 1, 'active');
      INSERT INTO members VALUES (2, 'Pending applicant', 1, 'pending');
      INSERT INTO warnings (member_id, reason, warning_number) VALUES (1, 'missed saving', 1);
      INSERT INTO warnings (member_id, reason, warning_number) VALUES (2, 'missed saving', 1);
    `);
    const withoutWarnings = getResetSummary(database, 'chairperson', ['membership_requests']);
    assert.equal(withoutWarnings.membership_requests.blockers[0].table, 'warnings');

    const plan = buildResetPlan(database, ['warnings', 'membership_requests']);
    const deleted = applyResetPlan(database, plan);
    assert.equal(deleted.warnings, 2);
    assert.equal(deleted.warning_counters_reset, 2);
    assert.equal(deleted.membership_requests, 1);
    assert.equal(database.prepare("SELECT status FROM members WHERE id = 1").get().status, 'active');
    assert.equal(database.prepare('SELECT warning_count FROM members WHERE id = 1').get().warning_count, 0);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM members WHERE status = 'pending'").get().count, 0);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM warnings').get().count, 0);
  } finally {
    database.close();
  }
});
