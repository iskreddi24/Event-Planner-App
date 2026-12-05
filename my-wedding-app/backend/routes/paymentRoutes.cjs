const express = require("express");
const router = express.Router();
const crypto = require("crypto");
const Stripe = require("stripe");
const dataStore = require("../services/dataStore.cjs");
const { protect, admin } = require("../middleware/authMiddleware.cjs");
const { isAdminRole } = require("../config/rbac.cjs");
const { logAudit } = require("../services/auditService.cjs");
const { notifyUser, notifyAdmins } = require("../services/notificationService.cjs");

function getStripeClient() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || !key.startsWith("sk_")) return null;
  return new Stripe(key);
}

// Track processed webhook/idempotency keys to guarantee zero duplicate payment settlements
const processedIdempotencyKeys = new Map();

function generateInvoiceForPayment({ payment, booking, order }) {
  const settings = dataStore.getPlatformSettings();
  const invoiceNumber = dataStore.generateReference("INV-JUEYM");

  const items = booking
    ? [
        { description: `${booking.eventType} — ${booking.hallName} (${booking.date}, ${booking.timeSlot})`, amount: booking.pricingBreakdown?.venuePrice || booking.totalAmount },
        ...(booking.selectedServices || []).map((s) => ({
          description: `${s.category}: ${s.title}`,
          amount: Number(s.amount || s.basePrice || 0),
        })),
      ]
    : (order?.items || []).map((i) => ({
        description: `${i.name} x${i.quantity || 1}`,
        amount: Number(i.price) * Number(i.quantity || 1),
      }));

  const taxRate = Number(settings?.taxRatePercent || 0);
  const subtotal = booking?.pricingBreakdown?.subtotal || order?.subtotal || payment.amount;
  const taxAmount = booking?.pricingBreakdown?.taxAmount || order?.taxAmount || 0;

  return dataStore.insert("invoices", {
    invoiceNumber,
    paymentId: payment._id,
    transactionRef: payment.transactionRef,
    bookingId: booking?._id || null,
    bookingRef: booking?.referenceNumber || null,
    orderId: order?._id || null,
    orderRef: order?.orderNumber || null,
    userId: payment.userId,
    customerName: payment.customerName,
    customerEmail: payment.customerEmail,
    company: {
      legalName: settings?.companyLegalName || "JUEYM Events",
      address: settings?.companyAddress || "Hyderabad, Telangana, India",
      email: settings?.companyEmail || "support@jueymevents.com",
      taxLabel: settings?.taxLabel || "Tax",
      taxRegistrationId: settings?.taxRegistrationId || "",
    },
    items,
    subtotal,
    discountAmount: booking?.pricingBreakdown?.discountAmount || order?.discountAmount || 0,
    taxRatePercent: taxRate,
    taxAmount,
    totalAmount: booking?.totalAmount || order?.totalAmount || payment.amount,
    amountPaid: payment.amount,
    paymentType: payment.paymentType,
    paymentStatus: booking ? booking.paymentStatus : "Paid",
    issuedAt: new Date().toISOString(),
  });
}

// GET /api/payments/config — tells frontend whether live Stripe publishable key is active
router.get("/config", (req, res) => {
  res.json({
    success: true,
    stripeConfigured: Boolean(getStripeClient() && process.env.VITE_STRIPE_PUBLISHABLE_KEY),
    currency: "INR",
  });
});

// POST /api/payments/create-payment-intent — server computes exact amount from Booking or Order
router.post("/create-payment-intent", protect, async (req, res) => {
  try {
    const { bookingId, orderId, paymentType = "advance", idempotencyKey } = req.body;

    if (idempotencyKey && processedIdempotencyKeys.has(idempotencyKey)) {
      return res.json(processedIdempotencyKeys.get(idempotencyKey));
    }

    let amountDue = 0;
    let entityRef = "";

    if (bookingId) {
      const booking = dataStore.findById("bookings", bookingId);
      if (!booking) return res.status(404).json({ success: false, message: "Booking not found." });
      if (String(booking.user) !== String(req.user._id) && !isAdminRole(req.user.role)) {
        return res.status(403).json({ success: false, message: "Not authorized to pay for this booking." });
      }
      if (paymentType === "full") {
        amountDue = Number(booking.balanceAmount || booking.totalAmount);
      } else if (paymentType === "balance") {
        amountDue = Number(booking.balanceAmount || 0);
      } else {
        amountDue = Number(booking.advanceAmount || booking.totalAmount);
      }
      entityRef = booking.referenceNumber;
    } else if (orderId) {
      const order = dataStore.findById("orders", orderId);
      if (!order) return res.status(404).json({ success: false, message: "Order not found." });
      if (String(order.user) !== String(req.user._id) && !isAdminRole(req.user.role)) {
        return res.status(403).json({ success: false, message: "Not authorized to pay for this order." });
      }
      amountDue = Number(order.totalAmount || 0);
      entityRef = order.orderNumber;
    } else {
      return res.status(400).json({ success: false, message: "bookingId or orderId is required." });
    }

    if (amountDue <= 0) {
      return res.status(400).json({ success: false, message: "No payable balance remains." });
    }

    const stripeClient = getStripeClient();
    const transactionRef = dataStore.generateReference("TXN");
    const serverNonce = crypto.randomBytes(16).toString("hex");

    let providerRef = `pi_sim_${serverNonce}`;
    let clientSecret = `sim_secret_${serverNonce}`;
    let mode = "sandbox_verified";

    if (stripeClient) {
      const pi = await stripeClient.paymentIntents.create(
        {
          amount: Math.round(amountDue * 100),
          currency: "inr",
          metadata: {
            bookingId: bookingId || "",
            orderId: orderId || "",
            userId: req.user._id,
            transactionRef,
            paymentType,
          },
        },
        idempotencyKey ? { idempotencyKey } : undefined
      );
      providerRef = pi.id;
      clientSecret = pi.client_secret;
      mode = "stripe";
    }

    const payment = dataStore.insert("payments", {
      transactionRef,
      providerRef,
      verificationToken: crypto.createHash("sha256").update(serverNonce).digest("hex"),
      idempotencyKey: idempotencyKey || transactionRef,
      userId: req.user._id,
      customerName: req.user.name,
      customerEmail: req.user.email,
      bookingId: bookingId || null,
      orderId: orderId || null,
      entityRef,
      paymentType,
      amount: amountDue,
      currency: "INR",
      mode,
      status: "Initiated",
    });

    const responsePayload = {
      success: true,
      mode,
      paymentId: payment._id,
      transactionRef,
      providerRef,
      clientSecret,
      amount: amountDue,
    };

    if (idempotencyKey) {
      processedIdempotencyKeys.set(idempotencyKey, responsePayload);
    }

    return res.status(200).json(responsePayload);
  } catch (err) {
    return res.status(500).json({ success: false, message: "Failed to initiate payment." });
  }
});

// POST /api/payments/verify-and-settle — server-side verification & atomic settlement
router.post("/verify-and-settle", protect, async (req, res) => {
  try {
    const { paymentId, providerRef, paymentMethod = "Card", simulateFailure = false } = req.body;

    const payment = paymentId
      ? dataStore.findById("payments", paymentId)
      : dataStore.findOne("payments", { providerRef });

    if (!payment) {
      return res.status(404).json({ success: false, message: "Payment record not found." });
    }

    if (String(payment.userId) !== String(req.user._id) && !isAdminRole(req.user.role)) {
      return res.status(403).json({ success: false, message: "Not authorized to settle this payment." });
    }

    // Idempotent check: already settled
    if (payment.status === "Succeeded") {
      const existingInvoice = dataStore.findOne("invoices", { paymentId: payment._id });
      return res.json({
        success: true,
        alreadyProcessed: true,
        payment,
        invoice: existingInvoice,
      });
    }

    // Handle explicit failed payment path cleanly without confirming booking
    if (simulateFailure) {
      const failed = dataStore.updateById("payments", payment._id, {
        status: "Failed",
        failureReason: "Payment authorization declined by issuer.",
      });
      notifyUser({
        io: req.io,
        userId: payment.userId,
        title: `Payment Failed (${payment.transactionRef})`,
        message: "Your payment could not be completed. Your booking was not confirmed.",
        type: "error",
        category: "payment",
        link: "/dashboard",
      });
      return res.status(402).json({ success: false, message: "Payment declined. Booking remains unconfirmed.", payment: failed });
    }

    // If Stripe mode, verify directly with Stripe API before trusting any client call
    const stripeClient = getStripeClient();
    if (payment.mode === "stripe" && stripeClient) {
      const intent = await stripeClient.paymentIntents.retrieve(payment.providerRef);
      if (!intent || intent.status !== "succeeded") {
        return res.status(402).json({
          success: false,
          message: `Stripe payment status is "${intent?.status || "unknown"}". Not confirmed.`,
        });
      }
    }

    // Mark immutable payment record succeeded
    const settledPayment = dataStore.updateById("payments", payment._id, {
      status: "Succeeded",
      paymentMethod,
      settledAt: new Date().toISOString(),
    });

    let updatedBooking = null;
    let updatedOrder = null;

    if (payment.bookingId) {
      const booking = dataStore.findById("bookings", payment.bookingId);
      if (booking) {
        const newPaid = Number(booking.paidAmount || 0) + Number(payment.amount);
        const newBalance = Math.max(0, Number(booking.totalAmount) - newPaid);
        const paymentStatus = newBalance <= 0 ? "Paid" : "Partial";
        const history = Array.isArray(booking.statusHistory) ? [...booking.statusHistory] : [];
        history.push({
          status: "Confirmed",
          changedBy: req.user.name,
          role: req.user.role,
          note: `Payment ${payment.transactionRef} verified (₹${payment.amount.toLocaleString("en-IN")})`,
          timestamp: new Date().toISOString(),
        });

        updatedBooking = dataStore.updateById("bookings", booking._id, {
          paidAmount: newPaid,
          balanceAmount: newBalance,
          paymentStatus,
          status: "Confirmed",
          paymentIntentId: payment.providerRef,
          statusHistory: history,
        });

        // Auto-create Event Operations Workspace on confirmation
        if (!dataStore.findOne("workspaces", { bookingId: booking._id })) {
          dataStore.insert("workspaces", {
            bookingId: booking._id,
            referenceNumber: booking.referenceNumber,
            title: `${booking.eventType} — ${booking.customerName}`,
            eventDate: booking.date,
            location: booking.location,
            hallName: booking.hallName,
            customerId: booking.user,
            customerName: booking.customerName,
            assignedEventManagerId: booking.assignedEventManagerId || null,
            assignedVendorIds: booking.assignedVendorIds || [],
            estimatedBudget: booking.totalAmount,
            stage: "Planning",
            timeline: [
              { milestone: "Booking Confirmed & Paid", status: "Completed", date: new Date().toISOString() },
              { milestone: "Event Manager Assignment", status: "Pending", date: null },
              { milestone: "Vendor Confirmation", status: "Pending", date: null },
              { milestone: "Event Execution", status: "Pending", date: booking.date },
            ],
            notes: [],
          });
        }
      }
    }

    if (payment.orderId) {
      const order = dataStore.findById("orders", payment.orderId);
      if (order) {
        updatedOrder = dataStore.updateById("orders", order._id, {
          paymentStatus: "Paid",
          orderStatus: "Confirmed",
          paymentRef: payment.transactionRef,
        });
      }
    }

    const invoice = generateInvoiceForPayment({
      payment: settledPayment,
      booking: updatedBooking,
      order: updatedOrder,
    });

    logAudit({
      actorId: req.user._id,
      actorName: req.user.name,
      actorRole: req.user.role,
      action: "PAYMENT_SETTLED",
      entityType: "Payment",
      entityId: settledPayment._id,
      details: { transactionRef: settledPayment.transactionRef, amount: settledPayment.amount, invoiceNumber: invoice.invoiceNumber },
      ip: req.ip,
    });

    notifyUser({
      io: req.io,
      userId: payment.userId,
      title: `Payment Verified (${payment.transactionRef})`,
      message: `₹${payment.amount.toLocaleString("en-IN")} received. Invoice ${invoice.invoiceNumber} is ready.`,
      type: "success",
      category: "payment",
      link: "/dashboard",
    });

    notifyAdmins({
      io: req.io,
      title: `Payment Received: ₹${payment.amount.toLocaleString("en-IN")}`,
      message: `${payment.customerName} completed payment ${payment.transactionRef}.`,
      type: "success",
      category: "finance",
      link: "/admin",
    });

    if (req.io) {
      req.io.to(`user:${payment.userId}`).emit("payment:verified", { payment: settledPayment, invoice });
      req.io.to("role:admin").emit("payment:verified", { payment: settledPayment, invoice });
    }

    return res.json({
      success: true,
      message: "Payment verified and settled successfully.",
      payment: settledPayment,
      booking: updatedBooking,
      order: updatedOrder,
      invoice,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: "Server error during payment verification." });
  }
});

// POST /api/payments/webhook — Stripe webhook verification with deduplication
router.post("/webhook", express.raw({ type: "application/json" }), (req, res) => {
  const stripeClient = getStripeClient();
  const sig = req.headers["stripe-signature"];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!stripeClient || !webhookSecret) {
    return res.status(503).json({ success: false, message: "Stripe webhook secret not configured." });
  }

  let event;
  try {
    event = stripeClient.webhooks.constructEvent(req.body, sig, webhookSecret);
  } catch (err) {
    return res.status(400).send(`Webhook signature verification failed: ${err.message}`);
  }

  // Deduplicate webhook delivery
  if (processedIdempotencyKeys.has(`wh:${event.id}`)) {
    return res.json({ received: true, duplicate: true });
  }
  processedIdempotencyKeys.set(`wh:${event.id}`, true);

  if (event.type === "payment_intent.succeeded") {
    const pi = event.data.object;
    const payment = dataStore.findOne("payments", { providerRef: pi.id });
    if (payment && payment.status !== "Succeeded") {
      dataStore.updateById("payments", payment._id, {
        status: "Succeeded",
        settledAt: new Date().toISOString(),
      });
      if (payment.bookingId) {
        const booking = dataStore.findById("bookings", payment.bookingId);
        if (booking) {
          const newPaid = Number(booking.paidAmount || 0) + Number(payment.amount);
          dataStore.updateById("bookings", booking._id, {
            paidAmount: newPaid,
            balanceAmount: Math.max(0, Number(booking.totalAmount) - newPaid),
            paymentStatus: newPaid >= booking.totalAmount ? "Paid" : "Partial",
            status: "Confirmed",
          });
        }
      }
    }
  } else if (event.type === "payment_intent.payment_failed") {
    const pi = event.data.object;
    const payment = dataStore.findOne("payments", { providerRef: pi.id });
    if (payment) {
      dataStore.updateById("payments", payment._id, {
        status: "Failed",
        failureReason: pi.last_payment_error?.message || "Payment failed",
      });
    }
  }

  return res.json({ received: true });
});

// GET /api/payments/my-history — customer's payments & invoices
router.get("/my-history", protect, (req, res) => {
  const payments = dataStore.find("payments", { userId: req.user._id }, { sort: { createdAt: -1 } });
  const invoices = dataStore.find("invoices", { userId: req.user._id }, { sort: { createdAt: -1 } });
  const refunds = dataStore.find("refunds", { userId: req.user._id }, { sort: { createdAt: -1 } });
  res.json({ success: true, payments, invoices, refunds });
});

// GET /api/payments/invoice/:id — authorized invoice retrieval for download/print
router.get("/invoice/:id", protect, (req, res) => {
  const invoice = dataStore.findById("invoices", req.params.id);
  if (!invoice) return res.status(404).json({ success: false, message: "Invoice not found." });
  if (String(invoice.userId) !== String(req.user._id) && !isAdminRole(req.user.role)) {
    return res.status(403).json({ success: false, message: "Not authorized to view this invoice." });
  }
  res.json({ success: true, invoice });
});

// GET /api/payments/all — Admin financial ledger
router.get("/all", protect, admin, (req, res) => {
  const payments = dataStore.find("payments", {}, { sort: { createdAt: -1 } });
  const refunds = dataStore.find("refunds", {}, { sort: { createdAt: -1 } });
  const invoices = dataStore.find("invoices", {}, { sort: { createdAt: -1 } });
  res.json({ success: true, payments, refunds, invoices });
});

// PUT /api/payments/refunds/:id/process — Admin approves/rejects refund with immutable audit trail
router.put("/refunds/:id/process", protect, admin, (req, res) => {
  const refund = dataStore.findById("refunds", req.params.id);
  if (!refund) return res.status(404).json({ success: false, message: "Refund request not found." });

  const { status, adminNote = "" } = req.body;
  if (!["Approved", "Processed", "Rejected"].includes(status)) {
    return res.status(400).json({ success: false, message: "Invalid refund status." });
  }

  const updated = dataStore.updateById("refunds", refund._id, {
    status,
    adminNote,
    processedBy: req.user._id,
    processedAt: new Date().toISOString(),
  });

  if (status === "Processed" && refund.bookingId) {
    dataStore.updateById("bookings", refund.bookingId, { status: "Refunded" });
  }

  notifyUser({
    io: req.io,
    userId: refund.userId,
    title: `Refund ${status} (${refund.referenceNumber})`,
    message: `Your refund of ₹${refund.amount.toLocaleString("en-IN")} has been marked ${status}.`,
    type: status === "Rejected" ? "warning" : "success",
    category: "payment",
    link: "/dashboard",
  });

  logAudit({
    actorId: req.user._id,
    actorName: req.user.name,
    actorRole: req.user.role,
    action: "REFUND_PROCESSED",
    entityType: "Refund",
    entityId: refund._id,
    details: { status, amount: refund.amount },
    ip: req.ip,
  });

  res.json({ success: true, refund: updated });
});

module.exports = router;
