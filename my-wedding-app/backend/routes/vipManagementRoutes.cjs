const express = require("express");
const router = express.Router();
const dataStore = require("../services/dataStore.cjs");
const { protect, admin } = require("../middleware/authMiddleware.cjs");

router.post("/halls", protect, admin, (req, res) => {
  const { name, city, capacity, vipPrice, amenities } = req.body;
  if (!name || !city || !capacity || !vipPrice) {
    return res.status(400).json({ message: "Missing required fields for VIP hall." });
  }
  const hall = dataStore.insert("vipHalls", {
    name: String(name).trim(),
    city: String(city).trim(),
    capacity: Number(capacity),
    vipPrice: Number(vipPrice),
    amenities: Array.isArray(amenities) ? amenities : [],
    isExclusive: true,
  });
  if (req.io) req.io.emit("vipHallAdded", hall);
  res.status(201).json({ success: true, data: hall });
});

router.get("/halls", (req, res) => {
  const halls = dataStore.find("vipHalls", {}, { sort: { city: 1, name: 1 } });
  res.json(halls);
});

router.delete("/halls/:id", protect, admin, (req, res) => {
  const removed = dataStore.deleteById("vipHalls", req.params.id);
  if (!removed) return res.status(404).json({ message: "VIP hall not found." });
  res.json({ success: true, message: "VIP hall deleted." });
});

module.exports = router;
