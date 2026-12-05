const express = require("express");
const router = express.Router();
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const dataStore = require("../services/dataStore.cjs");
const { protect, admin } = require("../middleware/authMiddleware.cjs");

const uploadDir = path.resolve(__dirname, "../uploads");
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const ALLOWED_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp"]);

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const safeExt = ALLOWED_EXTS.has(ext) ? ext : ".png";
    cb(null, `rev_${Date.now()}_${Math.random().toString(36).slice(2, 8)}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype && file.mimetype.startsWith("image/")) cb(null, true);
    else cb(new Error("Only image files are allowed."));
  },
});

router.post("/", protect, upload.single("eventPhoto"), (req, res) => {
  const { service, rating, description, isSatisfied } = req.body;
  if (!service || !rating || !description) {
    return res.status(400).json({ message: "Service, rating, and description are required." });
  }

  const photoUrl = req.file ? `/uploads/${req.file.filename}` : "";
  const review = dataStore.insert("reviews", {
    userId: req.user._id,
    userName: req.user.name,
    service,
    rating: Math.min(5, Math.max(1, Number(rating))),
    description: String(description).slice(0, 500),
    isSatisfied: isSatisfied === true || isSatisfied === "true",
    photoUrl,
    isApproved: true,
  });

  res.status(201).json({ message: "Review submitted successfully!", review });
});

router.get("/public", (req, res) => {
  const reviews = dataStore.find("reviews", { isApproved: true }, { sort: { createdAt: -1 } });
  res.json(reviews);
});

router.get("/", protect, admin, (req, res) => {
  res.json(dataStore.find("reviews", {}, { sort: { createdAt: -1 } }));
});

router.put("/:id/approve", protect, admin, (req, res) => {
  const updated = dataStore.updateById("reviews", req.params.id, { isApproved: Boolean(req.body.isApproved) });
  if (!updated) return res.status(404).json({ message: "Review not found." });
  res.json(updated);
});

module.exports = router;