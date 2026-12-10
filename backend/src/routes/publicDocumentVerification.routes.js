import express from "express";
import { verifyDocumentPublic } from "../controllers/publicDocumentVerification.controller.js";

const router = express.Router();

// Public shared document QR verification.
// Resolves the issuing institute solely from the HMAC-signed verification token.
router.get("/verify", verifyDocumentPublic);
router.get("/verify/:token", verifyDocumentPublic);

export default router;
