const SYSTEM_ROLES = [
  'admin',
  'chairperson',
  'accountant',
  'finance',
  'auditor',
  'member',
  'loan_committee',
];

const SIDEBAR_ITEM_DEFINITIONS = [
  { key: 'dashboard', roles: SYSTEM_ROLES },
  { key: 'saving_monthly_management', roles: ['chairperson'] },
  { key: 'withdrawal_requests', roles: ['chairperson', 'member'] },
  { key: 'withdrawal_disbursements', roles: ['accountant'] },
  { key: 'users', roles: ['admin'] },
  { key: 'backup', roles: ['admin'] },
  { key: 'admin_logs', roles: ['admin'] },
  { key: 'system_lockdown', roles: ['admin'] },
  { key: 'policy_settings', roles: ['chairperson'] },
  { key: 'bank_account_configuration', roles: ['chairperson'] },
  { key: 'members', roles: ['chairperson', 'accountant', 'loan_committee', 'auditor'] },
  { key: 'share_commitments', roles: ['member', 'chairperson', 'finance', 'admin'] },
  { key: 'savings', roles: ['member', 'chairperson', 'accountant', 'loan_committee', 'auditor'] },
  { key: 'bank_slips', roles: ['member'] },
  { key: 'passbook', roles: ['member', 'chairperson', 'accountant', 'loan_committee', 'auditor'] },
  { key: 'loans', roles: ['member', 'chairperson', 'accountant', 'loan_committee', 'auditor'] },
  { key: 'payroll', roles: ['finance', 'accountant', 'chairperson', 'auditor'] },
  { key: 'sacco_ledger', roles: ['finance', 'accountant', 'chairperson', 'auditor'] },
  { key: 'ledger', roles: ['accountant', 'chairperson', 'auditor'] },
  { key: 'accountant_bank_slips', roles: ['accountant'] },
  { key: 'accountant_vouchers', roles: ['accountant', 'chairperson', 'auditor'] },
  { key: 'reports', roles: ['chairperson', 'accountant', 'auditor'] },
  { key: 'stored_slips', roles: ['member', 'finance', 'accountant', 'chairperson'] },
];

const SYSTEM_MODULE_KEYS = [
  'home',
  'services',
  'about',
  'loan_policy',
  'contact',
  ...SIDEBAR_ITEM_DEFINITIONS.map(({ key }) => key),
];

const sidebarItemKeys = new Set(SIDEBAR_ITEM_DEFINITIONS.map(({ key }) => key));
const systemModuleKeys = new Set(SYSTEM_MODULE_KEYS);
const sidebarDefaults = new Map(
  SIDEBAR_ITEM_DEFINITIONS.map(({ key, roles }) => [key, new Set(roles)])
);

function initializeSystemAccessControls(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS system_access_control_migrations (
      migration_key TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const insertModule = db.prepare(`
    INSERT OR IGNORE INTO system_module_controls (module_key, is_open)
    VALUES (?, 1)
  `);
  for (const key of SYSTEM_MODULE_KEYS) insertModule.run(key);

  const insertVisibility = db.prepare(`
    INSERT OR IGNORE INTO system_role_sidebar_visibility (role, item_key, is_visible)
    VALUES (?, ?, ?)
  `);
  for (const role of SYSTEM_ROLES) {
    for (const { key } of SIDEBAR_ITEM_DEFINITIONS) {
      insertVisibility.run(role, key, sidebarDefaults.get(key).has(role) ? 1 : 0);
    }
  }

  const migrationKey = 'saving-monthly-management-chairperson';
  const migrationApplied = db.prepare(`
    SELECT 1 FROM system_access_control_migrations WHERE migration_key = ?
  `).get(migrationKey);
  if (!migrationApplied) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(`
        UPDATE system_role_sidebar_visibility
        SET is_visible = 0
        WHERE role = 'admin' AND item_key = 'saving_monthly_management'
      `).run();
      db.prepare(`
        UPDATE system_role_sidebar_visibility
        SET is_visible = 1
        WHERE role = 'chairperson' AND item_key = 'saving_monthly_management'
      `).run();
      db.prepare(`
        INSERT INTO system_access_control_migrations (migration_key)
        VALUES (?)
      `).run(migrationKey);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  const memberWithdrawalRequestsMigrationKey = 'member-withdrawal-requests-page';
  const memberWithdrawalRequestsMigrationApplied = db.prepare(`
    SELECT 1 FROM system_access_control_migrations WHERE migration_key = ?
  `).get(memberWithdrawalRequestsMigrationKey);
  if (!memberWithdrawalRequestsMigrationApplied) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(`
        UPDATE system_role_sidebar_visibility
        SET is_visible = 1
        WHERE role = 'member' AND item_key = 'withdrawal_requests'
      `).run();
      db.prepare(`
        INSERT INTO system_access_control_migrations (migration_key)
        VALUES (?)
      `).run(memberWithdrawalRequestsMigrationKey);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  const payrollMigrationKey = 'monthly-payroll-chairperson';
  const payrollMigrationApplied = db.prepare(`
    SELECT 1 FROM system_access_control_migrations WHERE migration_key = ?
  `).get(payrollMigrationKey);
  if (!payrollMigrationApplied) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(`
        UPDATE system_role_sidebar_visibility
        SET is_visible = 0
        WHERE role = 'admin' AND item_key = 'payroll'
      `).run();
      db.prepare(`
        UPDATE system_role_sidebar_visibility
        SET is_visible = 1
        WHERE role = 'chairperson' AND item_key = 'payroll'
      `).run();
      db.prepare(`
        INSERT INTO system_access_control_migrations (migration_key)
        VALUES (?)
      `).run(payrollMigrationKey);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
}

function getSystemAccessControls(db) {
  const modules = Object.fromEntries(
    db.prepare('SELECT module_key, is_open FROM system_module_controls')
      .all()
      .map(({ module_key, is_open }) => [module_key, is_open === 1])
  );
  const sidebarVisibility = Object.fromEntries(SYSTEM_ROLES.map((role) => [role, {}]));
  const visibilityRows = db.prepare(`
    SELECT role, item_key, is_visible
    FROM system_role_sidebar_visibility
  `).all();
  for (const { role, item_key: itemKey, is_visible: isVisible } of visibilityRows) {
    sidebarVisibility[role][itemKey] = isVisible === 1;
  }

  const sidebarItemsByRole = Object.fromEntries(
    SYSTEM_ROLES.map((role) => [
      role,
      SIDEBAR_ITEM_DEFINITIONS
        .filter(({ roles }) => roles.includes(role))
        .map(({ key }) => key),
    ])
  );
  return { modules, sidebarVisibility, sidebarItemsByRole };
}

function validateAccessControlUpdate(update) {
  if (!update || typeof update !== 'object' || Array.isArray(update)) {
    return 'Access controls must be provided as an object.';
  }

  const { modules, sidebarVisibility } = update;
  if (
    (!modules || typeof modules !== 'object' || Array.isArray(modules)) &&
    (!sidebarVisibility || typeof sidebarVisibility !== 'object' || Array.isArray(sidebarVisibility))
  ) {
    return 'Provide module or sidebar visibility updates.';
  }

  if (modules && (typeof modules !== 'object' || Array.isArray(modules))) {
    return 'modules must be an object of module keys and boolean values.';
  }
  for (const [key, isOpen] of Object.entries(modules || {})) {
    if (!systemModuleKeys.has(key)) return `Unknown system module: ${key}.`;
    if (typeof isOpen !== 'boolean') return `${key} must be true or false.`;
  }

  if (sidebarVisibility && (typeof sidebarVisibility !== 'object' || Array.isArray(sidebarVisibility))) {
    return 'sidebarVisibility must be an object keyed by role.';
  }
  for (const [role, items] of Object.entries(sidebarVisibility || {})) {
    if (!SYSTEM_ROLES.includes(role)) return `Unknown role: ${role}.`;
    if (!items || typeof items !== 'object' || Array.isArray(items)) {
      return `Sidebar visibility for ${role} must be an object.`;
    }
    for (const [itemKey, isVisible] of Object.entries(items)) {
      if (!sidebarItemKeys.has(itemKey)) return `Unknown sidebar item: ${itemKey}.`;
      if (typeof isVisible !== 'boolean') return `${itemKey} visibility must be true or false.`;
      if (role === 'admin' && itemKey === 'system_lockdown' && !isVisible) {
        return 'The Admin System Lockdown control must remain visible.';
      }
    }
  }

  return null;
}

function saveSystemAccessControls(db, update) {
  const moduleStatement = db.prepare(`
    UPDATE system_module_controls
    SET is_open = ?
    WHERE module_key = ?
  `);
  const visibilityStatement = db.prepare(`
    UPDATE system_role_sidebar_visibility
    SET is_visible = ?
    WHERE role = ? AND item_key = ?
  `);

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const [key, isOpen] of Object.entries(update.modules || {})) {
      moduleStatement.run(isOpen ? 1 : 0, key);
    }
    for (const [role, items] of Object.entries(update.sidebarVisibility || {})) {
      for (const [itemKey, isVisible] of Object.entries(items)) {
        visibilityStatement.run(isVisible ? 1 : 0, role, itemKey);
      }
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  return getSystemAccessControls(db);
}

module.exports = {
  SIDEBAR_ITEM_DEFINITIONS,
  SYSTEM_MODULE_KEYS,
  SYSTEM_ROLES,
  getSystemAccessControls,
  initializeSystemAccessControls,
  saveSystemAccessControls,
  validateAccessControlUpdate,
};
