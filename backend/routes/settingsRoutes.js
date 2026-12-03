const express = require('express');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');
const { systemSettingDefinitions, systemSettingDefinitionByKey } = require('../utils/systemSettings');

const router = express.Router();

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
  if (key === 'dividend_tax_rate' && numericValue > 100) {
    return 'dividend_tax_rate cannot exceed 100%.';
  }
  return null;
}

router.get('/', authenticateToken, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(listSettings());
});

router.put('/', authenticateToken, authorizeRoles('admin'), (req, res) => {
  const updates = req.body;
  if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
    return res.status(400).json({ error: 'Settings must be provided as an object.' });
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
