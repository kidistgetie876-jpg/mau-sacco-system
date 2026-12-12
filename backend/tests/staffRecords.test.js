const test = require('node:test');
const assert = require('node:assert/strict');
const XLSX = require('xlsx');
const {
  STAFF_COLUMNS,
  formatExcelDate,
  normalizeEmployeeId,
  normalizeFullName,
  normalizeGender,
  normalizePhone,
  validateStaffRecord,
} = require('../utils/staffRecords');
const {
  decodeStaffWorkbook,
  decodeStaffWorkbookBuffer,
} = require('../utils/staffWorkbook');

const validStaffRecord = {
  employee_id: 'EMP-001',
  full_name: '  Aster   Kebede ',
  gender: 'female',
  phone_number: 912345678,
  field_of_study: 'Accounting',
  qualification_level: 'MA',
  staff_type: 'Permanent',
  status: 'Active',
  nationality: 'Ethiopian',
  joining_date: '2024-01-01',
  monthly_salary: '12500.50',
};

test('staff records normalize contact, gender, name, and salary values', () => {
  const result = validateStaffRecord(validStaffRecord);
  assert.deepEqual(result.errors, []);
  assert.equal(result.record.full_name, 'Aster   Kebede');
  assert.equal(result.record.gender, 'Female');
  assert.equal(result.record.phone_number, '0912345678');
  assert.equal(result.record.monthly_salary, 12500.5);
  assert.equal(normalizePhone('+251 912 345 678'), normalizePhone('0912345678'));
  assert.equal(normalizePhone('251912345678'), normalizePhone('0912345678'));
  assert.equal(normalizePhone('0987654321'), '0987654321');
  assert.equal(normalizePhone('0901234567'), '0901234567');
  assert.equal(normalizePhone('0712345678'), '0712345678');
  assert.equal(normalizePhone('+251-98-765-4321'), '0987654321');
  assert.equal(normalizePhone('251 90 123 4567'), '0901234567');
  assert.equal(normalizePhone('(251) 98.765/4321'), '0987654321');
  assert.equal(normalizePhone('1234567890'), null);
  assert.equal(normalizeEmployeeId(' EMP-001 '), 'emp-001');
  assert.equal(normalizeFullName('Aster Kebede'), normalizeFullName('  ASTER   KEBEDE '));
  assert.equal(normalizeFullName('Aster Kebede'), normalizeFullName('ASTER KEBEDE'));
  assert.equal(normalizeGender(' m '), 'male');
  assert.equal(normalizeGender('FEMALE'), 'female');
  assert.equal(normalizeGender('unknown'), null);
});

test('staff records accept abbreviated gender values and store canonical values', () => {
  const male = validateStaffRecord({ ...validStaffRecord, gender: ' M ' });
  const female = validateStaffRecord({ ...validStaffRecord, gender: 'f' });
  assert.deepEqual(male.errors, []);
  assert.deepEqual(female.errors, []);
  assert.equal(male.record.gender, 'Male');
  assert.equal(female.record.gender, 'Female');
});

test('staff records default status to Active when uploads omit the column', () => {
  const { status, ...recordWithoutStatus } = validStaffRecord;
  const result = validateStaffRecord(recordWithoutStatus);
  assert.deepEqual(result.errors, []);
  assert.equal(result.record.status, 'Active');
  assert.equal(STAFF_COLUMNS.includes('status'), false);
});

test('staff validation reports missing and invalid required eligibility fields', () => {
  const result = validateStaffRecord({
    ...validStaffRecord,
    phone_number: '123',
    monthly_salary: '-1',
    joining_date: '2024-02-30',
    status: '',
  });
  assert.equal(result.record.status, 'Active');
  assert.ok(result.errors.some((error) => error.startsWith('phone_number')));
  assert.ok(result.errors.some((error) => error.startsWith('monthly_salary')));
  assert.ok(result.errors.some((error) => error.startsWith('joining_date')));
});

test('Excel serial and 1904-system dates normalize to calendar dates', () => {
  assert.equal(formatExcelDate(45292), '2024-01-01');
  assert.equal(formatExcelDate(43830, true), '2024-01-01');
});

test('CSV staff uploads parse required fields and normalize workbook dates', () => {
  const csv = [
    STAFF_COLUMNS.join(','),
    'EMP-001,"Aster Kebede",Female,0912345678,Accounting,MA,Permanent,Ethiopian,2024-01-01,12500',
  ].join('\n');
  const rows = decodeStaffWorkbook('staff.csv', Buffer.from(csv).toString('base64'));
  const multipartFileRows = decodeStaffWorkbookBuffer('staff.csv', Buffer.from(csv));
  assert.equal(rows.length, 1);
  assert.equal(multipartFileRows.length, 1);
  assert.equal(rows[0].rowNumber, 2);
  assert.equal(validateStaffRecord(rows[0].record).record.phone_number, '0912345678');
});

test('Excel staff uploads parse rows and reject missing required columns', () => {
  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.aoa_to_sheet([
    STAFF_COLUMNS,
    ['EMP-001', 'Aster Kebede', 'Female', 912345678, 'Accounting', 'MA', 'Permanent', 'Ethiopian', 45292, 12500],
  ]);
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Staff');
  const fileData = XLSX.write(workbook, { type: 'base64', bookType: 'xlsx' });
  const rows = decodeStaffWorkbook('staff.xlsx', fileData);
  assert.equal(rows[0].record.joining_date, '2024-01-01');
  assert.equal(rows[0].record.phone_number, 912345678);
  assert.equal(validateStaffRecord(rows[0].record).record.status, 'Active');
  assert.throws(
    () => decodeStaffWorkbook('staff.csv', Buffer.from('employee_id,full_name\n').toString('base64')),
    /Missing required columns/
  );
});
