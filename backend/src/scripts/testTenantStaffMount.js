
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";

import app from "../app.js";
import tenantStaffRoutes from "../routes/tenantStaff.routes.js";
import tenantAdmissionRoutes from "../routes/tenantAdmission.routes.js";
import tenantStudentRoutes from "../routes/tenantStudent.routes.js";
import tenantStudentDocumentRoutes from "../routes/tenantStudentDocument.routes.js";
import staffRoutes from "../routes/staff.routes.js";

const appPath = new URL("../app.js", import.meta.url);

const readApp = async () => fs.readFile(appPath, "utf8");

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

test("Tenant Staff router is imported exactly once", async () => {
  const code = await readApp();

  const matches = code.match(
    /import\s+tenantStaffRoutes\s+from\s+["']\.\/routes\/tenantStaff\.routes\.js["'];/g
  ) || [];

  assert.equal(matches.length, 1);
});

test("Tenant Staff router is mounted exactly once", async () => {
  const code = await readApp();

  const matches = code.match(
    /app\.use\(\s*["']\/api\/tenant\/staff["']\s*,\s*tenantStaffRoutes\s*\)/g
  ) || [];

  assert.equal(matches.length, 1);
});

test("Tenant Staff router uses the correct API prefix", () => {
  const index = getMountIndex(tenantStaffRoutes);

  assert.ok(index >= 0, "Tenant Staff router is not mounted");

  const layer = stack[index];

  assert.equal(layer.match("/api/tenant/staff"), true);
  assert.equal(layer.match("/api/tenant/staff/123/status"), true);
  assert.equal(layer.match("/api/tenant/staff/123/password"), true);
  assert.equal(layer.match("/api/tenant/students"), false);
});

test("Tenant Staff router is registered exactly once in Express", () => {
  assert.equal(countMounts(tenantStaffRoutes), 1);
});

test("specific routers run before generic Student Document router", () => {
  const studentIndex = getMountIndex(tenantStudentRoutes);
  const admissionIndex = getMountIndex(tenantAdmissionRoutes);
  const staffIndex = getMountIndex(tenantStaffRoutes);
  const documentIndex = getMountIndex(tenantStudentDocumentRoutes);

  assert.ok(studentIndex >= 0);
  assert.ok(admissionIndex >= 0);
  assert.ok(staffIndex >= 0);
  assert.ok(documentIndex >= 0);

  assert.ok(studentIndex < documentIndex);
  assert.ok(admissionIndex < documentIndex);
  assert.ok(staffIndex < documentIndex);
});

test("Tenant Staff mount follows Admission mount", () => {
  const admissionIndex = getMountIndex(tenantAdmissionRoutes);
  const staffIndex = getMountIndex(tenantStaffRoutes);

  assert.ok(admissionIndex >= 0);
  assert.ok(staffIndex > admissionIndex);
});

test("app.js contains correct Staff mount order", async () => {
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

  const documentIndex = findMountIndex(
    code,
    "/api/tenant",
    "tenantStudentDocumentRoutes"
  );

  assert.ok(admissionIndex >= 0);
  assert.ok(staffIndex > admissionIndex);
  assert.ok(documentIndex > staffIndex);
});

test("legacy Staff API remains mounted", async () => {
  const index = getMountIndex(staffRoutes);

  assert.ok(index >= 0, "Legacy Staff router is not mounted");

  assert.equal(
    stack[index].match("/api/staff"),
    true
  );
});

test("legacy Staff API mount remains present in app.js", async () => {
  const code = await readApp();

  assert.match(
    code,
    /import\s+staffRoutes\s+from\s+["']\.\/routes\/staff\.routes\.js["'];/
  );

  assert.ok(
    findMountIndex(code, "/api/staff", "staffRoutes") >= 0
  );
});
