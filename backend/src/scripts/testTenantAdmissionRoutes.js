
import test from "node:test";
import assert from "node:assert/strict";

import {
  createTenantAdmissionRouter,
} from "../routes/tenantAdmission.routes.js";

import {
  createAdmissionValidation,
  updateAdmissionValidation,
} from "../validators/admission.validator.js";

import validationMiddleware from "../middleware/validationMiddleware.js";

import {
  getTenantAdmissions,
  getTenantAdmission,
  createTenantAdmission,
  updateTenantAdmission,
  deleteTenantAdmission,
} from "../controllers/tenantAdmission.controller.js";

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

const router = createTenantAdmissionRouter({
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

const assertValidatedRoute = (
  path,
  method,
  permission,
  validators,
  controller
) => {
  const handlers = getMethodHandlers(path, method);

  assert.equal(
    handlers[0].marker,
    `permission:${permission}`
  );

  assert.equal(
    handlers[handlers.length - 2],
    validationMiddleware,
    "Validation middleware must run immediately before the controller"
  );

  assert.equal(
    handlers[handlers.length - 1],
    controller
  );

  for (const validator of validators) {
    assert.ok(
      handlers.includes(validator),
      "Every expected validation chain must be registered"
    );
  }

  assert.ok(
    handlers.length > validators.length + 2,
    "Permission, validators, validation middleware and controller must be registered"
  );
};

test("registers trusted tenant middleware before authentication", () => {
  assert.equal(router.stack[0].handle, resolver);
  assert.equal(router.stack[1].handle, attach);
  assert.equal(router.stack[2].handle, authenticate);
});

test("registers Admission list and detail routes with view permission", () => {
  assertSimpleRoute(
    "/",
    "get",
    "admissions.view",
    getTenantAdmissions
  );

  assertSimpleRoute(
    "/:id",
    "get",
    "admissions.view",
    getTenantAdmission
  );
});

test("registers Admission create route with permission and validation", () => {
  assertValidatedRoute(
    "/",
    "post",
    "admissions.create",
    createAdmissionValidation,
    createTenantAdmission
  );
});

test("registers Admission update route with permission and validation", () => {
  assertValidatedRoute(
    "/:id",
    "put",
    "admissions.update",
    updateAdmissionValidation,
    updateTenantAdmission
  );
});

test("registers Admission delete route with delete permission", () => {
  assertSimpleRoute(
    "/:id",
    "delete",
    "admissions.delete",
    deleteTenantAdmission
  );
});

test("uses the correct permission for every Admission operation", () => {
  const checks = [
    ["/", "get", "admissions.view"],
    ["/", "post", "admissions.create"],
    ["/:id", "get", "admissions.view"],
    ["/:id", "put", "admissions.update"],
    ["/:id", "delete", "admissions.delete"],
  ];

  for (const [path, method, permission] of checks) {
    const handlers = getMethodHandlers(path, method);

    assert.ok(handlers.length > 0);

    assert.equal(
      handlers[0].marker,
      `permission:${permission}`,
      `${method.toUpperCase()} ${path} must use ${permission}`
    );
  }
});

test("registers only the expected Admission paths", () => {
  const registeredPaths = router.stack
    .filter((layer) => layer.route)
    .map((layer) => layer.route.path)
    .sort();

  assert.deepEqual(
    registeredPaths,
    ["/", "/:id"]
  );
});

test("Admission routes do not accept browser-supplied tenant selectors", async () => {
  const fs = await import("node:fs/promises");

  const routePath = new URL(
    "../routes/tenantAdmission.routes.js",
    import.meta.url
  );

  const code = await fs.readFile(routePath, "utf8");

  assert.doesNotMatch(
    code,
    /req\.body\.instituteId|req\.query\.instituteId|req\.body\.collectionPrefix|req\.query\.collectionPrefix/
  );
});

test("tenant Admission routes use tenant authentication and authorization", async () => {
  const fs = await import("node:fs/promises");

  const routePath = new URL(
    "../routes/tenantAdmission.routes.js",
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
