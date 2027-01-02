
import express from "express";

import {
  getWebsitePaymentDetails,
  createWebsitePaymentDetail,
  updateWebsitePaymentDetail,
  deleteWebsitePaymentDetail,
  getPublicWebsitePaymentDetails,
  getWebsitePaymentQrCode,
} from "../controllers/websitePaymentDetails.controller.js";

import websitePaymentQrUpload from "../middleware/websitePaymentQrUpload.js";

import {
  authenticate,
  authorizeRoles,
} from "../middleware/auth.middleware.js";

const router = express.Router();

// PUBLIC: Active payment details.
router.get(
  "/public/payment-details",
  getPublicWebsitePaymentDetails
);

// PUBLIC: Active QR image.
router.get(
  "/public/payment-details/:id/qr-code",
  getWebsitePaymentQrCode
);

// ADMIN: List payment details.
router.get(
  "/payment-details",
  authenticate,
  authorizeRoles("admin"),
  getWebsitePaymentDetails
);

// ADMIN: Create payment detail.
router.post(
  "/payment-details",
  authenticate,
  authorizeRoles("admin"),
  websitePaymentQrUpload,
  createWebsitePaymentDetail
);

// ADMIN: Update payment detail.
router.put(
  "/payment-details/:id",
  authenticate,
  authorizeRoles("admin"),
  websitePaymentQrUpload,
  updateWebsitePaymentDetail
);

// ADMIN: Delete payment detail.
router.delete(
  "/payment-details/:id",
  authenticate,
  authorizeRoles("admin"),
  deleteWebsitePaymentDetail
);

// ADMIN: QR image.
router.get(
  "/payment-details/:id/qr-code",
  authenticate,
  authorizeRoles("admin"),
  getWebsitePaymentQrCode
);

export default router;
