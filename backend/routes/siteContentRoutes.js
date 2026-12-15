const express = require('express');
const { db } = require('../database/db');
const { authenticateToken, authorizeRoles, logAudit } = require('../middleware/auth');

const router = express.Router();
const MAX_CONTENT_BYTES = 512 * 1024;
const MAX_DEPTH = 8;
const MAX_STRING_LENGTH = 10000;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isValidContentValue(value, depth) {
  if (typeof value === 'string') return value.length <= MAX_STRING_LENGTH;
  if (depth > MAX_DEPTH) return false;
  if (Array.isArray(value)) {
    return value.length <= 100 && value.every((item) => isValidContentValue(item, depth + 1));
  }
  if (isPlainObject(value)) {
    return Object.entries(value).every(([key, item]) => (
      key.length > 0
      && key.length <= 100
      && !FORBIDDEN_KEYS.has(key)
      && isValidContentValue(item, depth + 1)
    ));
  }
  return false;
}

function isValidSiteContent(content) {
  if (!isPlainObject(content) || !isPlainObject(content.en) || !isPlainObject(content.am)) {
    return false;
  }

  const serialized = JSON.stringify(content);
  return Buffer.byteLength(serialized, 'utf8') <= MAX_CONTENT_BYTES
    && isValidContentValue(content, 0);
}

router.get('/site-content', (req, res) => {
  const row = db.prepare(
    'SELECT content_json, updated_at FROM site_content WHERE id = 1'
  ).get();

  if (!row) {
    return res.json({ content: null, updatedAt: null });
  }

  try {
    return res.json({
      content: JSON.parse(row.content_json),
      updatedAt: row.updated_at,
    });
  } catch (error) {
    console.error('Unable to parse saved site content:', error);
    return res.status(500).json({ error: 'Saved site content is invalid.' });
  }
});

router.put(
  '/site-content',
  authenticateToken,
  authorizeRoles('admin'),
  (req, res) => {
    const { content } = req.body || {};
    if (!isValidSiteContent(content)) {
      return res.status(400).json({
        error: 'Content must include valid English and Amharic sections and stay within the supported size limits.',
      });
    }

    const contentJson = JSON.stringify(content);
    db.prepare(`
      INSERT INTO site_content (id, content_json, updated_by, updated_at)
      VALUES (1, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(id) DO UPDATE SET
        content_json = excluded.content_json,
        updated_by = excluded.updated_by,
        updated_at = CURRENT_TIMESTAMP
    `).run(contentJson, req.user.id);

    logAudit(req.user.id, 'UPDATE_SITE_CONTENT', 'site_content', 1, 'Updated bilingual landing page content');
    const saved = db.prepare('SELECT updated_at FROM site_content WHERE id = 1').get();
    return res.json({ success: true, updatedAt: saved.updated_at });
  }
);

module.exports = router;
