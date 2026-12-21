import {
  getLectureWiseReport,
  getStudentWiseReport,
} from "../services/lecture/lectureReport.service.js";

const sendError = (res, status, message, code) =>
  res.status(status).json({
    success: false,
    message,
    ...(code ? { code } : {}),
  });

const handleReportError = (error, res, next) => {
  if (error?.name === "LectureError") {
    return sendError(
      res,
      error.statusCode || 400,
      error.message,
      error.code
    );
  }
  return next(error);
};

// GET /api/lectures/reports/lectures
export const getLectureWiseReportHandler = async (req, res, next) => {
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

    const result = await getLectureWiseReport({
      instituteId,
      user: req.user,
      query: req.query,
    });

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return handleReportError(error, res, next);
  }
};

// GET /api/lectures/reports/students
export const getStudentWiseReportHandler = async (req, res, next) => {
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

    const result = await getStudentWiseReport({
      instituteId,
      user: req.user,
      query: req.query,
    });

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return handleReportError(error, res, next);
  }
};
