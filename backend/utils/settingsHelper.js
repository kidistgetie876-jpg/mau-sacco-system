const { db } = require('../database/db');

function getSetting(key, fallback) {
  const row = db
    .prepare('SELECT setting_value FROM system_settings WHERE setting_key = ?')
    .get(key);
  return row ? Number(row.setting_value) : fallback;
}

module.exports = { getSetting };