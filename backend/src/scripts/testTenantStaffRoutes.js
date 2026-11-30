
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";

import {
  createTenantStaffRouter,
} from "../routes/tenantStaff.routes.js";

const routePath = new URL(
  "../routes/tenantStaff.routes.js",
  import.meta.url
);

const controllerPath = new URL(
  "../controllers/tenantStaff.controller.js",
  import.meta.url
);

const createMiddleware = (name, calls) => {
  const middleware = (req, res, next) => {
    calls.push(name);
    next();
  };

  middleware.middlewareName = name;

  return middleware;
};

const createPermissionMiddleware = (calls) =>
  (permission) => {
    const middleware = (req, res, next) => {
      calls.push(permission);
      next();
    };

    middleware.permission = permission;
    return middleware;
  };

test("registers trusted tenant middleware before authentication", async () => {
  const calls = [];

  const router = createTenantStaffRouter({
    resolveTenantMiddleware: createMiddleware("resolve", calls),
    attachTenantModelsMiddleware: createMiddleware("models", calls),
    authenticateTenantMiddleware: createMiddleware("auth", calls),
    requirePermissionMiddleware: createPermissionMiddleware(calls),
  });

  assert.ok(router);

  const code = await fs.readFile(routePath, "utf8");

  const resolverIndex = code.indexOf("resolveTenantMiddleware");
  const modelIndex = code.indexOf("attachTenantModelsMiddleware");
  const authIndex = code.indexOf("authenticateTenantMiddleware");

  assert.ok(resolverIndex >= 0);
  assert.ok(modelIndex > resolverIndex);
  assert.ok(authIndex > modelIndex);
});

test("registers Staff list endpoint with users.view permission", async () => {
  const code = await fs.readFile(routePath, "utf8");

  assert.match(
    code,
    /\.get\([\s\S]*?requirePermissionMiddleware\("users\.view"\)[\s\S]*?getTenantStaff/
  );
});

test("registers Staff create endpoint with users.create permission", async () => {
  const code = await fs.readFile(routePath, "utf8");

  assert.match(
    code,
    /\.post\([\s\S]*?requirePermissionMiddleware\("users\.create"\)[\s\S]*?createTenantStaff/
  );
});

test("registers Staff status update with users.suspend permission", async () => {
  const code = await fs.readFile(routePath, "utf8");

  assert.match(
    code,
    /requirePermissionMiddleware\("users\.suspend"\)[\s\S]*?updateTenantStaffStatus/
  );
});

test("registers Staff password reset with users.reset_password permission", async () => {
  const code = await fs.readFile(routePath, "utf8");

  assert.match(
    code,
    /requirePermissionMiddleware\("users\.reset_password"\)[\s\S]*?resetTenantStaffPassword/
  );
});

test("registers only the expected Staff routes", async () => {
  const router = createTenantStaffRouter({
    resolveTenantMiddleware: (req, res, next) => next(),
    attachTenantModelsMiddleware: (req, res, next) => next(),
    authenticateTenantMiddleware: (req, res, next) => next(),
    requirePermissionMiddleware: () => (req, res, next) => next(),
  });

  const routes = router.stack
    .filter((layer) => layer.route)
    .map((layer) => ({
      path: layer.route.path,
      methods: Object.keys(layer.route.methods)
        .filter((method) => layer.route.methods[method])
        .sort(),
    }));

  assert.deepEqual(routes, [
    {
      path: "/",
      methods: ["get", "post"],
    },
    {
      path: "/:id/status",
      methods: ["patch"],
    },
    {
      path: "/:id/password",
      methods: ["patch"],
    },
  ]);
});

test("uses only registered account-management permissions", async () => {
  const code = await fs.readFile(routePath, "utf8");

  for (const permission of [
    "users.view",
    "users.create",
    "users.suspend",
    "users.reset_password",
  ]) {
    assert.ok(
      code.includes(`"${permission}"`),
      `Missing permission ${permission}`
    );
  }

  assert.doesNotMatch(
    code,
    /staff\.view|staff\.create|staff\.update|staff\.delete/
  );
});

test("Staff routes use tenant authentication and authorization", async () => {
  const code = await fs.readFile(routePath, "utf8");

  assert.match(code, /tenantResolver\.middleware/);
  assert.match(code, /tenantModelContext\.middleware/);
  assert.match(code, /tenantAuth\.middleware/);
  assert.match(code, /tenantAuthorization\.middleware/);

  assert.doesNotMatch(
    code,
    /auth\.middleware|permission\.middleware/
  );
});

test("Staff controller exports all expected handlers", async () => {
  const code = await fs.readFile(controllerPath, "utf8");

  for (const handler of [
    "getTenantStaff",
    "createTenantStaff",
    "updateTenantStaffStatus",
    "resetTenantStaffPassword",
  ]) {
    assert.match(
      code,
      new RegExp(`export const ${handler}`)
    );
  }
});

test("Staff routes do not accept browser-supplied tenant selectors", async () => {
  const code = await fs.readFile(routePath, "utf8");

  assert.doesNotMatch(
    code,
    /req\.body\.instituteId|req\.query\.instituteId|req\.body\.collectionPrefix|req\.query\.collectionPrefix/
  );
});
