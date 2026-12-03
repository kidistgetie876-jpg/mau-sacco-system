const { db } = require('../database/db');

function getSetting(key) {
  const row = db
    .prepare('SELECT setting_value FROM system_settings WHERE setting_key = ?')
    .get(key);
  if (!row || String(row.setting_value).trim() === '') {
    const error = new Error(`System setting "${key}" is not configured.`);
    error.status = 503;
    throw error;
  }
  const value = Number(row.setting_value);
  if (!Number.isFinite(value)) {
    const error = new Error(`System setting "${key}" must be a valid number.`);
    error.status = 503;
    throw error;
  }
  return value;
}

function getIntegerSetting(key) {
  const value = getSetting(key);
  if (!Number.isSafeInteger(value) || value < 0) {
    const error = new Error(`System setting "${key}" must be a non-negative whole number.`);
    error.status = 503;
    throw error;
  }
  return value;
}

module.exports = { getSetting, getIntegerSetting };