import express from "express";

import {
  ensureGoogleDriveFolders,
  getGoogleDriveFileDetails,
  getGoogleDriveFoldersStatus,
  listGoogleDriveFiles,
  searchGoogleDriveFiles,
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

// Register /files/search before /files/:fileId so "search" is never treated as a fileId.
router.get("/files", listGoogleDriveFiles);
router.get("/files/search", searchGoogleDriveFiles);
router.get("/files/:fileId", getGoogleDriveFileDetails);

export default router;
