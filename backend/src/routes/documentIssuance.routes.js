import express from "express";

import {
  authenticate,
  authorizeRoles,
} from "../middleware/auth.middleware.js";
import {
  getDocumentIssuance,
  getDocumentIssuances,
} from "../controllers/documentIssuance.controller.js";

const router = express.Router();

// Document Issuance Ledger read APIs require an authenticated institute admin.
router.use(authenticate);
router.use(authorizeRoles("admin"));

router.get("/", getDocumentIssuances);
router.get("/:id", getDocumentIssuance);

export default router;
