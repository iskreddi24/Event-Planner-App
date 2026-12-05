const express = require("express");
const router = express.Router();
const dataStore = require("../services/dataStore.cjs");
const { protect, requireRoles } = require("../middleware/authMiddleware.cjs");
const { isAdminRole } = require("../config/rbac.cjs");
const { notifyUser, notifyAdmins } = require("../services/notificationService.cjs");

const LEAD_STAGES = [
  "New Lead",
  "Contacted",
  "Qualified",
  "Quotation Sent",
  "Negotiation",
  "Converted",
  "Lost",
];

// ======================== CRM LEADS ========================

router.get("/leads", protect, requireRoles("super_admin", "admin", "support"), (req, res) => {
  const { stage, priority } = req.query;
  let leads = dataStore.find("leads", {}, { sort: { createdAt: -1 } });
  if (stage && stage !== "All") leads = leads.filter((l) => l.stage === stage);
  if (priority && priority !== "All") leads = leads.filter((l) => l.priority === priority);
  res.json({ success: true, leads, stages: LEAD_STAGES });
});

router.post("/leads", protect, requireRoles("super_admin", "admin", "support"), (req, res) => {
  const { name, email, phone = "", eventType = "Wedding", location = "Hyderabad", source = "Direct", priority = "Medium", estimatedValue = 0, followUpDate = "" } = req.body;
  if (!name || !email) return res.status(400).json({ success: false, message: "Lead name and email required." });

  const lead = dataStore.insert("leads", {
    leadRef: dataStore.generateReference("LEAD"),
    name: String(name).trim(),
    email: String(email).trim(),
    phone: String(phone),
    eventType,
    location,
    source,
    stage: "New Lead",
    priority,
    estimatedValue: Number(estimatedValue || 0),
    followUpDate,
    assignedTo: req.user._id,
    notes: [],
  });
  res.status(201).json({ success: true, lead });
});

router.put("/leads/:id", protect, requireRoles("super_admin", "admin", "support"), (req, res) => {
  const lead = dataStore.findById("leads", req.params.id);
  if (!lead) return res.status(404).json({ success: false, message: "Lead not found." });

  const { stage, priority, followUpDate, note, estimatedValue } = req.body;
  if (stage && !LEAD_STAGES.includes(stage)) {
    return res.status(400).json({ success: false, message: "Invalid lead stage." });
  }

  const notes = Array.isArray(lead.notes) ? [...lead.notes] : [];
  if (note) {
    notes.push({ text: String(note), author: req.user.name, createdAt: new Date().toISOString() });
  }

  const updated = dataStore.updateById("leads", lead._id, {
    stage: stage || lead.stage,
    priority: priority || lead.priority,
    followUpDate: followUpDate !== undefined ? followUpDate : lead.followUpDate,
    estimatedValue: estimatedValue !== undefined ? Number(estimatedValue) : lead.estimatedValue,
    notes,
  });

  res.json({ success: true, lead: updated });
});

// ======================== CUSTOMER SUPPORT TICKETS ========================

router.post("/tickets", protect, (req, res) => {
  const { subject, category = "General", priority = "Medium", message, bookingRef = "" } = req.body;
  if (!subject || !message) {
    return res.status(400).json({ success: false, message: "Subject and message are required." });
  }

  const ticket = dataStore.insert("tickets", {
    ticketNumber: dataStore.generateReference("TKT"),
    customerId: req.user._id,
    customerName: req.user.name,
    customerEmail: req.user.email,
    subject: String(subject).trim(),
    category,
    priority,
    bookingRef,
    status: "Open",
    escalated: false,
    replies: [
      {
        authorId: req.user._id,
        authorName: req.user.name,
        authorRole: req.user.role,
        text: String(message).trim(),
        isInternal: false,
        createdAt: new Date().toISOString(),
      },
    ],
    satisfactionRating: null,
  });

  notifyAdmins({
    io: req.io,
    title: `New Support Ticket ${ticket.ticketNumber}`,
    message: `${req.user.name}: ${ticket.subject}`,
    type: "warning",
    category: "support",
    link: "/admin",
  });

  res.status(201).json({ success: true, ticket });
});

router.get("/tickets", protect, (req, res) => {
  let tickets = dataStore.find("tickets", {}, { sort: { updatedAt: -1 } });
  const isStaff = isAdminRole(req.user.role) || req.user.role === "support";
  if (!isStaff) {
    tickets = tickets
      .filter((t) => String(t.customerId) === String(req.user._id))
      .map((t) => ({
        ...t,
        replies: (t.replies || []).filter((r) => !r.isInternal),
      }));
  }
  res.json({ success: true, tickets });
});

router.post("/tickets/:id/reply", protect, (req, res) => {
  const ticket = dataStore.findById("tickets", req.params.id);
  if (!ticket) return res.status(404).json({ success: false, message: "Ticket not found." });

  const isStaff = isAdminRole(req.user.role) || req.user.role === "support";
  if (!isStaff && String(ticket.customerId) !== String(req.user._id)) {
    return res.status(403).json({ success: false, message: "Not authorized for this ticket." });
  }

  const { text, status, escalated, isInternal = false } = req.body;
  const replies = Array.isArray(ticket.replies) ? [...ticket.replies] : [];
  if (text && String(text).trim()) {
    replies.push({
      authorId: req.user._id,
      authorName: req.user.name,
      authorRole: req.user.role,
      text: String(text).trim(),
      isInternal: isStaff ? Boolean(isInternal) : false,
      createdAt: new Date().toISOString(),
    });
  }

  const updated = dataStore.updateById("tickets", ticket._id, {
    replies,
    status: isStaff && status ? status : ticket.status,
    escalated: isStaff && escalated !== undefined ? Boolean(escalated) : ticket.escalated,
  });

  if (isStaff && !isInternal) {
    notifyUser({
      io: req.io,
      userId: ticket.customerId,
      title: `Support Reply (${ticket.ticketNumber})`,
      message: `${req.user.name} replied to "${ticket.subject}".`,
      type: "info",
      category: "support",
      link: "/dashboard",
    });
    if (req.io) req.io.to(`user:${ticket.customerId}`).emit("ticket:updated", updated);
  }

  res.json({ success: true, ticket: updated });
});

// ======================== NOTIFICATIONS CENTER ========================

router.get("/notifications", protect, (req, res) => {
  const list = dataStore.find("notifications", { userId: req.user._id }, { sort: { createdAt: -1 }, limit: 50 });
  const unreadCount = list.filter((n) => !n.read).length;
  res.json({ success: true, notifications: list, unreadCount });
});

router.put("/notifications/:id/read", protect, (req, res) => {
  const notif = dataStore.findById("notifications", req.params.id);
  if (!notif || String(notif.userId) !== String(req.user._id)) {
    return res.status(404).json({ success: false, message: "Notification not found." });
  }
  const updated = dataStore.updateById("notifications", notif._id, { read: true });
  res.json({ success: true, notification: updated });
});

router.put("/notifications/read-all", protect, (req, res) => {
  const list = dataStore.find("notifications", { userId: req.user._id });
  for (const n of list) {
    if (!n.read) dataStore.updateById("notifications", n._id, { read: true });
  }
  res.json({ success: true, message: "All notifications marked read." });
});

module.exports = router;
