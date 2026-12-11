import multer from "multer";
import { MAX_DOCUMENT_ISSUANCE_PDF_SIZE } from "../models/DocumentIssuanceArtifact.js";

const upload = multer({
  storage: multer.memoryStorage(),

  limits: {
    fileSize: MAX_DOCUMENT_ISSUANCE_PDF_SIZE,
    files: 1,
    fields: 5,
    parts: 6,
  },

  fileFilter: (req, file, callback) => {
    if (file.mimetype !== "application/pdf") {
      const error = new Error("Only PDF document files are allowed.");
      error.statusCode = 400;
      return callback(error);
    }

    return callback(null, true);
  },
});

export const uploadDocumentIssuancePdf = (req, res, next) => {
  upload.single("pdf")(req, res, (error) => {
    if (!error) {
      return next();
    }

    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({
          success: false,
          message: "Document PDF cannot exceed 10 MB.",
        });
      }

      return res.status(400).json({
        success: false,
        message: error.message || "Invalid PDF upload.",
      });
    }

    return res.status(error.statusCode || 400).json({
      success: false,
      message: error.message || "Unable to process document PDF upload.",
    });
  });
};
