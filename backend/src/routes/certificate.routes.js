
import express from "express";

import {
  reserveCertificateQrRefresh,
  finalizeCertificateQrRefresh,
  getCertificateDocumentStudioContext,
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
  finalizeCertificatePdfUpload,
} from "../controllers/certificatePdfUpload.controller.js";

import {
  failCertificateGeneration,
} from "../controllers/certificateGenerationFailure.controller.js";

import {
  getAdminCertificatePdf,
} from "../controllers/certificatePdf.controller.js";

import {
  uploadCertificateFile,
} from "../middleware/certificatePdfUpload.middleware.js";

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
router.post(
  "/reserve/:resultId",
  reserveCertificateGeneration
);

// Upload browser-generated PDF and finalize the reservation.
router.post(
  "/:id/finalize",
  uploadCertificateFile,
  finalizeCertificatePdfUpload
);

// Release a failed browser-based PDF generation reservation.
router.post(
  "/:id/fail",
  failCertificateGeneration
);

// Protected Admin PDF stream.
// Register before the general /:id detail route.
router.get(
  "/:id/pdf",
  getAdminCertificatePdf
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

// Reserve QR refresh using the original saved design snapshot.
router.post(
  "/:id/refresh-qr/reserve",
  reserveCertificateQrRefresh
);

// Upload the browser-rendered replacement PDF.
router.post(
  "/:id/refresh-qr/finalize",
  uploadCertificateFile,
  finalizeCertificateQrRefresh
);

// Read-only context for latest-design certificate regeneration.
router.get(
  "/:id/document-studio-context",
  getCertificateDocumentStudioContext
);

// Certificate detail.
router.get(
  "/:id",
  getCertificateById
);

export default router;
