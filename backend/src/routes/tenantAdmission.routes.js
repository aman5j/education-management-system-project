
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
  getTenantAdmissions,
  getTenantAdmission,
  createTenantAdmission,
  updateTenantAdmission,
  deleteTenantAdmission,
} from "../controllers/tenantAdmission.controller.js";

import {
  createAdmissionValidation,
  updateAdmissionValidation,
} from "../validators/admission.validator.js";

import validationMiddleware from "../middleware/validationMiddleware.js";

export const createTenantAdmissionRouter = ({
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

  router
    .route("/")
    .get(
      requirePermissionMiddleware("admissions.view"),
      getTenantAdmissions
    )
    .post(
      requirePermissionMiddleware("admissions.create"),
      createAdmissionValidation,
      validationMiddleware,
      createTenantAdmission
    );

  router
    .route("/:id")
    .get(
      requirePermissionMiddleware("admissions.view"),
      getTenantAdmission
    )
    .put(
      requirePermissionMiddleware("admissions.update"),
      updateAdmissionValidation,
      validationMiddleware,
      updateTenantAdmission
    )
    .delete(
      requirePermissionMiddleware("admissions.delete"),
      deleteTenantAdmission
    );

  return router;
};

const router = createTenantAdmissionRouter();

export default router;
