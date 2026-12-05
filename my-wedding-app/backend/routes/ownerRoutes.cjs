const express = require("express");
const router = express.Router();
const bcrypt = require("bcryptjs");
const dataStore = require("../services/dataStore.cjs");
const {
  signAccessToken,
  signRefreshToken,
  setRefreshCookie,
  sanitizeUserForClient,
} = require("../config/security.cjs");
const { protect, requireRoles } = require("../middleware/authMiddleware.cjs");
const { isAdminRole } = require("../config/rbac.cjs");
const { logAudit } = require("../services/auditService.cjs");
const { notifyAdmins } = require("../services/notificationService.cjs");

// POST /api/owner/signup — Vendor / Hall Owner Registration with bcrypt password hashing
router.post("/signup", async (req, res) => {
  try {
    const {
      name,
      email,
      password,
      phone = "",
      vendorCategory = "Function Hall",
      businessName,
      hallName,
      location,
      area,
      capacity = 300,
      pricePerDay = 50000,
      address = "",
      facilities = [],
      documentRef = "",
    } = req.body;

    const normalizedEmail = String(email || "").toLowerCase().trim();
    if (!name || !normalizedEmail || !password || String(password).length < 8) {
      return res.status(400).json({
        success: false,
        message: "Name, valid email, and password (min 8 chars) are required.",
      });
    }

    const existingUser = dataStore.findOne("users", { email: normalizedEmail });
    if (existingUser) {
      return res.status(400).json({ success: false, message: "Email already registered." });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const settings = dataStore.getPlatformSettings();

    const user = dataStore.insert("users", {
      name: String(name).trim(),
      email: normalizedEmail,
      phone: String(phone),
      password: passwordHash,
      role: "hallOwner", // backward-compatible alias for vendor
      vendorCategory,
      status: "active",
      emailVerified: true,
      savedItems: [],
    });

    const vendor = dataStore.insert("vendors", {
      userId: user._id,
      ownerName: user.name,
      email: user.email,
      phone: String(phone),
      businessName: businessName || hallName || `${user.name} Events`,
      category: vendorCategory,
      location: location || "Hyderabad",
      area: area || "Central",
      address,
      verificationStatus: "Pending_Verification",
      documents: documentRef ? [{ name: documentRef, uploadedAt: new Date().toISOString() }] : [],
      commissionRatePercent: Number(settings?.commissionRatePercent || 10),
      rating: 4.5,
      isActive: true,
    });

    dataStore.updateById("users", user._id, { vendorId: vendor._id });

    // Create associated Function Hall if hall details provided
    let hall = null;
    if (hallName || vendorCategory === "Function Hall") {
      hall = dataStore.insert("halls", {
        ownerId: user._id,
        vendorId: vendor._id,
        hallName: hallName || businessName || `${user.name} Convention`,
        location: location || "Hyderabad",
        area: area || "Central",
        address: address || `${area || ""}, ${location || "Hyderabad"}`,
        capacity: Math.max(1, Number(capacity || 300)),
        pricePerDay: Math.max(1, Number(pricePerDay || 50000)),
        seasonalMultiplier: 1.0,
        facilities: Array.isArray(facilities) && facilities.length ? facilities : ["AC Hall", "Parking", "Stage"],
        blockedDates: [],
        policies: "Standard JUEYM booking & cancellation policy applies.",
        isAvailable: true,
        isVerified: false,
        rating: 4.5,
        image: "/src/weddingimg/mandap.png",
      });
    }

    notifyAdmins({
      io: req.io,
      title: `New Vendor Registration: ${vendor.businessName}`,
      message: `${user.name} registered as ${vendorCategory} in ${vendor.location}. Awaiting verification.`,
      type: "info",
      category: "vendor",
      link: "/admin",
    });

    logAudit({
      actorId: user._id,
      actorName: user.name,
      actorRole: user.role,
      action: "VENDOR_REGISTERED",
      entityType: "Vendor",
      entityId: vendor._id,
      details: { category: vendorCategory, location: vendor.location },
      ip: req.ip,
    });

    return res.status(201).json({
      success: true,
      message: "Registration and profile setup successful! Please log in.",
      vendor,
      hall,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: "Failed to complete vendor registration." });
  }
});

// POST /api/owner/login — secure bcrypt + real signed JWT & refresh cookie
router.post("/login", async (req, res) => {
  try {
    const email = String(req.body?.email || "").toLowerCase().trim();
    const password = String(req.body?.password || "");

    const user = dataStore.findOne("users", { email });
    if (!user || !["hallOwner", "vendor"].includes(user.role)) {
      return res.status(401).json({ success: false, message: "Invalid vendor credentials." });
    }
    if (user.status === "suspended") {
      return res.status(403).json({ success: false, message: "Vendor account is suspended." });
    }

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) {
      return res.status(401).json({ success: false, message: "Invalid vendor credentials." });
    }

    const accessToken = signAccessToken(user);
    const { token: refreshToken } = signRefreshToken(user);
    setRefreshCookie(res, refreshToken);

    const safeOwner = sanitizeUserForClient(user);
    return res.json({
      success: true,
      message: "Login successful",
      owner: safeOwner,
      user: safeOwner,
      token: accessToken,
    });
  } catch {
    return res.status(500).json({ success: false, message: "Server error during vendor login." });
  }
});

// GET /api/owner/dashboard — aggregated vendor KPIs, halls, bookings, revenue, commissions & payouts
router.get("/dashboard", protect, requireRoles("vendor", "hallOwner", "admin", "super_admin"), (req, res) => {
  const vendor = dataStore.findOne("vendors", { userId: req.user._id });
  const halls = dataStore.find("halls", { ownerId: req.user._id });
  const hallIds = halls.map((h) => String(h._id));

  const allBookings = dataStore.find("bookings", {}, { sort: { createdAt: -1 } });
  const vendorBookings = allBookings.filter(
    (b) =>
      (b.hall && hallIds.includes(String(b.hall))) ||
      String(b.vendorId) === String(req.user._id) ||
      (Array.isArray(b.assignedVendorIds) && b.assignedVendorIds.includes(String(req.user._id)))
  );

  const confirmed = vendorBookings.filter((b) => ["Confirmed", "In_Progress", "Completed"].includes(b.status));
  const pending = vendorBookings.filter((b) => ["Pending_Approval", "Awaiting_Payment", "Pending_Payment"].includes(b.status));
  const completed = vendorBookings.filter((b) => b.status === "Completed");
  const grossRevenue = confirmed.reduce((sum, b) => sum + Number(b.paidAmount || b.totalAmount || 0), 0);
  const commissionRate = Number(vendor?.commissionRatePercent || 10);
  const platformCommission = Math.round((grossRevenue * commissionRate) / 100);
  const netPayout = Math.max(0, grossRevenue - platformCommission);

  res.json({
    success: true,
    vendor,
    halls,
    bookings: vendorBookings,
    metrics: {
      totalBookings: vendorBookings.length,
      pendingRequests: pending.length,
      confirmedBookings: confirmed.length,
      completedWork: completed.length,
      grossRevenue,
      commissionRatePercent: commissionRate,
      platformCommission,
      netPayout,
      rating: vendor?.rating || 4.5,
    },
  });
});

// Backward-compatible: GET /api/owner/hall/:ownerId (with strict ownership isolation)
router.get("/hall/:ownerId", protect, (req, res) => {
  if (String(req.params.ownerId) !== String(req.user._id) && !isAdminRole(req.user.role)) {
    return res.status(403).json({ success: false, message: "Not authorized to access another vendor's hall." });
  }
  const hall = dataStore.findOne("halls", { ownerId: req.params.ownerId });
  if (!hall) {
    return res.status(404).json({ success: false, message: "No Function Hall found for this owner." });
  }
  res.json(hall);
});

// Backward-compatible: GET /api/owner/bookings/:hallId (with strict ownership isolation)
router.get("/bookings/:hallId", protect, (req, res) => {
  const hall = dataStore.findById("halls", req.params.hallId);
  if (!hall) return res.status(404).json({ success: false, message: "Hall not found." });
  if (String(hall.ownerId) !== String(req.user._id) && !isAdminRole(req.user.role)) {
    return res.status(403).json({ success: false, message: "Not authorized to view another hall's bookings." });
  }
  const bookings = dataStore.find("bookings", { hall: hall._id }, { sort: { createdAt: -1 } });
  res.json(bookings);
});

// PUT /api/owner/hall/:hallId — update hall details, seasonal multiplier, blocked dates, policies
router.put("/hall/:hallId", protect, (req, res) => {
  const hall = dataStore.findById("halls", req.params.hallId);
  if (!hall) return res.status(404).json({ success: false, message: "Hall not found." });
  if (String(hall.ownerId) !== String(req.user._id) && !isAdminRole(req.user.role)) {
    return res.status(403).json({ success: false, message: "Not authorized to modify this hall." });
  }

  const allowed = [
    "hallName",
    "location",
    "area",
    "address",
    "capacity",
    "pricePerDay",
    "seasonalMultiplier",
    "facilities",
    "blockedDates",
    "policies",
    "isAvailable",
  ];
  const patch = {};
  for (const k of allowed) {
    if (req.body[k] !== undefined) patch[k] = req.body[k];
  }
  if (patch.capacity !== undefined) patch.capacity = Math.max(1, Number(patch.capacity));
  if (patch.pricePerDay !== undefined) patch.pricePerDay = Math.max(1, Number(patch.pricePerDay));
  if (patch.seasonalMultiplier !== undefined) patch.seasonalMultiplier = Math.max(0.5, Number(patch.seasonalMultiplier));

  const updated = dataStore.updateById("halls", hall._id, patch);
  res.json(updated);
});

// POST /api/owner/hall/:hallId/block-date — toggle blocked date on hall calendar
router.post("/hall/:hallId/block-date", protect, (req, res) => {
  const hall = dataStore.findById("halls", req.params.hallId);
  if (!hall) return res.status(404).json({ success: false, message: "Hall not found." });
  if (String(hall.ownerId) !== String(req.user._id) && !isAdminRole(req.user.role)) {
    return res.status(403).json({ success: false, message: "Not authorized." });
  }

  const date = String(req.body?.date || "").trim();
  if (!date) return res.status(400).json({ success: false, message: "Date (YYYY-MM-DD) required." });

  const blocked = Array.isArray(hall.blockedDates) ? [...hall.blockedDates] : [];
  const idx = blocked.indexOf(date);
  let isBlocked = false;
  if (idx >= 0) {
    blocked.splice(idx, 1);
  } else {
    blocked.push(date);
    isBlocked = true;
  }

  const updated = dataStore.updateById("halls", hall._id, { blockedDates: blocked.sort() });
  res.json({ success: true, isBlocked, hall: updated });
});

module.exports = router;
