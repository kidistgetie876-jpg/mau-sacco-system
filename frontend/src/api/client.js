const STORAGE_KEY = 'mau_sacco_offline_data_v1';
const DEMO_TOKEN_PREFIX = 'mau-offline-demo-';
const now = () => new Date().toISOString();
const clone = (value) => JSON.parse(JSON.stringify(value));

const demoUsers = [
  { id: 1, username: 'admin', full_name: 'Demo Administrator', role: 'admin', is_active: 1 },
  { id: 2, username: 'chairperson', full_name: 'Demo Chairperson', role: 'chairperson', is_active: 1 },
  { id: 3, username: 'accountant', full_name: 'Demo Accountant', role: 'accountant', is_active: 1 },
  { id: 4, username: 'kidist', full_name: 'Kidist Getie', role: 'member', is_active: 1 },
  { id: 5, username: 'loancommittee', full_name: 'Demo Loan Committee', role: 'loan_committee', is_active: 1 },
  { id: 6, username: 'auditor', full_name: 'Demo Auditor', role: 'auditor', is_active: 1 },
];

const defaultSettings = [
  ['min_monthly_salary', '100'],
  ['registration_fee', '50'],
  ['share_unit_price', '100'],
  ['min_membership_months_for_loan', '6'],
  ['max_loan_cap', '500000'],
  ['withdrawal_saving_limit_threshold', '0'],
  ['interest_free_service_charge', '10'],
  ['loan_interest_rate', '15'],
  ['saving_interest_rate', '7'],
  ['loan_multiplier', '6'],
  ['min_loan_months', '1'],
  ['max_loan_months', '60'],
  ['min_monthly_saving', '100'],
  ['regular_saving_window_days', '5'],
  ['dividend_tax_rate', '10'],
  ['max_dividend_period_days', '366'],
  ['max_warnings_before_dismissal', '3'],
  ['enable_regular_saving', '1'],
  ['enable_non_regular_saving', '1'],
  ['enable_interest_15_loan', '1'],
  ['enable_interest_free_loan', '1'],
].map(([setting_key, setting_value]) => ({ setting_key, setting_value }));

function createInitialStore() {
  const date = new Date();
  const year = date.getFullYear();
  const month = date.toLocaleString('en-US', { month: 'long' });
  return {
    version: 1,
    users: clone(demoUsers),
    passwords: Object.fromEntries(demoUsers.map((user) => [user.username, 'demo123'])),
    members: [{
      id: 4,
      user_id: 4,
      member_code: 'MAU-0004',
      full_name: 'Kidist Getie',
      status: 'active',
      joined_at: '2020-06-01T00:00:00.000Z',
      monthly_salary: 0,
      monthly_regular_saving: 0,
      regular_saving_balance: 0,
      non_regular_saving_balance: 0,
      share_count: 0,
      share_balance: 0,
      warning_count: 0,
      department: 'Mekdela Amba University',
      phone: '',
      email: '',
      profile_photo_url: null,
    }],
    settings: clone(defaultSettings),
    loans: [],
    transactions: [],
    transactionRequests: [],
    withdrawalRequests: [],
    warnings: [],
    applications: [],
    payrollBatches: [],
    ledger: [],
    vouchers: [],
    findings: [],
    dividends: [],
    auditLogs: [],
    backups: [],
    monthlyWindows: [{ budget_year: year, month_name: month, status: 'open' }],
    nextIds: { member: 5, loan: 1, transaction: 1, transactionRequest: 1, withdrawalRequest: 1, warning: 1, application: 1, ledger: 1, voucher: 1, finding: 1, dividend: 1 },
  };
}

function saveStore(store) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
}

function loadStore() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    const freshStore = createInitialStore();
    saveStore(freshStore);
    return freshStore;
  }

  try {
    const store = JSON.parse(raw);
    if (store?.version === 1 && Array.isArray(store.members) && Array.isArray(store.transactions)) {
      store.settings = Array.isArray(store.settings) ? store.settings : [];
      const currentSettings = new Map(store.settings.map((setting) => [setting.setting_key, setting]));
      for (const setting of defaultSettings) {
        if (!currentSettings.has(setting.setting_key)) store.settings.push(clone(setting));
      }
      store.monthlyWindows = Array.isArray(store.monthlyWindows) ? store.monthlyWindows.filter(Boolean) : [];
      store.transactionRequests = Array.isArray(store.transactionRequests) ? store.transactionRequests.filter(Boolean) : [];
      store.withdrawalRequests = Array.isArray(store.withdrawalRequests) ? store.withdrawalRequests.filter(Boolean) : [];
      store.nextIds = store.nextIds || {};
      store.nextIds.transactionRequest = store.nextIds.transactionRequest || 1;
      store.nextIds.withdrawalRequest = store.nextIds.withdrawalRequest || 1;
      store.vouchers = Array.isArray(store.vouchers) ? store.vouchers : [];
      store.nextIds.voucher = store.nextIds.voucher || 1;
      return store;
    }
  } catch (error) {
    console.error('Could not read the locally saved MAU SACCO demo data.', error);
  }

  const freshStore = createInitialStore();
  saveStore(freshStore);
  return freshStore;
}

function createError(status, message) {
  const error = new Error(message);
  error.response = { status, data: { error: message } };
  return error;
}

function makeResponse(data, status = 200) {
  return { data, status, headers: {}, config: {} };
}

function parseRequest(url, config = {}) {
  const parsed = new URL(url, 'http://offline.local');
  const params = Object.fromEntries(parsed.searchParams.entries());
  return {
    path: parsed.pathname.replace(/\/+$/, '') || '/',
    params: { ...params, ...(config.params || {}) },
  };
}

function currentUser(store, config = {}) {
  const authorization = config.headers?.Authorization || config.headers?.authorization || '';
  const tokenFromHeader = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  const token = tokenFromHeader || localStorage.getItem('mau_token') || '';
  const tokenMatch = token.match(/^mau-offline-demo-(\d+)$/);
  if (!tokenMatch) return null;
  return store.users.find((user) => user.id === Number(tokenMatch[1])) || null;
}

function publicUser(user) {
  if (!user) return null;
  const safeUser = { ...user };
  delete safeUser.password;
  return safeUser;
}

function memberForUser(store, user) {
  if (!user || user.role !== 'member') return null;
  return store.members.find((member) => member.user_id === user.id) || null;
}

function requireMemberAccess(store, memberId) {
  const user = currentUser(store);
  if (!user) throw createError(401, 'Sign in using an offline demo account.');
  const member = store.members.find((candidate) => candidate.id === Number(memberId));
  if (!member) throw createError(404, 'Member was not found in the local demo data.');
  if (user?.role === 'member' && member.user_id !== user.id) {
    throw createError(403, 'You can only view your own member records.');
  }
  return member;
}

function settingValue(store, key) {
  const setting = store.settings.find((candidate) => candidate.setting_key === key);
  if (!setting || String(setting.setting_value).trim() === '') {
    throw createError(503, `System setting "${key}" is not configured.`);
  }
  return String(setting.setting_value);
}

function nextId(store, key) {
  const id = store.nextIds[key];
  store.nextIds[key] += 1;
  return id;
}

function addAuditLog(store, action, details) {
  store.auditLogs.unshift({
    id: Date.now() + store.auditLogs.length,
    action,
    details,
    username: currentUser(store)?.username || 'offline-demo',
    created_at: now(),
  });
}

function normalizeAccountType(accountType) {
  if (['regular', 'regular_saving'].includes(accountType)) return 'regular_saving';
  if (['non_regular', 'non_regular_saving'].includes(accountType)) return 'non_regular_saving';
  if (['share', 'shares', 'share_capital'].includes(accountType)) return 'share';
  return accountType;
}

function balanceKey(accountType) {
  return {
    regular_saving: 'regular_saving_balance',
    non_regular_saving: 'non_regular_saving_balance',
    share: 'share_balance',
  }[accountType];
}

function isMonthlyWindowOpen(store, body) {
  if (!body.month_name || !body.budget_year) return true;
  return store.monthlyWindows.some((window) =>
    window?.month_name === body.month_name &&
    Number(window.budget_year) === Number(body.budget_year) &&
    window.status === 'open'
  );
}

function appendPassbookEntry(store, member, body, amount, accountType, note) {
  const key = balanceKey(accountType);
  member[key] = Number((Number(member[key] || 0) + (body.tx_type === 'withdrawal' ? -amount : amount)).toFixed(2));
  if (accountType === 'share' && body.tx_type !== 'withdrawal') {
    member.share_count = Number(member.share_count || 0) + Number(body.share_qty || 0);
  }
  const transaction = {
    id: nextId(store, 'transaction'),
    member_id: member.id,
    tx_type: body.tx_type,
    account_type: accountType,
    amount,
    share_qty: Number(body.share_qty || 0),
    unit_share_price: Number(body.unit_share_price || 0),
    balance_after: member[key],
    approval_status: 'approved',
    transaction_date: now(),
    tx_date: now(),
    payroll_period: body.payroll_period || '',
    bank_reference: body.reference_no || body.bank_reference || '',
    reference_no: body.reference_no || body.bank_reference || '',
    payment_method: body.payment_method || 'offline_demo',
    recorded_by: currentUser(store)?.id || null,
    recorded_by_name: currentUser(store)?.full_name || 'Offline Demo',
    remarks: note || body.remarks || '',
    note: note || body.remarks || '',
  };
  store.transactions.unshift(transaction);
  return transaction;
}

const voucherCategoriesByAccount = {
  share: 'ዕጣ',
  regular_saving: 'መደበኛ ቁጠባ',
  non_regular_saving: 'መደበኛ ያልሆነ ቁጠባ',
};

function issueOfflineVoucher(store, data) {
  store.vouchers = Array.isArray(store.vouchers) ? store.vouchers : [];
  const voucherType = data.voucher_type || (data.tx_type === 'withdrawal' ? 'payment' : 'receipt');
  const lastVoucher = store.vouchers
    .filter((voucher) => voucher.voucher_type === voucherType)
    .reduce((latest, voucher) => Math.max(latest, Number(voucher.voucher_no)), 0);
  const documentedLastNumber = voucherType === 'receipt' ? 442 : 384;
  const voucherNo = String(Math.max(lastVoucher, documentedLastNumber) + 1).padStart(4, '0');
  const voucher = {
    id: nextId(store, 'voucher'),
    voucher_no: voucherNo,
    voucher_type: voucherType,
    category: data.category || voucherCategoriesByAccount[data.account_type],
    passbook_transaction_id: data.transaction?.id || null,
    ledger_entry_id: data.ledger_entry_id || null,
    member_id: data.member.id,
    member_name: data.member.full_name,
    member_code: data.member.member_code,
    amount: Number(data.amount),
    description: data.description || '',
    bank_reference: data.bank_reference || '',
    issued_by_name: currentUser(store)?.full_name || 'Offline Demo',
    issued_at: now(),
  };
  store.vouchers.unshift(voucher);
  return voucher;
}

function postTransaction(store, body) {
  const member = requireMemberAccess(store, body.member_id);
  if (member.status !== 'active') throw createError(400, 'Transactions are only available for active members.');
  const accountType = normalizeAccountType(body.account_type);
  const type = body.tx_type;
  if (!['deposit', 'withdrawal'].includes(type)) throw createError(400, 'Choose a valid transaction type.');
  if (!['regular_saving', 'non_regular_saving', 'share'].includes(accountType)) {
    throw createError(400, 'Choose a valid savings account.');
  }
  if (accountType === 'share' && type === 'withdrawal') {
    throw createError(400, 'Share capital cannot be withdrawn through this form.');
  }
  if (accountType === 'regular_saving' && type === 'withdrawal') {
    throw createError(403, 'Regular savings withdrawals require Chairperson approval and Accountant disbursement.');
  }
  if (accountType === 'regular_saving' && settingValue(store, 'enable_regular_saving') !== '1') {
    throw createError(400, 'Regular savings are currently disabled.');
  }
  if (accountType === 'non_regular_saving' && settingValue(store, 'enable_non_regular_saving') !== '1') {
    throw createError(400, 'Non-Regular savings are currently disabled.');
  }
  if (accountType !== 'share' && Number(member.share_count || 0) < 1) {
    throw createError(400, 'Purchase at least one share before making savings transactions.');
  }
  if (accountType !== 'non_regular_saving' && !isMonthlyWindowOpen(store, body)) {
    throw createError(400, 'The selected monthly savings window is closed.');
  }

  const quantity = Number(body.share_qty || 0);
  const amount = accountType === 'share'
    ? Number((quantity * Number(body.unit_share_price || settingValue(store, 'share_unit_price'))).toFixed(2))
    : Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw createError(400, 'Enter an amount greater than zero.');
  if (accountType === 'share' && (!Number.isInteger(quantity) || quantity < 1)) {
    throw createError(400, 'Enter a whole number of shares greater than zero.');
  }
  if (type === 'withdrawal' && ['regular_saving', 'non_regular_saving'].includes(accountType)) {
    const totalSavings =
      Number(member.regular_saving_balance || 0) +
      Number(member.non_regular_saving_balance || 0);
    const withdrawalThreshold = Number(settingValue(store, 'withdrawal_saving_limit_threshold'));
    if (!Number.isFinite(withdrawalThreshold) || withdrawalThreshold < 0) {
      throw createError(503, 'Withdrawal saving limit threshold is not configured.');
    }
    if (totalSavings < withdrawalThreshold) {
      throw createError(
        400,
        `Combined savings must be at least ${withdrawalThreshold.toLocaleString()} ETB before a withdrawal.`
      );
    }
  }
  const normalizedBody = {
    ...body,
    tx_type: type,
    account_type: accountType,
    share_qty: quantity,
    unit_share_price: Number(body.unit_share_price || settingValue(store, 'share_unit_price')),
  };
  const entryNote = typeof body.remarks === 'string' ? body.remarks.trim() : '';
  let transactions;
  if (type === 'withdrawal' && ['regular_saving', 'non_regular_saving'].includes(accountType)) {
    const otherAccountType = accountType === 'regular_saving' ? 'non_regular_saving' : 'regular_saving';
    const selectedBalance = Number(member[balanceKey(accountType)] || 0);
    const otherBalance = Number(member[balanceKey(otherAccountType)] || 0);
    if (amount > selectedBalance + otherBalance) {
      throw createError(400, 'Insufficient combined savings balance for withdrawal.');
    }

    const selectedDebit = Math.min(amount, selectedBalance);
    const otherDebit = Number((amount - selectedDebit).toFixed(2));
    if (otherDebit > 0 && otherAccountType === 'regular_saving') {
      if (settingValue(store, 'enable_regular_saving') !== '1' || !isMonthlyWindowOpen(store, body)) {
        throw createError(400, 'Regular savings are disabled or the selected monthly window is closed.');
      }
    }

    transactions = [];
    if (selectedDebit > 0) {
      transactions.push(appendPassbookEntry(
        store,
        member,
        normalizedBody,
        selectedDebit,
        accountType,
        entryNote
      ));
    }
    if (otherDebit > 0) {
      transactions.push(appendPassbookEntry(
        store,
        member,
        normalizedBody,
        otherDebit,
        otherAccountType,
        entryNote
      ));
    }
  } else {
    if (type === 'withdrawal' && amount > Number(member[balanceKey(accountType)] || 0)) {
      throw createError(400, 'The withdrawal amount exceeds the available balance.');
    }
    transactions = [appendPassbookEntry(
      store,
      member,
      normalizedBody,
      amount,
      accountType,
      entryNote
    )];
  }
  if (['deposit', 'withdrawal'].includes(type)) {
    for (const transaction of transactions) {
      issueOfflineVoucher(store, {
        member,
        transaction,
        account_type: transaction.account_type,
        tx_type: type,
        amount: transaction.amount,
        description: transaction.remarks,
        bank_reference: transaction.reference_no,
      });
    }
  }
  addAuditLog(store, `savings_${type}`, `${member.member_code}: ${amount} ETB (${accountType})`);
  saveStore(store);
  return { ...transactions[0], amount, transactions };
}

function createPendingTransactionRequest(store, body) {
  const user = currentUser(store);
  if (user?.role !== 'member') {
    throw createError(403, 'Only members can submit requests for accountant verification.');
  }
  const member = requireMemberAccess(store, body.member_id);
  if (member.status !== 'active') throw createError(400, 'Only active members can submit transactions.');

  const accountType = normalizeAccountType(body.account_type);
  const type = body.tx_type;
  if (!['deposit', 'withdrawal'].includes(type)) throw createError(400, 'Choose a valid transaction type.');
  if (!['regular_saving', 'non_regular_saving', 'share'].includes(accountType)) {
    throw createError(400, 'Choose a valid savings account.');
  }
  if (accountType === 'share' && type === 'withdrawal') {
    throw createError(400, 'Share capital cannot be withdrawn through this form.');
  }
  if (accountType !== 'share' && Number(member.share_count || 0) < 1) {
    throw createError(400, 'Purchase at least one share before making savings transactions.');
  }
  if (
    (accountType === 'regular_saving' && settingValue(store, 'enable_regular_saving') !== '1') ||
    (accountType === 'non_regular_saving' && settingValue(store, 'enable_non_regular_saving') !== '1')
  ) {
    throw createError(400, 'This savings type is currently disabled.');
  }
  if ((accountType === 'regular_saving' || type === 'withdrawal') && !isMonthlyWindowOpen(store, body)) {
    throw createError(400, 'The selected monthly savings window is closed.');
  }

  const quantity = Number(body.share_qty || 0);
  const unitSharePrice = Number(settingValue(store, 'share_unit_price'));
  const amount = accountType === 'share'
    ? Number((quantity * unitSharePrice).toFixed(2))
    : Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw createError(400, 'Enter an amount greater than zero.');
  if (accountType === 'share' && (!Number.isInteger(quantity) || quantity < 1)) {
    throw createError(400, 'Enter a whole number of shares greater than zero.');
  }
  if (type === 'withdrawal') {
    const totalSavings = Number(member.regular_saving_balance || 0) + Number(member.non_regular_saving_balance || 0);
    if (amount > totalSavings) throw createError(400, 'Insufficient combined savings balance for withdrawal.');
    const withdrawalThreshold = Number(settingValue(store, 'withdrawal_saving_limit_threshold'));
    if (!Number.isFinite(withdrawalThreshold) || withdrawalThreshold < 0) {
      throw createError(503, 'Withdrawal saving limit threshold is not configured.');
    }
    if (totalSavings < withdrawalThreshold) {
      throw createError(
        400,
        `Combined savings must be at least ${withdrawalThreshold.toLocaleString()} ETB before a withdrawal.`
      );
    }
    if (
      accountType === 'non_regular_saving' &&
      amount > Number(member.non_regular_saving_balance || 0) &&
      !isMonthlyWindowOpen(store, body)
    ) {
      throw createError(400, 'The regular savings window must be open to use regular savings for this withdrawal.');
    }
  }

  const referenceNo = String(body.reference_no || '').trim();
  if (referenceNo.length > 200) throw createError(400, 'Bank or payroll reference must be 200 characters or fewer.');
  const request = {
    id: nextId(store, 'transactionRequest'),
    member_id: member.id,
    request_type: 'transaction',
    account_type: accountType,
    tx_type: type,
    amount,
    unit_share_price: accountType === 'share' ? unitSharePrice : 0,
    share_qty: accountType === 'share' ? quantity : 0,
    payment_method: 'bank_transfer',
    payroll_period: body.payroll_period || (body.month_name ? `${body.month_name}/${body.budget_year}` : ''),
    month_name: body.month_name || '',
    budget_year: Number(body.budget_year || 0),
    reference_no: referenceNo,
    remarks: body.remarks || '',
    requested_by: user.id,
    requested_by_name: user.full_name,
    member_name: member.full_name,
    member_code: member.member_code,
    status: 'pending',
    created_at: now(),
  };
  store.transactionRequests.unshift(request);
  addAuditLog(store, 'member_transaction_request', `${member.member_code}: ${type} ${amount} ETB (${accountType})`);
  saveStore(store);
  return request;
}

function reviewPendingTransaction(store, requestId, data) {
  const user = currentUser(store);
  if (!['accountant', 'chairperson'].includes(user?.role)) {
    throw createError(403, 'Only an accountant or chairperson can review member transactions.');
  }
  if (!['approve', 'reject'].includes(data?.decision)) {
    throw createError(400, 'Decision must be approve or reject.');
  }
  const request = store.transactionRequests.find((item) => item.id === Number(requestId) && item.status === 'pending');
  if (!request) throw createError(409, 'This member transaction request is no longer pending.');

  if (data.decision === 'reject') {
    if (request.request_type === 'saving_plan' && user.role !== 'chairperson') {
      throw createError(403, 'Regular saving plan changes require Chairperson approval.');
    }
    request.status = 'rejected';
    request.rejection_reason = String(data.rejection_reason || '').trim();
    request.reviewed_by = user.id;
    request.reviewed_at = now();
    addAuditLog(store, 'member_transaction_rejected', `Rejected request #${request.id}`);
    saveStore(store);
    return { status: 'rejected', request_id: request.id, message: 'Member request rejected.' };
  }

  const member = store.members.find((candidate) => candidate.id === request.member_id);
  if (!member || member.status !== 'active') throw createError(400, 'Only active members can receive approved transactions.');

  if (request.request_type === 'saving_plan') {
    if (user.role !== 'chairperson') {
      throw createError(403, 'Regular saving plan changes require Chairperson approval.');
    }
    const accountType = normalizeAccountType(request.account_type);
    const amount = Number(request.monthly_regular_saving ?? request.amount);
    if (!['regular_saving', 'non_regular_saving'].includes(accountType)) {
      throw createError(400, 'Invalid saving type in request.');
    }
    const minimumMonthlySaving = Number(settingValue(store, 'min_monthly_saving'));
    if (
      !Number.isFinite(amount) ||
      amount < 0 ||
      (amount > 0 && amount < minimumMonthlySaving)
    ) {
      throw createError(400, `Monthly saving plan must be 0 or at least ${minimumMonthlySaving} ETB.`);
    }
    if (amount > 0 && (Number(member.share_count || 0) < 1 || Number(member.share_balance || 0) <= 0)) {
      throw createError(400, 'Member must purchase at least one share before starting a saving plan.');
    }
    if (
      (accountType === 'regular_saving' && settingValue(store, 'enable_regular_saving') !== '1') ||
      (accountType === 'non_regular_saving' && settingValue(store, 'enable_non_regular_saving') !== '1')
    ) {
      throw createError(400, 'This savings type is disabled in system settings.');
    }
    member.monthly_regular_saving = amount;
    member.monthly_saving_type = accountType;
    member.interest_preference = request.interest_preference || 'conventional';
    request.status = 'approved';
    request.reviewed_by = user.id;
    request.reviewed_at = now();
    addAuditLog(store, 'saving_plan_approved', `Approved monthly payroll deduction change #${request.id}: ${amount} ETB`);
    saveStore(store);
    return {
      status: 'approved',
      request_id: request.id,
      message: `Monthly payroll deduction approved at ${amount} ETB. The new amount will apply to future payroll deductions.`,
    };
  }

  postTransaction(store, {
    ...request,
    remarks: request.tx_type === 'deposit' ? 'Bank Payroll Deduction' : request.remarks,
  });
  request.status = 'approved';
  request.reviewed_by = user.id;
  request.reviewed_at = now();
  addAuditLog(store, 'member_transaction_approved', `Approved request #${request.id}`);
  saveStore(store);
  return { status: 'approved', request_id: request.id, message: 'Member transaction approved and posted to the passbook.' };
}

function makePassbook(store, memberId) {
  const member = requireMemberAccess(store, memberId);
  const regular = Number(member.regular_saving_balance || 0);
  const nonRegular = Number(member.non_regular_saving_balance || 0);
  const shares = Number(member.share_balance || 0);
  return {
    member: clone(member),
    balance_summary: {
      total_balance: Number((regular + nonRegular + shares).toFixed(2)),
      regular_saving: regular,
      non_regular_saving: nonRegular,
      share_capital: shares,
    },
    source: 'offline-demo',
    transactions: [],
    saving_window: store.monthlyWindows.find((window) => window?.status === 'open') || null,
  };
}

function membersSummary(store) {
  const members = clone(store.members);
  return members.map((member) => ({
    ...member,
    total_savings: Number(member.regular_saving_balance || 0) + Number(member.non_regular_saving_balance || 0),
    total_balance: Number(member.regular_saving_balance || 0) +
      Number(member.non_regular_saving_balance || 0) +
      Number(member.share_balance || 0),
  }));
}

function reportSummary(store) {
  const members = store.members;
  const loans = store.loans;
  const repayments = loans.flatMap((loan) => loan.repayments || []);
  const totalIncome = store.ledger
    .filter((entry) => entry.entry_type === 'income')
    .reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
  const totalExpense = store.ledger
    .filter((entry) => entry.entry_type === 'expense')
    .reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
  const activeLoans = loans.filter((loan) => loan.status === 'disbursed');
  return {
    members: {
      total_members: members.length,
      active_members: members.filter((member) => member.status === 'active').length,
      pending_members: members.filter((member) => member.status === 'pending').length,
      dismissed_members: members.filter((member) => member.status === 'dismissed').length,
      resigned_members: members.filter((member) => member.status === 'resigned').length,
      academic_members: members.filter((member) => member.staff_category === 'academic').length,
      admin_members: members.filter((member) => member.staff_category === 'admin').length,
      total_regular_saving: members.reduce((sum, member) => sum + Number(member.regular_saving_balance || 0), 0),
      total_non_regular_saving: members.reduce((sum, member) => sum + Number(member.non_regular_saving_balance || 0), 0),
      total_share_capital: members.reduce((sum, member) => sum + Number(member.share_balance || 0), 0),
      total_shares_count: members.reduce((sum, member) => sum + Number(member.share_count || 0), 0),
    },
    loans: {
      total_loans: loans.length,
      pending_committee_loans: loans.filter((loan) => loan.status === 'pending_committee').length,
      pending_chairperson_loans: loans.filter((loan) => loan.status === 'committee_reviewed').length,
      approved_loans: loans.filter((loan) => ['approved', 'disbursed', 'completed'].includes(loan.status)).length,
      awaiting_disbursement: loans.filter((loan) => loan.status === 'approved').length,
      active_disbursed_loans: activeLoans.length,
      completed_loans: loans.filter((loan) => loan.status === 'completed').length,
      rejected_loans: loans.filter((loan) => loan.status === 'rejected').length,
      total_disbursed_amount: activeLoans.reduce((sum, loan) => sum + Number(loan.approved_amount || loan.requested_amount || 0), 0),
      total_outstanding_balance: activeLoans.reduce((sum, loan) => sum + Number(loan.remaining_balance || 0), 0),
    },
    repayments: {
      paid_installments: repayments.length,
      total_repaid_principal: repayments.reduce((sum, item) => sum + Number(item.principal_amount ?? item.amount ?? 0), 0),
      total_repaid_interest: repayments.reduce((sum, item) => sum + Number(item.interest_amount || 0), 0),
      total_repaid_amount: repayments.reduce((sum, item) => sum + Number(item.total_payment ?? item.amount ?? 0), 0),
    },
    ledger: {
      total_income: totalIncome,
      total_expense: totalExpense,
      net_balance: Number((totalIncome - totalExpense).toFixed(2)),
      total_dividends_paid: store.dividends.reduce(
        (sum, dividend) => sum + Number(dividend.dividend_amount ?? dividend.total_profit_pool ?? 0),
        0
      ),
    },
  };
}

function financeSummary(store) {
  const summary = reportSummary(store);
  const activeLoans = store.loans.filter((loan) => loan.status === 'disbursed');
  return {
    total_savings: summary.members.total_regular_saving + summary.members.total_non_regular_saving,
    total_share_capital: summary.members.total_share_capital,
    total_share_count: store.members.reduce((sum, member) => sum + Number(member.share_count || 0), 0),
    share_unit_price: Number(settingValue(store, 'share_unit_price')),
    outstanding_loan_balance: activeLoans.reduce((sum, loan) => sum + Number(loan.remaining_balance || 0), 0),
    total_loan_disbursed: activeLoans.reduce((sum, loan) => sum + Number(loan.approved_amount || 0), 0),
    total_loan_repaid: store.loans.reduce((sum, loan) =>
      sum + (loan.repayments || []).reduce((repaid, item) => repaid + Number(item.amount || 0), 0), 0),
    pending_transactions: store.transactionRequests.filter((request) => request.status === 'pending').length,
  };
}

function monthlyWindows(store, year) {
  const monthNames = Array.from({ length: 12 }, (_, index) =>
    new Date(Number(year), index, 1).toLocaleString('en-US', { month: 'long' })
  );
  return monthNames.map((monthName) => {
    const existing = store.monthlyWindows.find((window) =>
      Number(window?.budget_year) === Number(year) && window?.month_name === monthName
    );
    return existing || { budget_year: Number(year), month_name: monthName, status: 'closed' };
  });
}

function getRequestData(method, requestUrl, data, config) {
  const { path, params } = parseRequest(requestUrl, config);
  const store = loadStore();
  const user = currentUser(store, config);

  if (method === 'GET') {
    if (path === '/auth/me') {
      if (!user) throw createError(401, 'Sign in using an offline demo account.');
      return makeResponse({ user: publicUser(user), memberProfile: clone(memberForUser(store, user)) });
    }
    if (path === '/settings') return makeResponse(clone(store.settings));
    if (path === '/users') return makeResponse(clone(store.users.map(publicUser)));
    if (path === '/admin/stats') {
      return makeResponse({
        total_users: store.users.length,
        active_users: store.users.filter((candidate) => candidate.is_active).length,
        active_members: store.members.filter((member) => member.status === 'active').length,
        pending_members: store.members.filter((member) => member.status === 'pending').length,
        total_system_accounts: store.users.length,
        failed_logins: 0,
        total_logs: store.auditLogs.length,
      });
    }
    if (path === '/accountant/dashboard') return makeResponse(financeSummary(store));
    if (path === '/reports/summary') return makeResponse(reportSummary(store));
    if (path === '/members') return makeResponse(membersSummary(store));
    if (path === '/members/registration-fee') {
      return makeResponse({
        registration_fee: Number(settingValue(store, 'registration_fee')),
        min_monthly_salary: Number(settingValue(store, 'min_monthly_salary')),
      });
    }
    if (path === '/members/application-status') {
      const query = String(params.q || '').trim().toLowerCase();
      const application = store.applications.find((item) =>
        [item.application_code, item.phone, item.email].some((value) =>
          String(value || '').toLowerCase() === query
        )
      );
      if (!application) throw createError(404, 'No application matches that reference.');
      return makeResponse(application);
    }
    if (path === '/savings/pending-transactions') {
      if (!['accountant', 'chairperson'].includes(user?.role)) {
        throw createError(403, 'Only accountants and chairpersons can review member requests.');
      }
      return makeResponse(clone(store.transactionRequests
        .filter((request) => request.status === 'pending' &&
          (user.role === 'chairperson' || request.request_type !== 'saving_plan'))
        .map((request) => ({
          ...request,
          current_monthly_regular_saving: store.members.find((member) => member.id === request.member_id)?.monthly_regular_saving,
        }))
        .sort((left, right) => String(left.created_at).localeCompare(String(right.created_at)))));
    }
    if (path === '/savings/withdrawal-requests') {
      if (!['member', 'chairperson', 'accountant'].includes(user?.role)) {
        throw createError(403, 'You are not authorized to view withdrawal requests.');
      }
      let requests = store.withdrawalRequests.map((request) => {
        const member = store.members.find((candidate) => candidate.id === request.member_id);
        return {
          ...request,
          member_name: member?.full_name,
          member_code: member?.member_code,
          regular_saving_balance: Number(member?.regular_saving_balance || 0),
        };
      });
      if (user.role === 'member') {
        const member = memberForUser(store, user);
        requests = requests.filter((request) => request.member_id === member?.id);
      } else if (user.role === 'accountant') {
        requests = requests.filter((request) => request.status === 'Approved' && !request.disbursed_at);
      }
      return makeResponse(clone(requests.sort((left, right) =>
        String(right.created_at).localeCompare(String(left.created_at))
      )));
    }
    if (path === '/payroll/pending-approval-batches') {
      return makeResponse(store.payrollBatches.filter((batch) => batch.status === 'pending'));
    }
    if (path === '/payroll') {
      if (params.period) {
        return makeResponse(store.members.map((member) => ({
          member_id: member.id,
          member_code: member.member_code,
          full_name: member.full_name,
          monthly_salary: member.monthly_salary,
          monthly_regular_saving: member.monthly_regular_saving,
          payroll_period: params.period,
          status: 'ready',
        })));
      }
      return makeResponse(clone(store.payrollBatches));
    }
    if (path === '/ledger' || path === '/audit-logs') {
      return makeResponse(clone(path === '/ledger' ? store.ledger : store.auditLogs));
    }
    if (path === '/audit-findings') return makeResponse(clone(store.findings));
    if (path === '/dividends') return makeResponse(clone(store.dividends));
    if (path === '/savings/vouchers') {
      if (!['accountant', 'chairperson', 'auditor'].includes(user?.role)) {
        throw createError(403, 'Only accounting staff, chairpersons, and auditors can view vouchers.');
      }
      return makeResponse(clone(store.vouchers));
    }
    if (path === '/accountant/daily-transactions') {
      const date = String(params.date || now().slice(0, 10));
      const passbookRows = store.transactions
        .filter((transaction) => String(transaction.transaction_date || '').slice(0, 10) === date)
        .map((transaction) => {
          const member = store.members.find((candidate) => candidate.id === transaction.member_id);
          return {
            id: transaction.id,
            transaction_date: transaction.transaction_date,
            source: 'passbook',
            category: transaction.account_type,
            transaction_type: transaction.tx_type,
            amount: transaction.amount,
            reference: transaction.reference_no,
            description: transaction.remarks,
            full_name: member?.full_name || '',
            member_code: member?.member_code || '',
          };
        });
      const ledgerRows = store.ledger
        .filter((entry) => String(entry.entry_date || entry.created_at || '').slice(0, 10) === date)
        .map((entry) => ({
          id: entry.id,
          transaction_date: entry.entry_date || entry.created_at,
          source: 'ledger',
          category: entry.category,
          transaction_type: entry.entry_type,
          amount: Number(entry.amount || 0),
          reference: entry.bank_reference,
          description: entry.description,
          full_name: '',
          member_code: '',
        }));
      const transactions = [...passbookRows, ...ledgerRows]
        .sort((left, right) => String(right.transaction_date).localeCompare(String(left.transaction_date)));
      return makeResponse({ date, count: transactions.length, transactions });
    }
    if (path === '/audit-reconciliation') {
      const summary = financeSummary(store);
      return makeResponse({
        status: 'balanced',
        total_savings: summary.total_savings,
        total_share_capital: summary.total_share_capital,
        total_passbook_transactions: store.transactions.length,
        checked_at: now(),
      });
    }
    if (path === '/admin/backups') {
      return makeResponse(store.backups.map(({ filename, created_at, size }) => ({ filename, created_at, size })));
    }
    const backupMatch = path.match(/^\/admin\/backups\/([^/]+)$/);
    if (backupMatch) {
      const backup = store.backups.find((item) => item.filename === decodeURIComponent(backupMatch[1]));
      if (!backup?.snapshot) throw createError(404, 'Offline backup was not found.');
      return makeResponse(backup.snapshot);
    }
    if (path === '/admin/logs') {
      const action = String(params.action || '').toLowerCase();
      return makeResponse(clone(store.auditLogs.filter((entry) =>
        !action || String(entry.action).toLowerCase().includes(action)
      )));
    }
    const passbookMatch = path.match(/^\/passbook\/(\d+)$/);
    if (passbookMatch) return makeResponse(makePassbook(store, passbookMatch[1]));
    const warningMatch = path.match(/^\/members\/(\d+)\/warnings$/);
    if (warningMatch) {
      requireMemberAccess(store, warningMatch[1]);
      return makeResponse(clone(store.warnings.filter((warning) => warning.member_id === Number(warningMatch[1]))));
    }
    const memberMatch = path.match(/^\/members\/(\d+)$/);
    if (memberMatch) {
      requireMemberAccess(store, memberMatch[1]);
      return makeResponse(clone(store.members.find((member) => member.id === Number(memberMatch[1]))));
    }
    const loanMatch = path.match(/^\/loans(?:\/(\d+))?$/);
    if (loanMatch) {
      const loans = user?.role === 'member'
        ? store.loans.filter((loan) => loan.member_id === memberForUser(store, user)?.id)
        : store.loans;
      if (loanMatch[1]) {
        const loan = loans.find((candidate) => candidate.id === Number(loanMatch[1]));
        if (!loan) throw createError(404, 'Loan was not found in the local demo data.');
        return makeResponse({ loan: clone(loan), repayments: clone(loan.repayments || []) });
      }
      return makeResponse(clone(loans));
    }
    if (path === '/savings/monthly-windows') {
      const year = Number(params.budget_year || new Date().getFullYear());
      return makeResponse(monthlyWindows(store, year));
    }
    if (path === '/admin/backups/latest') return makeResponse(clone(store.backups[0] || null));
  }

  if (method === 'POST') {
    if (path === '/auth/login') {
      const username = String(data?.username || '').trim().toLowerCase();
      const found = store.users.find((candidate) => candidate.username.toLowerCase() === username);
      if (!found || found.is_active === 0 || store.passwords[found.username] !== data?.password) {
        throw createError(401, 'Use a demo username and password. Demo password: demo123.');
      }
      const loginUser = publicUser(found);
      return makeResponse({
        token: `${DEMO_TOKEN_PREFIX}${found.id}`,
        user: loginUser,
        memberProfile: clone(memberForUser(store, found)),
      });
    }
    if (path === '/auth/change-password') {
      if (!user) throw createError(401, 'Sign in to update the local demo password.');
      if (store.passwords[user.username] !== data?.currentPassword) {
        throw createError(400, 'Current password is incorrect.');
      }
      store.passwords[user.username] = String(data?.newPassword || '');
      saveStore(store);
      return makeResponse({ message: 'Local demo password updated.' });
    }
    if (path === '/members/apply') {
      const application = {
        ...data,
        id: nextId(store, 'application'),
        application_code: `MAU-APP-${String(Date.now()).slice(-6)}`,
        status: 'pending',
        submitted_at: now(),
      };
      store.applications.unshift(application);
      saveStore(store);
      return makeResponse(application, 201);
    }
    if (path === '/members') {
      const id = nextId(store, 'member');
      const member = {
        ...data,
        id,
        user_id: id,
        member_code: `MAU-${String(id).padStart(4, '0')}`,
        status: data.status || 'pending',
        joined_at: now(),
        regular_saving_balance: Number(data.regular_saving_balance || 0),
        non_regular_saving_balance: Number(data.non_regular_saving_balance || 0),
        share_balance: Number(data.share_balance || 0),
        share_count: Number(data.share_count || 0),
        warning_count: 0,
      };
      store.members.push(member);
      saveStore(store);
      return makeResponse(member, 201);
    }
    if (path === '/members/bulk-delete') {
      const ids = new Set((data?.ids || []).map(Number));
      store.members = store.members.filter((member) => !ids.has(member.id));
      saveStore(store);
      return makeResponse({ message: `Removed ${ids.size} member(s) from local demo data.` });
    }
    if (path === '/transactions/deposit' || path === '/transactions/withdrawal' || path === '/savings/transaction') {
      const transactionData = {
        ...data,
        tx_type: path.endsWith('/withdrawal') ? 'withdrawal' : data?.tx_type || 'deposit',
      };
      if (
        transactionData.tx_type === 'withdrawal' &&
        normalizeAccountType(transactionData.account_type) === 'regular_saving'
      ) {
        throw createError(403, 'Regular savings withdrawals must use the formal Chairperson approval workflow.');
      }
      if (path !== '/savings/transaction' || user?.role === 'member') {
        const request = createPendingTransactionRequest(store, transactionData);
        return makeResponse({
          status: 'pending',
          status_label: 'Pending Accountant / Bank Verification',
          request_id: request.id,
          amount: request.amount,
          message: 'Transaction submitted for accountant / bank verification. Your balances will update after approval.',
        }, 202);
      }
      const transaction = postTransaction(store, transactionData);
      return makeResponse({
        message: 'Transaction saved to this browser’s offline demo passbook.',
        transaction,
        status: 'approved',
      }, 201);
    }
    if (path === '/savings/withdrawal-requests') {
      if (user?.role !== 'member') throw createError(403, 'Only members may submit withdrawal requests.');
      const member = memberForUser(store, user);
      if (!member || member.status !== 'active') {
        throw createError(403, 'Only active members may request a savings withdrawal.');
      }
      if (settingValue(store, 'enable_regular_saving') !== '1') {
        throw createError(400, 'Regular saving is disabled in system settings.');
      }
      const amount = Number(data?.amount);
      const reason = typeof data?.reason === 'string' ? data.reason.trim() : '';
      const requestedDate = typeof data?.requested_date === 'string' ? data.requested_date.trim() : '';
      if (!Number.isFinite(amount) || amount <= 0) throw createError(400, 'Withdrawal amount must be greater than zero.');
      if (!reason || reason.length > 1000) throw createError(400, 'A reason of 1 to 1000 characters is required.');
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(requestedDate) ||
        Number.isNaN(Date.parse(`${requestedDate}T00:00:00Z`)) ||
        new Date(`${requestedDate}T00:00:00Z`).toISOString().slice(0, 10) !== requestedDate
      ) {
        throw createError(400, 'A valid request date in YYYY-MM-DD format is required.');
      }
      const committed = store.withdrawalRequests
        .filter((request) => request.member_id === member.id &&
          (request.status === 'Pending' || (request.status === 'Approved' && !request.disbursed_at)))
        .reduce((sum, request) => sum + Number(request.amount || 0), 0);
      const available = Number((Number(member.regular_saving_balance || 0) - committed).toFixed(2));
      const roundedAmount = Number(amount.toFixed(2));
      if (roundedAmount > available) {
        throw createError(400, `Requested amount exceeds available regular savings (${Math.max(0, available).toLocaleString()} ETB).`);
      }
      const threshold = Number(settingValue(store, 'withdrawal_saving_limit_threshold'));
      const remainingSavings = Number((
        Number(member.regular_saving_balance || 0) +
        Number(member.non_regular_saving_balance || 0) -
        committed -
        roundedAmount
      ).toFixed(2));
      const request = {
        id: nextId(store, 'withdrawalRequest'),
        member_id: member.id,
        amount: roundedAmount,
        reason,
        requested_date: requestedDate,
        status: 'Pending',
        threshold_exception: remainingSavings < threshold ? 1 : 0,
        created_at: now(),
      };
      store.withdrawalRequests.unshift(request);
      addAuditLog(store, 'SAVING_WITHDRAWAL_REQUESTED', `Member ${member.id} requested ${roundedAmount} ETB from regular savings.`);
      saveStore(store);
      return makeResponse({
        request_id: request.id,
        status: request.status,
        threshold_exception: Boolean(request.threshold_exception),
        message: 'Withdrawal request submitted for Chairperson review.',
      }, 201);
    }
    const withdrawalReviewMatch = path.match(/^\/savings\/withdrawal-requests\/(\d+)\/review$/);
    if (withdrawalReviewMatch) {
      if (user?.role !== 'chairperson') throw createError(403, 'Only the Chairperson may review withdrawal requests.');
      const request = store.withdrawalRequests.find((item) =>
        item.id === Number(withdrawalReviewMatch[1]) && item.status === 'Pending'
      );
      if (!request) throw createError(409, 'This withdrawal request is no longer pending.');
      const decision = data?.decision;
      if (!['approve', 'reject'].includes(decision)) throw createError(400, 'Decision must be approve or reject.');
      const reviewNote = typeof data?.review_note === 'string' ? data.review_note.trim() : '';
      const rejectionReason = typeof data?.rejection_reason === 'string'
        ? data.rejection_reason.trim()
        : decision === 'reject' ? reviewNote : '';
      if (decision === 'reject' && !rejectionReason) {
        throw createError(400, 'A reason is required when rejecting a withdrawal request.');
      }
      if (decision === 'approve' && request.threshold_exception && !reviewNote) {
        throw createError(400, 'A Chairperson review note is required to approve a threshold exception.');
      }
      const member = store.members.find((candidate) => candidate.id === request.member_id);
      if (decision === 'approve') {
        const committed = store.withdrawalRequests
          .filter((item) => item.member_id === request.member_id && item.id !== request.id &&
            item.status === 'Approved' && !item.disbursed_at)
          .reduce((sum, item) => sum + Number(item.amount || 0), 0);
        const threshold = Number(settingValue(store, 'withdrawal_saving_limit_threshold'));
        const thresholdException = Number(member?.regular_saving_balance || 0) +
          Number(member?.non_regular_saving_balance || 0) - committed - Number(request.amount) < threshold;
        request.threshold_exception = thresholdException ? 1 : 0;
        if (thresholdException && !reviewNote) {
          throw createError(400, 'A Chairperson review note is required to approve a threshold exception.');
        }
        if (!member || member.status !== 'active' || Number(request.amount) > Number(member.regular_saving_balance || 0) - committed) {
          throw createError(409, 'Insufficient uncommitted regular savings to approve this request.');
        }
      }
      request.status = decision === 'approve' ? 'Approved' : 'Rejected';
      request.review_note = decision === 'approve' ? reviewNote || null : null;
      request.rejection_reason = decision === 'reject' ? rejectionReason : null;
      request.reviewed_at = now();
      request.reviewed_by_name = user.full_name;
      addAuditLog(store, `SAVING_WITHDRAWAL_${request.status.toUpperCase()}`, `Withdrawal request #${request.id} ${request.status.toLowerCase()}.`);
      saveStore(store);
      return makeResponse({
        request_id: request.id,
        status: request.status,
        message: decision === 'approve'
          ? 'Request approved and queued for Accountant disbursement.'
          : 'Request rejected.',
      });
    }
    const withdrawalDisbursementMatch = path.match(/^\/savings\/withdrawal-requests\/(\d+)\/disburse$/);
    if (withdrawalDisbursementMatch) {
      if (user?.role !== 'accountant') throw createError(403, 'Only the Accountant may disburse approved requests.');
      const request = store.withdrawalRequests.find((item) =>
        item.id === Number(withdrawalDisbursementMatch[1]) &&
        item.status === 'Approved' && !item.disbursed_at
      );
      if (!request) throw createError(409, 'Only an approved, undistributed request can be paid.');
      const member = store.members.find((candidate) => candidate.id === request.member_id);
      if (!member || Number(request.amount) > Number(member.regular_saving_balance || 0)) {
        throw createError(409, 'Insufficient regular savings balance to disburse this request.');
      }
      const transaction = appendPassbookEntry(
        store,
        member,
        { tx_type: 'withdrawal', account_type: 'regular_saving', remarks: `Chairperson-approved withdrawal request #${request.id}` },
        Number(request.amount),
        'regular_saving',
        `Chairperson-approved withdrawal request #${request.id}: ${request.reason}`
      );
      const voucher = issueOfflineVoucher(store, {
        voucher_type: 'payment',
        tx_type: 'withdrawal',
        category: 'መደበኛ ቁጠባ',
        member,
        transaction,
        amount: request.amount,
        description: `Regular savings withdrawal for ${member.full_name} (${member.member_code}); request #${request.id}`,
        bank_reference: `WR-${String(request.id).padStart(6, '0')}`,
      });
      request.disbursed_at = now();
      request.disbursed_by_name = user.full_name;
      request.voucher_id = voucher.id;
      request.voucher_no = voucher.voucher_no;
      addAuditLog(store, 'SAVING_WITHDRAWAL_DISBURSED', `Disbursed ${request.amount} ETB using Payment Voucher ${voucher.voucher_no}.`);
      saveStore(store);
      return makeResponse({
        message: 'Withdrawal disbursed and Payment Voucher generated.',
        request_id: request.id,
        amount: request.amount,
        balance_after: member.regular_saving_balance,
        voucher,
      }, 201);
    }
    if (path === '/savings/run-monthly-interest') {
      const rate = Number(settingValue(store, 'saving_interest_rate')) / 100;
      let totalInterest = 0;
      let membersCredited = 0;
      for (const member of store.members.filter((candidate) => candidate.status === 'active')) {
        const interest = Number((Number(member.regular_saving_balance || 0) * rate * 30 / 360).toFixed(2));
        if (interest > 0) {
          appendPassbookEntry(store, member, { tx_type: 'interest', account_type: 'regular_saving', remarks: `Interest - ${data.payroll_period}` }, interest, 'regular_saving', `Interest - ${data.payroll_period}`);
          totalInterest += interest;
          membersCredited += 1;
        }
      }
      saveStore(store);
      return makeResponse({ total_interest_etb: Number(totalInterest.toFixed(2)), members_credited: membersCredited });
    }
    if (path === '/loans/apply') {
      const member = memberForUser(store, user);
      if (!member) throw createError(403, 'Only members can submit a loan application.');
      const minMonths = Number(settingValue(store, 'min_membership_months_for_loan'));
      const minTerm = Number(settingValue(store, 'min_loan_months'));
      const maxTerm = Number(settingValue(store, 'max_loan_months'));
      const multiplier = Number(settingValue(store, 'loan_multiplier'));
      const maxCap = Number(settingValue(store, 'max_loan_cap'));
      const annualRate = Number(settingValue(store, 'loan_interest_rate'));
      const serviceCharge = Number(settingValue(store, 'interest_free_service_charge'));
      const joinedAt = new Date(member.joined_at);
      const today = new Date();
      const monthsSinceJoin = !Number.isNaN(joinedAt.getTime())
        ? (today.getUTCFullYear() - joinedAt.getUTCFullYear()) * 12 +
          today.getUTCMonth() - joinedAt.getUTCMonth() -
          (today.getUTCDate() < joinedAt.getUTCDate() ? 1 : 0)
        : -1;
      if (monthsSinceJoin < minMonths) {
        throw createError(400, `Member must save for at least ${minMonths} months before borrowing.`);
      }
      const termMonths = Number(data.term_months);
      if (!Number.isInteger(termMonths) || termMonths < minTerm || termMonths > maxTerm) {
        throw createError(400, `Loan term must be between ${minTerm} and ${maxTerm} months.`);
      }
      const ownCapital = Number(member.regular_saving_balance || 0) + Number(member.share_balance || 0);
      const requestedAmount = Number(data.requested_amount);
      const maxEligible = Math.min(ownCapital * multiplier, maxCap);
      if (!Number.isFinite(requestedAmount) || requestedAmount <= 0 || requestedAmount > maxEligible) {
        throw createError(400, `Requested amount exceeds maximum eligible limit of ${maxEligible.toLocaleString()} ETB.`);
      }
      const loanType = data.loan_type === 'interest_free_service_10'
        ? 'interest_free_service_10'
        : 'interest_15';
      const typeSetting = loanType === 'interest_15'
        ? 'enable_interest_15_loan'
        : 'enable_interest_free_loan';
      if (settingValue(store, typeSetting) !== '1') {
        throw createError(400, 'This loan type is disabled in system settings.');
      }
      const loan = {
        ...data,
        loan_type: loanType,
        annual_interest_rate: loanType === 'interest_15' ? annualRate : 0,
        service_charge_rate: loanType === 'interest_free_service_10' ? serviceCharge : 0,
        term_months: termMonths,
        max_eligible_amount: maxEligible,
        id: nextId(store, 'loan'),
        member_id: member.id,
        member_name: member.full_name,
        loan_code: `MAU-LN-${String(Date.now()).slice(-6)}`,
        status: 'pending_committee',
        requested_amount: Number(data.requested_amount || 0),
        remaining_balance: 0,
        repayments: [],
        created_at: now(),
      };
      store.loans.unshift(loan);
      saveStore(store);
      return makeResponse(loan, 201);
    }
    if (path === '/ledger') {
      const entry = { ...data, id: nextId(store, 'ledger'), created_at: now(), username: user?.username || 'offline-demo' };
      store.ledger.unshift(entry);
      saveStore(store);
      return makeResponse(entry, 201);
    }
    if (path === '/savings/vouchers') {
      if (user?.role !== 'accountant') {
        throw createError(403, 'Only the accountant can generate official vouchers.');
      }
      const categories = [
        'ዕጣ',
        'መደበኛ ቁጠባ',
        'መደበኛ ያልሆነ ቁጠባ',
        'ተንቀሳቃሽ ቁጠባ',
        'የጊዜ ገደብ ቁጠባ',
        'ብድር ዋና',
        'የብድር ወለድ',
        'መመዝገቢያ',
        'የብድር መድህን',
        'ቅጣት',
      ];
      const member = store.members.find((candidate) => candidate.id === Number(data?.member_id));
      const amount = Number(data?.amount);
      if (!['receipt', 'payment'].includes(data?.voucher_type)) {
        throw createError(400, 'Voucher type must be receipt or payment.');
      }
      if (!categories.includes(data?.category)) throw createError(400, 'Select a valid MAU SACCO voucher category.');
      if (!member) throw createError(404, 'Member was not found in the local demo data.');
      if (!Number.isFinite(amount) || amount <= 0) throw createError(400, 'Voucher amount must be greater than zero.');
      const roundedAmount = Number(amount.toFixed(2));
      const ledgerEntry = {
        id: nextId(store, 'ledger'),
        entry_type: data.voucher_type === 'receipt' ? 'income' : 'expense',
        category: data.category,
        amount: roundedAmount,
        description: data.description || `${data.voucher_type} voucher — ${data.category}`,
        bank_reference: data.bank_reference || '',
        member_id: member.id,
        entry_date: now(),
      };
      store.ledger.unshift(ledgerEntry);
      const voucher = issueOfflineVoucher(store, {
        member,
        voucher_type: data.voucher_type,
        category: data.category,
        ledger_entry_id: ledgerEntry.id,
        amount: roundedAmount,
        description: data.description,
        bank_reference: data.bank_reference,
      });
      saveStore(store);
      return makeResponse({ message: 'Official voucher issued and ledger entry recorded.', voucher }, 201);
    }
    if (path === '/audit-findings') {
      const finding = { ...data, id: nextId(store, 'finding'), status: 'open', created_at: now() };
      store.findings.unshift(finding);
      saveStore(store);
      return makeResponse(finding, 201);
    }
    if (path === '/dividends/distribute') {
      const start = new Date(`${data?.period_start}T00:00:00.000Z`);
      const end = new Date(`${data?.period_end}T00:00:00.000Z`);
      const days = Math.round((end - start) / 86400000);
      const poolCents = Math.round(Number(data?.total_profit_pool) * 100);
      const maxDividendPeriodDays = Number(settingValue(store, 'max_dividend_period_days'));
      const dividendTaxRate = Number(settingValue(store, 'dividend_tax_rate'));
      if (
        !data?.fiscal_year ||
        Number.isNaN(start.getTime()) ||
        Number.isNaN(end.getTime()) ||
        start.toISOString().slice(0, 10) !== data.period_start ||
        end.toISOString().slice(0, 10) !== data.period_end ||
        days <= 0 ||
        days > maxDividendPeriodDays ||
        poolCents <= 0
      ) {
        throw createError(400, `Enter a fiscal year, a valid 1–${maxDividendPeriodDays} day period, and a positive profit pool.`);
      }
      if (store.dividends.some((dividend) => dividend.fiscal_year === data.fiscal_year)) {
        throw createError(409, `Dividend for ${data.fiscal_year} has already been distributed.`);
      }
      const allocations = store.members
        .filter((member) => member.status === 'active')
        .map((member) => {
          const events = store.transactions.filter((transaction) =>
            transaction.member_id === member.id &&
            transaction.account_type === 'share' &&
            String(transaction.transaction_date || transaction.tx_date || '').slice(0, 10) >= data.period_start
          );
          const openingBalance = Number(member.share_balance || 0) - events.reduce(
            (sum, transaction) => sum + (
              transaction.tx_type === 'withdrawal'
                ? -Number(transaction.amount)
                : Number(transaction.amount)
            ),
            0
          );
          const dayChanges = new Map();
          for (const transaction of events) {
            const day = String(transaction.transaction_date || transaction.tx_date || '').slice(0, 10);
            if (day >= data.period_end) continue;
            const change = transaction.tx_type === 'withdrawal'
              ? -Number(transaction.amount)
              : Number(transaction.amount);
            dayChanges.set(day, (dayChanges.get(day) || 0) + change);
          }
          let balance = openingBalance;
          let shareDays = 0;
          let daysHeld = 0;
          for (const dayDate = new Date(start); dayDate < end; dayDate.setUTCDate(dayDate.getUTCDate() + 1)) {
            const day = dayDate.toISOString().slice(0, 10);
            balance += dayChanges.get(day) || 0;
            if (balance > 0) {
              shareDays += balance;
              daysHeld += 1;
            }
          }
          const shareCountChanges = events.filter((transaction) =>
            String(transaction.transaction_date || transaction.tx_date || '').slice(0, 10) >= data.period_end
          ).reduce(
            (sum, transaction) => sum + (
              transaction.tx_type === 'withdrawal'
                ? -Number(transaction.share_qty || 0)
                : Number(transaction.share_qty || 0)
            ),
            0
          );
          return {
            member,
            share_count: Math.max(0, Number(member.share_count || 0) - shareCountChanges),
            share_amount: daysHeld > 0 ? shareDays / daysHeld : 0,
            days_held: daysHeld,
            member_eta: shareDays / 30,
            cents: 0,
            remainder: 0,
          };
        })
        .filter((allocation) => allocation.member_eta > 0);
      const totalEta = allocations.reduce((sum, allocation) => sum + allocation.member_eta, 0);
      if (totalEta <= 0) throw createError(400, 'No eligible share balances were held during the dividend period.');
      for (const allocation of allocations) {
        const exactCents = poolCents * allocation.member_eta / totalEta;
        allocation.cents = Math.floor(exactCents);
        allocation.remainder = exactCents - allocation.cents;
      }
      const remainderOrder = [...allocations].sort(
        (left, right) => right.remainder - left.remainder || left.member.id - right.member.id
      );
      const remainderCents = poolCents - allocations.reduce((sum, allocation) => sum + allocation.cents, 0);
      for (let index = 0; index < remainderCents; index += 1) remainderOrder[index].cents += 1;

      const dividendRows = allocations.map((allocation) => {
        const grossCents = allocation.cents;
        const taxCents = Math.round(grossCents * (dividendTaxRate / 100));
        const netCents = grossCents - taxCents;
        const netAmount = netCents / 100;
        if (netAmount > 0) {
          appendPassbookEntry(
            store,
            allocation.member,
            { tx_type: 'dividend', account_type: 'regular_saving', payroll_period: data.fiscal_year },
            netAmount,
            'regular_saving',
            `Annual dividend (${data.fiscal_year})`
          );
        }
        return {
          ...data,
          id: nextId(store, 'dividend'),
          member_id: allocation.member.id,
          member_code: allocation.member.member_code,
          full_name: allocation.member.full_name,
          share_count: allocation.share_count,
          share_amount: Number(allocation.share_amount.toFixed(2)),
          days_held: allocation.days_held,
          member_eta: Number(allocation.member_eta.toFixed(6)),
          total_eta: Number(totalEta.toFixed(6)),
          share_weight: Number(allocation.member_eta.toFixed(6)),
          gross_dividend: grossCents / 100,
          dividend_tax: taxCents / 100,
          dividend_amount: netAmount,
          total_profit_pool: poolCents / 100,
          created_at: now(),
        };
      });
      store.dividends.unshift(...dividendRows);
      store.ledger.unshift({
        id: nextId(store, 'ledger'),
        entry_type: 'expense',
        category: 'dividend_payout',
        amount: poolCents / 100,
        description: `Annual profit dividend distribution (${data.fiscal_year})`,
        created_at: now(),
      });
      saveStore(store);
      return makeResponse({
        message: `Distributed ${(poolCents / 100).toLocaleString()} ETB gross dividend across ${allocations.length} members; ${dividendTaxRate}% tax withheld.`,
      }, 201);
    }
    if (path === '/payroll/process') {
      const batch = {
        batch_id: Date.now(),
        payroll_period: data?.payroll_period || '',
        status: 'pending',
        created_at: now(),
        member_count: store.members.filter((member) => member.status === 'active').length,
      };
      store.payrollBatches.unshift(batch);
      saveStore(store);
      return makeResponse({ message: 'Payroll batch created in local demo data.', batch });
    }
    if (path === '/users') {
      const id = Math.max(0, ...store.users.map((candidate) => candidate.id)) + 1;
      const { password, ...userData } = data;
      const created = { ...userData, id, is_active: 1 };
      store.users.push(created);
      store.passwords[created.username] = String(password || 'demo123');
      saveStore(store);
      return makeResponse(publicUser(created), 201);
    }
    if (path === '/users/bulk-delete') {
      const ids = new Set((data?.ids || []).map(Number));
      store.users = store.users.filter((candidate) => !ids.has(candidate.id));
      saveStore(store);
      return makeResponse({ message: `Removed ${ids.size} user(s) from local demo data.` });
    }
    if (path === '/users/profile-photo') {
      const savedUser = store.users.find((candidate) => candidate.id === user?.id);
      if (!savedUser) throw createError(401, 'Sign in to update the local profile.');
      savedUser.profile_photo_url = String(data?.imageData || '');
      saveStore(store);
      return makeResponse({ profile_photo_url: savedUser.profile_photo_url });
    }
    if (path === '/admin/backup') {
      const snapshot = JSON.stringify(store);
      const backup = {
        filename: `mau-sacco-offline-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
        created_at: now(),
        size: snapshot.length,
        snapshot,
      };
      store.backups.unshift(backup);
      saveStore(store);
      return makeResponse({
        message: 'Offline demo data snapshot created in browser storage.',
        backup: { filename: backup.filename, created_at: backup.created_at, size: backup.size },
      });
    }
    if (path === '/admin/restore-server') {
      const backup = store.backups.find((item) => item.filename === data?.filename);
      if (!backup?.snapshot) throw createError(404, 'Offline backup was not found.');
      const restoredStore = JSON.parse(backup.snapshot);
      if (restoredStore?.version !== 1) throw createError(400, 'This backup is not a valid offline demo snapshot.');
      saveStore(restoredStore);
      return makeResponse({ message: 'Offline demo data restored in this browser.' });
    }
    if (path === '/admin/restore-upload') {
      let restoredStore;
      try {
        const text = new TextDecoder().decode(new Uint8Array(data));
        restoredStore = JSON.parse(text);
      } catch {
        throw createError(400, 'Select a valid offline demo JSON backup file.');
      }
      if (restoredStore?.version !== 1 || !Array.isArray(restoredStore.members)) {
        throw createError(400, 'This file is not a valid offline demo snapshot.');
      }
      saveStore(restoredStore);
      return makeResponse({ message: 'Offline demo data restored in this browser.' });
    }
    const warningMatch = path.match(/^\/members\/(\d+)\/warn$/);
    if (warningMatch) {
      const member = requireMemberAccess(store, warningMatch[1]);
      const warning = { ...data, id: nextId(store, 'warning'), member_id: member.id, created_at: now() };
      store.warnings.unshift(warning);
      member.warning_count = Number(member.warning_count || 0) + 1;
      saveStore(store);
      return makeResponse({ message: 'Warning recorded in local demo data.', warning });
    }
    const settleMatch = path.match(/^\/members\/(\d+)\/settle-exit$/);
    if (settleMatch) {
      const member = requireMemberAccess(store, settleMatch[1]);
      member.status = 'exited';
      saveStore(store);
      return makeResponse({ message: `Local demo account ${member.member_code} marked as exited.` });
    }
    const loanRepayMatch = path.match(/^\/loans\/(\d+)\/repay$/);
    if (loanRepayMatch) {
      const loan = store.loans.find((candidate) => candidate.id === Number(loanRepayMatch[1]));
      if (!loan) throw createError(404, 'Loan was not found.');
      const amount = Math.min(Number(loan.remaining_balance || 0), Number(loan.monthly_repayment || loan.remaining_balance || 0));
      loan.remaining_balance = Number((Number(loan.remaining_balance || 0) - amount).toFixed(2));
      loan.repayments = loan.repayments || [];
      loan.repayments.unshift({ amount, payment_date: now(), payment_method: data?.payment_method || 'offline_demo' });
      if (!loan.remaining_balance) loan.status = 'completed';
      saveStore(store);
      return makeResponse({ message: `Loan repayment of ${amount} ETB saved locally.` });
    }
    const loanBulkMatch = path === '/loans/bulk-delete';
    if (loanBulkMatch) {
      const ids = new Set((data?.ids || []).map(Number));
      store.loans = store.loans.filter((loan) => !ids.has(loan.id));
      saveStore(store);
      return makeResponse({ message: `Removed ${ids.size} loan(s) from local demo data.` });
    }
    const loanBatchReview = path.match(/^\/payroll\/(\d+)\/review$/);
    if (loanBatchReview) {
      const batch = store.payrollBatches.find((candidate) => candidate.batch_id === Number(loanBatchReview[1]));
      if (!batch) throw createError(404, 'Payroll batch was not found.');
      batch.status = data?.decision === 'reject' ? 'rejected' : 'approved';
      saveStore(store);
      return makeResponse({ message: `Payroll batch ${batch.status} locally.` });
    }
    const reviewMatch = path.match(/^\/savings\/transaction-requests\/(\d+)\/review$/);
    if (reviewMatch) {
      return makeResponse(reviewPendingTransaction(store, reviewMatch[1], data || {}));
    }
  }

  if (method === 'PUT') {
    if (path === '/settings') {
      store.settings = Object.entries(data || {}).map(([setting_key, setting_value]) => ({ setting_key, setting_value: String(setting_value) }));
      saveStore(store);
      return makeResponse({ message: 'Settings saved in this browser.' });
    }
    const windowMatch = path.match(/^\/savings\/monthly-windows\/(\d+)\/([^/]+)$/);
    if (windowMatch) {
      const budgetYear = Number(windowMatch[1]);
      const monthName = decodeURIComponent(windowMatch[2]);
      store.monthlyWindows = Array.isArray(store.monthlyWindows) ? store.monthlyWindows.filter(Boolean) : [];
      let existing = store.monthlyWindows.find((window) => window?.budget_year === budgetYear && window?.month_name === monthName);
      if (existing) existing.status = data?.status || 'closed';
      else {
        existing = { budget_year: budgetYear, month_name: monthName, status: data?.status || 'closed' };
        store.monthlyWindows.push(existing);
      }
      saveStore(store);
      return makeResponse({
        message: 'Monthly savings window updated locally.',
        window: clone(existing),
      });
    }
    const memberMatch = path.match(/^\/members\/(\d+)$/);
    if (memberMatch) {
      const member = store.members.find((candidate) => candidate.id === Number(memberMatch[1]));
      if (!member) throw createError(404, 'Member was not found.');
      Object.assign(member, data);
      saveStore(store);
      return makeResponse(member);
    }
  }

  if (method === 'PATCH') {
    const memberApproveMatch = path.match(/^\/members\/(\d+)\/approve$/);
    if (memberApproveMatch) {
      const member = store.members.find((candidate) => candidate.id === Number(memberApproveMatch[1]));
      if (!member) throw createError(404, 'Member was not found.');
      member.status = data?.status || 'active';
      member.rejection_reason = data?.rejection_reason || '';
      saveStore(store);
      return makeResponse({ message: `Member status updated to ${member.status}.` });
    }
    const savingPlanMatch = path.match(/^\/savings\/(\d+)\/saving-plan$/);
    if (savingPlanMatch) {
      const member = requireMemberAccess(store, savingPlanMatch[1]);
      const requestUser = currentUser(store);
      const accountType = normalizeAccountType(data?.account_type || 'regular_saving');
      const amount = Number(data?.monthly_regular_saving);
      const referenceNo = String(data?.reference_no || '').trim();
      if (member.status !== 'active') throw createError(400, 'Only active members can start a saving plan.');
      if (!['regular_saving', 'non_regular_saving'].includes(accountType)) {
        throw createError(400, 'Invalid saving type.');
      }
      const minimumMonthlySaving = Number(settingValue(store, 'min_monthly_saving'));
      if (
        !Number.isFinite(amount) ||
        amount < 0 ||
        (amount > 0 && amount < minimumMonthlySaving)
      ) {
        throw createError(400, `Monthly saving plan must be 0 or at least ${minimumMonthlySaving} ETB.`);
      }
      if (
        (accountType === 'regular_saving' && settingValue(store, 'enable_regular_saving') !== '1') ||
        (accountType === 'non_regular_saving' && settingValue(store, 'enable_non_regular_saving') !== '1')
      ) {
        throw createError(400, 'This savings type is disabled in system settings.');
      }
      if (requestUser?.role !== 'member' && accountType === 'regular_saving' && !isMonthlyWindowOpen(store, data)) {
        throw createError(400, 'The selected monthly savings window is closed.');
      }
      if (referenceNo.length > 200) {
        throw createError(400, 'Bank or payroll reference must be 200 characters or fewer.');
      }
      if (requestUser?.role === 'member') {
        if (amount > 0 && (Number(member.share_count || 0) <= 0 || Number(member.share_balance || 0) <= 0)) {
          throw createError(400, 'Please purchase your initial share(s) first before starting savings.');
        }
        const request = {
          id: nextId(store, 'transactionRequest'),
          member_id: member.id,
          request_type: 'saving_plan',
          account_type: accountType,
          tx_type: 'deposit',
          amount,
          monthly_regular_saving: amount,
          interest_preference: data?.interest_preference || 'conventional',
          payment_method: 'bank_transfer',
          payroll_period: accountType === 'regular_saving'
            ? `${data.month_name}/${data.budget_year}`
            : '',
          month_name: data?.month_name || '',
          budget_year: Number(data?.budget_year || 0),
          reference_no: referenceNo,
          remarks: 'Regular saving payroll deduction change request',
          requested_by: requestUser.id,
          requested_by_name: requestUser.full_name,
          member_name: member.full_name,
          member_code: member.member_code,
          status: 'pending',
          created_at: now(),
        };
        store.transactionRequests.unshift(request);
        addAuditLog(store, 'saving_plan_request', `${member.member_code}: ${amount} ETB (${accountType})`);
        saveStore(store);
        return makeResponse({
          status: 'pending',
          status_label: 'Pending Chairperson Approval',
          request_id: request.id,
          amount,
          reference_no: referenceNo,
          message: `Monthly ${accountType.replace(/_/g, ' ')} payroll deduction change to ${amount} ETB submitted for Chairperson approval.`,
        }, 202);
      }
      if (requestUser?.role !== 'accountant') {
        throw createError(403, 'Only members and accountants can update a saving plan.');
      }
      member.monthly_regular_saving = amount;
      member.monthly_saving_type = accountType;
      member.interest_preference = data?.interest_preference || 'conventional';
      let voucher = null;
      if (amount > 0) {
        const transaction = appendPassbookEntry(
          store,
          member,
          {
            tx_type: 'deposit',
            account_type: accountType,
            payment_method: 'system',
            reference_no: referenceNo,
            payroll_period: accountType === 'regular_saving' ? `${data.month_name}/${data.budget_year}` : '',
            remarks: 'Monthly saving plan contribution',
          },
          amount,
          accountType,
          'Monthly saving plan contribution'
        );
        voucher = issueOfflineVoucher(store, {
          member,
          transaction,
          account_type: accountType,
          tx_type: 'deposit',
          amount,
          description: 'Monthly saving plan contribution',
          bank_reference: referenceNo,
        });
      }
      saveStore(store);
      return makeResponse({
        message: amount > 0
          ? `Monthly saving plan updated and ${amount} ETB posted locally.`
          : 'Monthly saving plan stopped; no deposit was recorded.',
        monthly_regular_saving: amount,
        monthly_saving_type: accountType,
        interest_preference: member.interest_preference,
        vouchers: voucher ? [voucher] : [],
      });
    }
    const findingMatch = path.match(/^\/audit-findings\/(\d+)\/resolve$/);
    if (findingMatch) {
      const finding = store.findings.find((candidate) => candidate.id === Number(findingMatch[1]));
      if (!finding) throw createError(404, 'Audit finding was not found.');
      finding.status = 'resolved';
      finding.resolved_at = now();
      saveStore(store);
      return makeResponse({ message: 'Audit finding resolved locally.' });
    }
    const userMatch = path.match(/^\/users\/(\d+)\/(status|role|reset-password)$/);
    if (userMatch) {
      const target = store.users.find((candidate) => candidate.id === Number(userMatch[1]));
      if (!target) throw createError(404, 'User was not found.');
      if (userMatch[2] === 'status') target.is_active = data?.is_active ? 1 : 0;
      if (userMatch[2] === 'role') target.role = data?.role || target.role;
      if (userMatch[2] === 'reset-password') store.passwords[target.username] = String(data?.newPassword || 'demo123');
      saveStore(store);
      return makeResponse({ message: `User ${userMatch[2]} updated locally.` });
    }
    const loanMatch = path.match(/^\/loans\/(\d+)\/(committee-review|chairperson-decision|disburse|followup)$/);
    if (loanMatch) {
      const loan = store.loans.find((candidate) => candidate.id === Number(loanMatch[1]));
      if (!loan) throw createError(404, 'Loan was not found.');
      const action = loanMatch[2];
      if (action === 'committee-review') {
        loan.committee_note = data?.committee_note || data?.note || '';
        loan.status = data?.decision === 'reject' ? 'rejected' : 'committee_reviewed';
      } else if (action === 'chairperson-decision') {
        loan.chairperson_note = data?.chairperson_note || data?.note || '';
        loan.status = data?.decision === 'reject' ? 'rejected' : 'approved';
        loan.approved_amount = Number(data?.approved_amount || loan.requested_amount || 0);
        loan.remaining_balance = loan.approved_amount;
      } else if (action === 'disburse') {
        loan.status = 'disbursed';
        loan.disbursement_ref = data?.disbursement_ref || '';
        loan.remaining_balance = Number(loan.approved_amount || loan.requested_amount || 0);
      } else {
        loan.followup_note = data?.followup_note || '';
      }
      saveStore(store);
      return makeResponse({ message: `Loan ${action.replace(/-/g, ' ')} saved locally.` });
    }
  }

  throw createError(404, `No offline demo handler is configured for ${method} ${path}.`);
}

const api = {
  get: async (url, config = {}) => {
    const response = getRequestData('GET', url, undefined, config);
    if (config.responseType === 'blob') {
      const content = typeof response.data === 'string' ? response.data : JSON.stringify(response.data, null, 2);
      return makeResponse(new Blob([content], { type: 'application/json' }));
    }
    return response;
  },
  post: async (url, data, config = {}) => getRequestData('POST', url, data, config),
  put: async (url, data, config = {}) => getRequestData('PUT', url, data, config),
  patch: async (url, data, config = {}) => getRequestData('PATCH', url, data, config),
  delete: async (url, config = {}) => getRequestData('DELETE', url, undefined, config),
};

export default api;
