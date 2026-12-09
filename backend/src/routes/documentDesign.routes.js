
import express from "express";

import {
  authenticate,
  authorizeRoles,
} from "../middleware/auth.middleware.js";

import {
  getDocumentDesigns,
  getDocumentDesign,
  createDocumentDesign,
  updateDocumentDesign,
  duplicateDocumentDesign,
  updateDocumentDesignStatus,
  setDefaultDocumentDesign,
  deleteDocumentDesign,
} from "../controllers/documentDesign.controller.js";

const router = express.Router();

// All Document Studio design APIs require an authenticated institute admin.
router.use(authenticate);
router.use(authorizeRoles("admin"));

// List and create designs.
router.get("/", getDocumentDesigns);
router.post("/", createDocumentDesign);

// Read and update an individual design.
router.get("/:id", getDocumentDesign);
router.put("/:id", updateDocumentDesign);

// Duplicate an existing design.
router.post("/:id/duplicate", duplicateDocumentDesign);

// Change design status.
router.patch("/:id/status", updateDocumentDesignStatus);

// Set the default design for its institute and document type.
router.patch("/:id/default", setDefaultDocumentDesign);

// Delete a non-default design.
router.delete("/:id", deleteDocumentDesign);

export default router;
