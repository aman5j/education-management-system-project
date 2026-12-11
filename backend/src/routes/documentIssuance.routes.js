import express from "express";

import {
  authenticate,
  authorizeRoles,
} from "../middleware/auth.middleware.js";
import {
  failDocumentIssuance,
  getDocumentIssuance,
  getDocumentIssuancePdfStream,
  getDocumentIssuances,
  prepareDocumentIssuance,
  revokeDocumentIssuance,
  uploadDocumentIssuanceArtifact,
} from "../controllers/documentIssuance.controller.js";
import { uploadDocumentIssuancePdf } from "../middleware/documentIssuancePdfUpload.middleware.js";

const router = express.Router();

// Document Issuance Ledger APIs require an authenticated institute admin.
router.use(authenticate);
router.use(authorizeRoles("admin"));

router.get("/", getDocumentIssuances);
router.post("/prepare", prepareDocumentIssuance);
router.post("/:id/artifact", uploadDocumentIssuancePdf, uploadDocumentIssuanceArtifact);
router.post("/:id/fail", failDocumentIssuance);
router.post("/:id/revoke", revokeDocumentIssuance);
router.get("/:id/pdf", getDocumentIssuancePdfStream);
router.get("/:id", getDocumentIssuance);

export default router;
