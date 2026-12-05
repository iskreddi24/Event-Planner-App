const express = require("express");
const router = express.Router();
const dataStore = require("../services/dataStore.cjs");
const { protect, admin } = require("../middleware/authMiddleware.cjs");
const { isAdminRole } = require("../config/rbac.cjs");

router.post("/book", protect, (req, res) => {
  const { weddingDate, city, guestCount, totalBudget, selectedVenue, requiredServices } = req.body;
  if (!weddingDate || !city || !guestCount || !totalBudget || !selectedVenue?.name) {
    return res.status(400).json({ message: "Missing required VIP booking details." });
  }

  const vipBooking = dataStore.insert("vipBookings", {
    referenceNumber: dataStore.generateReference("VIP"),
    userId: { _id: req.user._id, name: req.user.name, email: req.user.email },
    ownerUserId: req.user._id,
    weddingDate,
    city,
    guestCount: Number(guestCount),
    totalBudget: Number(totalBudget),
    selectedVenue,
    requiredServices: requiredServices || {},
    status: "Pending Quote",
    finalQuotedAmount: 0,
    paymentStatus: "Pending",
  });

  if (req.io) req.io.to("role:admin").emit("vipBookingAdded", vipBooking);

  res.status(201).json({
    success: true,
    message: "VIP booking submitted successfully!",
    booking: vipBooking,
  });
});

router.get("/", protect, admin, (req, res) => {
  res.json(dataStore.find("vipBookings", {}, { sort: { createdAt: -1 } }));
});

router.put("/:id/status", protect, admin, (req, res) => {
  const booking = dataStore.findById("vipBookings", req.params.id);
  if (!booking) return res.status(404).json({ message: "VIP booking not found." });

  const { status, finalQuotedAmount, paymentStatus } = req.body;
  const updated = dataStore.updateById("vipBookings", booking._id, {
    status: status || booking.status,
    finalQuotedAmount: finalQuotedAmount !== undefined ? Number(finalQuotedAmount) : booking.finalQuotedAmount,
    paymentStatus: paymentStatus || booking.paymentStatus,
  });

  if (req.io) {
    req.io.to("role:admin").emit("vipBookingUpdated", updated);
    if (booking.ownerUserId) req.io.to(`user:${booking.ownerUserId}`).emit("vipBookingUpdated", updated);
  }
  res.json({ success: true, message: "VIP booking updated", data: updated });
});

router.get("/bookings/:userId", protect, (req, res) => {
  if (String(req.params.userId) !== String(req.user._id) && !isAdminRole(req.user.role)) {
    return res.status(403).json({ message: "Not authorized to view these VIP bookings." });
  }
  const list = dataStore.find("vipBookings", { ownerUserId: req.params.userId }, { sort: { createdAt: -1 } });
  res.json(list);
});

module.exports = router;