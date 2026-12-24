
import express from "express";

import {
  getSiteSettings,
  updateSiteSettings,
  getPublicSiteSettings,
  uploadSiteFavicon,
  getSiteFavicon,
} from "../controllers/siteSettings.controller.js";

import {
  authenticate,
  authorizeRoles,
} from "../middleware/auth.middleware.js";

import uploadSiteFaviconMiddleware from "../middleware/siteFaviconUpload.js";

const router = express.Router();

// PUBLIC: Read settings for the resolved institute.
router.get("/public", getPublicSiteSettings);

// PUBLIC: Retrieve a versioned favicon.
router.get("/favicon/:version", getSiteFavicon);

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

// ADMIN: Upload favicon.
router.post(
  "/favicon",
  authenticate,
  authorizeRoles("admin"),
  uploadSiteFaviconMiddleware.single("favicon"),
  uploadSiteFavicon
);

export default router;
