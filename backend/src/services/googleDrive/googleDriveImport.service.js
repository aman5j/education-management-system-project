import crypto from "node:crypto";

import GoogleDriveConnection from "../../models/GoogleDriveConnection.js";
import GoogleDriveImport from "../../models/GoogleDriveImport.js";

import {
  createGoogleDriveError,
  getGoogleDriveAccessToken,
} from "./googleDriveToken.service.js";
import {
  DRIVE_FOLDER_MIME_TYPE,
  copyDriveFile,
  getDriveFileMetadata,
  validateDriveId,
} from "./googleDrive.service.js";
import {
  EMS_APP_IDENTIFIER,
  getAuthorizedLectureLibraryContext,
} from "./googleDriveFolder.service.js";
import {
  SUPPORTED_LECTURE_VIDEO_MIME_TYPES,
  getMaxUploadSizeBytes,
  sanitizeDriveFileMetadata,
  validateUploadMimeType,
  validateUploadSizeBytes,
} from "./googleDriveFileValidation.service.js";

export const EMS_IMPORTED_FILE_ROLE = "lecture_video";
const FULL_FILE_FIELDS =
  "id,name,mimeType,parents,trashed,appProperties,size,createdTime,modifiedTime";

export const getGooglePickerConfig = () => {
  const apiKey = process.env.GOOGLE_PICKER_API_KEY?.trim() || "";
  const appId = process.env.GOOGLE_CLOUD_PROJECT_NUMBER?.trim() || "";

  if (!apiKey || !appId || !/^\d{4,32}$/.test(appId)) {
    throw createGoogleDriveError(
      "GOOGLE_PICKER_NOT_CONFIGURED",
      "Google Picker is not configured on the backend.",
      503
    );
  }

  return {
    apiKey,
    appId,
  };
};

/**
 * Returns a short-lived Google OAuth access token and public Picker config
 * to an authenticated institute administrator.
 *
 * NOTE: The short-lived access token is intentionally returned to the
 * authenticated browser because the Google Picker SDK requires it client-side.
 * Refresh tokens and encrypted credentials are NEVER returned.
 */
export const getPickerSessionConfig = async ({
  instituteId,
  connectionModel = GoogleDriveConnection,
  tokenService = getGoogleDriveAccessToken,
  pickerConfigGetter = getGooglePickerConfig,
} = {}) => {
  if (!instituteId) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INSTITUTE_REQUIRED",
      "A valid institute context is required.",
      400
    );
  }

  const pickerConfig = pickerConfigGetter();
  const tokenResult = await tokenService({ instituteId, connectionModel });

  if (
    typeof tokenResult?.accessToken !== "string" ||
    !tokenResult.accessToken.trim()
  ) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_TOKEN_REFRESH_FAILED",
      "Unable to obtain a valid Google Drive access token.",
      502
    );
  }

  return {
    accessToken: tokenResult.accessToken,
    expiresIn: tokenResult.expiresIn,
    expiresAt: tokenResult.expiresAt,
    tokenType: tokenResult.tokenType || "Bearer",
    apiKey: pickerConfig.apiKey,
    appId: pickerConfig.appId,
    mimeTypes: [...SUPPORTED_LECTURE_VIDEO_MIME_TYPES],
  };
};

export const buildImportedFileAppProperties = ({
  instituteId,
  importId,
  sourceFileId,
  destinationFolderId,
}) => ({
  emsManaged: "true",
  emsApp: EMS_APP_IDENTIFIER,
  emsInstituteId: String(instituteId),
  emsFolderRole: EMS_IMPORTED_FILE_ROLE,
  emsImportId: String(importId),
  emsSourceFileId: String(sourceFileId),
  emsParentFolderId: String(destinationFolderId),
});

export const isEmsManagedImportedCopy = (
  file,
  { instituteId, importId, sourceFileId, destinationFolderId }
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
    props.emsFolderRole === EMS_IMPORTED_FILE_ROLE &&
    props.emsImportId === String(importId) &&
    props.emsSourceFileId === String(sourceFileId) &&
    props.emsParentFolderId === String(destinationFolderId)
  );
};

const sanitizeCopyFileName = (rawName) => {
  const cleaned = [...String(rawName || "")]
    .filter((char) => {
      const code = char.charCodeAt(0);
      return code >= 0x20 && code !== 0x7f;
    })
    .join("")
    .trim();

  if (!cleaned) {
    return "Imported Lecture Video";
  }

  return cleaned.slice(0, 200);
};

const toSafeErrorInfo = (error) => ({
  code:
    typeof error?.code === "string" && error.code.trim()
      ? error.code.trim().slice(0, 100)
      : "GOOGLE_DRIVE_IMPORT_ERROR",
  message:
    typeof error?.message === "string" && error.message.trim()
      ? error.message.trim().slice(0, 500)
      : "Unable to import the selected Google Drive video.",
});

const parsePositiveIntegerSize = (rawSize) => {
  if (rawSize === undefined || rawSize === null || rawSize === "") {
    return NaN;
  }
  return Number(rawSize);
};

/**
 * Safely imports a Picker-selected Google Drive video into the institute's
 * verified EMS-managed Lecture Library folder.
 *
 * Original source files are NEVER moved, renamed, modified, deleted, or
 * re-shared. Files outside the Lecture Library are copied with EMS ownership
 * appProperties and verified after copy.
 */
export const importSelectedGoogleDriveVideo = async ({
  instituteId,
  userId,
  fileId,
  maxSizeBytes = getMaxUploadSizeBytes(),
  connectionModel = GoogleDriveConnection,
  importModel = GoogleDriveImport,
  getLibraryContext = getAuthorizedLectureLibraryContext,
  getFileMetadata = getDriveFileMetadata,
  copyFile = copyDriveFile,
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

  const safeSourceFileId = validateDriveId(fileId, "Drive file ID");

  const context = await getLibraryContext({
    instituteId,
    connectionModel,
  });

  // Check for existing registered import before copying anything.
  const existingImport = await importModel
    .findOne({ instituteId, sourceFileId: safeSourceFileId })
    .lean();

  if (existingImport) {
    if (existingImport.status === "completed" && existingImport.importedFileId) {
      const existingDriveFile = await getFileMetadata({
        instituteId,
        fileId: existingImport.importedFileId,
        fields: FULL_FILE_FIELDS,
        accessToken: context.accessToken,
      }).catch(() => null);

      const existingParents = Array.isArray(existingDriveFile?.parents)
        ? existingDriveFile.parents
        : [];

      if (
        existingDriveFile &&
        existingDriveFile.trashed !== true &&
        existingParents.includes(context.lectureLibraryFolderId)
      ) {
        return {
          importId: existingImport.importId,
          importMode: "reused_existing",
          alreadyImported: true,
          file: sanitizeDriveFileMetadata(existingDriveFile, {
            includeLinks: false,
          }),
        };
      }
    }

    throw createGoogleDriveError(
      "GOOGLE_DRIVE_IMPORT_CONFLICT",
      "An import record already exists for this video. Please verify the Lecture Library before retrying.",
      409
    );
  }

  // Fetch actual source metadata from Google Drive — never trust browser data.
  const sourceFile = await getFileMetadata({
    instituteId,
    fileId: safeSourceFileId,
    fields: FULL_FILE_FIELDS,
    accessToken: context.accessToken,
  });

  if (!sourceFile || sourceFile.trashed === true) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_FILE_NOT_FOUND",
      "The selected Google Drive file could not be found or is in trash.",
      404
    );
  }

  if (sourceFile.mimeType === DRIVE_FOLDER_MIME_TYPE) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INVALID_FILE_TYPE",
      "Folders cannot be imported as lecture videos.",
      400
    );
  }

  const normalizedMimeType = validateUploadMimeType(sourceFile.mimeType);
  const actualSizeBytes = validateUploadSizeBytes(
    parsePositiveIntegerSize(sourceFile.size),
    maxSizeBytes
  );

  // Reject EMS-managed files belonging to another institute.
  if (
    sourceFile.appProperties?.emsManaged === "true" &&
    sourceFile.appProperties?.emsInstituteId &&
    String(sourceFile.appProperties.emsInstituteId) !== String(instituteId)
  ) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_FILE_FORBIDDEN",
      "This file belongs to another institute.",
      403
    );
  }

  const safeFileName = sanitizeCopyFileName(sourceFile.name);
  const sourceParents = Array.isArray(sourceFile.parents)
    ? sourceFile.parents
    : [];
  const isDirectChildOfLibrary = sourceParents.includes(
    context.lectureLibraryFolderId
  );
  const isOwnedByThisInstitute =
    sourceFile.appProperties?.emsManaged === "true" &&
    sourceFile.appProperties?.emsApp === EMS_APP_IDENTIFIER &&
    String(sourceFile.appProperties?.emsInstituteId) === String(instituteId);

  const importId = crypto.randomUUID();

  // Case 1: Already an EMS-managed file inside this institute's Lecture Library.
  // Reuse its ID without copying.
  if (isDirectChildOfLibrary && isOwnedByThisInstitute) {
    try {
      await importModel.create({
        importId,
        instituteId,
        createdBy: userId,
        sourceFileId: safeSourceFileId,
        importedFileId: sourceFile.id,
        destinationFolderId: context.lectureLibraryFolderId,
        importMode: "reused_existing",
        status: "completed",
        originalFileName: safeFileName,
        normalizedMimeType,
        sizeBytes: actualSizeBytes,
        errorCode: "",
        errorMessage: "",
      });
    } catch (error) {
      if (error?.code === 11000) {
        throw createGoogleDriveError(
          "GOOGLE_DRIVE_IMPORT_CONFLICT",
          "This video is already being imported or registered for this institute.",
          409
        );
      }
      throw error;
    }

    return {
      importId,
      importMode: "reused_existing",
      alreadyImported: false,
      file: sanitizeDriveFileMetadata(sourceFile, { includeLinks: false }),
    };
  }

  // Case 2: External Drive file. Reserve import record first to avoid
  // duplicate copies under concurrent requests, then copy into Lecture Library.
  let importRecord;

  try {
    importRecord = await importModel.create({
      importId,
      instituteId,
      createdBy: userId,
      sourceFileId: safeSourceFileId,
      importedFileId: "",
      destinationFolderId: context.lectureLibraryFolderId,
      importMode: "copied",
      status: "pending",
      originalFileName: safeFileName,
      normalizedMimeType,
      sizeBytes: actualSizeBytes,
      errorCode: "",
      errorMessage: "",
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw createGoogleDriveError(
        "GOOGLE_DRIVE_IMPORT_CONFLICT",
        "This video is already being imported or registered for this institute.",
        409
      );
    }
    throw error;
  }

  const copyAppProperties = buildImportedFileAppProperties({
    instituteId,
    importId,
    sourceFileId: safeSourceFileId,
    destinationFolderId: context.lectureLibraryFolderId,
  });

  try {
    const copiedFile = await copyFile({
      instituteId,
      sourceFileId: safeSourceFileId,
      name: safeFileName,
      parentId: context.lectureLibraryFolderId,
      appProperties: copyAppProperties,
      fields: FULL_FILE_FIELDS,
      accessToken: context.accessToken,
    });

    // Re-read metadata from Google Drive to verify parent, MIME, size, and ownership.
    const verifiedCopy = await getFileMetadata({
      instituteId,
      fileId: copiedFile.id,
      fields: FULL_FILE_FIELDS,
      accessToken: context.accessToken,
    });

    if (
      !isEmsManagedImportedCopy(verifiedCopy, {
        instituteId,
        importId,
        sourceFileId: safeSourceFileId,
        destinationFolderId: context.lectureLibraryFolderId,
      })
    ) {
      throw createGoogleDriveError(
        "GOOGLE_DRIVE_IMPORT_VERIFICATION_FAILED",
        "The imported copy failed ownership or parent folder verification.",
        409
      );
    }

    const copyMimeType = validateUploadMimeType(verifiedCopy.mimeType);
    const copySizeBytes = parsePositiveIntegerSize(verifiedCopy.size);

    if (
      copyMimeType !== normalizedMimeType ||
      !Number.isSafeInteger(copySizeBytes) ||
      copySizeBytes !== actualSizeBytes
    ) {
      throw createGoogleDriveError(
        "GOOGLE_DRIVE_IMPORT_VERIFICATION_FAILED",
        "The imported copy metadata did not match the source video.",
        409
      );
    }

    await importModel.updateOne(
      { _id: importRecord._id, instituteId },
      {
        $set: {
          importedFileId: verifiedCopy.id,
          status: "completed",
          errorCode: "",
          errorMessage: "",
        },
      }
    );

    return {
      importId,
      importMode: "copied",
      alreadyImported: false,
      file: sanitizeDriveFileMetadata(verifiedCopy, { includeLinks: false }),
    };
  } catch (error) {
    const safeError = toSafeErrorInfo(error);

    await importModel
      .updateOne(
        { _id: importRecord._id, instituteId },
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
};
