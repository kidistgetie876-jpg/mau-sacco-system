const fs = require('node:fs/promises');
const path = require('node:path');
const { DatabaseSync, backup } = require('node:sqlite');
const { parseSavingInterestPeriod, roundMoney } = require('../utils/savingInterest');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const databasePath = path.join(__dirname, '..', 'database', 'mau_sacco.db');
const backupDirectory = path.join(__dirname, '..', 'database', 'backups');
const periodArgumentIndex = process.argv.indexOf('--period');
const confirmationArgumentIndex = process.argv.indexOf('--confirm-period');
const periodInput = periodArgumentIndex >= 0 ? process.argv[periodArgumentIndex + 1] : '';
const confirmedPeriod = confirmationArgumentIndex >= 0
  ? process.argv[confirmationArgumentIndex + 1]
  : '';
const applyChanges = process.argv.includes('--apply');
const backendStopped = process.argv.includes('--backend-stopped');
const backupConfirmed = process.argv.includes('--confirm-backup');
const showHelp = process.argv.includes('--help');

function printUsage() {
  console.log(`Usage:
  node backend/scripts/reset-interest-period.js --period Month/YYYY
  node backend/scripts/reset-interest-period.js --period Month/YYYY --apply --backend-stopped --confirm-backup --confirm-period Month/YYYY

DEVELOPMENT/TESTING ONLY. The default is a read-only dry run. Before apply mode,
stop the backend and make a separate backup of backend/database/mau_sacco.db.
Apply mode also creates and verifies an additional SQLite backup automatically.
Only interest entries and their matching interest ledger/run summaries are reset;
member accounts and non-interest deposits are never deleted. A member is reset
only when the target interest entries are the final Regular Saving transactions.`);
}

function inspectReset(database, period) {
  const interestTransactions = database.prepare(`
    SELECT id, member_id, amount, balance_after
    FROM passbook_transactions
    WHERE account_type = 'regular_saving'
      AND tx_type = 'interest'
      AND lower(trim(payroll_period)) = lower(?)
    ORDER BY member_id, id
  `).all(period.label);
  const reasons = [];
  const memberPlans = [];
  const byMember = new Map();
  for (const transaction of interestTransactions) {
    const transactions = byMember.get(transaction.member_id) || [];
    transactions.push(transaction);
    byMember.set(transaction.member_id, transactions);
  }

  const allRegularTransactions = database.prepare(`
    SELECT id, tx_type, amount, balance_after
    FROM passbook_transactions
    WHERE member_id = ? AND account_type = 'regular_saving'
    ORDER BY id
  `);
  const getMember = database.prepare(`
    SELECT id, member_code, regular_saving_balance
    FROM members WHERE id = ?
  `);
  const hasTransactionReference = database.prepare(`
    SELECT id FROM financial_vouchers WHERE passbook_transaction_id = ?
    UNION ALL
    SELECT id FROM bank_slips WHERE passbook_transaction_id = ?
    LIMIT 1
  `);
  const hasLedgerVoucherReference = database.prepare(`
    SELECT id FROM financial_vouchers WHERE ledger_entry_id = ? LIMIT 1
  `);

  for (const [memberId, transactions] of byMember) {
    const member = getMember.get(memberId);
    if (!member) {
      reasons.push(`A posted interest transaction references missing member ${memberId}.`);
      continue;
    }

    const accountHistory = allRegularTransactions.all(memberId);
    const targetIds = new Set(transactions.map((transaction) => transaction.id));
    const firstTargetId = transactions[0].id;
    const historySuffix = accountHistory.filter((transaction) => transaction.id >= firstTargetId);
    if (historySuffix.length !== targetIds.size || historySuffix.some((row) => !targetIds.has(row.id))) {
      reasons.push(`Member ${member.member_code || memberId} has later Regular Saving transactions; reset would alter their running balance.`);
      continue;
    }

    if (transactions.some((transaction) => (
      hasTransactionReference.get(transaction.id, transaction.id)
    ))) {
      reasons.push(`Member ${member.member_code || memberId} has a voucher or bank slip referencing an interest transaction.`);
      continue;
    }

    const priorHistory = accountHistory.filter((transaction) => transaction.id < firstTargetId);
    let restoredBalance = priorHistory.length
      ? roundMoney(priorHistory[priorHistory.length - 1].balance_after)
      : roundMoney(Number(transactions[0].balance_after) - Number(transactions[0].amount));
    let expectedBalance = restoredBalance;
    let amountsValid = Number.isFinite(restoredBalance);
    for (const transaction of transactions) {
      const amount = Number(transaction.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        amountsValid = false;
        break;
      }
      expectedBalance = roundMoney(expectedBalance + amount);
      if (Math.abs(expectedBalance - Number(transaction.balance_after)) > 0.01) {
        amountsValid = false;
        break;
      }
    }

    const currentBalance = roundMoney(member.regular_saving_balance);
    if (!amountsValid || Math.abs(currentBalance - expectedBalance) > 0.01) {
      reasons.push(`Member ${member.member_code || memberId} has a Regular Saving balance that does not match the interest transaction history.`);
      continue;
    }

    memberPlans.push({
      id: memberId,
      restoredBalance,
      transactionIds: transactions.map((transaction) => transaction.id),
    });
  }

  const totalInterest = roundMoney(
    interestTransactions.reduce((sum, transaction) => sum + Number(transaction.amount), 0)
  );
  const expectedLedgerDescription = `Monthly regular saving interest for ${period.label}`;
  const ledgerRows = database.prepare(`
    SELECT id, amount
    FROM financial_ledger
    WHERE entry_type = 'expense'
      AND category = 'Interest'
      AND description = ?
  `).all(expectedLedgerDescription);
  if (ledgerRows.some((row) => hasLedgerVoucherReference.get(row.id))) {
    reasons.push('A financial voucher references an interest expense ledger entry.');
  }
  if (ledgerRows.some((row) => !Number.isFinite(Number(row.amount)))) {
    reasons.push('An interest expense ledger entry has an invalid amount.');
  }
  const ledgerTotal = roundMoney(
    ledgerRows.reduce((sum, row) => sum + Number(row.amount), 0)
  );
  if (interestTransactions.length && Math.abs(ledgerTotal - totalInterest) > 0.01) {
    reasons.push('Interest expense ledger entries do not match the period interest transactions.');
  }

  const runRows = database.prepare(`
    SELECT payroll_period, members_credited, total_interest, recorded_by
    FROM saving_interest_runs
    WHERE lower(trim(payroll_period)) = lower(?)
  `).all(period.label);
  if (runRows.some((row) => !Number.isFinite(Number(row.total_interest)))) {
    reasons.push('The saved interest-run summary has an invalid total.');
  }
  const runTotal = roundMoney(runRows.reduce((sum, row) => sum + Number(row.total_interest), 0));
  if (runRows.length && Math.abs(runTotal - totalInterest) > 0.01) {
    reasons.push('The saved interest-run summary does not match the period interest transactions.');
  }

  if (!interestTransactions.length) reasons.push('No Regular Saving interest transactions were found for this period.');

  const signature = JSON.stringify({
    interestTransactions,
    memberPlans,
    ledgerRows,
    runRows,
  });
  return {
    safe: reasons.length === 0,
    reasons,
    interestTransactions,
    memberPlans,
    ledgerRows,
    runRows,
    totalInterest,
    signature,
  };
}

function printPlan(period, plan) {
  console.log(`Interest period: ${period.label}`);
  console.log(`Interest transactions: ${plan.interestTransactions.length}`);
  console.log(`Affected members: ${plan.memberPlans.length}`);
  console.log(`Interest total: ${plan.totalInterest.toFixed(2)} ETB`);
  console.log(`Interest ledger rows: ${plan.ledgerRows.length}`);
  console.log(`Interest run rows: ${plan.runRows.length}`);
  console.log(`Safe to reset: ${plan.safe ? 'yes' : 'no'}`);
  for (const reason of plan.reasons) console.log(`- ${reason}`);
}

async function createVerifiedBackup(database) {
  await fs.mkdir(backupDirectory, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `mau_sacco_interest_reset_${timestamp}.db`;
  const backupPath = path.join(backupDirectory, filename);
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

async function main() {
  if (showHelp) {
    printUsage();
    return;
  }

  const period = parseSavingInterestPeriod(periodInput);
  if (!period) {
    printUsage();
    throw new Error('Provide a valid --period in Month/YYYY format.');
  }
  if (applyChanges && process.env.NODE_ENV === 'production') {
    throw new Error('Apply mode is disabled when NODE_ENV=production.');
  }
  if (applyChanges && (
    !backendStopped || !backupConfirmed || confirmedPeriod !== period.label
  )) {
    printUsage();
    throw new Error('Apply mode requires a stopped backend, --confirm-backup, and --confirm-period matching the canonical period exactly.');
  }
  if (applyChanges) {
    console.warn('TEST RESET WARNING: This will modify backend/database/mau_sacco.db.');
    console.warn('Confirm you made a separate backup; a second verified SQLite backup will be created automatically.');
  }

  const database = new DatabaseSync(databasePath, { readOnly: !applyChanges });
  database.exec('PRAGMA busy_timeout = 5000;');
  try {
    const plan = inspectReset(database, period);
    printPlan(period, plan);
    if (!applyChanges) {
      console.log('Dry run only; no database changes were made.');
      return;
    }
    if (!plan.safe) throw new Error('Reset refused because the preflight checks found unsafe or inconsistent data.');

    const backupPath = await createVerifiedBackup(database);
    database.exec('BEGIN IMMEDIATE');
    let transactionOpen = true;
    try {
      const lockedPlan = inspectReset(database, period);
      if (!lockedPlan.safe || lockedPlan.signature !== plan.signature) {
        throw new Error('Database state changed after the backup; reset aborted.');
      }

      const deleteTransaction = database.prepare('DELETE FROM passbook_transactions WHERE id = ?');
      for (const transaction of lockedPlan.interestTransactions) {
        if (deleteTransaction.run(transaction.id).changes !== 1) {
          throw new Error(`Could not remove interest transaction ${transaction.id}.`);
        }
      }
      const updateMember = database.prepare('UPDATE members SET regular_saving_balance = ? WHERE id = ?');
      for (const member of lockedPlan.memberPlans) {
        if (updateMember.run(member.restoredBalance, member.id).changes !== 1) {
          throw new Error(`Could not restore Regular Saving balance for member ${member.id}.`);
        }
      }
      const deleteLedgerEntry = database.prepare('DELETE FROM financial_ledger WHERE id = ?');
      for (const row of lockedPlan.ledgerRows) deleteLedgerEntry.run(row.id);
      const deleteRun = database.prepare(`
        DELETE FROM saving_interest_runs
        WHERE lower(trim(payroll_period)) = lower(?)
      `);
      deleteRun.run(period.label);

      const remainingTransactions = database.prepare(`
        SELECT COUNT(*) AS count
        FROM passbook_transactions
        WHERE account_type = 'regular_saving'
          AND tx_type = 'interest'
          AND lower(trim(payroll_period)) = lower(?)
      `).get(period.label).count;
      if (remainingTransactions !== 0) throw new Error('Interest transactions remain after reset.');

      database.exec('COMMIT');
      transactionOpen = false;
      console.log(`Reset completed. Verified backup: ${backupPath}`);
      console.log('Regular Saving balances were restored to the balance before the removed interest entries.');
    } catch (error) {
      if (transactionOpen) database.exec('ROLLBACK');
      throw error;
    }
  } finally {
    database.close();
  }
}

main().catch((error) => {
  console.error(`Interest reset failed: ${error.message}`);
  process.exitCode = 1;
});
