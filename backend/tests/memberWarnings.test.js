const test = require('node:test');
const assert = require('node:assert/strict');
const {
  getMemberWarningTransition,
} = require('../utils/memberWarnings');

test('warning transitions keep the first two warnings active and dismiss on the third', () => {
  assert.deepEqual(getMemberWarningTransition(0, 0), { warningNumber: 1, status: 'active' });
  assert.deepEqual(getMemberWarningTransition(1, 1), { warningNumber: 2, status: 'active' });
  assert.deepEqual(getMemberWarningTransition(2, 2), { warningNumber: 3, status: 'dismissed' });
});

test('warning history prevents duplicate warnings after the third strike', () => {
  assert.equal(getMemberWarningTransition(2, 3), null);
  assert.equal(getMemberWarningTransition(3, 2), null);
});
