function isLoanApplicationAvailable(db) {
  const module = db.prepare(`
    SELECT is_open FROM system_module_controls WHERE module_key = 'loans'
  `).get();
  const memberPermission = db.prepare(`
    SELECT is_visible FROM system_role_sidebar_visibility
    WHERE role = 'member' AND item_key = 'loans'
  `).get();
  const system = db.prepare(`
    SELECT is_system_closed FROM maintenance_mode WHERE id = 1
  `).get();

  if (system?.is_system_closed === 1) {
    return { available: false, reasonCode: 'system_lockdown' };
  }
  if (module?.is_open !== 1) {
    return { available: false, reasonCode: 'module_disabled' };
  }
  if (memberPermission?.is_visible !== 1) {
    return { available: false, reasonCode: 'role_permission_disabled' };
  }
  return { available: true, reasonCode: null };
}

function ensureDefaultLoanAuthorization(db) {
  if (!isLoanApplicationAvailable(db).available) return false;

  const existingAuthorization = db.prepare(`
    SELECT id FROM workflow_authorizations
    WHERE purpose = 'LOAN'
    LIMIT 1
  `).get();
  if (existingAuthorization) return false;

  db.prepare(`
    INSERT INTO workflow_authorizations (
      purpose, period, status, opened_at, reason
    ) VALUES (
      'LOAN', 'APPLICATIONS', 'open', CURRENT_TIMESTAMP,
      'Default authorization: applications are open until the Chairperson closes them.'
    )
  `).run();
  return true;
}

module.exports = {
  ensureDefaultLoanAuthorization,
  isLoanApplicationAvailable,
};
