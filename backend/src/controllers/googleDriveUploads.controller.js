import {
  completeLectureVideoUpload,
  getLectureVideoUploadStatus,
  initiateLectureVideoUpload,
} from "../services/googleDrive/googleDriveUpload.service.js";
import {
  assertNoClientUploadOverrides,
  getMaxUploadSizeBytes,
  SUPPORTED_LECTURE_VIDEO_MIME_TYPES,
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

// GET /api/google-drive/uploads/config
export const getUploadConfig = async (req, res, next) => {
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

    const maxUploadSizeBytes = getMaxUploadSizeBytes();

    return res.status(200).json({
      success: true,
      data: {
        maxUploadSizeBytes,
        supportedMimeTypes: [...SUPPORTED_LECTURE_VIDEO_MIME_TYPES],
      },
    });
  } catch (error) {
    return handleGoogleDriveError(error, res, next);
  }
};

// POST /api/google-drive/uploads/session
export const createUploadSession = async (req, res, next) => {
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

    const session = await initiateLectureVideoUpload({
      instituteId,
      userId,
      fileName: req.body?.fileName,
      mimeType: req.body?.mimeType,
      sizeBytes: req.body?.sizeBytes,
      origin: req.get?.("origin") || "",
    });

    res.set("Cache-Control", "no-store");
    res.set("Referrer-Policy", "no-referrer");

    return res.status(201).json({
      success: true,
      data: session,
    });
  } catch (error) {
    return handleGoogleDriveError(error, res, next);
  }
};

// POST /api/google-drive/uploads/:uploadId/complete
export const completeUpload = async (req, res, next) => {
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

    const result = await completeLectureVideoUpload({
      instituteId,
      userId,
      uploadId: req.params?.uploadId,
      driveFileId: req.body?.driveFileId,
      isAdmin: req.user?.role === "admin",
    });

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return handleGoogleDriveError(error, res, next);
  }
};

// GET /api/google-drive/uploads/:uploadId
export const getUploadStatus = async (req, res, next) => {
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

    assertNoClientUploadOverrides({}, req.query);

    const status = await getLectureVideoUploadStatus({
      instituteId,
      userId,
      uploadId: req.params?.uploadId,
      isAdmin: req.user?.role === "admin",
    });

    res.set("Cache-Control", "no-store");

    return res.status(200).json({
      success: true,
      data: status,
    });
  } catch (error) {
    return handleGoogleDriveError(error, res, next);
  }
};
