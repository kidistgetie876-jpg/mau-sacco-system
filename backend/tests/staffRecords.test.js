const test = require('node:test');
const assert = require('node:assert/strict');
const XLSX = require('xlsx');
const {
  STAFF_COLUMNS,
  formatExcelDate,
  getStaffRecordMismatches,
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
const { validateTextField, validateTextFields } = require('../utils/textValidation');

const validStaffRecord = {
  employee_id: 'EMP-001',
  full_name: '  Aster   Kebede ',
  gender: 'female',
  phone_number: 912345678,
  department: 'Accounting',
  qualification_level: 'MA',
  job_title: 'Accountant',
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
  assert.equal(result.record.department, 'Accounting');
  assert.equal(result.record.job_title, 'Accountant');
  assert.equal(result.record.field_of_study, 'Accounting');
  assert.equal(result.record.staff_type, 'Accountant');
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

test('staff application verification compares official fields case-insensitively and salary exactly', () => {
  const officialRecord = {
    full_name: 'Aster Kebede',
    gender: 'Female',
    phone_number: '0912345678',
    monthly_salary: 12500.5,
    job_title: 'Accountant',
    department: 'Finance',
  };
  assert.deepEqual(getStaffRecordMismatches(officialRecord, {
    fullName: ' aSTER   kEBEDE ',
    gender: 'female',
    phone: '+251912345678',
    monthlySalary: '12500.5',
    jobTitle: ' ACCOUNTANT ',
    department: ' finance ',
  }), []);
  assert.deepEqual(getStaffRecordMismatches(officialRecord, {
    fullName: 'Different Person',
    gender: 'Male',
    phone: '0911111111',
    monthlySalary: 12500.5001,
    jobTitle: 'Manager',
    department: 'Operations',
  }), [
    'Full Name',
    'Gender',
    'Phone Number',
    'Monthly Salary',
    'Job Title / Position',
    'Department',
  ]);
});

test('membership text validation accepts Amharic and ordinary whitespace', () => {
  assert.equal(validateTextField('  ማህበር ሰራተኛ\t', 'Full Name'), null);
  assert.equal(validateTextField('Name\u00a0With\u2009Spacing', 'Full Name'), null);
});

test('membership text validation counts Unicode characters and reports the field', () => {
  assert.equal(validateTextField('😀'.repeat(200), 'Beneficiary Name'), null);
  assert.equal(
    validateTextFields([['Full Name', 'Abebe'], ['Department', 'x'.repeat(201)]]),
    'Department must be 200 characters or fewer.'
  );
  assert.equal(
    validateTextFields([['Full Name', 'Name\u0000']]),
    'Full Name cannot contain control characters.'
  );
});

test('staff validation accepts legacy department, position, staff type, and salary aliases', () => {
  const { department, job_title, monthly_salary, ...legacyRecord } = validStaffRecord;
  const result = validateStaffRecord({
    ...legacyRecord,
    field_of_study: department,
    staff_type: job_title,
    salary: monthly_salary,
  });
  assert.deepEqual(result.errors, []);
  assert.equal(result.record.department, department);
  assert.equal(result.record.job_title, job_title);
  assert.equal(result.record.monthly_salary, 12500.5);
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

test('CSV staff uploads accept salary, department, position, and Amharic job-title headers', () => {
  const headers = [
    'employee_id',
    'full_name',
    'gender',
    'phone_number',
    'department',
    'qualification_level',
    'የሥራ ድርሻ / መደብ',
    'nationality',
    'joining_date',
    'salary',
  ];
  const csv = [
    headers.join(','),
    'EMP-002,"Aster Kebede",Female,0912345678,Finance,MA,Accountant,Ethiopian,2024-01-01,12500',
  ].join('\n');
  const [amharicHeaderRow] = decodeStaffWorkbookBuffer('staff.csv', Buffer.from(csv));
  assert.deepEqual(validateStaffRecord(amharicHeaderRow.record).errors, []);
  assert.equal(amharicHeaderRow.record.monthly_salary, 12500);
  assert.equal(amharicHeaderRow.record.job_title, 'Accountant');
  assert.equal(amharicHeaderRow.record.department, 'Finance');

  const alternateHeaders = [
    'employee_id',
    'full_name',
    'gender',
    'phone_number',
    'field_of_study',
    'qualification_level',
    'position',
    'nationality',
    'joining_date',
    'monthly_salary',
  ];
  const alternateCsv = [
    alternateHeaders.join(','),
    'EMP-003,"Aster Kebede",Female,0912345678,Finance,MA,Accountant,Ethiopian,2024-01-01,12500',
  ].join('\n');
  const [alternateHeaderRow] = decodeStaffWorkbookBuffer('staff.csv', Buffer.from(alternateCsv));
  assert.equal(alternateHeaderRow.record.department, 'Finance');
  assert.equal(alternateHeaderRow.record.job_title, 'Accountant');
  assert.deepEqual(validateStaffRecord(alternateHeaderRow.record).errors, []);

  const staffTypeCsv = [
    alternateHeaders.map((header) => header === 'position' ? 'staff_type' : header).join(','),
    'EMP-004,"Aster Kebede",Female,0912345678,Finance,MA,Accountant,Ethiopian,2024-01-01,12500',
  ].join('\n');
  const [staffTypeRow] = decodeStaffWorkbookBuffer('staff.csv', Buffer.from(staffTypeCsv));
  assert.equal(staffTypeRow.record.job_title, 'Accountant');
  assert.deepEqual(validateStaffRecord(staffTypeRow.record).errors, []);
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
