const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const LEDGER_CATEGORIES = [
  'Seed / Establishment Capital',
  'Share Deduction',
  'Regular Saving Deposit',
  'Non-Regular Saving Deposit',
  'Saving Interest Paid',
  'Loan Disbursed',
  'Loan Repayment',
  'Regular Saving Withdrawal',
  'Non-Regular Saving Withdrawal',
  'Share Withdrawal',
  'Member Settlement',
  'Expense / Fee',
  'Monthly Payroll Deduction',
  'Other Income',
];

function normalizeLedgerTimestamp(value) {
  const timestamp = String(value || '').trim();
  if (!timestamp) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(timestamp)) return timestamp;
  return timestamp.replace(' ', 'T');
}

function roundMoney(value) {
  return Number(Number(value).toFixed(2));
}

function compareLedgerEntries(left, right) {
  const leftTime = Date.parse(left.transaction_at);
  const rightTime = Date.parse(right.transaction_at);
  if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) {
    return leftTime - rightTime;
  }
  if (Number.isFinite(leftTime) !== Number.isFinite(rightTime)) {
    return Number.isFinite(leftTime) ? -1 : 1;
  }
  return left.id.localeCompare(right.id);
}

function toActivityEntry(event) {
  const amount = Number(event.amount);
  if (!Number.isFinite(amount) || amount === 0 || !event.transaction_at) return null;

  const direction = event.direction === 'outflow' ? 'outflow' : 'inflow';
  const absoluteAmount = roundMoney(Math.abs(amount));
  const inflow = direction === 'inflow' ? absoluteAmount : 0;
  const outflow = direction === 'outflow' ? absoluteAmount : 0;

  return {
    id: String(event.id),
    transaction_at: normalizeLedgerTimestamp(event.transaction_at),
    category: event.category,
    transaction_type: direction,
    description: event.description || '',
    reference: event.reference || '',
    member_name: event.member_name || '',
    member_code: event.member_code || '',
    inflow,
    outflow,
    amount_delta: direction === 'inflow' ? absoluteAmount : -absoluteAmount,
    running_balance: 0,
  };
}

function buildSaccoLedgerResponse(events, filters = {}) {
  const allEntries = events
    .map(toActivityEntry)
    .filter(Boolean)
    .sort(compareLedgerEntries);
  let runningBalance = 0;
  for (const entry of allEntries) {
    runningBalance = roundMoney(runningBalance + entry.amount_delta);
    entry.running_balance = runningBalance;
  }

  const currentMonth = new Date().toISOString().slice(0, 7);
  const periods = new Set(allEntries.map((entry) => entry.transaction_at.slice(0, 7)));
  if (filters.month) periods.add(filters.month);
  const availablePeriods = [...periods]
    .sort((left, right) => right.localeCompare(left))
    .map((value) => {
      const [year, month] = value.split('-').map(Number);
      return {
        value,
        label: `${MONTH_NAMES[month - 1]} ${year}`,
      };
    });
  const search = String(filters.search || '').trim().toLowerCase();
  const filteredEntries = allEntries.filter((entry) => {
    const date = entry.transaction_at.slice(0, 10);
    if (filters.month && date.slice(0, 7) !== filters.month) return false;
    if (filters.from_date && date < filters.from_date) return false;
    if (filters.to_date && date > filters.to_date) return false;
    if (filters.category && entry.category !== filters.category) return false;
    if (search) {
      const searchableText = [
        entry.category,
        entry.description,
        entry.reference,
        entry.member_name,
        entry.member_code,
      ].join(' ').toLowerCase();
      if (!searchableText.includes(search)) return false;
    }
    return true;
  });
  const sum = (predicate, field) => roundMoney(
    filteredEntries.reduce((total, entry) => (
      predicate(entry) ? total + entry[field] : total
    ), 0)
  );
  const selectedPeriod = filters.month || (
    filters.from_date || filters.to_date
      ? `${filters.from_date || 'Beginning'} – ${filters.to_date || 'Current'}`
      : 'All periods'
  );

  return {
    filters: {
      month: filters.month || '',
      from_date: filters.from_date || '',
      to_date: filters.to_date || '',
      category: filters.category || '',
      search: filters.search || '',
    },
    available_periods: availablePeriods,
    categories: LEDGER_CATEGORIES,
    entries: filteredEntries,
    summary: {
      selected_period: selectedPeriod,
      current_period_inflow: sum(() => true, 'inflow'),
      total_outflow: sum(() => true, 'outflow'),
      interest_paid_out: sum((entry) => entry.category === 'Saving Interest Paid', 'outflow'),
      loans_disbursed: sum((entry) => entry.category === 'Loan Disbursed', 'outflow'),
      loans_repaid: sum((entry) => entry.category === 'Loan Repayment', 'inflow'),
      remaining_balance: allEntries.length
        ? allEntries[allEntries.length - 1].running_balance
        : 0,
      entry_count: filteredEntries.length,
      generated_for_month: filters.month || currentMonth,
    },
  };
}

module.exports = {
  buildSaccoLedgerResponse,
  LEDGER_CATEGORIES,
  normalizeLedgerTimestamp,
};
