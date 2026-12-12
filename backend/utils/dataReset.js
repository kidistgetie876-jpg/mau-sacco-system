const RESET_TARGETS_BY_ROLE = {
  admin: ['ledger_treasury', 'reports', 'payroll_batches'],
  chairperson: ['ledger_treasury', 'reports', 'warnings', 'membership_requests'],
};

const PRESERVED_TABLES = [
  'users',
  'university_staff',
  'system_settings',
  'maintenance_mode',
  'system_module_controls',
  'system_role_sidebar_visibility',
  'role_authorizations',
  'workflow_authorizations',
  'member_code_sequence',
  'audit_logs',
  'system_logs',
  'audit_findings',
];

const REPORT_TABLE_PATTERN =
  /^(reports?|report_[a-z0-9_]+|generated_reports|saved_reports|cached_reports|reportcache|report_cache|report_summary(?:_cache)?|report_summaries)$/i;

function quoteIdentifier(value) {
  return `"${String(value).replace(/"/g, '""')}"`;
}

function tableExists(database, tableName) {
  return Boolean(database.prepare(`
    SELECT 1 AS exists_flag
    FROM sqlite_master
    WHERE type = 'table' AND name = ?
  `).get(tableName));
}

function getTableNames(database) {
  return database.prepare(`
    SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name
  `).all().map((row) => row.name);
}

function countReferencesByIds(database, tableName, columnName, ids) {
  let total = 0;
  for (let index = 0; index < ids.length; index += 500) {
    const chunk = ids.slice(index, index + 500);
    const placeholders = chunk.map(() => '?').join(', ');
    total += Number(database.prepare(`
      SELECT COUNT(*) AS count
      FROM ${quoteIdentifier(tableName)}
      WHERE ${quoteIdentifier(columnName)} IN (${placeholders})
    `).get(...chunk).count);
  }
  return total;
}

function getIncomingReferences(database, parentTable, parentIds, allowedChildren = []) {
  if (!parentIds.length) return [];
  const references = [];

  for (const childTable of getTableNames(database)) {
    if (childTable === parentTable) continue;
    const foreignKeys = database.prepare(`PRAGMA foreign_key_list(${quoteIdentifier(childTable)})`).all();
    for (const foreignKey of foreignKeys) {
      if (foreignKey.table !== parentTable) continue;
      if (allowedChildren.includes(childTable) && foreignKey.on_delete.toUpperCase() === 'CASCADE') {
        continue;
      }
      const count = countReferencesByIds(database, childTable, foreignKey.from, parentIds);
      if (count > 0) references.push({ table: childTable, count });
    }
  }
  return references;
}

function getReportTables(database) {
  return getTableNames(database)
    .filter((tableName) => REPORT_TABLE_PATTERN.test(tableName))
    .map((tableName) => {
      const count = database.prepare(`SELECT COUNT(*) AS count FROM ${quoteIdentifier(tableName)}`).get().count;
      const ids = database.prepare(`SELECT rowid AS id FROM ${quoteIdentifier(tableName)}`).all()
        .map((row) => row.id);
      return {
        name: tableName,
        count: Number(count),
        blockers: getIncomingReferences(database, tableName, ids),
      };
    });
}

function getLedgerDetails(database) {
  if (!tableExists(database, 'financial_ledger')) {
    return {
      count: 0,
      total_income: 0,
      total_expense: 0,
      treasury_balance: 0,
      preserved_registration_fee_count: 0,
      preserved_registration_fee_total: 0,
      blockers: [],
    };
  }
  const totals = database.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN entry_type = 'income' THEN amount ELSE 0 END), 0) AS total_income,
      COALESCE(SUM(CASE WHEN entry_type = 'expense' THEN amount ELSE 0 END), 0) AS total_expense,
      COALESCE(SUM(CASE WHEN affects_treasury = 1 AND entry_type = 'income' THEN amount
                        WHEN affects_treasury = 1 AND entry_type = 'expense' THEN -amount
                        ELSE 0 END), 0) AS treasury_balance
    FROM financial_ledger
  `).get();
  const preservedRegistrationFees = database.prepare(`
    SELECT
      COUNT(*) AS count,
      COALESCE(SUM(amount), 0) AS total
    FROM financial_ledger
    WHERE entry_type = 'income'
      AND category = 'registration_fee'
      AND member_id IS NOT NULL
  `).get();
  const ids = database.prepare(`
    SELECT id
    FROM financial_ledger
    WHERE NOT (
      entry_type = 'income'
      AND category = 'registration_fee'
      AND member_id IS NOT NULL
    )
    ORDER BY id
  `).all().map((row) => row.id);
  const blockers = getIncomingReferences(database, 'financial_ledger', ids);
  return {
    count: ids.length,
    total_income: Number(Number(totals.total_income).toFixed(2)),
    total_expense: Number(Number(totals.total_expense).toFixed(2)),
    treasury_balance: Number(Number(totals.treasury_balance).toFixed(2)),
    preserved_registration_fee_count: Number(preservedRegistrationFees.count),
    preserved_registration_fee_total: Number(Number(preservedRegistrationFees.total).toFixed(2)),
    blockers,
  };
}

function getPayrollDetails(database) {
  if (!tableExists(database, 'payroll_approval_batches')) {
    return { pending_count: 0, protected_count: 0, item_count: 0, blockers: [] };
  }
  const pendingBatches = database.prepare(`
    SELECT id, status, workflow_stage, finance_posted_at, finance_ledger_entry_id
    FROM payroll_approval_batches
    WHERE status = 'pending'
    ORDER BY id
  `).all();
  const eligible = [];
  const blockers = [];
  for (const batch of pendingBatches) {
    const reasons = [];
    if (batch.workflow_stage === 'approved' || batch.finance_posted_at || batch.finance_ledger_entry_id != null) {
      reasons.push('finance posting or approval exists');
    }
    if (
      database.prepare('SELECT 1 FROM financial_vouchers WHERE payroll_batch_id = ? LIMIT 1').get(batch.id)
    ) {
      reasons.push('financial voucher exists');
    }
    if (
      database.prepare('SELECT 1 FROM stored_slips WHERE payroll_batch_id = ? LIMIT 1').get(batch.id)
    ) {
      reasons.push('stored receipt exists');
    }
    const childReferences = getIncomingReferences(
      database,
      'payroll_approval_batches',
      [batch.id],
      ['payroll_approval_items']
    );
    if (childReferences.length) {
      reasons.push(...childReferences.map((reference) => `${reference.table} has ${reference.count} dependent row(s)`));
    }
    if (reasons.length) blockers.push({ id: batch.id, reasons });
    else eligible.push(batch.id);
  }

  const itemCount = countReferencesByIds(database, 'payroll_approval_items', 'batch_id', eligible);
  const totalBatches = database.prepare('SELECT COUNT(*) AS count FROM payroll_approval_batches').get().count;
  return {
    pending_count: eligible.length,
    protected_count: Number(totalBatches) - eligible.length,
    item_count: Number(itemCount),
    blockers,
  };
}

function getMembershipRequestDetails(database, clearWarnings) {
  if (!tableExists(database, 'members')) {
    return { pending_count: 0, blockers: [] };
  }
  const pendingIds = database.prepare(`
    SELECT id FROM members WHERE status = 'pending' ORDER BY id
  `).all().map((row) => row.id);
  const blockers = [];
  if (!pendingIds.length) return { pending_count: 0, blockers };

  for (const tableName of getTableNames(database)) {
    if (tableName === 'members' || (clearWarnings && tableName === 'warnings')) continue;
    const columns = database.prepare(`PRAGMA table_info(${quoteIdentifier(tableName)})`).all();
    for (const column of columns) {
      if (!['member_id', 'guarantor_member_id'].includes(column.name)) continue;
      const count = countReferencesByIds(database, tableName, column.name, pendingIds);
      if (count > 0) blockers.push({ table: tableName, count });
    }
  }
  return { pending_count: pendingIds.length, blockers };
}

function getResetSummary(database, role, selectedTargets = []) {
  const allowedTargets = RESET_TARGETS_BY_ROLE[role] || [];
  const summary = {};
  if (allowedTargets.includes('ledger_treasury')) {
    summary.ledger_treasury = getLedgerDetails(database);
  }
  if (allowedTargets.includes('reports')) {
    const tables = getReportTables(database);
    summary.reports = {
      count: tables.reduce((total, table) => total + table.count, 0),
      blockers: tables.flatMap((table) => table.blockers.map((blocker) => ({
        table: table.name,
        reference_table: blocker.table,
        count: blocker.count,
      }))),
      tables,
    };
  }
  if (allowedTargets.includes('payroll_batches')) {
    summary.payroll_batches = getPayrollDetails(database);
  }
  if (allowedTargets.includes('warnings')) {
    summary.warnings = {
      count: tableExists(database, 'warnings')
        ? Number(database.prepare('SELECT COUNT(*) AS count FROM warnings').get().count)
        : 0,
      members_with_warning_count: tableExists(database, 'members')
        ? Number(database.prepare('SELECT COUNT(*) AS count FROM members WHERE warning_count != 0').get().count)
        : 0,
    };
  }
  if (allowedTargets.includes('membership_requests')) {
    summary.membership_requests = getMembershipRequestDetails(
      database,
      selectedTargets.includes('warnings')
    );
  }
  return summary;
}

function getProtectedSnapshot(database, targets) {
  const snapshot = {};
  for (const tableName of PRESERVED_TABLES) {
    if (!tableExists(database, tableName)) continue;
    snapshot[tableName] = database.prepare(`
      SELECT * FROM ${quoteIdentifier(tableName)} ORDER BY rowid
    `).all();
  }

  if (tableExists(database, 'members')) {
    const columns = database.prepare('PRAGMA table_info(members)').all()
      .map((column) => column.name)
      .filter((column) => !(targets.includes('warnings') && column === 'warning_count'));
    const where = targets.includes('membership_requests') ? "WHERE status != 'pending'" : '';
    snapshot.members = database.prepare(`
      SELECT ${columns.map(quoteIdentifier).join(', ')}
      FROM members ${where}
      ORDER BY id
    `).all();
  }
  return JSON.stringify(snapshot);
}

function buildResetPlan(database, targets) {
  const plan = { targets, ledgerIds: [], reportTables: [], payrollBatchIds: [], warningIds: [], pendingMemberIds: [] };
  if (targets.includes('ledger_treasury')) {
    const details = getLedgerDetails(database);
    if (details.blockers.length) {
      throw Object.assign(
        new Error('Ledger entries are referenced by payroll or voucher records. Clear those records through their normal workflow first.'),
        { status: 409 }
      );
    }
    plan.ledgerIds = database.prepare(`
      SELECT id
      FROM financial_ledger
      WHERE NOT (
        entry_type = 'income'
        AND category = 'registration_fee'
        AND member_id IS NOT NULL
      )
      ORDER BY id
    `).all()
      .map((row) => row.id);
  }
  if (targets.includes('reports')) {
    plan.reportTables = getReportTables(database);
    for (const table of plan.reportTables) {
      if (table.blockers.length) {
        throw Object.assign(
          new Error(`Report table ${table.name} is referenced by other records and cannot be cleared safely.`),
          { status: 409 }
        );
      }
    }
  }
  if (targets.includes('payroll_batches')) {
    const payroll = getPayrollDetails(database);
    plan.payrollItemCount = payroll.item_count;
    plan.payrollBatchIds = database.prepare(`
      SELECT id FROM payroll_approval_batches
      WHERE status = 'pending'
        AND COALESCE(workflow_stage, '') != 'approved'
        AND finance_posted_at IS NULL
        AND finance_ledger_entry_id IS NULL
      ORDER BY id
    `).all()
      .map((row) => row.id)
      .filter((id) => !payroll.blockers.some((blocker) => blocker.id === id));
  }
  if (targets.includes('warnings')) {
    plan.warningIds = database.prepare('SELECT id FROM warnings ORDER BY id').all()
      .map((row) => row.id);
    plan.warningCounterCount = Number(database.prepare(`
      SELECT COUNT(*) AS count FROM members WHERE warning_count != 0
    `).get().count);
  }
  if (targets.includes('membership_requests')) {
    const membership = getMembershipRequestDetails(
      database,
      targets.includes('warnings')
    );
    if (membership.blockers.length) {
      throw Object.assign(
        new Error('Some pending membership applications have related financial or member-history records and cannot be removed safely.'),
        { status: 409 }
      );
    }
    plan.pendingMemberIds = database.prepare(`
      SELECT id FROM members WHERE status = 'pending' ORDER BY id
    `).all().map((row) => row.id);
  }
  plan.signature = JSON.stringify(plan);
  return plan;
}

function applyResetPlan(database, plan) {
  const deleted = {};
  if (plan.targets.includes('warnings')) {
    deleted.warnings = Number(database.prepare('DELETE FROM warnings').run().changes);
    database.prepare('UPDATE members SET warning_count = 0').run();
    deleted.warning_counters_reset = Number(plan.warningCounterCount || 0);
  }
  if (plan.targets.includes('membership_requests')) {
    const deleteMember = database.prepare("DELETE FROM members WHERE id = ? AND status = 'pending'");
    deleted.membership_requests = 0;
    for (const memberId of plan.pendingMemberIds) {
      deleted.membership_requests += Number(deleteMember.run(memberId).changes);
    }
  }
  if (plan.targets.includes('payroll_batches')) {
    const deleteBatch = database.prepare(`
      DELETE FROM payroll_approval_batches
      WHERE id = ? AND status = 'pending'
        AND COALESCE(workflow_stage, '') != 'approved'
        AND finance_posted_at IS NULL
        AND finance_ledger_entry_id IS NULL
    `);
    deleted.payroll_batches = 0;
    for (const batchId of plan.payrollBatchIds) {
      deleted.payroll_batches += Number(deleteBatch.run(batchId).changes);
    }
    deleted.payroll_items = Number(plan.payrollItemCount || 0);
  }
  if (plan.targets.includes('ledger_treasury')) {
    const deleteLedgerEntry = database.prepare('DELETE FROM financial_ledger WHERE id = ?');
    deleted.ledger_treasury = 0;
    for (const ledgerId of plan.ledgerIds) {
      deleted.ledger_treasury += Number(deleteLedgerEntry.run(ledgerId).changes);
    }
  }
  if (plan.targets.includes('reports')) {
    deleted.reports = {};
    for (const table of plan.reportTables) {
      const result = database.prepare(`DELETE FROM ${quoteIdentifier(table.name)}`).run();
      deleted.reports[table.name] = Number(result.changes);
    }
  }
  return deleted;
}

module.exports = {
  RESET_TARGETS_BY_ROLE,
  applyResetPlan,
  buildResetPlan,
  getProtectedSnapshot,
  getResetSummary,
};
