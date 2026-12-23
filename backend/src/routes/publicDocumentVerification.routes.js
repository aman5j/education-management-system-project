
import express from "express";
import rateLimit from "express-rate-limit";

import {
  verifyDocumentPublic,
} from "../controllers/publicDocumentVerification.controller.js";

import {
  lookupCertificatesByRollNumber,
  lookupPublicDocumentByIssuanceNumber,
} from "../controllers/publicCertificateLookup.controller.js";

const router = express.Router();

const certificateLookupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message:
      "Too many certificate lookup attempts. Please try again later.",
  },
});

// Public shared document QR verification.
router.get("/verify", verifyDocumentPublic);
router.get("/verify/:token", verifyDocumentPublic);

// Public certificate lookup using the student's roll number.
// Institute is resolved from trusted domain context, never from request data.
router.post(
  "/lookup/certificates-by-roll-number",
  certificateLookupLimiter,
  lookupCertificatesByRollNumber
);

// Public issuance verification using the unique issuance number only.
// Institute is resolved from trusted domain context, never from request data.
router.post(
  "/lookup/by-issuance-number",
  certificateLookupLimiter,
  lookupPublicDocumentByIssuanceNumber
);

export default router;
