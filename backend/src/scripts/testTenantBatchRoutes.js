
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

const permissions = [];

const requirePermission = (permission) => {
  const middleware = marker(`permission:${permission}`);
  permissions.push(permission);
  return middleware;
};

const router = createTenantBatchRouter({
  resolveTenantMiddleware: resolver,
  attachTenantModelsMiddleware: attach,
  authenticateTenantMiddleware: authenticate,
  requirePermissionMiddleware: requirePermission,
});

const getRoute = (method, path) =>
  router.stack.find(
    (layer) =>
      layer.route &&
      layer.route.path === path &&
      layer.route.methods[method]
  )?.route;

test("registers trusted tenant middleware before authentication", () => {
  assert.equal(router.stack[0].handle, resolver);
  assert.equal(router.stack[1].handle, attach);
  assert.equal(router.stack[2].handle, authenticate);
});

test("registers Batch list and create endpoints", () => {
  const route = getRoute("get", "/");
  assert.ok(route);
  assert.ok(getRoute("post", "/"));

  assert.equal(
    route.stack[0].handle.marker,
    "permission:batches.view"
  );

  const postRoute = getRoute("post", "/");
  assert.equal(
    postRoute.stack[0].handle.marker,
    "permission:batches.create"
  );
});

test("registers Batch detail, update and delete endpoints", () => {
  assert.ok(getRoute("get", "/:id"));
  assert.ok(getRoute("put", "/:id"));
  assert.ok(getRoute("delete", "/:id"));

  assert.equal(
    getRoute("get", "/:id").stack[0].handle.marker,
    "permission:batches.view"
  );

  assert.equal(
    getRoute("put", "/:id").stack[0].handle.marker,
    "permission:batches.update"
  );

  assert.equal(
    getRoute("delete", "/:id").stack[0].handle.marker,
    "permission:batches.delete"
  );
});

test("permission middleware is present before every controller", () => {
  for (const layer of router.stack) {
    if (!layer.route) continue;

    assert.ok(layer.route.stack.length >= 2);

    assert.match(
      layer.route.stack[0].handle.marker,
      /^permission:batches\./
    );

    assert.equal(
      typeof layer.route.stack[1].handle,
      "function"
    );
  }
});

test("does not register browser-controlled tenant selectors", () => {
  const registeredPaths = router.stack
    .filter((layer) => layer.route)
    .map((layer) => layer.route.path);

  assert.deepEqual(
    registeredPaths.sort(),
    ["/", "/", "/:id", "/:id", "/:id"].sort()
  );
});
