import multer from "multer";

import {
  MAX_ACADEMIC_CALENDAR_PDF_SIZE,
  ACADEMIC_CALENDAR_ALLOWED_TYPES,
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
    if (!ACADEMIC_CALENDAR_ALLOWED_TYPES.includes(file.mimetype)) {
      const error = new Error(
        "Only PDF, JPG, JPEG, PNG and WEBP files are allowed."
      );

      error.statusCode = 400;
      return callback(error);
    }

    callback(null, true);
  },
});

const uploadSingleFile = upload.single("pdf");

const websiteAcademicCalendarUpload = (req, res, next) => {
  uploadSingleFile(req, res, (error) => {
    if (!error) {
      return next();
    }

    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({
          success: false,
          message: "Academic Calendar file cannot exceed 10 MB.",
        });
      }

      return res.status(400).json({
        success: false,
        message: error.message || "Invalid file upload.",
      });
    }

    return res.status(error.statusCode || 400).json({
      success: false,
      message: error.message || "Unable to process Academic Calendar file.",
    });
  });
};

export default websiteAcademicCalendarUpload;