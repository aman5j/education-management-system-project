import express from "express";

import {
  PERMISSIONS,
  hasPermission,
} from "../constants/permissions.js";
import {
  cancelLiveClass,
  createLiveClass,
  endLiveClass,
  getLiveClassAcademicOptions,
  getLiveClassById,
  getLiveClassFacultyAudienceOptions,
  getLiveClassFacultyOptions,
  getLiveClassStudentOptions,
  getLiveClassSummary,
  getStudentLiveClassById,
  getStudentLiveClassSummary,
  joinLiveClass,
  joinStudentLiveClass,
  listLiveClasses,
  listStudentLiveClasses,
  moveLiveClassToDraft,
  provisionLiveClassMeeting,
  scheduleLiveClass,
  startLiveClass,
  updateLiveClass,
} from "../controllers/liveClass.controller.js";
import {
  authenticate,
  authorizeRoles,
} from "../middleware/auth.middleware.js";
import { requirePermission } from "../middleware/permission.middleware.js";

const router = express.Router();

const requireAnyLiveClassPermission = (...allowedPermissions) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    if (req.user.role === "admin") {
      return next();
    }

    if (req.user.role !== "staff") {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to perform this action.",
      });
    }

    const assignedRole = req.user.assignedRole;
    if (
      !assignedRole ||
      assignedRole.isActive !== true ||
      !Array.isArray(assignedRole.permissions)
    ) {
      return res.status(403).json({
        success: false,
        message: "Your assigned role is missing or inactive.",
      });
    }

    const permitted = allowedPermissions.some((permission) =>
      hasPermission(assignedRole.permissions, permission)
    );

    if (!permitted) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to perform this action.",
      });
    }

    return next();
  };
};

router.use(authenticate);

// Student-only read routes (strictly before admin/staff middleware and :id routes).
router.get(
  "/student/summary",
  authorizeRoles("student"),
  getStudentLiveClassSummary
);
router.get("/student", authorizeRoles("student"), listStudentLiveClasses);
router.get(
  "/student/:id",
  authorizeRoles("student"),
  getStudentLiveClassById
);
router.post(
  "/student/:id/join",
  authorizeRoles("student"),
  joinStudentLiveClass
);

router.use(authorizeRoles("admin", "staff"));

router.get(
  "/summary",
  requireAnyLiveClassPermission(
    PERMISSIONS.LIVE_CLASSES_VIEW,
    PERMISSIONS.LIVE_CLASSES_CONDUCT,
    PERMISSIONS.LIVE_CLASSES_JOIN,
    PERMISSIONS.LIVE_CLASSES_MANAGE
  ),
  getLiveClassSummary
);

router.get(
  "/faculty-options",
  requireAnyLiveClassPermission(
    PERMISSIONS.LIVE_CLASSES_VIEW,
    PERMISSIONS.LIVE_CLASSES_CREATE,
    PERMISSIONS.LIVE_CLASSES_MANAGE
  ),
  getLiveClassFacultyOptions
);

router.get(
  "/academic-options",
  requireAnyLiveClassPermission(
    PERMISSIONS.LIVE_CLASSES_VIEW,
    PERMISSIONS.LIVE_CLASSES_CREATE,
    PERMISSIONS.LIVE_CLASSES_MANAGE
  ),
  getLiveClassAcademicOptions
);

router.get(
  "/student-options",
  requireAnyLiveClassPermission(
    PERMISSIONS.LIVE_CLASSES_CREATE,
    PERMISSIONS.LIVE_CLASSES_MANAGE
  ),
  getLiveClassStudentOptions
);

router.get(
  "/faculty-audience-options",
  requireAnyLiveClassPermission(
    PERMISSIONS.LIVE_CLASSES_CREATE,
    PERMISSIONS.LIVE_CLASSES_MANAGE
  ),
  getLiveClassFacultyAudienceOptions
);

router.get(
  "/",
  requireAnyLiveClassPermission(
    PERMISSIONS.LIVE_CLASSES_VIEW,
    PERMISSIONS.LIVE_CLASSES_CONDUCT,
    PERMISSIONS.LIVE_CLASSES_JOIN,
    PERMISSIONS.LIVE_CLASSES_MANAGE
  ),
  listLiveClasses
);

router.get(
  "/:id",
  requireAnyLiveClassPermission(
    PERMISSIONS.LIVE_CLASSES_VIEW,
    PERMISSIONS.LIVE_CLASSES_CONDUCT,
    PERMISSIONS.LIVE_CLASSES_JOIN,
    PERMISSIONS.LIVE_CLASSES_MANAGE
  ),
  getLiveClassById
);

router.post(
  "/",
  requirePermission(PERMISSIONS.LIVE_CLASSES_CREATE),
  createLiveClass
);

router.put(
  "/:id",
  requirePermission(PERMISSIONS.LIVE_CLASSES_MANAGE),
  updateLiveClass
);

router.patch(
  "/:id/schedule",
  requirePermission(PERMISSIONS.LIVE_CLASSES_MANAGE),
  scheduleLiveClass
);

router.patch(
  "/:id/draft",
  requirePermission(PERMISSIONS.LIVE_CLASSES_MANAGE),
  moveLiveClassToDraft
);

router.patch(
  "/:id/cancel",
  requirePermission(PERMISSIONS.LIVE_CLASSES_MANAGE),
  cancelLiveClass
);

router.post(
  "/:id/provision-meeting",
  requireAnyLiveClassPermission(
    PERMISSIONS.LIVE_CLASSES_MANAGE,
    PERMISSIONS.LIVE_CLASSES_ASSIGN_COHOSTS
  ),
  provisionLiveClassMeeting
);

router.post(
  "/:id/start",
  requireAnyLiveClassPermission(
    PERMISSIONS.LIVE_CLASSES_CONDUCT,
    PERMISSIONS.LIVE_CLASSES_MANAGE
  ),
  startLiveClass
);

router.post(
  "/:id/join",
  requireAnyLiveClassPermission(
    PERMISSIONS.LIVE_CLASSES_CONDUCT,
    PERMISSIONS.LIVE_CLASSES_JOIN,
    PERMISSIONS.LIVE_CLASSES_MANAGE
  ),
  joinLiveClass
);

router.post(
  "/:id/end",
  requireAnyLiveClassPermission(
    PERMISSIONS.LIVE_CLASSES_CONDUCT,
    PERMISSIONS.LIVE_CLASSES_MANAGE
  ),
  endLiveClass
);

export default router;
