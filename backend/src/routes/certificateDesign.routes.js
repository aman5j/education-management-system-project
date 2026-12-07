
import express from "express";

import {
  authenticate,
  authorizeRoles,
} from "../middleware/auth.middleware.js";

import {
  getCertificateDesigns,
  getCertificateDesign,
  createCertificateDesign,
  updateCertificateDesign,
  duplicateCertificateDesign,
  updateCertificateDesignStatus,
  setDefaultCertificateDesign,
  deleteCertificateDesign,
} from "../controllers/certificateDesign.controller.js";

import {
  getCertificateDesignPreviewData,
} from "../controllers/certificateDesignPreview.controller.js";


const router = express.Router();

router.use(authenticate);
router.use(authorizeRoles("admin"));

router.get("/", getCertificateDesigns);
router.post("/", createCertificateDesign);

router.get(
  "/preview-data/:resultId",
  getCertificateDesignPreviewData
);

router.get("/:id", getCertificateDesign);
router.put("/:id", updateCertificateDesign);

router.post("/:id/duplicate", duplicateCertificateDesign);
router.patch("/:id/status", updateCertificateDesignStatus);
router.patch("/:id/default", setDefaultCertificateDesign);

router.delete("/:id", deleteCertificateDesign);

export default router;
