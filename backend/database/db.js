const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');
const fs = require('fs');
const { systemSettingDefinitions } = require('../utils/systemSettings');
const { initializeSystemAccessControls } = require('../utils/systemAccessControls');
const { ensureDefaultLoanAuthorization } = require('../utils/loanAuthorizationDefaults');
const { initializeMemberTracking } = require('./memberTrackingMigration');

const dbDir = path.join(__dirname);
const dbPath = path.join(dbDir, 'mau_sacco.db');

const pendingRestorePath = path.join(dbDir, 'pending_restore.db');
if (fs.existsSync(pendingRestorePath)) {
  fs.copyFileSync(pendingRestorePath, dbPath);
  fs.unlinkSync(pendingRestorePath);
}

const db = new DatabaseSync(dbPath);

const PAYROLL_APPROVAL_BATCHES_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS payroll_approval_batches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    payroll_period TEXT NOT NULL,
    effective_date TEXT,
    deduction_type TEXT CHECK (
      deduction_type IS NULL OR deduction_type IN ('share', 'saving', 'both', 'loan_repayment')
    ),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    member_count INTEGER NOT NULL DEFAULT 0,
    total_amount REAL NOT NULL DEFAULT 0,
    requested_by INTEGER,
    reviewed_by INTEGER,
    bank_reference TEXT,
    verified_amount REAL,
    workflow_stage TEXT NOT NULL DEFAULT 'submitted' CHECK (
      workflow_stage IN ('authorized', 'submitted', 'approved', 'rejected')
    ),
    receipt_status TEXT,
    deposit_reference TEXT,
    deposit_date TEXT,
    deposit_proof_type TEXT,
    submitted_by INTEGER,
    submitted_at DATETIME,
    finance_posted_at DATETIME,
    finance_ledger_entry_id INTEGER REFERENCES financial_ledger(id) ON DELETE SET NULL,
    rejection_reason TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    reviewed_at DATETIME,
    FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
  );
`;

function getArchiveDateSql(periodExpression, transactionDateExpressions, fallbackDate = 'CURRENT_TIMESTAMP') {
  const periodValue = `trim(COALESCE((${periodExpression}), ''))`;
  const slashPosition = `instr(${periodValue}, '/')`;
  const monthName = `lower(trim(substr(${periodValue}, 1, ${slashPosition} - 1)))`;
  const yearText = `trim(substr(${periodValue}, ${slashPosition} + 1))`;
  const monthNumber = `CASE ${monthName}
    WHEN 'january' THEN 1 WHEN 'february' THEN 2 WHEN 'march' THEN 3
    WHEN 'april' THEN 4 WHEN 'may' THEN 5 WHEN 'june' THEN 6
    WHEN 'july' THEN 7 WHEN 'august' THEN 8 WHEN 'september' THEN 9
    WHEN 'october' THEN 10 WHEN 'november' THEN 11 WHEN 'december' THEN 12
  END`;
  const validPeriod = `(
    ${slashPosition} > 0
    AND (${monthNumber}) IS NOT NULL
    AND ${yearText} GLOB '[0-9][0-9][0-9][0-9]'
    AND CAST(${yearText} AS INTEGER) BETWEEN 1 AND 9999
  )`;
  const transactionDate = `COALESCE(
    ${transactionDateExpressions.map((expression) => `NULLIF(trim(${expression}), '')`).join(', ')},
    ${fallbackDate}
  )`;

  return {
    year: `CASE WHEN ${validPeriod}
      THEN CAST(${yearText} AS INTEGER)
      ELSE CAST(strftime('%Y', ${transactionDate}) AS INTEGER)
    END`,
    month: `CASE WHEN ${validPeriod}
      THEN ${monthNumber}
      ELSE CAST(strftime('%m', ${transactionDate}) AS INTEGER)
    END`,
  };
}

db.exec('PRAGMA busy_timeout = 5000;');
const journalMode = db.prepare('PRAGMA journal_mode = WAL').get()?.journal_mode;
if (typeof journalMode !== 'string' || journalMode.toLowerCase() !== 'wal') {
  throw new Error(`Unable to enable SQLite WAL mode; current mode is "${journalMode || 'unknown'}".`);
}

db.exec('PRAGMA foreign_keys = ON;');

let databaseInitialized = false;
let databaseInitializing = false;

function initDatabase() {
  if (databaseInitialized || databaseInitializing) return;

  databaseInitializing = true;
  try {
    initializeDatabase();
    databaseInitialized = true;
  } finally {
    databaseInitializing = false;
  }
}

function initializeDatabase() {
  db.exec(`
    -- 1. System Users & Roles
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      email TEXT,
      profile_photo_url TEXT,
      employee_id TEXT,
      gender TEXT,
      phone_number TEXT,
      field_of_study TEXT,
      qualification_level TEXT,
      staff_type TEXT,
      nationality TEXT,
      joining_date TEXT,
      monthly_salary REAL CHECK (monthly_salary IS NULL OR monthly_salary >= 0),
      status TEXT NOT NULL DEFAULT 'Active',
      role TEXT NOT NULL CHECK (
        role IN ('admin', 'chairperson', 'loan_committee', 'accountant', 'finance', 'auditor', 'member')
      ),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS university_staff (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id TEXT NOT NULL COLLATE NOCASE,
      user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
      full_name TEXT NOT NULL,
      gender TEXT NOT NULL,
      phone_number TEXT NOT NULL,
      field_of_study TEXT NOT NULL,
      qualification_level TEXT NOT NULL,
      staff_type TEXT NOT NULL,
      job_title TEXT,
      department TEXT,
      status TEXT NOT NULL,
      nationality TEXT NOT NULL,
      joining_date TEXT NOT NULL,
      monthly_salary REAL NOT NULL CHECK (monthly_salary >= 0),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_university_staff_employee_id
      ON university_staff(lower(trim(employee_id)));

    -- 2. MAU SACCO Members
    CREATE TABLE IF NOT EXISTS members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE,
      ledger_no TEXT UNIQUE,
      employee_id TEXT,
      member_code TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      gender TEXT CHECK (gender IS NULL OR gender IN ('Male', 'Female')),
      marital_status TEXT DEFAULT 'single' CHECK (marital_status IN ('married', 'single')),
      job_title TEXT,
      department TEXT NOT NULL,
      staff_category TEXT NOT NULL DEFAULT 'academic' CHECK (staff_category IN ('academic', 'admin')),
      employment_type TEXT NOT NULL DEFAULT 'permanent' CHECK (employment_type IN ('permanent', 'contract')),
      phone TEXT NOT NULL,
      office_phone TEXT,
      email TEXT,
      id_card_photo TEXT,
      back_id_photo TEXT,
      selfie_photo TEXT,
      zone TEXT,
      woreda TEXT,
      town TEXT,
      kebele TEXT,
      house_no TEXT,
      monthly_salary REAL NOT NULL DEFAULT 0,
      annual_income_estimate REAL DEFAULT 0,
      monthly_regular_saving REAL NOT NULL DEFAULT 100,
      monthly_saving_percentage REAL CHECK (
        monthly_saving_percentage IS NULL OR
        (monthly_saving_percentage > 0 AND monthly_saving_percentage <= 100)
      ),
      monthly_saving_type TEXT NOT NULL DEFAULT 'regular_saving' CHECK (
        monthly_saving_type IN ('regular_saving', 'non_regular_saving')
      ),
      interest_preference TEXT NOT NULL DEFAULT 'conventional' CHECK (
        interest_preference IN ('conventional', 'interest_free')
      ),
      registration_fee REAL NOT NULL DEFAULT 50,
      bank_account TEXT,
      beneficiary_name TEXT,
      beneficiary_relation TEXT,
      requested_share_count INTEGER NOT NULL DEFAULT 0 CHECK (requested_share_count >= 0),
      requested_share_amount REAL NOT NULL DEFAULT 0 CHECK (requested_share_amount >= 0),
      regular_saving_balance REAL NOT NULL DEFAULT 0,
      non_regular_saving_balance REAL NOT NULL DEFAULT 0,
      share_count INTEGER NOT NULL DEFAULT 0,
      share_balance REAL NOT NULL DEFAULT 0,
      warning_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (
        status IN ('pending', 'active', 'rejected', 'suspended', 'dismissed', 'resigned')
      ),
      rejection_reason TEXT,
      application_username TEXT,
      application_password_hash TEXT,
      approved_by INTEGER,
      approved_at DATETIME,
      joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      terminated_at DATETIME,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (approved_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS member_code_sequence (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      last_value INTEGER NOT NULL DEFAULT 0 CHECK (last_value >= 0)
    );

    -- 3. Member Passbook Ledger
    CREATE TABLE IF NOT EXISTS passbook_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL,
      account_type TEXT NOT NULL CHECK (account_type IN ('regular_saving', 'non_regular_saving', 'share')),
      tx_type TEXT NOT NULL CHECK (tx_type IN ('deposit', 'withdrawal', 'interest', 'dividend', 'settlement')),
      unit_share_price REAL DEFAULT 0,
      share_qty INTEGER DEFAULT 0,
      amount REAL NOT NULL,
      balance_after REAL NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'payroll_deduction' CHECK (
        payment_method IN ('payroll_deduction', 'bank_transfer', 'system')
      ),
      payroll_period TEXT,
      reference_no TEXT,
      remarks TEXT,
      recorded_by INTEGER,
      tx_date DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (member_id) REFERENCES members(id),
      FOREIGN KEY (recorded_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS member_transaction_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL,
      request_type TEXT NOT NULL DEFAULT 'transaction' CHECK (
        request_type IN ('transaction', 'saving_plan')
      ),
      account_type TEXT NOT NULL CHECK (
        account_type IN ('regular_saving', 'non_regular_saving', 'share')
      ),
      tx_type TEXT NOT NULL CHECK (tx_type IN ('deposit', 'withdrawal')),
      amount REAL NOT NULL,
      unit_share_price REAL NOT NULL DEFAULT 0,
      share_qty INTEGER NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'bank_transfer' CHECK (
        payment_method IN ('bank_transfer', 'system')
      ),
      payroll_period TEXT,
      reference_no TEXT,
      remarks TEXT,
      monthly_regular_saving REAL,
      interest_preference TEXT CHECK (
        interest_preference IS NULL OR interest_preference IN ('conventional', 'interest_free')
      ),
      requested_by INTEGER,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
      reviewed_by INTEGER,
      reviewed_at DATETIME,
      rejection_reason TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE,
      FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_member_transaction_requests_status
      ON member_transaction_requests(status, created_at);

    CREATE TABLE IF NOT EXISTS saving_withdrawal_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL,
      amount REAL NOT NULL CHECK (amount > 0),
      reason TEXT NOT NULL,
      requested_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending' CHECK (
        status IN ('Pending', 'Approved', 'Rejected')
      ),
      threshold_exception INTEGER NOT NULL DEFAULT 0 CHECK (threshold_exception IN (0, 1)),
      reviewed_by INTEGER,
      reviewed_at DATETIME,
      review_note TEXT,
      rejection_reason TEXT,
      disbursed_by INTEGER,
      disbursed_at DATETIME,
      voucher_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE,
      FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (disbursed_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_saving_withdrawal_requests_status
      ON saving_withdrawal_requests(status, disbursed_at, created_at);
    CREATE INDEX IF NOT EXISTS idx_saving_withdrawal_requests_member
      ON saving_withdrawal_requests(member_id, status);

    -- One interest posting per payroll period
    CREATE TABLE IF NOT EXISTS saving_interest_runs (
      payroll_period TEXT PRIMARY KEY,
      members_credited INTEGER NOT NULL,
      total_interest REAL NOT NULL,
      recorded_by INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_run_at DATETIME,
      credited_at DATETIME,
      interest_start_date TEXT,
      interest_end_date TEXT,
      interest_credited_date TEXT,
      FOREIGN KEY (recorded_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS saving_windows (
      period TEXT PRIMARY KEY,
      opens_at TEXT NOT NULL,
      opened_at TEXT NOT NULL,
      closes_at TEXT NOT NULL,
      closed_at TEXT,
      purpose TEXT NOT NULL DEFAULT 'SAVING' CHECK (purpose = 'SAVING'),
      opened_by INTEGER NOT NULL,
      reason TEXT,
      closed_by INTEGER,
      FOREIGN KEY (opened_by) REFERENCES users(id),
      FOREIGN KEY (closed_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS monthly_windows (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      month_name TEXT NOT NULL CHECK (
        month_name IN (
          'January', 'February', 'March', 'April', 'May', 'June',
          'July', 'August', 'September', 'October', 'November', 'December'
        )
      ),
      budget_year INTEGER NOT NULL CHECK (budget_year BETWEEN 1 AND 9999),
      status TEXT NOT NULL DEFAULT 'closed' CHECK (status IN ('open', 'closed')),
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (month_name, budget_year)
    );

    CREATE INDEX IF NOT EXISTS idx_monthly_windows_year_month
      ON monthly_windows(budget_year, month_name);

    CREATE TABLE IF NOT EXISTS workflow_authorizations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purpose TEXT NOT NULL CHECK (purpose IN ('SAVING', 'INTEREST', 'LOAN')),
      period TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('open', 'closed')),
      opened_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      opened_at DATETIME,
      reason TEXT,
      interest_start_date TEXT,
      interest_end_date TEXT,
      interest_credited_date TEXT,
      closed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      closed_at DATETIME
    );

    CREATE INDEX IF NOT EXISTS idx_workflow_authorizations_scope
      ON workflow_authorizations(purpose, period, id DESC);
    CREATE INDEX IF NOT EXISTS idx_workflow_authorizations_active
      ON workflow_authorizations(purpose, status);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_workflow_single_active_interest_loan
      ON workflow_authorizations(purpose)
      WHERE status = 'open' AND purpose IN ('INTEREST', 'LOAN');

    CREATE TABLE IF NOT EXISTS role_authorizations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role TEXT NOT NULL,
      month_name TEXT NOT NULL,
      budget_year INTEGER NOT NULL,
      period TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'processed')),
      opened_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      opened_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      closed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      closed_at DATETIME,
      processed_at DATETIME,
      UNIQUE (role, period)
    );

    CREATE INDEX IF NOT EXISTS idx_role_authorizations_role_status
      ON role_authorizations(role, status);

    CREATE TABLE IF NOT EXISTS role_notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      authorization_id INTEGER NOT NULL REFERENCES role_authorizations(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      title TEXT NOT NULL,
      detail TEXT NOT NULL,
      target_tab TEXT NOT NULL,
      month_name TEXT NOT NULL,
      budget_year INTEGER NOT NULL,
      period TEXT NOT NULL,
      reason TEXT NOT NULL,
      opened_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      opened_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      read_at DATETIME,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_role_notifications_role_read
      ON role_notifications(role, read_at, id DESC);

    -- 4. Monthly Payroll Deductions
    CREATE TABLE IF NOT EXISTS payroll_deductions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payroll_period TEXT NOT NULL,
      member_id INTEGER NOT NULL,
      ledger_no TEXT,
      staff_category TEXT NOT NULL CHECK (staff_category IN ('academic', 'admin')),
      saving_amount REAL NOT NULL DEFAULT 0,
      share_amount REAL NOT NULL DEFAULT 0,
      share_qty INTEGER NOT NULL DEFAULT 0,
      loan_repayment_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      remarks TEXT,
      posted_to_ledger INTEGER NOT NULL DEFAULT 0,
      recorded_by INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (member_id) REFERENCES members(id),
      FOREIGN KEY (recorded_by) REFERENCES users(id)
    );

    ${PAYROLL_APPROVAL_BATCHES_TABLE_SQL}

    CREATE INDEX IF NOT EXISTS idx_payroll_approval_batches_status
      ON payroll_approval_batches(status, created_at);

    CREATE TABLE IF NOT EXISTS payroll_approval_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_id INTEGER NOT NULL,
      member_id INTEGER NOT NULL,
      ledger_no TEXT,
      staff_category TEXT NOT NULL CHECK (staff_category IN ('academic', 'admin')),
      saving_account_type TEXT NOT NULL CHECK (
        saving_account_type IN ('regular_saving', 'non_regular_saving')
      ),
      saving_amount REAL NOT NULL DEFAULT 0,
      share_amount REAL NOT NULL DEFAULT 0,
      share_qty INTEGER NOT NULL DEFAULT 0,
      unit_share_price REAL NOT NULL DEFAULT 0,
      loan_repayment_amount REAL NOT NULL DEFAULT 0,
      loan_id INTEGER,
      loan_schedule_id INTEGER,
      total_amount REAL NOT NULL DEFAULT 0,
      remarks TEXT,
      FOREIGN KEY (batch_id) REFERENCES payroll_approval_batches(id) ON DELETE CASCADE,
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE,
      FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE SET NULL,
      FOREIGN KEY (loan_schedule_id) REFERENCES loan_schedule(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_payroll_approval_items_batch
      ON payroll_approval_items(batch_id, member_id);

    -- 5. Loans
    CREATE TABLE IF NOT EXISTS loans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      loan_code TEXT UNIQUE NOT NULL,
      member_id INTEGER NOT NULL,
      loan_type TEXT NOT NULL DEFAULT 'interest_15' CHECK (
        loan_type IN ('interest_15', 'interest_free_service_10')
      ),
      requested_amount REAL NOT NULL,
      approved_amount REAL,
      principal_amount REAL NOT NULL DEFAULT 0,
      annual_interest_rate REAL NOT NULL,
      service_charge_rate REAL NOT NULL DEFAULT 0,
      term_months INTEGER NOT NULL CHECK (term_months > 0),
      purpose TEXT NOT NULL,
      existing_debts_note TEXT,
      collateral_type TEXT NOT NULL CHECK (
        collateral_type IN ('self_capital', 'guarantor', 'house_map', 'mixed')
      ),
      collateral_details TEXT,
      own_capital_at_application REAL NOT NULL,
      max_eligible_amount REAL NOT NULL,
      covered_by_own_capital REAL NOT NULL,
      extra_guaranteed_amount REAL NOT NULL DEFAULT 0,
      monthly_installment REAL NOT NULL DEFAULT 0,
      total_payable REAL NOT NULL DEFAULT 0,
      remaining_balance REAL NOT NULL DEFAULT 0,
      spouse_name TEXT,
      witness_1 TEXT,
      witness_2 TEXT,
      witness_3 TEXT,
      status TEXT NOT NULL DEFAULT 'pending_committee' CHECK (
        status IN ('pending_committee', 'committee_reviewed', 'approved', 'disbursed', 'rejected', 'completed', 'defaulted')
      ),
      reviewed_by INTEGER,
      committee_note TEXT,
      committee_members_names TEXT,
      committee_meeting_date TEXT,
      approved_by INTEGER,
      chairperson_approved_by INTEGER,
      chairperson_approved_at DATETIME,
      disbursement_status TEXT NOT NULL DEFAULT 'not_ready' CHECK (
        disbursement_status IN ('not_ready', 'ready_for_finance', 'disbursed')
      ),
      chairperson_note TEXT,
      disbursement_ref TEXT,
      committee_request_docs TEXT,
      followup_note TEXT,
      declaration_no_other_active_loan INTEGER NOT NULL DEFAULT 0 CHECK (
        declaration_no_other_active_loan IN (0, 1)
      ),
      declaration_proper_use INTEGER NOT NULL DEFAULT 0 CHECK (
        declaration_proper_use IN (0, 1)
      ),
      start_date DATE,
      disbursed_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (member_id) REFERENCES members(id),
      FOREIGN KEY (reviewed_by) REFERENCES users(id),
      FOREIGN KEY (approved_by) REFERENCES users(id),
      FOREIGN KEY (chairperson_approved_by) REFERENCES users(id)
    );

    -- 6. Loan Amortization Schedule & Repayments
    CREATE TABLE IF NOT EXISTS loan_schedule (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      loan_id INTEGER NOT NULL,
      installment_no INTEGER NOT NULL,
      due_date DATE NOT NULL,
      beginning_balance REAL NOT NULL,
      principal_amount REAL NOT NULL,
      interest_amount REAL NOT NULL,
      total_payment REAL NOT NULL,
      ending_balance REAL NOT NULL,
      cumulative_interest REAL NOT NULL,
      days INTEGER,
      combined_capital REAL,
      is_paid INTEGER NOT NULL DEFAULT 0,
      paid_at DATETIME,
      payment_method TEXT,
      payment_reference TEXT,
      recorded_by INTEGER,
      FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,
      FOREIGN KEY (recorded_by) REFERENCES users(id)
    );

    -- 7. Loan Guarantors
    CREATE TABLE IF NOT EXISTS loan_guarantors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      loan_id INTEGER NOT NULL,
      guarantor_member_id INTEGER,
      guarantor_name TEXT NOT NULL,
      guarantor_job TEXT,
      guarantor_workplace TEXT,
      guarantor_phone TEXT,
      guarantor_office_phone TEXT,
      guarantor_address TEXT,
      guarantor_salary REAL DEFAULT 0,
      guarantor_spouse_name TEXT,
      guaranteed_amount REAL NOT NULL,
      collateral_doc_ref TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,
      FOREIGN KEY (guarantor_member_id) REFERENCES members(id)
    );

    -- 8. 3-Strike Warnings
    CREATE TABLE IF NOT EXISTS warnings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL,
      reason TEXT NOT NULL CHECK (reason IN ('missed_saving', 'missed_loan_repayment', 'other')),
      warning_number INTEGER NOT NULL CHECK (warning_number IN (1, 2, 3)),
      notes TEXT,
      issued_by INTEGER,
      issued_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (member_id) REFERENCES members(id),
      FOREIGN KEY (issued_by) REFERENCES users(id)
    );

    -- 9. Income & Expense Ledger
    CREATE TABLE IF NOT EXISTS financial_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entry_type TEXT NOT NULL CHECK (entry_type IN ('income', 'expense')),
      category TEXT NOT NULL,
      amount REAL NOT NULL,
      description TEXT,
      bank_reference TEXT,
      affects_treasury INTEGER NOT NULL DEFAULT 1 CHECK (affects_treasury IN (0, 1)),
      member_id INTEGER,
      loan_id INTEGER REFERENCES loans(id) ON DELETE SET NULL,
      loan_schedule_id INTEGER REFERENCES loan_schedule(id) ON DELETE SET NULL,
      recorded_by INTEGER,
      entry_date DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (member_id) REFERENCES members(id),
      FOREIGN KEY (recorded_by) REFERENCES users(id)
    );

    -- 10. Annual Dividend Distributions
    CREATE TABLE IF NOT EXISTS dividend_distributions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fiscal_year TEXT NOT NULL,
      period_start TEXT,
      period_end TEXT,
      total_profit_pool REAL NOT NULL,
      member_id INTEGER NOT NULL,
      share_count INTEGER NOT NULL DEFAULT 0,
      share_amount REAL NOT NULL DEFAULT 0,
      days_held INTEGER NOT NULL DEFAULT 0,
      member_eta REAL NOT NULL DEFAULT 0,
      total_eta REAL NOT NULL DEFAULT 0,
      share_weight REAL NOT NULL,
      gross_dividend REAL NOT NULL DEFAULT 0,
      dividend_tax REAL NOT NULL DEFAULT 0,
      dividend_amount REAL NOT NULL,
      distributed_by INTEGER,
      distributed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (member_id) REFERENCES members(id),
      FOREIGN KEY (distributed_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS financial_vouchers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      voucher_no TEXT UNIQUE,
      voucher_type TEXT NOT NULL CHECK (voucher_type IN ('receipt', 'payment')),
      category TEXT NOT NULL,
      passbook_transaction_id INTEGER UNIQUE,
      ledger_entry_id INTEGER UNIQUE,
      member_id INTEGER,
      amount REAL NOT NULL,
      payroll_batch_id INTEGER,
      description TEXT,
      bank_reference TEXT,
      issued_by INTEGER,
      issued_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CHECK (passbook_transaction_id IS NOT NULL OR ledger_entry_id IS NOT NULL),
      FOREIGN KEY (passbook_transaction_id) REFERENCES passbook_transactions(id),
      FOREIGN KEY (ledger_entry_id) REFERENCES financial_ledger(id),
      FOREIGN KEY (member_id) REFERENCES members(id),
      FOREIGN KEY (issued_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS loan_repayment_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      loan_id INTEGER NOT NULL,
      member_id INTEGER NOT NULL,
      loan_schedule_id INTEGER UNIQUE,
      repayment_type TEXT NOT NULL CHECK (
        repayment_type IN ('installment', 'extra_principal', 'early_settlement')
      ),
      amount REAL NOT NULL CHECK (amount > 0),
        payment_method TEXT,
      payroll_period TEXT,
      remaining_balance REAL NOT NULL DEFAULT 0,
      transfer_status TEXT NOT NULL DEFAULT 'pending_accountant' CHECK (
        transfer_status IN ('pending_accountant', 'transferred')
      ),
      transfer_reference TEXT,
      deducted_by INTEGER,
      deducted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      transferred_by INTEGER,
      transferred_at DATETIME,
      receipt_voucher_id INTEGER,
      FOREIGN KEY (loan_id) REFERENCES loans(id),
      FOREIGN KEY (member_id) REFERENCES members(id),
      FOREIGN KEY (loan_schedule_id) REFERENCES loan_schedule(id),
      FOREIGN KEY (deducted_by) REFERENCES users(id),
      FOREIGN KEY (transferred_by) REFERENCES users(id),
      FOREIGN KEY (receipt_voucher_id) REFERENCES financial_vouchers(id)
    );

    CREATE INDEX IF NOT EXISTS idx_loan_repayment_records_member
      ON loan_repayment_records(member_id, deducted_at DESC);
    CREATE INDEX IF NOT EXISTS idx_loan_repayment_records_transfer
      ON loan_repayment_records(transfer_status, id DESC);

    CREATE INDEX IF NOT EXISTS idx_financial_vouchers_issued_at
      ON financial_vouchers(issued_at, id);

    CREATE TABLE IF NOT EXISTS bank_slips (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      system_reference TEXT NOT NULL UNIQUE,
      bank_name TEXT NOT NULL DEFAULT 'Commercial Bank of Ethiopia (CBE)',
      member_id INTEGER NOT NULL,
      account_type TEXT NOT NULL CHECK (
        account_type IN ('regular_saving', 'non_regular_saving', 'share')
      ),
      transaction_type TEXT NOT NULL CHECK (transaction_type IN ('deposit', 'withdrawal')),
      share_qty INTEGER NOT NULL DEFAULT 0 CHECK (share_qty >= 0),
      unit_share_price REAL CHECK (unit_share_price IS NULL OR unit_share_price > 0),
      month_name TEXT,
      budget_year INTEGER,
      expected_amount REAL CHECK (expected_amount IS NULL OR expected_amount > 0),
      amount REAL CHECK (amount IS NULL OR amount > 0),
      previous_balance REAL CHECK (previous_balance IS NULL OR previous_balance >= 0),
      new_balance REAL CHECK (new_balance IS NULL OR new_balance >= 0),
      bank_reference TEXT,
      deposit_reference TEXT,
      deposit_date TEXT,
      bank_document_filename TEXT,
      bank_document_original_name TEXT,
      bank_document_mime_type TEXT,
      share_balance_applied INTEGER NOT NULL DEFAULT 0 CHECK (share_balance_applied IN (0, 1)),
      status TEXT NOT NULL DEFAULT 'draft' CHECK (
        status IN ('draft', 'submitted', 'submitted_for_verification', 'verified', 'vouchered', 'rejected')
      ),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      submitted_at DATETIME,
      verified_by INTEGER,
      verified_at DATETIME,
      verification_note TEXT,
      passbook_transaction_id INTEGER UNIQUE,
      voucher_id INTEGER UNIQUE,
      CHECK (
        (account_type = 'share' AND share_qty > 0) OR
        (account_type != 'share' AND share_qty = 0)
      ),
      CHECK (
        transaction_type != 'deposit' OR account_type != 'regular_saving' OR
        (month_name IS NOT NULL AND budget_year IS NOT NULL)
      ),
      CHECK (
        transaction_type != 'deposit' OR account_type != 'share' OR unit_share_price IS NOT NULL
      ),
      CHECK (
        transaction_type != 'deposit' OR expected_amount IS NOT NULL
      ),
      CHECK (
        transaction_type != 'deposit' OR status NOT IN ('verified', 'vouchered') OR
        (amount IS NOT NULL AND bank_reference IS NOT NULL AND verified_at IS NOT NULL)
      ),
      FOREIGN KEY (member_id) REFERENCES members(id),
      FOREIGN KEY (verified_by) REFERENCES users(id),
      FOREIGN KEY (passbook_transaction_id) REFERENCES passbook_transactions(id),
      FOREIGN KEY (voucher_id) REFERENCES financial_vouchers(id)
    );

    CREATE INDEX IF NOT EXISTS idx_bank_slips_member_created
      ON bank_slips(member_id, created_at, id);
    CREATE INDEX IF NOT EXISTS idx_bank_slips_status_created
      ON bank_slips(status, created_at, id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_bank_slips_unique_cbe_reference
      ON bank_slips(bank_reference)
      WHERE transaction_type = 'deposit'
        AND status IN ('verified', 'vouchered')
        AND bank_reference IS NOT NULL;

    CREATE TABLE IF NOT EXISTS non_regular_saving_deposits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL,
      transaction_type TEXT NOT NULL DEFAULT 'deposit' CHECK (transaction_type IN ('deposit', 'withdrawal')),
      amount REAL NOT NULL CHECK (amount > 0),
      effective_deposit_date TEXT NOT NULL,
      bank_reference TEXT NOT NULL,
      notes TEXT,
      attachment_filename TEXT NOT NULL,
      attachment_original_name TEXT NOT NULL,
      attachment_mime_type TEXT NOT NULL,
      attachment_size INTEGER NOT NULL,
      system_reference TEXT UNIQUE,
      status TEXT NOT NULL DEFAULT 'pending_accountant' CHECK (
        status IN ('pending_accountant', 'pending_finance', 'finance_verified', 'returned', 'approved')
      ),
      finance_verified_amount REAL,
      finance_bank_reference TEXT,
      finance_notes TEXT,
      finance_verified_by INTEGER,
      finance_verified_at DATETIME,
      decision_reason TEXT,
      passbook_transaction_id INTEGER UNIQUE,
      ledger_entry_id INTEGER UNIQUE,
      voucher_id INTEGER UNIQUE,
      submitted_by INTEGER,
      submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      approved_by INTEGER,
      approved_at DATETIME,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (member_id) REFERENCES members(id),
      FOREIGN KEY (finance_verified_by) REFERENCES users(id),
      FOREIGN KEY (passbook_transaction_id) REFERENCES passbook_transactions(id),
      FOREIGN KEY (ledger_entry_id) REFERENCES financial_ledger(id),
      FOREIGN KEY (voucher_id) REFERENCES financial_vouchers(id),
      FOREIGN KEY (submitted_by) REFERENCES users(id),
      FOREIGN KEY (approved_by) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_non_regular_deposits_status_date
      ON non_regular_saving_deposits(status, submitted_at, id);
    CREATE INDEX IF NOT EXISTS idx_non_regular_deposits_member_date
      ON non_regular_saving_deposits(member_id, submitted_at, id);

    -- 11. Configurable System Settings
    CREATE TABLE IF NOT EXISTS system_settings (
      setting_key TEXT PRIMARY KEY,
      setting_value TEXT NOT NULL,
      description TEXT
    );

    CREATE TABLE IF NOT EXISTS maintenance_mode (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      is_system_closed INTEGER NOT NULL DEFAULT 0 CHECK (is_system_closed IN (0, 1)),
      closure_reason TEXT,
      closed_at TEXT,
      closed_by TEXT,
      custom_title TEXT,
      custom_subtitle TEXT,
      CHECK (
        is_system_closed = 0 OR
        (closure_reason IS NOT NULL AND length(trim(closure_reason)) > 0)
      )
    );
    INSERT OR IGNORE INTO maintenance_mode (id, is_system_closed) VALUES (1, 0);

    CREATE TABLE IF NOT EXISTS system_module_controls (
      module_key TEXT PRIMARY KEY,
      is_open INTEGER NOT NULL DEFAULT 1 CHECK (is_open IN (0, 1))
    );

    CREATE TABLE IF NOT EXISTS system_role_sidebar_visibility (
      role TEXT NOT NULL CHECK (
        role IN ('admin', 'chairperson', 'loan_committee', 'accountant', 'finance', 'auditor', 'member')
      ),
      item_key TEXT NOT NULL,
      is_visible INTEGER NOT NULL DEFAULT 0 CHECK (is_visible IN (0, 1)),
      PRIMARY KEY (role, item_key)
    );

    CREATE TABLE IF NOT EXISTS stored_slips (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_type TEXT NOT NULL CHECK (
        source_type IN ('official_receipt', 'verified_bank_slip', 'payroll_deposit_proof')
      ),
      source_id INTEGER NOT NULL,
      member_id INTEGER,
      payroll_batch_id INTEGER,
      member_code TEXT,
      member_name TEXT,
      document_number TEXT,
      voucher_type TEXT,
      category TEXT,
      amount REAL,
      description TEXT,
      bank_reference TEXT,
      system_reference TEXT,
      account_type TEXT,
      transaction_type TEXT,
      share_qty INTEGER,
      unit_share_price REAL,
      previous_balance REAL,
      new_balance REAL,
      bank_name TEXT,
      account_no TEXT,
      official_bank_name TEXT,
      official_bank_account_name TEXT,
      official_bank_account_number TEXT,
      status TEXT NOT NULL,
      payroll_period TEXT,
      deposit_date TEXT,
      member_count INTEGER,
      bank_document_filename TEXT,
      bank_document_original_name TEXT,
      bank_document_mime_type TEXT,
      issued_by_name TEXT,
      created_at TEXT,
      issued_at TEXT,
      verified_at TEXT,
      archive_year INTEGER NOT NULL,
      archive_month INTEGER NOT NULL CHECK (archive_month BETWEEN 1 AND 12),
      archived_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (source_type, source_id)
    );

    CREATE INDEX IF NOT EXISTS idx_stored_slips_period
      ON stored_slips(archive_year DESC, archive_month DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_stored_slips_member_period
      ON stored_slips(member_id, archive_year DESC, archive_month DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_stored_slips_payroll_period
      ON stored_slips(payroll_batch_id, archive_year DESC, archive_month DESC, id DESC);

    CREATE TABLE IF NOT EXISTS stored_slip_dismissals (
      stored_slip_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      deleted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      deleted_by_name TEXT,
      PRIMARY KEY (stored_slip_id, user_id)
    );

    -- 12. Audit Logs
    CREATE TABLE IF NOT EXISTS member_salary_updates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL,
      previous_salary REAL NOT NULL,
      new_salary REAL NOT NULL,
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reason TEXT NOT NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_member_salary_updates_member
      ON member_salary_updates(member_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      details TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS system_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      action TEXT NOT NULL,
      details TEXT,
      ip_address TEXT,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_system_logs_created_at
      ON system_logs(created_at, id);
    CREATE INDEX IF NOT EXISTS idx_system_logs_action
      ON system_logs(action);

    CREATE TABLE IF NOT EXISTS share_commitment_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
      member_code_snapshot TEXT NOT NULL,
      member_name_snapshot TEXT NOT NULL,
      requested_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      requester_name_snapshot TEXT NOT NULL,
      previous_share_count INTEGER NOT NULL,
      previous_share_amount REAL NOT NULL,
      requested_share_count INTEGER NOT NULL,
      requested_share_amount REAL NOT NULL,
      direction TEXT NOT NULL CHECK (direction IN ('increase', 'decrease')),
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected', 'completed')),
      requested_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      decision_note TEXT,
      decision_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      chairperson_name_snapshot TEXT,
      decided_at DATETIME,
      applied_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      applied_by_name_snapshot TEXT,
      applied_at DATETIME
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_share_commitment_open_member
      ON share_commitment_requests(member_id)
      WHERE status IN ('pending', 'approved');

    -- 13. Auditor Inspection Findings
    CREATE TABLE IF NOT EXISTS audit_findings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'warning' CHECK (severity IN ('info', 'warning', 'critical')),
      target_type TEXT NOT NULL DEFAULT 'general',
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
      created_by INTEGER,
      resolved_by INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      resolved_at DATETIME,
      FOREIGN KEY (created_by) REFERENCES users(id),
      FOREIGN KEY (resolved_by) REFERENCES users(id)
    );
  `);

  const nonRegularDepositDefinition = db.prepare(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'non_regular_saving_deposits'"
  ).get();
  if (!nonRegularDepositDefinition?.sql) {
    throw new Error('Unable to load the Non-Regular Saving deposit schema for migration.');
  }
  const nonRegularDepositColumns = new Set(
    db.prepare('PRAGMA table_info(non_regular_saving_deposits)').all().map((column) => column.name)
  );
  if (
    !nonRegularDepositDefinition.sql.includes("'pending_accountant'") ||
    !nonRegularDepositColumns.has('system_reference') ||
    !nonRegularDepositColumns.has('transaction_type')
  ) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(`
        CREATE TABLE non_regular_saving_deposits_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          member_id INTEGER NOT NULL,
          transaction_type TEXT NOT NULL DEFAULT 'deposit' CHECK (transaction_type IN ('deposit', 'withdrawal')),
          amount REAL NOT NULL CHECK (amount > 0),
          effective_deposit_date TEXT NOT NULL,
          bank_reference TEXT NOT NULL,
          notes TEXT,
          attachment_filename TEXT NOT NULL,
          attachment_original_name TEXT NOT NULL,
          attachment_mime_type TEXT NOT NULL,
          attachment_size INTEGER NOT NULL,
          system_reference TEXT UNIQUE,
          status TEXT NOT NULL DEFAULT 'pending_accountant' CHECK (
            status IN ('pending_accountant', 'pending_finance', 'finance_verified', 'returned', 'approved')
          ),
          finance_verified_amount REAL,
          finance_bank_reference TEXT,
          finance_notes TEXT,
          finance_verified_by INTEGER,
          finance_verified_at DATETIME,
          decision_reason TEXT,
          passbook_transaction_id INTEGER UNIQUE,
          ledger_entry_id INTEGER UNIQUE,
          voucher_id INTEGER UNIQUE,
          submitted_by INTEGER,
          submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          approved_by INTEGER,
          approved_at DATETIME,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (member_id) REFERENCES members(id),
          FOREIGN KEY (finance_verified_by) REFERENCES users(id),
          FOREIGN KEY (passbook_transaction_id) REFERENCES passbook_transactions(id),
          FOREIGN KEY (ledger_entry_id) REFERENCES financial_ledger(id),
          FOREIGN KEY (voucher_id) REFERENCES financial_vouchers(id),
          FOREIGN KEY (submitted_by) REFERENCES users(id),
          FOREIGN KEY (approved_by) REFERENCES users(id)
        );
        INSERT INTO non_regular_saving_deposits_new (
          id, member_id, transaction_type, amount, effective_deposit_date, bank_reference, notes,
          attachment_filename, attachment_original_name, attachment_mime_type,
          attachment_size, status, finance_verified_amount, finance_bank_reference,
          finance_notes, finance_verified_by, finance_verified_at, decision_reason,
          passbook_transaction_id, ledger_entry_id, voucher_id, submitted_by,
          submitted_at, approved_by, approved_at, updated_at
        )
        SELECT
          id, member_id, ${nonRegularDepositColumns.has('transaction_type') ? 'transaction_type' : "'deposit'"}, amount, effective_deposit_date, bank_reference, notes,
          attachment_filename, attachment_original_name, attachment_mime_type,
          attachment_size,
          CASE WHEN status IN ('pending_finance', 'finance_verified') THEN 'pending_accountant' ELSE status END,
          finance_verified_amount, finance_bank_reference, finance_notes,
          finance_verified_by, finance_verified_at, decision_reason,
          passbook_transaction_id, ledger_entry_id, voucher_id, submitted_by,
          submitted_at, approved_by, approved_at,
          ${nonRegularDepositColumns.has('updated_at') ? "COALESCE(updated_at, CURRENT_TIMESTAMP)" : 'CURRENT_TIMESTAMP'}
        FROM non_regular_saving_deposits;
        DROP TABLE non_regular_saving_deposits;
        ALTER TABLE non_regular_saving_deposits_new RENAME TO non_regular_saving_deposits;
      `);
      db.exec('COMMIT;');
    } catch (error) {
      db.exec('ROLLBACK;');
      throw error;
    }
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_non_regular_deposits_status_date
      ON non_regular_saving_deposits(status, submitted_at, id);
    CREATE INDEX IF NOT EXISTS idx_non_regular_deposits_member_date
      ON non_regular_saving_deposits(member_id, submitted_at, id);
  `);

  const memberCodeSources = db.prepare(`
    SELECT member_code AS value FROM members
    UNION ALL SELECT description FROM financial_ledger
    UNION ALL SELECT details FROM audit_logs
    UNION ALL SELECT details FROM system_logs
  `).all();
  const highestRecordedMemberCode = memberCodeSources.reduce((highest, row) => {
    const matches = String(row.value || '').matchAll(/\bMAU-(\d+)\b/gi);
    for (const match of matches) highest = Math.max(highest, Number(match[1]));
    return highest;
  }, 0);
  db.prepare(`
    INSERT INTO member_code_sequence (id, last_value)
    VALUES (1, ?)
    ON CONFLICT(id) DO UPDATE SET
      last_value = MAX(member_code_sequence.last_value, excluded.last_value)
  `).run(highestRecordedMemberCode);

  const bankSlipColumns = new Set(
    db.prepare('PRAGMA table_info(bank_slips)').all().map((column) => column.name)
  );
  if (!bankSlipColumns.has('unit_share_price')) {
    db.exec('ALTER TABLE bank_slips ADD COLUMN unit_share_price REAL;');
  }
  if (!bankSlipColumns.has('expected_amount')) {
    db.exec('ALTER TABLE bank_slips ADD COLUMN expected_amount REAL;');
  }
  if (!bankSlipColumns.has('previous_balance')) {
    db.exec('ALTER TABLE bank_slips ADD COLUMN previous_balance REAL;');
  }
  if (!bankSlipColumns.has('new_balance')) {
    db.exec('ALTER TABLE bank_slips ADD COLUMN new_balance REAL;');
  }
  if (!bankSlipColumns.has('bank_document_filename')) {
    db.exec('ALTER TABLE bank_slips ADD COLUMN bank_document_filename TEXT;');
  }
  if (!bankSlipColumns.has('bank_document_original_name')) {
    db.exec('ALTER TABLE bank_slips ADD COLUMN bank_document_original_name TEXT;');
  }
  if (!bankSlipColumns.has('bank_document_mime_type')) {
    db.exec('ALTER TABLE bank_slips ADD COLUMN bank_document_mime_type TEXT;');
  }
  if (!bankSlipColumns.has('deposit_reference')) {
    db.exec('ALTER TABLE bank_slips ADD COLUMN deposit_reference TEXT;');
  }
  if (!bankSlipColumns.has('deposit_date')) {
    db.exec('ALTER TABLE bank_slips ADD COLUMN deposit_date TEXT;');
  }
  if (!bankSlipColumns.has('share_balance_applied')) {
    db.exec('ALTER TABLE bank_slips ADD COLUMN share_balance_applied INTEGER NOT NULL DEFAULT 0;');
  }
  const bankSlipDefinition = db.prepare(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'bank_slips'"
  ).get();
  if (!bankSlipDefinition?.sql) {
    throw new Error('Unable to load the bank slips schema for migration.');
  }
  if (!bankSlipDefinition.sql.includes("'submitted_for_verification'")) {
    const bankSlipIndexesAndTriggers = db.prepare(`
      SELECT sql FROM sqlite_master
      WHERE tbl_name = 'bank_slips' AND type IN ('index', 'trigger') AND sql IS NOT NULL
    `).all().map((row) => row.sql);
    const bankSlipsNewSql = bankSlipDefinition.sql
      .replace(/^CREATE TABLE\s+(?:IF NOT EXISTS\s+)?bank_slips\b/i, 'CREATE TABLE bank_slips_new')
      .replace(
        "status IN ('draft', 'submitted', 'verified', 'vouchered', 'rejected')",
        "status IN ('draft', 'submitted', 'submitted_for_verification', 'verified', 'vouchered', 'rejected')"
      );
    if (bankSlipsNewSql === bankSlipDefinition.sql) {
      throw new Error('Unable to migrate bank slips to support member deposit proof submissions.');
    }
    const bankSlipColumnList = db.prepare('PRAGMA table_info(bank_slips)').all()
      .map((column) => `"${column.name.replace(/"/g, '""')}"`)
      .join(', ');

    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(bankSlipsNewSql);
      db.exec(`
        INSERT INTO bank_slips_new (${bankSlipColumnList})
        SELECT ${bankSlipColumnList} FROM bank_slips;
        DROP TABLE bank_slips;
        ALTER TABLE bank_slips_new RENAME TO bank_slips;
      `);
      for (const sql of bankSlipIndexesAndTriggers) db.exec(sql);
      db.exec('COMMIT;');
    } catch (error) {
      db.exec('ROLLBACK;');
      throw error;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }
  db.exec(`
    UPDATE bank_slips
    SET expected_amount = CASE
      WHEN transaction_type = 'withdrawal' THEN amount
      WHEN account_type = 'share' AND share_qty * unit_share_price > 0
        THEN share_qty * unit_share_price
      ELSE (
        SELECT CASE WHEN monthly_regular_saving > 0 THEN monthly_regular_saving END
        FROM members
        WHERE members.id = bank_slips.member_id
          AND members.monthly_saving_type = bank_slips.account_type
      )
    END
    WHERE expected_amount IS NULL;

    UPDATE bank_slips
    SET new_balance = (
          SELECT pt.balance_after FROM passbook_transactions pt
          WHERE pt.id = bank_slips.passbook_transaction_id
        ),
        previous_balance = (
          SELECT CASE
            WHEN bank_slips.transaction_type = 'withdrawal' THEN pt.balance_after + pt.amount
            ELSE pt.balance_after - pt.amount
          END
          FROM passbook_transactions pt
          WHERE pt.id = bank_slips.passbook_transaction_id
        )
    WHERE passbook_transaction_id IS NOT NULL
      AND (previous_balance IS NULL OR new_balance IS NULL);

    UPDATE bank_slips
    SET previous_balance = CASE account_type
          WHEN 'regular_saving' THEN (
            SELECT regular_saving_balance FROM members WHERE members.id = bank_slips.member_id
          )
          WHEN 'non_regular_saving' THEN (
            SELECT non_regular_saving_balance FROM members WHERE members.id = bank_slips.member_id
          )
          ELSE (
            SELECT share_balance FROM members WHERE members.id = bank_slips.member_id
          )
        END,
        new_balance = CASE
          WHEN transaction_type = 'deposit' THEN CASE account_type
            WHEN 'regular_saving' THEN (
              SELECT regular_saving_balance FROM members WHERE members.id = bank_slips.member_id
            ) + COALESCE(amount, expected_amount)
            WHEN 'non_regular_saving' THEN (
              SELECT non_regular_saving_balance FROM members WHERE members.id = bank_slips.member_id
            ) + COALESCE(amount, expected_amount)
            ELSE (
              SELECT share_balance FROM members WHERE members.id = bank_slips.member_id
            ) + COALESCE(amount, expected_amount)
          END
          ELSE CASE account_type
            WHEN 'regular_saving' THEN (
              SELECT regular_saving_balance FROM members WHERE members.id = bank_slips.member_id
            ) - COALESCE(amount, expected_amount)
            WHEN 'non_regular_saving' THEN (
              SELECT non_regular_saving_balance FROM members WHERE members.id = bank_slips.member_id
            ) - COALESCE(amount, expected_amount)
            ELSE (
              SELECT share_balance FROM members WHERE members.id = bank_slips.member_id
            ) - COALESCE(amount, expected_amount)
          END
        END
    WHERE previous_balance IS NULL
      AND passbook_transaction_id IS NULL
      AND expected_amount IS NOT NULL;
  `);

  const systemLogCount = db.prepare('SELECT COUNT(*) AS count FROM system_logs').get().count;
  if (systemLogCount === 0) {
    db.exec(`
      INSERT INTO system_logs (user_id, action, details, created_at)
      SELECT user_id, action, details, created_at
      FROM audit_logs
      ORDER BY id ASC
    `);
  }

  const userColumns = new Set(
    db.prepare('PRAGMA table_info(users)').all().map((column) => column.name)
  );
  for (const [column, definition] of [
    ['employee_id', 'TEXT'],
    ['gender', 'TEXT'],
    ['phone_number', 'TEXT'],
    ['field_of_study', 'TEXT'],
    ['qualification_level', 'TEXT'],
    ['staff_type', 'TEXT'],
    ['nationality', 'TEXT'],
    ['joining_date', 'TEXT'],
    ['monthly_salary', 'REAL CHECK (monthly_salary IS NULL OR monthly_salary >= 0)'],
    ['status', "TEXT NOT NULL DEFAULT 'Active'"],
    ['updated_at', 'DATETIME'],
  ]) {
    if (!userColumns.has(column)) {
      db.exec(`ALTER TABLE users ADD COLUMN ${column} ${definition};`);
    }
  }
  const payrollDeductionColumns = new Set(
    db.prepare('PRAGMA table_info(payroll_deductions)').all().map((column) => column.name)
  );
  for (const [column, definition] of [
    ['share_amount', 'REAL NOT NULL DEFAULT 0'],
    ['share_qty', 'INTEGER NOT NULL DEFAULT 0'],
  ]) {
    if (!payrollDeductionColumns.has(column)) {
      db.exec(`ALTER TABLE payroll_deductions ADD COLUMN ${column} ${definition};`);
    }
  }
  const payrollItemColumns = new Set(
    db.prepare('PRAGMA table_info(payroll_approval_items)').all().map((column) => column.name)
  );
  for (const [column, definition] of [
    ['share_amount', 'REAL NOT NULL DEFAULT 0'],
    ['share_qty', 'INTEGER NOT NULL DEFAULT 0'],
    ['unit_share_price', 'REAL NOT NULL DEFAULT 0'],
  ]) {
    if (!payrollItemColumns.has(column)) {
      db.exec(`ALTER TABLE payroll_approval_items ADD COLUMN ${column} ${definition};`);
    }
  }
  const universityStaffColumns = new Set(
    db.prepare('PRAGMA table_info(university_staff)').all().map((column) => column.name)
  );
  if (!universityStaffColumns.has('user_id')) {
    db.exec('ALTER TABLE university_staff ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;');
  }
  for (const [column, definition] of [
    ['job_title', 'TEXT'],
    ['department', 'TEXT'],
  ]) {
    if (!universityStaffColumns.has(column)) {
      db.exec(`ALTER TABLE university_staff ADD COLUMN ${column} ${definition};`);
    }
  }
  db.exec(`
    UPDATE university_staff SET
      job_title = COALESCE(NULLIF(trim(job_title), ''), staff_type),
      department = COALESCE(NULLIF(trim(department), ''), field_of_study)
    WHERE job_title IS NULL OR trim(job_title) = ''
       OR department IS NULL OR trim(department) = '';
  `);
  db.exec(`
    UPDATE users SET status = CASE WHEN is_active = 1 THEN 'Active' ELSE 'Inactive' END;
    UPDATE users SET updated_at = COALESCE(updated_at, created_at, CURRENT_TIMESTAMP);
    UPDATE users SET
      employee_id = (SELECT employee_id FROM university_staff WHERE user_id = users.id),
      gender = (SELECT gender FROM university_staff WHERE user_id = users.id),
      phone_number = (SELECT phone_number FROM university_staff WHERE user_id = users.id),
      field_of_study = (SELECT field_of_study FROM university_staff WHERE user_id = users.id),
      qualification_level = (SELECT qualification_level FROM university_staff WHERE user_id = users.id),
      staff_type = (SELECT staff_type FROM university_staff WHERE user_id = users.id),
      nationality = (SELECT nationality FROM university_staff WHERE user_id = users.id),
      joining_date = (SELECT joining_date FROM university_staff WHERE user_id = users.id),
      monthly_salary = (SELECT monthly_salary FROM university_staff WHERE user_id = users.id)
    WHERE id IN (SELECT user_id FROM university_staff WHERE user_id IS NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_employee_id
      ON users(lower(trim(employee_id)))
      WHERE employee_id IS NOT NULL AND trim(employee_id) <> '';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_university_staff_user_id
      ON university_staff(user_id)
      WHERE user_id IS NOT NULL;
  `);
  if (!userColumns.has('email')) {
    db.exec('ALTER TABLE users ADD COLUMN email TEXT;');
  }
  if (!userColumns.has('profile_photo_url')) {
    db.exec('ALTER TABLE users ADD COLUMN profile_photo_url TEXT;');
  }

  const usersDefinition = db.prepare(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'"
  ).get();
  if (usersDefinition && !/role IN\s*\([^)]*'finance'/.test(usersDefinition.sql)) {
    const roleConstraint = /role IN\s*\(\s*'admin'\s*,\s*'chairperson'\s*,\s*'loan_committee'\s*,\s*'accountant'\s*,\s*'auditor'\s*,\s*'member'\s*\)/;
    const updatedUsersSql = usersDefinition.sql.replace(
      roleConstraint,
      "role IN ('admin', 'chairperson', 'loan_committee', 'accountant', 'finance', 'auditor', 'member')"
    );
    if (updatedUsersSql === usersDefinition.sql) {
      throw new Error('Unable to migrate the users table to support the Finance role.');
    }

    const usersNewSql = updatedUsersSql.replace(
      /^CREATE TABLE\s+users\b/i,
      'CREATE TABLE users_new'
    );
    const userColumnsToCopy = db.prepare('PRAGMA table_info(users)').all()
      .map((column) => `"${column.name.replace(/"/g, '""')}"`)
      .join(', ');
    const userIndexesAndTriggers = db.prepare(`
      SELECT sql FROM sqlite_master
      WHERE tbl_name = 'users' AND type IN ('index', 'trigger') AND sql IS NOT NULL
    `).all().map((row) => row.sql);

    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(usersNewSql);
      db.exec(`
        INSERT INTO users_new (${userColumnsToCopy})
        SELECT ${userColumnsToCopy} FROM users;
        DROP TABLE users;
        ALTER TABLE users_new RENAME TO users;
      `);
      for (const sql of userIndexesAndTriggers) db.exec(sql);
      db.exec('COMMIT;');
    } catch (error) {
      db.exec('ROLLBACK;');
      throw error;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  const payrollBatchColumns = new Set(
    db.prepare('PRAGMA table_info(payroll_approval_batches)').all().map((column) => column.name)
  );
  const payrollBatchDefinition = db.prepare(`
    SELECT sql FROM sqlite_master
    WHERE type = 'table' AND name = 'payroll_approval_batches'
  `).get();
  const oldDeductionTypeConstraint = "deduction_type IN ('share', 'saving', 'both')";
  if (payrollBatchDefinition?.sql?.includes(oldDeductionTypeConstraint)) {
    const payrollBatchColumnsToCopy = db.prepare('PRAGMA table_info(payroll_approval_batches)')
      .all()
      .map((column) => `"${column.name.replace(/"/g, '""')}"`)
      .join(', ');
    const payrollBatchObjects = db.prepare(`
      SELECT sql FROM sqlite_master
      WHERE tbl_name = 'payroll_approval_batches'
        AND type IN ('index', 'trigger') AND sql IS NOT NULL
    `).all();
    const payrollBatchDependentTriggers = db.prepare(`
      SELECT name, sql FROM sqlite_master
      WHERE type = 'trigger'
        AND tbl_name != 'payroll_approval_batches'
        AND lower(sql) LIKE '%payroll_approval_batches%'
        AND sql IS NOT NULL
    `).all();
    const newTableSql = payrollBatchDefinition.sql
      .replace(
        /^CREATE TABLE payroll_approval_batches\b/i,
        'CREATE TABLE payroll_approval_batches_new'
      )
      .replace(
        oldDeductionTypeConstraint,
        "deduction_type IN ('share', 'saving', 'both', 'loan_repayment')"
      );

    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(newTableSql);
      for (const trigger of payrollBatchDependentTriggers) {
        const triggerName = trigger.name.replace(/"/g, '""');
        db.exec(`DROP TRIGGER IF EXISTS "${triggerName}";`);
      }
      db.exec(`
        INSERT INTO payroll_approval_batches_new (${payrollBatchColumnsToCopy})
        SELECT ${payrollBatchColumnsToCopy} FROM payroll_approval_batches;
        DROP TABLE payroll_approval_batches;
        ALTER TABLE payroll_approval_batches_new RENAME TO payroll_approval_batches;
      `);
      for (const object of payrollBatchObjects) db.exec(object.sql);
      for (const trigger of payrollBatchDependentTriggers) db.exec(trigger.sql);
      db.exec('COMMIT;');
    } catch (error) {
      db.exec('ROLLBACK;');
      throw error;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }
  const treasuryLedgerColumns = new Set(
    db.prepare('PRAGMA table_info(financial_ledger)').all().map((column) => column.name)
  );
  if (!treasuryLedgerColumns.has('affects_treasury')) {
    db.exec(`
      ALTER TABLE financial_ledger
      ADD COLUMN affects_treasury INTEGER NOT NULL DEFAULT 1 CHECK (affects_treasury IN (0, 1));
    `);
  }
  for (const [column, definition] of [
    ['loan_id', 'INTEGER REFERENCES loans(id) ON DELETE SET NULL'],
    ['loan_schedule_id', 'INTEGER REFERENCES loan_schedule(id) ON DELETE SET NULL'],
  ]) {
    if (!treasuryLedgerColumns.has(column)) {
      db.exec(`ALTER TABLE financial_ledger ADD COLUMN ${column} ${definition};`);
    }
  }

  for (const [column, definition] of [
    ['effective_date', 'TEXT'],
    ['deduction_type', "TEXT CHECK (deduction_type IS NULL OR deduction_type IN ('share', 'saving', 'both', 'loan_repayment'))"],
    ['bank_reference', 'TEXT'],
    ['verified_amount', 'REAL'],
    ['workflow_stage', "TEXT NOT NULL DEFAULT 'submitted' CHECK (workflow_stage IN ('authorized', 'submitted', 'approved', 'rejected'))"],
    ['receipt_status', 'TEXT'],
    ['deposit_reference', 'TEXT'],
    ['deposit_date', 'TEXT'],
    ['deposit_proof_type', 'TEXT'],
    ['submitted_by', 'INTEGER REFERENCES users(id) ON DELETE SET NULL'],
    ['submitted_at', 'DATETIME'],
    ['finance_posted_at', 'DATETIME'],
    ['finance_ledger_entry_id', 'INTEGER REFERENCES financial_ledger(id) ON DELETE SET NULL'],
  ]) {
    if (!payrollBatchColumns.has(column)) {
      db.exec(`ALTER TABLE payroll_approval_batches ADD COLUMN ${column} ${definition};`);
    }
  }
  if (!payrollBatchColumns.has('workflow_stage')) {
    db.exec(`
      UPDATE payroll_approval_batches
      SET workflow_stage = CASE status
        WHEN 'approved' THEN 'approved'
        WHEN 'rejected' THEN 'rejected'
        ELSE 'submitted'
      END;
      UPDATE payroll_approval_batches
      SET submitted_at = COALESCE(submitted_at, created_at),
          submitted_by = COALESCE(submitted_by, requested_by)
      WHERE status = 'pending';
    `);
  }
  const financialVoucherColumns = new Set(
    db.prepare('PRAGMA table_info(financial_vouchers)').all().map((column) => column.name)
  );
  if (!financialVoucherColumns.has('payroll_batch_id')) {
    db.exec('ALTER TABLE financial_vouchers ADD COLUMN payroll_batch_id INTEGER;');
  }
  const financialVoucherDefinition = db.prepare(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'financial_vouchers'"
  ).get();
  if (financialVoucherDefinition && /member_id\s+INTEGER\s+NOT NULL/i.test(financialVoucherDefinition.sql)) {
    const voucherColumns = db.prepare('PRAGMA table_info(financial_vouchers)').all()
      .map((column) => `"${column.name.replace(/"/g, '""')}"`)
      .join(', ');
    const voucherIndexes = db.prepare(`
      SELECT sql FROM sqlite_master
      WHERE tbl_name = 'financial_vouchers' AND type IN ('index', 'trigger') AND sql IS NOT NULL
    `).all().map((row) => row.sql);
    const vouchersNewSql = financialVoucherDefinition.sql
      .replace(/^CREATE TABLE\s+(?:IF NOT EXISTS\s+)?financial_vouchers\b/i, 'CREATE TABLE financial_vouchers_new')
      .replace(/member_id\s+INTEGER\s+NOT NULL/i, 'member_id INTEGER');
    if (vouchersNewSql === financialVoucherDefinition.sql) {
      throw new Error('Unable to migrate financial vouchers for non-member payroll receipts.');
    }

    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(vouchersNewSql);
      db.exec(`
        INSERT INTO financial_vouchers_new (${voucherColumns})
        SELECT ${voucherColumns} FROM financial_vouchers;
        DROP TABLE financial_vouchers;
        ALTER TABLE financial_vouchers_new RENAME TO financial_vouchers;
      `);
      for (const sql of voucherIndexes) db.exec(sql);
      db.exec('COMMIT;');
    } catch (error) {
      db.exec('ROLLBACK;');
      throw error;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_payroll_vouchers_batch
      ON financial_vouchers(payroll_batch_id, id);
  `);

  db.exec(PAYROLL_APPROVAL_BATCHES_TABLE_SQL);

  const receiptBatchPeriod = `
    (SELECT batch.payroll_period
    FROM payroll_approval_batches batch
    WHERE batch.id = NEW.payroll_batch_id)
  `;
  const receiptArchiveDate = getArchiveDateSql(receiptBatchPeriod, [
    '(SELECT batch.effective_date FROM payroll_approval_batches batch WHERE batch.id = NEW.payroll_batch_id)',
    '(SELECT batch.deposit_date FROM payroll_approval_batches batch WHERE batch.id = NEW.payroll_batch_id)',
    'NEW.issued_at',
  ]);
  const verifiedBankSlipPeriod = `
    CASE WHEN NEW.month_name IS NOT NULL AND NEW.budget_year IS NOT NULL
      THEN NEW.month_name || '/' || NEW.budget_year
      ELSE NULL
    END
  `;
  const verifiedBankSlipArchiveDate = getArchiveDateSql(verifiedBankSlipPeriod, [
    'NEW.deposit_date',
    'NEW.verified_at',
    'NEW.created_at',
  ]);
  const payrollProofArchiveDate = getArchiveDateSql('NEW.payroll_period', [
    'NEW.effective_date',
    'NEW.deposit_date',
    'NEW.finance_posted_at',
    'NEW.submitted_at',
    'NEW.created_at',
  ]);
  const backfillReceiptArchiveDate = getArchiveDateSql('b.payroll_period', [
    'b.effective_date',
    'b.deposit_date',
    'v.issued_at',
  ]);
  const backfillBankSlipPeriod = `
    CASE WHEN s.month_name IS NOT NULL AND s.budget_year IS NOT NULL
      THEN s.month_name || '/' || s.budget_year
      ELSE NULL
    END
  `;
  const backfillBankSlipArchiveDate = getArchiveDateSql(backfillBankSlipPeriod, [
    's.deposit_date',
    's.verified_at',
    's.created_at',
  ]);
  const backfillPayrollProofArchiveDate = getArchiveDateSql('b.payroll_period', [
    'b.effective_date',
    'b.deposit_date',
    'b.finance_posted_at',
    'b.submitted_at',
    'b.created_at',
  ]);
  const storedSlipPeriod = `
    COALESCE(
      NULLIF(trim(s.payroll_period), ''),
      (SELECT CASE WHEN source.month_name IS NOT NULL AND source.budget_year IS NOT NULL
        THEN source.month_name || '/' || source.budget_year END
        FROM bank_slips source
        WHERE s.source_type = 'verified_bank_slip' AND source.id = s.source_id),
      (SELECT batch.payroll_period
        FROM payroll_approval_batches batch WHERE batch.id = s.payroll_batch_id)
    )
  `;
  const storedSlipArchiveDate = getArchiveDateSql(storedSlipPeriod, [
    '(SELECT batch.effective_date FROM payroll_approval_batches batch WHERE batch.id = s.payroll_batch_id)',
    's.deposit_date',
    '(SELECT batch.deposit_date FROM payroll_approval_batches batch WHERE batch.id = s.payroll_batch_id)',
    '(SELECT source.deposit_date FROM bank_slips source WHERE s.source_type = \'verified_bank_slip\' AND source.id = s.source_id)',
    's.verified_at',
    's.issued_at',
    '(SELECT source.verified_at FROM bank_slips source WHERE s.source_type = \'verified_bank_slip\' AND source.id = s.source_id)',
    '(SELECT source.created_at FROM bank_slips source WHERE s.source_type = \'verified_bank_slip\' AND source.id = s.source_id)',
    's.created_at',
  ], "printf('%04d-%02d-01', s.archive_year, s.archive_month)");

  db.exec(`
    DROP TRIGGER IF EXISTS archive_issued_receipt;
    DROP TRIGGER IF EXISTS archive_verified_bank_deposit_slip_insert;
    DROP TRIGGER IF EXISTS archive_verified_bank_deposit_slip_update;
    DROP TRIGGER IF EXISTS archive_payroll_deposit_proof;
  `);

  db.exec(`
    CREATE TRIGGER IF NOT EXISTS archive_issued_receipt
    AFTER INSERT ON financial_vouchers
    WHEN NEW.voucher_type = 'receipt'
    BEGIN
      INSERT OR IGNORE INTO stored_slips (
        source_type, source_id, member_id, payroll_batch_id, member_code,
        member_name, document_number, voucher_type, category, amount,
        description, bank_reference, status, payroll_period, issued_by_name,
        created_at, issued_at, archive_year, archive_month, official_bank_name,
        official_bank_account_name, official_bank_account_number
      ) VALUES (
        'official_receipt', NEW.id, NEW.member_id, NEW.payroll_batch_id,
        (SELECT member_code FROM members WHERE id = NEW.member_id),
        COALESCE(
          (SELECT full_name FROM members WHERE id = NEW.member_id),
          CASE WHEN NEW.payroll_batch_id IS NOT NULL THEN 'Finance / Monthly Payroll' END
        ),
        NEW.voucher_no, NEW.voucher_type, NEW.category, NEW.amount,
        NEW.description, NEW.bank_reference, 'issued',
        ${receiptBatchPeriod},
        (SELECT full_name FROM users WHERE id = NEW.issued_by),
        NEW.issued_at, NEW.issued_at,
        ${receiptArchiveDate.year}, ${receiptArchiveDate.month},
        (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_name'),
        (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_account_name'),
        (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_account_number')
      );
    END;

    CREATE TRIGGER IF NOT EXISTS archive_verified_bank_deposit_slip_insert
    AFTER INSERT ON bank_slips
    WHEN NEW.transaction_type = 'deposit' AND NEW.status IN ('verified', 'vouchered')
    BEGIN
      INSERT OR IGNORE INTO stored_slips (
        source_type, source_id, member_id, member_code, member_name,
        document_number, category, amount, description, bank_reference,
        system_reference, account_type, transaction_type, share_qty,
        unit_share_price, previous_balance, new_balance, bank_name, account_no,
        official_bank_name, official_bank_account_name, official_bank_account_number,
        status, payroll_period, deposit_date, bank_document_filename,
        bank_document_original_name, bank_document_mime_type, issued_by_name,
        created_at, issued_at, verified_at, archive_year, archive_month
      )
      SELECT
        'verified_bank_slip', NEW.id, NEW.member_id, m.member_code, m.full_name,
        NEW.system_reference, NEW.account_type, NEW.amount,
        COALESCE(NEW.verification_note, 'CBE-verified member bank deposit'),
        NEW.bank_reference, NEW.system_reference, NEW.account_type,
        NEW.transaction_type, NEW.share_qty, NEW.unit_share_price,
        NEW.previous_balance, NEW.new_balance, NEW.bank_name,
        CASE
          WHEN m.bank_account IS NULL OR trim(m.bank_account) = '' THEN 'Not on file'
          WHEN length(trim(m.bank_account)) <= 4 THEN '****'
          ELSE '****' || substr(trim(m.bank_account), -4)
        END,
        (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_name'),
        (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_account_name'),
        (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_account_number'),
        NEW.status,
        CASE
          WHEN NEW.month_name IS NOT NULL AND NEW.budget_year IS NOT NULL
          THEN NEW.month_name || '/' || NEW.budget_year
          ELSE NULL
        END,
        date(COALESCE(NEW.deposit_date, NEW.verified_at, NEW.created_at)),
        NEW.bank_document_filename, NEW.bank_document_original_name,
        NEW.bank_document_mime_type, verifier.full_name,
        NEW.created_at, COALESCE(NEW.verified_at, NEW.created_at), NEW.verified_at,
        ${verifiedBankSlipArchiveDate.year}, ${verifiedBankSlipArchiveDate.month}
      FROM members m
      LEFT JOIN users verifier ON verifier.id = NEW.verified_by
      WHERE m.id = NEW.member_id;
    END;

    CREATE TRIGGER IF NOT EXISTS archive_verified_bank_deposit_slip_update
    AFTER UPDATE OF status ON bank_slips
    WHEN NEW.transaction_type = 'deposit' AND NEW.status IN ('verified', 'vouchered')
    BEGIN
      INSERT OR IGNORE INTO stored_slips (
        source_type, source_id, member_id, member_code, member_name,
        document_number, category, amount, description, bank_reference,
        system_reference, account_type, transaction_type, share_qty,
        unit_share_price, previous_balance, new_balance, bank_name, account_no,
        official_bank_name, official_bank_account_name, official_bank_account_number,
        status, payroll_period, deposit_date, bank_document_filename,
        bank_document_original_name, bank_document_mime_type, issued_by_name,
        created_at, issued_at, verified_at, archive_year, archive_month
      )
      SELECT
        'verified_bank_slip', NEW.id, NEW.member_id, m.member_code, m.full_name,
        NEW.system_reference, NEW.account_type, NEW.amount,
        COALESCE(NEW.verification_note, 'CBE-verified member bank deposit'),
        NEW.bank_reference, NEW.system_reference, NEW.account_type,
        NEW.transaction_type, NEW.share_qty, NEW.unit_share_price,
        NEW.previous_balance, NEW.new_balance, NEW.bank_name,
        CASE
          WHEN m.bank_account IS NULL OR trim(m.bank_account) = '' THEN 'Not on file'
          WHEN length(trim(m.bank_account)) <= 4 THEN '****'
          ELSE '****' || substr(trim(m.bank_account), -4)
        END,
        (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_name'),
        (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_account_name'),
        (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_account_number'),
        NEW.status,
        CASE
          WHEN NEW.month_name IS NOT NULL AND NEW.budget_year IS NOT NULL
          THEN NEW.month_name || '/' || NEW.budget_year
          ELSE NULL
        END,
        date(COALESCE(NEW.deposit_date, NEW.verified_at, NEW.created_at)),
        NEW.bank_document_filename, NEW.bank_document_original_name,
        NEW.bank_document_mime_type, verifier.full_name,
        NEW.created_at, COALESCE(NEW.verified_at, NEW.created_at), NEW.verified_at,
        ${verifiedBankSlipArchiveDate.year}, ${verifiedBankSlipArchiveDate.month}
      FROM members m
      LEFT JOIN users verifier ON verifier.id = NEW.verified_by
      WHERE m.id = NEW.member_id;
    END;

    CREATE TRIGGER IF NOT EXISTS archive_payroll_deposit_proof
    AFTER UPDATE OF receipt_status ON payroll_approval_batches
    WHEN NEW.receipt_status = 'submitted_awaiting_receipt'
      AND NEW.deposit_proof_type = 'system_generated'
    BEGIN
      INSERT OR IGNORE INTO stored_slips (
        source_type, source_id, payroll_batch_id, member_name, document_number,
        category, amount, description, bank_reference, status, payroll_period,
        deposit_date, member_count, bank_name, official_bank_name,
        official_bank_account_name, official_bank_account_number, issued_by_name,
        created_at, issued_at, archive_year, archive_month
      ) VALUES (
        'payroll_deposit_proof', NEW.id, NEW.id, 'Finance / Monthly Payroll',
        NEW.deposit_reference, 'Monthly Payroll Deposit', NEW.total_amount,
        'System-generated bank deposit proof for ' || NEW.payroll_period,
        NEW.deposit_reference, NEW.receipt_status, NEW.payroll_period,
        NEW.deposit_date, NEW.member_count,
        (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_name'),
        (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_name'),
        (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_account_name'),
        (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_account_number'),
        (SELECT full_name FROM users WHERE id = NEW.submitted_by),
        NEW.created_at, COALESCE(NEW.finance_posted_at, NEW.submitted_at, CURRENT_TIMESTAMP),
        ${payrollProofArchiveDate.year}, ${payrollProofArchiveDate.month}
      );
    END;

    INSERT OR IGNORE INTO stored_slips (
      source_type, source_id, member_id, payroll_batch_id, member_code,
      member_name, document_number, voucher_type, category, amount,
      description, bank_reference, status, payroll_period, issued_by_name,
      created_at, issued_at, archive_year, archive_month, official_bank_name,
      official_bank_account_name, official_bank_account_number
    )
    SELECT
      'official_receipt', v.id, v.member_id, v.payroll_batch_id, m.member_code,
      COALESCE(m.full_name, CASE WHEN v.payroll_batch_id IS NOT NULL THEN 'Finance / Monthly Payroll' END),
      v.voucher_no, v.voucher_type, v.category, v.amount, v.description,
      v.bank_reference, 'issued', b.payroll_period, issuer.full_name,
      v.issued_at, v.issued_at,
      ${backfillReceiptArchiveDate.year}, ${backfillReceiptArchiveDate.month},
      (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_name'),
      (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_account_name'),
      (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_account_number')
    FROM financial_vouchers v
    LEFT JOIN members m ON m.id = v.member_id
    LEFT JOIN payroll_approval_batches b ON b.id = v.payroll_batch_id
    LEFT JOIN users issuer ON issuer.id = v.issued_by
    WHERE v.voucher_type = 'receipt';

    INSERT OR IGNORE INTO stored_slips (
      source_type, source_id, member_id, member_code, member_name,
      document_number, category, amount, description, bank_reference,
      system_reference, account_type, transaction_type, share_qty,
      unit_share_price, previous_balance, new_balance, bank_name, account_no,
      official_bank_name, official_bank_account_name, official_bank_account_number,
      status, payroll_period, deposit_date, bank_document_filename,
      bank_document_original_name, bank_document_mime_type, issued_by_name,
      created_at, issued_at, verified_at, archive_year, archive_month
    )
    SELECT
      'verified_bank_slip', s.id, s.member_id, m.member_code, m.full_name,
      s.system_reference, s.account_type, s.amount,
      COALESCE(s.verification_note, 'CBE-verified member bank deposit'),
      s.bank_reference, s.system_reference, s.account_type, s.transaction_type,
      s.share_qty, s.unit_share_price, s.previous_balance, s.new_balance,
      s.bank_name,
      CASE
        WHEN m.bank_account IS NULL OR trim(m.bank_account) = '' THEN 'Not on file'
        WHEN length(trim(m.bank_account)) <= 4 THEN '****'
        ELSE '****' || substr(trim(m.bank_account), -4)
      END,
      (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_name'),
      (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_account_name'),
      (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_account_number'),
      s.status,
      CASE WHEN s.month_name IS NOT NULL AND s.budget_year IS NOT NULL
        THEN s.month_name || '/' || s.budget_year ELSE NULL END,
      date(COALESCE(s.deposit_date, s.verified_at, s.created_at)),
      s.bank_document_filename, s.bank_document_original_name,
      s.bank_document_mime_type, verifier.full_name,
      s.created_at, COALESCE(s.verified_at, s.created_at), s.verified_at,
      ${backfillBankSlipArchiveDate.year}, ${backfillBankSlipArchiveDate.month}
    FROM bank_slips s
    LEFT JOIN members m ON m.id = s.member_id
    LEFT JOIN users verifier ON verifier.id = s.verified_by
    WHERE s.transaction_type = 'deposit' AND s.status IN ('verified', 'vouchered');

    INSERT OR IGNORE INTO stored_slips (
      source_type, source_id, payroll_batch_id, member_name, document_number,
      category, amount, description, bank_reference, status, payroll_period,
      deposit_date, member_count, bank_name, official_bank_name,
      official_bank_account_name, official_bank_account_number, issued_by_name,
      created_at, issued_at, archive_year, archive_month
    )
    SELECT
      'payroll_deposit_proof', b.id, b.id, 'Finance / Monthly Payroll',
      b.deposit_reference, 'Monthly Payroll Deposit', b.total_amount,
      'System-generated bank deposit proof for ' || b.payroll_period,
      b.deposit_reference, b.receipt_status, b.payroll_period, b.deposit_date,
      b.member_count,
      (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_name'),
      (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_name'),
      (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_account_name'),
      (SELECT setting_value FROM system_settings WHERE setting_key = 'official_bank_account_number'),
      submitter.full_name, b.created_at,
      COALESCE(b.finance_posted_at, b.submitted_at, CURRENT_TIMESTAMP),
      ${backfillPayrollProofArchiveDate.year}, ${backfillPayrollProofArchiveDate.month}
    FROM payroll_approval_batches b
    LEFT JOIN users submitter ON submitter.id = b.submitted_by
    WHERE b.receipt_status = 'submitted_awaiting_receipt'
      AND b.deposit_proof_type = 'system_generated';
  `);
  db.prepare(`
    UPDATE stored_slips AS s
    SET archive_year = ${storedSlipArchiveDate.year},
        archive_month = ${storedSlipArchiveDate.month}
  `).run();

  const monthlyWindowsDefinition = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'monthly_windows'")
    .get();
  if (monthlyWindowsDefinition && !monthlyWindowsDefinition.sql.includes("'January'")) {
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS monthly_windows_ethiopian_archive (
          id INTEGER PRIMARY KEY,
          month_name TEXT NOT NULL,
          budget_year INTEGER NOT NULL,
          status TEXT NOT NULL,
          updated_at DATETIME NOT NULL
        );
        INSERT OR IGNORE INTO monthly_windows_ethiopian_archive (
          id, month_name, budget_year, status, updated_at
        )
        SELECT id, month_name, budget_year, status, updated_at
        FROM monthly_windows;
        DROP TABLE monthly_windows;
        CREATE TABLE monthly_windows (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          month_name TEXT NOT NULL CHECK (
            month_name IN (
              'January', 'February', 'March', 'April', 'May', 'June',
              'July', 'August', 'September', 'October', 'November', 'December'
            )
          ),
          budget_year INTEGER NOT NULL CHECK (budget_year BETWEEN 1 AND 9999),
          status TEXT NOT NULL DEFAULT 'closed' CHECK (status IN ('open', 'closed')),
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE (month_name, budget_year)
        );
        CREATE INDEX IF NOT EXISTS idx_monthly_windows_year_month
          ON monthly_windows(budget_year, month_name);
      `);
      db.exec('COMMIT;');
    } catch (error) {
      db.exec('ROLLBACK;');
      throw error;
    }
  }

  db.prepare(`
    INSERT INTO workflow_authorizations (
      purpose, period, status, opened_at, reason
    )
    SELECT 'SAVING', month_name || '/' || budget_year, 'open', updated_at,
      'Legacy saving authorization; opening reason was not recorded.'
    FROM monthly_windows AS saving_window
    WHERE lower(trim(status)) IN ('open', 'active')
      AND NOT EXISTS (
        SELECT 1 FROM workflow_authorizations AS authorization
        WHERE authorization.purpose = 'SAVING'
          AND authorization.period = saving_window.month_name || '/' || saving_window.budget_year
          AND authorization.status = 'open'
      )
  `).run();

  const savingWindowColumns = new Set(
    db.prepare('PRAGMA table_info(saving_windows)').all().map((column) => column.name)
  );
  if (!savingWindowColumns.has('purpose')) {
    db.exec("ALTER TABLE saving_windows ADD COLUMN purpose TEXT NOT NULL DEFAULT 'SAVING' CHECK (purpose = 'SAVING');");
  }
  if (!savingWindowColumns.has('opened_at')) {
    db.exec('ALTER TABLE saving_windows ADD COLUMN opened_at TEXT;');
  }
  if (!savingWindowColumns.has('reason')) {
    db.exec('ALTER TABLE saving_windows ADD COLUMN reason TEXT;');
  }
  db.exec(`
    UPDATE saving_windows
    SET opened_at = COALESCE(opened_at, opens_at),
        reason = COALESCE(reason, 'Legacy SAVING authorization; opening reason was not recorded.')
    WHERE opened_at IS NULL OR reason IS NULL;
  `);

  const calendarMonths = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const seedMonthlyWindow = db.prepare(`
    INSERT OR IGNORE INTO monthly_windows (month_name, budget_year)
    VALUES (?, ?)
  `);
  for (const monthName of calendarMonths) {
    seedMonthlyWindow.run(monthName, new Date().getFullYear());
  }

  const membersDefinition = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'members'")
    .get();
  const memberColumns = new Set(db.prepare('PRAGMA table_info(members)').all().map((column) => column.name));
  const employeeIdValue = memberColumns.has('employee_id') ? 'employee_id' : 'NULL';
  const monthlySavingTypeValue = memberColumns.has('monthly_saving_type')
    ? 'monthly_saving_type'
    : "'regular_saving'";
  const interestPreferenceValue = memberColumns.has('interest_preference')
    ? 'interest_preference'
    : "'conventional'";
  const genderValue = memberColumns.has('gender') ? 'gender' : 'NULL';
  const idCardPhotoValue = memberColumns.has('id_card_photo') ? 'id_card_photo' : 'NULL';
  const backIdPhotoValue = memberColumns.has('back_id_photo') ? 'back_id_photo' : 'NULL';
  const selfiePhotoValue = memberColumns.has('selfie_photo') ? 'selfie_photo' : 'NULL';
  const rejectionReasonValue = memberColumns.has('rejection_reason') ? 'rejection_reason' : 'NULL';
  const zoneValue = memberColumns.has('zone') ? 'zone' : 'NULL';
  const woredaValue = memberColumns.has('woreda') ? 'woreda' : 'NULL';
  const kebeleValue = memberColumns.has('kebele') ? 'kebele' : 'NULL';
  const houseNoValue = memberColumns.has('house_no') ? 'house_no' : 'NULL';
  const monthlySavingPercentageValue = memberColumns.has('monthly_saving_percentage')
    ? 'monthly_saving_percentage'
    : 'NULL';
  const requestedShareCountValue = memberColumns.has('requested_share_count')
    ? 'requested_share_count'
    : '0';
  const requestedShareAmountValue = memberColumns.has('requested_share_amount')
    ? 'requested_share_amount'
    : '0';
  const approvedAtValue = memberColumns.has('approved_at') ? 'approved_at' : 'NULL';
  const updatedAtValue = memberColumns.has('updated_at') ? 'updated_at' : 'NULL';
  const applicationUsernameValue = memberColumns.has('application_username')
    ? 'application_username'
    : 'NULL';
  const applicationPasswordHashValue = memberColumns.has('application_password_hash')
    ? 'application_password_hash'
    : 'NULL';

  if (membersDefinition && !membersDefinition.sql.includes("'rejected'")) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(`
        CREATE TABLE members_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER UNIQUE,
          ledger_no TEXT UNIQUE,
          employee_id TEXT,
          member_code TEXT UNIQUE NOT NULL,
          full_name TEXT NOT NULL,
          gender TEXT CHECK (gender IS NULL OR gender IN ('Male', 'Female')),
          marital_status TEXT DEFAULT 'single' CHECK (marital_status IN ('married', 'single')),
          job_title TEXT,
          department TEXT NOT NULL,
          staff_category TEXT NOT NULL DEFAULT 'academic' CHECK (staff_category IN ('academic', 'admin')),
          employment_type TEXT NOT NULL DEFAULT 'permanent' CHECK (employment_type IN ('permanent', 'contract')),
          phone TEXT NOT NULL,
          office_phone TEXT,
          email TEXT,
          id_card_photo TEXT,
          back_id_photo TEXT,
          selfie_photo TEXT,
          zone TEXT,
          woreda TEXT,
          town TEXT,
          kebele TEXT,
          house_no TEXT,
          monthly_salary REAL NOT NULL DEFAULT 0,
          annual_income_estimate REAL DEFAULT 0,
          monthly_regular_saving REAL NOT NULL DEFAULT 100,
          monthly_saving_percentage REAL CHECK (
            monthly_saving_percentage IS NULL OR
            (monthly_saving_percentage > 0 AND monthly_saving_percentage <= 100)
          ),
          monthly_saving_type TEXT NOT NULL DEFAULT 'regular_saving' CHECK (
            monthly_saving_type IN ('regular_saving', 'non_regular_saving')
          ),
          interest_preference TEXT NOT NULL DEFAULT 'conventional' CHECK (
            interest_preference IN ('conventional', 'interest_free')
          ),
          registration_fee REAL NOT NULL DEFAULT 50,
          bank_account TEXT,
          beneficiary_name TEXT,
          beneficiary_relation TEXT,
          requested_share_count INTEGER NOT NULL DEFAULT 0 CHECK (requested_share_count >= 0),
          requested_share_amount REAL NOT NULL DEFAULT 0 CHECK (requested_share_amount >= 0),
          regular_saving_balance REAL NOT NULL DEFAULT 0,
          non_regular_saving_balance REAL NOT NULL DEFAULT 0,
          share_count INTEGER NOT NULL DEFAULT 0,
          share_balance REAL NOT NULL DEFAULT 0,
          warning_count INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (
            status IN ('pending', 'active', 'rejected', 'suspended', 'dismissed', 'resigned')
          ),
          rejection_reason TEXT,
          application_username TEXT,
          application_password_hash TEXT,
          approved_by INTEGER,
          approved_at DATETIME,
          joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          terminated_at DATETIME,
          FOREIGN KEY (user_id) REFERENCES users(id),
          FOREIGN KEY (approved_by) REFERENCES users(id)
        );

        INSERT INTO members_new (
          id, user_id, ledger_no, member_code, full_name, gender, marital_status, job_title,
          department, staff_category, employment_type, phone, office_phone, email,
          zone, woreda, town, kebele, house_no, monthly_salary, annual_income_estimate,
          monthly_regular_saving, monthly_saving_percentage, monthly_saving_type, interest_preference, registration_fee, bank_account, beneficiary_name,
          beneficiary_relation, requested_share_count, requested_share_amount, regular_saving_balance, non_regular_saving_balance,
          share_count, share_balance, warning_count, status, rejection_reason, application_username, application_password_hash,
          approved_at, updated_at, approved_by, joined_at,
          terminated_at, employee_id, id_card_photo, back_id_photo, selfie_photo
        )
        SELECT
          id, user_id, ledger_no, member_code, full_name, ${genderValue}, marital_status, job_title,
          department, staff_category, employment_type, phone, office_phone, email,
          ${zoneValue}, ${woredaValue}, town, ${kebeleValue}, ${houseNoValue}, monthly_salary, annual_income_estimate,
          monthly_regular_saving, ${monthlySavingPercentageValue}, ${monthlySavingTypeValue}, ${interestPreferenceValue}, registration_fee, bank_account, beneficiary_name,
          beneficiary_relation, ${requestedShareCountValue}, ${requestedShareAmountValue}, regular_saving_balance, non_regular_saving_balance,
          share_count, share_balance, warning_count, status, ${rejectionReasonValue},
          ${applicationUsernameValue}, ${applicationPasswordHashValue}, ${approvedAtValue},
          COALESCE(${updatedAtValue}, CURRENT_TIMESTAMP), approved_by, joined_at,
          terminated_at, ${employeeIdValue}, ${idCardPhotoValue}, ${backIdPhotoValue}, ${selfiePhotoValue}
        FROM members;

        DROP TABLE members;
        ALTER TABLE members_new RENAME TO members;
      `);
      db.exec('COMMIT;');
    } catch (error) {
      db.exec('ROLLBACK;');
      throw error;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  } else {
    for (const [column, definition] of [
      ['employee_id', 'TEXT'],
      ['gender', "TEXT CHECK (gender IS NULL OR gender IN ('Male', 'Female'))"],
      ['monthly_saving_type', "TEXT NOT NULL DEFAULT 'regular_saving' CHECK (monthly_saving_type IN ('regular_saving', 'non_regular_saving'))"],
      ['interest_preference', "TEXT NOT NULL DEFAULT 'conventional' CHECK (interest_preference IN ('conventional', 'interest_free'))"],
      ['id_card_photo', 'TEXT'],
      ['back_id_photo', 'TEXT'],
      ['selfie_photo', 'TEXT'],
      ['rejection_reason', 'TEXT'],
      ['monthly_saving_percentage', 'REAL CHECK (monthly_saving_percentage IS NULL OR (monthly_saving_percentage > 0 AND monthly_saving_percentage <= 100))'],
      ['requested_share_count', 'INTEGER NOT NULL DEFAULT 0 CHECK (requested_share_count >= 0)'],
      ['requested_share_amount', 'REAL NOT NULL DEFAULT 0 CHECK (requested_share_amount >= 0)'],
      ['application_username', 'TEXT'],
      ['application_password_hash', 'TEXT'],
    ]) {
      if (memberColumns.has(column)) continue;
      try {
        db.exec(`ALTER TABLE members ADD COLUMN ${column} ${definition};`);
      } catch (error) {
        if (!error.message.includes('duplicate column name')) throw error;
      }
    }
  }

  const migratedMemberColumns = new Set(
    db.prepare('PRAGMA table_info(members)').all().map((column) => column.name)
  );
  for (const column of ['zone', 'woreda', 'kebele', 'house_no']) {
    if (!migratedMemberColumns.has(column)) {
      db.exec(`ALTER TABLE members ADD COLUMN ${column} TEXT;`);
    }
  }
  for (const column of ['application_username', 'application_password_hash']) {
    if (!migratedMemberColumns.has(column)) {
      db.exec(`ALTER TABLE members ADD COLUMN ${column} TEXT;`);
    }
  }

  const financialLedgerColumns = new Set(
    db.prepare('PRAGMA table_info(financial_ledger)').all().map((column) => column.name)
  );
  const memberTransactionRequestColumns = new Set(
    db.prepare('PRAGMA table_info(member_transaction_requests)').all().map((column) => column.name)
  );
  const savingWithdrawalRequestColumns = new Set(
    db.prepare('PRAGMA table_info(saving_withdrawal_requests)').all().map((column) => column.name)
  );
  const savingInterestRunColumns = new Set(
    db.prepare('PRAGMA table_info(saving_interest_runs)').all().map((column) => column.name)
  );
  for (const column of ['last_run_at', 'credited_at']) {
    if (!savingInterestRunColumns.has(column)) {
      db.exec(`ALTER TABLE saving_interest_runs ADD COLUMN ${column} DATETIME;`);
    }
  }
  for (const column of ['interest_start_date', 'interest_end_date', 'interest_credited_date']) {
    if (!savingInterestRunColumns.has(column)) {
      db.exec(`ALTER TABLE saving_interest_runs ADD COLUMN ${column} TEXT;`);
    }
  }
  const workflowAuthorizationColumns = new Set(
    db.prepare('PRAGMA table_info(workflow_authorizations)').all().map((column) => column.name)
  );
  for (const column of ['interest_start_date', 'interest_end_date', 'interest_credited_date']) {
    if (!workflowAuthorizationColumns.has(column)) {
      db.exec(`ALTER TABLE workflow_authorizations ADD COLUMN ${column} TEXT;`);
    }
  }
  db.exec(`
    UPDATE saving_interest_runs
    SET last_run_at = created_at
    WHERE last_run_at IS NULL;
    UPDATE saving_interest_runs
    SET credited_at = (
      SELECT MAX(tx_date)
      FROM passbook_transactions
      WHERE account_type = 'regular_saving'
        AND tx_type = 'interest'
        AND lower(trim(payroll_period)) = lower(saving_interest_runs.payroll_period)
    )
    WHERE credited_at IS NULL
      AND EXISTS (
        SELECT 1
        FROM passbook_transactions
        WHERE account_type = 'regular_saving'
          AND tx_type = 'interest'
          AND lower(trim(payroll_period)) = lower(saving_interest_runs.payroll_period)
      );
  `);
  if (!savingWithdrawalRequestColumns.has('rejection_reason')) {
    db.exec('ALTER TABLE saving_withdrawal_requests ADD COLUMN rejection_reason TEXT;');
  }
  if (!memberTransactionRequestColumns.has('unit_share_price')) {
    db.exec('ALTER TABLE member_transaction_requests ADD COLUMN unit_share_price REAL NOT NULL DEFAULT 0;');
  }
  if (!financialLedgerColumns.has('member_id')) {
    db.exec('ALTER TABLE financial_ledger ADD COLUMN member_id INTEGER REFERENCES members(id);');
  }
  const dividendColumns = new Set(
    db.prepare('PRAGMA table_info(dividend_distributions)').all().map((column) => column.name)
  );
  for (const [column, definition] of [
    ['period_start', 'TEXT'],
    ['period_end', 'TEXT'],
    ['share_count', 'INTEGER NOT NULL DEFAULT 0'],
    ['share_amount', 'REAL NOT NULL DEFAULT 0'],
    ['days_held', 'INTEGER NOT NULL DEFAULT 0'],
    ['member_eta', 'REAL NOT NULL DEFAULT 0'],
    ['total_eta', 'REAL NOT NULL DEFAULT 0'],
    ['gross_dividend', 'REAL NOT NULL DEFAULT 0'],
    ['dividend_tax', 'REAL NOT NULL DEFAULT 0'],
  ]) {
    if (!dividendColumns.has(column)) {
      db.exec(`ALTER TABLE dividend_distributions ADD COLUMN ${column} ${definition};`);
    }
  }
  db.exec(`
    UPDATE financial_ledger
    SET member_id = (
      SELECT m.id
      FROM members m
      WHERE financial_ledger.description LIKE 'Registration fee for ' || m.member_code || ' (%'
      LIMIT 1
    )
    WHERE financial_ledger.category = 'registration_fee'
      AND financial_ledger.member_id IS NULL
      AND EXISTS (
        SELECT 1
        FROM members m
        WHERE financial_ledger.description LIKE 'Registration fee for ' || m.member_code || ' (%'
      );
    CREATE INDEX IF NOT EXISTS idx_financial_ledger_member_category
      ON financial_ledger(member_id, category);
  `);

  const staleRegistrationFeeIds = `
    SELECT f.id
    FROM financial_ledger f
    WHERE f.category = 'registration_fee'
      AND (
        f.member_id IS NULL
        OR (
          EXISTS (SELECT 1 FROM members m WHERE m.id = f.member_id)
          AND EXISTS (
            SELECT 1
            FROM financial_ledger valid_fee
            JOIN members valid_member ON valid_member.id = valid_fee.member_id
            WHERE valid_fee.category = 'registration_fee'
              AND valid_fee.member_id = f.member_id
              AND valid_fee.description LIKE 'Registration fee for ' || valid_member.member_code || ' ('
                || substr(trim(valid_member.full_name), 1, instr(trim(valid_member.full_name) || ' ', ' ') - 1) || '%'
          )
          AND (
            NOT EXISTS (
              SELECT 1 FROM members m
              WHERE m.id = f.member_id
                AND f.description LIKE 'Registration fee for ' || m.member_code || ' ('
                  || substr(trim(m.full_name), 1, instr(trim(m.full_name) || ' ', ' ') - 1) || '%'
            )
            OR f.id < (
              SELECT MAX(valid_fee.id)
              FROM financial_ledger valid_fee
              JOIN members valid_member ON valid_member.id = valid_fee.member_id
              WHERE valid_fee.category = 'registration_fee'
                AND valid_fee.member_id = f.member_id
                AND valid_fee.description LIKE 'Registration fee for ' || valid_member.member_code || ' ('
                  || substr(trim(valid_member.full_name), 1, instr(trim(valid_member.full_name) || ' ', ' ') - 1) || '%'
            )
          )
        )
      )
  `;
  const orphanPassbookIds = `
    SELECT p.id FROM passbook_transactions p
    WHERE NOT EXISTS (SELECT 1 FROM members m WHERE m.id = p.member_id)
  `;
  const orphanVoucherIds = `
    SELECT v.id FROM financial_vouchers v
    WHERE (
        v.member_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM members m WHERE m.id = v.member_id)
      )
      OR (v.member_id IS NULL AND v.payroll_batch_id IS NULL)
      OR v.passbook_transaction_id IN (${orphanPassbookIds})
  `;

  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_members_member_code_unique
        ON members(member_code);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_members_employee_id_unique
        ON members(lower(trim(employee_id)))
        WHERE employee_id IS NOT NULL AND trim(employee_id) <> '';
    `);
    db.prepare(`
      DELETE FROM bank_slips
      WHERE voucher_id IN (
        SELECT v.id FROM financial_vouchers v
        WHERE v.ledger_entry_id IN (${staleRegistrationFeeIds})
      )
    `).run();
    db.prepare(`
      DELETE FROM financial_vouchers
      WHERE ledger_entry_id IN (${staleRegistrationFeeIds})
    `).run();
    db.prepare(`
      DELETE FROM financial_ledger WHERE id IN (${staleRegistrationFeeIds})
    `).run();
    db.prepare(`
      DELETE FROM bank_slips
      WHERE NOT EXISTS (SELECT 1 FROM members m WHERE m.id = bank_slips.member_id)
        OR passbook_transaction_id IN (${orphanPassbookIds})
        OR voucher_id IN (${orphanVoucherIds})
    `).run();
    db.prepare(`
      DELETE FROM financial_vouchers
      WHERE id IN (${orphanVoucherIds})
    `).run();
    db.prepare(`
      DELETE FROM passbook_transactions
      WHERE id IN (${orphanPassbookIds})
    `).run();
    db.prepare(`
      DELETE FROM member_transaction_requests
      WHERE NOT EXISTS (SELECT 1 FROM members m WHERE m.id = member_transaction_requests.member_id)
    `).run();
    db.prepare(`
      DELETE FROM saving_withdrawal_requests
      WHERE NOT EXISTS (SELECT 1 FROM members m WHERE m.id = saving_withdrawal_requests.member_id)
    `).run();
    db.prepare(`
      DELETE FROM payroll_deductions
      WHERE NOT EXISTS (SELECT 1 FROM members m WHERE m.id = payroll_deductions.member_id)
    `).run();
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  // Safe columns migration for existing databases
  try { db.exec('ALTER TABLE loans ADD COLUMN chairperson_note TEXT;'); } catch {}
  try { db.exec('ALTER TABLE loans ADD COLUMN disbursement_ref TEXT;'); } catch {}
  try { db.exec('ALTER TABLE loans ADD COLUMN committee_request_docs TEXT;'); } catch {}
  try { db.exec('ALTER TABLE loans ADD COLUMN followup_note TEXT;'); } catch {}
  try { db.exec('ALTER TABLE loan_schedule ADD COLUMN payment_reference TEXT;'); } catch {}
  const loanScheduleColumns = new Set(
    db.prepare('PRAGMA table_info(loan_schedule)').all().map((column) => column.name)
  );
  for (const [column, definition] of [
    ['days', 'INTEGER'],
    ['combined_capital', 'REAL'],
  ]) {
    if (!loanScheduleColumns.has(column)) {
      db.exec(`ALTER TABLE loan_schedule ADD COLUMN ${column} ${definition};`);
    }
  }
  const loanColumns = new Set(
    db.prepare('PRAGMA table_info(loans)').all().map((column) => column.name)
  );
  const newLoanColumns = [
    ['committee_meeting_date', 'TEXT'],
    ['principal_amount', 'REAL NOT NULL DEFAULT 0'],
    ['declaration_no_other_active_loan', 'INTEGER NOT NULL DEFAULT 0 CHECK (declaration_no_other_active_loan IN (0, 1))'],
    ['declaration_proper_use', 'INTEGER NOT NULL DEFAULT 0 CHECK (declaration_proper_use IN (0, 1))'],
    ['chairperson_approved_by', 'INTEGER REFERENCES users(id)'],
    ['chairperson_approved_at', 'DATETIME'],
    ['disbursement_status', "TEXT NOT NULL DEFAULT 'not_ready' CHECK (disbursement_status IN ('not_ready', 'ready_for_finance', 'disbursed'))"],
  ];
  for (const [column, definition] of newLoanColumns) {
    if (!loanColumns.has(column)) {
      db.exec(`ALTER TABLE loans ADD COLUMN ${column} ${definition};`);
    }
  }
  const repaymentRecordColumns = new Set(
    db.prepare('PRAGMA table_info(loan_repayment_records)').all().map((column) => column.name)
  );
  if (!repaymentRecordColumns.has('payment_method')) {
    db.exec('ALTER TABLE loan_repayment_records ADD COLUMN payment_method TEXT;');
  }
  db.exec(`
    UPDATE loans
    SET principal_amount = COALESCE(approved_amount, requested_amount)
    WHERE principal_amount <= 0
      AND status IN ('approved', 'disbursed', 'completed', 'defaulted');
  `);
  const legacyApprovedAtColumn = loanColumns.has('approved_at') ? 'approved_at' : 'NULL';
  db.exec(`
    UPDATE loans
    SET disbursement_status = CASE
      WHEN disbursed_at IS NOT NULL OR status IN ('disbursed', 'completed', 'defaulted')
        THEN 'disbursed'
      WHEN status = 'approved' THEN 'ready_for_finance'
      ELSE 'not_ready'
    END
    WHERE disbursement_status = 'not_ready'
      AND (disbursed_at IS NOT NULL OR status IN ('approved', 'disbursed', 'completed', 'defaulted'));

    UPDATE loans
    SET chairperson_approved_by = approved_by
    WHERE chairperson_approved_by IS NULL
      AND status IN ('approved', 'disbursed', 'completed', 'defaulted')
      AND approved_by IS NOT NULL;

    UPDATE loans
    SET chairperson_approved_at = COALESCE(chairperson_approved_at, ${legacyApprovedAtColumn}, disbursed_at)
    WHERE chairperson_approved_at IS NULL
      AND status IN ('approved', 'disbursed', 'completed', 'defaulted');

  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS password_reset_codes (
      user_id INTEGER PRIMARY KEY,
      code_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      sent_at TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  initializeSystemAccessControls(db);
  ensureDefaultLoanAuthorization(db);

  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO system_settings (setting_key, setting_value, description)
    VALUES (?, ?, ?)
  `);
  for (const setting of systemSettingDefinitions) {
    insertSetting.run(setting.key, setting.defaultValue, setting.description);
  }
  for (const key of ['min_loan_months', 'max_loan_months', 'max_loan_cap', 'loan_multiplier']) {
    const definition = systemSettingDefinitions.find((setting) => setting.key === key);
    const savedValue = db.prepare(
      'SELECT setting_value FROM system_settings WHERE setting_key = ?'
    ).get(key)?.setting_value;
    const numericValue = Number(savedValue);
    const invalidValue = ['min_loan_months', 'max_loan_months'].includes(key)
      ? !Number.isSafeInteger(numericValue) || numericValue <= 0
      : !Number.isFinite(numericValue) || numericValue <= 0;
    if (invalidValue) {
      db.prepare('UPDATE system_settings SET setting_value = ? WHERE setting_key = ?')
        .run(definition.defaultValue, key);
    }
  }
  for (const [key, value] of [
    ['official_bank_name', 'Commercial Bank of Ethiopia (CBE)'],
    ['official_bank_account_number', '1000404831627'],
    ['official_bank_account_name', 'MAU SACCO'],
  ]) {
    db.prepare(`
      UPDATE system_settings SET setting_value = ?
      WHERE setting_key = ? AND trim(setting_value) = ''
    `).run(value, key);
  }

  // Migrate legacy loan constraints and remove the hardcoded interest-rate default.
  const loansDef = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='loans'").get();
  const needsLoanTermMigration = loansDef && /term_months\s+BETWEEN\s+36\s+AND\s+60/i.test(loansDef.sql);
  const needsInterestRateDefaultMigration = loansDef
    && /annual_interest_rate\s+REAL\s+NOT\s+NULL\s+DEFAULT\s+15(?:\.0+)?/i.test(loansDef.sql);
  if (loansDef && (needsLoanTermMigration || needsInterestRateDefaultMigration)) {
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      db.exec('BEGIN;');
      const newLoansSql = loansDef.sql
        .replace(/^CREATE TABLE\s+["'`]?loans["'`]?\s*/i, 'CREATE TABLE loans_new ')
        .replace(/term_months\s+BETWEEN\s+36\s+AND\s+60/i, 'term_months > 0')
        .replace(/annual_interest_rate\s+REAL\s+NOT\s+NULL\s+DEFAULT\s+15(?:\.0+)?/i, 'annual_interest_rate REAL NOT NULL');
      db.exec(newLoansSql);
      db.exec('INSERT INTO loans_new SELECT * FROM loans;');
      db.exec('DROP TABLE loans;');
      db.exec('ALTER TABLE loans_new RENAME TO loans;');
      db.exec('COMMIT;');
    } catch (error) {
      db.exec('ROLLBACK;');
      throw error;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_loans_disbursement_queue
      ON loans(disbursement_status, chairperson_approved_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_financial_ledger_loan_schedule
      ON financial_ledger(loan_id, loan_schedule_id);
  `);

  const missingDisbursementLedgerRows = db.prepare(`
    SELECT l.id, l.loan_code, l.member_id, l.principal_amount, l.disbursement_ref,
      l.disbursed_at, l.approved_by,
      (
        SELECT a.user_id FROM audit_logs a
        WHERE a.entity_type = 'loans' AND a.entity_id = l.id AND a.action = 'LOAN_DISBURSED'
        ORDER BY a.id DESC LIMIT 1
      ) AS disbursed_by
    FROM loans l
    WHERE l.disbursed_at IS NOT NULL AND l.principal_amount > 0
      AND NOT EXISTS (
        SELECT 1 FROM financial_ledger f
        WHERE f.category = 'loan_principal'
          AND (
            f.loan_id = l.id
            OR (
              f.loan_id IS NULL AND f.member_id = l.member_id
              AND f.bank_reference = l.disbursement_ref
            )
          )
      )
  `).all();
  const inconsistentPendingInstallments = db.prepare(`
    SELECT r.id AS repayment_id, r.loan_id, r.loan_schedule_id, r.deducted_by,
      r.payment_method, s.payment_method AS schedule_payment_method,
      l.loan_code, l.member_id, l.principal_amount, s.installment_no, s.is_paid
    FROM loan_repayment_records r
    JOIN loans l ON l.id = r.loan_id
    JOIN loan_schedule s ON s.id = r.loan_schedule_id
    WHERE r.transfer_status = 'pending_accountant'
      AND r.repayment_type = 'installment'
      AND (
        s.is_paid = 1
        OR EXISTS (
          SELECT 1 FROM financial_ledger f
          WHERE f.entry_type = 'income'
            AND lower(f.category) IN ('loan_interest', 'service_charge', 'loan_installment', 'loan repayment')
            AND f.description = 'Loan ' || l.loan_code || ' installment #' || s.installment_no
        )
      )
  `).all();
  if (missingDisbursementLedgerRows.length || inconsistentPendingInstallments.length) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const insertDisbursementLedger = db.prepare(`
        INSERT INTO financial_ledger (
          entry_type, category, amount, description, bank_reference, member_id,
          loan_id, recorded_by, entry_date, affects_treasury
        ) VALUES ('expense', 'loan_principal', ?, ?, ?, ?, ?, ?, ?, 1)
      `);
      for (const loan of missingDisbursementLedgerRows) {
        insertDisbursementLedger.run(
          loan.principal_amount,
          `Loan ${loan.loan_code} disbursement`,
          loan.disbursement_ref,
          loan.member_id,
          loan.id,
          loan.disbursed_by || loan.approved_by || null,
          loan.disbursed_at
        );
        db.prepare(`
          INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details)
          VALUES (?, 'LOAN_DISBURSEMENT_LEDGER_BACKFILLED', 'loans', ?, ?)
        `).run(
          loan.disbursed_by || loan.approved_by || null,
          loan.id,
          `Backfilled loan_principal ledger entry for ${loan.principal_amount} ETB using disbursed_at ${loan.disbursed_at}.`
        );
      }

      const unconfirmedLedgerCategories = new Map([
        ['loan_interest', 'loan_interest_unconfirmed'],
        ['service_charge', 'service_charge_unconfirmed'],
        ['loan_installment', 'loan_installment_unconfirmed'],
        ['loan repayment', 'loan_repayment_unconfirmed'],
      ]);
      const resetPendingInstallment = db.prepare(`
        UPDATE loan_schedule
        SET is_paid = 0, paid_at = NULL, payment_method = NULL,
          recorded_by = NULL, payment_reference = NULL
        WHERE id = ? AND is_paid = 1
      `);
      const findUnconfirmedLedger = db.prepare(`
        SELECT id, category, amount, description, affects_treasury
        FROM financial_ledger
        WHERE entry_type = 'income'
          AND lower(category) IN ('loan_interest', 'service_charge', 'loan_installment', 'loan repayment')
          AND (
            (loan_id = ? AND loan_schedule_id = ?)
            OR (
              loan_id IS NULL AND loan_schedule_id IS NULL
              AND description = ?
            )
          )
      `);
      const isolateUnconfirmedLedger = db.prepare(`
        UPDATE financial_ledger
        SET category = ?, affects_treasury = 0, loan_id = ?, loan_schedule_id = ?,
          description = 'Unconfirmed repayment isolated; ' || COALESCE(description, '')
        WHERE id = ?
      `);
      for (const repayment of inconsistentPendingInstallments) {
        let changed = false;
        if (!repayment.payment_method && repayment.schedule_payment_method) {
          db.prepare(`
            UPDATE loan_repayment_records SET payment_method = ? WHERE id = ?
          `).run(repayment.schedule_payment_method, repayment.repayment_id);
        }
        const scheduleUpdate = resetPendingInstallment.run(repayment.loan_schedule_id);
        if (scheduleUpdate.changes) {
          changed = true;
          db.prepare(`
            INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details)
            VALUES (NULL, 'LOAN_PENDING_INSTALLMENT_RESTORED', 'loan_repayment_records', ?, ?)
          `).run(
            repayment.repayment_id,
            `Restored installment #${repayment.installment_no} to unpaid schedule state; Accountant confirmation is still pending.`
          );
        }

        const legacyDescription = `Loan ${repayment.loan_code} installment #${repayment.installment_no}`;
        for (const ledgerRow of findUnconfirmedLedger.all(
          repayment.loan_id,
          repayment.loan_schedule_id,
          legacyDescription
        )) {
          const isolatedCategory = unconfirmedLedgerCategories.get(
            String(ledgerRow.category).toLowerCase()
          );
          if (!isolatedCategory) continue;
          isolateUnconfirmedLedger.run(
            isolatedCategory,
            repayment.loan_id,
            repayment.loan_schedule_id,
            ledgerRow.id
          );
          changed = true;
          db.prepare(`
            INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details)
            VALUES (NULL, 'LOAN_UNCONFIRMED_LEDGER_ISOLATED', 'financial_ledger', ?, ?)
          `).run(
            ledgerRow.id,
            `Isolated ${ledgerRow.category} ${ledgerRow.amount} ETB for pending repayment #${repayment.repayment_id}; original affects_treasury=${ledgerRow.affects_treasury}; original description: ${ledgerRow.description || ''}`
          );
        }

        if (changed) {
          const confirmedPrincipal = db.prepare(`
            SELECT COALESCE(SUM(
              CASE WHEN r.repayment_type = 'installment'
                THEN COALESCE(s.principal_amount, 0)
                ELSE r.amount
              END
            ), 0) AS amount
            FROM loan_repayment_records r
            LEFT JOIN loan_schedule s ON s.id = r.loan_schedule_id
            WHERE r.loan_id = ? AND r.transfer_status = 'transferred'
          `).get(repayment.loan_id);
          const principalCents = Math.round(Number(repayment.principal_amount) * 100);
          const paidCents = Math.round(Number(confirmedPrincipal.amount) * 100);
          const remainingPrincipal = Math.max(0, principalCents - paidCents) / 100;
          db.prepare(`
            UPDATE loans SET remaining_balance = ?, status = ?
            WHERE id = ? AND status IN ('disbursed', 'completed')
          `).run(
            remainingPrincipal,
            remainingPrincipal > 0 ? 'disbursed' : 'completed',
            repayment.loan_id
          );
          db.prepare(`
            INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details)
            VALUES (NULL, 'LOAN_BALANCE_RECONCILED', 'loans', ?, ?)
          `).run(
            repayment.loan_id,
            `Recalculated remaining principal as ${remainingPrincipal} ETB from ${paidCents / 100} ETB in Accountant-confirmed repayments.`
          );
        }
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS site_content (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      content_json TEXT NOT NULL,
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
      email TEXT NOT NULL CHECK (length(trim(email)) BETWEEN 3 AND 254),
      subject TEXT NOT NULL CHECK (length(trim(subject)) BETWEEN 1 AND 200),
      message TEXT NOT NULL CHECK (length(trim(message)) BETWEEN 1 AND 5000),
      status TEXT NOT NULL DEFAULT 'unread' CHECK (status IN ('unread', 'read', 'resolved', 'Replied')),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      read_at DATETIME,
      resolved_at DATETIME,
      reply_message TEXT,
      reply_drafted_at DATETIME,
      replied_at DATETIME,
      is_hidden INTEGER NOT NULL DEFAULT 0 CHECK (is_hidden IN (0, 1))
    );

    CREATE INDEX IF NOT EXISTS idx_contact_messages_status_created
      ON contact_messages(status, id DESC);
  `);
  const contactMessageColumns = new Set(
    db.prepare('PRAGMA table_info(contact_messages)').all().map((column) => column.name)
  );
  if (!contactMessageColumns.has('reply_message')) {
    db.exec('ALTER TABLE contact_messages ADD COLUMN reply_message TEXT;');
  }
  if (!contactMessageColumns.has('reply_drafted_at')) {
    db.exec('ALTER TABLE contact_messages ADD COLUMN reply_drafted_at DATETIME;');
  }
  if (!contactMessageColumns.has('replied_at')) {
    db.exec('ALTER TABLE contact_messages ADD COLUMN replied_at DATETIME;');
  }
  if (!contactMessageColumns.has('is_hidden')) {
    db.exec('ALTER TABLE contact_messages ADD COLUMN is_hidden INTEGER NOT NULL DEFAULT 0 CHECK (is_hidden IN (0, 1));');
  }

  const contactMessagesDefinition = db.prepare(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'contact_messages'"
  ).get();
  if (contactMessagesDefinition && !contactMessagesDefinition.sql.includes("'Replied'")) {
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      db.exec('BEGIN;');
      db.exec(`
        DROP INDEX IF EXISTS idx_contact_messages_status_created;
        ALTER TABLE contact_messages RENAME TO contact_messages_before_replied_migration;
        CREATE TABLE contact_messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
          email TEXT NOT NULL CHECK (length(trim(email)) BETWEEN 3 AND 254),
          subject TEXT NOT NULL CHECK (length(trim(subject)) BETWEEN 1 AND 200),
          message TEXT NOT NULL CHECK (length(trim(message)) BETWEEN 1 AND 5000),
          status TEXT NOT NULL DEFAULT 'unread' CHECK (status IN ('unread', 'read', 'resolved', 'Replied')),
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          read_at DATETIME,
          resolved_at DATETIME,
          reply_message TEXT,
          reply_drafted_at DATETIME,
          replied_at DATETIME,
          is_hidden INTEGER NOT NULL DEFAULT 0 CHECK (is_hidden IN (0, 1))
        );
        INSERT INTO contact_messages (
          id, name, email, subject, message, status, created_at, read_at, resolved_at,
          reply_message, reply_drafted_at, replied_at, is_hidden
        )
        SELECT
          id, name, email, subject, message, status, created_at, read_at, resolved_at,
          reply_message, reply_drafted_at, replied_at, is_hidden
        FROM contact_messages_before_replied_migration;
        DROP TABLE contact_messages_before_replied_migration;
        CREATE INDEX idx_contact_messages_status_created
          ON contact_messages(status, id DESC);
      `);
      db.exec('COMMIT;');
    } catch (error) {
      db.exec('ROLLBACK;');
      throw error;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  initializeMemberTracking(db);

  const adminUser = db.prepare(
    'SELECT id, email FROM users WHERE username = ?'
  ).get('admin');
  if (!adminUser) {
    const initialPassword = process.env.INIT_ADMIN_PASSWORD || 'admin123';
    const hash = bcrypt.hashSync(initialPassword, 10);
    db.prepare(`
      INSERT INTO users (username, password_hash, full_name, email, role)
      VALUES (?, ?, ?, ?, ?)
    `).run('admin', hash, 'System Administrator', 'getiekidist71@gmail.com', 'admin');
  } else if (
    !adminUser.email?.trim() ||
    adminUser.email.trim().toLowerCase() === 'admin@example.com'
  ) {
    db.prepare('UPDATE users SET email = ? WHERE id = ?')
      .run('getiekidist71@gmail.com', adminUser.id);
  }

  const financeSeedPassword = process.env.FINANCE_DEFAULT_PASSWORD;
  if (financeSeedPassword) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('FINANCE_DEFAULT_PASSWORD seeding is disabled in production.');
    }
    if (financeSeedPassword.length < 6) {
      throw new Error('FINANCE_DEFAULT_PASSWORD must contain at least 6 characters.');
    }

    const financeUser = db.prepare(
      'SELECT id, role FROM users WHERE username = ?'
    ).get('finance');
    if (!financeUser) {
      const passwordHash = bcrypt.hashSync(financeSeedPassword, 10);
      db.prepare(`
        INSERT INTO users (username, password_hash, full_name, role)
        VALUES (?, ?, ?, ?)
      `).run('finance', passwordHash, 'Finance User', 'finance');
    } else if (financeUser.role !== 'finance') {
      throw new Error('The username "finance" is already assigned to a non-Finance account.');
    }
  }

  console.log('MAU SACCO Database ready at:', dbPath);
}

initDatabase();

module.exports = { db, initDatabase };