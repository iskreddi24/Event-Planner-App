const express = require("express");
const router = express.Router();
const bcrypt = require("bcryptjs");
const dataStore = require("../services/dataStore.cjs");
const { protect, admin, superAdmin } = require("../middleware/authMiddleware.cjs");
const { sanitizeUserForClient } = require("../config/security.cjs");
const { logAudit } = require("../services/auditService.cjs");
const { notifyUser } = require("../services/notificationService.cjs");

// GET /api/admin/overview — real database-computed executive KPIs (zero fabricated stats)
router.get("/overview", protect, admin, (req, res) => {
  const users = dataStore.find("users", {});
  const customers = users.filter((u) => ["customer", "user"].includes(u.role));
  const vendors = dataStore.find("vendors", {});
  const bookings = dataStore.find("bookings", {});
  const vipBookings = dataStore.find("vipBookings", {});
  const orders = dataStore.find("orders", {});
  const payments = dataStore.find("payments", {});
  const refunds = dataStore.find("refunds", {});
  const expenses = dataStore.find("expenses", {});
  const leads = dataStore.find("leads", {});
  const tickets = dataStore.find("tickets", {});

  const succeededPayments = payments.filter((p) => p.status === "Succeeded");
  const bookingRevenue = succeededPayments
    .filter((p) => p.bookingId)
    .reduce((s, p) => s + Number(p.amount || 0), 0);
  const storeRevenue = succeededPayments
    .filter((p) => p.orderId)
    .reduce((s, p) => s + Number(p.amount || 0), 0);
  const totalRevenue = bookingRevenue + storeRevenue;

  const totalExpenses = expenses.reduce((s, e) => s + Number(e.amount || 0), 0);
  const totalRefunds = refunds
    .filter((r) => ["Approved", "Processed"].includes(r.status))
    .reduce((s, r) => s + Number(r.amount || 0), 0);
  const outstandingPayments = bookings
    .filter((b) => !["Cancelled", "Refunded"].includes(b.status))
    .reduce((s, b) => s + Number(b.balanceAmount || 0), 0);

  const settings = dataStore.getPlatformSettings();
  const commissionRate = Number(settings?.commissionRatePercent || 10);
  const vendorCommissions = Math.round((bookingRevenue * commissionRate) / 100);
  const netProfit = totalRevenue - totalExpenses - totalRefunds;

  // Groupings for real analytics charts
  const revenueByCategory = {};
  const revenueByLocation = {};
  const bookingsByStatus = {};

  for (const b of bookings) {
    bookingsByStatus[b.status] = (bookingsByStatus[b.status] || 0) + 1;
    const paid = Number(b.paidAmount || 0);
    if (paid > 0) {
      revenueByCategory[b.eventType || "Other"] = (revenueByCategory[b.eventType || "Other"] || 0) + paid;
      revenueByLocation[b.location || "Other"] = (revenueByLocation[b.location || "Other"] || 0) + paid;
    }
  }

  const today = new Date().toISOString().split("T")[0];
  const upcomingEvents = bookings.filter((b) => b.status === "Confirmed" && b.date >= today).length;

  res.json({
    success: true,
    kpis: {
      totalCustomers: customers.length,
      totalVendors: vendors.length,
      pendingVendorApprovals: vendors.filter((v) => v.verificationStatus === "Pending_Verification").length,
      totalBookings: bookings.length + vipBookings.length,
      pendingBookings: bookings.filter((b) => ["Pending_Approval", "Awaiting_Payment", "Pending_Payment"].includes(b.status)).length,
      confirmedBookings: bookings.filter((b) => ["Confirmed", "In_Progress", "Completed"].includes(b.status)).length,
      upcomingEvents,
      totalOrders: orders.length,
      totalRevenue,
      bookingRevenue,
      storeRevenue,
      vendorCommissions,
      totalExpenses,
      totalRefunds,
      outstandingPayments,
      netProfit,
      newLeads: leads.filter((l) => l.stage === "New Lead").length,
      totalLeads: leads.length,
      openTickets: tickets.filter((t) => t.status !== "Resolved" && t.status !== "Closed").length,
    },
    analytics: {
      revenueByCategory,
      revenueByLocation,
      bookingsByStatus,
      leadConversionRate:
        leads.length > 0
          ? Math.round((leads.filter((l) => l.stage === "Converted").length / leads.length) * 100)
          : 0,
    },
  });
});

// ======================== USER, EMPLOYEE & RBAC MANAGEMENT ========================

router.get("/users", protect, admin, (req, res) => {
  const users = dataStore.find("users", {}, { sort: { createdAt: -1 } }).map(sanitizeUserForClient);
  res.json({ success: true, users });
});

// POST /api/admin/staff — Super Admin creates Admin / Event Manager / Support accounts
router.post("/staff", protect, superAdmin, async (req, res) => {
  const { name, email, password, role, phone = "" } = req.body;
  const allowedStaffRoles = ["admin", "event_manager", "support"];
  if (!name || !email || !password || String(password).length < 8 || !allowedStaffRoles.includes(role)) {
    return res.status(400).json({
      success: false,
      message: "Name, email, password (8+ chars), and valid staff role (admin, event_manager, support) required.",
    });
  }

  const normalizedEmail = String(email).toLowerCase().trim();
  if (dataStore.findOne("users", { email: normalizedEmail })) {
    return res.status(400).json({ success: false, message: "Email already in use." });
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const staff = dataStore.insert("users", {
    name: String(name).trim(),
    email: normalizedEmail,
    phone,
    password: passwordHash,
    role,
    status: "active",
    emailVerified: true,
    savedItems: [],
  });

  logAudit({
    actorId: req.user._id,
    actorName: req.user.name,
    actorRole: req.user.role,
    action: "STAFF_CREATED",
    entityType: "User",
    entityId: staff._id,
    details: { role, email: normalizedEmail },
    ip: req.ip,
  });

  res.status(201).json({ success: true, user: sanitizeUserForClient(staff) });
});

// PUT /api/admin/users/:id/status — Suspend / activate user (Super Admin required to modify admins)
router.put("/users/:id/status", protect, admin, (req, res) => {
  const target = dataStore.findById("users", req.params.id);
  if (!target) return res.status(404).json({ success: false, message: "User not found." });

  if (["super_admin", "admin"].includes(target.role) && req.user.role !== "super_admin") {
    return res.status(403).json({ success: false, message: "Only Super Administrators can modify administrator accounts." });
  }

  const { status, role } = req.body;
  const patch = {};
  if (status && ["active", "suspended"].includes(status)) patch.status = status;
  if (role && req.user.role === "super_admin" && ["customer", "vendor", "event_manager", "support", "admin"].includes(role)) {
    patch.role = role;
  }

  const updated = dataStore.updateById("users", target._id, patch);
  logAudit({
    actorId: req.user._id,
    actorName: req.user.name,
    actorRole: req.user.role,
    action: "USER_UPDATED",
    entityType: "User",
    entityId: target._id,
    details: patch,
    ip: req.ip,
  });

  res.json({ success: true, user: sanitizeUserForClient(updated) });
});

// ======================== VENDOR VERIFICATION ========================

router.get("/vendors", protect, admin, (req, res) => {
  const vendors = dataStore.find("vendors", {}, { sort: { createdAt: -1 } });
  res.json({ success: true, vendors });
});

router.put("/vendors/:id/verify", protect, admin, (req, res) => {
  const vendor = dataStore.findById("vendors", req.params.id);
  if (!vendor) return res.status(404).json({ success: false, message: "Vendor not found." });

  const { verificationStatus, commissionRatePercent } = req.body;
  if (!["Approved", "Rejected", "Suspended", "Pending_Verification"].includes(verificationStatus)) {
    return res.status(400).json({ success: false, message: "Invalid verification status." });
  }

  const updated = dataStore.updateById("vendors", vendor._id, {
    verificationStatus,
    commissionRatePercent:
      commissionRatePercent !== undefined ? Number(commissionRatePercent) : vendor.commissionRatePercent,
    verifiedAt: verificationStatus === "Approved" ? new Date().toISOString() : vendor.verifiedAt,
    verifiedBy: req.user._id,
  });

  // Sync hall verification flag
  const halls = dataStore.find("halls", { vendorId: vendor._id });
  for (const h of halls) {
    dataStore.updateById("halls", h._id, { isVerified: verificationStatus === "Approved" });
  }

  notifyUser({
    io: req.io,
    userId: vendor.userId,
    title: `Vendor Verification: ${verificationStatus}`,
    message: `Your vendor account "${vendor.businessName}" has been updated to ${verificationStatus}.`,
    type: verificationStatus === "Approved" ? "success" : "warning",
    category: "vendor",
    link: "/owner/dashboard",
  });

  logAudit({
    actorId: req.user._id,
    actorName: req.user.name,
    actorRole: req.user.role,
    action: "VENDOR_VERIFIED",
    entityType: "Vendor",
    entityId: vendor._id,
    details: { verificationStatus },
    ip: req.ip,
  });

  res.json({ success: true, vendor: updated });
});

// ======================== COUPONS & PROMOTIONS ========================

router.get("/coupons", protect, admin, (req, res) => {
  res.json({ success: true, coupons: dataStore.find("coupons", {}, { sort: { createdAt: -1 } }) });
});

router.post("/coupons", protect, admin, (req, res) => {
  const { code, description = "", discountType = "percent", discountValue, maxDiscount = 0, minOrderAmount = 0, usageLimit = 100, expiresAt } = req.body;
  const cleanCode = String(code || "").trim().toUpperCase();
  if (!cleanCode || !discountValue || Number(discountValue) <= 0) {
    return res.status(400).json({ success: false, message: "Coupon code and positive discountValue required." });
  }
  if (dataStore.findOne("coupons", { code: cleanCode })) {
    return res.status(400).json({ success: false, message: "Coupon code already exists." });
  }

  const coupon = dataStore.insert("coupons", {
    code: cleanCode,
    description,
    discountType,
    discountValue: Number(discountValue),
    maxDiscount: Number(maxDiscount || 0),
    minOrderAmount: Number(minOrderAmount || 0),
    usageLimit: Number(usageLimit || 100),
    usedCount: 0,
    expiresAt: expiresAt || new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
    isActive: true,
  });

  res.status(201).json({ success: true, coupon });
});

// ======================== PLATFORM SETTINGS (SUPER ADMIN) ========================

router.get("/settings", protect, admin, (req, res) => {
  const s = { ...dataStore.getPlatformSettings() };
  delete s.superAdminClaimHash;
  res.json({ success: true, settings: s });
});

router.put("/settings", protect, superAdmin, (req, res) => {
  const current = dataStore.getPlatformSettings();
  const allowed = [
    "companyLegalName",
    "companyMotto",
    "companyAddress",
    "companyEmail",
    "companyPhone",
    "taxLabel",
    "taxRegistrationId",
    "taxRatePercent",
    "commissionRatePercent",
    "advancePaymentPercent",
    "reservationHoldMinutes",
    "cancellationPolicy",
    "serviceLocations",
  ];
  const patch = {};
  for (const k of allowed) {
    if (req.body[k] !== undefined) patch[k] = req.body[k];
  }
  const updated = dataStore.updateById("settings", current._id, patch);
  const safe = { ...updated };
  delete safe.superAdminClaimHash;

  logAudit({
    actorId: req.user._id,
    actorName: req.user.name,
    actorRole: req.user.role,
    action: "PLATFORM_SETTINGS_UPDATED",
    entityType: "Settings",
    entityId: current._id,
    details: Object.keys(patch),
    ip: req.ip,
  });

  res.json({ success: true, settings: safe });
});

// ======================== AUDIT LOGS & CSV EXPORT ========================

router.get("/audit-logs", protect, admin, (req, res) => {
  const logs = dataStore.find("auditLogs", {}, { sort: { createdAt: -1 }, limit: 200 });
  res.json({ success: true, logs });
});

router.get("/export/bookings.csv", protect, admin, (req, res) => {
  const bookings = dataStore.find("bookings", {}, { sort: { createdAt: -1 } });
  const header = "Reference,Customer,EventType,Hall,Location,Date,Slot,Status,TotalAmount,PaidAmount,Balance\n";
  const rows = bookings
    .map((b) =>
      [
        b.referenceNumber,
        `"${String(b.customerName || "").replace(/"/g, '""')}"`,
        `"${String(b.eventType || "").replace(/"/g, '""')}"`,
        `"${String(b.hallName || "").replace(/"/g, '""')}"`,
        `"${String(b.location || "").replace(/"/g, '""')}"`,
        b.date,
        `"${String(b.timeSlot || "").replace(/"/g, '""')}"`,
        b.status,
        b.totalAmount,
        b.paidAmount,
        b.balanceAmount,
      ].join(",")
    )
    .join("\n");

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="jueym-bookings-report.csv"');
  res.send(header + rows);
});

// ======================== PUBLIC CMS PAGES ========================

router.get("/cms/:slug", (req, res) => {
  const page = dataStore.findOne("cmsPages", { slug: req.params.slug });
  if (!page) return res.status(404).json({ success: false, message: "Page not found." });
  res.json({ success: true, page });
});

module.exports = router;
