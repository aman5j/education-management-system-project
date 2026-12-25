
import express from "express";

import {
  getWebsiteAboutSection,
  updateWebsiteAboutSection,
  getPublicWebsiteAboutSection,
  uploadWebsiteAboutSectionImage,
} from "../controllers/websiteAboutSection.controller.js";

import websiteBannerUpload from "../middleware/websiteBannerUpload.js";

import {
  authenticate,
  authorizeRoles,
} from "../middleware/auth.middleware.js";

const router = express.Router();

// PUBLIC: Read About Section configuration for the resolved institute.
router.get(
  "/public/about-section",
  getPublicWebsiteAboutSection
);

// ADMIN: Read About Section configuration.
router.get(
  "/about-section",
  authenticate,
  authorizeRoles("admin"),
  getWebsiteAboutSection
);

// ADMIN: Save About Section configuration.
router.put(
  "/about-section",
  authenticate,
  authorizeRoles("admin"),
  updateWebsiteAboutSection
);

// ADMIN: Upload either About Section image.
// imageKey must be "primary" or "secondary".
router.post(
  "/about-section/images/:imageKey",
  authenticate,
  authorizeRoles("admin"),
  websiteBannerUpload,
  uploadWebsiteAboutSectionImage
);

export default router;
