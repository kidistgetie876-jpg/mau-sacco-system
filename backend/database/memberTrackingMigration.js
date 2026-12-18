function initializeMemberTracking(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS saving_amount_change_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL,
      requested_by INTEGER,
      phone TEXT NOT NULL,
      previous_amount REAL NOT NULL,
      requested_amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected')),
      approved_by INTEGER,
      approved_at DATETIME,
      phone_verified_by INTEGER,
      phone_verified_at DATETIME,
      reviewed_by INTEGER,
      reviewed_at DATETIME,
      rejection_reason TEXT,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE,
      FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (phone_verified_by) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_saving_amount_change_requests_status
      ON saving_amount_change_requests(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_saving_amount_change_requests_member
      ON saving_amount_change_requests(member_id, created_at);
  `);

  for (const [tableName, columnName] of [
    ['members', 'approved_at'],
    ['members', 'updated_at'],
    ['passbook_transactions', 'updated_at'],
    ['member_transaction_requests', 'updated_at'],
    ['saving_withdrawal_requests', 'updated_at'],
    ['non_regular_saving_deposits', 'updated_at'],
    ['saving_amount_change_requests', 'updated_at'],
  ]) {
    const columns = new Set(
      db.prepare(`PRAGMA table_info(${tableName})`).all().map((column) => column.name)
    );
    if (!columns.has(columnName)) {
      db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} DATETIME;`);
    }
  }

  db.exec(`
    UPDATE members
    SET updated_at = COALESCE(NULLIF(trim(updated_at), ''), joined_at, CURRENT_TIMESTAMP)
    WHERE updated_at IS NULL OR trim(updated_at) = '';
    UPDATE members
    SET approved_at = COALESCE(NULLIF(trim(approved_at), ''), NULLIF(trim(joined_at), ''), CURRENT_TIMESTAMP)
    WHERE lower(trim(status)) IN ('approved', 'active')
      AND (approved_at IS NULL OR trim(approved_at) = '');
    UPDATE passbook_transactions
    SET updated_at = COALESCE(NULLIF(trim(updated_at), ''), NULLIF(trim(tx_date), ''), CURRENT_TIMESTAMP)
    WHERE updated_at IS NULL OR trim(updated_at) = '';
    UPDATE member_transaction_requests
    SET updated_at = COALESCE(NULLIF(trim(updated_at), ''), created_at, CURRENT_TIMESTAMP)
    WHERE updated_at IS NULL OR trim(updated_at) = '';
    UPDATE saving_withdrawal_requests
    SET updated_at = COALESCE(NULLIF(trim(updated_at), ''), created_at, CURRENT_TIMESTAMP)
    WHERE updated_at IS NULL OR trim(updated_at) = '';
    UPDATE non_regular_saving_deposits
    SET updated_at = COALESCE(NULLIF(trim(updated_at), ''), submitted_at, CURRENT_TIMESTAMP)
    WHERE updated_at IS NULL OR trim(updated_at) = '';
    UPDATE saving_amount_change_requests
    SET updated_at = COALESCE(NULLIF(trim(updated_at), ''), created_at, CURRENT_TIMESTAMP)
    WHERE updated_at IS NULL OR trim(updated_at) = '';

    CREATE TRIGGER IF NOT EXISTS members_set_approved_at_after_insert
    AFTER INSERT ON members
    FOR EACH ROW
    WHEN lower(trim(NEW.status)) IN ('approved', 'active') AND NEW.approved_at IS NULL
    BEGIN
      UPDATE members SET approved_at = CURRENT_TIMESTAMP WHERE id = NEW.id;
    END;

    CREATE TRIGGER IF NOT EXISTS members_set_approved_at_after_status_change
    AFTER UPDATE OF status ON members
    FOR EACH ROW
    WHEN lower(trim(NEW.status)) IN ('approved', 'active')
      AND lower(trim(OLD.status)) NOT IN ('approved', 'active')
      AND NEW.approved_at IS NULL
    BEGIN
      UPDATE members SET approved_at = CURRENT_TIMESTAMP WHERE id = NEW.id;
    END;

    CREATE TRIGGER IF NOT EXISTS saving_amount_change_requests_set_approved_at
    AFTER UPDATE OF status ON saving_amount_change_requests
    FOR EACH ROW
    WHEN lower(trim(NEW.status)) = 'approved' AND NEW.approved_at IS NULL
    BEGIN
      UPDATE saving_amount_change_requests
      SET approved_at = CURRENT_TIMESTAMP
      WHERE id = NEW.id;
    END;
  `);

  for (const tableName of [
    'users',
    'members',
    'passbook_transactions',
    'member_transaction_requests',
    'saving_withdrawal_requests',
    'non_regular_saving_deposits',
    'saving_amount_change_requests',
  ]) {
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS ${tableName}_set_updated_at_after_insert
      AFTER INSERT ON ${tableName}
      FOR EACH ROW
      WHEN NEW.updated_at IS NULL
      BEGIN
        UPDATE ${tableName} SET updated_at = CURRENT_TIMESTAMP WHERE id = NEW.id;
      END;

      CREATE TRIGGER IF NOT EXISTS ${tableName}_set_updated_at_after_update
      AFTER UPDATE ON ${tableName}
      FOR EACH ROW
      WHEN NEW.updated_at IS OLD.updated_at
      BEGIN
        UPDATE ${tableName}
        SET updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now')
        WHERE id = NEW.id;
      END;
    `);
  }
}

module.exports = { initializeMemberTracking };
