
import fs from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";

const root = process.cwd();

const read = (relativePath) =>
  fs.readFile(
    path.join(root, relativePath),
    "utf8"
  );

const runCommand = (label, args) => {
  console.log(`\n========== ${label} ==========\n`);

  const result = spawnSync(
    process.execPath,
    args,
    {
      cwd: root,
      encoding: "utf8",
      env: process.env,
      maxBuffer: 10 * 1024 * 1024,
    }
  );

  if (result.stdout) {
    process.stdout.write(result.stdout);
  }

  if (result.stderr) {
    process.stderr.write(result.stderr);
  }

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    throw new Error(
      `${label} failed with exit code ${result.status}`
    );
  }

  if (
    result.stdout?.includes("SAFE STOP:") ||
    result.stderr?.includes("SAFE STOP:")
  ) {
    throw new Error(
      `${label} stopped safely without completing its integration checks.`
    );
  }

  console.log(`\nPASS: ${label}`);
};

const staticAudit = async () => {
  console.log("\n========== Static Role Separation Audit ==========\n");

  const [
    legacyRoleController,
    legacyRoleRoutes,
    tenantRoleController,
    tenantRoleRoutes,
    app,
  ] = await Promise.all([
    read("src/controllers/role.controller.js"),
    read("src/routes/role.routes.js"),
    read("src/controllers/tenantRole.controller.js"),
    read("src/routes/tenantRole.routes.js"),
    read("src/app.js"),
  ]);

  // Legacy Role controller must continue using legacy models.
  assert.match(
    legacyRoleController,
    /from\s+["']\.\.\/models\/Role\.js["']/
  );

  assert.match(
    legacyRoleController,
    /from\s+["']\.\.\/models\/User\.js["']/
  );

  // Legacy Role routes must remain Admin-only.
  assert.match(
    legacyRoleRoutes,
    /router\.use\(authenticate\)/
  );

  assert.match(
    legacyRoleRoutes,
    /router\.use\(authorizeRoles\(["']admin["']\)\)/
  );

  // Tenant Role controller must use tenant model accessors.
  assert.match(
    tenantRoleController,
    /req\.getTenantModel/
  );

  assert.doesNotMatch(
    tenantRoleController,
    /from\s+["']\.\.\/models\/(Role|User)\.js["']/
  );

  // Tenant Role routes must use tenant authentication and permissions.
  assert.match(
    tenantRoleRoutes,
    /tenantResolver\.middleware/
  );

  assert.match(
    tenantRoleRoutes,
    /tenantModelContext\.middleware/
  );

  assert.match(
    tenantRoleRoutes,
    /tenantAuth\.middleware/
  );

  assert.match(
    tenantRoleRoutes,
    /tenantAuthorization\.middleware/
  );

  // Both API mounts must remain present exactly once.
  const tenantMounts = app.match(
    /app\.use\(\s*["']\/api\/tenant\/roles["']\s*,\s*tenantRoleRoutes\s*\)/g
  ) || [];

  const legacyMounts = app.match(
    /app\.use\(\s*["']\/api\/roles["']\s*,\s*roleRoutes\s*\)/g
  ) || [];

  assert.equal(
    tenantMounts.length,
    1,
    "Tenant Role API must be mounted exactly once"
  );

  assert.equal(
    legacyMounts.length,
    1,
    "Legacy Role API must be mounted exactly once"
  );

  console.log(
    "PASS: Legacy Role controller still uses legacy models"
  );

  console.log(
    "PASS: Legacy Role API remains Admin-only"
  );

  console.log(
    "PASS: Tenant Role controller uses tenant model accessors"
  );

  console.log(
    "PASS: Tenant Role routes use trusted tenant middleware"
  );

  console.log(
    "PASS: Legacy and Tenant Role APIs remain separately mounted"
  );
};

const suites = [
  {
    label: "Tenant Role readiness",
    args: [
      "--test",
      "src/scripts/testTenantRoleReadiness.js",
    ],
  },
  {
    label: "Tenant Role controller",
    args: [
      "--test",
      "src/scripts/testTenantRoleController.js",
    ],
  },
  {
    label: "Tenant Role routes",
    args: [
      "--test",
      "src/scripts/testTenantRoleRoutes.js",
    ],
  },
  {
    label: "Tenant Role mount",
    args: [
      "--test",
      "src/scripts/testTenantRoleMount.js",
    ],
  },
  {
    label: "Tenant Role HTTP integration",
    args: [
      "src/scripts/testTenantRoleHttp.js",
    ],
  },
  {
    label: "Tenant Staff controller",
    args: [
      "--test",
      "src/scripts/testTenantStaffController.js",
    ],
  },
  {
    label: "Tenant Staff routes",
    args: [
      "--test",
      "src/scripts/testTenantStaffRoutes.js",
    ],
  },
  {
    label: "Tenant Staff mount",
    args: [
      "--test",
      "src/scripts/testTenantStaffMount.js",
    ],
  },
  {
    label: "Tenant Staff HTTP integration",
    args: [
      "src/scripts/testTenantStaffHttp.js",
    ],
  },
];

let completed = 0;

try {
  await staticAudit();

  for (const suite of suites) {
    runCommand(suite.label, suite.args);
    completed += 1;
  }

  console.log("\n==============================================");
  console.log("TENANT ROLE + STAFF REGRESSION AUDIT PASSED");
  console.log(`Completed suites: ${completed}/${suites.length}`);
  console.log("Static Role separation audit: PASSED");
  console.log("==============================================\n");
} catch (error) {
  console.error("\nREGRESSION AUDIT FAILED");
  console.error(error.stack || error.message);

  process.exitCode = 1;
}
