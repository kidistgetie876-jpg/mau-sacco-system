const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const {
  ensureDefaultLoanAuthorization,
  isLoanApplicationAvailable,
} = require('../utils/loanAuthorizationDefaults');

function createDatabase() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE system_module_controls (
      module_key TEXT PRIMARY KEY,
      is_open INTEGER NOT NULL
    );
    CREATE TABLE system_role_sidebar_visibility (
      role TEXT NOT NULL,
      item_key TEXT NOT NULL,
      is_visible INTEGER NOT NULL,
      PRIMARY KEY (role, item_key)
    );
    CREATE TABLE maintenance_mode (
      id INTEGER PRIMARY KEY,
      is_system_closed INTEGER NOT NULL
    );
    CREATE TABLE workflow_authorizations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purpose TEXT NOT NULL,
      period TEXT NOT NULL,
      status TEXT NOT NULL,
      opened_at TEXT,
      reason TEXT
    );
    INSERT INTO system_module_controls VALUES ('loans', 1);
    INSERT INTO system_role_sidebar_visibility VALUES ('member', 'loans', 1);
    INSERT INTO maintenance_mode VALUES (1, 0);
  `);
  return db;
}

test('default loan authorization opens when loan access is available and no record exists', () => {
  const db = createDatabase();
  try {
    assert.equal(isLoanApplicationAvailable(db).available, true);
    assert.equal(ensureDefaultLoanAuthorization(db), true);
    const authorization = db.prepare(`
      SELECT purpose, period, status
      FROM workflow_authorizations
    `).get();
    assert.equal(authorization.purpose, 'LOAN');
    assert.equal(authorization.period, 'APPLICATIONS');
    assert.equal(authorization.status, 'open');
    assert.equal(ensureDefaultLoanAuthorization(db), false);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM workflow_authorizations').get().count, 1);
  } finally {
    db.close();
  }
});

test('default authorization never reopens an explicitly closed loan workflow', () => {
  const db = createDatabase();
  try {
    db.prepare(`
      INSERT INTO workflow_authorizations (purpose, period, status)
      VALUES ('LOAN', 'APPLICATIONS', 'closed')
    `).run();

    assert.equal(ensureDefaultLoanAuthorization(db), false);
    assert.equal(
      db.prepare(`SELECT status FROM workflow_authorizations WHERE purpose = 'LOAN'`).get().status,
      'closed'
    );
  } finally {
    db.close();
  }
});

test('default authorization is not created when loan access is disabled or system is locked down', () => {
  const db = createDatabase();
  try {
    const cases = [
      {
        update: `UPDATE system_module_controls SET is_open = 0 WHERE module_key = 'loans'`,
        reasonCode: 'module_disabled',
      },
      {
        update: `UPDATE system_role_sidebar_visibility SET is_visible = 0 WHERE role = 'member' AND item_key = 'loans'`,
        reasonCode: 'role_permission_disabled',
      },
      {
        update: `UPDATE maintenance_mode SET is_system_closed = 1 WHERE id = 1`,
        reasonCode: 'system_lockdown',
      },
    ];

    for (const { update, reasonCode } of cases) {
      db.exec(update);
      assert.deepEqual(isLoanApplicationAvailable(db), { available: false, reasonCode });
      assert.equal(ensureDefaultLoanAuthorization(db), false);
      assert.equal(db.prepare('SELECT COUNT(*) AS count FROM workflow_authorizations').get().count, 0);
      db.exec(`
        UPDATE system_module_controls SET is_open = 1 WHERE module_key = 'loans';
        UPDATE system_role_sidebar_visibility SET is_visible = 1 WHERE role = 'member' AND item_key = 'loans';
        UPDATE maintenance_mode SET is_system_closed = 0 WHERE id = 1;
      `);
    }
  } finally {
    db.close();
  }
});
