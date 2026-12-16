const express = require('express');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');
const {
  officialBankSettingKeys,
  systemSettingDefinitions,
  systemSettingDefinitionByKey,
} = require('../utils/systemSettings');

const router = express.Router();
const chairpersonEditableSettingKeys = new Set([
  ...systemSettingDefinitions.map(({ key }) => key),
  'enable_loan_applications',
  'enable_short_term_loan',
  'enable_long_term_loan',
  'enable_emergency_loan',
  'regular_saving_interest_rate',
  'non_regular_saving_interest_rate',
  'loan_service_charge_rate',
]);

function listSettings() {
  const savedSettings = db.prepare('SELECT * FROM system_settings ORDER BY setting_key').all();
  const settingsByKey = new Map(savedSettings.map((setting) => [setting.setting_key, setting]));
  const configuredSettings = systemSettingDefinitions.map((definition) => {
    const saved = settingsByKey.get(definition.key);
    settingsByKey.delete(definition.key);
    return {
      setting_key: definition.key,
      setting_value: saved?.setting_value ?? '',
      description: definition.description,
    };
  });
  return configuredSettings.concat([...settingsByKey.values()]);
}

function validateSettingValue(key, value) {
  const definition = systemSettingDefinitionByKey.get(key);
  if (!definition) {
    if (value == null || typeof value === 'object' || String(value).trim() === '') {
      return `${key} must have a value.`;
    }
    return null;
  }
  const rawValue = String(value).trim();
  if (definition.type === 'text') {
    if (typeof value !== 'string') return `${key} must be text.`;
    if (!rawValue) return `${key} is required.`;
    if (rawValue.length > definition.maxLength) {
      return `${key} must be ${definition.maxLength} characters or fewer.`;
    }
    if (/[\u0000-\u001f\u007f]/.test(rawValue)) {
      return `${key} cannot contain control characters.`;
    }
    return null;
  }
  if (definition.type === 'boolean') {
    return ['0', '1'].includes(rawValue) ? null : `${key} must be 1 (enabled) or 0 (disabled).`;
  }
  const numericValue = Number(rawValue);
  if (!rawValue || !Number.isFinite(numericValue)) {
    return `${key} must be a valid number.`;
  }
  if (definition.type === 'integer' && (!Number.isSafeInteger(numericValue) || numericValue < 0)) {
    return `${key} must be a non-negative whole number.`;
  }
  if (
    definition.type === 'positiveInteger' &&
    (!Number.isSafeInteger(numericValue) || numericValue <= 0)
  ) {
    return `${key} must be a positive whole number.`;
  }
  if (
    (definition.type === 'amount' || definition.type === 'rate') &&
    numericValue < 0
  ) {
    return `${key} must be non-negative.`;
  }
  if (definition.type === 'positiveAmount' && numericValue <= 0) {
    return `${key} must be greater than zero.`;
  }
  if (definition.type === 'positiveNumber' && numericValue <= 0) {
    return `${key} must be greater than zero.`;
  }
  if (definition.maxValue != null && numericValue > definition.maxValue) {
    return `${key} cannot exceed ${definition.maxValue}.`;
  }
  if (key === 'dividend_tax_rate' && numericValue > 100) {
    return 'dividend_tax_rate cannot exceed 100%.';
  }
  return null;
}

router.get('/', authenticateToken, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(listSettings());
});

router.put('/', authenticateToken, authorizeRoles('chairperson'), (req, res) => {
  const updates = req.body;
  if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
    return res.status(400).json({ error: 'Settings must be provided as an object.' });
  }
  const updatedKeys = Object.keys(updates);
  const includedBankKeys = officialBankSettingKeys.filter((key) => updatedKeys.includes(key));
  if (includedBankKeys.length > 0 && includedBankKeys.length !== officialBankSettingKeys.length) {
    return res.status(400).json({ error: 'Provide the bank name, account number, and account name together.' });
  }
  if (updatedKeys.some((key) => !chairpersonEditableSettingKeys.has(key))) {
    return res.status(403).json({
      error: 'Chairpersons may only update SACCO policy and official bank account settings.',
    });
  }
  const knownStoredKeys = new Set(
    db.prepare('SELECT setting_key FROM system_settings').all().map((row) => row.setting_key)
  );
  for (const [key, value] of Object.entries(updates)) {
    if (!systemSettingDefinitionByKey.has(key) && !knownStoredKeys.has(key)) {
      return res.status(400).json({ error: `Unknown system setting: ${key}.` });
    }
    const validationError = validateSettingValue(key, value);
    if (validationError) return res.status(400).json({ error: validationError });
  }
  if (updatedKeys.some((key) => ['min_loan_months', 'max_loan_months'].includes(key))) {
    const savedTerms = new Map(
      db.prepare(`
        SELECT setting_key, setting_value FROM system_settings
        WHERE setting_key IN ('min_loan_months', 'max_loan_months')
      `).all().map(({ setting_key, setting_value }) => [setting_key, setting_value])
    );
    const minimumTerm = Number(updates.min_loan_months ?? savedTerms.get('min_loan_months') ?? systemSettingDefinitionByKey.get('min_loan_months').defaultValue);
    const maximumTerm = Number(updates.max_loan_months ?? savedTerms.get('max_loan_months') ?? systemSettingDefinitionByKey.get('max_loan_months').defaultValue);
    if (minimumTerm > maximumTerm) {
      return res.status(400).json({ error: 'Minimum loan term cannot exceed maximum loan term.' });
    }
  }

  const statement = db.prepare(`
    INSERT INTO system_settings (setting_key, setting_value, description)
    VALUES (?, ?, ?)
    ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value
  `);
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const [key, value] of Object.entries(updates)) {
      const description = systemSettingDefinitionByKey.get(key)?.description || null;
      statement.run(key, String(value).trim(), description);
    }
    db.exec('COMMIT');
    logAudit(req.user.id, 'UPDATE_SETTINGS', 'system_settings', null, JSON.stringify(updates));
    res.json({ message: 'Settings updated successfully.', settings: listSettings() });
  } catch (error) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
