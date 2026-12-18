const test = require('node:test');
const assert = require('node:assert/strict');
const {
  calculateMaxEligibleLoanAmount,
  calculateRemainingPrincipal,
  getCompletedMembershipMonths,
  generateLoanSchedule,
  getLoanSalaryInstallmentLimit,
  isLoanInstallmentWithinSalaryLimit,
} = require('../utils/loanCalculator');

test('eligible loan amount uses the configured multiplier and maximum cap', () => {
  assert.equal(calculateMaxEligibleLoanAmount(10000, 4, 50000), 40000);
  assert.equal(calculateMaxEligibleLoanAmount(20000, 4, 50000), 50000);
  assert.equal(calculateMaxEligibleLoanAmount(20000, 0, 50000), 0);
});

test('completed membership months use the latest completed calendar anniversary', () => {
  assert.equal(getCompletedMembershipMonths('2024-01-31', new Date('2024-02-27T00:00:00Z')), 0);
  assert.equal(getCompletedMembershipMonths('2024-01-31', new Date('2024-02-29T00:00:00Z')), 1);
  assert.equal(getCompletedMembershipMonths('invalid', new Date('2024-02-29T00:00:00Z')), null);
});

test('remaining principal uses only the supplied confirmed principal repayments', () => {
  assert.equal(
    calculateRemainingPrincipal(5000, [
      { principal_amount: 125.25 },
      { principal_amount: 74.75 },
    ]),
    4800
  );
  assert.equal(calculateRemainingPrincipal(5000, []), 5000);
  assert.equal(calculateRemainingPrincipal(100, [{ principal_amount: 120 }]), 0);
});

test('repayment schedules use the configured annual interest and service charge rates', () => {
  const atTwelvePercent = generateLoanSchedule({
    principal: 12000,
    loanType: 'interest_15',
    annualInterestRate: 12,
    serviceChargeRate: 0,
    termMonths: 12,
    shareCapital: 4000,
    regularSaving: 6000,
    startDate: '2024-01-01',
  });
  const atTwentyFourPercent = generateLoanSchedule({
    principal: 12000,
    loanType: 'interest_15',
    annualInterestRate: 24,
    serviceChargeRate: 0,
    termMonths: 12,
    shareCapital: 4000,
    regularSaving: 6000,
    startDate: '2024-01-01',
  });
  const atFifteenPercent = generateLoanSchedule({
    principal: 12000,
    loanType: 'interest_15',
    annualInterestRate: 15,
    serviceChargeRate: 0,
    termMonths: 1,
    shareCapital: 4000,
    regularSaving: 6000,
    startDate: '2024-01-31',
  });
  const serviceChargeSchedule = generateLoanSchedule({
    principal: 12000,
    loanType: 'interest_free_service_10',
    annualInterestRate: 0,
    serviceChargeRate: 3,
    termMonths: 12,
    startDate: '2024-01-01',
  });

  assert.ok(atTwentyFourPercent.schedule[0].interest_amount > atTwelvePercent.schedule[0].interest_amount);
  assert.equal(atFifteenPercent.schedule[0].interest_amount, 150);
  assert.equal(atFifteenPercent.schedule[0].days, 30);
  assert.equal(serviceChargeSchedule.totalPayable, 12360);
});

test('interest uses remaining principal and a fixed 30-day period for each installment', () => {
  const schedule = generateLoanSchedule({
    principal: 12000,
    loanType: 'interest_15',
    annualInterestRate: 12,
    serviceChargeRate: 0,
    termMonths: 12,
    shareCapital: 4000,
    regularSaving: 6000,
    startDate: '2024-01-31',
  });

  assert.equal(schedule.monthlyInstallment, 1065);
  assert.equal(schedule.schedule[0].days, 30);
  assert.equal(schedule.schedule[0].interest_amount, 120);
  assert.equal(schedule.schedule[1].days, 30);
  assert.equal(schedule.schedule[1].interest_amount, 110);
  assert.equal(schedule.schedule[0].combined_capital, undefined);
  assert.deepEqual(
    schedule.schedule.slice(0, 3).map((row) => row.due_date),
    ['2024-02-29', '2024-03-31', '2024-04-30']
  );
  for (const row of schedule.schedule) {
    assert.equal(row.days, 30);
    assert.equal(
      row.interest_amount,
      Number((row.beginning_balance * 0.12 * 30 / 360).toFixed(2))
    );
    assert.equal(
      row.total_payment,
      Number((row.principal_amount + row.interest_amount).toFixed(2))
    );
    assert.equal(
      row.ending_balance,
      Number(Math.max(0, row.beginning_balance - row.principal_amount).toFixed(2))
    );
  }
  assert.equal(schedule.schedule.at(-1).ending_balance, 0);
  assert.equal(
    Number(schedule.schedule.reduce((sum, row) => sum + row.principal_amount, 0).toFixed(2)),
    12000
  );
  assert.equal(
    Number(schedule.schedule.reduce((sum, row) => sum + row.total_payment, 0).toFixed(2)),
    schedule.totalPayable
  );
  assert.equal(
    schedule.schedule.at(-1).cumulative_interest,
    Number((schedule.totalPayable - 12000).toFixed(2))
  );
  assert.equal(
    schedule.maxMonthlyInstallment,
    Math.max(...schedule.schedule.map((row) => row.total_payment))
  );
});

test('service-charge installments allocate rounding differences to the final row', () => {
  const schedule = generateLoanSchedule({
    principal: 10000,
    loanType: 'interest_free_service_10',
    annualInterestRate: 0,
    serviceChargeRate: 3,
    termMonths: 7,
    startDate: '2024-01-15',
  });

  for (const row of schedule.schedule) {
    assert.equal(
      row.total_payment,
      Number((row.principal_amount + row.interest_amount).toFixed(2))
    );
    assert.equal(
      row.ending_balance,
      Number(Math.max(0, row.beginning_balance - row.principal_amount).toFixed(2))
    );
  }
  assert.equal(schedule.schedule.at(-1).ending_balance, 0);
  assert.equal(schedule.schedule.at(-1).cumulative_interest, 300);
  assert.equal(
    Number(schedule.schedule.reduce((sum, row) => sum + row.total_payment, 0).toFixed(2)),
    10300
  );
  assert.equal(schedule.totalPayable, 10300);
});

test('small service charges never produce a negative final installment fee', () => {
  const schedule = generateLoanSchedule({
    principal: 0.67,
    loanType: 'interest_free_service_10',
    annualInterestRate: 0,
    serviceChargeRate: 3,
    termMonths: 4,
    startDate: '2024-01-15',
  });

  assert.ok(schedule.schedule.every((row) => row.interest_amount >= 0));
  assert.equal(schedule.schedule.at(-1).cumulative_interest, 0.02);
  assert.equal(schedule.schedule.at(-1).ending_balance, 0);
  assert.equal(
    Number(schedule.schedule.reduce((sum, row) => sum + row.principal_amount, 0).toFixed(2)),
    0.67
  );
  assert.equal(schedule.totalPayable, 0.69);
});

test('loan installment capacity is one-third of monthly salary', () => {
  assert.equal(getLoanSalaryInstallmentLimit(30000, 100 / 3), 10000);
  assert.equal(getLoanSalaryInstallmentLimit(10000, 25), 2500);
});

test('invalid salary or policy percentage gives no borrowing capacity', () => {
  assert.equal(getLoanSalaryInstallmentLimit(0, 25), 0);
  assert.equal(getLoanSalaryInstallmentLimit(null, 25), 0);
  assert.equal(getLoanSalaryInstallmentLimit('invalid', 25), 0);
  assert.equal(getLoanSalaryInstallmentLimit(30000, 101), 0);
});

test('installment at the configured salary percentage is accepted but above it is rejected', () => {
  assert.equal(isLoanInstallmentWithinSalaryLimit(9000, 30000, 30), true);
  assert.equal(isLoanInstallmentWithinSalaryLimit(9000.01, 30000, 30), false);
  assert.equal(isLoanInstallmentWithinSalaryLimit(Number.NaN, 30000, 30), false);
});