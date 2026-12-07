
import express from "express";

import {
  refreshCertificateQr,
} from "../controllers/certificateQr.controller.js";

import {
  getCertificates,
  getEligibleCertificateResults,
  generateCertificate,
  getCertificateById,
} from "../controllers/certificate.controller.js";

import {
  reserveCertificateGeneration,
} from "../controllers/certificateGeneration.controller.js";

import {
  shareCertificate,
} from "../controllers/certificateSharing.controller.js";

import {
  authenticate,
  authorizeRoles,
} from "../middleware/auth.middleware.js";

const router = express.Router();

// All certificate management endpoints are Admin-only.
router.use(authenticate);
router.use(authorizeRoles("admin"));

// Certificate list.
router.get("/", getCertificates);

// Eligible published results.
router.get(
  "/eligible-students",
  getEligibleCertificateResults
);

// Reserve browser-based PDF generation.
// This does not mark the certificate as Generated.
router.post(
  "/reserve/:resultId",
  reserveCertificateGeneration
);

// Existing PDF generation route remains active during migration.
router.post(
  "/generate/:resultId",
  generateCertificate
);

// Share a generated certificate with its linked student.
router.patch(
  "/:id/share",
  shareCertificate
);

// Existing QR refresh route remains active during migration.
router.post(
  "/:id/refresh-qr",
  refreshCertificateQr
);

// Certificate detail.
router.get(
  "/:id",
  getCertificateById
);

export default router;
