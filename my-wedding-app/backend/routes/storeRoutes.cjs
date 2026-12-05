const express = require("express");
const router = express.Router();
const dataStore = require("../services/dataStore.cjs");
const { protect, admin } = require("../middleware/authMiddleware.cjs");
const { logAudit } = require("../services/auditService.cjs");

function populateCategory(product) {
  const cat = product.category ? dataStore.findById("categories", product.category) : null;
  return {
    ...product,
    category: cat ? { _id: cat._id, name: cat.name } : product.category,
    availableStock: Math.max(0, Number(product.stock || 0) - Number(product.reservedStock || 0)),
    isLowStock: Number(product.stock || 0) <= Number(product.lowStockThreshold || 10),
  };
}

// GET /api/store/products — search, category, price, sort, pagination
router.get("/products", (req, res) => {
  const { q, category, minPrice, maxPrice, sort, includeInactive, limit = 100 } = req.query;
  let items = dataStore.find("products", {}, { sort: { createdAt: -1 } });

  if (includeInactive !== "true") {
    items = items.filter((p) => p.isActive !== false);
  }
  if (category && category !== "All") {
    const catDoc = dataStore.findOne("categories", { name: category }) || dataStore.findById("categories", category);
    if (catDoc) {
      items = items.filter((p) => String(p.category) === String(catDoc._id));
    }
  }
  if (q) {
    const term = String(q).toLowerCase();
    items = items.filter(
      (p) =>
        p.name?.toLowerCase().includes(term) ||
        p.description?.toLowerCase().includes(term) ||
        p.sku?.toLowerCase().includes(term)
    );
  }
  if (minPrice) items = items.filter((p) => Number(p.price) >= Number(minPrice));
  if (maxPrice) items = items.filter((p) => Number(p.price) <= Number(maxPrice));

  if (sort === "price_asc") items.sort((a, b) => a.price - b.price);
  else if (sort === "price_desc") items.sort((a, b) => b.price - a.price);
  else if (sort === "rating") items.sort((a, b) => (b.rating || 0) - (a.rating || 0));

  const populated = items.slice(0, Number(limit)).map(populateCategory);
  res.json({ success: true, items: populated, total: items.length });
});

// GET /api/store/categories
router.get("/categories", (req, res) => {
  const cats = dataStore.find("categories", {}, { sort: { name: 1 } });
  res.json(cats);
});

// POST /api/store/categories — Admin creates category
router.post("/categories", protect, admin, (req, res) => {
  const name = String(req.body?.name || "").trim();
  if (!name) return res.status(400).json({ success: false, message: "Category name required." });
  const existing = dataStore.findOne("categories", { name });
  if (existing) return res.status(400).json({ success: false, message: "Category already exists." });

  const cat = dataStore.insert("categories", {
    name,
    slug: name.toLowerCase().replace(/\s+/g, "-"),
  });
  res.status(201).json({ success: true, category: cat });
});

// POST /api/store/products — Admin creates product with SKU & inventory tracking
router.post("/products", protect, admin, (req, res) => {
  const { name, description, price, stock = 0, category, image, sku, variants, lowStockThreshold = 10, availableInTelangana = true } = req.body;
  if (!name || price === undefined || Number(price) < 0) {
    return res.status(400).json({ success: false, message: "Valid product name and non-negative price required." });
  }

  const product = dataStore.insert("products", {
    sku: sku || dataStore.generateReference("SKU"),
    name: String(name).trim(),
    description: String(description || ""),
    price: Number(price),
    stock: Math.max(0, Number(stock)),
    reservedStock: 0,
    lowStockThreshold: Number(lowStockThreshold || 10),
    category: category && category !== "undefined" ? category : null,
    variants: Array.isArray(variants) ? variants : [],
    image: image || "/src/weddingimg/decor.png",
    availableInTelangana: Boolean(availableInTelangana),
    isActive: true,
    rating: 5.0,
    inventoryHistory: [
      { delta: Math.max(0, Number(stock)), reason: "Initial stock", by: req.user.name, timestamp: new Date().toISOString() },
    ],
  });

  const populated = populateCategory(product);
  if (req.io) req.io.emit("productAdded", populated);

  logAudit({
    actorId: req.user._id,
    actorName: req.user.name,
    actorRole: req.user.role,
    action: "PRODUCT_CREATED",
    entityType: "Product",
    entityId: product._id,
    details: { name: product.name, sku: product.sku, stock: product.stock },
    ip: req.ip,
  });

  res.status(201).json({ success: true, data: populated });
});

// PUT /api/store/products/:id — Admin updates product & stock adjustments
router.put("/products/:id", protect, admin, (req, res) => {
  const existing = dataStore.findById("products", req.params.id);
  if (!existing) return res.status(404).json({ success: false, message: "Product not found." });

  const patch = { ...req.body };
  if (patch.category === "" || patch.category === "undefined") delete patch.category;
  if (patch.price !== undefined) patch.price = Math.max(0, Number(patch.price));

  const history = Array.isArray(existing.inventoryHistory) ? [...existing.inventoryHistory] : [];
  if (patch.stock !== undefined && Number(patch.stock) !== Number(existing.stock)) {
    const newStock = Math.max(0, Number(patch.stock));
    history.push({
      delta: newStock - Number(existing.stock),
      reason: req.body.stockReason || "Admin adjustment",
      by: req.user.name,
      timestamp: new Date().toISOString(),
    });
    patch.stock = newStock;
    patch.inventoryHistory = history;
  }

  const updated = dataStore.updateById("products", existing._id, patch);
  const populated = populateCategory(updated);
  if (req.io) req.io.emit("productUpdated", populated);

  res.json({ success: true, data: populated });
});

// DELETE /api/store/products/:id — Admin archives/deletes product
router.delete("/products/:id", protect, admin, (req, res) => {
  const deleted = dataStore.deleteById("products", req.params.id, { soft: true });
  if (!deleted) return res.status(404).json({ success: false, message: "Product not found." });

  if (req.io) req.io.emit("productDeleted", { id: req.params.id });
  res.json({ success: true, message: "Product archived." });
});

// GET /api/store/coupons/validate?code=JUEYM10&subtotal=3000
router.get("/coupons/validate", (req, res) => {
  const code = String(req.query.code || "").trim().toUpperCase();
  const subtotal = Number(req.query.subtotal || 0);
  if (!code) return res.status(400).json({ success: false, message: "Coupon code required." });

  const coupon = dataStore.findOne("coupons", { code, isActive: true });
  if (!coupon) return res.status(404).json({ success: false, message: "Invalid or inactive coupon code." });
  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < Date.now()) {
    return res.status(400).json({ success: false, message: "Coupon has expired." });
  }
  if (coupon.usageLimit && coupon.usedCount >= coupon.usageLimit) {
    return res.status(400).json({ success: false, message: "Coupon usage limit reached." });
  }
  if (subtotal < Number(coupon.minOrderAmount || 0)) {
    return res.status(400).json({
      success: false,
      message: `Minimum order of ₹${Number(coupon.minOrderAmount).toLocaleString("en-IN")} required.`,
    });
  }

  let discount =
    coupon.discountType === "percent"
      ? Math.round((subtotal * Number(coupon.discountValue)) / 100)
      : Number(coupon.discountValue);
  if (coupon.maxDiscount) discount = Math.min(discount, Number(coupon.maxDiscount));
  discount = Math.min(discount, subtotal);

  res.json({ success: true, coupon: { code: coupon.code, description: coupon.description }, discount });
});

// GET /api/store/seed-categories — backward-compatible endpoint
router.get("/seed-categories", (req, res) => {
  const count = dataStore.count("categories");
  res.json({ success: true, message: "Categories ready", count });
});

module.exports = router;
