const jwt = require('jsonwebtoken');
const { db } = require('../database/db');
const { JWT_SECRET } = require('./auth');
const { getSystemStatus, lockdownResponse } = require('../utils/maintenanceMode');

function systemLockdownMiddleware(req, res, next) {
  if (!req.path.startsWith('/api/')) return next();

  const status = getSystemStatus(db);
  if (!status.closed) return next();

  if (
    (req.method === 'GET' && req.path === '/api/system/status') ||
    (req.method === 'GET' && req.path === '/api/system/access-controls') ||
    (req.method === 'POST' && req.path === '/api/auth/login') ||
    (req.method === 'POST' && req.path === '/api/auth/admin/forgot-password') ||
    (req.method === 'POST' && req.path === '/api/auth/admin/reset-password') ||
    (req.method === 'GET' && req.path === '/api/auth/me') ||
    (req.method === 'GET' && req.path === '/api/site-content') ||
    (req.method === 'POST' && req.path === '/api/contact')
  ) {
    return next();
  }

  const authorization = req.headers.authorization || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (token) {
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      const user = db.prepare(
        'SELECT role, is_active FROM users WHERE id = ?'
      ).get(decoded.id);
      if (user?.is_active && user.role?.trim().toLowerCase() === 'admin') {
        return next();
      }
    } catch {
      // Invalid sessions do not bypass the closed-system response.
    }
  }

  return res.status(503).json(lockdownResponse(status));
}

module.exports = { systemLockdownMiddleware };
