
import multer from "multer";

import {
  MAX_ACADEMIC_CALENDAR_PDF_SIZE,
} from "../models/WebsiteAcademicCalendar.js";

const upload = multer({
  storage: multer.memoryStorage(),

  limits: {
    fileSize: MAX_ACADEMIC_CALENDAR_PDF_SIZE,
    files: 1,
    fields: 1,
    parts: 2,
  },

  fileFilter: (_req, file, callback) => {
    if (file.mimetype !== "application/pdf") {
      const error = new Error(
        "Only PDF academic calendar files are allowed."
      );

      error.statusCode = 400;
      return callback(error);
    }

    callback(null, true);
  },
});

const uploadSinglePdf = upload.single("pdf");

const websiteAcademicCalendarUpload = (
  req,
  res,
  next
) => {
  uploadSinglePdf(req, res, (error) => {
    if (!error) {
      return next();
    }

    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({
          success: false,
          message: "Academic Calendar PDF cannot exceed 10 MB.",
        });
      }

      return res.status(400).json({
        success: false,
        message: error.message || "Invalid PDF upload.",
      });
    }

    return res.status(error.statusCode || 400).json({
      success: false,
      message:
        error.message ||
        "Unable to process academic calendar PDF.",
    });
  });
};

export default websiteAcademicCalendarUpload;
