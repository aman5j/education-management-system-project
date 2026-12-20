
import express from "express";

import {
  startGoogleDriveConnection,
  getGoogleDriveConnectionStatus,
  disconnectGoogleDrive,
} from "../controllers/googleDrive.controller.js";

import {
  authenticate,
  authorizeRoles,
} from "../middleware/auth.middleware.js";

const router = express.Router();

// All institute Google Drive management endpoints are admin-only.
router.use(authenticate);
router.use(authorizeRoles("admin"));

router.post("/connect", startGoogleDriveConnection);
router.get("/status", getGoogleDriveConnectionStatus);
router.delete("/connection", disconnectGoogleDrive);

export default router;
