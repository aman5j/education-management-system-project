import {
  ensureInstituteLectureFolders,
  getInstituteFolderStatus,
  getLectureLibraryFileDetails,
  listLectureLibraryFiles,
  searchLectureLibraryFiles,
} from "../services/googleDrive/googleDriveFolder.service.js";
import { assertNoClientFolderOverride } from "../services/googleDrive/googleDriveFileValidation.service.js";

const sendError = (res, status, message, code) =>
  res.status(status).json({
    success: false,
    message,
    ...(code ? { code } : {}),
  });

const handleGoogleDriveError = (error, res, next) => {
  if (error?.name === "GoogleDriveError") {
    return sendError(
      res,
      error.statusCode || 500,
      error.message,
      error.code
    );
  }

  return next(error);
};

// POST /api/google-drive/folders/ensure
export const ensureGoogleDriveFolders = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;

    if (!instituteId) {
      return sendError(
        res,
        400,
        "A valid institute context is required.",
        "GOOGLE_DRIVE_INSTITUTE_REQUIRED"
      );
    }

    const result = await ensureInstituteLectureFolders({ instituteId });

    return res.status(200).json({
      success: true,
      data: {
        driveRootFolderId: result.driveRootFolderId,
        lectureLibraryFolderId: result.lectureLibraryFolderId,
        folderProvisioningStatus: result.folderProvisioningStatus,
        foldersProvisionedAt: result.foldersProvisionedAt,
        lastFolderCheckAt: result.lastFolderCheckAt,
        createdRoot: Boolean(result.createdRoot),
        createdLectureLibrary: Boolean(result.createdLectureLibrary),
      },
    });
  } catch (error) {
    return handleGoogleDriveError(error, res, next);
  }
};

// GET /api/google-drive/folders/status
export const getGoogleDriveFoldersStatus = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;

    if (!instituteId) {
      return sendError(
        res,
        400,
        "A valid institute context is required.",
        "GOOGLE_DRIVE_INSTITUTE_REQUIRED"
      );
    }

    const status = await getInstituteFolderStatus({ instituteId });

    return res.status(200).json({
      success: true,
      data: {
        connected: Boolean(status.connected),
        connectionStatus: status.connectionStatus,
        driveRootFolderId: status.driveRootFolderId,
        lectureLibraryFolderId: status.lectureLibraryFolderId,
        folderProvisioningStatus: status.folderProvisioningStatus,
        foldersProvisionedAt: status.foldersProvisionedAt,
        lastFolderCheckAt: status.lastFolderCheckAt,
        folderLastErrorCode: status.folderLastErrorCode,
      },
    });
  } catch (error) {
    return handleGoogleDriveError(error, res, next);
  }
};

// GET /api/google-drive/files
export const listGoogleDriveFiles = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;

    if (!instituteId) {
      return sendError(
        res,
        400,
        "A valid institute context is required.",
        "GOOGLE_DRIVE_INSTITUTE_REQUIRED"
      );
    }

    assertNoClientFolderOverride(req.query);

    const result = await listLectureLibraryFiles({
      instituteId,
      pageSize: req.query?.pageSize,
      pageToken: req.query?.pageToken,
    });

    return res.status(200).json({
      success: true,
      data: {
        folderId: result.folderId,
        files: result.files,
        nextPageToken: result.nextPageToken,
      },
    });
  } catch (error) {
    return handleGoogleDriveError(error, res, next);
  }
};

// GET /api/google-drive/files/search?q=...
export const searchGoogleDriveFiles = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;

    if (!instituteId) {
      return sendError(
        res,
        400,
        "A valid institute context is required.",
        "GOOGLE_DRIVE_INSTITUTE_REQUIRED"
      );
    }

    assertNoClientFolderOverride(req.query);

    const result = await searchLectureLibraryFiles({
      instituteId,
      query: req.query?.q,
      pageSize: req.query?.pageSize,
      pageToken: req.query?.pageToken,
    });

    return res.status(200).json({
      success: true,
      data: {
        query: result.query,
        folderId: result.folderId,
        files: result.files,
        nextPageToken: result.nextPageToken,
      },
    });
  } catch (error) {
    return handleGoogleDriveError(error, res, next);
  }
};

// GET /api/google-drive/files/:fileId
export const getGoogleDriveFileDetails = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;

    if (!instituteId) {
      return sendError(
        res,
        400,
        "A valid institute context is required.",
        "GOOGLE_DRIVE_INSTITUTE_REQUIRED"
      );
    }

    assertNoClientFolderOverride(req.query);

    const file = await getLectureLibraryFileDetails({
      instituteId,
      fileId: req.params?.fileId,
    });

    return res.status(200).json({
      success: true,
      data: { file },
    });
  } catch (error) {
    return handleGoogleDriveError(error, res, next);
  }
};
