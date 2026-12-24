
import express from "express";

import {
  getWebsitePolicies,
  saveWebsitePolicyDraft,
  publishWebsitePolicy,
  getPublicWebsitePolicy,
} from "../controllers/websitePolicy.controller.js";

import {
  authenticate,
  authorizeRoles,
} from "../middleware/auth.middleware.js";

const router = express.Router();

// PUBLIC: Get published policy for the resolved institute.
router.get(
  "/public/policies/:policyType",
  getPublicWebsitePolicy
);

// ADMIN: Get all policy drafts and publication status.
router.get(
  "/policies",
  authenticate,
  authorizeRoles("admin"),
  getWebsitePolicies
);

// ADMIN: Save an individual policy draft.
router.put(
  "/policies/:policyType/draft",
  authenticate,
  authorizeRoles("admin"),
  saveWebsitePolicyDraft
);

// ADMIN: Publish an individual policy.
router.post(
  "/policies/:policyType/publish",
  authenticate,
  authorizeRoles("admin"),
  publishWebsitePolicy
);

export default router;
