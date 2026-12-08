
import multer from "multer";

const MAX_PDF_SIZE = 25 * 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),

  limits: {
    fileSize: MAX_PDF_SIZE,
    files: 1,
    fields: 2,
    parts: 3,
  },

  fileFilter: (req, file, callback) => {
    if (file.mimetype !== "application/pdf") {
      const error = new Error("Only PDF certificate files are allowed.");
      error.statusCode = 400;
      return callback(error);
    }

    callback(null, true);
  },
});

export const uploadCertificatePdfFile = (req, res, next) => {
  upload.single("pdf")(req, res, (error) => {
    if (!error) {
      return next();
    }

    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({
          success: false,
          message: "Certificate PDF cannot exceed 25 MB.",
        });
      }

      return res.status(400).json({
        success: false,
        message: error.message || "Invalid PDF upload.",
      });
    }

    return res.status(error.statusCode || 400).json({
      success: false,
      message: error.message || "Unable to process certificate PDF upload.",
    });
  });
};
