const jwt = require('jsonwebtoken');
const { db } = require('../database/db');

const JWT_SECRET = process.env.JWT_SECRET || 'mau-sacco-secret-key-change-later';

function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Access denied. No token provided.' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = db
      .prepare('SELECT id, username, full_name, role, is_active, profile_photo_url FROM users WHERE id = ?')
      .get(decoded.id);

    if (!user || !user.is_active) {
      return res.status(401).json({ error: 'User account is inactive or not found.' });
    }

    req.user = user;
    next();
  } catch (err) {
    return res.status(403).json({ error: 'Invalid or expired token.' });
  }
}

function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Forbidden. Required role: ${allowedRoles.join(' or ')}`,
      });
    }
    next();
  };
}

function logAudit(userId, action, entityType, entityId, details) {
  db.prepare(`
    INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details)
    VALUES (?, ?, ?, ?, ?)
  `).run(userId || null, action, entityType, entityId || null, details || null);
}

module.exports = {
  JWT_SECRET,
  authenticateToken,
  authorizeRoles,
  logAudit,
};