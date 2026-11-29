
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
  getTenantAttendanceRoster,
  getTenantStudents,
  getTenantStudent,
  createTenantStudent,
  updateTenantStudent,
  updateTenantStudentStatus,
  deleteTenantStudent,
} from "../controllers/tenantStudent.controller.js";

export const createTenantStudentRouter = ({
  resolveTenantMiddleware = resolveTenant,
  attachTenantModelsMiddleware = attachTenantModels,
  authenticateTenantMiddleware = authenticateTenant,
  requirePermissionMiddleware = requireTenantPermission,
} = {}) => {
  const router = express.Router();

  router.use(
    resolveTenantMiddleware,
    attachTenantModelsMiddleware
  );

  router.use(authenticateTenantMiddleware);

  // Keep this before /:id.
  router.get(
    "/attendance-roster",
    requirePermissionMiddleware("attendance.view"),
    getTenantAttendanceRoster
  );

  router
    .route("/")
    .get(
      requirePermissionMiddleware("students.view"),
      getTenantStudents
    )
    .post(
      requirePermissionMiddleware("students.create"),
      createTenantStudent
    );

  router.patch(
    "/:id/status",
    requirePermissionMiddleware("students.update"),
    updateTenantStudentStatus
  );

  router
    .route("/:id")
    .get(
      requirePermissionMiddleware("students.view"),
      getTenantStudent
    )
    .put(
      requirePermissionMiddleware("students.update"),
      updateTenantStudent
    )
    .delete(
      requirePermissionMiddleware("students.delete"),
      deleteTenantStudent
    );

  return router;
};

const router = createTenantStudentRouter();

export default router;
