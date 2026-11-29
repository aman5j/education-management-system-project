
import test from "node:test";
import assert from "node:assert/strict";

import {
  createTenantBatchRouter,
} from "../routes/tenantBatch.routes.js";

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

const router = createTenantBatchRouter({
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

  return route.stack.filter(
    (layer) => layer.method === method
  );
};

const assertPermissionBeforeController = (
  path,
  method,
  permission
) => {
  const handlers = getMethodHandlers(path, method);

  assert.equal(
    handlers.length,
    2,
    `${method.toUpperCase()} ${path} should have permission and controller handlers`
  );

  assert.equal(
    handlers[0].handle.marker,
    `permission:${permission}`
  );

  assert.equal(
    typeof handlers[1].handle,
    "function"
  );
};

test("registers trusted tenant middleware before authentication", () => {
  assert.equal(router.stack[0].handle, resolver);
  assert.equal(router.stack[1].handle, attach);
  assert.equal(router.stack[2].handle, authenticate);
});

test("registers Batch list and create endpoints with correct permissions", () => {
  assertPermissionBeforeController(
    "/",
    "get",
    "batches.view"
  );

  assertPermissionBeforeController(
    "/",
    "post",
    "batches.create"
  );
});

test("registers Batch detail, update and delete endpoints with correct permissions", () => {
  assertPermissionBeforeController(
    "/:id",
    "get",
    "batches.view"
  );

  assertPermissionBeforeController(
    "/:id",
    "put",
    "batches.update"
  );

  assertPermissionBeforeController(
    "/:id",
    "delete",
    "batches.delete"
  );
});

test("permission middleware is before every Batch controller", () => {
  const checks = [
    ["/", "get", "batches.view"],
    ["/", "post", "batches.create"],
    ["/:id", "get", "batches.view"],
    ["/:id", "put", "batches.update"],
    ["/:id", "delete", "batches.delete"],
  ];

  for (const [path, method, permission] of checks) {
    assertPermissionBeforeController(
      path,
      method,
      permission
    );
  }
});

test("registers only the expected Batch paths and no tenant selectors", () => {
  const registeredPaths = router.stack
    .filter((layer) => layer.route)
    .map((layer) => layer.route.path)
    .sort();

  assert.deepEqual(
    registeredPaths,
    ["/", "/:id"]
  );

  assert.equal(
    router.stack.some(
      (layer) =>
        layer.route &&
        /instituteId|collectionPrefix|tenantId/.test(
          String(layer.route.path)
        )
    ),
    false
  );
});
