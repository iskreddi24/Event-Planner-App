/**
 * JUEYM Events — MongoDB Production Index & Schema Migration Script
 * Safe, idempotent migration script that never drops or overwrites existing production records.
 */
const mongoose = require("mongoose");
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });

async function runMigrations() {
  const uri = process.env.MONGODB_CONNECTION_URI || process.env.MONGO_URI;
  if (!uri) {
    console.log("[Migrate] No MONGODB_CONNECTION_URI configured. Local persistent store requires no MongoDB migration.");
    process.exit(0);
  }

  await mongoose.connect(uri);
  console.log("[Migrate] Connected to MongoDB. Ensuring enterprise indexes...");

  const db = mongoose.connection.db;

  // Idempotent compound indexes for double-booking prevention & query performance
  await db.collection("bookings").createIndex(
    { hall: 1, date: 1, timeSlot: 1 },
    { name: "idx_booking_hall_date_slot" }
  );
  await db.collection("bookings").createIndex(
    { referenceNumber: 1 },
    { unique: true, sparse: true, name: "idx_booking_ref_unique" }
  );
  await db.collection("users").createIndex(
    { email: 1 },
    { unique: true, name: "idx_user_email_unique" }
  );
  await db.collection("orders").createIndex(
    { user: 1, createdAt: -1 },
    { name: "idx_order_user_created" }
  );
  await db.collection("payments").createIndex(
    { transactionRef: 1 },
    { unique: true, sparse: true, name: "idx_payment_tx_unique" }
  );
  await db.collection("auditlogs").createIndex(
    { createdAt: -1, entityType: 1 },
    { name: "idx_audit_created_entity" }
  );

  console.log("[Migrate] Enterprise indexes verified successfully.");
  await mongoose.disconnect();
}

runMigrations().catch((err) => {
  console.error("[Migrate] Migration failed:", err.message);
  process.exit(1);
});
