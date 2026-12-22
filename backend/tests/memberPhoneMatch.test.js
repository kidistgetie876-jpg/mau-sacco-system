const test = require('node:test');
const assert = require('node:assert/strict');
const { findApprovedMemberMatches } = require('../utils/memberPhoneMatch');

test('member phone matching normalizes local and country-code formats and approval status', () => {
  const members = [
    { id: 1, phone: '+251 912-345-678', status: 'APPROVED' },
    { id: 2, phone: '0912345678', status: ' Active ' },
    { id: 3, phone: '0912345678', status: 'pending' },
    { id: 4, phone: '0911111111', status: 'active' },
  ];

  assert.deepEqual(
    findApprovedMemberMatches(members, '251 912 345 678').map((member) => member.id),
    [1, 2]
  );
  assert.deepEqual(findApprovedMemberMatches(members, 'invalid'), []);
});
