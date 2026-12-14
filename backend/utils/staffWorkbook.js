const XLSX = require('xlsx');
const {
  STAFF_COLUMNS,
  STAFF_FIELD_ALIASES,
  formatExcelDate,
} = require('./staffRecords');

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_ROWS = 20000;

function decodeStaffWorkbookBuffer(fileName, buffer) {
  if (typeof fileName !== 'string' || !/\.(xlsx|xls|csv)$/i.test(fileName.trim())) {
    const error = new Error('Upload an Excel (.xlsx or .xls) or CSV file.');
    error.status = 400;
    throw error;
  }
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > MAX_FILE_BYTES) {
    const error = new Error('The staff file must be no larger than 10 MB and cannot be empty.');
    error.status = 400;
    throw error;
  }

  let workbook;
  try {
    workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false, codepage: 65001 });
  } catch {
    const error = new Error('The uploaded file could not be read as a valid Excel or CSV file.');
    error.status = 400;
    throw error;
  }
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    const error = new Error('The uploaded file does not contain a worksheet.');
    error.status = 400;
    throw error;
  }
  const sheet = workbook.Sheets[sheetName];
  const range = sheet['!ref'] ? XLSX.utils.decode_range(sheet['!ref']) : null;
  if (!range || range.e.r < range.s.r) {
    const error = new Error('The uploaded worksheet is empty.');
    error.status = 400;
    throw error;
  }
  if (range.e.r - range.s.r + 1 > MAX_ROWS + 1 || range.e.c + 1 > 100) {
    const error = new Error(`The worksheet cannot exceed ${MAX_ROWS} staff rows or 100 columns.`);
    error.status = 400;
    throw error;
  }

  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: '' });
  const headers = rows[0].map((header) =>
    String(header ?? '').replace(/^\uFEFF/, '').trim().toLocaleLowerCase()
  );
  const headerIndexes = new Map(headers.map((header, index) => [header, index]));
  const columnIndexes = new Map(STAFF_COLUMNS.map((column) => {
    const aliases = STAFF_FIELD_ALIASES[column] || [column];
    return [column, aliases.map((alias) => headerIndexes.get(alias)).find((index) => index != null)];
  }));
  const missingColumns = STAFF_COLUMNS.filter((column) => columnIndexes.get(column) == null);
  if (missingColumns.length) {
    const error = new Error(`Missing required columns: ${missingColumns.join(', ')}.`);
    error.status = 400;
    throw error;
  }

  const date1904 = Boolean(workbook.Workbook?.WBProps?.date1904);
  return rows.slice(1).map((cells, index) => {
    const record = {};
    for (const column of STAFF_COLUMNS) {
      const cellValue = cells[columnIndexes.get(column)];
      record[column] = column === 'joining_date'
        ? formatExcelDate(cellValue, date1904)
        : cellValue;
    }
    record.field_of_study = record.department;
    record.staff_type = record.job_title;
    return { rowNumber: index + 2, record };
  }).filter(({ record }) => STAFF_COLUMNS.some((column) => String(record[column] ?? '').trim()));
}

function decodeStaffWorkbook(fileName, fileData) {
  if (
    typeof fileData !== 'string' ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(fileData)
  ) {
    const error = new Error('The uploaded file data is invalid.');
    error.status = 400;
    throw error;
  }
  const buffer = Buffer.from(fileData, 'base64');
  if (buffer.toString('base64') !== fileData) {
    const error = new Error('The uploaded file data is invalid.');
    error.status = 400;
    throw error;
  }
  return decodeStaffWorkbookBuffer(fileName, buffer);
}

module.exports = { decodeStaffWorkbook, decodeStaffWorkbookBuffer };
