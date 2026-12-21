import express from "express";

import {
  ensureGoogleDriveFolders,
  getGoogleDriveFileDetails,
  getGoogleDriveFoldersStatus,
  getGoogleDrivePickerToken,
  importGoogleDriveFile,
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

router.post("/picker/token", getGoogleDrivePickerToken);

// Register /files/search and /files/import before /files/:fileId so static
// segments are never treated as a fileId.
router.get("/files", listGoogleDriveFiles);
router.get("/files/search", searchGoogleDriveFiles);
router.post("/files/import", importGoogleDriveFile);
router.get("/files/:fileId", getGoogleDriveFileDetails);

export default router;
