const jwt = require('jsonwebtoken');
const { appEmitter } = require('../events/appEmitter');

/**
 * Parses an HTTP Cookie header string into a key-value map without extra dependencies.
 */
function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;

  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex === -1) continue;
    const key = part.slice(0, eqIndex).trim();
    const rawVal = part.slice(eqIndex + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

/**
 * Extracts a JWT from Authorization Bearer header or HTTP-only `token` cookie.
 */
function extractTokenFromHeaders(headers = {}) {
  const authHeader = headers.authorization || headers.Authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const bearerToken = authHeader.slice(7).trim();
    if (bearerToken) return bearerToken;
  }

  const cookies = parseCookies(headers.cookie);
  if (cookies.token) return cookies.token;

  return null;
}

/**
 * Verifies a JWT string using the configured JWT_SECRET.
 */
function verifyJwtToken(token) {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is not configured');
  }
  return jwt.verify(token, secret);
}

/**
 * Express middleware that guards protected routes using stateless JWT verification.
 * Returns 403 {"message":"No token provided"} when no token is present.
 */
function authenticateToken(req, res, next) {
  const token = extractTokenFromHeaders(req.headers);

  if (!token) {
    appEmitter.emitDomainEvent('auth:unauthorized', {
      summary: `Blocked unauthenticated request to ${req.method} ${req.originalUrl}`,
      metadata: { path: req.originalUrl, method: req.method, reason: 'missing_token' },
    });
    return res.status(403).json({ message: 'No token provided' });
  }

  try {
    const decoded = verifyJwtToken(token);
    req.user = {
      id: String(decoded.id),
      username: decoded.username,
      email: decoded.email,
      role: decoded.role || 'user',
    };
    return next();
  } catch (err) {
    appEmitter.emitDomainEvent('auth:unauthorized', {
      summary: `Rejected invalid/expired JWT on ${req.method} ${req.originalUrl}`,
      metadata: { path: req.originalUrl, method: req.method, reason: err.message },
    });
    return res.status(401).json({ message: 'Invalid or expired token' });
  }
}

module.exports = {
  authenticateToken,
  extractTokenFromHeaders,
  parseCookies,
  verifyJwtToken,
};
