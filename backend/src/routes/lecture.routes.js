import express from "express";

import {
  PERMISSIONS,
  hasPermission,
} from "../constants/permissions.js";
import {
  authenticate,
  authorizeRoles,
} from "../middleware/auth.middleware.js";
import {
  archiveLectureHandler,
  createLectureHandler,
  deleteLectureHandler,
  getLectureByIdHandler,
  listLecturesHandler,
  publishLectureHandler,
  unpublishLectureHandler,
  updateLectureHandler,
} from "../controllers/lecture.controller.js";
import {
  getLectureWiseReportHandler,
  getStudentWiseReportHandler,
} from "../controllers/lectureReport.controller.js";
import {
  enqueueLectureTranscodeHandler,
  getLectureTranscodeStatusHandler,
} from "../controllers/lectureTranscode.controller.js";

const router = express.Router();

const requireAnyLecturePermission = (...allowedPermissions) => {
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
router.use(authorizeRoles("admin", "staff"));

router.post(
  "/",
  requireAnyLecturePermission(
    PERMISSIONS.LECTURES_CREATE,
    PERMISSIONS.LECTURES_MANAGE
  ),
  createLectureHandler
);

router.get(
  "/",
  requireAnyLecturePermission(
    PERMISSIONS.LECTURES_VIEW,
    PERMISSIONS.LECTURES_MANAGE,
    PERMISSIONS.LECTURES_MANAGE_OWN
  ),
  listLecturesHandler
);

// Reports must be declared before "/:id" so Express does not treat "reports" as an ID.
router.get(
  "/reports/lectures",
  requireAnyLecturePermission(
    PERMISSIONS.LECTURES_VIEW,
    PERMISSIONS.LECTURES_MANAGE,
    PERMISSIONS.LECTURES_MANAGE_OWN,
    PERMISSIONS.REPORTS_VIEW
  ),
  getLectureWiseReportHandler
);

router.get(
  "/reports/students",
  requireAnyLecturePermission(
    PERMISSIONS.LECTURES_VIEW,
    PERMISSIONS.LECTURES_MANAGE,
    PERMISSIONS.LECTURES_MANAGE_OWN,
    PERMISSIONS.REPORTS_VIEW
  ),
  getStudentWiseReportHandler
);

router.get(
  "/:id/transcode",
  requireAnyLecturePermission(
    PERMISSIONS.LECTURES_VIEW,
    PERMISSIONS.LECTURES_MANAGE,
    PERMISSIONS.LECTURES_MANAGE_OWN
  ),
  getLectureTranscodeStatusHandler
);

router.post(
  "/:id/transcode",
  requireAnyLecturePermission(
    PERMISSIONS.LECTURES_UPDATE,
    PERMISSIONS.LECTURES_MANAGE,
    PERMISSIONS.LECTURES_MANAGE_OWN
  ),
  enqueueLectureTranscodeHandler
);

router.get(
  "/:id",
  requireAnyLecturePermission(
    PERMISSIONS.LECTURES_VIEW,
    PERMISSIONS.LECTURES_MANAGE,
    PERMISSIONS.LECTURES_MANAGE_OWN
  ),
  getLectureByIdHandler
);

router.put(
  "/:id",
  requireAnyLecturePermission(
    PERMISSIONS.LECTURES_UPDATE,
    PERMISSIONS.LECTURES_MANAGE,
    PERMISSIONS.LECTURES_MANAGE_OWN
  ),
  updateLectureHandler
);

router.patch(
  "/:id/publish",
  requireAnyLecturePermission(
    PERMISSIONS.LECTURES_PUBLISH,
    PERMISSIONS.LECTURES_MANAGE,
    PERMISSIONS.LECTURES_MANAGE_OWN
  ),
  publishLectureHandler
);

router.patch(
  "/:id/unpublish",
  requireAnyLecturePermission(
    PERMISSIONS.LECTURES_PUBLISH,
    PERMISSIONS.LECTURES_MANAGE,
    PERMISSIONS.LECTURES_MANAGE_OWN
  ),
  unpublishLectureHandler
);

router.patch(
  "/:id/archive",
  requireAnyLecturePermission(
    PERMISSIONS.LECTURES_ARCHIVE,
    PERMISSIONS.LECTURES_MANAGE,
    PERMISSIONS.LECTURES_MANAGE_OWN
  ),
  archiveLectureHandler
);

router.delete(
  "/:id",
  requireAnyLecturePermission(
    PERMISSIONS.LECTURES_DELETE,
    PERMISSIONS.LECTURES_MANAGE,
    PERMISSIONS.LECTURES_MANAGE_OWN
  ),
  deleteLectureHandler
);

export default router;
