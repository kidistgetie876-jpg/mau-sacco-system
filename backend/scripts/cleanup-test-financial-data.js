const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { DatabaseSync, backup } = require('node:sqlite');

const databasePath = path.join(__dirname, '..', 'database', 'mau_sacco.db');
const backupDirectory = path.join(__dirname, '..', 'database', 'backups');
const applyChanges = process.argv.includes('--apply');
const backendStopped = process.argv.includes('--backend-stopped');
const backupConfirmed = process.argv.includes('--confirm-backup');
const testDataConfirmed = process.argv.includes('--confirm-test-data-only');
const showHelp = process.argv.includes('--help');
const markerPattern = /(^|[^a-z0-9])(test|seed|demo|sample|dummy|fixture)(?=$|[^a-z0-9])/i;
const preservedTables = [
  'users',
  'university_staff',
  'members',
  'warnings',
  'saving_interest_runs',
  'system_settings',
  'maintenance_mode',
  'system_module_controls',
  'system_role_sidebar_visibility',
  'role_authorizations',
  'workflow_authorizations',
  'member_code_sequence',
];

function printUsage() {
  console.log(`Usage:
  node backend/scripts/cleanup-test-financial-data.js
  node backend/scripts/cleanup-test-financial-data.js --apply --backend-stopped --confirm-backup --confirm-test-data-only

The default is a dry run. Apply mode only removes records explicitly marked
test/seed/demo/sample/dummy/fixture and requires the backend to be stopped,
a separate backup to be confirmed, and all safety checks to pass.
Current members, member transactions, warnings, users, university staff,
settings, interest-run guards, audit logs, and reports are never cleared.`);
}

function hasMarker(...values) {
  return values.some((value) => typeof value === 'string' && markerPattern.test(value));
}

function tableExists(database, tableName) {
  return Boolean(database.prepare(`
    SELECT 1 AS exists_flag
    FROM sqlite_master
    WHERE type = 'table' AND name = ?
  `).get(tableName));
}

function getProtectedSnapshot(database) {
  const snapshot = {};
  for (const tableName of preservedTables) {
    if (!tableExists(database, tableName)) continue;
    const quotedTableName = `"${tableName.replace(/"/g, '""')}"`;
    const rows = database.prepare(`SELECT * FROM ${quotedTableName} ORDER BY rowid`).all();
    snapshot[tableName] = {
      count: rows.length,
      digest: createHash('sha256')
        .update(JSON.stringify(rows))
        .digest('hex'),
    };
  }
  return snapshot;
}

function inspectCleanup(database) {
  const candidates = {
    ledger: [],
    payrollBatches: [],
    payrollDeductions: [],
    protectedPassbookRows: [],
    protectedInterestRuns: [],
  };
  const blockers = [];

  if (tableExists(database, 'financial_ledger')) {
    const rows = database.prepare(`
      SELECT id, category, description, bank_reference, member_id
      FROM financial_ledger
      ORDER BY id
    `).all();
    for (const row of rows) {
      if (!hasMarker(row.category, row.description, row.bank_reference)) continue;
      const rowBlockers = [];
      if (row.member_id != null) rowBlockers.push('linked to a member');
      if (database.prepare('SELECT 1 FROM financial_vouchers WHERE ledger_entry_id = ? LIMIT 1').get(row.id)) {
        rowBlockers.push('referenced by a financial voucher');
      }
      if (database.prepare('SELECT 1 FROM payroll_approval_batches WHERE finance_ledger_entry_id = ? LIMIT 1').get(row.id)) {
        rowBlockers.push('referenced by a payroll batch');
      }
      if (database.prepare(`
        SELECT 1 FROM audit_logs
        WHERE entity_type = 'financial_ledger' AND entity_id = ?
        LIMIT 1
      `).get(row.id)) {
        rowBlockers.push('referenced by audit history');
      }
      if (rowBlockers.length) {
        blockers.push({ type: 'ledger', id: row.id, reasons: rowBlockers });
      } else {
        candidates.ledger.push({ id: row.id });
      }
    }
  }

  if (tableExists(database, 'payroll_approval_batches')) {
    const rows = database.prepare(`
      SELECT id, payroll_period, status, workflow_stage, bank_reference,
        deposit_reference, rejection_reason, finance_posted_at, finance_ledger_entry_id
      FROM payroll_approval_batches
      ORDER BY id
    `).all();
    for (const row of rows) {
      if (!hasMarker(
        row.payroll_period,
        row.bank_reference,
        row.deposit_reference,
        row.rejection_reason
      )) continue;
      const rowBlockers = [];
      if (row.status === 'approved' || row.workflow_stage === 'approved') {
        rowBlockers.push('approved payroll history');
      }
      if (row.finance_posted_at || row.finance_ledger_entry_id != null) {
        rowBlockers.push('finance posting exists');
      }
      if (database.prepare('SELECT 1 FROM financial_vouchers WHERE payroll_batch_id = ? LIMIT 1').get(row.id)) {
        rowBlockers.push('referenced by a financial voucher');
      }
      if (rowBlockers.length) {
        blockers.push({ type: 'payroll batch', id: row.id, reasons: rowBlockers });
      } else {
        candidates.payrollBatches.push({ id: row.id });
      }
    }
  }

  if (tableExists(database, 'payroll_deductions')) {
    const rows = database.prepare(`
      SELECT id, payroll_period, remarks, posted_to_ledger
      FROM payroll_deductions
      ORDER BY id
    `).all();
    for (const row of rows) {
      if (!hasMarker(row.payroll_period, row.remarks)) continue;
      if (Number(row.posted_to_ledger) === 1) {
        blockers.push({ type: 'payroll deduction', id: row.id, reasons: ['already posted to ledger'] });
      } else {
        candidates.payrollDeductions.push({ id: row.id });
      }
    }
  }

  if (tableExists(database, 'passbook_transactions')) {
    const rows = database.prepare(`
      SELECT id, payroll_period, reference_no, remarks
      FROM passbook_transactions
      ORDER BY id
    `).all();
    for (const row of rows) {
      if (hasMarker(row.payroll_period, row.reference_no, row.remarks)) {
        candidates.protectedPassbookRows.push({ id: row.id });
      }
    }
  }

  if (tableExists(database, 'saving_interest_runs')) {
    const rows = database.prepare(`
      SELECT payroll_period FROM saving_interest_runs
    `).all();
    for (const row of rows) {
      if (hasMarker(row.payroll_period)) {
        candidates.protectedInterestRuns.push({ payroll_period: row.payroll_period });
      }
    }
  }

  const reportTables = database.prepare(`
    SELECT name FROM sqlite_master
    WHERE type = 'table'
      AND (lower(name) LIKE '%report%' OR lower(name) LIKE '%cache%')
    ORDER BY name
  `).all().map((row) => row.name);

  return {
    candidates,
    blockers,
    reportTables,
    signature: JSON.stringify({ candidates, blockers, reportTables }),
  };
}

function printPlan(plan, protectedSnapshot) {
  console.log('Explicitly tagged cleanup candidates:');
  console.log(`- Financial ledger rows: ${plan.candidates.ledger.length}`);
  console.log(`- Unposted payroll batches: ${plan.candidates.payrollBatches.length}`);
  console.log(`- Unposted payroll deductions: ${plan.candidates.payrollDeductions.length}`);
  console.log(`- Passbook rows needing manual balance reconciliation: ${plan.candidates.protectedPassbookRows.length}`);
  console.log(`- Interest-run guards needing specialized review: ${plan.candidates.protectedInterestRuns.length}`);
  console.log(`- Rows protected by references or posted/approved status: ${plan.blockers.length}`);
  for (const blocker of plan.blockers) {
    console.log(`  - ${blocker.type} #${blocker.id}: ${blocker.reasons.join(', ')}`);
  }
  console.log(`- Report/cache tables found: ${plan.reportTables.length}`);
  for (const tableName of plan.reportTables) console.log(`  - ${tableName} (not auto-deleted)`);
  console.log('Protected table row counts (checksums are verified internally):');
  for (const [tableName, snapshot] of Object.entries(protectedSnapshot)) {
    console.log(`- ${tableName}: ${snapshot.count} row(s)`);
  }
}

async function createVerifiedBackup(database) {
  await fs.mkdir(backupDirectory, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDirectory, `mau_sacco_financial_cleanup_${timestamp}.db`);
  try {
    await fs.access(backupPath);
    throw new Error(`Backup path already exists: ${backupPath}`);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  await backup(database, backupPath);

  const backupDatabase = new DatabaseSync(backupPath, { readOnly: true });
  try {
    const integrity = backupDatabase.prepare('PRAGMA integrity_check').get().integrity_check;
    if (integrity !== 'ok') throw new Error(`Backup integrity check failed: ${integrity}`);
  } finally {
    backupDatabase.close();
  }
  return backupPath;
}

function applyCleanup(database, plan) {
  const lockedPlan = inspectCleanup(database);
  if (lockedPlan.signature !== plan.signature) {
    throw new Error('Database state changed after the dry-run; cleanup aborted.');
  }

  const deleteLedger = database.prepare('DELETE FROM financial_ledger WHERE id = ?');
  for (const row of lockedPlan.candidates.ledger) {
    if (deleteLedger.run(row.id).changes !== 1) {
      throw new Error(`Could not delete tagged financial ledger row ${row.id}.`);
    }
  }
  const deleteBatch = database.prepare('DELETE FROM payroll_approval_batches WHERE id = ?');
  for (const row of lockedPlan.candidates.payrollBatches) {
    if (deleteBatch.run(row.id).changes !== 1) {
      throw new Error(`Could not delete tagged payroll batch ${row.id}.`);
    }
  }
  const deleteDeduction = database.prepare('DELETE FROM payroll_deductions WHERE id = ?');
  for (const row of lockedPlan.candidates.payrollDeductions) {
    if (deleteDeduction.run(row.id).changes !== 1) {
      throw new Error(`Could not delete tagged payroll deduction ${row.id}.`);
    }
  }

  const foreignKeyViolations = database.prepare('PRAGMA foreign_key_check').all();
  if (foreignKeyViolations.length) {
    throw new Error(`Foreign-key check failed with ${foreignKeyViolations.length} violation(s).`);
  }
}

async function main() {
  if (showHelp) {
    printUsage();
    return;
  }
  if (applyChanges && process.env.NODE_ENV === 'production') {
    throw new Error('Apply mode is disabled when NODE_ENV=production.');
  }
  if (applyChanges && (!backendStopped || !backupConfirmed || !testDataConfirmed)) {
    printUsage();
    throw new Error('Apply mode requires a stopped backend, --confirm-backup, and --confirm-test-data-only.');
  }

  const database = new DatabaseSync(databasePath, { readOnly: !applyChanges });
  database.exec('PRAGMA busy_timeout = 5000;');
  database.exec('PRAGMA foreign_keys = ON;');
  try {
    const protectedBefore = getProtectedSnapshot(database);
    const plan = inspectCleanup(database);
    printPlan(plan, protectedBefore);
    if (!applyChanges) {
      console.log('Dry run only; no database changes were made.');
      return;
    }
    if (plan.candidates.protectedPassbookRows.length || plan.candidates.protectedInterestRuns.length) {
      throw new Error('Cleanup refused: passbook or interest-run rows require specialized balance reconciliation.');
    }
    const candidateCount =
      plan.candidates.ledger.length +
      plan.candidates.payrollBatches.length +
      plan.candidates.payrollDeductions.length;
    if (!candidateCount) {
      console.log('No explicitly tagged, safely removable rows were found; no database changes were made.');
      return;
    }

    const backupPath = await createVerifiedBackup(database);
    database.exec('BEGIN IMMEDIATE');
    let transactionOpen = true;
    try {
      applyCleanup(database, plan);
      const protectedAfter = getProtectedSnapshot(database);
      if (JSON.stringify(protectedAfter) !== JSON.stringify(protectedBefore)) {
        throw new Error('A protected table changed during cleanup.');
      }
      database.exec('COMMIT');
      transactionOpen = false;
      console.log(`Cleanup committed. Verified backup: ${backupPath}`);
    } catch (error) {
      if (transactionOpen) database.exec('ROLLBACK');
      throw error;
    }
  } finally {
    database.close();
  }
}

main().catch((error) => {
  console.error(`Financial cleanup failed: ${error.message}`);
  process.exitCode = 1;
});
