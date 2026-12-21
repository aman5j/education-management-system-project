import crypto from "node:crypto";

import GoogleDriveUpload from "../../models/GoogleDriveUpload.js";
import GoogleDriveConnection from "../../models/GoogleDriveConnection.js";

import { createGoogleDriveError } from "./googleDriveToken.service.js";
import {
  createResumableUploadSession,
  getDriveFileMetadata,
  validateDriveId,
} from "./googleDrive.service.js";
import {
  EMS_APP_IDENTIFIER,
  getAuthorizedLectureLibraryContext,
} from "./googleDriveFolder.service.js";
import {
  normalizeMimeType,
  sanitizeDriveFileMetadata,
  validateUploadFileName,
  validateUploadId,
  validateUploadMimeType,
  validateUploadSizeBytes,
} from "./googleDriveFileValidation.service.js";

export const UPLOAD_SESSION_TTL_MS = 60 * 60 * 1000;
export const EMS_UPLOAD_FILE_ROLE = "lecture_video";

const sanitizeOriginHeader = (origin) => {
  if (typeof origin !== "string" || !origin.trim()) {
    return "";
  }

  try {
    const parsed = new URL(origin.trim());
    if (
      (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
      parsed.username ||
      parsed.password
    ) {
      return "";
    }
    return parsed.origin;
  } catch {
    return "";
  }
};

export const buildUploadFileAppProperties = ({
  instituteId,
  uploadId,
  destinationFolderId,
}) => ({
  emsManaged: "true",
  emsApp: EMS_APP_IDENTIFIER,
  emsInstituteId: String(instituteId),
  emsFolderRole: EMS_UPLOAD_FILE_ROLE,
  emsUploadId: String(uploadId),
  emsParentFolderId: String(destinationFolderId),
});

export const isEmsManagedUploadedFile = (
  file,
  { instituteId, uploadId, destinationFolderId }
) => {
  if (!file || typeof file !== "object") {
    return false;
  }

  if (typeof file.id !== "string" || !file.id.trim()) {
    return false;
  }

  if (file.trashed === true) {
    return false;
  }

  const parents = Array.isArray(file.parents) ? file.parents : [];
  if (!parents.includes(destinationFolderId)) {
    return false;
  }

  const props = file.appProperties;
  if (!props || typeof props !== "object") {
    return false;
  }

  return (
    props.emsManaged === "true" &&
    props.emsApp === EMS_APP_IDENTIFIER &&
    props.emsInstituteId === String(instituteId) &&
    props.emsFolderRole === EMS_UPLOAD_FILE_ROLE &&
    props.emsUploadId === String(uploadId) &&
    props.emsParentFolderId === String(destinationFolderId)
  );
};

const toSafeErrorInfo = (error) => ({
  code:
    typeof error?.code === "string" && error.code.trim()
      ? error.code.trim().slice(0, 100)
      : "GOOGLE_DRIVE_UPLOAD_ERROR",
  message:
    typeof error?.message === "string" && error.message.trim()
      ? error.message.trim().slice(0, 500)
      : "Unable to initiate Google Drive upload session.",
});

const assertUploadAccess = (record, { userId, isAdmin }) => {
  if (isAdmin === true) {
    return;
  }

  if (String(record.createdBy) !== String(userId)) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_UPLOAD_FORBIDDEN",
      "You are not authorized to access this upload session.",
      403
    );
  }
};

/**
 * Initiates a direct browser-to-Google resumable upload session inside the
 * institute's verified EMS-managed Lecture Library folder.
 *
 * The returned uploadUrl is a short-lived bearer credential: it is NEVER
 * persisted in MongoDB, logged, or exposed via status/list endpoints.
 */
export const initiateLectureVideoUpload = async ({
  instituteId,
  userId,
  fileName,
  mimeType,
  sizeBytes,
  origin = "",
  maxSizeBytes,
  connectionModel = GoogleDriveConnection,
  uploadModel = GoogleDriveUpload,
  getLibraryContext = getAuthorizedLectureLibraryContext,
  createUploadSession = createResumableUploadSession,
  now = () => Date.now(),
} = {}) => {
  if (!instituteId) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INSTITUTE_REQUIRED",
      "A valid institute context is required.",
      400
    );
  }

  if (!userId) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_USER_REQUIRED",
      "An authenticated user context is required.",
      400
    );
  }

  const safeFileName = validateUploadFileName(fileName);
  const normalizedMimeType = validateUploadMimeType(mimeType);
  const safeSizeBytes = validateUploadSizeBytes(sizeBytes, maxSizeBytes);

  const context = await getLibraryContext({
    instituteId,
    connectionModel,
  });

  const uploadId = crypto.randomUUID();
  const uploadExpiresAt = new Date(now() + UPLOAD_SESSION_TTL_MS);

  const record = await uploadModel.create({
    uploadId,
    instituteId,
    createdBy: userId,
    originalFileName: safeFileName,
    normalizedMimeType,
    expectedSizeBytes: safeSizeBytes,
    status: "initiated",
    driveFileId: "",
    destinationFolderId: context.lectureLibraryFolderId,
    uploadExpiresAt,
    completedAt: null,
    errorCode: "",
    errorMessage: "",
  });

  const appProperties = buildUploadFileAppProperties({
    instituteId,
    uploadId,
    destinationFolderId: context.lectureLibraryFolderId,
  });

  let session;

  try {
    session = await createUploadSession({
      instituteId,
      name: safeFileName,
      mimeType: normalizedMimeType,
      parentId: context.lectureLibraryFolderId,
      sizeBytes: safeSizeBytes,
      appProperties,
      origin: sanitizeOriginHeader(origin),
      accessToken: context.accessToken,
    });
  } catch (error) {
    const safeError = toSafeErrorInfo(error);

    await uploadModel
      .updateOne(
        { _id: record._id, instituteId },
        {
          $set: {
            status: "failed",
            errorCode: safeError.code,
            errorMessage: safeError.message,
          },
        }
      )
      .catch(() => {});

    throw error;
  }

  return {
    uploadId,
    uploadUrl: session.uploadUrl,
    uploadExpiresAt: uploadExpiresAt.toISOString(),
    fileName: safeFileName,
    mimeType: normalizedMimeType,
    expectedSizeBytes: safeSizeBytes,
    destinationFolderId: context.lectureLibraryFolderId,
    instructions: {
      method: "PUT",
      contentType: normalizedMimeType,
      contentLength: safeSizeBytes,
      note: "Upload video bytes directly to uploadUrl before uploadExpiresAt, then call POST /api/google-drive/uploads/:uploadId/complete with the returned Drive fileId.",
    },
  };
};

/**
 * Verifies a completed direct upload against live Google Drive metadata
 * before marking the tenant-scoped upload record completed.
 * Never trusts client-supplied MIME type, size, or file name.
 */
export const completeLectureVideoUpload = async ({
  instituteId,
  userId,
  uploadId,
  driveFileId,
  isAdmin = true,
  connectionModel = GoogleDriveConnection,
  uploadModel = GoogleDriveUpload,
  getLibraryContext = getAuthorizedLectureLibraryContext,
  getFileMetadata = getDriveFileMetadata,
  now = () => Date.now(),
} = {}) => {
  if (!instituteId) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INSTITUTE_REQUIRED",
      "A valid institute context is required.",
      400
    );
  }

  if (!userId) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_USER_REQUIRED",
      "An authenticated user context is required.",
      400
    );
  }

  const safeUploadId = validateUploadId(uploadId);
  const safeDriveFileId = validateDriveId(driveFileId, "Drive file ID");

  const record = await uploadModel.findOne({
    uploadId: safeUploadId,
    instituteId,
  });

  if (!record) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_UPLOAD_NOT_FOUND",
      "Upload session was not found for this institute.",
      404
    );
  }

  assertUploadAccess(record, { userId, isAdmin });

  if (record.status === "completed") {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_UPLOAD_ALREADY_COMPLETED",
      "This upload session has already been completed.",
      409
    );
  }

  if (record.status === "failed") {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_UPLOAD_FAILED",
      "This upload session failed and cannot be completed.",
      409
    );
  }

  const currentTimeMs = now();
  const expiresAtMs = new Date(record.uploadExpiresAt).getTime();

  if (record.status === "expired" || expiresAtMs <= currentTimeMs) {
    if (record.status === "initiated") {
      await uploadModel
        .updateOne(
          { _id: record._id, instituteId, status: "initiated" },
          {
            $set: {
              status: "expired",
              errorCode: "GOOGLE_DRIVE_UPLOAD_EXPIRED",
              errorMessage: "Upload session has expired.",
            },
          }
        )
        .catch(() => {});
    }

    throw createGoogleDriveError(
      "GOOGLE_DRIVE_UPLOAD_EXPIRED",
      "This upload session has expired. Please start a new upload session.",
      410
    );
  }

  const context = await getLibraryContext({
    instituteId,
    connectionModel,
  });

  if (context.lectureLibraryFolderId !== record.destinationFolderId) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_FOLDER_MISMATCH",
      "The institute Lecture Library folder changed after this upload session started.",
      409
    );
  }

  const file = await getFileMetadata({
    instituteId,
    fileId: safeDriveFileId,
    fields:
      "id,name,mimeType,parents,trashed,appProperties,size,createdTime,modifiedTime",
    accessToken: context.accessToken,
  });

  if (!file || file.trashed === true) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_FILE_NOT_FOUND",
      "The uploaded file could not be found in Google Drive.",
      404
    );
  }

  const parents = Array.isArray(file.parents) ? file.parents : [];
  if (!parents.includes(record.destinationFolderId)) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_FILE_FORBIDDEN",
      "The uploaded file is not inside this institute's Lecture Library folder.",
      403
    );
  }

  if (
    !isEmsManagedUploadedFile(file, {
      instituteId,
      uploadId: record.uploadId,
      destinationFolderId: record.destinationFolderId,
    })
  ) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_FILE_OWNERSHIP_INVALID",
      "The Drive file does not carry valid EMS ownership markers for this upload.",
      403
    );
  }

  const actualMimeType = normalizeMimeType(file.mimeType);
  if (actualMimeType !== record.normalizedMimeType) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_MIME_MISMATCH",
      "Uploaded file MIME type does not match the initiated upload session.",
      400
    );
  }

  const actualSize =
    file.size !== undefined && file.size !== null && file.size !== ""
      ? Number(file.size)
      : NaN;

  if (
    !Number.isSafeInteger(actualSize) ||
    actualSize !== record.expectedSizeBytes
  ) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_SIZE_MISMATCH",
      "Uploaded file size does not match the expected upload size.",
      400
    );
  }

  const completedAt = new Date(currentTimeMs);

  const updateResult = await uploadModel.updateOne(
    { _id: record._id, instituteId, status: "initiated" },
    {
      $set: {
        status: "completed",
        driveFileId: safeDriveFileId,
        completedAt,
        errorCode: "",
        errorMessage: "",
      },
    }
  );

  if (updateResult?.matchedCount === 0 || updateResult?.modifiedCount === 0) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_UPLOAD_ALREADY_COMPLETED",
      "This upload session is no longer active.",
      409
    );
  }

  return {
    uploadId: record.uploadId,
    status: "completed",
    completedAt: completedAt.toISOString(),
    file: sanitizeDriveFileMetadata(file, { includeLinks: false }),
  };
};

/**
 * Returns safe upload status metadata only.
 * Never returns resumable upload session URLs, Drive tokens, or credentials.
 */
export const getLectureVideoUploadStatus = async ({
  instituteId,
  userId,
  uploadId,
  isAdmin = true,
  uploadModel = GoogleDriveUpload,
  now = () => Date.now(),
} = {}) => {
  if (!instituteId) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INSTITUTE_REQUIRED",
      "A valid institute context is required.",
      400
    );
  }

  if (!userId) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_USER_REQUIRED",
      "An authenticated user context is required.",
      400
    );
  }

  const safeUploadId = validateUploadId(uploadId);

  const record = await uploadModel
    .findOne({ uploadId: safeUploadId, instituteId })
    .select(
      "uploadId createdBy originalFileName normalizedMimeType expectedSizeBytes status uploadExpiresAt createdAt completedAt errorCode"
    )
    .lean();

  if (!record) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_UPLOAD_NOT_FOUND",
      "Upload session was not found for this institute.",
      404
    );
  }

  assertUploadAccess(record, { userId, isAdmin });

  let effectiveStatus = record.status;
  let effectiveErrorCode = record.errorCode || "";

  if (
    record.status === "initiated" &&
    new Date(record.uploadExpiresAt).getTime() <= now()
  ) {
    effectiveStatus = "expired";
    effectiveErrorCode = effectiveErrorCode || "GOOGLE_DRIVE_UPLOAD_EXPIRED";

    await uploadModel
      .updateOne(
        { _id: record._id, instituteId, status: "initiated" },
        {
          $set: {
            status: "expired",
            errorCode: "GOOGLE_DRIVE_UPLOAD_EXPIRED",
            errorMessage: "Upload session has expired.",
          },
        }
      )
      .catch(() => {});
  }

  return {
    uploadId: record.uploadId,
    fileName: record.originalFileName,
    mimeType: record.normalizedMimeType,
    expectedSizeBytes: record.expectedSizeBytes,
    status: effectiveStatus,
    createdAt: record.createdAt,
    completedAt: record.completedAt || null,
    errorCode: effectiveErrorCode,
  };
};
