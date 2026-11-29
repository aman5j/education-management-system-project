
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

import tenantStudentImageUpload from "../middleware/tenantStudentImageUpload.middleware.js";

import {
  uploadTenantStudentProfileImage,
  getTenantStudentProfileImage,
  deleteTenantStudentProfileImage,
  uploadTenantStudentSignature,
  getTenantStudentSignature,
  deleteTenantStudentSignature,
} from "../controllers/tenantStudentImage.controller.js";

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
  imageUploadMiddleware = tenantStudentImageUpload,
} = {}) => {
  const router = express.Router();

  router.use(
    resolveTenantMiddleware,
    attachTenantModelsMiddleware
  );

  router.use(authenticateTenantMiddleware);

  // ------------------------------------
  // Tenant Student profile image
  // ------------------------------------

  router.get(
    "/:id/profile-image",
    requirePermissionMiddleware("students.view"),
    getTenantStudentProfileImage
  );

  router.post(
    "/:id/profile-image",
    requirePermissionMiddleware("students.update"),
    imageUploadMiddleware,
    uploadTenantStudentProfileImage
  );

  router.delete(
    "/:id/profile-image",
    requirePermissionMiddleware("students.update"),
    deleteTenantStudentProfileImage
  );

  // ------------------------------------
  // Tenant Student signature
  // ------------------------------------

  router.get(
    "/:id/signature",
    requirePermissionMiddleware("students.view"),
    getTenantStudentSignature
  );

  router.post(
    "/:id/signature",
    requirePermissionMiddleware("students.update"),
    imageUploadMiddleware,
    uploadTenantStudentSignature
  );

  router.delete(
    "/:id/signature",
    requirePermissionMiddleware("students.update"),
    deleteTenantStudentSignature
  );

  // ------------------------------------
  // Attendance roster
  // Keep before /:id.
  // ------------------------------------

  router.get(
    "/attendance-roster",
    requirePermissionMiddleware("attendance.view"),
    getTenantAttendanceRoster
  );

  // ------------------------------------
  // Student CRUD
  // ------------------------------------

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
