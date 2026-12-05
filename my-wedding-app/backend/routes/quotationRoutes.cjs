const express = require("express");
const router = express.Router();
const dataStore = require("../services/dataStore.cjs");
const { protect, requireRoles } = require("../middleware/authMiddleware.cjs");
const { isAdminRole, isVendorRole } = require("../config/rbac.cjs");
const { logAudit } = require("../services/auditService.cjs");
const { notifyUser, notifyAdmins } = require("../services/notificationService.cjs");

function computeQuotationTotals(components = {}, discount = 0, platformFee = 0) {
  const settings = dataStore.getPlatformSettings();
  const venuePrice = Math.max(0, Number(components.venuePrice || 0));
  const decorationCharges = Math.max(0, Number(components.decorationCharges || 0));
  const photographyCharges = Math.max(0, Number(components.photographyCharges || 0));
  const cateringCharges = Math.max(0, Number(components.cateringCharges || 0));
  const equipmentRental = Math.max(0, Number(components.equipmentRental || 0));
  const transportation = Math.max(0, Number(components.transportation || 0));
  const additionalServices = Math.max(0, Number(components.additionalServices || 0));

  const subtotal =
    venuePrice +
    decorationCharges +
    photographyCharges +
    cateringCharges +
    equipmentRental +
    transportation +
    additionalServices;

  const safeDiscount = Math.min(Math.max(0, Number(discount || 0)), subtotal);
  const safePlatformFee = Math.max(0, Number(platformFee || 0));
  const taxable = Math.max(0, subtotal - safeDiscount + safePlatformFee);
  const taxRatePercent = Number(settings?.taxRatePercent || 0);
  const taxAmount = Math.round((taxable * taxRatePercent) / 100);
  const grandTotal = taxable + taxAmount;
  const advancePercent = Number(settings?.advancePaymentPercent || 30);
  const advancePayment = Math.round((grandTotal * advancePercent) / 100);
  const remainingBalance = Math.max(0, grandTotal - advancePayment);

  return {
    components: {
      venuePrice,
      decorationCharges,
      photographyCharges,
      cateringCharges,
      equipmentRental,
      transportation,
      additionalServices,
    },
    subtotal,
    discount: safeDiscount,
    platformFee: safePlatformFee,
    taxRatePercent,
    taxAmount,
    grandTotal,
    advancePercent,
    advancePayment,
    remainingBalance,
  };
}

// POST /api/quotations/request — customer requests custom event quotation
router.post("/request", protect, (req, res) => {
  const {
    eventType,
    eventDate,
    location,
    guestCount = 200,
    hallId,
    selectedServiceIds = [],
    requirements = "",
    estimatedComponents = {},
  } = req.body;

  if (!eventType || !eventDate || !location) {
    return res.status(400).json({ success: false, message: "Event type, date, and location are required." });
  }

  const hall = hallId ? dataStore.findById("halls", hallId) : null;
  const services = (Array.isArray(selectedServiceIds) ? selectedServiceIds : [])
    .map((id) => dataStore.findById("services", id))
    .filter(Boolean);

  // Derive initial server-validated component estimates from real catalog
  const derivedComponents = {
    venuePrice: hall ? Number(hall.pricePerDay || 0) : Number(estimatedComponents.venuePrice || 0),
    decorationCharges: services
      .filter((s) => s.category === "Decoration")
      .reduce((acc, s) => acc + Number(s.basePrice || 0), 0) || Number(estimatedComponents.decorationCharges || 0),
    photographyCharges: services
      .filter((s) => s.category === "Photography")
      .reduce((acc, s) => acc + Number(s.basePrice || 0), 0) || Number(estimatedComponents.photographyCharges || 0),
    cateringCharges: services
      .filter((s) => s.category === "Catering")
      .reduce((acc, s) => acc + (s.unit === "per plate" ? Number(s.basePrice) * Number(guestCount) : Number(s.basePrice)), 0) || Number(estimatedComponents.cateringCharges || 0),
    equipmentRental: Number(estimatedComponents.equipmentRental || 0),
    transportation: Number(estimatedComponents.transportation || 0),
    additionalServices: services
      .filter((s) => !["Decoration", "Photography", "Catering"].includes(s.category))
      .reduce((acc, s) => acc + Number(s.basePrice || 0), 0),
  };

  const totals = computeQuotationTotals(derivedComponents, 0, 0);
  const quoteNumber = dataStore.generateReference("QTN");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  const quotation = dataStore.insert("quotations", {
    quoteNumber,
    customerId: req.user._id,
    customerName: req.user.name,
    customerEmail: req.user.email,
    eventType,
    eventDate: new Date(eventDate).toISOString().split("T")[0],
    location,
    guestCount: Number(guestCount || 200),
    hallId: hall?._id || null,
    hallName: hall?.hallName || "To be finalized",
    selectedServices: services.map((s) => ({ id: s._id, title: s.title, category: s.category, basePrice: s.basePrice })),
    requirements: String(requirements || "").slice(0, 2000),
    status: "Requested",
    version: 1,
    ...totals,
    expiresAt,
    versions: [{ version: 1, totals, note: "Initial customer request", timestamp: new Date().toISOString() }],
  });

  // Also create a CRM lead automatically for sales tracking
  dataStore.insert("leads", {
    leadRef: dataStore.generateReference("LEAD"),
    customerId: req.user._id,
    name: req.user.name,
    email: req.user.email,
    eventType,
    eventDate: quotation.eventDate,
    location,
    source: "Quotation Builder",
    stage: "Qualified",
    priority: totals.grandTotal >= 200000 ? "High" : "Medium",
    estimatedValue: totals.grandTotal,
    quotationId: quotation._id,
    notes: [{ text: `Auto-created from Quotation ${quoteNumber}`, author: "System", createdAt: new Date().toISOString() }],
  });

  notifyAdmins({
    io: req.io,
    title: `New Quotation Request ${quoteNumber}`,
    message: `${req.user.name} requested a custom ${eventType} quotation (${location}).`,
    type: "info",
    category: "quotation",
    link: "/admin",
  });

  res.status(201).json({ success: true, quotation });
});

// GET /api/quotations — role-scoped listing
router.get("/", protect, (req, res) => {
  let list = dataStore.find("quotations", {}, { sort: { createdAt: -1 } });
  if (!isAdminRole(req.user.role) && !isVendorRole(req.user.role)) {
    list = list.filter((q) => String(q.customerId) === String(req.user._id));
  }
  res.json({ success: true, quotations: list });
});

// PUT /api/quotations/:id/prepare — Admin or Vendor prepares/revises itemized quote (server-calculated)
router.put("/:id/prepare", protect, requireRoles("super_admin", "admin", "vendor", "hallOwner"), (req, res) => {
  const quote = dataStore.findById("quotations", req.params.id);
  if (!quote) return res.status(404).json({ success: false, message: "Quotation not found." });

  const { components, discount = 0, platformFee = 0, note = "Updated quotation prepared", validDays = 7 } = req.body;
  const totals = computeQuotationTotals(components || quote.components, discount, platformFee);
  const nextVersion = Number(quote.version || 1) + 1;
  const versions = Array.isArray(quote.versions) ? [...quote.versions] : [];
  versions.push({
    version: nextVersion,
    preparedBy: req.user.name,
    totals,
    note,
    timestamp: new Date().toISOString(),
  });

  const updated = dataStore.updateById("quotations", quote._id, {
    ...totals,
    version: nextVersion,
    versions,
    status: "Sent",
    preparedBy: req.user._id,
    expiresAt: new Date(Date.now() + Number(validDays) * 24 * 60 * 60 * 1000).toISOString(),
  });

  notifyUser({
    io: req.io,
    userId: quote.customerId,
    title: `Quotation Ready (${quote.quoteNumber})`,
    message: `Your custom quotation v${nextVersion} (₹${totals.grandTotal.toLocaleString("en-IN")}) is ready for review.`,
    type: "success",
    category: "quotation",
    link: "/dashboard",
  });

  logAudit({
    actorId: req.user._id,
    actorName: req.user.name,
    actorRole: req.user.role,
    action: "QUOTATION_SENT",
    entityType: "Quotation",
    entityId: quote._id,
    details: { version: nextVersion, grandTotal: totals.grandTotal },
    ip: req.ip,
  });

  res.json({ success: true, quotation: updated });
});

// POST /api/quotations/:id/respond — Customer accepts, rejects, or requests modifications
router.post("/:id/respond", protect, (req, res) => {
  const quote = dataStore.findById("quotations", req.params.id);
  if (!quote) return res.status(404).json({ success: false, message: "Quotation not found." });

  if (String(quote.customerId) !== String(req.user._id) && !isAdminRole(req.user.role)) {
    return res.status(403).json({ success: false, message: "Not authorized to respond to this quotation." });
  }

  const { action, note = "", timeSlot = "Full Day" } = req.body;
  if (!["accept", "reject", "modify"].includes(action)) {
    return res.status(400).json({ success: false, message: "Action must be accept, reject, or modify." });
  }

  if (action === "accept" && quote.expiresAt && new Date(quote.expiresAt).getTime() < Date.now()) {
    return res.status(400).json({ success: false, message: "This quotation has expired. Please request a revised quote." });
  }

  let booking = null;
  let newStatus = action === "accept" ? "Accepted" : action === "reject" ? "Rejected" : "Modification_Requested";

  if (action === "accept") {
    // Convert accepted quotation into an official Booking awaiting advance payment
    const referenceNumber = dataStore.generateReference("JUEYM");
    const holdMinutes = Number(dataStore.getPlatformSettings()?.reservationHoldMinutes || 20);
    booking = dataStore.insert("bookings", {
      referenceNumber,
      quotationId: quote._id,
      quoteNumber: quote.quoteNumber,
      user: quote.customerId,
      customerName: quote.customerName,
      customerEmail: quote.customerEmail,
      hall: quote.hallId,
      hallName: quote.hallName,
      location: quote.location,
      eventCategory: quote.eventType,
      eventType: quote.eventType,
      date: quote.eventDate,
      timeSlot,
      guestCount: quote.guestCount,
      selectedServices: quote.selectedServices,
      pricingBreakdown: {
        components: quote.components,
        subtotal: quote.subtotal,
        discountAmount: quote.discount,
        taxRatePercent: quote.taxRatePercent,
        taxAmount: quote.taxAmount,
        totalAmount: quote.grandTotal,
        advanceAmount: quote.advancePayment,
        balanceAmount: quote.remainingBalance,
      },
      totalAmount: quote.grandTotal,
      advanceAmount: quote.advancePayment,
      paidAmount: 0,
      balanceAmount: quote.grandTotal,
      status: "Awaiting_Payment",
      paymentStatus: "Pending",
      reservationExpiresAt: new Date(Date.now() + holdMinutes * 60 * 1000).toISOString(),
      customerNotes: quote.requirements,
      statusHistory: [
        {
          status: "Awaiting_Payment",
          changedBy: req.user.name,
          role: req.user.role,
          note: `Converted from accepted quotation ${quote.quoteNumber}`,
          timestamp: new Date().toISOString(),
        },
      ],
    });
    newStatus = "Converted";
  }

  const updated = dataStore.updateById("quotations", quote._id, {
    status: newStatus,
    customerResponseNote: note,
    convertedBookingId: booking?._id || quote.convertedBookingId || null,
  });

  notifyAdmins({
    io: req.io,
    title: `Quotation ${quote.quoteNumber} ${newStatus}`,
    message: `${req.user.name} responded (${action}) to quotation ${quote.quoteNumber}.`,
    type: action === "accept" ? "success" : "warning",
    category: "quotation",
    link: "/admin",
  });

  res.json({ success: true, quotation: updated, booking });
});

module.exports = router;
