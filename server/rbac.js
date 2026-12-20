"use strict";

// Role-based access control for the separate /admin/ portal.
// Permissions are additive per role. `super_admin` receives every permission.
const { ServiceError } = require("./errors");

const ADMIN_ROLE_PERMISSIONS = Object.freeze({
  admin: Object.freeze([
    "admin.overview.read",
    "admin.users.read",
    "admin.users.create",
    "admin.users.status",
    "admin.users.password",
    "admin.users.quota",
    "admin.users.manage",
    "admin.workspaces.manage",
    "admin.security.read",
    "admin.audit.read",
    "admin.mfa.manage"
  ]),
  super_admin: Object.freeze(["*"])
});

function parseRoles(value) {
  if (Array.isArray(value)) return value;
  if (!value) return [];
  return String(value)
    .split(",")
    .map((role) => role.trim())
    .filter(Boolean);
}

function permissionsForRoles(roles) {
  const granted = new Set();
  for (const role of parseRoles(roles)) {
    const list = ADMIN_ROLE_PERMISSIONS[role] || [];
    for (const permission of list) granted.add(permission);
  }
  return Array.from(granted).sort();
}

function hasPermission(roles, permission) {
  const permissions = permissionsForRoles(roles);
  return permissions.includes("*") || permissions.includes(permission);
}

function requirePermission(user, permission) {
  if (!user || !hasPermission(user.roles, permission)) {
    throw new ServiceError(
      403,
      "forbidden",
      "Tài khoản quản trị không có quyền thực hiện thao tác này."
    );
  }
  return user;
}

module.exports = {
  ADMIN_ROLE_PERMISSIONS,
  parseRoles,
  permissionsForRoles,
  hasPermission,
  requirePermission
};
