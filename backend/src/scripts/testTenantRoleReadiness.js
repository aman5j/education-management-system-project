
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = async (relativePath) => {
  const fileUrl = new URL(relativePath, import.meta.url);
  return readFile(fileUrl, "utf8");
};

const [
  roleController,
  roleRoutes,
  roleSchema,
  userSchema,
  permissions,
  tenantRegistry,
  tenantAuthorization,
  tenantStaffRoutes,
  appSource,
] = await Promise.all([
  read("../controllers/role.controller.js"),
  read("../routes/role.routes.js"),
  read("../models/schemas/Role.schema.js"),
  read("../models/schemas/User.schema.js"),
  read("../constants/permissions.js"),
  read("../config/tenantCollectionRegistry.js"),
  read("../middleware/tenantAuthorization.middleware.js"),
  read("../routes/tenantStaff.routes.js"),
  read("../app.js"),
]);

test("Role model is registered as a tenant model", () => {
  assert.match(
    tenantRegistry,
    /Role:\s*"roles"/
  );
});

test("Role schema supports custom Staff roles", () => {
  assert.match(
    roleSchema,
    /roleType:\s*\{[\s\S]*?enum:\s*\["staff",\s*"system",\s*"legacy"\]/
  );

  assert.match(roleSchema, /isSystem/);
  assert.match(roleSchema, /isActive/);
  assert.match(roleSchema, /permissions/);
  assert.match(roleSchema, /unique:\s*true/);
});

test("Role schema protects system-role consistency", () => {
  assert.match(
    roleSchema,
    /this\.isSystem\s*&&\s*this\.roleType\s*!==\s*"system"/
  );

  assert.match(
    roleSchema,
    /this\.roleType\s*===\s*"system"\s*&&\s*!this\.isSystem/
  );
});

test("User schema has tenant assignedRole relationship", () => {
  assert.match(
    userSchema,
    /assignedRole:\s*\{[\s\S]*?ref:\s*"Role"/
  );

  assert.match(
    userSchema,
    /role:\s*\{[\s\S]*?enum:\s*\["admin",\s*"staff",\s*"student",\s*"website_editor"\]/
  );
});

test("Role permissions exist in the permission registry", () => {
  const expectedPermissions = [
    "roles.view",
    "roles.create",
    "roles.update",
    "roles.delete",
    "roles.manage_permissions",
  ];

  for (const permission of expectedPermissions) {
    assert.ok(
      permissions.includes(`"${permission}"`),
      `Missing permission: ${permission}`
    );
  }
});

test("Tenant authorization validates permissions against registry", () => {
  assert.match(
    tenantAuthorization,
    /ALL_PERMISSION_KEYS/
  );

  assert.match(
    tenantAuthorization,
    /ALL_TENANT_PERMISSIONS\.has\(permission\)/
  );

  assert.match(
    tenantAuthorization,
    /assignedRole\.isActive\s*!==\s*true/
  );
});

test("Legacy Role controller still uses global models", () => {
  assert.match(
    roleController,
    /import Role from "\.\.\/models\/Role\.js"/
  );

  assert.match(
    roleController,
    /import User from "\.\.\/models\/User\.js"/
  );
});

test("Legacy Role controller protects assigned Staff roles", () => {
  assert.match(
    roleController,
    /User\.exists\(\{[\s\S]*?assignedRole:\s*role\._id,[\s\S]*?role:\s*"staff"/
  );

  assert.match(
    roleController,
    /Staff role not found/
  );

  assert.match(
    roleController,
    /roleType:\s*"staff"/
  );

  assert.match(
    roleController,
    /isSystem:\s*false/
  );
});

test("Legacy Role routes remain Admin-only", () => {
  assert.match(
    roleRoutes,
    /router\.use\(authenticate\)/
  );

  assert.match(
    roleRoutes,
    /router\.use\(authorizeRoles\("admin"\)\)/
  );

  assert.match(
    roleRoutes,
    /router\.get\("\/permissions",\s*listAvailablePermissions\)/
  );
});

test("Legacy Role API remains mounted and Tenant Staff API remains separate", () => {
  assert.match(
    appSource,
    /app\.use\(\s*"\/api\/roles"\s*,\s*roleRoutes\s*\)/
  );

  assert.match(
    appSource,
    /app\.use\(\s*"\/api\/tenant\/staff"\s*,\s*tenantStaffRoutes\s*\)/
  );

  assert.match(
    tenantStaffRoutes,
    /requirePermissionMiddleware\("users\.view"\)/
  );
});

console.log("\nTenant Role readiness audit finished.");
console.log("No MongoDB connection or database writes were performed.");
