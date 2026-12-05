const express = require("express");
const router = express.Router();
const dataStore = require("../services/dataStore.cjs");
const { protect, admin, requireRoles } = require("../middleware/authMiddleware.cjs");
const { isAdminRole } = require("../config/rbac.cjs");
const { logAudit } = require("../services/auditService.cjs");
const { notifyUser, notifyAdmins } = require("../services/notificationService.cjs");

const ACTIVE_BLOCKING_STATUSES = ["Confirmed", "In_Progress", "Awaiting_Payment", "Pending_Payment"];

const ALLOWED_STATUSES = [
  "Pending_Approval",
  "Quotation_Pending",
  "Awaiting_Payment",
  "Pending_Payment",
  "Confirmed",
  "In_Progress",
  "Completed",
  "Cancelled",
  "Refund_Pending",
  "Refunded",
];

function isReservationActive(booking) {
  if (!booking) return false;
  if (booking.status === "Confirmed" || booking.status === "In_Progress") return true;
  if (booking.status === "Pending_Payment" || booking.status === "Awaiting_Payment") {
    if (!booking.reservationExpiresAt) return true;
    return new Date(booking.reservationExpiresAt).getTime() > Date.now();
  }
  return false;
}

function slotsConflict(existingSlot, requestedSlot) {
  if (!existingSlot || !requestedSlot) return false;
  if (existingSlot === "Full Day" || requestedSlot === "Full Day") return true;
  return existingSlot === requestedSlot;
}

// Compute authoritative server-side pricing breakdown (NEVER trust client totals)
function calculateServerPricing({ hall, selectedServices = [], guestCount = 100, discountAmount = 0 }) {
  const settings = dataStore.getPlatformSettings();
  const venuePrice = hall ? Math.round(Number(hall.pricePerDay || 0) * Number(hall.seasonalMultiplier || 1)) : 0;

  let servicesTotal = 0;
  const resolvedServices = [];
  for (const svcId of selectedServices) {
    const svc = dataStore.findById("services", svcId);
    if (svc && svc.isActive !== false) {
      const linePrice = svc.unit === "per plate" ? Number(svc.basePrice) * Number(guestCount || 100) : Number(svc.basePrice);
      servicesTotal += linePrice;
      resolvedServices.push({
        serviceId: svc._id,
        title: svc.title,
        category: svc.category,
        amount: linePrice,
      });
    }
  }

  const subtotal = venuePrice + servicesTotal;
  const safeDiscount = Math.min(Math.max(0, Number(discountAmount || 0)), subtotal);
  const taxableAmount = Math.max(0, subtotal - safeDiscount);
  const taxRate = Number(settings?.taxRatePercent || 0);
  const taxAmount = Math.round((taxableAmount * taxRate) / 100);
  const totalAmount = taxableAmount + taxAmount;
  const advancePercent = Number(settings?.advancePaymentPercent || 30);
  const advanceAmount = Math.round((totalAmount * advancePercent) / 100);
  const balanceAmount = Math.max(0, totalAmount - advanceAmount);

  return {
    venuePrice,
    servicesTotal,
    resolvedServices,
    subtotal,
    discountAmount: safeDiscount,
    taxRatePercent: taxRate,
    taxAmount,
    totalAmount,
    advancePercent,
    advanceAmount,
    balanceAmount,
  };
}

// GET /api/booking/locations — unique locations & areas from active halls
router.get("/locations", (req, res) => {
  const halls = dataStore.find("halls", { isAvailable: true });
  const map = new Map();
  for (const h of halls) {
    if (!map.has(h.location)) map.set(h.location, new Set());
    map.get(h.location).add(h.area);
  }
  const locationData = Array.from(map.entries())
    .map(([location, areasSet]) => ({ location, areas: Array.from(areasSet).sort() }))
    .sort((a, b) => a.location.localeCompare(b.location));
  res.json(locationData);
});

// GET /api/booking/halls — discovery search, filter, sort
router.get("/halls", (req, res) => {
  const { location, area, q, minPrice, maxPrice, minCapacity, minRating, eventType, sort } = req.query;
  let halls = dataStore.find("halls", {});

  if (location) halls = halls.filter((h) => h.location?.toLowerCase() === String(location).toLowerCase());
  if (area) halls = halls.filter((h) => h.area?.toLowerCase() === String(area).toLowerCase());
  if (q) {
    const term = String(q).toLowerCase();
    halls = halls.filter(
      (h) =>
        h.hallName?.toLowerCase().includes(term) ||
        h.location?.toLowerCase().includes(term) ||
        h.area?.toLowerCase().includes(term) ||
        (h.facilities || []).some((f) => f.toLowerCase().includes(term))
    );
  }
  if (minPrice) halls = halls.filter((h) => Number(h.pricePerDay) >= Number(minPrice));
  if (maxPrice) halls = halls.filter((h) => Number(h.pricePerDay) <= Number(maxPrice));
  if (minCapacity) halls = halls.filter((h) => Number(h.capacity) >= Number(minCapacity));
  if (minRating) halls = halls.filter((h) => Number(h.rating || 0) >= Number(minRating));
  if (eventType) {
    halls = halls.filter((h) => !h.eventTypes || h.eventTypes.includes(eventType));
  }

  if (sort === "price_asc") halls.sort((a, b) => a.pricePerDay - b.pricePerDay);
  else if (sort === "price_desc") halls.sort((a, b) => b.pricePerDay - a.pricePerDay);
  else if (sort === "rating") halls.sort((a, b) => (b.rating || 0) - (a.rating || 0));
  else if (sort === "capacity") halls.sort((a, b) => b.capacity - a.capacity);

  res.json(halls);
});

// GET /api/booking/services — public catalog discovery for services & packages
router.get("/services", (req, res) => {
  const { category, location, q, maxPrice, minRating, sort } = req.query;
  let services = dataStore.find("services", { isActive: true });

  if (category && category !== "All") {
    services = services.filter((s) => s.category?.toLowerCase() === String(category).toLowerCase());
  }
  if (location && location !== "All") {
    services = services.filter((s) => s.location?.toLowerCase() === String(location).toLowerCase());
  }
  if (q) {
    const term = String(q).toLowerCase();
    services = services.filter(
      (s) =>
        s.title?.toLowerCase().includes(term) ||
        s.description?.toLowerCase().includes(term) ||
        s.category?.toLowerCase().includes(term)
    );
  }
  if (maxPrice) services = services.filter((s) => Number(s.basePrice) <= Number(maxPrice));
  if (minRating) services = services.filter((s) => Number(s.rating || 0) >= Number(minRating));

  if (sort === "price_asc") services.sort((a, b) => a.basePrice - b.basePrice);
  else if (sort === "price_desc") services.sort((a, b) => b.basePrice - a.basePrice);
  else if (sort === "rating") services.sort((a, b) => (b.rating || 0) - (a.rating || 0));

  const packages = dataStore.find("packages", { isActive: true });
  res.json({ success: true, services, packages });
});

// GET /api/booking/availability/:hallId/:date — centralized conflict & blocked-date check
router.get("/availability/:hallId/:date", (req, res) => {
  const { hallId, date } = req.params;
  const normalizedDate = new Date(date).toISOString().split("T")[0];
  const hall = dataStore.findById("halls", hallId);

  if (!hall) {
    return res.status(404).json({ success: false, message: "Function hall not found." });
  }

  const isDateBlocked = Array.isArray(hall.blockedDates) && hall.blockedDates.includes(normalizedDate);
  const bookings = dataStore
    .find("bookings", { hall: hallId, date: normalizedDate })
    .filter(isReservationActive);

  const bookedSlots = isDateBlocked
    ? ["Morning (9 AM - 2 PM)", "Evening (5 PM - 10 PM)", "Full Day"]
    : bookings.map((b) => b.timeSlot);

  res.json({
    hallId,
    date: normalizedDate,
    isDateBlocked,
    bookedSlots: Array.from(new Set(bookedSlots)),
    activeHolds: bookings.filter((b) => b.status === "Pending_Payment" || b.status === "Awaiting_Payment").length,
  });
});

// POST /api/booking/create — authenticated, server-priced, atomic slot-locked booking initiation
router.post("/create", protect, (req, res) => {
  const {
    hall: hallId,
    eventType,
    eventCategory,
    date,
    timeSlot,
    guestCount = 150,
    selectedServices = [],
    customerNotes = "",
    location,
  } = req.body;

  if (!eventType || !date || !timeSlot) {
    return res.status(400).json({ success: false, message: "Event type, date, and time slot are required." });
  }

  const normalizedDate = new Date(date).toISOString().split("T")[0];
  if (isNaN(new Date(normalizedDate).getTime())) {
    return res.status(400).json({ success: false, message: "Invalid event date." });
  }

  const hall = hallId ? dataStore.findById("halls", hallId) : null;
  if (hallId && !hall) {
    return res.status(404).json({ success: false, message: "Selected venue not found." });
  }

  const lockKey = `${hallId || "custom"}:${normalizedDate}`;
  if (!dataStore.acquireSlotLock(lockKey)) {
    return res.status(409).json({
      success: false,
      message: "Another reservation is currently being processed for this date. Please retry in a moment.",
    });
  }

  try {
    if (hall) {
      if (Array.isArray(hall.blockedDates) && hall.blockedDates.includes(normalizedDate)) {
        return res.status(409).json({ success: false, message: "This date is blocked by the venue." });
      }
      const existing = dataStore
        .find("bookings", { hall: hall._id, date: normalizedDate })
        .filter((b) => isReservationActive(b) && slotsConflict(b.timeSlot, timeSlot));

      if (existing.length > 0) {
        return res.status(409).json({
          success: false,
          message: "Selected slot conflicts with an existing booking or active hold.",
        });
      }
    }

    // Authoritative server-side pricing
    const pricing = calculateServerPricing({
      hall,
      selectedServices: Array.isArray(selectedServices) ? selectedServices : [],
      guestCount: Number(guestCount || 150),
    });

    const settings = dataStore.getPlatformSettings();
    const holdMinutes = Number(settings?.reservationHoldMinutes || 20);
    const reservationExpiresAt = new Date(Date.now() + holdMinutes * 60 * 1000).toISOString();
    const referenceNumber = dataStore.generateReference("JUEYM");

    const newBooking = dataStore.insert("bookings", {
      referenceNumber,
      user: req.user._id,
      customerName: req.user.name,
      customerEmail: req.user.email,
      hall: hall ? hall._id : null,
      hallName: hall ? hall.hallName : "Custom Location",
      vendorId: hall?.ownerId || null,
      location: location || hall?.location || "Hyderabad",
      area: hall?.area || "",
      eventCategory: eventCategory || eventType,
      eventType,
      date: normalizedDate,
      timeSlot,
      guestCount: Number(guestCount || 150),
      selectedServices: pricing.resolvedServices,
      pricingBreakdown: pricing,
      totalAmount: pricing.totalAmount,
      advanceAmount: pricing.advanceAmount,
      paidAmount: 0,
      balanceAmount: pricing.totalAmount,
      status: "Awaiting_Payment",
      paymentStatus: "Pending",
      reservationExpiresAt,
      customerNotes: String(customerNotes || "").slice(0, 1000),
      internalNotes: "",
      assignedEventManagerId: null,
      assignedVendorIds: hall?.ownerId ? [String(hall.ownerId)] : [],
      statusHistory: [
        {
          status: "Awaiting_Payment",
          changedBy: req.user.name,
          role: req.user.role,
          note: `Slot held for ${holdMinutes} minutes`,
          timestamp: new Date().toISOString(),
        },
      ],
    });

    logAudit({
      actorId: req.user._id,
      actorName: req.user.name,
      actorRole: req.user.role,
      action: "BOOKING_CREATED",
      entityType: "Booking",
      entityId: newBooking._id,
      details: { referenceNumber, totalAmount: newBooking.totalAmount, date: normalizedDate, timeSlot },
      ip: req.ip,
    });

    notifyUser({
      io: req.io,
      userId: req.user._id,
      title: `Booking Initiated (${referenceNumber})`,
      message: `Slot held for ${newBooking.hallName} on ${normalizedDate}. Complete payment within ${holdMinutes} mins to lock.`,
      type: "info",
      category: "booking",
      link: "/dashboard",
    });

    notifyAdmins({
      io: req.io,
      title: `New Booking ${referenceNumber}`,
      message: `${req.user.name} initiated a ${eventType} booking for ${normalizedDate}.`,
      type: "info",
      category: "booking",
      link: "/admin",
    });

    return res.status(201).json({
      success: true,
      message: "Slot temporarily reserved. Proceed to secure payment.",
      bookingId: newBooking._id,
      referenceNumber: newBooking.referenceNumber,
      amount: newBooking.advanceAmount || newBooking.totalAmount,
      totalAmount: newBooking.totalAmount,
      booking: newBooking,
    });
  } finally {
    dataStore.releaseSlotLock(lockKey);
  }
});

// GET /api/booking/my-bookings — customer's own isolated bookings
router.get("/my-bookings", protect, (req, res) => {
  const bookings = dataStore.find("bookings", { user: req.user._id }, { sort: { createdAt: -1 } });
  res.json({ success: true, bookings });
});

// GET /api/booking/all — Admin / Support / Event Manager view (scoped by role)
router.get("/all", protect, requireRoles("super_admin", "admin", "event_manager", "support"), (req, res) => {
  const { status, location, q } = req.query;
  let bookings = dataStore.find("bookings", {}, { sort: { createdAt: -1 } });

  // Event Managers only see assigned events
  if (req.user.role === "event_manager") {
    bookings = bookings.filter((b) => String(b.assignedEventManagerId) === String(req.user._id));
  }
  if (status && status !== "All") {
    bookings = bookings.filter((b) => b.status === status);
  }
  if (location && location !== "All") {
    bookings = bookings.filter((b) => b.location?.toLowerCase() === String(location).toLowerCase());
  }
  if (q) {
    const term = String(q).toLowerCase();
    bookings = bookings.filter(
      (b) =>
        b.referenceNumber?.toLowerCase().includes(term) ||
        b.customerName?.toLowerCase().includes(term) ||
        b.hallName?.toLowerCase().includes(term) ||
        b.eventType?.toLowerCase().includes(term)
    );
  }

  res.json({ success: true, bookings });
});

// PUT /api/booking/confirm/:bookingId — ONLY confirms after verified payment transaction exists
router.put("/confirm/:bookingId", protect, (req, res) => {
  const booking = dataStore.findById("bookings", req.params.bookingId);
  if (!booking) return res.status(404).json({ success: false, message: "Booking not found." });

  // Ownership check
  if (String(booking.user) !== String(req.user._id) && !isAdminRole(req.user.role)) {
    return res.status(403).json({ success: false, message: "Not authorized to modify this booking." });
  }

  const { paymentIntentId } = req.body;
  const verifiedPayment = dataStore.findOne("payments", {
    bookingId: booking._id,
    status: "Succeeded",
  });

  if (!verifiedPayment && !isAdminRole(req.user.role)) {
    return res.status(402).json({
      success: false,
      message: "Booking cannot be confirmed until a verified server-side payment record exists.",
    });
  }

  // Re-verify conflict right before final lock
  if (booking.hall) {
    const conflicts = dataStore
      .find("bookings", { hall: booking.hall, date: booking.date, status: "Confirmed" })
      .filter((b) => String(b._id) !== String(booking._id) && slotsConflict(b.timeSlot, booking.timeSlot));

    if (conflicts.length > 0) {
      return res.status(409).json({
        success: false,
        message: "Slot was locked by another confirmed booking. Please contact support for refund/reassignment.",
      });
    }
  }

  const history = Array.isArray(booking.statusHistory) ? [...booking.statusHistory] : [];
  history.push({
    status: "Confirmed",
    changedBy: req.user.name,
    role: req.user.role,
    note: verifiedPayment ? `Verified payment ${verifiedPayment.transactionRef}` : "Admin confirmed",
    timestamp: new Date().toISOString(),
  });

  const updated = dataStore.updateById("bookings", booking._id, {
    status: "Confirmed",
    paymentIntentId: paymentIntentId || verifiedPayment?.providerRef || booking.paymentIntentId,
    paymentStatus: booking.paidAmount >= booking.totalAmount ? "Paid" : "Partial",
    statusHistory: history,
  });

  // Auto-provision Event Workspace when booking becomes Confirmed
  const existingWs = dataStore.findOne("workspaces", { bookingId: booking._id });
  if (!existingWs) {
    dataStore.insert("workspaces", {
      bookingId: booking._id,
      referenceNumber: booking.referenceNumber,
      title: `${booking.eventType} — ${booking.customerName}`,
      eventDate: booking.date,
      location: booking.location,
      hallName: booking.hallName,
      customerId: booking.user,
      customerName: booking.customerName,
      assignedEventManagerId: booking.assignedEventManagerId || null,
      assignedVendorIds: booking.assignedVendorIds || [],
      estimatedBudget: booking.totalAmount,
      stage: "Planning",
      timeline: [
        { milestone: "Booking Confirmed", status: "Completed", date: new Date().toISOString() },
        { milestone: "Event Manager Assignment", status: "Pending", date: null },
        { milestone: "Vendor Confirmation & Site Check", status: "Pending", date: null },
        { milestone: "Event Execution", status: "Pending", date: booking.date },
      ],
      notes: [],
    });
  }

  if (req.io) {
    req.io.to(`user:${booking.user}`).emit("booking:updated", updated);
    req.io.to("role:admin").emit("booking:updated", updated);
    if (booking.vendorId) req.io.to(`user:${booking.vendorId}`).emit("booking:updated", updated);
  }

  notifyUser({
    io: req.io,
    userId: booking.user,
    title: `Booking Confirmed (${booking.referenceNumber})`,
    message: `Your ${booking.eventType} on ${booking.date} at ${booking.hallName} is officially confirmed!`,
    type: "success",
    category: "booking",
    link: "/dashboard",
  });

  return res.json({ success: true, message: "Booking confirmed!", booking: updated });
});

// PUT /api/booking/:id/status — Admin/Manager lifecycle update + manager/vendor assignment
router.put("/:id/status", protect, requireRoles("super_admin", "admin", "event_manager"), (req, res) => {
  const booking = dataStore.findById("bookings", req.params.id);
  if (!booking) return res.status(404).json({ success: false, message: "Booking not found." });

  const { status, internalNotes, assignedEventManagerId, note } = req.body;
  if (status && !ALLOWED_STATUSES.includes(status)) {
    return res.status(400).json({ success: false, message: "Invalid booking status." });
  }

  const history = Array.isArray(booking.statusHistory) ? [...booking.statusHistory] : [];
  if (status && status !== booking.status) {
    history.push({
      status,
      changedBy: req.user.name,
      role: req.user.role,
      note: note || `Status updated to ${status}`,
      timestamp: new Date().toISOString(),
    });
  }

  const patch = {
    status: status || booking.status,
    internalNotes: internalNotes !== undefined ? String(internalNotes) : booking.internalNotes,
    assignedEventManagerId:
      assignedEventManagerId !== undefined ? assignedEventManagerId : booking.assignedEventManagerId,
    statusHistory: history,
  };

  const updated = dataStore.updateById("bookings", booking._id, patch);

  // Keep workspace synced if manager assigned
  if (assignedEventManagerId) {
    const ws = dataStore.findOne("workspaces", { bookingId: booking._id });
    if (ws) {
      dataStore.updateById("workspaces", ws._id, { assignedEventManagerId });
    }
    notifyUser({
      io: req.io,
      userId: assignedEventManagerId,
      title: `Event Assigned: ${booking.referenceNumber}`,
      message: `You have been assigned to manage ${booking.eventType} on ${booking.date}.`,
      type: "info",
      category: "operations",
      link: "/operations",
    });
  }

  logAudit({
    actorId: req.user._id,
    actorName: req.user.name,
    actorRole: req.user.role,
    action: "BOOKING_STATUS_UPDATED",
    entityType: "Booking",
    entityId: booking._id,
    details: { from: booking.status, to: updated.status },
    ip: req.ip,
  });

  if (req.io) {
    req.io.to(`user:${booking.user}`).emit("booking:updated", updated);
    req.io.to("role:admin").emit("booking:updated", updated);
  }

  res.json({ success: true, booking: updated });
});

// POST /api/booking/:id/cancel — customer or admin cancellation with configurable refund eligibility
router.post("/:id/cancel", protect, (req, res) => {
  const booking = dataStore.findById("bookings", req.params.id);
  if (!booking) return res.status(404).json({ success: false, message: "Booking not found." });

  if (String(booking.user) !== String(req.user._id) && !isAdminRole(req.user.role)) {
    return res.status(403).json({ success: false, message: "Not authorized to cancel this booking." });
  }

  if (["Completed", "Cancelled", "Refunded"].includes(booking.status)) {
    return res.status(400).json({ success: false, message: `Booking is already ${booking.status}.` });
  }

  const settings = dataStore.getPlatformSettings();
  const policy = settings?.cancellationPolicy || { freeCancelDaysBefore: 14, partialRefundDaysBefore: 7, partialRefundPercent: 50 };
  const daysUntilEvent = Math.ceil((new Date(booking.date).getTime() - Date.now()) / (1000 * 60 * 60 * 24));

  let refundableAmount = 0;
  if (booking.paidAmount > 0) {
    if (daysUntilEvent >= policy.freeCancelDaysBefore) {
      refundableAmount = booking.paidAmount;
    } else if (daysUntilEvent >= policy.partialRefundDaysBefore) {
      refundableAmount = Math.round((booking.paidAmount * policy.partialRefundPercent) / 100);
    }
  }

  const nextStatus = refundableAmount > 0 ? "Refund_Pending" : "Cancelled";
  const history = Array.isArray(booking.statusHistory) ? [...booking.statusHistory] : [];
  history.push({
    status: nextStatus,
    changedBy: req.user.name,
    role: req.user.role,
    note: req.body?.reason || "Cancelled by user",
    timestamp: new Date().toISOString(),
  });

  const updated = dataStore.updateById("bookings", booking._id, {
    status: nextStatus,
    cancellationReason: req.body?.reason || "Cancelled",
    statusHistory: history,
  });

  let refundRecord = null;
  if (refundableAmount > 0) {
    refundRecord = dataStore.insert("refunds", {
      referenceNumber: dataStore.generateReference("REF"),
      bookingId: booking._id,
      bookingRef: booking.referenceNumber,
      userId: booking.user,
      amount: refundableAmount,
      reason: req.body?.reason || "Booking cancellation",
      status: "Pending",
      requestedBy: req.user._id,
    });
  }

  logAudit({
    actorId: req.user._id,
    actorName: req.user.name,
    actorRole: req.user.role,
    action: "BOOKING_CANCELLED",
    entityType: "Booking",
    entityId: booking._id,
    details: { refundableAmount, daysUntilEvent },
    ip: req.ip,
  });

  res.json({ success: true, booking: updated, refund: refundRecord });
});

// POST /api/booking/:id/reschedule — customer requests date/slot change with server availability check
router.post("/:id/reschedule", protect, (req, res) => {
  const booking = dataStore.findById("bookings", req.params.id);
  if (!booking) return res.status(404).json({ success: false, message: "Booking not found." });

  if (String(booking.user) !== String(req.user._id) && !isAdminRole(req.user.role)) {
    return res.status(403).json({ success: false, message: "Not authorized." });
  }

  const { newDate, newTimeSlot } = req.body;
  if (!newDate || !newTimeSlot) {
    return res.status(400).json({ success: false, message: "newDate and newTimeSlot are required." });
  }
  const normalizedDate = new Date(newDate).toISOString().split("T")[0];

  if (booking.hall) {
    const conflicts = dataStore
      .find("bookings", { hall: booking.hall, date: normalizedDate })
      .filter((b) => String(b._id) !== String(booking._id) && isReservationActive(b) && slotsConflict(b.timeSlot, newTimeSlot));
    if (conflicts.length > 0) {
      return res.status(409).json({ success: false, message: "Requested reschedule slot is unavailable." });
    }
  }

  const history = Array.isArray(booking.statusHistory) ? [...booking.statusHistory] : [];
  history.push({
    status: booking.status,
    changedBy: req.user.name,
    role: req.user.role,
    note: `Rescheduled from ${booking.date} (${booking.timeSlot}) to ${normalizedDate} (${newTimeSlot})`,
    timestamp: new Date().toISOString(),
  });

  const updated = dataStore.updateById("bookings", booking._id, {
    date: normalizedDate,
    timeSlot: newTimeSlot,
    statusHistory: history,
  });

  res.json({ success: true, booking: updated });
});

module.exports = router;
module.exports.calculateServerPricing = calculateServerPricing;
