
import express from "express";

import {
  getWebsiteAcademicCalendar,
  uploadWebsiteAcademicCalendar,
  deleteWebsiteAcademicCalendar,
  getWebsiteAcademicCalendarPdf,
  getPublicWebsiteAcademicCalendar,
  downloadPublicWebsiteAcademicCalendar,
} from "../controllers/websiteAcademicCalendar.controller.js";

import websiteAcademicCalendarUpload from "../middleware/websiteAcademicCalendarUpload.js";

import {
  authenticate,
  authorizeRoles,
} from "../middleware/auth.middleware.js";

const router = express.Router();

// PUBLIC: Calendar availability and safe metadata.
router.get(
  "/public/academic-calendar",
  getPublicWebsiteAcademicCalendar
);

// PUBLIC: Download the published institute calendar.
router.get(
  "/public/academic-calendar/download",
  downloadPublicWebsiteAcademicCalendar
);

// ADMIN: Calendar metadata.
router.get(
  "/academic-calendar",
  authenticate,
  authorizeRoles("admin"),
  getWebsiteAcademicCalendar
);

// ADMIN: Upload or replace PDF.
router.put(
  "/academic-calendar/pdf",
  authenticate,
  authorizeRoles("admin"),
  websiteAcademicCalendarUpload,
  uploadWebsiteAcademicCalendar
);

// ADMIN: Preview existing PDF.
router.get(
  "/academic-calendar/pdf",
  authenticate,
  authorizeRoles("admin"),
  getWebsiteAcademicCalendarPdf
);

// ADMIN: Delete PDF.
router.delete(
  "/academic-calendar",
  authenticate,
  authorizeRoles("admin"),
  deleteWebsiteAcademicCalendar
);

export default router;
