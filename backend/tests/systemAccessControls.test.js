const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const sidebarRegistry = require('../../frontend/src/navigation/sidebarRegistry.json');
const {
  getSystemAccessControls,
  initializeSystemAccessControls,
  saveSystemAccessControls,
  validateAccessControlUpdate,
} = require('../utils/systemAccessControls');

function createDatabase() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE system_module_controls (
      module_key TEXT PRIMARY KEY,
      is_open INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE system_role_sidebar_visibility (
      role TEXT NOT NULL,
      item_key TEXT NOT NULL,
      is_visible INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (role, item_key)
    );
  `);
  return db;
}

test('access controls use the sidebar registry and persist role visibility updates', () => {
  const db = createDatabase();
  try {
    initializeSystemAccessControls(db);

    const controls = getSystemAccessControls(db);
    for (const { key } of sidebarRegistry.items) {
      assert.equal(controls.modules[key], true);
    }
    assert.ok(controls.sidebarItemsByRole.admin.includes('site_content'));
    assert.ok(controls.sidebarItemsByRole.admin.includes('contact_messages'));
    assert.ok(controls.sidebarItemsByRole.finance.includes('finance_member_records'));
    assert.ok(controls.sidebarItemsByRole.loan_committee.includes('loan_eligible_members'));
    assert.ok(controls.sidebarItemsByRole.accountant.includes('sacco_ledger'));
    assert.ok(controls.sidebarItemsByRole.auditor.includes('sacco_ledger'));
    assert.ok(controls.sidebarItemsByRole.chairperson.includes('sacco_ledger'));
    assert.ok(!controls.sidebarItemsByRole.finance.includes('sacco_ledger'));
    assert.ok(!controls.sidebarItemsByRole.member.includes('sacco_ledger'));
    assert.ok(!controls.sidebarItemsByRole.loan_committee.includes('sacco_ledger'));
    assert.ok(!controls.sidebarItemsByRole.chairperson.includes('savings'));
    assert.ok(!controls.sidebarItemsByRole.auditor.includes('reports'));
    assert.equal(controls.modules.reports, undefined);
    for (const { key, roles } of sidebarRegistry.items) {
      if (key === 'dashboard') {
        assert.deepEqual(roles, sidebarRegistry.roles.map(({ key: role }) => role));
      } else if (key === 'sacco_ledger') {
        assert.deepEqual(roles, ['accountant', 'auditor', 'chairperson']);
      } else {
        assert.equal(roles.length, 1, `${key} should belong to only one role`);
      }
    }
    assert.deepEqual(
      Object.keys(controls.sidebarItemsByRole),
      sidebarRegistry.roles.map(({ key }) => key)
    );

    const update = {
      sidebarVisibility: {
        admin: { site_content: false },
        member: { dashboard: false },
      },
    };
    assert.equal(validateAccessControlUpdate(update), null);
    const saved = saveSystemAccessControls(db, update);
    assert.equal(saved.sidebarVisibility.admin.site_content, false);
    assert.equal(saved.sidebarVisibility.member.dashboard, false);
    assert.equal(saved.sidebarVisibility.chairperson.dashboard, true);
    assert.match(
      validateAccessControlUpdate({ sidebarVisibility: { auditor: { accountant_loans: true } } }),
      /not assigned to auditor/
    );
    assert.equal(
      db.prepare(`
        SELECT COUNT(*) AS count
        FROM system_role_sidebar_visibility
        WHERE (role = 'auditor' AND item_key = 'accountant_loans')
      `).get().count,
      0
    );
  } finally {
    db.close();
  }
});

test('initialization removes retired items and keeps Admin lockdown visible', () => {
  const db = createDatabase();
  try {
    db.prepare(`
      INSERT INTO system_role_sidebar_visibility (role, item_key, is_visible)
      VALUES ('finance', 'finance_member_records', 0)
    `).run();
    db.prepare(`
      INSERT INTO system_role_sidebar_visibility (role, item_key, is_visible)
      VALUES ('auditor', 'accountant_loans', 1)
    `).run();
    db.prepare(`
      INSERT INTO system_role_sidebar_visibility (role, item_key, is_visible)
      VALUES ('finance', 'members', 1)
    `).run();
    initializeSystemAccessControls(db);
    db.prepare('INSERT INTO system_module_controls (module_key, is_open) VALUES (?, 1)')
      .run('retired_sidebar_item');
    db.prepare('INSERT INTO system_role_sidebar_visibility (role, item_key, is_visible) VALUES (?, ?, 1)')
      .run('admin', 'retired_sidebar_item');
    db.prepare(`
      UPDATE system_role_sidebar_visibility
      SET is_visible = 0
      WHERE role = 'admin' AND item_key = 'system_lockdown'
    `).run();

    initializeSystemAccessControls(db);

    const controls = getSystemAccessControls(db);
    assert.equal(controls.modules.retired_sidebar_item, undefined);
    assert.equal(controls.sidebarVisibility.admin.retired_sidebar_item, undefined);
    assert.equal(controls.sidebarVisibility.admin.system_lockdown, true);
    assert.equal(controls.sidebarVisibility.finance.finance_member_records, false);
    assert.equal(controls.sidebarVisibility.auditor.accountant_loans, undefined);
    assert.equal(controls.sidebarVisibility.finance.members, undefined);
    assert.match(
      validateAccessControlUpdate({ sidebarVisibility: { admin: { system_lockdown: false } } }),
      /must remain visible/
    );
  } finally {
    db.close();
  }
});
