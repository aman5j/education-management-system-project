
import express from "express";
import rateLimit from "express-rate-limit";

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
  updatePlatformInstituteDomain,
  removePlatformInstituteDomain,
  requestPlatformDomainVerification,
  verifyPlatformDomain,
  checkPlatformDomainRouting,
  attachPlatformDomainToNetlify,
  provisionPlatformDomainSsl,
  syncPlatformDomainSsl,
  getPlatformDomainHistory,
} from "../controllers/platformDomain.controller.js";

import {
  authenticatePlatform,
} from "../middleware/platformAuth.middleware.js";

const router = express.Router();

const dnsLookupLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 30,
  skip: () => process.env.NODE_ENV === "test",
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req) =>
    `${String(req.platformUser?._id || "anon")}:${req.params.id || ""}`,
  message: {
    success: false,
    code: "DNS_VERIFICATION_RATE_LIMITED",
    message:
      "Too many DNS verification checks in a short time. Please wait a few minutes before retrying.",
  },
});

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

router.put(
  "/institutes/:id/domain",
  authenticatePlatform,
  updatePlatformInstituteDomain
);

router.delete(
  "/institutes/:id/domain",
  authenticatePlatform,
  removePlatformInstituteDomain
);

router.post(
  "/institutes/:id/domain/request-verification",
  authenticatePlatform,
  requestPlatformDomainVerification
);

router.post(
  "/institutes/:id/domain/verify",
  authenticatePlatform,
  dnsLookupLimiter,
  verifyPlatformDomain
);

router.post(
  "/institutes/:id/domain/check-routing",
  authenticatePlatform,
  dnsLookupLimiter,
  checkPlatformDomainRouting
);

router.post(
  "/institutes/:id/domain/attach-netlify",
  authenticatePlatform,
  dnsLookupLimiter,
  attachPlatformDomainToNetlify
);

router.post(
  "/institutes/:id/domain/provision-ssl",
  authenticatePlatform,
  dnsLookupLimiter,
  provisionPlatformDomainSsl
);

router.post(
  "/institutes/:id/domain/sync-ssl",
  authenticatePlatform,
  dnsLookupLimiter,
  syncPlatformDomainSsl
);

router.get(
  "/institutes/:id/domain/history",
  authenticatePlatform,
  getPlatformDomainHistory
);

export default router;
