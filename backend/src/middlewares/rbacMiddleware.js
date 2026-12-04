const { ROLE_DEFINITIONS, hasRolePermission } = require('../config/permissionsMatrix');

const VALID_ROLES = new Set(ROLE_DEFINITIONS.map((r) => r.role));

function rbacMiddleware(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: {
          code: 'UNAUTHORIZED',
          message: 'Authentication required'
        }
      });
    }

    if (!VALID_ROLES.has(req.user.role) || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        error: {
          code: 'FORBIDDEN',
          message: `Access denied. Role '${req.user.role}' is not authorized for this action.`
        }
      });
    }

    req.hasPermission = (permId) => hasRolePermission(req.user.role, permId);
    next();
  };
}

module.exports = rbacMiddleware;
