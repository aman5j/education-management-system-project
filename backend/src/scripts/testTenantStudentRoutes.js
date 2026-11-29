
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";

const routePath = new URL(
  "../routes/tenantStudent.routes.js",
  import.meta.url
);

const controllerPath = new URL(
  "../controllers/tenantStudent.controller.js",
  import.meta.url
);

test("tenant Student router uses trusted middleware in correct order", async () => {
  const code = await fs.readFile(routePath, "utf8");

  const resolverIndex = code.indexOf("resolveTenantMiddleware");
  const modelIndex = code.indexOf("attachTenantModelsMiddleware");
  const authIndex = code.indexOf("authenticateTenantMiddleware");

  assert.ok(resolverIndex >= 0);
  assert.ok(modelIndex > resolverIndex);
  assert.ok(authIndex > modelIndex);
});

test("registers Student list and create endpoints with permissions", async () => {
  const code = await fs.readFile(routePath, "utf8");

  assert.match(
    code,
    /\.get\([\s\S]*?requirePermissionMiddleware\("students\.view"\)[\s\S]*?getTenantStudents/
  );

  assert.match(
    code,
    /\.post\([\s\S]*?requirePermissionMiddleware\("students\.create"\)[\s\S]*?createTenantStudent/
  );
});

test("registers Student detail, update and delete endpoints", async () => {
  const code = await fs.readFile(routePath, "utf8");

  assert.match(code, /getTenantStudent/);
  assert.match(code, /updateTenantStudent/);
  assert.match(code, /deleteTenantStudent/);

  assert.match(
    code,
    /requirePermissionMiddleware\("students\.view"\)/
  );

  assert.match(
    code,
    /requirePermissionMiddleware\("students\.update"\)/
  );

  assert.match(
    code,
    /requirePermissionMiddleware\("students\.delete"\)/
  );
});

test("registers status and attendance roster routes before the ID route", async () => {
  const code = await fs.readFile(routePath, "utf8");

  const rosterIndex = code.indexOf('"/attendance-roster"');
  const statusIndex = code.indexOf('"/:id/status"');
  const detailIndex = code.indexOf('.route("/:id")');

  assert.ok(rosterIndex >= 0);
  assert.ok(statusIndex > rosterIndex);
  assert.ok(detailIndex > statusIndex);
});

test("attendance roster uses attendance.view permission", async () => {
  const code = await fs.readFile(routePath, "utf8");

  assert.match(
    code,
    /requirePermissionMiddleware\("attendance\.view"\)[\s\S]*?getTenantAttendanceRoster/
  );
});

test("tenant Student routes do not use legacy authentication or upload middleware", async () => {
  const code = await fs.readFile(routePath, "utf8");

  assert.doesNotMatch(
    code,
    /auth\.middleware|permission\.middleware|studentUpload/
  );

  assert.match(
    code,
    /tenantAuth\.middleware/
  );

  assert.match(
    code,
    /tenantAuthorization\.middleware/
  );
});

test("tenant Student controller exports all expected handlers", async () => {
  const code = await fs.readFile(controllerPath, "utf8");

  for (const handler of [
    "getTenantAttendanceRoster",
    "getTenantStudents",
    "getTenantStudent",
    "createTenantStudent",
    "updateTenantStudent",
    "updateTenantStudentStatus",
    "deleteTenantStudent",
  ]) {
    assert.match(code, new RegExp(`export const ${handler}`));
  }
});

test("Student routes do not accept browser-supplied tenant selectors", async () => {
  const code = await fs.readFile(routePath, "utf8");

  assert.doesNotMatch(
    code,
    /req\.body\.instituteId|req\.query\.instituteId|req\.body\.collectionPrefix|req\.query\.collectionPrefix/
  );
});
