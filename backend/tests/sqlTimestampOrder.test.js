const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { sqlTimestampOrder } = require('../utils/sqlTimestampOrder');

test('SQL timestamp ordering parses mixed date formats and breaks ties by descending ID', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`
      CREATE TABLE transactions (id INTEGER PRIMARY KEY, occurred_at TEXT NOT NULL);
      INSERT INTO transactions (id, occurred_at) VALUES
        (10, '1/1/2026'),
        (11, '6/1/2026'),
        (12, '2026-06-01T10:00:00Z'),
        (13, '2026-06-01'),
        (14, '2026-06-02');
    `);

    const ordered = db.prepare(`
      SELECT id FROM transactions
      ORDER BY ${sqlTimestampOrder('occurred_at')} DESC, id DESC
    `).all();

    assert.deepEqual(ordered.map((row) => row.id), [14, 12, 13, 11, 10]);
  } finally {
    db.close();
  }
});