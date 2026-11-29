
import test from "node:test";
import assert from "node:assert/strict";

import {
  createTenantStudentRouter,
} from "../routes/tenantStudent.routes.js";

import {
  resolveTenant,
} from "../middleware/tenantResolver.middleware.js";

import {
  attachTenantModels,
} from "../middleware/tenantModelContext.middleware.js";

import {
  authenticateTenant,
} from "../middleware/tenantAuth.middleware.js";

import tenantStudentImageUpload from "../middleware/tenantStudentImageUpload.middleware.js";

import {
  uploadTenantStudentProfileImage,
  getTenantStudentProfileImage,
  deleteTenantStudentProfileImage,
  uploadTenantStudentSignature,
  getTenantStudentSignature,
  deleteTenantStudentSignature,
} from "../controllers/tenantStudentImage.controller.js";

const permissionCalls = [];

const permissionMiddleware = (permission) => {
  const handler = (req, res, next) => next();
  handler.permission = permission;
  permissionCalls.push(permission);
  return handler;
};

const injectedResolver = (req, res, next) => next();
const injectedModels = (req, res, next) => next();
const injectedAuth = (req, res, next) => next();
const injectedUpload = (req, res, next) => next();

const router = createTenantStudentRouter({
  resolveTenantMiddleware: injectedResolver,
  attachTenantModelsMiddleware: injectedModels,
  authenticateTenantMiddleware: injectedAuth,
  requirePermissionMiddleware: permissionMiddleware,
  imageUploadMiddleware: injectedUpload,
});

const stack = router.stack;

const findRoute = (method, routePath) =>
  stack.find(
    (layer) =>
      layer.route &&
      layer.route.path === routePath &&
      layer.route.methods[method]
  );

const handlers = (route) =>
  route?.route?.stack?.map((layer) => layer.handle) || [];

test("uses injected tenant middleware in the correct order", () => {
  const index = (handler) =>
    stack.findIndex((layer) => layer.handle === handler);

  assert.ok(index(injectedResolver) >= 0);
  assert.ok(index(injectedModels) > index(injectedResolver));
  assert.ok(index(injectedAuth) > index(injectedModels));
});

test("registers all profile image endpoints", () => {
  assert.ok(findRoute("get", "/:id/profile-image"));
  assert.ok(findRoute("post", "/:id/profile-image"));
  assert.ok(findRoute("delete", "/:id/profile-image"));
});

test("registers all signature endpoints", () => {
  assert.ok(findRoute("get", "/:id/signature"));
  assert.ok(findRoute("post", "/:id/signature"));
  assert.ok(findRoute("delete", "/:id/signature"));
});

test("profile image GET requires students.view", () => {
  const route = handlers(
    findRoute("get", "/:id/profile-image")
  );

  assert.equal(route.length, 2);
  assert.equal(route[0].permission, "students.view");
  assert.equal(route[1], getTenantStudentProfileImage);
});

test("profile image POST requires students.update before upload", () => {
  const route = handlers(
    findRoute("post", "/:id/profile-image")
  );

  assert.equal(route.length, 3);
  assert.equal(route[0].permission, "students.update");
  assert.equal(route[1], injectedUpload);
  assert.equal(route[2], uploadTenantStudentProfileImage);
});

test("profile image DELETE requires students.update", () => {
  const route = handlers(
    findRoute("delete", "/:id/profile-image")
  );

  assert.equal(route.length, 2);
  assert.equal(route[0].permission, "students.update");
  assert.equal(route[1], deleteTenantStudentProfileImage);
});

test("signature GET requires students.view", () => {
  const route = handlers(
    findRoute("get", "/:id/signature")
  );

  assert.equal(route.length, 2);
  assert.equal(route[0].permission, "students.view");
  assert.equal(route[1], getTenantStudentSignature);
});

test("signature POST requires students.update before upload", () => {
  const route = handlers(
    findRoute("post", "/:id/signature")
  );

  assert.equal(route.length, 3);
  assert.equal(route[0].permission, "students.update");
  assert.equal(route[1], injectedUpload);
  assert.equal(route[2], uploadTenantStudentSignature);
});

test("signature DELETE requires students.update", () => {
  const route = handlers(
    findRoute("delete", "/:id/signature")
  );

  assert.equal(route.length, 2);
  assert.equal(route[0].permission, "students.update");
  assert.equal(route[1], deleteTenantStudentSignature);
});

test("preserves all existing Student CRUD endpoints", () => {
  assert.ok(findRoute("get", "/"));
  assert.ok(findRoute("post", "/"));
  assert.ok(findRoute("get", "/:id"));
  assert.ok(findRoute("put", "/:id"));
  assert.ok(findRoute("delete", "/:id"));
  assert.ok(findRoute("patch", "/:id/status"));
});

test("preserves attendance roster route", () => {
  assert.ok(findRoute("get", "/attendance-roster"));
});

test("image routes do not accept browser-supplied tenant selectors", () => {
  const routePaths = stack
    .filter((layer) => layer.route)
    .map((layer) => layer.route.path);

  assert.ok(routePaths.includes("/:id/profile-image"));
  assert.ok(routePaths.includes("/:id/signature"));

  assert.equal(
    routePaths.some((routePath) =>
      /instituteId|collectionPrefix/.test(routePath)
    ),
    false
  );
});

test("uses the production upload middleware by default", () => {
  const defaultRouter = createTenantStudentRouter();

  const route = defaultRouter.stack.find(
    (layer) =>
      layer.route &&
      layer.route.path === "/:id/profile-image" &&
      layer.route.methods.post
  );

  const routeHandlers =
    route.route.stack.map((layer) => layer.handle);

  assert.equal(routeHandlers[1], tenantStudentImageUpload);
});
