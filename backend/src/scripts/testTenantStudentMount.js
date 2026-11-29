
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";

const appPath = new URL("../app.js", import.meta.url);

test("tenant Student router is imported exactly once", async () => {
  const code = await fs.readFile(appPath, "utf8");

  const matches = code.match(
    /import tenantStudentRoutes from "\.\/routes\/tenantStudent\.routes\.js";/g
  ) || [];

  assert.equal(matches.length, 1);
});

test("tenant Student router is mounted exactly once", async () => {
  const code = await fs.readFile(appPath, "utf8");

  const matches = code.match(
    /app\.use\(\s*"\/api\/tenant\/students",\s*tenantStudentRoutes\s*\);/g
  ) || [];

  assert.equal(matches.length, 1);
});

test("tenant Student router uses the correct API prefix", async () => {
  const code = await fs.readFile(appPath, "utf8");

  assert.match(
    code,
    /app\.use\(\s*"\/api\/tenant\/students",\s*tenantStudentRoutes\s*\)/
  );
});

test("specific Student router runs before generic Student Document router", async () => {
  const code = await fs.readFile(appPath, "utf8");

  const studentIndex = code.indexOf(
    'app.use(\n  "/api/tenant/students",\n  tenantStudentRoutes'
  );

  const genericIndex = code.indexOf(
    'app.use(\n  "/api/tenant",\n  tenantStudentDocumentRoutes'
  );

  assert.ok(studentIndex >= 0);
  assert.ok(genericIndex > studentIndex);
});

test("legacy Student API remains mounted", async () => {
  const code = await fs.readFile(appPath, "utf8");

  assert.match(
    code,
    /app\.use\(\s*"\/api\/students",\s*studentRoutes\s*\)/
  );
});

test("legacy Student Document API remains mounted", async () => {
  const code = await fs.readFile(appPath, "utf8");

  assert.match(
    code,
    /app\.use\(\s*"\/api\/students",\s*studentDocumentRoutes\s*\)/
  );
});
