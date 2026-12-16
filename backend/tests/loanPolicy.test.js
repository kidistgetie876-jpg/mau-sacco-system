const test = require('node:test');
const assert = require('node:assert/strict');
const {
  calculateMaxEligibleLoanAmount,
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

test('repayment schedules use the configured annual interest and service charge rates', () => {
  const atTwelvePercent = generateLoanSchedule({
    principal: 12000,
    loanType: 'interest_15',
    annualInterestRate: 12,
    serviceChargeRate: 0,
    termMonths: 12,
    startDate: '2024-01-01',
  });
  const atTwentyFourPercent = generateLoanSchedule({
    principal: 12000,
    loanType: 'interest_15',
    annualInterestRate: 24,
    serviceChargeRate: 0,
    termMonths: 12,
    startDate: '2024-01-01',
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
  assert.equal(serviceChargeSchedule.totalPayable, 12360);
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