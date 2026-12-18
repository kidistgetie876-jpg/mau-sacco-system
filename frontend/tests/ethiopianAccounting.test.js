import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCurrency,
  formatEthiopianDate,
  formatEthiopianTimestamp,
  sortNewestFirst,
} from '../src/utils/ethiopianAccounting.js';

test('formats Gregorian dates using Ethiopian calendar months', () => {
  assert.equal(formatEthiopianDate('2026-12-18', 'am', { style: 'long' }), '09 ታኅሣሥ 2019 ዓ.ም');
  assert.equal(formatEthiopianDate('2027-01-15', 'am', { style: 'long' }), '07 ጥር 2019 ዓ.ም');
  assert.equal(formatEthiopianDate('2027-02-15', 'am', { style: 'long' }), '08 የካቲት 2019 ዓ.ም');
  assert.match(formatEthiopianDate('2026-12-18', 'en'), /^\d{2}\/\d{2}\/2019 E\.C\.$/);
});

test('interprets SQLite timestamps as UTC and displays them in Addis Ababa time', () => {
  assert.equal(formatEthiopianTimestamp('2026-12-18 00:00:00', 'en'), '09 Tahsas 2019 E.C., 03:00 AM');
});

test('formats currency by selected language and sorts real dates newest-first', () => {
  assert.equal(formatCurrency(1234.5, 'am'), '1,234.50 ብር');
  assert.equal(formatCurrency(1234.5, 'en'), '1,234.50 ETB');
  assert.deepEqual(
    sortNewestFirst([
      { id: 1, date: '1/1/2026' },
      { id: 2, date: '6/1/2026' },
      { id: 3, date: '2026-06-01T10:00:00Z' },
      { id: 4, date: '2026-06-01T10:00:00Z' },
    ], 'date').map((row) => row.id),
    [4, 3, 2, 1]
  );
});