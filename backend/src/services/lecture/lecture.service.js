import mongoose from "mongoose";

import Lecture, {
  LECTURE_DRIVE_SOURCE_TYPES,
  LECTURE_STATUSES,
} from "../../models/Lecture.js";
import Course from "../../models/Course.js";
import Subject from "../../models/Subject.js";
import Batch from "../../models/Batch.js";
import GoogleDriveConnection from "../../models/GoogleDriveConnection.js";
import GoogleDriveUpload from "../../models/GoogleDriveUpload.js";
import GoogleDriveImport from "../../models/GoogleDriveImport.js";

import {
  PERMISSIONS,
  hasPermission,
} from "../../constants/permissions.js";
import {
  getDriveFileMetadata,
  validateDriveId,
} from "../googleDrive/googleDrive.service.js";
import {
  EMS_APP_IDENTIFIER,
  getAuthorizedLectureLibraryContext,
} from "../googleDrive/googleDriveFolder.service.js";
import { validateUploadMimeType } from "../googleDrive/googleDriveFileValidation.service.js";

const DRIVE_VIDEO_FIELDS =
  "id,name,mimeType,parents,trashed,appProperties,size,createdTime,modifiedTime";

const MAX_TITLE_LENGTH = 200;
const MIN_TITLE_LENGTH = 2;
const MAX_DESCRIPTION_LENGTH = 5000;
const MAX_CHAPTER_TITLE_LENGTH = 150;
const MAX_SEARCH_LENGTH = 100;
const DEFAULT_PAGE_LIMIT = 20;
const MAX_PAGE_LIMIT = 100;

const RESTRICTED_BODY_FIELDS = Object.freeze([
  "instituteId",
  "driveFolderId",
  "videoMeta",
  "mimeType",
  "sizeBytes",
  "originalFileName",
  "mediaStatus",
  "publishedAt",
  "archivedAt",
  "createdBy",
  "updatedBy",
  "status",
]);

const RESTRICTED_QUERY_FIELDS = Object.freeze([
  "instituteId",
  "driveFolderId",
  "videoMeta",
  "mimeType",
  "sizeBytes",
  "originalFileName",
]);

export const createLectureError = (code, message, statusCode = 400) => {
  const error = new Error(message);
  error.name = "LectureError";
  error.code = code;
  error.statusCode = statusCode;
  return error;
};

const isValidObjectId = (value) => mongoose.isValidObjectId(value);

const escapeRegex = (value) =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const getStaffPermissions = (user) => {
  const assignedRole = user?.assignedRole;
  if (
    !assignedRole ||
    assignedRole.isActive !== true ||
    !Array.isArray(assignedRole.permissions)
  ) {
    return [];
  }
  return assignedRole.permissions;
};

export const userHasLecturePermission = (user, permissionKey) => {
  if (!user) return false;
  if (user.role === "admin") return true;
  if (user.role !== "staff") return false;
  return hasPermission(getStaffPermissions(user), permissionKey);
};

export const assertLectureAccess = (
  lecture,
  user,
  { globalPermissions = [] } = {}
) => {
  if (!user) {
    throw createLectureError(
      "LECTURE_AUTH_REQUIRED",
      "Authentication required.",
      401
    );
  }

  if (user.role === "admin") {
    return;
  }

  if (user.role !== "staff") {
    throw createLectureError(
      "LECTURE_FORBIDDEN",
      "You do not have permission to access this lecture.",
      403
    );
  }

  const perms = getStaffPermissions(user);

  if (
    hasPermission(perms, PERMISSIONS.LECTURES_MANAGE) ||
    globalPermissions.some((key) => hasPermission(perms, key))
  ) {
    return;
  }

  if (hasPermission(perms, PERMISSIONS.LECTURES_MANAGE_OWN)) {
    const creatorId = String(lecture?.createdBy?._id || lecture?.createdBy || "");
    if (creatorId && creatorId === String(user._id)) {
      return;
    }

    throw createLectureError(
      "LECTURE_FORBIDDEN",
      "You can only manage lectures that you created.",
      403
    );
  }

  throw createLectureError(
    "LECTURE_FORBIDDEN",
    "You do not have permission to perform this action.",
    403
  );
};

export const assertNoRestrictedLectureFields = (body = {}, query = {}) => {
  if (body && typeof body === "object") {
    for (const field of RESTRICTED_BODY_FIELDS) {
      if (Object.hasOwn(body, field) && body[field] !== undefined) {
        throw createLectureError(
          "LECTURE_RESTRICTED_FIELD",
          `Field "${field}" is managed by the server and cannot be supplied by the client.`,
          400
        );
      }
    }
  }

  if (query && typeof query === "object") {
    for (const field of RESTRICTED_QUERY_FIELDS) {
      if (Object.hasOwn(query, field) && query[field] !== undefined) {
        throw createLectureError(
          "LECTURE_RESTRICTED_FIELD",
          `Query parameter "${field}" is not permitted.`,
          400
        );
      }
    }
  }
};

const validateTitle = (rawTitle) => {
  const title = typeof rawTitle === "string" ? rawTitle.trim() : "";
  if (title.length < MIN_TITLE_LENGTH || title.length > MAX_TITLE_LENGTH) {
    throw createLectureError(
      "LECTURE_INVALID_TITLE",
      `Lecture title must be between ${MIN_TITLE_LENGTH} and ${MAX_TITLE_LENGTH} characters.`,
      400
    );
  }
  return title;
};

const validateDescription = (rawDescription) => {
  if (rawDescription === undefined || rawDescription === null) {
    return "";
  }
  if (typeof rawDescription !== "string") {
    throw createLectureError(
      "LECTURE_INVALID_DESCRIPTION",
      "Description must be a string.",
      400
    );
  }
  const description = rawDescription.trim();
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    throw createLectureError(
      "LECTURE_INVALID_DESCRIPTION",
      `Description cannot exceed ${MAX_DESCRIPTION_LENGTH} characters.`,
      400
    );
  }
  return description;
};

const validateChapterTitle = (rawChapterTitle) => {
  if (rawChapterTitle === undefined || rawChapterTitle === null) {
    return "";
  }
  if (typeof rawChapterTitle !== "string") {
    throw createLectureError(
      "LECTURE_INVALID_CHAPTER_TITLE",
      "chapterTitle must be a string.",
      400
    );
  }
  const chapterTitle = rawChapterTitle.trim();
  if (chapterTitle.length > MAX_CHAPTER_TITLE_LENGTH) {
    throw createLectureError(
      "LECTURE_INVALID_CHAPTER_TITLE",
      `chapterTitle cannot exceed ${MAX_CHAPTER_TITLE_LENGTH} characters.`,
      400
    );
  }
  return chapterTitle;
};

const validateDisplayOrder = (rawValue) => {
  if (rawValue === undefined || rawValue === null || rawValue === "") {
    return 0;
  }
  const num = Number(rawValue);
  if (!Number.isFinite(num) || num < 0) {
    throw createLectureError(
      "LECTURE_INVALID_DISPLAY_ORDER",
      "displayOrder must be a non-negative number.",
      400
    );
  }
  return Math.floor(num);
};

const validateDurationSeconds = (rawValue) => {
  if (rawValue === undefined || rawValue === null || rawValue === "") {
    return null;
  }
  const num = Number(rawValue);
  if (!Number.isFinite(num) || num < 0) {
    throw createLectureError(
      "LECTURE_INVALID_DURATION",
      "durationSeconds must be a non-negative number.",
      400
    );
  }
  return Math.floor(num);
};

const normalizeIdList = (rawList) => {
  if (rawList === undefined || rawList === null || rawList === "") {
    return [];
  }

  if (!Array.isArray(rawList)) {
    throw createLectureError(
      "LECTURE_INVALID_BATCH_IDS",
      "batch_ids must be an array of batch IDs.",
      400
    );
  }

  return [
    ...new Set(
      rawList
        .map((id) => (typeof id === "string" ? id.trim() : String(id || "").trim()))
        .filter(Boolean)
    ),
  ];
};

const sameIdArray = (a = [], b = []) => {
  const setA = new Set(a.map((id) => String(id?._id || id)));
  const setB = new Set(b.map((id) => String(id?._id || id)));
  if (setA.size !== setB.size) return false;
  for (const id of setA) {
    if (!setB.has(id)) return false;
  }
  return true;
};

/**
 * Validates Course, optional Subject (Active + linked in Course.subjects),
 * and optional Batches (every batch belongs to course_id + trusted instituteId).
 */
export const validateLectureAcademicTargets = async ({
  instituteId,
  courseId,
  subjectId = null,
  batchIds = [],
  courseModel = Course,
  subjectModel = Subject,
  batchModel = Batch,
}) => {
  if (!courseId || !isValidObjectId(courseId)) {
    throw createLectureError(
      "LECTURE_INVALID_COURSE_ID",
      "A valid course_id is required.",
      400
    );
  }

  const course = await courseModel
    .findOne({ _id: courseId, instituteId })
    .select("_id courseTitle subjects")
    .lean();

  if (!course) {
    throw createLectureError(
      "LECTURE_COURSE_NOT_FOUND",
      "Course not found for this institute.",
      404
    );
  }

  let subject = null;

  if (subjectId !== undefined && subjectId !== null && String(subjectId).trim() !== "") {
    const trimmedSubjectId = String(subjectId).trim();

    if (!isValidObjectId(trimmedSubjectId)) {
      throw createLectureError(
        "LECTURE_INVALID_SUBJECT_ID",
        "Invalid subject_id.",
        400
      );
    }

    subject = await subjectModel
      .findOne({ _id: trimmedSubjectId, instituteId })
      .select("_id subjectName subjectCode status")
      .lean();

    if (!subject) {
      throw createLectureError(
        "LECTURE_SUBJECT_NOT_FOUND",
        "Subject not found for this institute.",
        404
      );
    }

    if (subject.status !== "Active") {
      throw createLectureError(
        "LECTURE_SUBJECT_INACTIVE",
        "The selected subject is inactive.",
        400
      );
    }

    const belongsToCourse = (course.subjects || []).some(
      (id) => String(id) === String(subject._id)
    );

    if (!belongsToCourse) {
      throw createLectureError(
        "LECTURE_SUBJECT_NOT_IN_COURSE",
        "The selected subject does not belong to this course.",
        400
      );
    }
  }

  const normalizedBatchIds = normalizeIdList(batchIds);

  if (normalizedBatchIds.some((id) => !isValidObjectId(id))) {
    throw createLectureError(
      "LECTURE_INVALID_BATCH_ID",
      "One or more batch IDs are invalid.",
      400
    );
  }

  if (normalizedBatchIds.length > 0) {
    const batches = await batchModel
      .find({
        instituteId,
        _id: { $in: normalizedBatchIds },
        course_id: course._id,
      })
      .select("_id batch_name status")
      .lean();

    if (batches.length !== normalizedBatchIds.length) {
      throw createLectureError(
        "LECTURE_BATCH_INVALID",
        "Every selected batch must belong to the selected course and institute.",
        400
      );
    }
  }

  return {
    course,
    subject,
    batchIds: normalizedBatchIds,
  };
};

/**
 * Verifies a Google Drive video file live against the institute's verified
 * EMS-managed Lecture Library folder and optional upload/import tracking record.
 */
export const verifyLectureDriveVideo = async ({
  instituteId,
  driveFileId,
  driveSourceType = "library",
  uploadRecordId = null,
  importRecordId = null,
  connectionModel = GoogleDriveConnection,
  uploadModel = GoogleDriveUpload,
  importModel = GoogleDriveImport,
  getLibraryContext = getAuthorizedLectureLibraryContext,
  getFileMetadata = getDriveFileMetadata,
}) => {
  let safeDriveFileId;
  try {
    safeDriveFileId = validateDriveId(driveFileId, "Drive file ID");
  } catch {
    throw createLectureError(
      "LECTURE_INVALID_DRIVE_FILE_ID",
      "A valid Google Drive file ID is required.",
      400
    );
  }

  if (!LECTURE_DRIVE_SOURCE_TYPES.includes(driveSourceType)) {
    throw createLectureError(
      "LECTURE_INVALID_SOURCE_TYPE",
      "driveSourceType must be upload, import, or library.",
      400
    );
  }

  // Validate optional upload/import tracking records strictly against trusted instituteId.
  let validatedUploadRecordId = null;
  if (
    uploadRecordId !== undefined &&
    uploadRecordId !== null &&
    String(uploadRecordId).trim() !== ""
  ) {
    const trimmedUploadId = String(uploadRecordId).trim();
    if (!isValidObjectId(trimmedUploadId)) {
      throw createLectureError(
        "LECTURE_INVALID_UPLOAD_RECORD_ID",
        "Invalid uploadRecordId.",
        400
      );
    }

    const uploadRecord = await uploadModel
      .findOne({ _id: trimmedUploadId, instituteId })
      .select("_id status driveFileId")
      .lean();

    if (!uploadRecord) {
      throw createLectureError(
        "LECTURE_UPLOAD_RECORD_NOT_FOUND",
        "Google Drive upload record not found for this institute.",
        404
      );
    }

    if (uploadRecord.status !== "completed") {
      throw createLectureError(
        "LECTURE_UPLOAD_NOT_COMPLETED",
        "Only completed Google Drive uploads can be attached to a lecture.",
        409
      );
    }

    if (uploadRecord.driveFileId !== safeDriveFileId) {
      throw createLectureError(
        "LECTURE_UPLOAD_FILE_MISMATCH",
        "The upload record does not match the provided driveFileId.",
        409
      );
    }

    validatedUploadRecordId = uploadRecord._id;
  }

  let validatedImportRecordId = null;
  if (
    importRecordId !== undefined &&
    importRecordId !== null &&
    String(importRecordId).trim() !== ""
  ) {
    const trimmedImportId = String(importRecordId).trim();
    if (!isValidObjectId(trimmedImportId)) {
      throw createLectureError(
        "LECTURE_INVALID_IMPORT_RECORD_ID",
        "Invalid importRecordId.",
        400
      );
    }

    const importRecord = await importModel
      .findOne({ _id: trimmedImportId, instituteId })
      .select("_id status importedFileId")
      .lean();

    if (!importRecord) {
      throw createLectureError(
        "LECTURE_IMPORT_RECORD_NOT_FOUND",
        "Google Drive import record not found for this institute.",
        404
      );
    }

    if (importRecord.status !== "completed") {
      throw createLectureError(
        "LECTURE_IMPORT_NOT_COMPLETED",
        "Only completed Google Drive imports can be attached to a lecture.",
        409
      );
    }

    if (importRecord.importedFileId !== safeDriveFileId) {
      throw createLectureError(
        "LECTURE_IMPORT_FILE_MISMATCH",
        "The import record does not match the provided driveFileId.",
        409
      );
    }

    validatedImportRecordId = importRecord._id;
  }

  let context;
  try {
    context = await getLibraryContext({
      instituteId,
      connectionModel,
    });
  } catch (error) {
    throw createLectureError(
      error?.code || "GOOGLE_DRIVE_UNAVAILABLE",
      error?.message || "Google Drive Lecture Library is unavailable.",
      error?.statusCode || 409
    );
  }

  let file;
  try {
    file = await getFileMetadata({
      instituteId,
      fileId: safeDriveFileId,
      fields: DRIVE_VIDEO_FIELDS,
      accessToken: context.accessToken,
    });
  } catch (error) {
    throw createLectureError(
      error?.code || "GOOGLE_DRIVE_LOOKUP_FAILED",
      error?.message || "Unable to verify the Google Drive video file.",
      error?.statusCode || 502
    );
  }

  if (!file) {
    const err = createLectureError(
      "LECTURE_DRIVE_FILE_MISSING",
      "The Google Drive video file could not be found.",
      404
    );
    err.mediaStatus = "missing";
    throw err;
  }

  if (file.trashed === true) {
    const err = createLectureError(
      "LECTURE_DRIVE_FILE_TRASHED",
      "The Google Drive video file is in trash and cannot be used.",
      409
    );
    err.mediaStatus = "trashed";
    throw err;
  }

  const parents = Array.isArray(file.parents) ? file.parents : [];
  if (!parents.includes(context.lectureLibraryFolderId)) {
    throw createLectureError(
      "LECTURE_DRIVE_FILE_WRONG_FOLDER",
      "The Google Drive video is not inside this institute's Lecture Library folder.",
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
    throw createLectureError(
      "LECTURE_DRIVE_FILE_OWNERSHIP_INVALID",
      "The Google Drive file does not carry valid EMS ownership markers for this institute.",
      403
    );
  }

  let normalizedMimeType;
  try {
    normalizedMimeType = validateUploadMimeType(file.mimeType);
  } catch {
    throw createLectureError(
      "LECTURE_UNSUPPORTED_VIDEO_MIME",
      "The Google Drive file is not a supported lecture video format.",
      400
    );
  }

  const rawSize =
    file.size !== undefined && file.size !== null && file.size !== ""
      ? Number(file.size)
      : null;
  const sizeBytes =
    rawSize !== null && Number.isFinite(rawSize) && rawSize >= 0
      ? Math.floor(rawSize)
      : null;

  return {
    driveFileId: file.id,
    driveFolderId: context.lectureLibraryFolderId,
    driveSourceType,
    uploadRecordId: validatedUploadRecordId,
    importRecordId: validatedImportRecordId,
    videoMeta: {
      originalFileName: String(file.name || "").trim().slice(0, 255),
      mimeType: normalizedMimeType,
      sizeBytes,
      lastVerifiedAt: new Date(),
    },
    mediaStatus: "active",
  };
};

const populateLectureQuery = (query, instituteId) => {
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
    })
    .populate({
      path: "batch_ids",
      select: "batch_name status",
      match: { instituteId },
    })
    .populate({
      path: "createdBy",
      select: "name email",
      match: { instituteId },
    })
    .populate({
      path: "updatedBy",
      select: "name email",
      match: { instituteId },
    });
};

const serializeUserRef = (ref) => {
  if (!ref) return null;
  if (typeof ref === "object" && ref._id) {
    return {
      id: String(ref._id),
      name: ref.name || "",
      email: ref.email || "",
    };
  }
  return { id: String(ref) };
};

export const serializeLecture = (lecture) => {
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
    batches: Array.isArray(lecture.batch_ids)
      ? lecture.batch_ids
          .filter(Boolean)
          .map((batch) => ({
            id: String(batch._id || batch),
            name: batch.batch_name || "",
            status: batch.status || "",
          }))
      : [],
    chapterTitle: lecture.chapterTitle || "",
    displayOrder: Number(lecture.displayOrder || 0),
    durationSeconds:
      lecture.durationSeconds === null || lecture.durationSeconds === undefined
        ? null
        : Number(lecture.durationSeconds),
    driveFileId: lecture.driveFileId,
    driveFolderId: lecture.driveFolderId,
    driveSourceType: lecture.driveSourceType,
    uploadRecordId: lecture.uploadRecordId
      ? String(lecture.uploadRecordId._id || lecture.uploadRecordId)
      : null,
    importRecordId: lecture.importRecordId
      ? String(lecture.importRecordId._id || lecture.importRecordId)
      : null,
    videoMeta: {
      originalFileName: lecture.videoMeta?.originalFileName || "",
      mimeType: lecture.videoMeta?.mimeType || "",
      sizeBytes:
        lecture.videoMeta?.sizeBytes === null ||
        lecture.videoMeta?.sizeBytes === undefined
          ? null
          : Number(lecture.videoMeta.sizeBytes),
      lastVerifiedAt: lecture.videoMeta?.lastVerifiedAt || null,
    },
    mediaStatus: lecture.mediaStatus || "unverified",
    status: lecture.status,
    publishedAt: lecture.publishedAt || null,
    archivedAt: lecture.archivedAt || null,
    createdBy: serializeUserRef(lecture.createdBy),
    updatedBy: serializeUserRef(lecture.updatedBy),
    createdAt: lecture.createdAt,
    updatedAt: lecture.updatedAt,
  };
};

const loadLectureForInstitute = async ({
  lectureModel,
  lectureId,
  instituteId,
}) => {
  if (!lectureId || !isValidObjectId(lectureId)) {
    throw createLectureError(
      "LECTURE_INVALID_ID",
      "Invalid lecture ID.",
      400
    );
  }

  const lecture = await lectureModel.findOne({
    _id: lectureId,
    instituteId,
  });

  if (!lecture) {
    throw createLectureError(
      "LECTURE_NOT_FOUND",
      "Lecture not found for this institute.",
      404
    );
  }

  return lecture;
};

const reloadSerializedLecture = async ({
  lectureModel,
  lectureId,
  instituteId,
}) => {
  const populated = await populateLectureQuery(
    lectureModel.findOne({ _id: lectureId, instituteId }),
    instituteId
  ).lean();

  return serializeLecture(populated);
};

// ============================================================
// PHASE 4C / 4D / 4E OPERATIONS
// ============================================================

export const createLecture = async ({
  instituteId,
  user,
  payload = {},
  lectureModel = Lecture,
  courseModel = Course,
  subjectModel = Subject,
  batchModel = Batch,
  connectionModel = GoogleDriveConnection,
  uploadModel = GoogleDriveUpload,
  importModel = GoogleDriveImport,
  getLibraryContext = getAuthorizedLectureLibraryContext,
  getFileMetadata = getDriveFileMetadata,
}) => {
  if (!instituteId) {
    throw createLectureError(
      "LECTURE_INSTITUTE_REQUIRED",
      "A valid institute context is required.",
      400
    );
  }

  assertNoRestrictedLectureFields(payload);

  const title = validateTitle(payload.title);
  const description = validateDescription(payload.description);
  const chapterTitle = validateChapterTitle(payload.chapterTitle);
  const displayOrder = validateDisplayOrder(payload.displayOrder);
  const durationSeconds = validateDurationSeconds(payload.durationSeconds);

  const academic = await validateLectureAcademicTargets({
    instituteId,
    courseId: payload.course_id,
    subjectId: payload.subject_id,
    batchIds: payload.batch_ids,
    courseModel,
    subjectModel,
    batchModel,
  });

  const verifiedDrive = await verifyLectureDriveVideo({
    instituteId,
    driveFileId: payload.driveFileId,
    driveSourceType: payload.driveSourceType || "library",
    uploadRecordId: payload.uploadRecordId || null,
    importRecordId: payload.importRecordId || null,
    connectionModel,
    uploadModel,
    importModel,
    getLibraryContext,
    getFileMetadata,
  });

  const created = await lectureModel.create({
    instituteId,
    title,
    description,
    course_id: academic.course._id,
    subject_id: academic.subject?._id || null,
    batch_ids: academic.batchIds,
    chapterTitle,
    displayOrder,
    durationSeconds,
    driveFileId: verifiedDrive.driveFileId,
    driveFolderId: verifiedDrive.driveFolderId,
    driveSourceType: verifiedDrive.driveSourceType,
    uploadRecordId: verifiedDrive.uploadRecordId,
    importRecordId: verifiedDrive.importRecordId,
    videoMeta: verifiedDrive.videoMeta,
    mediaStatus: verifiedDrive.mediaStatus,
    status: "Draft",
    publishedAt: null,
    archivedAt: null,
    createdBy: user._id,
    updatedBy: null,
  });

  return reloadSerializedLecture({
    lectureModel,
    lectureId: created._id,
    instituteId,
  });
};

export const listLectures = async ({
  instituteId,
  user,
  query = {},
  lectureModel = Lecture,
}) => {
  if (!instituteId) {
    throw createLectureError(
      "LECTURE_INSTITUTE_REQUIRED",
      "A valid institute context is required.",
      400
    );
  }

  assertNoRestrictedLectureFields({}, query);

  const page = Math.max(Number.parseInt(query.page, 10) || 1, 1);
  const rawLimit = Number.parseInt(query.limit, 10);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0
    ? Math.min(rawLimit, MAX_PAGE_LIMIT)
    : DEFAULT_PAGE_LIMIT;

  const filter = { instituteId };

  // Staff with only lectures.manage_own may only view lectures they created.
  if (
    user.role === "staff" &&
    !userHasLecturePermission(user, PERMISSIONS.LECTURES_VIEW) &&
    !userHasLecturePermission(user, PERMISSIONS.LECTURES_MANAGE)
  ) {
    if (!userHasLecturePermission(user, PERMISSIONS.LECTURES_MANAGE_OWN)) {
      throw createLectureError(
        "LECTURE_FORBIDDEN",
        "You do not have permission to view lectures.",
        403
      );
    }
    filter.createdBy = user._id;
  }

  if (query.course_id) {
    if (!isValidObjectId(query.course_id)) {
      throw createLectureError(
        "LECTURE_INVALID_COURSE_ID",
        "Invalid course_id filter.",
        400
      );
    }
    filter.course_id = query.course_id;
  }

  if (query.subject_id) {
    if (!isValidObjectId(query.subject_id)) {
      throw createLectureError(
        "LECTURE_INVALID_SUBJECT_ID",
        "Invalid subject_id filter.",
        400
      );
    }
    filter.subject_id = query.subject_id;
  }

  if (query.batch_id) {
    if (!isValidObjectId(query.batch_id)) {
      throw createLectureError(
        "LECTURE_INVALID_BATCH_ID",
        "Invalid batch_id filter.",
        400
      );
    }
    filter.batch_ids = query.batch_id;
  }

  if (query.status) {
    if (!LECTURE_STATUSES.includes(query.status)) {
      throw createLectureError(
        "LECTURE_INVALID_STATUS",
        "Invalid status filter.",
        400
      );
    }
    filter.status = query.status;
  }

  if (typeof query.search === "string" && query.search.trim()) {
    const trimmedSearch = query.search.trim().slice(0, MAX_SEARCH_LENGTH);
    const regex = new RegExp(escapeRegex(trimmedSearch), "i");
    filter.$or = [
      { title: regex },
      { chapterTitle: regex },
      { description: regex },
    ];
  }

  const skip = (page - 1) * limit;

  const [items, total] = await Promise.all([
    populateLectureQuery(
      lectureModel
        .find(filter)
        .sort({ displayOrder: 1, createdAt: -1 })
        .skip(skip)
        .limit(limit),
      instituteId
    ).lean(),
    lectureModel.countDocuments(filter),
  ]);

  return {
    lectures: (items || []).map(serializeLecture),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(Math.ceil(total / limit), 1),
    },
  };
};

export const getLectureById = async ({
  instituteId,
  user,
  lectureId,
  lectureModel = Lecture,
}) => {
  if (!instituteId) {
    throw createLectureError(
      "LECTURE_INSTITUTE_REQUIRED",
      "A valid institute context is required.",
      400
    );
  }

  const lecture = await loadLectureForInstitute({
    lectureModel,
    lectureId,
    instituteId,
  });

  assertLectureAccess(lecture, user, {
    globalPermissions: [PERMISSIONS.LECTURES_VIEW],
  });

  return reloadSerializedLecture({
    lectureModel,
    lectureId: lecture._id,
    instituteId,
  });
};

export const updateLecture = async ({
  instituteId,
  user,
  lectureId,
  payload = {},
  lectureModel = Lecture,
  courseModel = Course,
  subjectModel = Subject,
  batchModel = Batch,
  connectionModel = GoogleDriveConnection,
  uploadModel = GoogleDriveUpload,
  importModel = GoogleDriveImport,
  getLibraryContext = getAuthorizedLectureLibraryContext,
  getFileMetadata = getDriveFileMetadata,
}) => {
  if (!instituteId) {
    throw createLectureError(
      "LECTURE_INSTITUTE_REQUIRED",
      "A valid institute context is required.",
      400
    );
  }

  assertNoRestrictedLectureFields(payload);

  const lecture = await loadLectureForInstitute({
    lectureModel,
    lectureId,
    instituteId,
  });

  assertLectureAccess(lecture, user, {
    globalPermissions: [PERMISSIONS.LECTURES_UPDATE],
  });

  if (lecture.status === "Archived") {
    throw createLectureError(
      "LECTURE_ARCHIVED_IMMUTABLE",
      "Archived lectures cannot be modified.",
      409
    );
  }

  const updates = { updatedBy: user._id };

  // Detect changes to core academic/video fields.
  const nextCourseId = Object.hasOwn(payload, "course_id")
    ? String(payload.course_id || "")
    : String(lecture.course_id);
  const nextSubjectId = Object.hasOwn(payload, "subject_id")
    ? payload.subject_id
      ? String(payload.subject_id).trim()
      : null
    : lecture.subject_id
      ? String(lecture.subject_id)
      : null;
  const nextBatchIds = Object.hasOwn(payload, "batch_ids")
    ? normalizeIdList(payload.batch_ids)
    : (lecture.batch_ids || []).map((id) => String(id));
  const nextDriveFileId = Object.hasOwn(payload, "driveFileId")
    ? String(payload.driveFileId || "").trim()
    : lecture.driveFileId;
  const nextDriveSourceType = Object.hasOwn(payload, "driveSourceType")
    ? String(payload.driveSourceType || "").trim()
    : lecture.driveSourceType;
  const nextUploadRecordId = Object.hasOwn(payload, "uploadRecordId")
    ? payload.uploadRecordId || null
    : lecture.uploadRecordId || null;
  const nextImportRecordId = Object.hasOwn(payload, "importRecordId")
    ? payload.importRecordId || null
    : lecture.importRecordId || null;

  const academicChanged =
    nextCourseId !== String(lecture.course_id) ||
    String(nextSubjectId || "") !== String(lecture.subject_id || "") ||
    !sameIdArray(nextBatchIds, lecture.batch_ids || []);

  const videoChanged =
    nextDriveFileId !== lecture.driveFileId ||
    nextDriveSourceType !== lecture.driveSourceType ||
    String(nextUploadRecordId || "") !== String(lecture.uploadRecordId || "") ||
    String(nextImportRecordId || "") !== String(lecture.importRecordId || "");

  if (lecture.status === "Published" && (academicChanged || videoChanged)) {
    throw createLectureError(
      "LECTURE_UNPUBLISH_REQUIRED",
      "Unpublish this lecture before changing its video, course, subject, or batches.",
      409
    );
  }

  if (Object.hasOwn(payload, "title")) {
    updates.title = validateTitle(payload.title);
  }
  if (Object.hasOwn(payload, "description")) {
    updates.description = validateDescription(payload.description);
  }
  if (Object.hasOwn(payload, "chapterTitle")) {
    updates.chapterTitle = validateChapterTitle(payload.chapterTitle);
  }
  if (Object.hasOwn(payload, "displayOrder")) {
    updates.displayOrder = validateDisplayOrder(payload.displayOrder);
  }
  if (Object.hasOwn(payload, "durationSeconds")) {
    updates.durationSeconds = validateDurationSeconds(payload.durationSeconds);
  }

  if (academicChanged) {
    const academic = await validateLectureAcademicTargets({
      instituteId,
      courseId: nextCourseId,
      subjectId: nextSubjectId,
      batchIds: nextBatchIds,
      courseModel,
      subjectModel,
      batchModel,
    });
    updates.course_id = academic.course._id;
    updates.subject_id = academic.subject?._id || null;
    updates.batch_ids = academic.batchIds;
  }

  if (videoChanged) {
    const verifiedDrive = await verifyLectureDriveVideo({
      instituteId,
      driveFileId: nextDriveFileId,
      driveSourceType: nextDriveSourceType,
      uploadRecordId: nextUploadRecordId,
      importRecordId: nextImportRecordId,
      connectionModel,
      uploadModel,
      importModel,
      getLibraryContext,
      getFileMetadata,
    });
    updates.driveFileId = verifiedDrive.driveFileId;
    updates.driveFolderId = verifiedDrive.driveFolderId;
    updates.driveSourceType = verifiedDrive.driveSourceType;
    updates.uploadRecordId = verifiedDrive.uploadRecordId;
    updates.importRecordId = verifiedDrive.importRecordId;
    updates.videoMeta = verifiedDrive.videoMeta;
    updates.mediaStatus = verifiedDrive.mediaStatus;
  }

  await lectureModel.updateOne(
    { _id: lecture._id, instituteId },
    { $set: updates }
  );

  return reloadSerializedLecture({
    lectureModel,
    lectureId: lecture._id,
    instituteId,
  });
};

export const publishLecture = async ({
  instituteId,
  user,
  lectureId,
  lectureModel = Lecture,
  courseModel = Course,
  subjectModel = Subject,
  batchModel = Batch,
  connectionModel = GoogleDriveConnection,
  uploadModel = GoogleDriveUpload,
  importModel = GoogleDriveImport,
  getLibraryContext = getAuthorizedLectureLibraryContext,
  getFileMetadata = getDriveFileMetadata,
}) => {
  if (!instituteId) {
    throw createLectureError(
      "LECTURE_INSTITUTE_REQUIRED",
      "A valid institute context is required.",
      400
    );
  }

  const lecture = await loadLectureForInstitute({
    lectureModel,
    lectureId,
    instituteId,
  });

  assertLectureAccess(lecture, user, {
    globalPermissions: [PERMISSIONS.LECTURES_PUBLISH],
  });

  if (lecture.status === "Archived") {
    throw createLectureError(
      "LECTURE_ARCHIVED_IMMUTABLE",
      "Archived lectures cannot be published or restored.",
      409
    );
  }

  if (lecture.status === "Published") {
    throw createLectureError(
      "LECTURE_ALREADY_PUBLISHED",
      "This lecture is already published.",
      409
    );
  }

  // Re-validate academic hierarchy before publishing.
  await validateLectureAcademicTargets({
    instituteId,
    courseId: lecture.course_id,
    subjectId: lecture.subject_id,
    batchIds: lecture.batch_ids || [],
    courseModel,
    subjectModel,
    batchModel,
  });

  // Re-verify live Google Drive video before publishing.
  let verifiedDrive;
  try {
    verifiedDrive = await verifyLectureDriveVideo({
      instituteId,
      driveFileId: lecture.driveFileId,
      driveSourceType: lecture.driveSourceType,
      uploadRecordId: lecture.uploadRecordId || null,
      importRecordId: lecture.importRecordId || null,
      connectionModel,
      uploadModel,
      importModel,
      getLibraryContext,
      getFileMetadata,
    });
  } catch (error) {
    if (error?.mediaStatus === "missing" || error?.mediaStatus === "trashed") {
      await lectureModel
        .updateOne(
          { _id: lecture._id, instituteId },
          {
            $set: {
              mediaStatus: error.mediaStatus,
              updatedBy: user._id,
            },
          }
        )
        .catch(() => {});
    }
    throw error;
  }

  if (verifiedDrive.mediaStatus !== "active") {
    throw createLectureError(
      "LECTURE_VIDEO_UNAVAILABLE",
      "Lecture video must be active in Google Drive before publishing.",
      409
    );
  }

  await lectureModel.updateOne(
    { _id: lecture._id, instituteId },
    {
      $set: {
        status: "Published",
        publishedAt: new Date(),
        driveFolderId: verifiedDrive.driveFolderId,
        videoMeta: verifiedDrive.videoMeta,
        mediaStatus: "active",
        updatedBy: user._id,
      },
    }
  );

  return reloadSerializedLecture({
    lectureModel,
    lectureId: lecture._id,
    instituteId,
  });
};

export const unpublishLecture = async ({
  instituteId,
  user,
  lectureId,
  lectureModel = Lecture,
}) => {
  if (!instituteId) {
    throw createLectureError(
      "LECTURE_INSTITUTE_REQUIRED",
      "A valid institute context is required.",
      400
    );
  }

  const lecture = await loadLectureForInstitute({
    lectureModel,
    lectureId,
    instituteId,
  });

  assertLectureAccess(lecture, user, {
    globalPermissions: [PERMISSIONS.LECTURES_PUBLISH],
  });

  if (lecture.status === "Archived") {
    throw createLectureError(
      "LECTURE_ARCHIVED_IMMUTABLE",
      "Archived lectures cannot be unpublished or restored.",
      409
    );
  }

  if (lecture.status !== "Published") {
    throw createLectureError(
      "LECTURE_NOT_PUBLISHED",
      "Only published lectures can be unpublished.",
      409
    );
  }

  await lectureModel.updateOne(
    { _id: lecture._id, instituteId },
    {
      $set: {
        status: "Draft",
        publishedAt: null,
        updatedBy: user._id,
      },
    }
  );

  return reloadSerializedLecture({
    lectureModel,
    lectureId: lecture._id,
    instituteId,
  });
};

export const archiveLecture = async ({
  instituteId,
  user,
  lectureId,
  lectureModel = Lecture,
}) => {
  if (!instituteId) {
    throw createLectureError(
      "LECTURE_INSTITUTE_REQUIRED",
      "A valid institute context is required.",
      400
    );
  }

  const lecture = await loadLectureForInstitute({
    lectureModel,
    lectureId,
    instituteId,
  });

  assertLectureAccess(lecture, user, {
    globalPermissions: [PERMISSIONS.LECTURES_ARCHIVE],
  });

  if (lecture.status === "Archived") {
    throw createLectureError(
      "LECTURE_ALREADY_ARCHIVED",
      "This lecture is already archived.",
      409
    );
  }

  await lectureModel.updateOne(
    { _id: lecture._id, instituteId },
    {
      $set: {
        status: "Archived",
        archivedAt: new Date(),
        updatedBy: user._id,
      },
    }
  );

  return reloadSerializedLecture({
    lectureModel,
    lectureId: lecture._id,
    instituteId,
  });
};

/**
 * Deletes a Draft lecture record from MongoDB only.
 * NEVER deletes, trashes, moves, or modifies the linked Google Drive file.
 */
export const deleteDraftLecture = async ({
  instituteId,
  user,
  lectureId,
  lectureModel = Lecture,
}) => {
  if (!instituteId) {
    throw createLectureError(
      "LECTURE_INSTITUTE_REQUIRED",
      "A valid institute context is required.",
      400
    );
  }

  const lecture = await loadLectureForInstitute({
    lectureModel,
    lectureId,
    instituteId,
  });

  assertLectureAccess(lecture, user, {
    globalPermissions: [PERMISSIONS.LECTURES_DELETE],
  });

  if (lecture.status !== "Draft") {
    throw createLectureError(
      "LECTURE_DELETE_ONLY_DRAFT",
      "Only Draft lectures can be deleted. Archive Published lectures instead.",
      409
    );
  }

  await lectureModel.deleteOne({
    _id: lecture._id,
    instituteId,
    status: "Draft",
  });

  return {
    deletedId: String(lecture._id),
    message: "Draft lecture deleted. The Google Drive video file was preserved.",
  };
};
