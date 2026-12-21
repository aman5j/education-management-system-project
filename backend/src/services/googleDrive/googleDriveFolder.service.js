import GoogleDriveConnection from "../../models/GoogleDriveConnection.js";
import getInstituteModel from "../../models/Institute.js";
import { getPlatformConnection } from "../../config/platformDb.js";

import {
  createGoogleDriveError,
  getGoogleDriveAccessToken,
} from "./googleDriveToken.service.js";
import {
  DRIVE_FOLDER_MIME_TYPE,
  createDriveFolder,
  getDriveFileMetadata,
} from "./googleDrive.service.js";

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
