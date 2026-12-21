import express from "express";

import {
  completeUpload,
  createUploadSession,
  getUploadStatus,
} from "../controllers/googleDriveUploads.controller.js";

import {
  authenticate,
  authorizeRoles,
} from "../middleware/auth.middleware.js";

const router = express.Router();

// All institute Google Drive upload endpoints are admin-only in Phase 3D.
router.use(authenticate);
router.use(authorizeRoles("admin"));

router.post("/uploads/session", createUploadSession);
router.post("/uploads/:uploadId/complete", completeUpload);
router.get("/uploads/:uploadId", getUploadStatus);

export default router;
