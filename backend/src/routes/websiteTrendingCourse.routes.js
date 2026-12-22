
import express from "express";

import {
  getTrendingCourseSettings,
  updateTrendingCourseSettings,
  getPublicTrendingCourses,
  getPublicCourses,
  getPublicCourseById,
} from "../controllers/websiteTrendingCourse.controller.js";

import {
  authenticate,
  authorizeRoles,
} from "../middleware/auth.middleware.js";

const router = express.Router();

// =====================================================
// PUBLIC WEBSITE ENDPOINTS
// These routes do not require admin authentication.
// Institute context is resolved by global middleware.
// =====================================================

router.get(
  "/public/trending-courses",
  getPublicTrendingCourses
);

router.get(
  "/public/courses",
  getPublicCourses
);

router.get(
  "/public/courses/:id",
  getPublicCourseById
);

// Admin Website Editor endpoints.
router.get(
  "/trending-courses",
  authenticate,
  authorizeRoles("admin"),
  getTrendingCourseSettings
);

router.put(
  "/trending-courses",
  authenticate,
  authorizeRoles("admin"),
  updateTrendingCourseSettings
);

export default router;
