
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
  getTenantRoles,
  getTenantAvailablePermissions,
  createTenantRole,
  updateTenantRole,
  deleteTenantRole,
} from "../controllers/tenantRole.controller.js";

export const createTenantRoleRouter = ({
  resolveTenantMiddleware = resolveTenant,
  attachTenantModelsMiddleware = attachTenantModels,
  authenticateTenantMiddleware = authenticateTenant,
  requirePermissionMiddleware = requireTenantPermission,
} = {}) => {
  const router = express.Router();

  // Resolve trusted tenant and attach tenant-specific models.
  router.use(
    resolveTenantMiddleware,
    attachTenantModelsMiddleware
  );

  // Authenticate the tenant user.
  router.use(authenticateTenantMiddleware);

  // Available permissions for the Role Management UI.
  router.get(
    "/permissions",
    requirePermissionMiddleware("roles.view"),
    getTenantAvailablePermissions
  );

  // Custom Staff roles.
  router
    .route("/")
    .get(
      requirePermissionMiddleware("roles.view"),
      getTenantRoles
    )
    .post(
      requirePermissionMiddleware("roles.create"),
      createTenantRole
    );

  router
    .route("/:id")
    .put(
      requirePermissionMiddleware("roles.update"),
      updateTenantRole
    )
    .delete(
      requirePermissionMiddleware("roles.delete"),
      deleteTenantRole
    );

  return router;
};

const router = createTenantRoleRouter();

export default router;
