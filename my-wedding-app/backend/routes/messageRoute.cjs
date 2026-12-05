const express = require("express");
const router = express.Router();
const dataStore = require("../services/dataStore.cjs");
const { protect } = require("../middleware/authMiddleware.cjs");
const { isAdminRole } = require("../config/rbac.cjs");

router.get("/", protect, (req, res) => {
  const room = req.query.room || (isAdminRole(req.user.role) ? "vip:concierge" : `vip:${req.user._id}`);
  const messages = dataStore.find("messages", { room }, { sort: { createdAt: 1 }, limit: 100 });
  res.json(messages);
});

router.post("/", protect, (req, res) => {
  const text = String(req.body?.text || "").trim();
  if (!text) return res.status(400).json({ message: "Message text required." });

  const room = isAdminRole(req.user.role) && req.body.room ? req.body.room : `vip:${req.user._id}`;
  const msg = dataStore.insert("messages", {
    room,
    userId: req.user._id,
    senderName: req.user.name,
    senderRole: req.user.role,
    text: text.slice(0, 1000),
  });

  if (req.io) {
    req.io.to(room).emit("vipChatUpdate", msg);
    req.io.to("role:admin").emit("vipChatUpdate", msg);
  }
  res.status(201).json(msg);
});

module.exports = router;
