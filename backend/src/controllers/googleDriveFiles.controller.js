import {
  ensureInstituteLectureFolders,
  getInstituteFolderStatus,
} from "../services/googleDrive/googleDriveFolder.service.js";

const sendError = (res, status, message, code) =>
  res.status(status).json({
    success: false,
    message,
    ...(code ? { code } : {}),
  });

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
    if (error?.name === "GoogleDriveError") {
      return sendError(
        res,
        error.statusCode || 500,
        error.message,
        error.code
      );
    }

    return next(error);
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
    if (error?.name === "GoogleDriveError") {
      return sendError(
        res,
        error.statusCode || 500,
        error.message,
        error.code
      );
    }

    return next(error);
  }
};
