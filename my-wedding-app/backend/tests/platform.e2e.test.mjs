import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const require = createRequire(import.meta.url);

// Use isolated store snapshot during tests and clean up after
const storePath = path.resolve(__dirname, "../.jueym-store.json");
const backupStore = fs.existsSync(storePath) ? fs.readFileSync(storePath, "utf8") : null;
if (fs.existsSync(storePath)) fs.unlinkSync(storePath);

const { createApp } = require("../appFactory.cjs");

let server;
let baseUrl;

async function api(route, { method = "GET", token, body, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "JUEYM-Web",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, data: json, headers: res.headers };
}

test.before(async () => {
  const { httpServer } = await createApp({ enableRateLimit: false });
  await new Promise((resolve) => {
    server = httpServer.listen(0, "127.0.0.1", resolve);
  });
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (backupStore !== null) {
    fs.writeFileSync(storePath, backupStore, "utf8");
  } else if (fs.existsSync(storePath)) {
    fs.unlinkSync(storePath);
  }
});

test("End-to-End Enterprise Lifecycle: Auth, RBAC, Bookings, Conflict Lock, Quotations, Payments, Ops, Vendor, Store & Analytics", async () => {
  // 1. Health check
  const health = await api("/api/v1/health");
  assert.equal(health.status, 200);
  assert.equal(health.data.status, "healthy");

  // 2. First-run Super Admin atomic claim + lock enforcement
  const claim1 = await api("/api/v1/auth/claim-super-admin", {
    method: "POST",
    body: { name: "Chief Admin", email: "chief@jueym.test", password: "StrongPassword!23" },
  });
  assert.equal(claim1.status, 201);
  assert.equal(claim1.data.user.role, "super_admin");
  const adminToken = claim1.data.token;

  const claim2 = await api("/api/v1/auth/claim-super-admin", {
    method: "POST",
    body: { name: "Attacker", email: "attacker@jueym.test", password: "StrongPassword!23" },
  });
  assert.equal(claim2.status, 409, "Second Super Admin claim must be rejected");

  // 3. Customer registration & RBAC enforcement
  const reg = await api("/api/v1/auth/register", {
    method: "POST",
    body: { name: "Aarav Reddy", email: "aarav@jueym.test", password: "CustomerPass!99", phone: "9848011223" },
  });
  assert.equal(reg.status, 201);
  const customerToken = reg.data.token;

  const forbiddenAdmin = await api("/api/v1/admin/overview", { token: customerToken });
  assert.equal(forbiddenAdmin.status, 403, "Customer must be denied admin overview");

  // 4. Venue discovery & booking with atomic double-booking prevention
  const hallsRes = await api("/api/v1/booking/halls?location=Hyderabad");
  assert.equal(hallsRes.status, 200);
  assert.ok(hallsRes.data.length > 0);
  const hall = hallsRes.data[0];

  const eventDate = "2027-05-18";
  const booking1 = await api("/api/v1/booking/create", {
    method: "POST",
    token: customerToken,
    body: { hall: hall._id, eventType: "Wedding", date: eventDate, timeSlot: "Full Day", guestCount: 400 },
  });
  assert.equal(booking1.status, 201);
  assert.ok(booking1.data.referenceNumber.startsWith("JUEYM-"));
  const bookingId = booking1.data.bookingId;

  // Attempt conflicting booking on same hall & date -> must return 409
  const conflictBooking = await api("/api/v1/booking/create", {
    method: "POST",
    token: customerToken,
    body: { hall: hall._id, eventType: "Birthday Party", date: eventDate, timeSlot: "Evening (5 PM - 10 PM)" },
  });
  assert.equal(conflictBooking.status, 409, "Double booking on same hall/date must be prevented");

  // 5. Failed payment MUST NOT confirm booking
  const failIntent = await api("/api/v1/payments/create-payment-intent", {
    method: "POST",
    token: customerToken,
    body: { bookingId, paymentType: "advance", idempotencyKey: "fail-key-1" },
  });
  assert.equal(failIntent.status, 200);

  const failSettle = await api("/api/v1/payments/verify-and-settle", {
    method: "POST",
    token: customerToken,
    body: { paymentId: failIntent.data.paymentId, simulateFailure: true },
  });
  assert.equal(failSettle.status, 402);

  // Confirm without verified payment must fail
  const unverifiedConfirm = await api(`/api/v1/booking/confirm/${bookingId}`, {
    method: "PUT",
    token: customerToken,
    body: { paymentIntentId: "fake_id" },
  });
  assert.equal(unverifiedConfirm.status, 402);

  // 6. Verified payment settlement -> Booking Confirmed + Invoice + Auto Event Workspace
  const okIntent = await api("/api/v1/payments/create-payment-intent", {
    method: "POST",
    token: customerToken,
    body: { bookingId, paymentType: "advance", idempotencyKey: "ok-key-1" },
  });
  assert.equal(okIntent.status, 200);

  const okSettle = await api("/api/v1/payments/verify-and-settle", {
    method: "POST",
    token: customerToken,
    body: { paymentId: okIntent.data.paymentId, paymentMethod: "UPI" },
  });
  assert.equal(okSettle.status, 200);
  assert.equal(okSettle.data.booking.status, "Confirmed");
  assert.ok(okSettle.data.invoice.invoiceNumber.startsWith("INV-JUEYM-"));

  // 7. Quotation Builder -> Admin revision -> Customer accepts -> Converts to Booking
  const qReq = await api("/api/v1/quotations/request", {
    method: "POST",
    token: customerToken,
    body: { eventType: "Half Saree", eventDate: "2027-06-20", location: "Tirupati", guestCount: 250, hallId: hall._id },
  });
  assert.equal(qReq.status, 201);
  const quoteId = qReq.data.quotation._id;

  const qRev = await api(`/api/v1/quotations/${quoteId}/prepare`, {
    method: "PUT",
    token: adminToken,
    body: { discount: 5000, note: "Loyalty discount" },
  });
  assert.equal(qRev.status, 200);
  assert.equal(qRev.data.quotation.status, "Sent");

  const qAccept = await api(`/api/v1/quotations/${quoteId}/respond`, {
    method: "POST",
    token: customerToken,
    body: { action: "accept" },
  });
  assert.equal(qAccept.status, 200);
  assert.equal(qAccept.data.quotation.status, "Converted");
  assert.ok(qAccept.data.booking._id);

  // 8. Event Operations Workspace, Tasks & Expenses
  const opsRes = await api("/api/v1/operations/workspaces", { token: adminToken });
  assert.equal(opsRes.status, 200);
  assert.ok(opsRes.data.workspaces.length >= 1);
  const wsId = opsRes.data.workspaces[0]._id;

  const taskRes = await api(`/api/v1/operations/workspaces/${wsId}/tasks`, {
    method: "POST",
    token: adminToken,
    body: { title: "Stage floral setup check", priority: "High" },
  });
  assert.equal(taskRes.status, 201);

  const expRes = await api(`/api/v1/operations/workspaces/${wsId}/expenses`, {
    method: "POST",
    token: adminToken,
    body: { category: "Vendor", description: "Lighting rig", amount: 15000 },
  });
  assert.equal(expRes.status, 201);

  // 9. Vendor Onboarding, Login & Admin Verification
  const vSignup = await api("/api/v1/owner/signup", {
    method: "POST",
    body: {
      name: "Meera Venues",
      email: "meera@venues.test",
      password: "VendorPassword!88",
      vendorCategory: "Function Hall",
      hallName: "Meera Grand Palace",
      location: "Hyderabad",
      area: "Madhapur",
      capacity: 600,
      pricePerDay: 90000,
    },
  });
  assert.equal(vSignup.status, 201);

  const vLogin = await api("/api/v1/owner/login", {
    method: "POST",
    body: { email: "meera@venues.test", password: "VendorPassword!88" },
  });
  assert.equal(vLogin.status, 200);
  assert.ok(vLogin.data.token && vLogin.data.token !== "owner_jwt_placeholder");
  const vendorToken = vLogin.data.token;

  const vDash = await api("/api/v1/owner/dashboard", { token: vendorToken });
  assert.equal(vDash.status, 200);
  assert.equal(vDash.data.halls.length, 1);

  // 10. Event Store Order with Coupon + Real Stock Deduction
  const prodRes = await api("/api/v1/store/products");
  assert.equal(prodRes.status, 200);
  const product = prodRes.data.items[0];
  const initialStock = product.stock;

  const ordRes = await api("/api/v1/orders/create", {
    method: "POST",
    token: customerToken,
    body: {
      items: [{ productId: product._id, quantity: 2 }],
      paymentMethod: "cod",
      couponCode: "JUEYM10",
    },
  });
  assert.equal(ordRes.status, 201);
  assert.ok(ordRes.data.order.discountAmount > 0);

  const prodAfter = await api("/api/v1/store/products");
  const updatedProduct = prodAfter.data.items.find((p) => p._id === product._id);
  assert.equal(updatedProduct.stock, initialStock - 2, "Inventory must be atomically deducted on order");

  // 11. Support Ticket & Real-Data Admin Overview Analytics
  const ticketRes = await api("/api/v1/crm/tickets", {
    method: "POST",
    token: customerToken,
    body: { subject: "Need bridal suite early check-in", message: "Can we check in at 7 AM?" },
  });
  assert.equal(ticketRes.status, 201);

  const overview = await api("/api/v1/admin/overview", { token: adminToken });
  assert.equal(overview.status, 200);
  assert.ok(overview.data.kpis.totalRevenue > 0, "Admin analytics must reflect real settled payments");
  assert.ok(overview.data.kpis.totalExpenses >= 15000);
  assert.ok(overview.data.kpis.openTickets >= 1);
});
