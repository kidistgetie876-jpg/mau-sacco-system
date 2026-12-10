const CALENDAR_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function parseSavingInterestPeriod(value) {
  const periodValue = String(value || '').trim();
  let match = periodValue.match(/^([a-z]+|\d{1,2})\s*[/.-]\s*(\d{4})$/i);
  if (!match) {
    const yearFirstMatch = periodValue.match(/^(\d{4})\s*[-/.]\s*(\d{1,2})$/);
    if (yearFirstMatch) match = [yearFirstMatch[0], yearFirstMatch[2], yearFirstMatch[1]];
  }
  if (!match) return null;

  const monthToken = match[1];
  const numericMonth = /^\d{1,2}$/.test(monthToken) ? Number(monthToken) : null;
  const monthIndex = numericMonth === null
    ? CALENDAR_MONTHS.findIndex((month) => month.toLowerCase() === monthToken.toLowerCase())
    : numericMonth - 1;
  const year = Number(match[2]);
  if (monthIndex < 0 || monthIndex >= CALENDAR_MONTHS.length || year < 1000) return null;

  const start = new Date(Date.UTC(year, monthIndex, 1));
  const nextStart = new Date(Date.UTC(year, monthIndex + 1, 1));
  return {
    label: `${CALENDAR_MONTHS[monthIndex]}/${year}`,
    month_name: CALENDAR_MONTHS[monthIndex],
    budget_year: year,
    key: year * 12 + monthIndex,
    days: (nextStart.getTime() - start.getTime()) / 86400000,
    startDate: start.toISOString().slice(0, 10),
    nextStartDate: nextStart.toISOString().slice(0, 10),
    dueAt: nextStart.getTime(),
  };
}

function parseSavingInterestPeriodFromDate(value) {
  const timestamp = parseCalendarDate(value);
  if (timestamp === null) return null;
  const date = new Date(timestamp);
  return parseSavingInterestPeriod(
    `${CALENDAR_MONTHS[date.getUTCMonth()]}/${date.getUTCFullYear()}`
  );
}

function getChairpersonSavingInterestPeriodState(
  configuredPeriodRows,
  processedPeriodValues,
  creditedPeriodValues,
  now = new Date()
) {
  const normalizePeriods = (values) => values
    .map(parseSavingInterestPeriod)
    .filter(Boolean)
    .sort((a, b) => a.key - b.key)
    .filter((period, index, periods) => index === 0 || periods[index - 1].key !== period.key);
  const processedPeriods = normalizePeriods(processedPeriodValues);
  const creditedPeriods = normalizePeriods(creditedPeriodValues);
  const processedKeys = new Set(processedPeriods.map((period) => period.key));
  const creditedKeys = new Set(creditedPeriods.map((period) => period.key));
  const configuredPeriods = configuredPeriodRows
    .map((row) => {
      const monthValue = row.month_name ?? row.month ?? row.target_month;
      const yearValue = row.budget_year ?? row.year;
      const period = parseSavingInterestPeriod(`${monthValue}/${yearValue}`);
      if (!period) return null;
      const statusValue = String(row.status || '').trim().toLowerCase();
      const isOpen = ['open', 'active'].includes(statusValue) ||
        row.is_active === true ||
        row.is_active === 1;
      return {
        label: period.label,
        key: period.key,
        month_name: period.month_name,
        budget_year: period.budget_year,
        purpose: row.purpose || 'INTEREST',
        opened_by: row.opened_by ?? null,
        opened_by_name: row.opened_by_name ?? null,
        opened_at: row.opened_at ?? null,
        reason: row.reason ?? row.description ?? null,
        status: isOpen ? 'open' : 'closed',
        active: isOpen,
        processed: processedKeys.has(period.key),
        credited: creditedKeys.has(period.key),
        startDate: period.startDate,
        nextStartDate: period.nextStartDate,
        dueAt: period.dueAt,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.key - b.key);
  const openPeriods = configuredPeriods.filter((period) => period.status === 'open');
  const configurationError = openPeriods.length > 1
    ? 'Multiple INTEREST periods are open. Close all but one.'
    : null;
  const activePeriod = openPeriods.length === 1 ? openPeriods[0] : null;
  const activePeriodProcessed = Boolean(activePeriod && processedKeys.has(activePeriod.key));
  const activePeriodDue = Boolean(
    activePeriod && activePeriod.dueAt <= now.getTime()
  );
  const unpaidPeriods = activePeriod && !activePeriodProcessed
    ? [activePeriod]
    : [];
  const toResponsePeriod = ({
    label,
    month_name,
    budget_year,
    purpose,
    opened_by,
    opened_by_name,
    opened_at,
    reason,
    status,
    active,
    processed,
    credited,
  }) => ({
    label,
    month_name,
    budget_year,
    purpose,
    opened_by,
    opened_by_name,
    opened_at,
    reason,
    status,
    active,
    processed,
    credited,
  });

  return {
    configuredPeriods: configuredPeriods.map(toResponsePeriod),
    activePeriod: activePeriod ? toResponsePeriod(activePeriod) : null,
    activePeriodProcessed,
    activePeriodDue,
    configurationError,
    unpaidPeriods: unpaidPeriods.map(toResponsePeriod),
    processedPeriods: processedPeriods.map((period) => period.label),
    creditedPeriods: creditedPeriods.map((period) => period.label),
  };
}

function roundMoney(value) {
  return Number(Number(value).toFixed(2));
}

function parseCalendarDate(value) {
  const date = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

  const [year, month, day] = date.split('-').map(Number);
  const timestamp = Date.UTC(year, month - 1, day);
  return new Date(timestamp).toISOString().slice(0, 10) === date
    ? timestamp
    : null;
}

function elapsedCalendarDaysBetween(startValue, endValue) {
  const start = parseCalendarDate(startValue);
  const end = parseCalendarDate(endValue);
  if (start === null || end === null) return null;
  return Math.floor((end - start) / 86400000);
}

function getSavingInterestAccrualWindow({
  savingStartDate,
  savingPeriodValue,
  lastInterestDate,
  lastInterestPeriodValue,
  targetPeriod,
  effectiveDate,
}) {
  const startDate = String(savingStartDate || '').slice(0, 10);
  if (elapsedCalendarDaysBetween(startDate, startDate) === null) {
    return { reason: 'invalid_saving_start_date' };
  }

  const savingPeriod = savingPeriodValue
    ? parseSavingInterestPeriod(savingPeriodValue)
    : null;
  if (savingPeriodValue && !savingPeriod) {
    return { reason: 'invalid_saving_period' };
  }
  if (
    startDate >= targetPeriod.nextStartDate ||
    (savingPeriod && savingPeriod.key > targetPeriod.key)
  ) {
    return { reason: 'saving_period_not_started' };
  }

  let accrualStartDate = startDate;
  if (lastInterestDate) {
    const lastDate = String(lastInterestDate).slice(0, 10);
    if (elapsedCalendarDaysBetween(lastDate, lastDate) === null) {
      return { reason: 'invalid_last_credit_date' };
    }

    const lastInterestPeriod = lastInterestPeriodValue
      ? parseSavingInterestPeriod(lastInterestPeriodValue)
      : null;
    if (lastInterestPeriodValue && !lastInterestPeriod) {
      return { reason: 'invalid_last_credit_date' };
    }
    if (lastInterestPeriod && lastInterestPeriod.key >= targetPeriod.key) {
      return {
        reason: lastInterestPeriod.key === targetPeriod.key
          ? 'already_credited'
          : 'out_of_order_period',
      };
    }
    if (
      !lastInterestPeriod &&
      lastDate >= targetPeriod.startDate &&
      lastDate < targetPeriod.nextStartDate
    ) {
      return { reason: 'already_credited' };
    }
    if (!lastInterestPeriod && lastDate >= targetPeriod.nextStartDate) {
      return { reason: 'out_of_order_period' };
    }

    const lastAccruedThroughDate = lastInterestPeriod
      ? lastInterestPeriod.nextStartDate
      : lastDate;
    if (lastAccruedThroughDate > accrualStartDate) {
      accrualStartDate = lastAccruedThroughDate;
    }
  }

  const eligibleDays = elapsedCalendarDaysBetween(accrualStartDate, effectiveDate);
  if (eligibleDays === null) return { reason: 'invalid_last_credit_date' };
  if (eligibleDays <= 0) return { reason: 'days_not_elapsed' };
  return { accrualStartDate, eligibleDays };
}

function calculateSavingInterest(balance, annualRatePercent, days) {
  return roundMoney((balance * (annualRatePercent / 100) * days) / 360);
}

module.exports = {
  calculateSavingInterest,
  elapsedCalendarDaysBetween,
  getChairpersonSavingInterestPeriodState,
  getSavingInterestAccrualWindow,
  parseSavingInterestPeriodFromDate,
  parseSavingInterestPeriod,
  roundMoney,
};
