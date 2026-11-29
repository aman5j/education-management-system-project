
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";

const appPath = new URL("../app.js", import.meta.url);

const readApp = async () => fs.readFile(appPath, "utf8");

const findMountIndex = (code, routePath, routerName) => {
  const pattern = new RegExp(
    `app\\.use\\(\\s*["']${routePath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']\\s*,\\s*${routerName}\\s*\\)`,
    "m"
  );

  const match = pattern.exec(code);
  return match ? match.index : -1;
};

test("tenant Student router is imported exactly once", async () => {
  const code = await readApp();

  const matches = code.match(
    /import\s+tenantStudentRoutes\s+from\s+["']\.\/routes\/tenantStudent\.routes\.js["'];/g
  ) || [];

  assert.equal(matches.length, 1);
});

test("tenant Student router is mounted exactly once", async () => {
  const code = await readApp();

  const studentIndex = findMountIndex(
    code,
    "/api/tenant/students",
    "tenantStudentRoutes"
  );

  assert.ok(studentIndex >= 0, "Tenant Student mount was not found");

  const matches = code.match(
    /app\.use\(\s*["']\/api\/tenant\/students["']\s*,\s*tenantStudentRoutes\s*\)/g
  ) || [];

  assert.equal(matches.length, 1);
});

test("tenant Student router uses the correct API prefix", async () => {
  const code = await readApp();

  assert.ok(
    findMountIndex(
      code,
      "/api/tenant/students",
      "tenantStudentRoutes"
    ) >= 0
  );
});

test("specific Student router runs before generic Student Document router", async () => {
  const code = await readApp();

  const studentIndex = findMountIndex(
    code,
    "/api/tenant/students",
    "tenantStudentRoutes"
  );

  const genericIndex = findMountIndex(
    code,
    "/api/tenant",
    "tenantStudentDocumentRoutes"
  );

  assert.ok(studentIndex >= 0, "Specific Student router mount was not found");
  assert.ok(genericIndex >= 0, "Generic Student Document router mount was not found");
  assert.ok(
    genericIndex > studentIndex,
    "Generic Student Document router must be mounted after the specific Student router"
  );
});

test("legacy Student API remains mounted", async () => {
  const code = await readApp();

  assert.ok(
    findMountIndex(code, "/api/students", "studentRoutes") >= 0
  );
});

test("legacy Student Document API remains mounted", async () => {
  const code = await readApp();

  assert.ok(
    findMountIndex(code, "/api/students", "studentDocumentRoutes") >= 0
  );
});
