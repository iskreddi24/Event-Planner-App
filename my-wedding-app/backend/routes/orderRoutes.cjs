const express = require("express");
const router = express.Router();
const dataStore = require("../services/dataStore.cjs");
const { protect, admin } = require("../middleware/authMiddleware.cjs");
const { isAdminRole } = require("../config/rbac.cjs");
const { logAudit } = require("../services/auditService.cjs");
const { notifyUser, notifyAdmins } = require("../services/notificationService.cjs");

// POST /api/orders/create — server-side pricing, coupon validation & atomic stock deduction
router.post("/create", protect, (req, res) => {
  const { items = [], paymentMethod = "card", shippingAddress = {}, couponCode = "" } = req.body;

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ success: false, message: "Order must include at least one item." });
  }

  // Validate stock & recalculate prices server-side
  const validatedItems = [];
  let subtotal = 0;

  for (const item of items) {
    const product = dataStore.findById("products", item._id || item.productId);
    if (!product || product.isActive === false) {
      return res.status(404).json({ success: false, message: `Product unavailable: ${item.name || item._id}` });
    }
    const qty = Math.max(1, Math.floor(Number(item.quantity || 1)));
    const available = Number(product.stock || 0) - Number(product.reservedStock || 0);
    if (available < qty) {
      return res.status(409).json({
        success: false,
        message: `Insufficient stock for ${product.name}. Only ${available} available.`,
      });
    }
    const lineTotal = Number(product.price) * qty;
    subtotal += lineTotal;
    validatedItems.push({
      productId: product._id,
      sku: product.sku,
      name: product.name,
      image: product.image,
      variant: item.variant || "",
      price: Number(product.price),
      quantity: qty,
      lineTotal,
    });
  }

  // Apply valid coupon if provided
  let discountAmount = 0;
  let appliedCoupon = null;
  if (couponCode) {
    const code = String(couponCode).trim().toUpperCase();
    const coupon = dataStore.findOne("coupons", { code, isActive: true });
    if (
      coupon &&
      (!coupon.expiresAt || new Date(coupon.expiresAt).getTime() > Date.now()) &&
      subtotal >= Number(coupon.minOrderAmount || 0) &&
      (!coupon.usageLimit || coupon.usedCount < coupon.usageLimit)
    ) {
      discountAmount =
        coupon.discountType === "percent"
          ? Math.round((subtotal * Number(coupon.discountValue)) / 100)
          : Number(coupon.discountValue);
      if (coupon.maxDiscount) discountAmount = Math.min(discountAmount, Number(coupon.maxDiscount));
      discountAmount = Math.min(discountAmount, subtotal);
      appliedCoupon = coupon;
    }
  }

  const settings = dataStore.getPlatformSettings();
  const taxRate = Number(settings?.taxRatePercent || 0);
  const taxable = Math.max(0, subtotal - discountAmount);
  const taxAmount = Math.round((taxable * taxRate) / 100);
  const totalAmount = taxable + taxAmount;

  // Deduct stock atomically and log inventory history
  for (const vi of validatedItems) {
    const prod = dataStore.findById("products", vi.productId);
    const history = Array.isArray(prod.inventoryHistory) ? [...prod.inventoryHistory] : [];
    history.push({
      delta: -vi.quantity,
      reason: `Order deduction (${req.user.name})`,
      by: req.user.name,
      timestamp: new Date().toISOString(),
    });
    const updatedProd = dataStore.updateById("products", prod._id, {
      stock: Math.max(0, Number(prod.stock) - vi.quantity),
      inventoryHistory: history,
    });
    if (req.io) req.io.emit("productUpdated", updatedProd);
  }

  if (appliedCoupon) {
    dataStore.updateById("coupons", appliedCoupon._id, {
      usedCount: Number(appliedCoupon.usedCount || 0) + 1,
    });
  }

  const orderNumber = dataStore.generateReference("ORD");
  const isCod = paymentMethod === "cod";

  const newOrder = dataStore.insert("orders", {
    orderNumber,
    user: req.user._id,
    customerName: req.user.name,
    customerEmail: req.user.email,
    items: validatedItems,
    subtotal,
    discountAmount,
    couponCode: appliedCoupon?.code || "",
    taxRatePercent: taxRate,
    taxAmount,
    totalAmount,
    paymentMethod,
    paymentStatus: isCod ? "COD_Pending" : "Pending",
    orderStatus: isCod ? "Confirmed" : "Awaiting_Payment",
    shippingAddress,
    returnRequest: null,
    trackingHistory: [
      { status: isCod ? "Confirmed" : "Awaiting_Payment", note: "Order placed", timestamp: new Date().toISOString() },
    ],
  });

  logAudit({
    actorId: req.user._id,
    actorName: req.user.name,
    actorRole: req.user.role,
    action: "ORDER_CREATED",
    entityType: "Order",
    entityId: newOrder._id,
    details: { orderNumber, totalAmount, itemCount: validatedItems.length },
    ip: req.ip,
  });

  notifyAdmins({
    io: req.io,
    title: `New Store Order ${orderNumber}`,
    message: `${req.user.name} placed an order of ₹${totalAmount.toLocaleString("en-IN")}.`,
    type: "info",
    category: "order",
    link: "/admin",
  });

  res.status(201).json({ success: true, order: newOrder });
});

// GET /api/orders/my-orders — customer's own isolated orders
router.get("/my-orders", protect, (req, res) => {
  const orders = dataStore.find("orders", { user: req.user._id }, { sort: { createdAt: -1 } });
  res.json(orders);
});

// GET /api/orders/all — Admin order management
router.get("/all", protect, admin, (req, res) => {
  const orders = dataStore.find("orders", {}, { sort: { createdAt: -1 } });
  res.json({ success: true, orders });
});

// PUT /api/orders/:id/status — Admin updates order fulfillment status
router.put("/:id/status", protect, admin, (req, res) => {
  const order = dataStore.findById("orders", req.params.id);
  if (!order) return res.status(404).json({ success: false, message: "Order not found." });

  const { orderStatus, paymentStatus, note = "" } = req.body;
  const tracking = Array.isArray(order.trackingHistory) ? [...order.trackingHistory] : [];
  if (orderStatus && orderStatus !== order.orderStatus) {
    tracking.push({ status: orderStatus, note: note || `Updated to ${orderStatus}`, timestamp: new Date().toISOString() });
  }

  const updated = dataStore.updateById("orders", order._id, {
    orderStatus: orderStatus || order.orderStatus,
    paymentStatus: paymentStatus || order.paymentStatus,
    trackingHistory: tracking,
  });

  notifyUser({
    io: req.io,
    userId: order.user,
    title: `Order ${order.orderNumber} Updated`,
    message: `Your order status is now: ${updated.orderStatus}.`,
    type: "info",
    category: "order",
    link: "/orders",
  });

  if (req.io) req.io.to(`user:${order.user}`).emit("order:updated", updated);
  res.json({ success: true, order: updated });
});

// POST /api/orders/:id/return — customer requests return/refund
router.post("/:id/return", protect, (req, res) => {
  const order = dataStore.findById("orders", req.params.id);
  if (!order) return res.status(404).json({ success: false, message: "Order not found." });

  if (String(order.user) !== String(req.user._id) && !isAdminRole(req.user.role)) {
    return res.status(403).json({ success: false, message: "Not authorized." });
  }

  const reason = String(req.body?.reason || "Customer requested return").slice(0, 500);
  const updated = dataStore.updateById("orders", order._id, {
    orderStatus: "Return_Requested",
    returnRequest: { reason, status: "Pending", requestedAt: new Date().toISOString() },
  });

  dataStore.insert("refunds", {
    referenceNumber: dataStore.generateReference("REF"),
    orderId: order._id,
    bookingRef: order.orderNumber,
    userId: order.user,
    amount: order.totalAmount,
    reason,
    status: "Pending",
    requestedBy: req.user._id,
  });

  res.json({ success: true, order: updated });
});

module.exports = router;
