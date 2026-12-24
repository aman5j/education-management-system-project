
import express from "express";

import {
  getSiteSettings,
  updateSiteSettings,
  getPublicSiteSettings,
} from "../controllers/siteSettings.controller.js";

import {
  authenticate,
  authorizeRoles,
} from "../middleware/auth.middleware.js";

const router = express.Router();

// PUBLIC: Read settings for the resolved institute.
router.get("/public", getPublicSiteSettings);

// ADMIN: Read settings.
router.get(
  "/",
  authenticate,
  authorizeRoles("admin"),
  getSiteSettings
);

// ADMIN: Update settings.
router.put(
  "/",
  authenticate,
  authorizeRoles("admin"),
  updateSiteSettings
);

export default router;
