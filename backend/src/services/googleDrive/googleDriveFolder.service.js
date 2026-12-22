import GoogleDriveConnection from "../../models/GoogleDriveConnection.js";
import getInstituteModel from "../../models/Institute.js";
import { getPlatformConnection } from "../../config/platformDb.js";

import {
  createGoogleDriveError,
  getGoogleDriveAccessToken,
} from "./googleDriveToken.service.js";
import {
  getCachedFolderContext,
  setCachedFolderContext,
} from "./googleDriveCache.service.js";
import {
  DRIVE_FOLDER_MIME_TYPE,
  SAFE_LIBRARY_FILE_FIELDS,
  createDriveFolder,
  getDriveFileMetadata,
  listFilesInFolder,
  validateDriveId,
} from "./googleDrive.service.js";
import {
  sanitizeDriveFileMetadata,
  validatePageSize,
  validatePageToken,
  validateSearchQuery,
} from "./googleDriveFileValidation.service.js";

export const EMS_APP_IDENTIFIER = "education-management-system";
export const EMS_ROOT_FOLDER_ROLE = "institute_root";
export const EMS_LECTURE_LIBRARY_ROLE = "lecture_library";
export const LECTURE_LIBRARY_FOLDER_NAME = "Lecture Library";

const MAX_ROOT_INSTITUTE_NAME_LENGTH = 100;
const inFlightProvisions = new Map();

export const sanitizeInstituteFolderName = (name) => {
  const cleaned = [...String(name || "")]
    .filter((char) => {
      const code = char.charCodeAt(0);
      return code >= 0x20 && code !== 0x7f;
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) {
    return "Institute";
  }

  return cleaned.slice(0, MAX_ROOT_INSTITUTE_NAME_LENGTH).trim();
};

export const buildEmsRootFolderName = (instituteName) =>
  `EMS - ${sanitizeInstituteFolderName(instituteName)}`;

export const buildEmsFolderAppProperties = ({
  instituteId,
  role,
  parentFolderId = "",
}) => {
  const appProperties = {
    emsManaged: "true",
    emsApp: EMS_APP_IDENTIFIER,
    emsInstituteId: String(instituteId),
    emsFolderRole: role,
  };

  if (parentFolderId) {
    appProperties.emsParentFolderId = String(parentFolderId);
  }

  return appProperties;
};

/**
 * Verifies that Drive metadata represents a live, non-trashed folder
 * explicitly created by EMS for the specified institute and role.
 * Never matches by display name alone.
 */
export const isEmsManagedFolder = (
  metadata,
  { instituteId, role, expectedParentId = "" }
) => {
  if (!metadata || typeof metadata !== "object") {
    return false;
  }

  if (typeof metadata.id !== "string" || !metadata.id.trim()) {
    return false;
  }

  if (metadata.mimeType !== DRIVE_FOLDER_MIME_TYPE) {
    return false;
  }

  if (metadata.trashed === true) {
    return false;
  }

  const props = metadata.appProperties;
  if (!props || typeof props !== "object") {
    return false;
  }

  if (
    props.emsManaged !== "true" ||
    props.emsApp !== EMS_APP_IDENTIFIER ||
    props.emsInstituteId !== String(instituteId) ||
    props.emsFolderRole !== role
  ) {
    return false;
  }

  if (expectedParentId) {
    const parents = Array.isArray(metadata.parents) ? metadata.parents : [];
    if (!parents.includes(expectedParentId)) {
      return false;
    }
  }

  return true;
};

const verifyStoredFolder = async ({
  instituteId,
  folderId,
  role,
  expectedParentId = "",
  accessToken,
  getFileMetadata,
}) => {
  if (!folderId || typeof folderId !== "string" || !folderId.trim()) {
    return { valid: false, metadata: null };
  }

  try {
    const metadata = await getFileMetadata({
      instituteId,
      fileId: folderId.trim(),
      accessToken,
    });

    if (
      !isEmsManagedFolder(metadata, {
        instituteId,
        role,
        expectedParentId,
      })
    ) {
      return { valid: false, metadata: null };
    }

    return { valid: true, metadata };
  } catch (error) {
    // Propagate token rejections immediately rather than recreating folders.
    if (
      error?.code === "GOOGLE_DRIVE_AUTH_FAILED" ||
      error?.code === "GOOGLE_DRIVE_RECONNECT_REQUIRED"
    ) {
      throw error;
    }

    // Missing or inaccessible folders are treated as invalid so EMS can
    // provision a fresh EMS-owned folder safely.
    if (
      error?.code === "GOOGLE_DRIVE_FILE_ACCESS_DENIED" ||
      error?.code === "GOOGLE_DRIVE_FILE_NOT_FOUND" ||
      error?.code === "GOOGLE_DRIVE_INVALID_FILE_ID"
    ) {
      return { valid: false, metadata: null };
    }

    throw error;
  }
};

const defaultGetInstituteName = async (instituteId) => {
  const platformConnection = getPlatformConnection();
  const Institute = getInstituteModel(platformConnection);

  const institute = await Institute.findById(instituteId)
    .select("name")
    .lean();

  return institute?.name || "Institute";
};

const toSafeErrorInfo = (error) => ({
  code:
    typeof error?.code === "string" && error.code.trim()
      ? error.code.trim().slice(0, 100)
      : "GOOGLE_DRIVE_FOLDER_ERROR",
  message:
    typeof error?.message === "string" && error.message.trim()
      ? error.message.trim().slice(0, 500)
      : "Unable to provision Google Drive folders.",
});

const runEnsureInstituteLectureFolders = async ({
  instituteId,
  connectionModel = GoogleDriveConnection,
  getInstituteName = defaultGetInstituteName,
  tokenService = getGoogleDriveAccessToken,
  createFolder = createDriveFolder,
  getFileMetadata = getDriveFileMetadata,
}) => {
  const connection = await connectionModel.findOne({ instituteId }).select(
    "connectionStatus driveRootFolderId lectureLibraryFolderId folderProvisioningStatus foldersProvisionedAt lastFolderCheckAt folderLastErrorCode"
  );

  if (!connection) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_NOT_CONNECTED",
      "No Google Drive account is connected for this institute.",
      404
    );
  }

  if (connection.connectionStatus === "reconnect_required") {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_RECONNECT_REQUIRED",
      "Google Drive authorization has expired or been revoked. Please reconnect.",
      409
    );
  }

  if (connection.connectionStatus !== "connected") {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_NOT_CONNECTED",
      "Google Drive is not currently connected for this institute.",
      409
    );
  }

  const tokenResult = await tokenService({ instituteId });
  const accessToken = tokenResult?.accessToken;

  if (typeof accessToken !== "string" || !accessToken.trim()) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_TOKEN_REFRESH_FAILED",
      "Unable to obtain a valid Google Drive access token.",
      502
    );
  }

  const checkTime = new Date();
  let rootFolderId = connection.driveRootFolderId || "";
  let lectureLibraryFolderId = connection.lectureLibraryFolderId || "";
  let createdRoot = false;
  let createdLectureLibrary = false;

  try {
    // Step 1: Verify existing EMS-managed root folder or create a new one.
    const rootCheck = await verifyStoredFolder({
      instituteId,
      folderId: rootFolderId,
      role: EMS_ROOT_FOLDER_ROLE,
      accessToken,
      getFileMetadata,
    });

    if (!rootCheck.valid) {
      const instituteName = await getInstituteName(instituteId);
      const createdRootFolder = await createFolder({
        instituteId,
        name: buildEmsRootFolderName(instituteName),
        appProperties: buildEmsFolderAppProperties({
          instituteId,
          role: EMS_ROOT_FOLDER_ROLE,
        }),
        accessToken,
      });

      rootFolderId = createdRootFolder.id;
      lectureLibraryFolderId = "";
      createdRoot = true;

      // Immediately persist the root folder ID so a failure while creating
      // the child folder never causes duplicate root folders on retry.
      await connectionModel.updateOne(
        { _id: connection._id, instituteId },
        {
          $set: {
            driveRootFolderId: rootFolderId,
            lectureLibraryFolderId: "",
            folderProvisioningStatus: "partial",
            lastFolderCheckAt: checkTime,
            folderLastErrorCode: "",
            folderLastErrorMessage: "",
          },
        }
      );
    }

    // Step 2: Verify existing Lecture Library child folder under root,
    // or create it.
    let childValid = false;

    if (!createdRoot && lectureLibraryFolderId) {
      const childCheck = await verifyStoredFolder({
        instituteId,
        folderId: lectureLibraryFolderId,
        role: EMS_LECTURE_LIBRARY_ROLE,
        expectedParentId: rootFolderId,
        accessToken,
        getFileMetadata,
      });
      childValid = childCheck.valid;
    }

    if (!childValid) {
      const createdChildFolder = await createFolder({
        instituteId,
        name: LECTURE_LIBRARY_FOLDER_NAME,
        parentId: rootFolderId,
        appProperties: buildEmsFolderAppProperties({
          instituteId,
          role: EMS_LECTURE_LIBRARY_ROLE,
          parentFolderId: rootFolderId,
        }),
        accessToken,
      });

      lectureLibraryFolderId = createdChildFolder.id;
      createdLectureLibrary = true;
    }

    const foldersProvisionedAt =
      !createdRoot &&
      !createdLectureLibrary &&
      connection.foldersProvisionedAt
        ? connection.foldersProvisionedAt
        : checkTime;

    await connectionModel.updateOne(
      { _id: connection._id, instituteId },
      {
        $set: {
          driveRootFolderId: rootFolderId,
          lectureLibraryFolderId,
          folderProvisioningStatus: "ready",
          foldersProvisionedAt,
          lastFolderCheckAt: checkTime,
          folderLastErrorCode: "",
          folderLastErrorMessage: "",
        },
      }
    );

    return {
      driveRootFolderId: rootFolderId,
      lectureLibraryFolderId,
      folderProvisioningStatus: "ready",
      foldersProvisionedAt,
      lastFolderCheckAt: checkTime,
      createdRoot,
      createdLectureLibrary,
    };
  } catch (error) {
    const safeError = toSafeErrorInfo(error);
    const hasRoot = Boolean(rootFolderId);

    await connectionModel
      .updateOne(
        { _id: connection._id, instituteId },
        {
          $set: {
            folderProvisioningStatus: hasRoot ? "partial" : "error",
            lastFolderCheckAt: checkTime,
            folderLastErrorCode: safeError.code,
            folderLastErrorMessage: safeError.message,
          },
        }
      )
      .catch(() => {});

    throw error;
  }
};

/**
 * Idempotently provisions and persists the institute's EMS root folder
 * and child Lecture Library folder.
 */
export const ensureInstituteLectureFolders = async (options = {}) => {
  const instituteId = options?.instituteId;

  if (!instituteId) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INSTITUTE_REQUIRED",
      "A valid institute context is required.",
      400
    );
  }

  const key = String(instituteId);
  const useDeduplication =
    !options.connectionModel &&
    !options.createFolder &&
    !options.getFileMetadata &&
    !options.tokenService;

  if (useDeduplication && inFlightProvisions.has(key)) {
    return inFlightProvisions.get(key);
  }

  const promise = runEnsureInstituteLectureFolders(options);

  if (useDeduplication) {
    inFlightProvisions.set(key, promise);
    promise.finally(() => {
      inFlightProvisions.delete(key);
    });
  }

  return promise;
};

/**
 * Returns safe persisted folder provisioning status for the institute.
 * Never selects or returns OAuth tokens or encrypted token fields.
 */
export const getInstituteFolderStatus = async ({
  instituteId,
  connectionModel = GoogleDriveConnection,
} = {}) => {
  if (!instituteId) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INSTITUTE_REQUIRED",
      "A valid institute context is required.",
      400
    );
  }

  const connection = await connectionModel
    .findOne({ instituteId })
    .select(
      "connectionStatus driveRootFolderId lectureLibraryFolderId folderProvisioningStatus foldersProvisionedAt lastFolderCheckAt folderLastErrorCode"
    )
    .lean();

  if (!connection) {
    return {
      connected: false,
      connectionStatus: "disconnected",
      driveRootFolderId: "",
      lectureLibraryFolderId: "",
      folderProvisioningStatus: "not_started",
      foldersProvisionedAt: null,
      lastFolderCheckAt: null,
      folderLastErrorCode: "",
    };
  }

  return {
    connected: connection.connectionStatus === "connected",
    connectionStatus: connection.connectionStatus || "disconnected",
    driveRootFolderId: connection.driveRootFolderId || "",
    lectureLibraryFolderId: connection.lectureLibraryFolderId || "",
    folderProvisioningStatus:
      connection.folderProvisioningStatus || "not_started",
    foldersProvisionedAt: connection.foldersProvisionedAt || null,
    lastFolderCheckAt: connection.lastFolderCheckAt || null,
    folderLastErrorCode: connection.folderLastErrorCode || "",
  };
};

/**
 * Verifies the institute has an active Google Drive connection, provisioned
 * folders, and valid EMS appProperties ownership markers on both root and
 * Lecture Library folders before any file read/search operation runs.
 */
export const getAuthorizedLectureLibraryContext = async ({
  instituteId,
  connectionModel = GoogleDriveConnection,
  tokenService = getGoogleDriveAccessToken,
  getFileMetadata = getDriveFileMetadata,
  useCache = null,
} = {}) => {
  if (!instituteId) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INSTITUTE_REQUIRED",
      "A valid institute context is required.",
      400
    );
  }

  const connection = await connectionModel
    .findOne({ instituteId })
    .select(
      "connectionStatus driveRootFolderId lectureLibraryFolderId folderProvisioningStatus"
    )
    .lean();

  if (!connection) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_NOT_CONNECTED",
      "No Google Drive account is connected for this institute.",
      404
    );
  }

  if (connection.connectionStatus === "reconnect_required") {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_RECONNECT_REQUIRED",
      "Google Drive authorization has expired or been revoked. Please reconnect.",
      409
    );
  }

  if (connection.connectionStatus !== "connected") {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_NOT_CONNECTED",
      "Google Drive is not currently connected for this institute.",
      409
    );
  }

  if (
    connection.folderProvisioningStatus !== "ready" ||
    !connection.driveRootFolderId ||
    !connection.lectureLibraryFolderId
  ) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_FOLDERS_NOT_READY",
      "Institute Lecture Library folders are not provisioned yet.",
      409
    );
  }

  const cachingEnabled =
    useCache === true ||
    (useCache === null &&
      connectionModel === GoogleDriveConnection &&
      tokenService === getGoogleDriveAccessToken &&
      getFileMetadata === getDriveFileMetadata);

  const tokenResult = await tokenService({ instituteId });
  const accessToken = tokenResult?.accessToken;

  if (typeof accessToken !== "string" || !accessToken.trim()) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_TOKEN_REFRESH_FAILED",
      "Unable to obtain a valid Google Drive access token.",
      502
    );
  }

  if (cachingEnabled) {
    const cachedFolder = getCachedFolderContext(
      instituteId,
      connection.driveRootFolderId,
      connection.lectureLibraryFolderId
    );
    if (cachedFolder) {
      return {
        accessToken,
        driveRootFolderId: connection.driveRootFolderId,
        lectureLibraryFolderId: connection.lectureLibraryFolderId,
      };
    }
  }

  // Verify root and Lecture Library folders in parallel to halve cold-start latency.
  const [rootCheck, libraryCheck] = await Promise.all([
    verifyStoredFolder({
      instituteId,
      folderId: connection.driveRootFolderId,
      role: EMS_ROOT_FOLDER_ROLE,
      accessToken,
      getFileMetadata,
    }),
    verifyStoredFolder({
      instituteId,
      folderId: connection.lectureLibraryFolderId,
      role: EMS_LECTURE_LIBRARY_ROLE,
      expectedParentId: connection.driveRootFolderId,
      accessToken,
      getFileMetadata,
    }),
  ]);

  if (!rootCheck.valid) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_FOLDER_VERIFICATION_FAILED",
      "The EMS root folder could not be verified for this institute.",
      409
    );
  }

  if (!libraryCheck.valid) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_FOLDER_VERIFICATION_FAILED",
      "The institute Lecture Library folder could not be verified.",
      409
    );
  }

  const verifiedContext = {
    driveRootFolderId: connection.driveRootFolderId,
    lectureLibraryFolderId: connection.lectureLibraryFolderId,
  };

  if (cachingEnabled) {
    setCachedFolderContext(
      instituteId,
      connection.driveRootFolderId,
      connection.lectureLibraryFolderId,
      verifiedContext
    );
  }

  return {
    accessToken,
    ...verifiedContext,
  };
};

const filterAndSanitizeLibraryFiles = (files, expectedFolderId) =>
  (Array.isArray(files) ? files : [])
    .filter(
      (file) =>
        file &&
        file.trashed !== true &&
        Array.isArray(file.parents) &&
        file.parents.includes(expectedFolderId) &&
        file.mimeType !== DRIVE_FOLDER_MIME_TYPE
    )
    .map((file) => sanitizeDriveFileMetadata(file, { includeLinks: true }))
    .filter(Boolean);

/**
 * Lists non-trashed files strictly inside the institute's verified
 * EMS-managed Lecture Library folder.
 */
export const listLectureLibraryFiles = async ({
  instituteId,
  pageSize,
  pageToken,
  connectionModel = GoogleDriveConnection,
  tokenService = getGoogleDriveAccessToken,
  getFileMetadata = getDriveFileMetadata,
  listFiles = listFilesInFolder,
} = {}) => {
  const safePageSize = validatePageSize(pageSize);
  const safePageToken = validatePageToken(pageToken);

  const context = await getAuthorizedLectureLibraryContext({
    instituteId,
    connectionModel,
    tokenService,
    getFileMetadata,
  });

  const result = await listFiles({
    instituteId,
    folderId: context.lectureLibraryFolderId,
    pageSize: safePageSize,
    pageToken: safePageToken,
    excludeFolders: true,
    fields: `nextPageToken,files(${SAFE_LIBRARY_FILE_FIELDS})`,
    accessToken: context.accessToken,
  });

  return {
    folderId: context.lectureLibraryFolderId,
    files: filterAndSanitizeLibraryFiles(
      result?.files,
      context.lectureLibraryFolderId
    ),
    nextPageToken:
      typeof result?.nextPageToken === "string" ? result.nextPageToken : "",
  };
};

/**
 * Searches non-trashed files by name strictly inside the institute's
 * verified EMS-managed Lecture Library folder.
 */
export const searchLectureLibraryFiles = async ({
  instituteId,
  query,
  pageSize,
  pageToken,
  connectionModel = GoogleDriveConnection,
  tokenService = getGoogleDriveAccessToken,
  getFileMetadata = getDriveFileMetadata,
  listFiles = listFilesInFolder,
} = {}) => {
  const safeQuery = validateSearchQuery(query);
  const safePageSize = validatePageSize(pageSize);
  const safePageToken = validatePageToken(pageToken);

  const context = await getAuthorizedLectureLibraryContext({
    instituteId,
    connectionModel,
    tokenService,
    getFileMetadata,
  });

  const result = await listFiles({
    instituteId,
    folderId: context.lectureLibraryFolderId,
    pageSize: safePageSize,
    pageToken: safePageToken,
    nameContains: safeQuery,
    excludeFolders: true,
    fields: `nextPageToken,files(${SAFE_LIBRARY_FILE_FIELDS})`,
    accessToken: context.accessToken,
  });

  return {
    query: safeQuery,
    folderId: context.lectureLibraryFolderId,
    files: filterAndSanitizeLibraryFiles(
      result?.files,
      context.lectureLibraryFolderId
    ),
    nextPageToken:
      typeof result?.nextPageToken === "string" ? result.nextPageToken : "",
  };
};

/**
 * Retrieves safe metadata for a single non-trashed file confirmed to belong
 * directly to the institute's verified EMS-managed Lecture Library folder.
 */
export const getLectureLibraryFileDetails = async ({
  instituteId,
  fileId,
  connectionModel = GoogleDriveConnection,
  tokenService = getGoogleDriveAccessToken,
  getFileMetadata = getDriveFileMetadata,
} = {}) => {
  const safeFileId = validateDriveId(fileId, "Drive file ID");

  const context = await getAuthorizedLectureLibraryContext({
    instituteId,
    connectionModel,
    tokenService,
    getFileMetadata,
  });

  const file = await getFileMetadata({
    instituteId,
    fileId: safeFileId,
    fields: "id,name,mimeType,parents,trashed,size,createdTime,modifiedTime",
    accessToken: context.accessToken,
  });

  if (!file || file.trashed === true) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_FILE_NOT_FOUND",
      "The requested file was not found in this institute's Lecture Library.",
      404
    );
  }

  const parents = Array.isArray(file.parents) ? file.parents : [];
  if (!parents.includes(context.lectureLibraryFolderId)) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_FILE_FORBIDDEN",
      "This file does not belong to this institute's Lecture Library.",
      403
    );
  }

  return sanitizeDriveFileMetadata(file, { includeLinks: false });
};
