import multer from "multer";

import {
  MAX_ALERT_NOTICE_IMAGE_SIZE,
  normalizeAlertNoticeMimeType,
  ALLOWED_ALERT_NOTICE_MIME_TYPES,
} from "../services/alertNoticeStorage.service.js";

const fileFilter = (req, file, cb) => {
  const normalizedMime = normalizeAlertNoticeMimeType(file.mimetype);

  if (!ALLOWED_ALERT_NOTICE_MIME_TYPES.includes(normalizedMime)) {
    const error = new Error("Only JPG, PNG and WEBP images are allowed.");
    error.statusCode = 400;
    return cb(error);
  }

  return cb(null, true);
};

const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter,
  limits: {
    fileSize: MAX_ALERT_NOTICE_IMAGE_SIZE,
    files: 1,
  },
});

const alertNoticeUpload = {
  single: (fieldName = "noticeImage") => (req, res, next) => {
    upload.single(fieldName)(req, res, (error) => {
      if (!error) {
        return next();
      }

      if (error instanceof multer.MulterError) {
        if (error.code === "LIMIT_FILE_SIZE") {
          return res.status(413).json({
            success: false,
            message: "Image size must not exceed 8 MB.",
          });
        }

        return res.status(400).json({
          success: false,
          message: error.message || "Invalid notice image upload.",
        });
      }

      return res.status(error.statusCode || 400).json({
        success: false,
        message: error.message || "Unable to process notice image upload.",
      });
    });
  },
};

export default alertNoticeUpload;
