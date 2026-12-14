const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSaccoLedgerResponse } = require('../utils/saccoLedger');

test('activity book preserves chronological running balance and selected-period totals', () => {
  const result = buildSaccoLedgerResponse([
    {
      id: 'seed:1',
      transaction_at: '2026-01-03 09:00:00',
      category: 'Seed / Establishment Capital',
      direction: 'inflow',
      amount: 1000,
    },
    {
      id: 'saving:1',
      transaction_at: '2026-02-01',
      category: 'Regular Saving Deposit',
      direction: 'inflow',
      amount: 200,
    },
    {
      id: 'interest:1',
      transaction_at: '2026-02-02T10:00:00',
      category: 'Saving Interest Paid',
      direction: 'outflow',
      amount: 5,
    },
    {
      id: 'loan:1',
      transaction_at: '2026-02-03T10:00:00',
      category: 'Loan Disbursed',
      direction: 'outflow',
      amount: 100,
    },
    {
      id: 'repayment:1',
      transaction_at: '2026-02-04T10:00:00',
      category: 'Loan Repayment',
      direction: 'inflow',
      amount: 30,
    },
  ], { month: '2026-02' });

  assert.deepEqual(result.entries.map((entry) => entry.running_balance), [1200, 1195, 1095, 1125]);
  assert.equal(result.entries[0].transaction_at, '2026-02-01');
  assert.equal(result.summary.current_period_inflow, 230);
  assert.equal(result.summary.interest_paid_out, 5);
  assert.equal(result.summary.loans_disbursed, 100);
  assert.equal(result.summary.loans_repaid, 30);
  assert.equal(result.summary.remaining_balance, 1125);
});

test('category and search filters do not reset the all-time running balance', () => {
  const result = buildSaccoLedgerResponse([
    {
      id: 'opening:1',
      transaction_at: '2026-01-01T10:00:00',
      category: 'Seed / Establishment Capital',
      direction: 'inflow',
      amount: 500,
    },
    {
      id: 'share:1',
      transaction_at: '2026-01-02T10:00:00',
      category: 'Share Deduction',
      direction: 'inflow',
      amount: 50,
      description: 'Payroll share deduction',
      member_code: 'MAU-0005',
    },
  ], { category: 'Share Deduction', search: 'mau-0005' });

  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].running_balance, 550);
  assert.equal(result.summary.remaining_balance, 550);
});
