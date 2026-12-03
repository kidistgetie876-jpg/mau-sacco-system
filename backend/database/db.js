const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');
const fs = require('fs');
const { systemSettingDefinitions } = require('../utils/systemSettings');

const dbDir = path.join(__dirname);
const dbPath = path.join(dbDir, 'mau_sacco.db');

const pendingRestorePath = path.join(dbDir, 'pending_restore.db');
if (fs.existsSync(pendingRestorePath)) {
  fs.copyFileSync(pendingRestorePath, dbPath);
  fs.unlinkSync(pendingRestorePath);
}

const db = new DatabaseSync(dbPath);

db.exec('PRAGMA foreign_keys = ON;');

function initDatabase() {
  db.exec(`
    -- 1. System Users & Roles
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (
        role IN ('admin', 'chairperson', 'loan_committee', 'accountant', 'auditor', 'member')
      ),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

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
      regular_saving_balance REAL NOT NULL DEFAULT 0,
      non_regular_saving_balance REAL NOT NULL DEFAULT 0,
      share_count INTEGER NOT NULL DEFAULT 0,
      share_balance REAL NOT NULL DEFAULT 0,
      warning_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (
        status IN ('pending', 'active', 'rejected', 'suspended', 'dismissed', 'resigned')
      ),
      rejection_reason TEXT,
      approved_by INTEGER,
      joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      terminated_at DATETIME,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (approved_by) REFERENCES users(id)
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
      FOREIGN KEY (recorded_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS saving_windows (
      period TEXT PRIMARY KEY,
      opens_at TEXT NOT NULL,
      closes_at TEXT NOT NULL,
      closed_at TEXT,
      opened_by INTEGER NOT NULL,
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

    -- 4. Monthly Payroll Deductions
    CREATE TABLE IF NOT EXISTS payroll_deductions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payroll_period TEXT NOT NULL,
      member_id INTEGER NOT NULL,
      ledger_no TEXT,
      staff_category TEXT NOT NULL CHECK (staff_category IN ('academic', 'admin')),
      saving_amount REAL NOT NULL DEFAULT 0,
      loan_repayment_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      remarks TEXT,
      posted_to_ledger INTEGER NOT NULL DEFAULT 0,
      recorded_by INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (member_id) REFERENCES members(id),
      FOREIGN KEY (recorded_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS payroll_approval_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payroll_period TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
      member_count INTEGER NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      requested_by INTEGER,
      reviewed_by INTEGER,
      rejection_reason TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      reviewed_at DATETIME,
      FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
    );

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
      annual_interest_rate REAL NOT NULL DEFAULT 15.0,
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
      approved_by INTEGER,
      chairperson_note TEXT,
      disbursement_ref TEXT,
      committee_request_docs TEXT,
      followup_note TEXT,
      start_date DATE,
      disbursed_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (member_id) REFERENCES members(id),
      FOREIGN KEY (reviewed_by) REFERENCES users(id),
      FOREIGN KEY (approved_by) REFERENCES users(id)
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
      member_id INTEGER,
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
      member_id INTEGER NOT NULL,
      amount REAL NOT NULL,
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

    CREATE INDEX IF NOT EXISTS idx_financial_vouchers_issued_at
      ON financial_vouchers(issued_at, id);

    -- 11. Configurable System Settings
    CREATE TABLE IF NOT EXISTS system_settings (
      setting_key TEXT PRIMARY KEY,
      setting_value TEXT NOT NULL,
      description TEXT
    );

    -- 12. Audit Logs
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

  const userColumns = new Set(
    db.prepare('PRAGMA table_info(users)').all().map((column) => column.name)
  );
  if (!userColumns.has('profile_photo_url')) {
    db.exec('ALTER TABLE users ADD COLUMN profile_photo_url TEXT;');
  }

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
          regular_saving_balance REAL NOT NULL DEFAULT 0,
          non_regular_saving_balance REAL NOT NULL DEFAULT 0,
          share_count INTEGER NOT NULL DEFAULT 0,
          share_balance REAL NOT NULL DEFAULT 0,
          warning_count INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (
            status IN ('pending', 'active', 'rejected', 'suspended', 'dismissed', 'resigned')
          ),
          rejection_reason TEXT,
          approved_by INTEGER,
          joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          terminated_at DATETIME,
          FOREIGN KEY (user_id) REFERENCES users(id),
          FOREIGN KEY (approved_by) REFERENCES users(id)
        );

        INSERT INTO members_new (
          id, user_id, ledger_no, member_code, full_name, gender, marital_status, job_title,
          department, staff_category, employment_type, phone, office_phone, email,
          zone, woreda, town, kebele, house_no, monthly_salary, annual_income_estimate,
          monthly_regular_saving, monthly_saving_type, interest_preference, registration_fee, bank_account, beneficiary_name,
          beneficiary_relation, regular_saving_balance, non_regular_saving_balance,
          share_count, share_balance, warning_count, status, approved_by, joined_at,
          terminated_at, employee_id, id_card_photo, back_id_photo, selfie_photo, rejection_reason
        )
        SELECT
          id, user_id, ledger_no, member_code, full_name, ${genderValue}, marital_status, job_title,
          department, staff_category, employment_type, phone, office_phone, email,
          zone, woreda, town, kebele, house_no, monthly_salary, annual_income_estimate,
          monthly_regular_saving, ${monthlySavingTypeValue}, ${interestPreferenceValue}, registration_fee, bank_account, beneficiary_name,
          beneficiary_relation, regular_saving_balance, non_regular_saving_balance,
          share_count, share_balance, warning_count, status, approved_by, joined_at,
          terminated_at, ${employeeIdValue}, ${idCardPhotoValue}, ${backIdPhotoValue}, ${selfiePhotoValue}, ${rejectionReasonValue}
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
    ]) {
      if (memberColumns.has(column)) continue;
      try {
        db.exec(`ALTER TABLE members ADD COLUMN ${column} ${definition};`);
      } catch (error) {
        if (!error.message.includes('duplicate column name')) throw error;
      }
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

  // Safe columns migration for existing databases
  try { db.exec('ALTER TABLE loans ADD COLUMN chairperson_note TEXT;'); } catch {}
  try { db.exec('ALTER TABLE loans ADD COLUMN disbursement_ref TEXT;'); } catch {}
  try { db.exec('ALTER TABLE loans ADD COLUMN committee_request_docs TEXT;'); } catch {}
  try { db.exec('ALTER TABLE loans ADD COLUMN followup_note TEXT;'); } catch {}
  try { db.exec('ALTER TABLE loan_schedule ADD COLUMN payment_reference TEXT;'); } catch {}

  const settingCount = db.prepare('SELECT COUNT(*) AS count FROM system_settings').get().count;
  if (settingCount === 0) {
    const insertSetting = db.prepare(`
      INSERT OR IGNORE INTO system_settings (setting_key, setting_value, description)
      VALUES (?, ?, ?)
    `);
    for (const setting of systemSettingDefinitions) {
      insertSetting.run(setting.key, setting.defaultValue, setting.description);
    }
  }

  // Safe migration for old loans table constraints
  const loansDef = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='loans'").get();
  if (loansDef && loansDef.sql.includes('term_months BETWEEN 36 AND 60')) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN;');
    const newLoansSql = loansDef.sql
      .replace('CREATE TABLE loans', 'CREATE TABLE loans_new')
      .replace('term_months BETWEEN 36 AND 60', 'term_months > 0');
    db.exec(newLoansSql);
    db.exec('INSERT INTO loans_new SELECT * FROM loans;');
    db.exec('DROP TABLE loans;');
    db.exec('ALTER TABLE loans_new RENAME TO loans;');
    db.exec('COMMIT;');
    db.exec('PRAGMA foreign_keys = ON;');
  }

  // Bootstrap Admin account (only if DB is empty)
  const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  if (userCount === 0) {
    const initialPassword = process.env.INIT_ADMIN_PASSWORD || 'admin123';
    const hash = bcrypt.hashSync(initialPassword, 10);
    db.prepare(`
      INSERT INTO users (username, password_hash, full_name, role)
      VALUES (?, ?, ?, ?)
    `).run('admin', hash, 'System Administrator', 'admin');
  }

  console.log('MAU SACCO Database ready at:', dbPath);
}

initDatabase();

module.exports = { db, initDatabase };