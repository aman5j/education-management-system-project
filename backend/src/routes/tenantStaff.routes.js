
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
  getTenantStaff,
  createTenantStaff,
  updateTenantStaffStatus,
  resetTenantStaffPassword,
} from "../controllers/tenantStaff.controller.js";

export const createTenantStaffRouter = ({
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
      requirePermissionMiddleware("users.view"),
      getTenantStaff
    )
    .post(
      requirePermissionMiddleware("users.create"),
      createTenantStaff
    );

  router.patch(
    "/:id/status",
    requirePermissionMiddleware("users.suspend"),
    updateTenantStaffStatus
  );

  router.patch(
    "/:id/password",
    requirePermissionMiddleware("users.reset_password"),
    resetTenantStaffPassword
  );

  return router;
};

const router = createTenantStaffRouter();

export default router;
