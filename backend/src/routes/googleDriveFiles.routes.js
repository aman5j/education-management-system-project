import express from "express";

import {
  ensureGoogleDriveFolders,
  getGoogleDriveFoldersStatus,
} from "../controllers/googleDriveFiles.controller.js";

import {
  authenticate,
  authorizeRoles,
} from "../middleware/auth.middleware.js";

const router = express.Router();

// All institute Google Drive folder management endpoints are admin-only.
router.use(authenticate);
router.use(authorizeRoles("admin"));

router.post("/folders/ensure", ensureGoogleDriveFolders);
router.get("/folders/status", getGoogleDriveFoldersStatus);

export default router;
