const dataStore = require("./dataStore.cjs");

/**
 * Centralized Notification Service
 * Persists notifications in store, delivers real-time via authorized Socket.IO rooms,
 * and queues email/WhatsApp hooks when server-side provider env vars are configured.
 */
function notifyUser({ io, userId, title, message, type = "info", category = "general", link = "", meta = {} }) {
  if (!userId) return null;
  const record = dataStore.insert("notifications", {
    userId: String(userId),
    title,
    message,
    type,
    category,
    link,
    meta,
    read: false,
    channels: {
      inApp: "delivered",
      email: process.env.SMTP_HOST ? "queued" : "not_configured",
      whatsapp: process.env.WHATSAPP_API_TOKEN ? "queued" : "not_configured",
    },
  });

  if (io) {
    io.to(`user:${userId}`).emit("notification:new", record);
  }
  return record;
}

function notifyAdmins({ io, title, message, type = "info", category = "admin", link = "", meta = {} }) {
  const admins = dataStore
    .find("users", {})
    .filter((u) => u.role === "super_admin" || u.role === "admin");

  const records = admins.map((a) =>
    notifyUser({ io, userId: a._id, title, message, type, category, link, meta })
  );
  if (io) {
    io.to("role:admin").emit("admin:alert", { title, message, type, category, link, createdAt: new Date().toISOString() });
  }
  return records;
}

module.exports = { notifyUser, notifyAdmins };
