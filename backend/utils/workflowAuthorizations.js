const { db } = require('../database/db');

function getWorkflowAuthorization(purpose, period) {
  return db.prepare(`
    SELECT authorization.*, opener.full_name AS opened_by_name,
      closer.full_name AS closed_by_name
    FROM workflow_authorizations authorization
    LEFT JOIN users opener ON opener.id = authorization.opened_by
    LEFT JOIN users closer ON closer.id = authorization.closed_by
    WHERE authorization.purpose = ? AND authorization.period = ?
    ORDER BY authorization.id DESC
    LIMIT 1
  `).get(purpose, period);
}

function getActiveWorkflowAuthorization(purpose) {
  return db.prepare(`
    SELECT authorization.*, opener.full_name AS opened_by_name
    FROM workflow_authorizations authorization
    LEFT JOIN users opener ON opener.id = authorization.opened_by
    WHERE authorization.purpose = ? AND authorization.status = 'open'
    ORDER BY authorization.id DESC
    LIMIT 1
  `).get(purpose);
}

module.exports = {
  getActiveWorkflowAuthorization,
  getWorkflowAuthorization,
};