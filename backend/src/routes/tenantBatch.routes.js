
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
  getTenantBatches,
  getTenantBatch,
  createTenantBatch,
  updateTenantBatch,
  deleteTenantBatch,
} from "../controllers/tenantBatch.controller.js";

export const createTenantBatchRouter = ({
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
      requirePermissionMiddleware("batches.view"),
      getTenantBatches
    )
    .post(
      requirePermissionMiddleware("batches.create"),
      createTenantBatch
    );

  router
    .route("/:id")
    .get(
      requirePermissionMiddleware("batches.view"),
      getTenantBatch
    )
    .put(
      requirePermissionMiddleware("batches.update"),
      updateTenantBatch
    )
    .delete(
      requirePermissionMiddleware("batches.delete"),
      deleteTenantBatch
    );

  return router;
};

const router = createTenantBatchRouter();

export default router;
