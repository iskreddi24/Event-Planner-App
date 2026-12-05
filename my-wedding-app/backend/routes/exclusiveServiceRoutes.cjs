const express = require("express");
const router = express.Router();
const dataStore = require("../services/dataStore.cjs");
const { protect, admin } = require("../middleware/authMiddleware.cjs");
const { isAdminRole } = require("../config/rbac.cjs");

router.post("/", protect, (req, res) => {
  const { userName, email, phone, serviceType, date, targetPerson, serviceLocation, goldWeight, rentalDurationDays, budget, message } = req.body;
  if (!serviceType) {
    return res.status(400).json({ message: "Service type is required." });
  }
  const record = dataStore.insert("exclusiveBookings", {
    userId: req.user._id,
    userName: userName || req.user.name,
    email: email || req.user.email,
    phone: phone || "",
    serviceType,
    date: date || "",
    targetPerson: targetPerson || "",
    serviceLocation: serviceLocation || "",
    goldWeight: goldWeight ? Number(goldWeight) : undefined,
    rentalDurationDays: rentalDurationDays ? Number(rentalDurationDays) : undefined,
    budget: Number(budget || 0),
    message: message || "",
    status: "Pending",
  });
  res.status(201).json({ success: true, message: "Exclusive service request submitted!", booking: record });
});

router.get("/", protect, admin, (req, res) => {
  res.json(dataStore.find("exclusiveBookings", {}, { sort: { createdAt: -1 } }));
});

router.get("/user/:id", protect, (req, res) => {
  if (String(req.params.id) !== String(req.user._id) && !isAdminRole(req.user.role)) {
    return res.status(403).json({ message: "Not authorized to view these bookings." });
  }
  res.json(dataStore.find("exclusiveBookings", { userId: req.params.id }, { sort: { createdAt: -1 } }));
});

module.exports = router;