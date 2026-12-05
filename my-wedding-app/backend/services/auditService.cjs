const dataStore = require("./dataStore.cjs");

function logAudit({ actorId, actorName, actorRole, action, entityType, entityId, details = {}, ip = "" }) {
  try {
    return dataStore.insert("auditLogs", {
      actorId: actorId ? String(actorId) : "system",
      actorName: actorName || "System",
      actorRole: actorRole || "system",
      action,
      entityType,
      entityId: entityId ? String(entityId) : "",
      details,
      ip,
    });
  } catch (err) {
    console.warn("[AuditService] Failed to record audit log:", err.message);
    return null;
  }
}

module.exports = { logAudit };
