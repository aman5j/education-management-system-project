
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";

import app from "../app.js";

import tenantAdmissionRoutes from "../routes/tenantAdmission.routes.js";
import tenantStudentRoutes from "../routes/tenantStudent.routes.js";
import tenantStudentDocumentRoutes from "../routes/tenantStudentDocument.routes.js";

import legacyAdmissionRoutes from "../routes/admission.routes.js";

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

test("tenant Admission router is imported exactly once", async () => {
  const code = await readApp();

  const matches = code.match(
    /import\s+tenantAdmissionRoutes\s+from\s+["']\.\/routes\/tenantAdmission\.routes\.js["'];/g
  ) || [];

  assert.equal(matches.length, 1);
});

test("tenant Admission router is mounted exactly once", async () => {
  const code = await readApp();

  const matches = code.match(
    /app\.use\(\s*["']\/api\/tenant\/admissions["']\s*,\s*tenantAdmissionRoutes\s*\)/g
  ) || [];

  assert.equal(matches.length, 1);
});

test("tenant Admission router uses the correct API prefix", () => {
  const index = getMountIndex(tenantAdmissionRoutes);

  assert.ok(index >= 0, "Tenant Admission router is not mounted");

  const layer = stack[index];

  assert.equal(
    layer.match("/api/tenant/admissions"),
    true
  );

  assert.equal(
    layer.match("/api/tenant/admissions/123"),
    true
  );

  assert.equal(
    layer.match("/api/tenant/students"),
    false
  );
});

test("tenant Admission router is registered exactly once in Express", () => {
  assert.equal(countMounts(tenantAdmissionRoutes), 1);
});

test("specific Admission router runs after Student and before generic Student Document router", () => {
  const studentIndex = getMountIndex(tenantStudentRoutes);
  const admissionIndex = getMountIndex(tenantAdmissionRoutes);
  const documentIndex = getMountIndex(tenantStudentDocumentRoutes);

  assert.ok(studentIndex >= 0, "Tenant Student router is not mounted");
  assert.ok(admissionIndex >= 0, "Tenant Admission router is not mounted");
  assert.ok(documentIndex >= 0, "Generic Student Document router is not mounted");

  assert.ok(
    studentIndex < admissionIndex,
    "Tenant Student router should be mounted before Admission router"
  );

  assert.ok(
    admissionIndex < documentIndex,
    "Tenant Admission router must be mounted before generic Student Document router"
  );
});

test("Admission mount is correctly ordered in app.js", async () => {
  const code = await readApp();

  const studentIndex = findMountIndex(
    code,
    "/api/tenant/students",
    "tenantStudentRoutes"
  );

  const admissionIndex = findMountIndex(
    code,
    "/api/tenant/admissions",
    "tenantAdmissionRoutes"
  );

  const documentIndex = findMountIndex(
    code,
    "/api/tenant",
    "tenantStudentDocumentRoutes"
  );

  assert.ok(studentIndex >= 0);
  assert.ok(admissionIndex >= 0);
  assert.ok(documentIndex >= 0);

  assert.ok(studentIndex < admissionIndex);
  assert.ok(admissionIndex < documentIndex);
});

test("legacy Admission API remains mounted at /api/admissions", () => {
  const index = getMountIndex(legacyAdmissionRoutes);

  assert.ok(index >= 0, "Legacy Admission router is not mounted");

  assert.equal(
    stack[index].match("/api/admissions"),
    true
  );
});

test("legacy Admission route remains present in app.js", async () => {
  const code = await readApp();

  assert.match(
    code,
    /import\s+admissionRoutes\s+from\s+["']\.\/routes\/admission\.routes\.js["'];/
  );

  assert.ok(
    findMountIndex(code, "/api/admissions", "admissionRoutes") >= 0
  );
});
