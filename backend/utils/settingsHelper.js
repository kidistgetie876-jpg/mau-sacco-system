const { db } = require('../database/db');
const { systemSettingDefinitionByKey } = require('./systemSettings');

function getSetting(key, { useDefault = false } = {}) {
  const row = db
    .prepare('SELECT setting_value FROM system_settings WHERE setting_key = ?')
    .get(key);
  const settingValue = row?.setting_value;
  const defaultValue = useDefault
    ? systemSettingDefinitionByKey.get(key)?.defaultValue
    : undefined;
  const valueToParse =
    settingValue == null || String(settingValue).trim() === ''
      ? defaultValue
      : settingValue;
  if (valueToParse == null || String(valueToParse).trim() === '') {
    const error = new Error(`System setting "${key}" is not configured.`);
    error.status = 503;
    throw error;
  }
  const value = Number(valueToParse);
  if (!Number.isFinite(value)) {
    const error = new Error(`System setting "${key}" must be a valid number.`);
    error.status = 503;
    throw error;
  }
  return value;
}

function getIntegerSetting(key, options) {
  const value = getSetting(key, options);
  if (!Number.isSafeInteger(value) || value < 0) {
    const error = new Error(`System setting "${key}" must be a non-negative whole number.`);
    error.status = 503;
    throw error;
  }
  return value;
}

module.exports = { getSetting, getIntegerSetting };