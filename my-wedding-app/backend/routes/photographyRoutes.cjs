const express = require("express");
const router = express.Router();
const dataStore = require("../services/dataStore.cjs");
const { protect, admin } = require("../middleware/authMiddleware.cjs");
const { isAdminRole } = require("../config/rbac.cjs");

router.post("/", protect, (req, res) => {
  const { userName, email, phone, eventType, packageType, durationHours, date, location, budget, message } = req.body;
  if (!eventType || !packageType || !date || !location) {
    return res.status(400).json({ message: "Please include all required fields." });
  }
  const booking = dataStore.insert("photographyBookings", {
    userId: req.user._id,
    userName: userName || req.user.name,
    email: email || req.user.email,
    phone: phone || "",
    eventType,
    packageType,
    durationHours: Math.max(1, Number(durationHours || 4)),
    date,
    location,
    budget: Number(budget || 0),
    message: message || "",
    status: "Pending",
  });
  res.status(201).json(booking);
});

router.get("/user/:userId", protect, (req, res) => {
  if (String(req.params.userId) !== String(req.user._id) && !isAdminRole(req.user.role)) {
    return res.status(403).json({ message: "Not authorized to view these bookings." });
  }
  res.json(dataStore.find("photographyBookings", { userId: req.params.userId }, { sort: { createdAt: -1 } }));
});

router.get("/", protect, admin, (req, res) => {
  res.json(dataStore.find("photographyBookings", {}, { sort: { createdAt: -1 } }));
});

router.put("/:id/status", protect, admin, (req, res) => {
  const { status } = req.body;
  if (!["Pending", "Contacted", "Confirmed", "Cancelled", "Completed"].includes(status)) {
    return res.status(400).json({ message: "Invalid status." });
  }
  const updated = dataStore.updateById("photographyBookings", req.params.id, { status });
  if (!updated) return res.status(404).json({ message: "Booking not found." });
  res.json(updated);
});

module.exports = router;
