const { verifyAccessToken } = require("../config/security.cjs");
const { isAdminRole, isSuperAdminRole, hasPermission, normalizeRole } = require("../config/rbac.cjs");
const dataStore = require("../services/dataStore.cjs");

/**
 * Verify Bearer JWT and attach authenticated user context to req.user
 */
const protect = async (req, res, next) => {
  try {
    let token = null;
    if (req.headers.authorization && req.headers.authorization.startsWith("Bearer ")) {
      token = req.headers.authorization.slice(7).trim();
    } else if (req.headers.authorization) {
      token = req.headers.authorization.trim();
    }

    if (!token) {
      return res.status(401).json({ success: false, message: "Authentication required. No access token provided." });
    }

    const decoded = verifyAccessToken(token);
    const userId = decoded._id || decoded.id || decoded.userId;
    if (!userId) {
      return res.status(401).json({ success: false, message: "Invalid token payload." });
    }

    // Verify user still exists and is active (not suspended)
    const dbUser = dataStore.findById("users", userId);
    if (dbUser && dbUser.status === "suspended") {
      return res.status(403).json({ success: false, message: "Account has been suspended. Contact support." });
    }

    req.user = {
      _id: String(userId),
      id: String(userId),
      name: dbUser?.name || decoded.name || "User",
      email: dbUser?.email || decoded.email || "",
      role: dbUser?.role || decoded.role || "customer",
      normalizedRole: normalizeRole(dbUser?.role || decoded.role || "customer"),
      vendorId: dbUser?.vendorId || decoded.vendorId || null,
      permissions: dbUser?.customPermissions || decoded.permissions || [],
    };

    return next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Session expired or invalid token. Please log in again.",
    });
  }
};

/**
 * Optional auth middleware for public endpoints that personalize response if logged in
 */
const optionalAuth = (req, res, next) => {
  try {
    if (req.headers.authorization && req.headers.authorization.startsWith("Bearer ")) {
      const token = req.headers.authorization.slice(7).trim();
      const decoded = verifyAccessToken(token);
      if (decoded?._id) {
        req.user = {
          _id: String(decoded._id),
          id: String(decoded._id),
          name: decoded.name,
          email: decoded.email,
          role: decoded.role,
          normalizedRole: normalizeRole(decoded.role),
          vendorId: decoded.vendorId || null,
          permissions: decoded.permissions || [],
        };
      }
    }
  } catch {
    // Ignore invalid optional token
  }
  next();
};

/**
 * Admin or Super Admin role guard (backward-compatible export name `admin`)
 */
const admin = (req, res, next) => {
  if (req.user && isAdminRole(req.user.role)) {
    return next();
  }
  return res.status(403).json({ success: false, message: "Administrator privileges required." });
};

/**
 * Super Administrator exclusive guard
 */
const superAdmin = (req, res, next) => {
  if (req.user && isSuperAdminRole(req.user.role)) {
    return next();
  }
  return res.status(403).json({ success: false, message: "Super Administrator privileges required." });
};

/**
 * Role allowlist middleware factory
 */
const requireRoles = (...allowedRoles) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: "Authentication required." });
  }
  const userNorm = normalizeRole(req.user.role);
  const allowedNorm = allowedRoles.map(normalizeRole);
  if (allowedRoles.includes(req.user.role) || allowedNorm.includes(userNorm)) {
    return next();
  }
  return res.status(403).json({
    success: false,
    message: "You do not have permission to access this resource.",
  });
};

/**
 * Fine-grained permission guard middleware factory
 */
const requirePermission = (permission) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: "Authentication required." });
  }
  if (hasPermission(req.user, permission)) {
    return next();
  }
  return res.status(403).json({
    success: false,
    message: `Missing required permission: ${permission}`,
  });
};

module.exports = {
  protect,
  optionalAuth,
  admin,
  superAdmin,
  requireRoles,
  requirePermission,
};
