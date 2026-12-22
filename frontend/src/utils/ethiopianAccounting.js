const LANGUAGE_STORAGE_KEY = 'mau_sacco_language';

function getLanguage(language) {
  if (language === 'am' || language === 'en') return language;
  if (typeof localStorage !== 'undefined' && localStorage.getItem(LANGUAGE_STORAGE_KEY) === 'am') {
    return 'am';
  }
  return 'en';
}

function parseGregorianDate(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : { date: value, dateOnly: false };
  }
  if (value == null || String(value).trim() === '') return null;

  const text = String(value).trim();
  const isoDate = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDate) {
    const [, yearText, monthText, dayText] = isoDate;
    const year = Number(yearText);
    const month = Number(monthText);
    const day = Number(dayText);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) return null;
    return { date, dateOnly: true };
  }

  const monthDayYear = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (monthDayYear) {
    const month = Number(monthDayYear[1]);
    const day = Number(monthDayYear[2]);
    const year = Number(monthDayYear[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      month < 1 || month > 12 || day < 1 ||
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) return null;
    return { date, dateOnly: true };
  }

  const naiveTimestamp = text.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?)$/);
  const timestamp = Date.parse(naiveTimestamp ? `${naiveTimestamp[1]}T${naiveTimestamp[2]}Z` : text);
  return Number.isFinite(timestamp)
    ? { date: new Date(timestamp), dateOnly: false }
    : null;
}

export function formatEthiopianDate(value, language, { style = 'numeric', includeTime = false } = {}) {
  const parsed = parseGregorianDate(value);
  if (!parsed) return '—';

  const currentLanguage = getLanguage(language);
  const locale = currentLanguage === 'am'
    ? 'am-ET-u-ca-ethiopic-nu-latn'
    : 'en-ET-u-ca-ethiopic-nu-latn';
  const timeZone = parsed.dateOnly ? 'UTC' : 'Africa/Addis_Ababa';
  const dateParts = new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: style === 'long' ? 'long' : '2-digit',
    year: 'numeric',
    timeZone,
  }).formatToParts(parsed.date);
  const day = dateParts.find((part) => part.type === 'day')?.value;
  const month = dateParts.find((part) => part.type === 'month')?.value;
  const year = dateParts.find((part) => part.type === 'year')?.value;
  const era = currentLanguage === 'am' ? 'ዓ.ም' : 'E.C.';
  const dateLabel = style === 'long'
    ? `${day} ${month} ${year} ${era}`
    : `${day}/${month}/${year} ${era}`;

  if (!includeTime || parsed.dateOnly) return dateLabel;
  const time = new Intl.DateTimeFormat(currentLanguage === 'am' ? 'am-ET' : 'en-ET', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Addis_Ababa',
  }).format(parsed.date);
  return `${dateLabel}, ${time}`;
}

export function formatEthiopianTimestamp(value, language) {
  return formatEthiopianDate(value, language, { style: 'long', includeTime: true });
}

export function formatEthiopianMonthYear(yearValue, monthValue, language) {
  const year = Number(yearValue);
  const month = Number(monthValue);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return '—';
  const currentLanguage = getLanguage(language);
  const locale = currentLanguage === 'am'
    ? 'am-ET-u-ca-ethiopic-nu-latn'
    : 'en-ET-u-ca-ethiopic-nu-latn';
  const parts = new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).formatToParts(new Date(Date.UTC(year, month - 1, 15)));
  const monthName = parts.find((part) => part.type === 'month')?.value;
  const calendarYear = parts.find((part) => part.type === 'year')?.value;
  return `${monthName} ${calendarYear} ${currentLanguage === 'am' ? 'ዓ.ም' : 'E.C.'}`;
}

export function formatCurrency(value, language, { minimumFractionDigits = 2, maximumFractionDigits = 2 } = {}) {
  if (value == null || value === '') return '—';
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '—';
  const currentLanguage = getLanguage(language);
  return `${formatAccountingNumber(amount, currentLanguage, { minimumFractionDigits, maximumFractionDigits })} ${getCurrencyUnit(currentLanguage)}`;
}

export function formatAccountingNumber(value, language, {
  minimumFractionDigits = 0,
  maximumFractionDigits = 2,
} = {}) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '—';
  const currentLanguage = getLanguage(language);
  return new Intl.NumberFormat(currentLanguage === 'am' ? 'am-ET-u-nu-latn' : 'en-ET', {
    minimumFractionDigits,
    maximumFractionDigits,
  }).format(amount);
}

export function getCurrencyUnit(language) {
  return getLanguage(language) === 'am' ? 'ብር' : 'ETB';
}

export function sortNewestFirst(rows, dateKey) {
  return [...(Array.isArray(rows) ? rows : [])].sort((left, right) => {
    const leftDate = parseGregorianDate(left?.[dateKey])?.date.getTime() ?? Number.NaN;
    const rightDate = parseGregorianDate(right?.[dateKey])?.date.getTime() ?? Number.NaN;
    const leftValid = Number.isFinite(leftDate);
    const rightValid = Number.isFinite(rightDate);

    if (leftValid && rightValid && leftDate !== rightDate) return rightDate - leftDate;
    if (leftValid !== rightValid) return leftValid ? -1 : 1;

    const idDifference = Number(right?.id) - Number(left?.id);
    return Number.isFinite(idDifference) ? idDifference : 0;
  });
}