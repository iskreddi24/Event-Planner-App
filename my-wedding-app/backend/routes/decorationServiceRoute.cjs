const express = require("express");
const router = express.Router();
const dataStore = require("../services/dataStore.cjs");
const { protect, optionalAuth } = require("../middleware/authMiddleware.cjs");
const { isAdminRole } = require("../config/rbac.cjs");

router.post("/", optionalAuth, (req, res) => {
  const { userName, email, phone, eventType, theme, membersCount, date, location, budget, message } = req.body;
  if (!userName || !email || !eventType) {
    return res.status(400).json({ error: "Name, email, and event type are required." });
  }
  const record = dataStore.insert("decorationBookings", {
    userId: req.user?._id || null,
    userName: String(userName).trim(),
    email: String(email).trim(),
    phone: String(phone || ""),
    eventType,
    theme: theme || "Classic Floral",
    membersCount: Number(membersCount || 100),
    date: date || "",
    location: location || "Hyderabad",
    budget: Number(budget || 0),
    message: message || "",
    status: "Pending",
  });
  res.status(201).json({ success: true, message: "Decoration booking created successfully!", booking: record });
});

router.get("/", protect, (req, res) => {
  let list = dataStore.find("decorationBookings", {}, { sort: { createdAt: -1 } });
  if (!isAdminRole(req.user.role)) {
    list = list.filter((b) => String(b.userId) === String(req.user._id) || b.email === req.user.email);
  }
  res.json(list);
});

module.exports = router;
