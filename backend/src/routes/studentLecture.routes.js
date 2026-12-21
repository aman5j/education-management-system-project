import express from "express";

import {
  authenticate,
  authorizeRoles,
} from "../middleware/auth.middleware.js";
import {
  createPlaybackSessionHandler,
  getStudentLectureByIdHandler,
  listStudentLecturesHandler,
  streamStudentLectureHandler,
} from "../controllers/studentLecture.controller.js";

const router = express.Router();

// Stream endpoint authenticates via short-lived HMAC-signed playback ticket
// bound to instituteId (resolved via resolveInstitute), user, student, lecture,
// and Drive file ID. Never exposes arbitrary Drive file IDs.
router.get("/:id/stream", streamStudentLectureHandler);
router.head("/:id/stream", streamStudentLectureHandler);

// All metadata and playback-session issuance routes require an authenticated student.
router.use(authenticate);
router.use(authorizeRoles("student"));

router.get("/", listStudentLecturesHandler);
router.get("/:id", getStudentLectureByIdHandler);
router.post("/:id/playback-session", createPlaybackSessionHandler);

export default router;
