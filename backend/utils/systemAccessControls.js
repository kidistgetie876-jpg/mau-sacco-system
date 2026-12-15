const sidebarRegistry = require('../../frontend/src/navigation/sidebarRegistry.json');
const SYSTEM_ROLES = sidebarRegistry.roles.map(({ key }) => key);
const SIDEBAR_ITEM_DEFINITIONS = sidebarRegistry.items;
const BASE_SYSTEM_MODULE_KEYS = [
  'home',
  'services',
  'about',
  'loan_policy',
  'contact',
];

const SYSTEM_MODULE_KEYS = [...new Set([
  ...BASE_SYSTEM_MODULE_KEYS,
  ...SIDEBAR_ITEM_DEFINITIONS.map(({ key }) => key),
])];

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
  db.prepare(`
    DELETE FROM system_module_controls
    WHERE module_key NOT IN (${SYSTEM_MODULE_KEYS.map(() => '?').join(', ')})
  `).run(...SYSTEM_MODULE_KEYS);

  const insertVisibility = db.prepare(`
    INSERT OR IGNORE INTO system_role_sidebar_visibility (role, item_key, is_visible)
    VALUES (?, ?, ?)
  `);
  for (const role of SYSTEM_ROLES) {
    for (const { key, roles } of SIDEBAR_ITEM_DEFINITIONS) {
      if (roles.includes(role)) insertVisibility.run(role, key, 1);
    }
  }
  for (const role of SYSTEM_ROLES) {
    const allowedKeys = SIDEBAR_ITEM_DEFINITIONS
      .filter(({ roles }) => roles.includes(role))
      .map(({ key }) => key);
    db.prepare(`
      DELETE FROM system_role_sidebar_visibility
      WHERE role = ? AND item_key NOT IN (${allowedKeys.map(() => '?').join(', ')})
    `).run(role, ...allowedKeys);
  }
  db.prepare(`
    DELETE FROM system_role_sidebar_visibility
    WHERE role NOT IN (${SYSTEM_ROLES.map(() => '?').join(', ')})
  `).run(...SYSTEM_ROLES);
  db.prepare(`
    UPDATE system_role_sidebar_visibility
    SET is_visible = 1
    WHERE role = 'admin' AND item_key = 'system_lockdown'
  `).run();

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
      if (!sidebarDefaults.get(itemKey).has(role)) {
        return `${itemKey} is not assigned to ${role}.`;
      }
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
