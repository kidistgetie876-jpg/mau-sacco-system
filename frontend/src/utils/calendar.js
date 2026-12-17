export const CALENDAR_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function getCurrentCalendarPeriod(date = new Date()) {
  return {
    month_name: CALENDAR_MONTHS[date.getMonth()],
    budget_year: date.getFullYear(),
  };
}

export function formatPayrollPeriod(payrollPeriod, effectiveDate, translate = (value) => value) {
  let period = String(payrollPeriod || '').trim();
  if (!period) {
    const dateMatch = /^(\d{4})-(\d{2})-\d{2}$/.exec(String(effectiveDate || ''));
    const monthIndex = dateMatch ? Number(dateMatch[2]) - 1 : -1;
    if (monthIndex >= 0 && monthIndex < CALENDAR_MONTHS.length) {
      period = `${CALENDAR_MONTHS[monthIndex]}/${dateMatch[1]}`;
    }
  }

  const periodMatch = /^([a-z]+)\s*\/\s*(\d{4})$/i.exec(period);
  if (!periodMatch) return period || '—';
  const monthName = CALENDAR_MONTHS.find(
    (month) => month.toLowerCase() === periodMatch[1].toLowerCase()
  );
  return monthName
    ? `${translate(monthName)}/${periodMatch[2]}`
    : period;
}
