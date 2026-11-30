
import test from "node:test";
import assert from "node:assert/strict";

import {
  createTenantRoleRouter,
} from "../routes/tenantRole.routes.js";

import {
  getTenantRoles,
  getTenantAvailablePermissions,
  createTenantRole,
  updateTenantRole,
  deleteTenantRole,
} from "../controllers/tenantRole.controller.js";

const marker = (name) => {
  const fn = (req, res, next) => next();
  fn.marker = name;
  return fn;
};

const resolver = marker("resolveTenant");
const attach = marker("attachTenantModels");
const authenticate = marker("authenticateTenant");

const requirePermission = (permission) =>
  marker(`permission:${permission}`);

const router = createTenantRoleRouter({
  resolveTenantMiddleware: resolver,
  attachTenantModelsMiddleware: attach,
  authenticateTenantMiddleware: authenticate,
  requirePermissionMiddleware: requirePermission,
});

const getRoute = (path) =>
  router.stack.find(
    (layer) =>
      layer.route &&
      layer.route.path === path
  )?.route;

const getMethodHandlers = (path, method) => {
  const route = getRoute(path);

  if (!route) return [];

  return route.stack
    .filter((layer) => layer.method === method)
    .map((layer) => layer.handle);
};

const assertSimpleRoute = (
  path,
  method,
  permission,
  controller
) => {
  const handlers = getMethodHandlers(path, method);

  assert.equal(
    handlers.length,
    2,
    `${method.toUpperCase()} ${path} should have permission and controller handlers`
  );

  assert.equal(
    handlers[0].marker,
    `permission:${permission}`
  );

  assert.equal(handlers[1], controller);
};

test("registers trusted tenant middleware before authentication", () => {
  assert.equal(router.stack[0].handle, resolver);
  assert.equal(router.stack[1].handle, attach);
  assert.equal(router.stack[2].handle, authenticate);
});

test("registers the permissions endpoint with roles.view", () => {
  assertSimpleRoute(
    "/permissions",
    "get",
    "roles.view",
    getTenantAvailablePermissions
  );
});

test("registers Role list endpoint with roles.view", () => {
  assertSimpleRoute(
    "/",
    "get",
    "roles.view",
    getTenantRoles
  );
});

test("registers Role create endpoint with roles.create", () => {
  assertSimpleRoute(
    "/",
    "post",
    "roles.create",
    createTenantRole
  );
});

test("registers Role update endpoint with roles.update", () => {
  assertSimpleRoute(
    "/:id",
    "put",
    "roles.update",
    updateTenantRole
  );
});

test("registers Role delete endpoint with roles.delete", () => {
  assertSimpleRoute(
    "/:id",
    "delete",
    "roles.delete",
    deleteTenantRole
  );
});

test("uses the correct permission for every Role operation", () => {
  const checks = [
    ["/permissions", "get", "roles.view"],
    ["/", "get", "roles.view"],
    ["/", "post", "roles.create"],
    ["/:id", "put", "roles.update"],
    ["/:id", "delete", "roles.delete"],
  ];

  for (const [path, method, permission] of checks) {
    const handlers = getMethodHandlers(path, method);

    assert.ok(
      handlers.length > 0,
      `${method.toUpperCase()} ${path} is missing`
    );

    assert.equal(
      handlers[0].marker,
      `permission:${permission}`
    );
  }
});

test("registers only the expected Role routes", () => {
  const registeredRoutes = router.stack
    .filter((layer) => layer.route)
    .map((layer) => ({
      path: layer.route.path,
      methods: Object.keys(layer.route.methods)
        .filter((method) => layer.route.methods[method])
        .sort(),
    }));

  assert.deepEqual(registeredRoutes, [
    {
      path: "/permissions",
      methods: ["get"],
    },
    {
      path: "/",
      methods: ["get", "post"],
    },
    {
      path: "/:id",
      methods: ["delete", "put"],
    },
  ]);
});

test("uses tenant authentication and authorization middleware", async () => {
  const fs = await import("node:fs/promises");

  const routePath = new URL(
    "../routes/tenantRole.routes.js",
    import.meta.url
  );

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

test("does not accept browser-supplied tenant selectors", async () => {
  const fs = await import("node:fs/promises");

  const routePath = new URL(
    "../routes/tenantRole.routes.js",
    import.meta.url
  );

  const code = await fs.readFile(routePath, "utf8");

  assert.doesNotMatch(
    code,
    /req\.body\.instituteId|req\.query\.instituteId|req\.body\.collectionPrefix|req\.query\.collectionPrefix/
  );
});

test("does not introduce separate staff permission names", async () => {
  const fs = await import("node:fs/promises");

  const routePath = new URL(
    "../routes/tenantRole.routes.js",
    import.meta.url
  );

  const code = await fs.readFile(routePath, "utf8");

  for (const permission of [
    "roles.view",
    "roles.create",
    "roles.update",
    "roles.delete",
  ]) {
    assert.ok(code.includes(`"${permission}"`));
  }

  assert.doesNotMatch(
    code,
    /staff\.view|staff\.create|staff\.update|staff\.delete/
  );
});
