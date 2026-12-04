
import express from "express";

import {
  platformLogin,
  platformRefresh,
  platformLogout,
  platformMe,
} from "../controllers/platformAuth.controller.js";

import {
  getPlatformDashboard,
} from "../controllers/platformDashboard.controller.js";

import {
  listPlatformInstitutes,
  getPlatformInstitute,
  createPlatformInstitute,
  updatePlatformInstitute,
  updatePlatformInstituteStatus,
  provisionPlatformInstitute,
} from "../controllers/platformInstitute.controller.js";

import {
  createInstituteAdmin,
} from "../controllers/platformInstituteAdmin.controller.js";

import {
  getPlatformDomainStatus,
  requestPlatformDomainVerification,
  verifyPlatformDomain,
} from "../controllers/platformDomain.controller.js";

import {
  authenticatePlatform,
} from "../middleware/platformAuth.middleware.js";

const router = express.Router();

// PLATFORM AUTHENTICATION
// These routes remain separate from tenant Admin authentication.
router.post("/auth/login", platformLogin);
router.post("/auth/refresh", platformRefresh);
router.post("/auth/logout", platformLogout);
router.get("/auth/me", authenticatePlatform, platformMe);

// PROTECTED PLATFORM DASHBOARD
router.get(
  "/dashboard",
  authenticatePlatform,
  getPlatformDashboard
);

// PROTECTED INSTITUTE MANAGEMENT
router.get(
  "/institutes",
  authenticatePlatform,
  listPlatformInstitutes
);

router.get(
  "/institutes/:id",
  authenticatePlatform,
  getPlatformInstitute
);

router.post(
  "/institutes",
  authenticatePlatform,
  createPlatformInstitute
);

router.put(
  "/institutes/:id",
  authenticatePlatform,
  updatePlatformInstitute
);

router.post(
  "/institutes/:id/admin",
  authenticatePlatform,
  createInstituteAdmin
);

router.post(
  "/institutes/:id/provision",
  authenticatePlatform,
  provisionPlatformInstitute
);

router.patch(
  "/institutes/:id/status",
  authenticatePlatform,
  updatePlatformInstituteStatus
);

// DOMAIN REGISTRY AND VERIFICATION
router.get(
  "/institutes/:id/domain",
  authenticatePlatform,
  getPlatformDomainStatus
);

router.post(
  "/institutes/:id/domain/request-verification",
  authenticatePlatform,
  requestPlatformDomainVerification
);

router.post(
  "/institutes/:id/domain/verify",
  authenticatePlatform,
  verifyPlatformDomain
);

export default router;
