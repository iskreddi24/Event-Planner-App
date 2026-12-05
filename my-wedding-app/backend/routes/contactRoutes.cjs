const express = require("express");
const router = express.Router();
const dataStore = require("../services/dataStore.cjs");
const { protect, admin, optionalAuth } = require("../middleware/authMiddleware.cjs");
const { isAdminRole } = require("../config/rbac.cjs");

router.post("/", optionalAuth, (req, res) => {
  const { name, email, message, phone, eventType, eventDate, eventLocation, profession } = req.body;
  if (!name || !email || !message) {
    return res.status(400).json({ message: "Please fill all required fields." });
  }

  const newContact = dataStore.insert("contacts", {
    name: String(name).trim(),
    email: String(email).trim(),
    message: String(message).trim(),
    phone: phone || "",
    eventType: eventType || "General Inquiry",
    eventDate: eventDate || "",
    eventLocation: eventLocation || "",
    profession: profession || "",
    userId: req.user?._id || null,
    status: "Pending",
    submittedAt: new Date().toISOString(),
  });

  // Auto-capture into Enterprise CRM Lead Pipeline
  dataStore.insert("leads", {
    leadRef: dataStore.generateReference("LEAD"),
    customerId: req.user?._id || null,
    name: newContact.name,
    email: newContact.email,
    phone: newContact.phone,
    eventType: newContact.eventType,
    eventDate: newContact.eventDate,
    location: newContact.eventLocation || "Hyderabad",
    source: "Contact Form",
    stage: "New Lead",
    priority: "Medium",
    estimatedValue: 0,
    notes: [{ text: newContact.message, author: newContact.name, createdAt: new Date().toISOString() }],
  });

  res.status(201).json({ success: true, message: "Inquiry submitted successfully!", newContact });
});

router.get("/", protect, admin, (req, res) => {
  const contacts = dataStore.find("contacts", {}, { sort: { createdAt: -1 } });
  res.json(contacts);
});

router.get("/my-bookings", protect, (req, res) => {
  const bookings = dataStore.find("contacts", { userId: req.user._id }, { sort: { createdAt: -1 } });
  res.json(bookings);
});

router.put("/:id/status", protect, admin, (req, res) => {
  const { status } = req.body;
  if (!["Pending", "Contacted", "Completed"].includes(status)) {
    return res.status(400).json({ message: "Invalid status value." });
  }
  const updated = dataStore.updateById("contacts", req.params.id, { status });
  if (!updated) return res.status(404).json({ message: "Inquiry not found." });
  res.json({ message: "Status updated!", updatedBooking: updated });
});

router.delete("/:id", protect, (req, res) => {
  const existing = dataStore.findById("contacts", req.params.id);
  if (!existing) return res.status(404).json({ message: "Record not found." });
  if (String(existing.userId) !== String(req.user._id) && !isAdminRole(req.user.role)) {
    return res.status(403).json({ message: "Not authorized to delete this record." });
  }
  dataStore.deleteById("contacts", req.params.id);
  res.json({ message: "Deleted successfully." });
});

module.exports = router;