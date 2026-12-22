import {
  enqueueLectureTranscodeJob,
  getLectureTranscodeStatus,
} from "../services/hls/hlsJob.service.js";

const sendError = (res, status, message, code) =>
  res.status(status).json({
    success: false,
    message,
    ...(code ? { code } : {}),
  });

const handleTranscodeError = (error, res, next) => {
  if (error?.name === "LectureError" || error?.name === "HlsError") {
    return sendError(res, error.statusCode || 400, error.message, error.code);
  }
  return next(error);
};

// GET /api/lectures/:id/transcode
export const getLectureTranscodeStatusHandler = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    if (!instituteId || !req.user?._id) {
      return sendError(
        res,
        400,
        "A valid authenticated institute session is required.",
        "LECTURE_SESSION_REQUIRED"
      );
    }

    const result = await getLectureTranscodeStatus({
      instituteId,
      lectureId: req.params?.id,
      user: req.user,
    });

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return handleTranscodeError(error, res, next);
  }
};

// POST /api/lectures/:id/transcode
export const enqueueLectureTranscodeHandler = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    if (!instituteId || !req.user?._id) {
      return sendError(
        res,
        400,
        "A valid authenticated institute session is required.",
        "LECTURE_SESSION_REQUIRED"
      );
    }

    const result = await enqueueLectureTranscodeJob({
      instituteId,
      lectureId: req.params?.id,
      user: req.user,
    });

    return res.status(result.alreadyQueued ? 200 : 202).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return handleTranscodeError(error, res, next);
  }
};
