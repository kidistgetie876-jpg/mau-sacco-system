const DEFAULT_TITLE = 'System Under Maintenance';

function getSystemStatus(db) {
  const row = db.prepare(`
    SELECT is_system_closed, closure_reason, closed_at, closed_by, custom_title, custom_subtitle
    FROM maintenance_mode
    WHERE id = 1
  `).get();
  const closed = row?.is_system_closed === 1;
  const reason = closed ? row.closure_reason : '';

  return {
    closed,
    isSystemClosed: closed,
    systemClosed: closed,
    reason: reason || '',
    title: row?.custom_title || DEFAULT_TITLE,
    subtitle: closed
      ? row.custom_subtitle || `We are temporarily unavailable while ${reason}. Please check back soon.`
      : row?.custom_subtitle || '',
    closedAt: closed ? row.closed_at : null,
    closedBy: closed ? row.closed_by : null,
  };
}

function lockdownResponse(status) {
  return {
    closed: true,
    systemClosed: true,
    reason: status.reason,
    title: status.title,
    subtitle: status.subtitle,
  };
}

module.exports = {
  DEFAULT_TITLE,
  getSystemStatus,
  lockdownResponse,
};
