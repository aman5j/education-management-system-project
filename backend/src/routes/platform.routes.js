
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
  authenticatePlatform,
} from "../middleware/platformAuth.middleware.js";

const router = express.Router();

// --------------------------------------------------
// PLATFORM AUTHENTICATION
// --------------------------------------------------

router.post("/auth/login", platformLogin);
router.post("/auth/refresh", platformRefresh);
router.post("/auth/logout", platformLogout);
router.get("/auth/me", authenticatePlatform, platformMe);

// --------------------------------------------------
// PROTECTED PLATFORM DASHBOARD
// --------------------------------------------------

router.get(
  "/dashboard",
  authenticatePlatform,
  getPlatformDashboard
);

// --------------------------------------------------
// PROTECTED INSTITUTE MANAGEMENT
// --------------------------------------------------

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

// Provisioning validation and completion.
// This does NOT activate the institute.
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

export default router;
