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
