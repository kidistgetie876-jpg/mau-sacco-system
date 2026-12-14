const test = require('node:test');
const assert = require('node:assert/strict');
const {
  calculateSavingInterest,
  elapsedCalendarDaysBetween,
  getChairpersonSavingInterestPeriodState,
  getSavingInterestAccrualWindow,
  hasCompletedInterestMonth,
  parseSavingInterestPeriod,
} = require('../utils/savingInterest');

test('interest uses each member interval with a 360-day year and cent rounding', () => {
  assert.equal(calculateSavingInterest(10000, 7, 30), 58.33);
  assert.equal(calculateSavingInterest(10000, 7, 31), 60.28);
  assert.equal(calculateSavingInterest(10000, 3.6, 30), 30);
});

test('elapsed days are measured between member-specific dates across leap February', () => {
  assert.equal(elapsedCalendarDaysBetween('2024-02-27', '2024-03-01'), 3);
  assert.equal(elapsedCalendarDaysBetween('2024-02-29', '2024-02-29'), 0);
  assert.equal(elapsedCalendarDaysBetween('2024-03-02', '2024-03-01'), -1);
});

test('only members with at least 30 elapsed accrual days complete an interest month', () => {
  assert.equal(hasCompletedInterestMonth(29), false);
  assert.equal(hasCompletedInterestMonth(30), true);
  assert.equal(hasCompletedInterestMonth(31), true);
  assert.equal(hasCompletedInterestMonth(null), false);
  assert.equal(
    hasCompletedInterestMonth(elapsedCalendarDaysBetween('2026-10-02', '2026-10-31')),
    false
  );
  assert.equal(
    hasCompletedInterestMonth(elapsedCalendarDaysBetween('2026-10-01', '2026-10-31')),
    true
  );
});

test('invalid savings dates do not produce an accrual interval', () => {
  assert.equal(elapsedCalendarDaysBetween('2024-02-30', '2024-03-01'), null);
});

test('month and budget-year payroll period is normalized for duplicate guarding', () => {
  const period = parseSavingInterestPeriod('february/2024');
  assert.equal(period.label, 'February/2024');
  assert.equal(period.days, 29);
  assert.equal(period.startDate, '2024-02-01');
  assert.equal(period.endDate, '2024-02-29');
  assert.equal(period.key, parseSavingInterestPeriod('February/2024').key);
});

test('named, numeric, and year-first period formats normalize to one canonical label', () => {
  assert.equal(parseSavingInterestPeriod('09/2026').label, 'September/2026');
  assert.equal(parseSavingInterestPeriod('2026-9').label, 'September/2026');
  assert.equal(parseSavingInterestPeriod('13/2026'), null);
});

test('each member accrues from their own first saving date', () => {
  const targetPeriod = parseSavingInterestPeriod('October/2026');
  const earlySaver = getSavingInterestAccrualWindow({
    savingStartDate: '2026-10-01',
    savingPeriodValue: 'October/2026',
    targetPeriod,
    effectiveDate: '2026-11-01',
  });
  const laterSaver = getSavingInterestAccrualWindow({
    savingStartDate: '2026-10-25',
    savingPeriodValue: 'October/2026',
    targetPeriod,
    effectiveDate: '2026-11-01',
  });

  assert.equal(earlySaver.eligibleDays, 31);
  assert.equal(laterSaver.eligibleDays, 7);
});

test('authorized period start and member saving start bound the accrual start', () => {
  const targetPeriod = parseSavingInterestPeriod('October/2026');
  const earlySaver = getSavingInterestAccrualWindow({
    savingStartDate: '2026-01-15',
    savingPeriodValue: 'January/2026',
    periodStartDate: '2026-10-01',
    targetPeriod,
    effectiveDate: '2026-11-01',
  });
  const laterSaver = getSavingInterestAccrualWindow({
    savingStartDate: '2026-10-20',
    savingPeriodValue: 'October/2026',
    periodStartDate: '2026-10-01',
    targetPeriod,
    effectiveDate: '2026-11-01',
  });

  assert.equal(earlySaver.accrualStartDate, '2026-10-01');
  assert.equal(earlySaver.eligibleDays, 31);
  assert.equal(laterSaver.accrualStartDate, '2026-10-20');
  assert.equal(laterSaver.eligibleDays, 12);
});

test('last interest date anchors the next accrual and the same period cannot be credited twice', () => {
  const targetPeriod = parseSavingInterestPeriod('November/2026');
  const nextWindow = getSavingInterestAccrualWindow({
    savingStartDate: '2026-09-10',
    savingPeriodValue: 'September/2026',
    lastInterestDate: '2026-11-01',
    lastInterestPeriodValue: 'October/2026',
    targetPeriod,
    effectiveDate: '2026-12-01',
  });
  const duplicateWindow = getSavingInterestAccrualWindow({
    savingStartDate: '2026-09-10',
    savingPeriodValue: 'September/2026',
    lastInterestDate: '2026-12-08',
    lastInterestPeriodValue: 'November/2026',
    targetPeriod,
    effectiveDate: '2026-12-08',
  });

  assert.equal(nextWindow.accrualStartDate, '2026-11-01');
  assert.equal(nextWindow.eligibleDays, 30);
  assert.equal(duplicateWindow.reason, 'already_credited');
});

test('the later prior interest credit date sets the next accrual start', () => {
  const result = getSavingInterestAccrualWindow({
    savingStartDate: '2026-08-15',
    savingPeriodValue: 'August/2026',
    lastInterestDate: '2026-10-10',
    lastInterestPeriodValue: 'September/2026',
    targetPeriod: parseSavingInterestPeriod('October/2026'),
    effectiveDate: '2026-11-01',
  });

  assert.equal(result.accrualStartDate, '2026-10-10');
  assert.equal(result.eligibleDays, 22);
});

test('a prior credit date anchors the next accrual even when the new period starts later', () => {
  const result = getSavingInterestAccrualWindow({
    savingStartDate: '2026-08-15',
    savingPeriodValue: 'August/2026',
    lastInterestDate: '2026-10-10',
    lastInterestPeriodValue: 'September/2026',
    periodStartDate: '2026-10-15',
    targetPeriod: parseSavingInterestPeriod('October/2026'),
    effectiveDate: '2026-11-09',
  });

  assert.equal(result.accrualStartDate, '2026-10-10');
  assert.equal(result.eligibleDays, 30);
});

test('a saving deposit after the prior credit date moves the new accrual start forward', () => {
  const result = getSavingInterestAccrualWindow({
    savingStartDate: '2026-10-20',
    savingPeriodValue: 'October/2026',
    lastInterestDate: '2026-10-10',
    lastInterestPeriodValue: 'September/2026',
    periodStartDate: '2026-10-01',
    targetPeriod: parseSavingInterestPeriod('October/2026'),
    effectiveDate: '2026-11-19',
  });

  assert.equal(result.accrualStartDate, '2026-10-20');
  assert.equal(result.eligibleDays, 30);
});

test('a contribution after the selected payroll period is not eligible for that period', () => {
  const result = getSavingInterestAccrualWindow({
    savingStartDate: '2026-11-01',
    savingPeriodValue: 'November/2026',
    targetPeriod: parseSavingInterestPeriod('October/2026'),
    effectiveDate: '2026-12-08',
  });
  assert.equal(result.reason, 'saving_period_not_started');
});

test('Chairperson-open period controls active period instead of the current calendar month', () => {
  const result = getChairpersonSavingInterestPeriodState(
    [{ month_name: 'February', budget_year: 2031, status: 'open' }],
    [],
    [],
    new Date('2031-12-08T12:00:00.000Z')
  );

  assert.equal(result.activePeriod.label, 'February/2031');
  assert.equal(result.activePeriodDue, true);
  assert.deepEqual(result.unpaidPeriods.map((period) => period.label), ['February/2031']);
});

test('active interest period returns its explicit purpose and Chairperson reason metadata', () => {
  const result = getChairpersonSavingInterestPeriodState(
    [{
      month_name: 'October',
      budget_year: 2031,
      purpose: 'INTEREST',
      status: 'open',
      opened_by: 17,
      opened_by_name: 'Chairperson Name',
      opened_at: '2031-11-01 09:30:00',
      reason: 'Authorize monthly regular saving interest.',
    }],
    [],
    [],
    new Date('2031-12-08T12:00:00.000Z')
  );

  assert.equal(result.activePeriod.purpose, 'INTEREST');
  assert.equal(result.activePeriod.opened_by, 17);
  assert.equal(result.activePeriod.opened_by_name, 'Chairperson Name');
  assert.equal(result.activePeriod.reason, 'Authorize monthly regular saving interest.');
});

test('active interest period includes Chairperson-configured dates', () => {
  const result = getChairpersonSavingInterestPeriodState(
    [{
      month_name: 'October',
      budget_year: 2031,
      purpose: 'INTEREST',
      status: 'open',
      interest_start_date: '2031-10-05',
      interest_end_date: '2031-11-04',
      interest_credited_date: '2031-11-10',
    }],
    [],
    [],
    new Date('2031-12-08T12:00:00.000Z')
  );

  assert.equal(result.activePeriod.interest_start_date, '2031-10-05');
  assert.equal(result.activePeriod.interest_end_date, '2031-11-04');
  assert.equal(result.activePeriod.interest_credited_date, '2031-11-10');
  const days = elapsedCalendarDaysBetween(
    result.activePeriod.interest_start_date,
    result.activePeriod.interest_end_date
  );
  assert.equal(days, 30);
  assert.equal(calculateSavingInterest(10000, 7.2, days), 60);
});

test('interest authorization date aliases normalize to stable API fields', () => {
  const result = getChairpersonSavingInterestPeriodState(
    [{
      month_name: 'October',
      budget_year: 2031,
      purpose: 'INTEREST',
      status: 'open',
      authorized_start_date: '2031-10-05',
      end_date: '2031-11-04',
      credited_date: '2031-11-10',
    }],
    [],
    [],
    new Date('2031-12-08T12:00:00.000Z')
  );
  const activePeriod = result.activePeriod;

  assert.equal(activePeriod.interest_start_date, '2031-10-05');
  assert.equal(activePeriod.authorized_start_date, '2031-10-05');
  assert.equal(activePeriod.start_date, '2031-10-05');
  assert.equal(activePeriod.interest_end_date, '2031-11-04');
  assert.equal(activePeriod.end_date, '2031-11-04');
  assert.equal(activePeriod.interest_credited_date, '2031-11-10');
  assert.equal(activePeriod.credited_date, '2031-11-10');
});

test('a configured future period stays active but is not due to run', () => {
  const result = getChairpersonSavingInterestPeriodState(
    [{ month_name: 'March', budget_year: 2032, status: 'open' }],
    [],
    [],
    new Date('2032-02-10T12:00:00.000Z')
  );

  assert.equal(result.activePeriod.label, 'March/2032');
  assert.equal(result.activePeriodDue, false);
});

test('no Chairperson-open period yields no active period or unpaid months', () => {
  const result = getChairpersonSavingInterestPeriodState(
    [{ month_name: 'February', budget_year: 2031, status: 'closed' }],
    [],
    [],
    new Date('2031-12-08T12:00:00.000Z')
  );

  assert.equal(result.activePeriod, null);
  assert.deepEqual(result.unpaidPeriods, []);
});

test('duplicate configured periods remain visible but are not run again', () => {
  const result = getChairpersonSavingInterestPeriodState(
    [{ month_name: 'February', budget_year: 2031, status: 'open' }],
    ['February/2031'],
    ['February/2031'],
    new Date('2031-12-08T12:00:00.000Z')
  );

  assert.equal(result.activePeriod.label, 'February/2031');
  assert.equal(result.activePeriodProcessed, true);
  assert.deepEqual(result.unpaidPeriods, []);
});

test('multiple pre-existing open periods are reported as invalid configuration', () => {
  const result = getChairpersonSavingInterestPeriodState(
    [
      { month_name: 'February', budget_year: 2031, status: 'open' },
      { month_name: 'March', budget_year: 2031, status: 'open' },
    ],
    [],
    [],
    new Date('2031-12-08T12:00:00.000Z')
  );

  assert.equal(result.activePeriod, null);
  assert.match(result.configurationError, /Multiple INTEREST periods/);
});

test('numeric month fields and uppercase active status are recognized', () => {
  const result = getChairpersonSavingInterestPeriodState(
    [{ month: '7', year: 2026, status: 'ACTIVE' }],
    [],
    [],
    new Date('2026-12-08T12:00:00.000Z')
  );

  assert.equal(result.activePeriod.label, 'July/2026');
  assert.equal(result.configuredPeriods[0].status, 'open');
});
