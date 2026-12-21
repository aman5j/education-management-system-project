import mongoose from "mongoose";

import Lecture from "../../models/Lecture.js";
import Student from "../../models/Student.js";
import StudentAdmission from "../../models/StudentAdmission.js";
import StudentLectureProgress from "../../models/StudentLectureProgress.js";
import { createLectureError } from "./lecture.service.js";
import {
  isAdmissionListEligibleForLecture,
  resolveActiveStudentContext,
} from "./studentLecture.service.js";

export const DEFAULT_COMPLETION_THRESHOLD_PERCENT = 90;
export const MAX_REASONABLE_POSITION_SECONDS = 24 * 60 * 60; // 24 hours
export const MAX_CLIENT_WATCH_DELTA_SECONDS = 120;
export const FIRST_EVENT_MAX_WATCH_DELTA_SECONDS = 30;
export const MIN_HEARTBEAT_GAP_MS = 1000;
export const SERVER_ELAPSED_GRACE_SECONDS = 5;
export const MAX_PLAYBACK_RATE_MULTIPLIER = 2.0;
const POSITION_DURATION_TOLERANCE_SECONDS = 2;
const MAX_HEARTBEAT_ID_LENGTH = 64;

export const ALLOWED_PROGRESS_EVENT_TYPES = Object.freeze([
  "heartbeat",
  "pause",
  "seek",
  "ended",
  "leave",
  "reset",
]);

const RESTRICTED_PROGRESS_FIELDS = Object.freeze([
  "instituteId",
  "studentId",
  "userId",
  "isCompleted",
  "completedAt",
  "watchedSeconds",
  "completionPercent",
  "maxPositionSeconds",
  "firstWatchedAt",
  "lastWatchedAt",
  "lastEventAt",
]);

const isValidObjectId = (value) => mongoose.isValidObjectId(value);

export const getCompletionThresholdPercent = () => {
  const raw = process.env.LECTURE_COMPLETION_THRESHOLD_PERCENT;
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return DEFAULT_COMPLETION_THRESHOLD_PERCENT;
  }

  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_COMPLETION_THRESHOLD_PERCENT;
  }

  return Math.min(Math.max(Math.round(parsed), 1), 100);
};

const roundTwo = (value) => Math.round(value * 100) / 100;

export const assertNoRestrictedProgressFields = (body = {}, query = {}) => {
  if (body && typeof body === "object") {
    for (const field of RESTRICTED_PROGRESS_FIELDS) {
      if (Object.hasOwn(body, field) && body[field] !== undefined) {
        throw createLectureError(
          "PROGRESS_RESTRICTED_FIELD",
          `Field "${field}" is managed by the server and cannot be supplied by the client.`,
          400
        );
      }
    }
  }

  if (query && typeof query === "object") {
    for (const field of ["instituteId", "studentId", "userId"]) {
      if (Object.hasOwn(query, field) && query[field] !== undefined) {
        throw createLectureError(
          "PROGRESS_RESTRICTED_FIELD",
          `Query parameter "${field}" is not permitted.`,
          400
        );
      }
    }
  }
};

const validateFiniteNonNegative = (value, fieldName, maxAllowed) => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw createLectureError(
      "PROGRESS_INVALID_VALUE",
      `${fieldName} must be a valid finite number.`,
      400
    );
  }

  if (value < 0) {
    throw createLectureError(
      "PROGRESS_INVALID_VALUE",
      `${fieldName} cannot be negative.`,
      400
    );
  }

  if (value > maxAllowed) {
    throw createLectureError(
      "PROGRESS_INVALID_VALUE",
      `${fieldName} exceeds the allowed limit.`,
      400
    );
  }

  return roundTwo(value);
};

export const validateProgressPayload = (payload = {}) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw createLectureError(
      "PROGRESS_INVALID_PAYLOAD",
      "Progress payload must be a JSON object.",
      400
    );
  }

  assertNoRestrictedProgressFields(payload, {});

  const positionSeconds = validateFiniteNonNegative(
    payload.positionSeconds,
    "positionSeconds",
    MAX_REASONABLE_POSITION_SECONDS
  );

  const watchedDeltaSeconds =
    payload.watchedDeltaSeconds === undefined ||
    payload.watchedDeltaSeconds === null
      ? 0
      : validateFiniteNonNegative(
          payload.watchedDeltaSeconds,
          "watchedDeltaSeconds",
          MAX_CLIENT_WATCH_DELTA_SECONDS
        );

  const durationSeconds =
    payload.durationSeconds === undefined || payload.durationSeconds === null
      ? null
      : validateFiniteNonNegative(
          payload.durationSeconds,
          "durationSeconds",
          MAX_REASONABLE_POSITION_SECONDS
        );

  const eventType =
    payload.eventType === undefined || payload.eventType === null
      ? "heartbeat"
      : String(payload.eventType).trim().toLowerCase();

  if (!ALLOWED_PROGRESS_EVENT_TYPES.includes(eventType)) {
    throw createLectureError(
      "PROGRESS_INVALID_EVENT",
      "Invalid playback progress eventType.",
      400
    );
  }

  let heartbeatId = "";
  if (payload.heartbeatId !== undefined && payload.heartbeatId !== null) {
    if (typeof payload.heartbeatId !== "string") {
      throw createLectureError(
        "PROGRESS_INVALID_VALUE",
        "heartbeatId must be a string.",
        400
      );
    }
    heartbeatId = payload.heartbeatId.trim();
    if (heartbeatId.length > MAX_HEARTBEAT_ID_LENGTH) {
      throw createLectureError(
        "PROGRESS_INVALID_VALUE",
        `heartbeatId cannot exceed ${MAX_HEARTBEAT_ID_LENGTH} characters.`,
        400
      );
    }
  }

  return {
    positionSeconds,
    watchedDeltaSeconds,
    durationSeconds,
    eventType,
    heartbeatId,
  };
};

export const serializeStudentProgress = (doc, lectureId = null) => {
  if (!doc) {
    return {
      lectureId: lectureId ? String(lectureId) : null,
      lastPositionSeconds: 0,
      maxPositionSeconds: 0,
      watchedSeconds: 0,
      completionPercent: 0,
      isCompleted: false,
      completedAt: null,
      firstWatchedAt: null,
      lastWatchedAt: null,
      durationSeconds: null,
      completionThresholdPercent: getCompletionThresholdPercent(),
      hasStarted: false,
    };
  }

  return {
    lectureId: String(doc.lectureId || lectureId || ""),
    lastPositionSeconds: roundTwo(Number(doc.lastPositionSeconds || 0)),
    maxPositionSeconds: roundTwo(Number(doc.maxPositionSeconds || 0)),
    watchedSeconds: roundTwo(Number(doc.watchedSeconds || 0)),
    completionPercent: roundTwo(Number(doc.completionPercent || 0)),
    isCompleted: Boolean(doc.isCompleted),
    completedAt: doc.completedAt || null,
    firstWatchedAt: doc.firstWatchedAt || null,
    lastWatchedAt: doc.lastWatchedAt || null,
    durationSeconds:
      doc.durationSnapshotSeconds === null ||
      doc.durationSnapshotSeconds === undefined
        ? null
        : roundTwo(Number(doc.durationSnapshotSeconds)),
    completionThresholdPercent: getCompletionThresholdPercent(),
    hasStarted: Boolean(doc.firstWatchedAt || Number(doc.watchedSeconds || 0) > 0 || Number(doc.lastPositionSeconds || 0) > 0),
  };
};

/**
 * Pure, transparent progress transition calculator.
 * Anti-inflation safeguards (engagement estimate — not DRM / tamper-proof):
 * - Seek and reset events never add watched time.
 * - Duplicate heartbeatId is ignored without double-counting.
 * - Rapid heartbeat updates (< MIN_HEARTBEAT_GAP_MS) do not add watched time.
 * - Watched time delta is bounded by server-side elapsed wall-clock time
 *   (scaled by MAX_PLAYBACK_RATE_MULTIPLIER + small grace) and clamped
 *   against the first-event cap.
 * - maxPositionSeconds, watchedSeconds, completionPercent never decrease.
 * - isCompleted and completedAt never revert once completed.
 * - Completion percentage is derived from validated watchedSeconds (not raw
 *   seek position), so seeking to the end never falsely completes a lecture.
 */
export const computeNextProgressState = ({
  existing = null,
  input,
  authoritativeDurationSeconds = null,
  now = new Date(),
  completionThresholdPercent = getCompletionThresholdPercent(),
}) => {
  const nowDate = now instanceof Date ? now : new Date(now);
  const nowMs = nowDate.getTime();

  const authDuration =
    typeof authoritativeDurationSeconds === "number" &&
    Number.isFinite(authoritativeDurationSeconds) &&
    authoritativeDurationSeconds > 0
      ? roundTwo(authoritativeDurationSeconds)
      : null;

  const existingSnapshot =
    typeof existing?.durationSnapshotSeconds === "number" &&
    Number.isFinite(existing.durationSnapshotSeconds) &&
    existing.durationSnapshotSeconds > 0
      ? roundTwo(existing.durationSnapshotSeconds)
      : null;

  const effectiveDuration =
    authDuration ??
    existingSnapshot ??
    (input.durationSeconds && input.durationSeconds > 0
      ? input.durationSeconds
      : null);

  if (
    authDuration !== null &&
    input.positionSeconds > authDuration + POSITION_DURATION_TOLERANCE_SECONDS
  ) {
    throw createLectureError(
      "PROGRESS_POSITION_OUT_OF_RANGE",
      "Playback position exceeds the lecture duration.",
      400
    );
  }

  const prevLastPosition = Number(existing?.lastPositionSeconds || 0);
  const prevMaxPosition = Number(existing?.maxPositionSeconds || 0);
  const prevWatchedSeconds = Number(existing?.watchedSeconds || 0);
  const prevCompletionPercent = Number(existing?.completionPercent || 0);
  const prevIsCompleted = Boolean(existing?.isCompleted);
  const prevCompletedAt = existing?.completedAt || null;
  const prevFirstWatchedAt = existing?.firstWatchedAt || null;
  const prevLastWatchedAt = existing?.lastWatchedAt || null;
  const prevLastEventAt = existing?.lastEventAt
    ? new Date(existing.lastEventAt)
    : null;
  const prevHeartbeatId = existing?.lastHeartbeatId || "";

  // Clamp position to authoritative duration when available.
  const clampedPosition =
    effectiveDuration !== null
      ? roundTwo(Math.min(input.positionSeconds, effectiveDuration))
      : roundTwo(input.positionSeconds);

  // Idempotent replay protection for duplicate heartbeat retries.
  if (
    input.heartbeatId &&
    prevHeartbeatId &&
    input.heartbeatId === prevHeartbeatId
  ) {
    return {
      isDuplicate: true,
      next: {
        lastPositionSeconds: prevLastPosition,
        maxPositionSeconds: prevMaxPosition,
        watchedSeconds: prevWatchedSeconds,
        completionPercent: prevCompletionPercent,
        isCompleted: prevIsCompleted,
        completedAt: prevCompletedAt,
        firstWatchedAt: prevFirstWatchedAt,
        lastWatchedAt: prevLastWatchedAt,
        lastEventAt: prevLastEventAt || nowDate,
        lastHeartbeatId: prevHeartbeatId,
        durationSnapshotSeconds: effectiveDuration,
      },
    };
  }

  // Compute safe watch-time credit.
  let creditedDelta = 0;
  const isNonCreditedEvent =
    input.eventType === "seek" || input.eventType === "reset";

  if (!isNonCreditedEvent && input.watchedDeltaSeconds > 0) {
    if (!prevLastEventAt || Number.isNaN(prevLastEventAt.getTime())) {
      creditedDelta = Math.min(
        input.watchedDeltaSeconds,
        FIRST_EVENT_MAX_WATCH_DELTA_SECONDS
      );
    } else {
      const elapsedMs = Math.max(nowMs - prevLastEventAt.getTime(), 0);
      const isRapidHeartbeat =
        input.eventType === "heartbeat" && elapsedMs < MIN_HEARTBEAT_GAP_MS;

      if (!isRapidHeartbeat) {
        const elapsedBound =
          (elapsedMs / 1000) * MAX_PLAYBACK_RATE_MULTIPLIER +
          SERVER_ELAPSED_GRACE_SECONDS;
        creditedDelta = Math.min(input.watchedDeltaSeconds, elapsedBound);
      }
    }
  }

  creditedDelta = roundTwo(Math.max(creditedDelta, 0));

  let nextWatchedSeconds = roundTwo(prevWatchedSeconds + creditedDelta);
  if (effectiveDuration !== null) {
    nextWatchedSeconds = roundTwo(
      Math.min(nextWatchedSeconds, effectiveDuration)
    );
  }
  nextWatchedSeconds = Math.max(nextWatchedSeconds, prevWatchedSeconds);

  // Seek forward does NOT inflate maxPositionSeconds; only actual playback events advance it.
  const nextMaxPosition = isNonCreditedEvent
    ? prevMaxPosition
    : roundTwo(Math.max(prevMaxPosition, clampedPosition));

  const nextLastPosition =
    input.eventType === "reset" ? 0 : clampedPosition;

  let computedPercent = 0;
  if (effectiveDuration !== null && effectiveDuration > 0) {
    computedPercent = roundTwo(
      Math.min((nextWatchedSeconds / effectiveDuration) * 100, 100)
    );
  }

  const nextCompletionPercent = roundTwo(
    Math.min(Math.max(prevCompletionPercent, computedPercent), 100)
  );

  const reachedThreshold =
    effectiveDuration !== null &&
    effectiveDuration > 0 &&
    nextCompletionPercent >= completionThresholdPercent;

  const nextIsCompleted = prevIsCompleted || reachedThreshold;
  const nextCompletedAt = prevIsCompleted
    ? prevCompletedAt
    : reachedThreshold
      ? nowDate
      : null;

  const didEngage =
    creditedDelta > 0 ||
    nextLastPosition > 0 ||
    input.eventType === "heartbeat" ||
    input.eventType === "ended";

  return {
    isDuplicate: false,
    next: {
      lastPositionSeconds: nextLastPosition,
      maxPositionSeconds: nextMaxPosition,
      watchedSeconds: nextWatchedSeconds,
      completionPercent: nextCompletionPercent,
      isCompleted: nextIsCompleted,
      completedAt: nextCompletedAt,
      firstWatchedAt: prevFirstWatchedAt || (didEngage ? nowDate : null),
      lastWatchedAt: didEngage ? nowDate : prevLastWatchedAt,
      lastEventAt: nowDate,
      lastHeartbeatId: input.heartbeatId || prevHeartbeatId,
      durationSnapshotSeconds: effectiveDuration,
    },
  };
};

const verifyEligibleLectureForStudent = async ({
  instituteId,
  user,
  lectureId,
  studentModel = Student,
  admissionModel = StudentAdmission,
  lectureModel = Lecture,
}) => {
  if (!instituteId) {
    throw createLectureError(
      "LECTURE_INSTITUTE_REQUIRED",
      "A valid institute context is required.",
      400
    );
  }

  if (!lectureId || !isValidObjectId(lectureId)) {
    throw createLectureError("LECTURE_INVALID_ID", "Invalid lecture ID.", 400);
  }

  const { student, admissions } = await resolveActiveStudentContext({
    instituteId,
    user,
    studentModel,
    admissionModel,
  });

  const lecture = await lectureModel
    .findOne({ _id: lectureId, instituteId })
    .select("_id instituteId course_id batch_ids status mediaStatus durationSeconds")
    .lean();

  if (
    !lecture ||
    lecture.status !== "Published" ||
    lecture.mediaStatus !== "active"
  ) {
    throw createLectureError(
      "LECTURE_NOT_FOUND",
      "Lecture not found or not available.",
      404
    );
  }

  if (!isAdmissionListEligibleForLecture(admissions, lecture)) {
    throw createLectureError(
      "LECTURE_FORBIDDEN",
      "You are not eligible to access progress for this lecture.",
      403
    );
  }

  return { student, lecture };
};

export const getStudentLectureProgress = async ({
  instituteId,
  user,
  lectureId,
  studentModel = Student,
  admissionModel = StudentAdmission,
  lectureModel = Lecture,
  progressModel = StudentLectureProgress,
} = {}) => {
  const { student, lecture } = await verifyEligibleLectureForStudent({
    instituteId,
    user,
    lectureId,
    studentModel,
    admissionModel,
    lectureModel,
  });

  const doc = await progressModel
    .findOne({
      instituteId,
      studentId: student._id,
      lectureId: lecture._id,
    })
    .lean();

  return serializeStudentProgress(doc, lecture._id);
};

export const upsertStudentLectureProgress = async ({
  instituteId,
  user,
  lectureId,
  payload = {},
  now = new Date(),
  completionThresholdPercent = getCompletionThresholdPercent(),
  studentModel = Student,
  admissionModel = StudentAdmission,
  lectureModel = Lecture,
  progressModel = StudentLectureProgress,
} = {}) => {
  const input = validateProgressPayload(payload);

  const { student, lecture } = await verifyEligibleLectureForStudent({
    instituteId,
    user,
    lectureId,
    studentModel,
    admissionModel,
    lectureModel,
  });

  const filter = {
    instituteId,
    studentId: student._id,
    lectureId: lecture._id,
  };

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const existing = await progressModel.findOne(filter).lean();

    const { isDuplicate, next } = computeNextProgressState({
      existing,
      input,
      authoritativeDurationSeconds: lecture.durationSeconds,
      now,
      completionThresholdPercent,
    });

    if (isDuplicate) {
      return serializeStudentProgress(existing, lecture._id);
    }

    try {
      const updated = await progressModel
        .findOneAndUpdate(
          filter,
          {
            $set: next,
            $setOnInsert: {
              instituteId,
              studentId: student._id,
              lectureId: lecture._id,
            },
          },
          {
            upsert: true,
            new: true,
            setDefaultsOnInsert: true,
          }
        )
        .lean();

      return serializeStudentProgress(updated, lecture._id);
    } catch (error) {
      // Retry once if a concurrent first write won the unique-index upsert race.
      if (error?.code === 11000 && attempt === 0) {
        continue;
      }
      throw error;
    }
  }

  const finalDoc = await progressModel.findOne(filter).lean();
  return serializeStudentProgress(finalDoc, lecture._id);
};

/**
 * Fetches a compact map of lectureId -> summary progress for one student.
 * Strictly scoped by instituteId and studentId.
 */
export const getStudentProgressMapForLectures = async ({
  instituteId,
  studentId,
  lectureIds = [],
  progressModel = StudentLectureProgress,
} = {}) => {
  const map = new Map();
  if (!instituteId || !studentId || !Array.isArray(lectureIds) || lectureIds.length === 0) {
    return map;
  }

  const docs = await progressModel
    .find({
      instituteId,
      studentId,
      lectureId: { $in: lectureIds },
    })
    .select(
      "lectureId lastPositionSeconds watchedSeconds completionPercent isCompleted completedAt lastWatchedAt"
    )
    .lean();

  for (const doc of docs || []) {
    map.set(String(doc.lectureId), {
      lastPositionSeconds: roundTwo(Number(doc.lastPositionSeconds || 0)),
      watchedSeconds: roundTwo(Number(doc.watchedSeconds || 0)),
      completionPercent: roundTwo(Number(doc.completionPercent || 0)),
      isCompleted: Boolean(doc.isCompleted),
      completedAt: doc.completedAt || null,
      lastWatchedAt: doc.lastWatchedAt || null,
    });
  }

  return map;
};
