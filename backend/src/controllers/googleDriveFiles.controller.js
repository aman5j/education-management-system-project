import {
  ensureInstituteLectureFolders,
  getInstituteFolderStatus,
  getLectureLibraryFileDetails,
  listLectureLibraryFiles,
  searchLectureLibraryFiles,
} from "../services/googleDrive/googleDriveFolder.service.js";
import {
  getPickerSessionConfig,
  importSelectedGoogleDriveVideo,
} from "../services/googleDrive/googleDriveImport.service.js";
import {
  assertNoClientFolderOverride,
  assertNoClientUploadOverrides,
} from "../services/googleDrive/googleDriveFileValidation.service.js";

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

// POST /api/google-drive/picker/token
export const getGoogleDrivePickerToken = async (req, res, next) => {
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

    assertNoClientUploadOverrides(req.body, req.query);

    const pickerSession = await getPickerSessionConfig({ instituteId });

    res.set("Cache-Control", "no-store");
    res.set("Referrer-Policy", "no-referrer");

    return res.status(200).json({
      success: true,
      data: pickerSession,
    });
  } catch (error) {
    return handleGoogleDriveError(error, res, next);
  }
};

// POST /api/google-drive/files/import
export const importGoogleDriveFile = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    const userId = req.user?._id;

    if (!instituteId || !userId) {
      return sendError(
        res,
        400,
        "A valid institute administrator session is required.",
        "GOOGLE_DRIVE_SESSION_REQUIRED"
      );
    }

    assertNoClientUploadOverrides(req.body, req.query);

    if (
      req.body?.mimeType !== undefined ||
      req.body?.sizeBytes !== undefined ||
      req.body?.size !== undefined ||
      req.body?.fileName !== undefined
    ) {
      return sendError(
        res,
        400,
        "Only fileId is accepted when importing a Google Drive video.",
        "GOOGLE_DRIVE_OVERRIDE_NOT_ALLOWED"
      );
    }

    const result = await importSelectedGoogleDriveVideo({
      instituteId,
      userId,
      fileId: req.body?.fileId,
    });

    return res.status(result.importMode === "copied" ? 201 : 200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return handleGoogleDriveError(error, res, next);
  }
};
