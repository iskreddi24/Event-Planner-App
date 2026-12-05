const express = require("express");
const router = express.Router();
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const { z } = require("zod");
const dataStore = require("../services/dataStore.cjs");
const {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  revokeRefreshToken,
  setRefreshCookie,
  clearRefreshCookie,
  checkLoginLockout,
  recordFailedLogin,
  clearFailedLogins,
  sanitizeUserForClient,
} = require("../config/security.cjs");
const { protect } = require("../middleware/authMiddleware.cjs");
const { validateBody } = require("../middleware/errorHandler.cjs");
const { logAudit } = require("../services/auditService.cjs");
const { notifyUser } = require("../services/notificationService.cjs");

const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(160),
  password: z.string().min(8).max(128),
  phone: z.string().trim().max(25).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

const claimSuperAdminSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(160),
  password: z.string().min(8).max(128),
});

function issueAuthSession(user, res, statusCode = 200) {
  const accessToken = signAccessToken(user);
  const { token: refreshToken } = signRefreshToken(user);
  setRefreshCookie(res, refreshToken);

  return res.status(statusCode).json({
    success: true,
    token: accessToken,
    user: sanitizeUserForClient(user),
  });
}

function isSuperAdminConfigured() {
  if (process.env.SUPER_ADMIN_EMAIL && process.env.SUPER_ADMIN_PASSCODE) {
    return true;
  }
  const settings = dataStore.getPlatformSettings();
  if (settings?.superAdminClaimed) return true;
  const existing = dataStore.findOne("users", { role: "super_admin" });
  return Boolean(existing);
}

// GET /api/auth/bootstrap-status — informs UI if initial Super Admin setup is available
router.get("/bootstrap-status", (req, res) => {
  const configured = isSuperAdminConfigured();
  res.json({
    success: true,
    superAdminConfigured: configured,
    requiresClaim: !configured,
  });
});

// POST /api/auth/claim-super-admin — one-time atomic first-run Super Admin setup
router.post("/claim-super-admin", validateBody(claimSuperAdminSchema), async (req, res) => {
  try {
    if (isSuperAdminConfigured()) {
      return res.status(409).json({
        success: false,
        message: "Super Administrator has already been configured.",
      });
    }

    const { name, email, password } = req.validatedBody;
    const normalizedEmail = email.toLowerCase();

    const existing = dataStore.findOne("users", { email: normalizedEmail });
    if (existing) {
      return res.status(400).json({ success: false, message: "Email is already registered." });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const adminUser = dataStore.insert("users", {
      name,
      email: normalizedEmail,
      password: passwordHash,
      role: "super_admin",
      status: "active",
      emailVerified: true,
      savedItems: [],
    });

    const settings = dataStore.getPlatformSettings();
    if (settings) {
      dataStore.updateById("settings", settings._id, {
        superAdminClaimed: true,
        superAdminClaimHash: passwordHash,
      });
    }

    logAudit({
      actorId: adminUser._id,
      actorName: adminUser.name,
      actorRole: adminUser.role,
      action: "SUPER_ADMIN_CLAIMED",
      entityType: "User",
      entityId: adminUser._id,
      ip: req.ip,
    });

    return issueAuthSession(adminUser, res, 201);
  } catch (err) {
    return res.status(500).json({ success: false, message: "Failed to initialize Super Administrator." });
  }
});

// POST /api/auth/register — customer account creation
router.post("/register", validateBody(registerSchema), async (req, res) => {
  try {
    const { name, email, password, phone } = req.validatedBody;
    const normalizedEmail = email.toLowerCase();

    const existing = dataStore.findOne("users", { email: normalizedEmail });
    if (existing) {
      return res.status(400).json({ success: false, message: "An account with this email already exists." });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const newUser = dataStore.insert("users", {
      name,
      email: normalizedEmail,
      phone: phone || "",
      password: passwordHash,
      role: "customer",
      status: "active",
      emailVerified: true,
      savedItems: [],
    });

    logAudit({
      actorId: newUser._id,
      actorName: newUser.name,
      actorRole: newUser.role,
      action: "USER_REGISTERED",
      entityType: "User",
      entityId: newUser._id,
      ip: req.ip,
    });

    notifyUser({
      io: req.io,
      userId: newUser._id,
      title: "Welcome to JUEYM Events",
      message: "Your account is active. Explore venues, custom quotations, and our event marketplace.",
      type: "success",
      category: "account",
      link: "/dashboard",
    });

    return issueAuthSession(newUser, res, 201);
  } catch (err) {
    return res.status(500).json({ success: false, message: "Server error during registration." });
  }
});

// POST /api/auth/login — supports all roles + env-configured Super Admin override
router.post("/login", validateBody(loginSchema), async (req, res) => {
  try {
    const { email, password } = req.validatedBody;
    const normalizedEmail = email.toLowerCase();

    const lockout = checkLoginLockout(normalizedEmail);
    if (lockout.locked) {
      return res.status(429).json({
        success: false,
        message: `Account temporarily locked due to repeated failed attempts. Try again in ${lockout.remainingMin} minutes.`,
      });
    }

    // Env-configured Super Admin override check
    if (
      process.env.SUPER_ADMIN_EMAIL &&
      process.env.SUPER_ADMIN_PASSCODE &&
      normalizedEmail === process.env.SUPER_ADMIN_EMAIL.toLowerCase()
    ) {
      const providedBuf = Buffer.from(password);
      const expectedBuf = Buffer.from(process.env.SUPER_ADMIN_PASSCODE);
      const envMatch =
        providedBuf.length === expectedBuf.length &&
        crypto.timingSafeEqual(providedBuf, expectedBuf);
      if (envMatch) {
        clearFailedLogins(normalizedEmail);
        let envAdmin = dataStore.findOne("users", { email: normalizedEmail });
        if (!envAdmin) {
          const passwordHash = await bcrypt.hash(password, 12);
          envAdmin = dataStore.insert("users", {
            name: "Super Administrator",
            email: normalizedEmail,
            password: passwordHash,
            role: "super_admin",
            status: "active",
            emailVerified: true,
            savedItems: [],
          });
        }
        return issueAuthSession(envAdmin, res, 200);
      }
    }

    const user = dataStore.findOne("users", { email: normalizedEmail });
    if (!user) {
      recordFailedLogin(normalizedEmail);
      return res.status(401).json({ success: false, message: "Invalid email or password." });
    }

    if (user.status === "suspended") {
      return res.status(403).json({ success: false, message: "Your account has been suspended." });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      recordFailedLogin(normalizedEmail);
      return res.status(401).json({ success: false, message: "Invalid email or password." });
    }

    clearFailedLogins(normalizedEmail);
    logAudit({
      actorId: user._id,
      actorName: user.name,
      actorRole: user.role,
      action: "USER_LOGIN",
      entityType: "User",
      entityId: user._id,
      ip: req.ip,
    });

    return issueAuthSession(user, res, 200);
  } catch (err) {
    return res.status(500).json({ success: false, message: "Server error during login." });
  }
});

// POST /api/auth/refresh — rotates HttpOnly refresh cookie into a fresh in-memory access JWT
router.post("/refresh", (req, res) => {
  try {
    // CSRF header verification for cookie-authenticated session refresh
    if (req.headers["x-requested-with"] !== "JUEYM-Web") {
      return res.status(403).json({ success: false, message: "Invalid request origin header." });
    }

    const rawCookie = req.cookies?.jueym_rt;
    if (!rawCookie) {
      return res.status(401).json({ success: false, message: "No active session." });
    }

    const decoded = verifyRefreshToken(rawCookie);
    const user = dataStore.findById("users", decoded._id);
    if (!user || user.status === "suspended") {
      revokeRefreshToken(decoded.jti);
      clearRefreshCookie(res);
      return res.status(401).json({ success: false, message: "Session no longer valid." });
    }

    // Rotate refresh token
    revokeRefreshToken(decoded.jti);
    return issueAuthSession(user, res, 200);
  } catch {
    clearRefreshCookie(res);
    return res.status(401).json({ success: false, message: "Session expired." });
  }
});

// POST /api/auth/logout — revokes refresh token and clears cookie
router.post("/logout", (req, res) => {
  try {
    const rawCookie = req.cookies?.jueym_rt;
    if (rawCookie) {
      try {
        const decoded = verifyRefreshToken(rawCookie);
        revokeRefreshToken(decoded.jti);
      } catch {
        // Ignore already expired
      }
    }
    clearRefreshCookie(res);
    return res.json({ success: true, message: "Logged out successfully." });
  } catch {
    clearRefreshCookie(res);
    return res.json({ success: true, message: "Logged out." });
  }
});

// GET /api/auth/me — returns verified current user profile
router.get("/me", protect, (req, res) => {
  const user = dataStore.findById("users", req.user._id);
  if (!user) return res.status(404).json({ success: false, message: "User not found." });
  return res.json({ success: true, user: sanitizeUserForClient(user) });
});

// PUT /api/auth/profile — update authenticated user's profile
router.put("/profile", protect, (req, res) => {
  const { name, phone } = req.body;
  const user = dataStore.findById("users", req.user._id);
  if (!user) return res.status(404).json({ success: false, message: "User not found." });

  const updated = dataStore.updateById("users", user._id, {
    name: name ? String(name).trim() : user.name,
    phone: phone !== undefined ? String(phone).trim() : user.phone,
  });
  return res.json({ success: true, user: sanitizeUserForClient(updated) });
});

// POST /api/auth/wishlist — toggle saved venue/service/product
router.post("/wishlist", protect, (req, res) => {
  const { itemId, itemType, title, price, image } = req.body;
  if (!itemId || !itemType) {
    return res.status(400).json({ success: false, message: "itemId and itemType are required." });
  }
  const user = dataStore.findById("users", req.user._id);
  if (!user) return res.status(404).json({ success: false, message: "User not found." });

  const list = Array.isArray(user.savedItems) ? [...user.savedItems] : [];
  const existsIdx = list.findIndex((i) => String(i.itemId) === String(itemId) && i.itemType === itemType);
  let saved = false;
  if (existsIdx >= 0) {
    list.splice(existsIdx, 1);
  } else {
    list.push({ itemId: String(itemId), itemType, title: title || "", price: Number(price || 0), image: image || "", savedAt: new Date().toISOString() });
    saved = true;
  }

  const updated = dataStore.updateById("users", user._id, { savedItems: list });
  return res.json({ success: true, saved, savedItems: updated.savedItems });
});

// POST /api/auth/forgot-password — generates single-use expiring token (never returns raw token in API response)
router.post("/forgot-password", async (req, res) => {
  const email = String(req.body?.email || "").toLowerCase().trim();
  if (!email) return res.status(400).json({ success: false, message: "Email is required." });

  const user = dataStore.findOne("users", { email });
  if (user) {
    const rawToken = crypto.randomBytes(32).toString("hex");
    const hashed = crypto.createHash("sha256").update(rawToken).digest("hex");
    dataStore.updateById("users", user._id, {
      resetToken: hashed,
      resetTokenExp: Date.now() + 30 * 60 * 1000, // 30 minutes
    });
    logAudit({
      actorId: user._id,
      actorName: user.name,
      actorRole: user.role,
      action: "PASSWORD_RESET_REQUESTED",
      entityType: "User",
      entityId: user._id,
      ip: req.ip,
    });
  }

  // Always return generic message to prevent account enumeration or token leakage
  return res.json({
    success: true,
    message: "If an account exists for that email, password reset instructions have been dispatched.",
  });
});

// POST /api/auth/reset-password/:token — single-use expiring reset verification
router.post("/reset-password/:token", async (req, res) => {
  const { token } = req.params;
  const { password } = req.body;

  if (!password || String(password).length < 8) {
    return res.status(400).json({ success: false, message: "New password must be at least 8 characters." });
  }

  const hashed = crypto.createHash("sha256").update(String(token)).digest("hex");
  const user = dataStore.findOne("users", { resetToken: hashed });
  if (!user || !user.resetTokenExp || user.resetTokenExp < Date.now()) {
    return res.status(400).json({ success: false, message: "Invalid or expired password reset token." });
  }

  const passwordHash = await bcrypt.hash(password, 12);
  dataStore.updateById("users", user._id, {
    password: passwordHash,
    resetToken: null,
    resetTokenExp: null,
  });

  return res.json({ success: true, message: "Password has been reset successfully. You can now sign in." });
});

module.exports = router;
