import crypto from "node:crypto";
import mongoose from "mongoose";

import User from "../../models/User.js";
import Student from "../../models/Student.js";
import StudentAdmission from "../../models/StudentAdmission.js";
import Lecture from "../../models/Lecture.js";
import GoogleDriveConnection from "../../models/GoogleDriveConnection.js";

import {
  fetchDriveFileMediaStream,
  getDriveFileMetadata,
} from "../googleDrive/googleDrive.service.js";
import {
  EMS_APP_IDENTIFIER,
  getAuthorizedLectureLibraryContext,
} from "../googleDrive/googleDriveFolder.service.js";
import {
  getCachedMediaMetadata,
  invalidateGoogleDriveFileCache,
  invalidateGoogleDriveInstituteCache,
  setCachedMediaMetadata,
} from "../googleDrive/googleDriveCache.service.js";
import { validateUploadMimeType } from "../googleDrive/googleDriveFileValidation.service.js";
import { createLectureError } from "./lecture.service.js";
import {
  getPrivateObject,
  isHlsStorageConfigured,
} from "../hls/hlsStorage.service.js";
import {
  rewriteMasterPlaylistWithTicket,
  rewriteVariantPlaylistWithTicket,
  validateHlsAssetRouteParams,
} from "../hls/hlsTranscodePlan.service.js";

export const PLAYBACK_TICKET_TTL_SECONDS = 15 * 60; // 15 minutes
const PLAYBACK_TICKET_VERSION = 1;
const DEFAULT_PAGE_LIMIT = 12;
const MAX_PAGE_LIMIT = 50;
const MAX_SEARCH_LENGTH = 100;

const DRIVE_STREAM_META_FIELDS =
  "id,name,mimeType,parents,trashed,appProperties,size";

const isValidObjectId = (value) => mongoose.isValidObjectId(value);

const escapeRegex = (value) =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const getPlaybackTicketSecret = () => {
  const dedicated = process.env.LECTURE_PLAYBACK_SECRET?.trim();
  if (dedicated && dedicated.length >= 16) {
    return dedicated;
  }

  const jwtSecret = process.env.JWT_ACCESS_SECRET;
  if (!jwtSecret) {
    throw createLectureError(
      "PLAYBACK_SECRET_UNAVAILABLE",
      "Playback signing configuration is unavailable.",
      500
    );
  }

  // Domain-separated key derived from JWT_ACCESS_SECRET so the raw JWT secret
  // is never used directly for playback tickets.
  return crypto
    .createHmac("sha256", jwtSecret)
    .update("ems-lecture-playback-ticket-v1")
    .digest("hex");
};

const signTicketPayload = (encodedPayload, secret) =>
  crypto
    .createHmac("sha256", secret)
    .update(encodedPayload)
    .digest("base64url");

/**
 * Mints a short-lived HMAC-SHA256 playback ticket bound strictly to the
 * institute, user, student record, lecture, and verified Drive file ID.
 */
export const mintPlaybackTicket = ({
  instituteId,
  userId,
  studentId,
  lectureId,
  driveFileId,
  ttlSeconds = PLAYBACK_TICKET_TTL_SECONDS,
  nowSec = Math.floor(Date.now() / 1000),
  secret = getPlaybackTicketSecret(),
}) => {
  const exp = nowSec + ttlSeconds;
  const payload = {
    v: PLAYBACK_TICKET_VERSION,
    iid: String(instituteId),
    uid: String(userId),
    sid: String(studentId),
    lid: String(lectureId),
    dfi: String(driveFileId),
    exp,
    jti: crypto.randomUUID(),
  };

  const encodedPayload = Buffer.from(
    JSON.stringify(payload),
    "utf8"
  ).toString("base64url");
  const signature = signTicketPayload(encodedPayload, secret);

  return {
    ticket: `${encodedPayload}.${signature}`,
    expiresInSeconds: ttlSeconds,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
};

/**
 * Verifies playback ticket integrity, expiry, institute binding, and lecture binding.
 */
export const verifyPlaybackTicket = (
  ticket,
  {
    expectedInstituteId,
    expectedLectureId,
    nowSec = Math.floor(Date.now() / 1000),
    secret = getPlaybackTicketSecret(),
  } = {}
) => {
  if (typeof ticket !== "string" || !ticket.includes(".")) {
    throw createLectureError(
      "PLAYBACK_TICKET_INVALID",
      "Invalid playback session ticket.",
      401
    );
  }

  const parts = ticket.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw createLectureError(
      "PLAYBACK_TICKET_INVALID",
      "Invalid playback session ticket.",
      401
    );
  }

  const [encodedPayload, providedSig] = parts;
  const expectedSig = signTicketPayload(encodedPayload, secret);

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");

  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    throw createLectureError(
      "PLAYBACK_TICKET_INVALID",
      "Playback session ticket signature is invalid.",
      401
    );
  }

  let payload;
  try {
    payload = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8")
    );
  } catch {
    throw createLectureError(
      "PLAYBACK_TICKET_INVALID",
      "Playback session ticket payload is invalid.",
      401
    );
  }

  if (
    !payload ||
    payload.v !== PLAYBACK_TICKET_VERSION ||
    !payload.iid ||
    !payload.uid ||
    !payload.sid ||
    !payload.lid ||
    !payload.dfi ||
    typeof payload.exp !== "number"
  ) {
    throw createLectureError(
      "PLAYBACK_TICKET_INVALID",
      "Playback session ticket is incomplete.",
      401
    );
  }

  if (payload.exp <= nowSec) {
    throw createLectureError(
      "PLAYBACK_TICKET_EXPIRED",
      "Playback session has expired. Please reload the video.",
      401
    );
  }

  if (
    expectedInstituteId &&
    String(payload.iid) !== String(expectedInstituteId)
  ) {
    throw createLectureError(
      "PLAYBACK_TICKET_FORBIDDEN",
      "Playback session does not belong to this institute.",
      403
    );
  }

  if (
    expectedLectureId &&
    String(payload.lid) !== String(expectedLectureId)
  ) {
    throw createLectureError(
      "PLAYBACK_TICKET_FORBIDDEN",
      "Playback session is not valid for this lecture.",
      403
    );
  }

  return payload;
};

/**
 * Parses a single HTTP bytes Range header against a known file size.
 * Returns null if no Range header was supplied.
 * Returns { valid: true, start, end } for satisfiable ranges.
 * Returns { valid: false } for malformed or unsatisfiable ranges (HTTP 416).
 */
export const parseByteRangeHeader = (rangeHeader, totalSize) => {
  if (typeof rangeHeader !== "string" || !rangeHeader.trim()) {
    return null;
  }

  if (!Number.isFinite(totalSize) || totalSize <= 0) {
    return { valid: false };
  }

  const trimmed = rangeHeader.trim();
  const match = /^bytes=(\d*)-(\d*)$/i.exec(trimmed);

  if (!match) {
    return { valid: false };
  }

  const [, rawStart, rawEnd] = match;

  if (rawStart === "" && rawEnd === "") {
    return { valid: false };
  }

  let start;
  let end;

  if (rawStart === "") {
    // Suffix byte range: bytes=-N
    const suffixLength = Number(rawEnd);
    if (!Number.isInteger(suffixLength) || suffixLength <= 0) {
      return { valid: false };
    }
    start = Math.max(totalSize - suffixLength, 0);
    end = totalSize - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd === "" ? totalSize - 1 : Number(rawEnd);

    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      start >= totalSize ||
      end < start
    ) {
      return { valid: false };
    }

    if (end >= totalSize) {
      end = totalSize - 1;
    }
  }

  return { valid: true, start, end };
};

/**
 * Resolves the authenticated student's active Student record and active
 * StudentAdmission entries strictly scoped to the trusted instituteId.
 */
export const resolveActiveStudentContext = async ({
  instituteId,
  user,
  studentModel = Student,
  admissionModel = StudentAdmission,
}) => {
  if (!user || user.role !== "student") {
    throw createLectureError(
      "STUDENT_ROLE_REQUIRED",
      "Only student accounts can access the Student Lecture Library.",
      403
    );
  }

  const studentRecordId = user.studentRecord;
  if (!studentRecordId || !isValidObjectId(studentRecordId)) {
    throw createLectureError(
      "STUDENT_RECORD_NOT_LINKED",
      "Your login account is not linked to a valid student record.",
      409
    );
  }

  const student = await studentModel
    .findOne({
      _id: studentRecordId,
      instituteId,
      status: "active",
    })
    .select("_id status instituteId")
    .lean();

  if (!student) {
    throw createLectureError(
      "STUDENT_INACTIVE",
      "Your student record is inactive or unavailable.",
      403
    );
  }

  const admissions = await admissionModel
    .find({
      instituteId,
      student_id: student._id,
      status: "Active",
    })
    .select("_id course_id batch_id status")
    .lean();

  return {
    student,
    admissions: Array.isArray(admissions) ? admissions : [],
  };
};

/**
 * Strict per-admission eligibility check:
 * - Never mixes course_id from one admission with batch_id from another.
 * - Empty lecture.batch_ids means all eligible batches of that matching course.
 */
export const isAdmissionListEligibleForLecture = (admissions = [], lecture) => {
  if (!lecture || !Array.isArray(admissions) || admissions.length === 0) {
    return false;
  }

  const lectureCourseId = String(lecture.course_id?._id || lecture.course_id || "");
  if (!lectureCourseId) return false;

  const lectureBatchIds = Array.isArray(lecture.batch_ids)
    ? lecture.batch_ids.map((b) => String(b?._id || b)).filter(Boolean)
    : [];

  return admissions.some((admission) => {
    if (!admission || admission.status !== "Active") return false;
    if (String(admission.course_id) !== lectureCourseId) return false;

    if (lectureBatchIds.length === 0) {
      return true;
    }

    if (!admission.batch_id) {
      return false;
    }

    return lectureBatchIds.includes(String(admission.batch_id));
  });
};

const buildEligibilityMongoFilter = (admissions = []) =>
  admissions.map((admission) => ({
    course_id: admission.course_id,
    $or: [
      { batch_ids: { $size: 0 } },
      ...(admission.batch_id ? [{ batch_ids: admission.batch_id }] : []),
    ],
  }));

/**
 * Sanitizes lecture metadata strictly for students.
 * NEVER exposes Drive file IDs, folder IDs, tokens, or public/download URLs.
 */
export const serializeStudentLecture = (lecture) => {
  if (!lecture) return null;

  return {
    id: String(lecture._id),
    title: lecture.title,
    description: lecture.description || "",
    course: lecture.course_id
      ? {
          id: String(lecture.course_id._id || lecture.course_id),
          title: lecture.course_id.courseTitle || "",
        }
      : null,
    subject: lecture.subject_id
      ? {
          id: String(lecture.subject_id._id || lecture.subject_id),
          name: lecture.subject_id.subjectName || "",
          code: lecture.subject_id.subjectCode || "",
        }
      : null,
    chapterTitle: lecture.chapterTitle || "",
    displayOrder: Number(lecture.displayOrder || 0),
    durationSeconds:
      lecture.durationSeconds === null || lecture.durationSeconds === undefined
        ? null
        : Number(lecture.durationSeconds),
    publishedAt: lecture.publishedAt || null,
    updatedAt: lecture.updatedAt || null,
  };
};

const populateStudentLectureQuery = (query, instituteId) => {
  if (!query || typeof query.populate !== "function") {
    return query;
  }

  return query
    .populate({
      path: "course_id",
      select: "courseTitle",
      match: { instituteId },
    })
    .populate({
      path: "subject_id",
      select: "subjectName subjectCode",
      match: { instituteId },
    });
};

const verifyDriveFileForStudentPlayback = async ({
  instituteId,
  lecture,
  connectionModel = GoogleDriveConnection,
  getLibraryContext = getAuthorizedLectureLibraryContext,
  getFileMetadata = getDriveFileMetadata,
  useCache = null,
}) => {
  const cachingEnabled =
    useCache === true ||
    (useCache === null &&
      connectionModel === GoogleDriveConnection &&
      getLibraryContext === getAuthorizedLectureLibraryContext &&
      getFileMetadata === getDriveFileMetadata);

  const context = await getLibraryContext({
    instituteId,
    connectionModel,
  });

  let file = cachingEnabled
    ? getCachedMediaMetadata(
        instituteId,
        context.lectureLibraryFolderId,
        lecture.driveFileId
      )
    : null;

  if (!file) {
    file = await getFileMetadata({
      instituteId,
      fileId: lecture.driveFileId,
      fields: DRIVE_STREAM_META_FIELDS,
      accessToken: context.accessToken,
    });
  }

  if (!file) {
    invalidateGoogleDriveFileCache(instituteId, lecture.driveFileId);
    throw createLectureError(
      "LECTURE_VIDEO_UNAVAILABLE",
      "This lecture video is currently unavailable.",
      404
    );
  }

  if (file.trashed === true) {
    invalidateGoogleDriveFileCache(instituteId, lecture.driveFileId);
    throw createLectureError(
      "LECTURE_VIDEO_UNAVAILABLE",
      "This lecture video is no longer available.",
      404
    );
  }

  const parents = Array.isArray(file.parents) ? file.parents : [];
  if (!parents.includes(context.lectureLibraryFolderId)) {
    invalidateGoogleDriveFileCache(instituteId, lecture.driveFileId);
    throw createLectureError(
      "LECTURE_VIDEO_FORBIDDEN",
      "This lecture video cannot be verified for this institute.",
      403
    );
  }

  const props = file.appProperties;
  if (
    !props ||
    props.emsManaged !== "true" ||
    props.emsApp !== EMS_APP_IDENTIFIER ||
    String(props.emsInstituteId) !== String(instituteId)
  ) {
    invalidateGoogleDriveFileCache(instituteId, lecture.driveFileId);
    throw createLectureError(
      "LECTURE_VIDEO_FORBIDDEN",
      "This lecture video does not belong to this institute.",
      403
    );
  }

  if (cachingEnabled) {
    setCachedMediaMetadata(
      instituteId,
      context.lectureLibraryFolderId,
      lecture.driveFileId,
      file
    );
  }

  const mimeType = validateUploadMimeType(file.mimeType);
  const rawSize =
    file.size !== undefined && file.size !== null && file.size !== ""
      ? Number(file.size)
      : NaN;
  const sizeBytes =
    Number.isFinite(rawSize) && rawSize > 0 ? Math.floor(rawSize) : null;

  return {
    accessToken: context.accessToken,
    driveFileId: file.id,
    mimeType,
    sizeBytes,
  };
};

// ============================================================
// PUBLIC SERVICE OPERATIONS
// ============================================================

export const listStudentLectures = async ({
  instituteId,
  user,
  query = {},
  studentModel = Student,
  admissionModel = StudentAdmission,
  lectureModel = Lecture,
  progressModel = null,
} = {}) => {
  if (!instituteId) {
    throw createLectureError(
      "LECTURE_INSTITUTE_REQUIRED",
      "A valid institute context is required.",
      400
    );
  }

  const { student, admissions } = await resolveActiveStudentContext({
    instituteId,
    user,
    studentModel,
    admissionModel,
  });

  const page = Math.max(Number.parseInt(query.page, 10) || 1, 1);
  const rawLimit = Number.parseInt(query.limit, 10);
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(rawLimit, MAX_PAGE_LIMIT)
      : DEFAULT_PAGE_LIMIT;

  if (admissions.length === 0) {
    return {
      lectures: [],
      filters: { courses: [], subjects: [], chapters: [] },
      pagination: { page, limit, total: 0, totalPages: 1 },
    };
  }

  const eligibilityFilter = {
    instituteId,
    status: "Published",
    mediaStatus: "active",
    $or: buildEligibilityMongoFilter(admissions),
  };

  // Build filter options strictly from the student's eligible Published lectures.
  const eligibleCatalog = await populateStudentLectureQuery(
    lectureModel
      .find(eligibilityFilter)
      .select("course_id subject_id chapterTitle"),
    instituteId
  ).lean();

  const courseMap = new Map();
  const subjectMap = new Map();
  const chapterSet = new Set();

  for (const item of eligibleCatalog || []) {
    if (item.course_id) {
      const id = String(item.course_id._id || item.course_id);
      if (!courseMap.has(id)) {
        courseMap.set(id, {
          id,
          title: item.course_id.courseTitle || "",
        });
      }
    }
    if (item.subject_id) {
      const id = String(item.subject_id._id || item.subject_id);
      if (!subjectMap.has(id)) {
        subjectMap.set(id, {
          id,
          name: item.subject_id.subjectName || "",
          code: item.subject_id.subjectCode || "",
          courseId: String(item.course_id?._id || item.course_id || ""),
        });
      }
    }
    if (item.chapterTitle && item.chapterTitle.trim()) {
      chapterSet.add(item.chapterTitle.trim());
    }
  }

  const andClauses = [eligibilityFilter];

  if (query.course_id) {
    if (!isValidObjectId(query.course_id)) {
      throw createLectureError("LECTURE_INVALID_COURSE_ID", "Invalid course filter.", 400);
    }
    andClauses.push({ course_id: query.course_id });
  }

  if (query.subject_id) {
    if (!isValidObjectId(query.subject_id)) {
      throw createLectureError("LECTURE_INVALID_SUBJECT_ID", "Invalid subject filter.", 400);
    }
    andClauses.push({ subject_id: query.subject_id });
  }

  if (typeof query.chapter === "string" && query.chapter.trim()) {
    andClauses.push({ chapterTitle: query.chapter.trim() });
  }

  if (typeof query.search === "string" && query.search.trim()) {
    const regex = new RegExp(
      escapeRegex(query.search.trim().slice(0, MAX_SEARCH_LENGTH)),
      "i"
    );
    andClauses.push({
      $or: [
        { title: regex },
        { chapterTitle: regex },
        { description: regex },
      ],
    });
  }

  const finalFilter = andClauses.length === 1 ? andClauses[0] : { $and: andClauses };
  const skip = (page - 1) * limit;

  const [items, total] = await Promise.all([
    populateStudentLectureQuery(
      lectureModel
        .find(finalFilter)
        .sort({ displayOrder: 1, publishedAt: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit),
      instituteId
    ).lean(),
    lectureModel.countDocuments(finalFilter),
  ]);

  let progressByLecture = new Map();
  if (progressModel && items?.length > 0) {
    const progressDocs = await progressModel
      .find({
        instituteId,
        studentId: student._id,
        lectureId: { $in: items.map((item) => item._id) },
      })
      .select(
        "lectureId lastPositionSeconds watchedSeconds completionPercent isCompleted completedAt lastWatchedAt"
      )
      .lean();

    for (const doc of progressDocs || []) {
      progressByLecture.set(String(doc.lectureId), {
        lastPositionSeconds: Math.round(Number(doc.lastPositionSeconds || 0) * 100) / 100,
        watchedSeconds: Math.round(Number(doc.watchedSeconds || 0) * 100) / 100,
        completionPercent: Math.round(Number(doc.completionPercent || 0) * 100) / 100,
        isCompleted: Boolean(doc.isCompleted),
        completedAt: doc.completedAt || null,
        lastWatchedAt: doc.lastWatchedAt || null,
      });
    }
  }

  return {
    lectures: (items || []).map((item) => {
      const serialized = serializeStudentLecture(item);
      if (progressModel) {
        serialized.progress = progressByLecture.get(serialized.id) || null;
      }
      return serialized;
    }),
    filters: {
      courses: [...courseMap.values()],
      subjects: [...subjectMap.values()],
      chapters: [...chapterSet].sort((a, b) => a.localeCompare(b)),
    },
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(Math.ceil(total / limit), 1),
    },
  };
};

export const getStudentLectureById = async ({
  instituteId,
  user,
  lectureId,
  studentModel = Student,
  admissionModel = StudentAdmission,
  lectureModel = Lecture,
} = {}) => {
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

  const { admissions } = await resolveActiveStudentContext({
    instituteId,
    user,
    studentModel,
    admissionModel,
  });

  const lecture = await populateStudentLectureQuery(
    lectureModel.findOne({ _id: lectureId, instituteId }),
    instituteId
  ).lean();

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
      "You are not enrolled in the course or batch required for this lecture.",
      403
    );
  }

  return serializeStudentLecture(lecture);
};

export const createStudentPlaybackSession = async ({
  instituteId,
  user,
  lectureId,
  studentModel = Student,
  admissionModel = StudentAdmission,
  lectureModel = Lecture,
  connectionModel = GoogleDriveConnection,
  getLibraryContext = getAuthorizedLectureLibraryContext,
  getFileMetadata = getDriveFileMetadata,
  secret = undefined,
} = {}) => {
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
    .lean();

  if (
    !lecture ||
    lecture.status !== "Published" ||
    lecture.mediaStatus !== "active"
  ) {
    throw createLectureError(
      "LECTURE_NOT_FOUND",
      "Lecture not found or unavailable for playback.",
      404
    );
  }

  if (!isAdmissionListEligibleForLecture(admissions, lecture)) {
    throw createLectureError(
      "LECTURE_FORBIDDEN",
      "You are not eligible to play this lecture.",
      403
    );
  }

  const verifiedMedia = await verifyDriveFileForStudentPlayback({
    instituteId,
    lecture,
    connectionModel,
    getLibraryContext,
    getFileMetadata,
  });

  const { ticket, expiresInSeconds, expiresAt } = mintPlaybackTicket({
    instituteId,
    userId: user._id,
    studentId: student._id,
    lectureId: lecture._id,
    driveFileId: verifiedMedia.driveFileId,
    ...(secret ? { secret } : {}),
  });

  const encodedLectureId = encodeURIComponent(String(lecture._id));
  const encodedTicket = encodeURIComponent(ticket);

  const hlsReady =
    lecture.hls?.status === "ready" &&
    Boolean(lecture.hls?.masterManifestKey) &&
    String(lecture.hls?.sourceDriveFileId || "") === String(lecture.driveFileId) &&
    isHlsStorageConfigured();

  const renditions = hlsReady && Array.isArray(lecture.hls?.availableRenditions)
    ? lecture.hls.availableRenditions.map((r) => ({
        label: r.label,
        width: r.width,
        height: r.height,
        bandwidthBps: r.bandwidthBps,
        codecs: r.codecs || "",
      }))
    : [];

  return {
    lectureId: String(lecture._id),
    streamUrl: `/api/student/lectures/${encodedLectureId}/stream?ticket=${encodedTicket}`,
    hlsAvailable: hlsReady,
    hlsMasterUrl: hlsReady
      ? `/api/student/lectures/${encodedLectureId}/hls/master.m3u8?ticket=${encodedTicket}`
      : null,
    renditions,
    expiresInSeconds,
    expiresAt,
    mimeType: verifiedMedia.mimeType,
    sizeBytes: verifiedMedia.sizeBytes,
    durationSeconds:
      lecture.durationSeconds === null || lecture.durationSeconds === undefined
        ? null
        : Number(lecture.durationSeconds),
  };
};

/**
 * Verifies the playback ticket AND live MongoDB/Drive authorization before
 * opening an upstream Google Drive Range stream (never buffers entire video).
 */
export const openAuthorizedLectureStream = async ({
  instituteId,
  lectureId,
  ticket,
  rangeHeader = "",
  isHead = false,
  signal = undefined,
  userModel = User,
  studentModel = Student,
  admissionModel = StudentAdmission,
  lectureModel = Lecture,
  connectionModel = GoogleDriveConnection,
  getLibraryContext = getAuthorizedLectureLibraryContext,
  getFileMetadata = getDriveFileMetadata,
  fetchMediaStream = fetchDriveFileMediaStream,
  secret = undefined,
  nowSec = undefined,
} = {}) => {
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

  const ticketPayload = verifyPlaybackTicket(ticket, {
    expectedInstituteId: instituteId,
    expectedLectureId: lectureId,
    ...(secret ? { secret } : {}),
    ...(nowSec !== undefined ? { nowSec } : {}),
  });

  // Live MongoDB re-check of user and lecture in parallel to reduce Range TTFB.
  const [user, lecture] = await Promise.all([
    userModel
      .findOne({
        _id: ticketPayload.uid,
        instituteId,
        role: "student",
        status: "active",
      })
      .select("_id role status studentRecord instituteId")
      .lean(),
    lectureModel.findOne({ _id: lectureId, instituteId }).lean(),
  ]);

  if (!user || String(user.studentRecord) !== String(ticketPayload.sid)) {
    throw createLectureError(
      "PLAYBACK_UNAUTHORIZED",
      "Student session is no longer valid.",
      403
    );
  }

  if (
    !lecture ||
    lecture.status !== "Published" ||
    lecture.mediaStatus !== "active"
  ) {
    throw createLectureError(
      "LECTURE_NOT_FOUND",
      "Lecture is no longer available.",
      404
    );
  }

  if (String(lecture.driveFileId) !== String(ticketPayload.dfi)) {
    throw createLectureError(
      "PLAYBACK_TICKET_STALE",
      "Lecture video was updated. Please reload to obtain a new playback session.",
      409
    );
  }

  const { admissions } = await resolveActiveStudentContext({
    instituteId,
    user,
    studentModel,
    admissionModel,
  });

  if (!isAdmissionListEligibleForLecture(admissions, lecture)) {
    throw createLectureError(
      "LECTURE_FORBIDDEN",
      "You are no longer eligible to watch this lecture.",
      403
    );
  }

  const verifiedMedia = await verifyDriveFileForStudentPlayback({
    instituteId,
    lecture,
    connectionModel,
    getLibraryContext,
    getFileMetadata,
  });

  const parsedRange = parseByteRangeHeader(rangeHeader, verifiedMedia.sizeBytes);
  if (parsedRange && !parsedRange.valid) {
    const err = createLectureError(
      "PLAYBACK_RANGE_NOT_SATISFIABLE",
      "Requested byte range is not satisfiable.",
      416
    );
    err.totalSize = verifiedMedia.sizeBytes;
    throw err;
  }

  const baseHeaders = {
    "Content-Type": verifiedMedia.mimeType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store, no-cache, must-revalidate",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": "inline",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "X-Accel-Buffering": "no",
  };

  if (isHead) {
    if (parsedRange?.valid) {
      return {
        statusCode: 206,
        headers: {
          ...baseHeaders,
          "Content-Range": `bytes ${parsedRange.start}-${parsedRange.end}/${verifiedMedia.sizeBytes}`,
          "Content-Length": String(parsedRange.end - parsedRange.start + 1),
        },
        stream: null,
      };
    }

    return {
      statusCode: 200,
      headers: {
        ...baseHeaders,
        ...(verifiedMedia.sizeBytes !== null
          ? { "Content-Length": String(verifiedMedia.sizeBytes) }
          : {}),
      },
      stream: null,
    };
  }

  const upstreamRange = parsedRange?.valid
    ? `bytes=${parsedRange.start}-${parsedRange.end}`
    : "";

  const upstreamResponse = await fetchMediaStream({
    instituteId,
    fileId: verifiedMedia.driveFileId,
    rangeHeader: upstreamRange,
    accessToken: verifiedMedia.accessToken,
    signal,
  });

  if (upstreamResponse.status === 416) {
    const err = createLectureError(
      "PLAYBACK_RANGE_NOT_SATISFIABLE",
      "Requested byte range is not satisfiable.",
      416
    );
    err.totalSize = verifiedMedia.sizeBytes;
    throw err;
  }

  if (upstreamResponse.status === 401 || upstreamResponse.status === 403) {
    invalidateGoogleDriveInstituteCache(instituteId);
    throw createLectureError(
      "PLAYBACK_UPSTREAM_ERROR",
      "Unable to stream the lecture video right now.",
      502
    );
  }

  if (upstreamResponse.status === 404) {
    invalidateGoogleDriveFileCache(instituteId, verifiedMedia.driveFileId);
    throw createLectureError(
      "LECTURE_VIDEO_UNAVAILABLE",
      "This lecture video could not be found.",
      404
    );
  }

  if (!upstreamResponse.ok) {
    throw createLectureError(
      "PLAYBACK_UPSTREAM_ERROR",
      "Unable to stream the lecture video right now.",
      502
    );
  }

  const headers = { ...baseHeaders };
  const upstreamContentType = upstreamResponse.headers?.get?.("content-type");
  if (upstreamContentType) {
    const normalizedType = upstreamContentType.split(";")[0].trim().toLowerCase();
    if (normalizedType.startsWith("video/")) {
      headers["Content-Type"] = normalizedType;
    }
  }

  const upstreamContentRange = upstreamResponse.headers?.get?.("content-range");
  const upstreamContentLength =
    upstreamResponse.headers?.get?.("content-length");

  if (upstreamContentRange) {
    headers["Content-Range"] = upstreamContentRange;
  } else if (parsedRange?.valid && verifiedMedia.sizeBytes !== null) {
    headers["Content-Range"] =
      `bytes ${parsedRange.start}-${parsedRange.end}/${verifiedMedia.sizeBytes}`;
  }

  if (upstreamContentLength) {
    headers["Content-Length"] = upstreamContentLength;
  } else if (parsedRange?.valid) {
    headers["Content-Length"] = String(parsedRange.end - parsedRange.start + 1);
  } else if (verifiedMedia.sizeBytes !== null) {
    headers["Content-Length"] = String(verifiedMedia.sizeBytes);
  }

  return {
    statusCode: upstreamResponse.status === 206 ? 206 : 200,
    headers,
    upstreamBody: upstreamResponse.body,
  };
};

/**
 * Serves an authenticated HLS master playlist, variant playlist, or MPEG-TS
 * segment from private object storage. Rewrites manifest URIs on the fly with
 * the short-lived HMAC ticket so no public bucket or storage URL is ever exposed.
 */
export const openAuthorizedHlsAsset = async ({
  instituteId,
  lectureId,
  ticket,
  isMaster = false,
  rendition = "",
  asset = "",
  signal = undefined,
  userModel = User,
  studentModel = Student,
  admissionModel = StudentAdmission,
  lectureModel = Lecture,
  getObject = getPrivateObject,
  storageConfigured = isHlsStorageConfigured(),
  secret = undefined,
  nowSec = undefined,
} = {}) => {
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

  if (!isMaster && !validateHlsAssetRouteParams({ rendition, asset })) {
    throw createLectureError("HLS_INVALID_ASSET", "Invalid HLS asset path.", 400);
  }

  if (!storageConfigured) {
    throw createLectureError(
      "HLS_STORAGE_NOT_CONFIGURED",
      "Adaptive HLS playback is not configured.",
      503
    );
  }

  const ticketPayload = verifyPlaybackTicket(ticket, {
    expectedInstituteId: instituteId,
    expectedLectureId: lectureId,
    ...(secret ? { secret } : {}),
    ...(nowSec !== undefined ? { nowSec } : {}),
  });

  const [user, lecture] = await Promise.all([
    userModel
      .findOne({
        _id: ticketPayload.uid,
        instituteId,
        role: "student",
        status: "active",
      })
      .select("_id role status studentRecord instituteId")
      .lean(),
    lectureModel.findOne({ _id: lectureId, instituteId }).lean(),
  ]);

  if (!user || String(user.studentRecord) !== String(ticketPayload.sid)) {
    throw createLectureError(
      "PLAYBACK_UNAUTHORIZED",
      "Student session is no longer valid.",
      403
    );
  }

  if (
    !lecture ||
    lecture.status !== "Published" ||
    lecture.mediaStatus !== "active"
  ) {
    throw createLectureError(
      "LECTURE_NOT_FOUND",
      "Lecture is no longer available.",
      404
    );
  }

  if (String(lecture.driveFileId) !== String(ticketPayload.dfi)) {
    throw createLectureError(
      "PLAYBACK_TICKET_STALE",
      "Lecture video was updated. Please reload to obtain a new playback session.",
      409
    );
  }

  if (
    lecture.hls?.status !== "ready" ||
    !lecture.hls?.storagePrefix ||
    !lecture.hls?.masterManifestKey ||
    String(lecture.hls?.sourceDriveFileId || "") !== String(lecture.driveFileId)
  ) {
    throw createLectureError(
      "HLS_NOT_READY",
      "Adaptive HLS stream is not available for this lecture.",
      404
    );
  }

  const { admissions } = await resolveActiveStudentContext({
    instituteId,
    user,
    studentModel,
    admissionModel,
  });

  if (!isAdmissionListEligibleForLecture(admissions, lecture)) {
    throw createLectureError(
      "LECTURE_FORBIDDEN",
      "You are no longer eligible to watch this lecture.",
      403
    );
  }

  const objectKey = isMaster
    ? lecture.hls.masterManifestKey
    : `${lecture.hls.storagePrefix}/${rendition}/${asset}`;

  const upstreamResponse = await getObject({
    objectKey,
    instituteId,
    lectureId: lecture._id,
    signal,
  });

  const baseHeaders = {
    "Cache-Control": "private, no-store, no-cache, must-revalidate",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "X-Accel-Buffering": "no",
  };

  if (isMaster || asset === "index.m3u8") {
    const rawManifest = await upstreamResponse.text();
    const rewritten = isMaster
      ? rewriteMasterPlaylistWithTicket({
          manifestText: rawManifest,
          lectureId: lecture._id,
          ticket,
        })
      : rewriteVariantPlaylistWithTicket({
          manifestText: rawManifest,
          lectureId: lecture._id,
          rendition,
          ticket,
        });

    return {
      statusCode: 200,
      headers: {
        ...baseHeaders,
        "Content-Type": "application/vnd.apple.mpegurl; charset=utf-8",
      },
      textBody: rewritten,
      upstreamBody: null,
    };
  }

  return {
    statusCode: 200,
    headers: {
      ...baseHeaders,
      "Content-Type": "video/mp2t",
      ...(upstreamResponse.headers?.get?.("content-length")
        ? { "Content-Length": upstreamResponse.headers.get("content-length") }
        : {}),
    },
    textBody: null,
    upstreamBody: upstreamResponse.body,
  };
};
