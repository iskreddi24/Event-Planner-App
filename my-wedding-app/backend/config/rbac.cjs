/**
 * Centralized Enterprise Role-Based & Permission-Based Access Control (RBAC)
 * Supports backward-compatible legacy role names ("user" -> customer, "hallOwner" -> vendor)
 */

const ROLES = {
  SUPER_ADMIN: "super_admin",
  ADMIN: "admin",
  CUSTOMER: "customer",
  USER: "user", // legacy alias for customer
  VENDOR: "vendor",
  HALL_OWNER: "hallOwner", // legacy alias for vendor (hall owner)
  EVENT_MANAGER: "event_manager",
  SUPPORT: "support",
};

const ROLE_PERMISSIONS = {
  super_admin: ["*"],
  admin: [
    "dashboard:admin",
    "bookings:read_all",
    "bookings:manage",
    "quotations:manage",
    "services:manage",
    "halls:manage",
    "vendors:read",
    "vendors:verify",
    "customers:read",
    "customers:manage",
    "store:manage",
    "inventory:manage",
    "orders:manage",
    "payments:read",
    "refunds:process",
    "crm:manage",
    "support:manage",
    "reviews:moderate",
    "coupons:manage",
    "notifications:send",
    "operations:read",
    "operations:assign",
    "reports:read",
    "cms:manage",
  ],
  vendor: [
    "dashboard:vendor",
    "halls:own",
    "services:own",
    "availability:own",
    "bookings:vendor_read",
    "bookings:vendor_respond",
    "quotations:vendor",
    "payouts:own",
    "reviews:read",
  ],
  hallOwner: [
    "dashboard:vendor",
    "halls:own",
    "services:own",
    "availability:own",
    "bookings:vendor_read",
    "bookings:vendor_respond",
    "quotations:vendor",
    "payouts:own",
    "reviews:read",
  ],
  event_manager: [
    "dashboard:operations",
    "operations:assigned",
    "tasks:manage",
    "expenses:manage",
    "bookings:assigned_read",
    "notifications:own",
  ],
  support: [
    "dashboard:support",
    "support:manage",
    "crm:read",
    "crm:manage",
    "customers:read",
    "bookings:support_read",
    "notifications:own",
  ],
  customer: [
    "dashboard:customer",
    "bookings:own",
    "quotations:own",
    "orders:own",
    "payments:own",
    "reviews:create",
    "support:own",
    "wishlist:own",
    "notifications:own",
  ],
  user: [
    "dashboard:customer",
    "bookings:own",
    "quotations:own",
    "orders:own",
    "payments:own",
    "reviews:create",
    "support:own",
    "wishlist:own",
    "notifications:own",
  ],
};

function normalizeRole(role) {
  if (!role) return ROLES.CUSTOMER;
  if (role === "user") return ROLES.CUSTOMER;
  if (role === "hallOwner") return ROLES.VENDOR;
  return role;
}

function isAdminRole(role) {
  return role === ROLES.SUPER_ADMIN || role === ROLES.ADMIN;
}

function isSuperAdminRole(role) {
  return role === ROLES.SUPER_ADMIN;
}

function isVendorRole(role) {
  return role === ROLES.VENDOR || role === ROLES.HALL_OWNER;
}

function getEffectivePermissions(user) {
  if (!user) return [];
  const base = ROLE_PERMISSIONS[user.role] || ROLE_PERMISSIONS[normalizeRole(user.role)] || [];
  const custom = Array.isArray(user.permissions)
    ? user.permissions
    : Array.isArray(user.customPermissions)
      ? user.customPermissions
      : [];
  return Array.from(new Set([...base, ...custom]));
}

function hasPermission(user, requiredPermission) {
  if (!user) return false;
  const perms = getEffectivePermissions(user);
  if (perms.includes("*")) return true;
  if (perms.includes(requiredPermission)) return true;
  const [domain] = requiredPermission.split(":");
  if (perms.includes(`${domain}:*`)) return true;
  return false;
}

module.exports = {
  ROLES,
  ROLE_PERMISSIONS,
  normalizeRole,
  isAdminRole,
  isSuperAdminRole,
  isVendorRole,
  getEffectivePermissions,
  hasPermission,
};
