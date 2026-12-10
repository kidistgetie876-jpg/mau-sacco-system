const { AsyncLocalStorage } = require('node:async_hooks');

const requestContext = new AsyncLocalStorage();

function requestContextMiddleware(req, res, next) {
  requestContext.run({ ipAddress: req.ip }, next);
}

function logSystemEvent(db, userId, action, details, ipAddress = requestContext.getStore()?.ipAddress) {
  db.prepare(`
    INSERT INTO system_logs (user_id, action, details, ip_address)
    VALUES (?, ?, ?, ?)
  `).run(userId ?? null, action, details ?? null, ipAddress ?? null);
}

module.exports = {
  logSystemEvent,
  requestContextMiddleware,
};
