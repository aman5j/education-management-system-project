
import express from "express";

import {
  resolveTenant,
} from "../middleware/tenantResolver.middleware.js";

import {
  attachTenantModels,
} from "../middleware/tenantModelContext.middleware.js";

import {
  authenticateTenant,
} from "../middleware/tenantAuth.middleware.js";

import {
  requireTenantPermission,
} from "../middleware/tenantAuthorization.middleware.js";

import tenantCourseImageUpload from "../middleware/tenantCourseImageUpload.middleware.js";

import {
  uploadTenantCourseImage,
  getTenantCourseImage,
  deleteTenantCourseImage,
} from "../controllers/tenantCourseImage.controller.js";

import {
  getTenantCourses,
  getTenantCourse,
  createTenantCourse,
  updateTenantCourse,
  deleteTenantCourse,
  updateTenantCourseStatus,
} from "../controllers/tenantCourse.controller.js";

/**
 * Creates the tenant Course router.
 *
 * Production uses the real tenant resolver and middleware.
 * Tests may inject an isolated resolver without changing
 * production tenant resolution or the API contract.
 */
export const createTenantCourseRouter = ({
  resolveTenantMiddleware = resolveTenant,
  attachTenantModelsMiddleware = attachTenantModels,
  authenticateTenantMiddleware = authenticateTenant,
  requirePermissionMiddleware = requireTenantPermission,
} = {}) => {
  const router = express.Router();

  // Trusted tenant resolution and model registration.
  router.use(
    resolveTenantMiddleware,
    attachTenantModelsMiddleware
  );

  // All endpoints require tenant authentication.
  router.use(authenticateTenantMiddleware);

  // ------------------------------------
  // Tenant Course private image endpoints
  // ------------------------------------

  router.get(
    "/:id/image",
    requirePermissionMiddleware("courses.view"),
    getTenantCourseImage
  );

  router.post(
    "/:id/image",
    requirePermissionMiddleware("courses.update"),
    tenantCourseImageUpload,
    uploadTenantCourseImage
  );

  router.delete(
    "/:id/image",
    requirePermissionMiddleware("courses.update"),
    deleteTenantCourseImage
  );

  // ------------------------------------
  // Tenant Course CRUD endpoints
  // ------------------------------------

  router.get(
    "/",
    requirePermissionMiddleware("courses.view"),
    getTenantCourses
  );

  router.get(
    "/:id",
    requirePermissionMiddleware("courses.view"),
    getTenantCourse
  );

  router.post(
    "/",
    requirePermissionMiddleware("courses.create"),
    createTenantCourse
  );

  router.put(
    "/:id",
    requirePermissionMiddleware("courses.update"),
    updateTenantCourse
  );

  router.delete(
    "/:id",
    requirePermissionMiddleware("courses.delete"),
    deleteTenantCourse
  );

  router.patch(
    "/:id/status",
    requirePermissionMiddleware("courses.update"),
    updateTenantCourseStatus
  );

  return router;
};

// Normal production router: no behavior change.
const router = createTenantCourseRouter();

export default router;
