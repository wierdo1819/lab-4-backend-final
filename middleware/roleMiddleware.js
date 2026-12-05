const { appEmitter } = require('../events/appEmitter');

/**
 * Role-Based Access Control (RBAC) middleware factory.
 * Restricts route access to users whose verified JWT role is in `allowedRoles`.
 */
function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(403).json({ message: 'No token provided' });
    }

    if (!allowedRoles.includes(req.user.role)) {
      appEmitter.emitDomainEvent('auth:rbac_denied', {
        actorId: req.user.id,
        actorUsername: req.user.username,
        actorRole: req.user.role,
        summary: `RBAC denied ${req.user.username} (${req.user.role}) for ${req.method} ${req.originalUrl}`,
        metadata: { requiredRoles: allowedRoles, path: req.originalUrl },
      });

      return res.status(403).json({
        message: `Forbidden: requires role [${allowedRoles.join(', ')}]`,
      });
    }

    return next();
  };
}

module.exports = { authorizeRoles };
