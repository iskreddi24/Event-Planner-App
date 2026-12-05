const express = require("express");
const router = express.Router();
const dataStore = require("../services/dataStore.cjs");
const { protect, admin } = require("../middleware/authMiddleware.cjs");

router.post("/", protect, (req, res) => {
  const message = String(req.body?.message || "").trim();
  if (!message) return res.status(400).json({ error: "Query message is required." });

  const query = dataStore.insert("queries", {
    userId: req.user._id,
    name: req.body.name || req.user.name,
    message: message.slice(0, 1000),
  });
  res.status(201).json({ message: "Query submitted successfully", query });
});

router.get("/", protect, admin, (req, res) => {
  res.json(dataStore.find("queries", {}, { sort: { createdAt: -1 } }));
});

module.exports = router;