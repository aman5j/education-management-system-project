
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";

import app from "../app.js";

import tenantRoleRoutes from "../routes/tenantRole.routes.js";
import tenantStaffRoutes from "../routes/tenantStaff.routes.js";
import tenantAdmissionRoutes from "../routes/tenantAdmission.routes.js";
import tenantStudentRoutes from "../routes/tenantStudent.routes.js";
import tenantStudentDocumentRoutes from "../routes/tenantStudentDocument.routes.js";
import roleRoutes from "../routes/role.routes.js";

const appPath = new URL("../app.js", import.meta.url);

const readApp = async () =>
  fs.readFile(appPath, "utf8");

const stack = app.router.stack;

const getMountIndex = (router) =>
  stack.findIndex((layer) => layer.handle === router);

const countMounts = (router) =>
  stack.filter((layer) => layer.handle === router).length;

const findMountIndex = (code, routePath, routerName) => {
  const escapedPath = routePath.replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&"
  );

  const pattern = new RegExp(
    `app\\.use\\(\\s*["']${escapedPath}["']\\s*,\\s*${routerName}\\s*\\)`,
    "m"
  );

  const match = pattern.exec(code);

  return match ? match.index : -1;
};

test("Tenant Role router is imported exactly once", async () => {
  const code = await readApp();

  const matches = code.match(
    /import\s+tenantRoleRoutes\s+from\s+["']\.\/routes\/tenantRole\.routes\.js["'];/g
  ) || [];

  assert.equal(matches.length, 1);
});

test("Tenant Role router is mounted exactly once", async () => {
  const code = await readApp();

  const matches = code.match(
    /app\.use\(\s*["']\/api\/tenant\/roles["']\s*,\s*tenantRoleRoutes\s*\)/g
  ) || [];

  assert.equal(matches.length, 1);
});

test("Tenant Role router uses the correct API prefix", () => {
  const index = getMountIndex(tenantRoleRoutes);

  assert.ok(index >= 0, "Tenant Role router is not mounted");

  const layer = stack[index];

  assert.equal(layer.match("/api/tenant/roles"), true);
  assert.equal(layer.match("/api/tenant/roles/permissions"), true);
  assert.equal(layer.match("/api/tenant/roles/123"), true);

  assert.equal(
    layer.match("/api/tenant/staff"),
    false
  );
});

test("Tenant Role router is registered exactly once in Express", () => {
  assert.equal(countMounts(tenantRoleRoutes), 1);
});

test("specific tenant routers run before generic Student Document router", () => {
  const studentIndex = getMountIndex(tenantStudentRoutes);
  const admissionIndex = getMountIndex(tenantAdmissionRoutes);
  const staffIndex = getMountIndex(tenantStaffRoutes);
  const roleIndex = getMountIndex(tenantRoleRoutes);
  const documentIndex = getMountIndex(tenantStudentDocumentRoutes);

  assert.ok(studentIndex >= 0);
  assert.ok(admissionIndex >= 0);
  assert.ok(staffIndex >= 0);
  assert.ok(roleIndex >= 0);
  assert.ok(documentIndex >= 0);

  assert.ok(studentIndex < documentIndex);
  assert.ok(admissionIndex < documentIndex);
  assert.ok(staffIndex < documentIndex);
  assert.ok(roleIndex < documentIndex);
});

test("Tenant Role mount follows Tenant Staff mount", () => {
  const staffIndex = getMountIndex(tenantStaffRoutes);
  const roleIndex = getMountIndex(tenantRoleRoutes);

  assert.ok(staffIndex >= 0);
  assert.ok(roleIndex > staffIndex);
});

test("app.js contains the correct Staff and Role mount order", async () => {
  const code = await readApp();

  const admissionIndex = findMountIndex(
    code,
    "/api/tenant/admissions",
    "tenantAdmissionRoutes"
  );

  const staffIndex = findMountIndex(
    code,
    "/api/tenant/staff",
    "tenantStaffRoutes"
  );

  const roleIndex = findMountIndex(
    code,
    "/api/tenant/roles",
    "tenantRoleRoutes"
  );

  const documentIndex = findMountIndex(
    code,
    "/api/tenant",
    "tenantStudentDocumentRoutes"
  );

  assert.ok(admissionIndex >= 0);
  assert.ok(staffIndex > admissionIndex);
  assert.ok(roleIndex > staffIndex);
  assert.ok(documentIndex > roleIndex);
});

test("legacy Role API remains mounted unchanged", () => {
  const index = getMountIndex(roleRoutes);

  assert.ok(index >= 0, "Legacy Role router is not mounted");

  assert.equal(
    stack[index].match("/api/roles"),
    true
  );
});

test("legacy Role API mount remains present in app.js", async () => {
  const code = await readApp();

  assert.match(
    code,
    /import\s+roleRoutes\s+from\s+["']\.\/routes\/role\.routes\.js["'];/
  );

  assert.ok(
    findMountIndex(code, "/api/roles", "roleRoutes") >= 0
  );
});
