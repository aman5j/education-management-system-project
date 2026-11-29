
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

import {
  getTenantSubjects,
  getTenantSubject,
  createTenantSubject,
  updateTenantSubject,
  updateTenantSubjectStatus,
  deleteTenantSubject,
} from "../controllers/tenantSubject.controller.js";

/**
 * Creates the tenant Subject router.
 *
 * Production defaults remain unchanged.
 * Dependency injection is provided for isolated HTTP tests.
 */
export const createTenantSubjectRouter = ({
  resolveTenantMiddleware = resolveTenant,
  attachTenantModelsMiddleware = attachTenantModels,
  authenticateTenantMiddleware = authenticateTenant,
  requirePermissionMiddleware = requireTenantPermission,
} = {}) => {
  const router = express.Router();

  // Resolve institute from trusted request context.
  router.use(
    resolveTenantMiddleware,
    attachTenantModelsMiddleware
  );

  // All Subject management endpoints require authentication.
  router.use(authenticateTenantMiddleware);

  router
    .route("/")
    .get(
      requirePermissionMiddleware("subjects.view"),
      getTenantSubjects
    )
    .post(
      requirePermissionMiddleware("subjects.create"),
      createTenantSubject
    );

  router
    .route("/:id")
    .get(
      requirePermissionMiddleware("subjects.view"),
      getTenantSubject
    )
    .patch(
      requirePermissionMiddleware("subjects.update"),
      updateTenantSubject
    )
    .delete(
      requirePermissionMiddleware("subjects.delete"),
      deleteTenantSubject
    );

  router.patch(
    "/:id/status",
    requirePermissionMiddleware("subjects.update"),
    updateTenantSubjectStatus
  );

  // Important:
  // No Question Bank endpoints are registered here.
  // Existing legacy Question Bank routes remain untouched.

  return router;
};

// Normal production router: no behavior change.
const router = createTenantSubjectRouter();

export default router;
