const crypto = require("crypto");
const jwt = require("jsonwebtoken");

// Runtime ephemeral fallback secrets if env vars aren't configured yet (never hardcoded literals)
const EPHEMERAL_ACCESS_SECRET = crypto.randomBytes(32).toString("hex");
const EPHEMERAL_REFRESH_SECRET = crypto.randomBytes(32).toString("hex");

function getAccessSecret() {
  return process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16
    ? process.env.JWT_SECRET.trim()
    : EPHEMERAL_ACCESS_SECRET;
}

function getRefreshSecret() {
  return process.env.JWT_REFRESH_SECRET && process.env.JWT_REFRESH_SECRET.trim().length >= 16
    ? process.env.JWT_REFRESH_SECRET.trim()
    : EPHEMERAL_REFRESH_SECRET;
}

// Active refresh token family tracking for rotation & revocation
const activeRefreshTokens = new Map(); // jti -> { userId, expiresAt }
const failedLoginAttempts = new Map(); // email -> { count, lockedUntil }

const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

function signAccessToken(user) {
  const payload = {
    _id: String(user._id || user.id),
    name: user.name,
    email: user.email,
    role: user.role,
    vendorId: user.vendorId ? String(user.vendorId) : undefined,
    permissions: Array.isArray(user.customPermissions) ? user.customPermissions : [],
  };
  return jwt.sign(payload, getAccessSecret(), {
    expiresIn: process.env.JWT_EXPIRES_IN || "2h",
  });
}

function signRefreshToken(user) {
  const jti = crypto.randomUUID();
  const token = jwt.sign(
    { _id: String(user._id || user.id), role: user.role, jti, type: "refresh" },
    getRefreshSecret(),
    { expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || "7d" }
  );
  activeRefreshTokens.set(jti, {
    userId: String(user._id || user.id),
    expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
  });
  return { token, jti };
}

function verifyAccessToken(token) {
  return jwt.verify(token, getAccessSecret());
}

function verifyRefreshToken(token) {
  const decoded = jwt.verify(token, getRefreshSecret());
  if (!decoded || decoded.type !== "refresh" || !decoded.jti) {
    throw new Error("Invalid refresh token");
  }
  const entry = activeRefreshTokens.get(decoded.jti);
  if (!entry || entry.expiresAt < Date.now()) {
    activeRefreshTokens.delete(decoded.jti);
    throw new Error("Refresh token revoked or expired");
  }
  return decoded;
}

function revokeRefreshToken(jti) {
  if (jti) activeRefreshTokens.delete(jti);
}

function setRefreshCookie(res, token) {
  // Works reliably inside cross-site HTTPS iframes and localhost dev
  const cookieParts = [
    `jueym_rt=${encodeURIComponent(token)}`,
    "Path=/api",
    "HttpOnly",
    "SameSite=None",
    "Secure",
    "Partitioned",
    `Max-Age=${7 * 24 * 60 * 60}`,
  ];
  res.setHeader("Set-Cookie", cookieParts.join("; "));
}

function clearRefreshCookie(res) {
  const cookieParts = [
    "jueym_rt=",
    "Path=/api",
    "HttpOnly",
    "SameSite=None",
    "Secure",
    "Partitioned",
    "Max-Age=0",
  ];
  res.setHeader("Set-Cookie", cookieParts.join("; "));
}

function checkLoginLockout(email) {
  const key = String(email || "").toLowerCase().trim();
  const record = failedLoginAttempts.get(key);
  if (!record) return { locked: false };
  if (record.lockedUntil && record.lockedUntil > Date.now()) {
    const remainingMin = Math.ceil((record.lockedUntil - Date.now()) / 60000);
    return { locked: true, remainingMin };
  }
  if (record.lockedUntil && record.lockedUntil <= Date.now()) {
    failedLoginAttempts.delete(key);
  }
  return { locked: false };
}

function recordFailedLogin(email) {
  const key = String(email || "").toLowerCase().trim();
  const current = failedLoginAttempts.get(key) || { count: 0, lockedUntil: null };
  current.count += 1;
  if (current.count >= MAX_FAILED_LOGINS) {
    current.lockedUntil = Date.now() + LOCKOUT_MS;
  }
  failedLoginAttempts.set(key, current);
}

function clearFailedLogins(email) {
  failedLoginAttempts.delete(String(email || "").toLowerCase().trim());
}

// Strip MongoDB operators ($...) and prototype pollution keys from untrusted payloads
function sanitizeInput(value) {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return value.replace(/\0/g, "");
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeInput);
  }
  if (typeof value === "object") {
    const cleaned = {};
    for (const [k, v] of Object.entries(value)) {
      if (k.startsWith("$") || k === "__proto__" || k === "constructor" || k === "prototype") {
        continue;
      }
      cleaned[k] = sanitizeInput(v);
    }
    return cleaned;
  }
  return value;
}

function sanitizeUserForClient(user) {
  if (!user) return null;
  const obj = typeof user.toObject === "function" ? user.toObject() : { ...user };
  delete obj.password;
  delete obj.resetToken;
  delete obj.resetTokenExp;
  return {
    id: String(obj._id || obj.id),
    _id: String(obj._id || obj.id),
    name: obj.name,
    email: obj.email,
    phone: obj.phone || "",
    role: obj.role,
    status: obj.status || "active",
    emailVerified: Boolean(obj.emailVerified),
    vendorId: obj.vendorId ? String(obj.vendorId) : undefined,
    vendorCategory: obj.vendorCategory || undefined,
    permissions: Array.isArray(obj.customPermissions) ? obj.customPermissions : [],
    savedItems: Array.isArray(obj.savedItems) ? obj.savedItems : [],
    createdAt: obj.createdAt,
  };
}

module.exports = {
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  revokeRefreshToken,
  setRefreshCookie,
  clearRefreshCookie,
  checkLoginLockout,
  recordFailedLogin,
  clearFailedLogins,
  sanitizeInput,
  sanitizeUserForClient,
};
