const STAFF_COLUMNS = [
  'employee_id',
  'full_name',
  'gender',
  'phone_number',
  'department',
  'qualification_level',
  'job_title',
  'nationality',
  'joining_date',
  'monthly_salary',
];

const STAFF_FIELD_ALIASES = {
  department: ['department', 'field_of_study'],
  job_title: ['job_title', 'position', 'staff_type', 'የሥራ ድርሻ / መደብ'],
  monthly_salary: ['monthly_salary', 'salary'],
};

function normalizeEmployeeId(value) {
  return String(value ?? '').trim().toLocaleLowerCase();
}

function normalizeFullName(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function getStaffRecordMismatches(staff, {
  fullName,
  gender,
  phone,
  monthlySalary,
  jobTitle,
  department,
}) {
  const normalizeText = (value) => String(value ?? '').normalize('NFKC').trim().toLocaleLowerCase();
  const mismatches = [];
  if (normalizeFullName(staff.full_name) !== normalizeFullName(fullName)) {
    mismatches.push('Full Name');
  }
  if (gender != null && normalizeGender(staff.gender) !== normalizeGender(gender)) {
    mismatches.push('Gender');
  }
  if (phone != null && normalizePhone(staff.phone_number) !== normalizePhone(phone)) {
    mismatches.push('Phone Number');
  }
  if (
    !Number.isFinite(Number(monthlySalary)) ||
    Number(monthlySalary) !== Number(staff.monthly_salary)
  ) {
    mismatches.push('Monthly Salary');
  }
  if (normalizeText(jobTitle) !== normalizeText(staff.job_title || staff.staff_type)) {
    mismatches.push('Job Title / Position');
  }
  if (normalizeText(department) !== normalizeText(staff.department || staff.field_of_study)) {
    mismatches.push('Department');
  }
  return mismatches;
}

function normalizeGender(value) {
  const gender = String(value ?? '').trim().toLocaleLowerCase();
  if (gender === 'male' || gender === 'm') return 'male';
  if (gender === 'female' || gender === 'f') return 'female';
  return null;
}

function normalizePhone(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  const localNumber = digits.startsWith('251')
    ? `0${digits.slice(3)}`
    : digits.startsWith('0')
      ? digits
      : /^[79]\d{8}$/.test(digits)
        ? `0${digits}`
        : '';
  return /^0[79]\d{8}$/.test(localNumber) ? localNumber : null;
}

function formatPhoneNumber(value) {
  return normalizePhone(value) || '';
}

function formatExcelDate(value, date1904 = false) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const baseTime = Date.UTC(date1904 ? 1904 : 1899, date1904 ? 0 : 11, date1904 ? 1 : 30);
    const date = new Date(baseTime + Math.floor(value) * 86400000);
    return date.toISOString().slice(0, 10);
  }
  const text = String(value ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (match) {
    const [, first, second, year] = match;
    const [day, month] = Number(first) > 12
      ? [Number(first), Number(second)]
      : [Number(second), Number(first)];
    const date = new Date(Date.UTC(Number(year), month - 1, day));
    if (
      date.getUTCFullYear() === Number(year) &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    ) {
      return date.toISOString().slice(0, 10);
    }
  }
  return text;
}

function validateStaffRecord(record) {
  const errors = [];
  const normalized = {};
  for (const column of STAFF_COLUMNS) {
    const value = String(
      STAFF_FIELD_ALIASES[column]?.map((alias) => record[alias]).find((candidate) =>
        candidate != null && String(candidate).trim()
      ) ?? record[column] ?? ''
    ).trim();
    if (!value) {
      errors.push(`${column} is required.`);
    } else if (value.length > 200 || /[\u0000-\u001f\u007f]/.test(value)) {
      errors.push(`${column} must be 200 characters or fewer and cannot contain control characters.`);
    }
    normalized[column] = value;
  }
  normalized.field_of_study = normalized.department;
  normalized.staff_type = normalized.job_title;
  normalized.status = String(record.status ?? 'Active').trim() || 'Active';

  if (normalized.employee_id.length > 64) {
    errors.push('employee_id must be 64 characters or fewer.');
  }
  const gender = normalizeGender(normalized.gender);
  if (!gender) {
    errors.push('gender must be Male or Female.');
  } else {
    normalized.gender = gender === 'male' ? 'Male' : 'Female';
  }
  if (!normalizePhone(normalized.phone_number)) {
    errors.push('phone_number must be a valid Ethiopian mobile number.');
  }

  const salary = Number(normalized.monthly_salary);
  if (
    !normalized.monthly_salary ||
    !Number.isFinite(salary) ||
    salary < 0 ||
    salary > 1000000000
  ) {
    errors.push('monthly_salary must be a number between 0 and 1,000,000,000.');
  } else {
    normalized.monthly_salary = salary;
  }

  const joiningDate = normalized.joining_date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(joiningDate)) {
    errors.push('joining_date must be a valid date.');
  } else {
    const parsedDate = new Date(`${joiningDate}T00:00:00.000Z`);
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== joiningDate) {
      errors.push('joining_date must be a valid date.');
    }
  }

  normalized.status = normalized.status[0].toLocaleUpperCase() +
    normalized.status.slice(1).toLocaleLowerCase();
  normalized.phone_number = formatPhoneNumber(normalized.phone_number);
  return { record: normalized, errors };
}

module.exports = {
  STAFF_COLUMNS,
  STAFF_FIELD_ALIASES,
  formatExcelDate,
  formatPhoneNumber,
  getStaffRecordMismatches,
  normalizeEmployeeId,
  normalizeFullName,
  normalizeGender,
  normalizePhone,
  validateStaffRecord,
};
