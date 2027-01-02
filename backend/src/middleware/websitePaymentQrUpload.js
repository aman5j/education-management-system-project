
import multer from "multer";

const allowedTypes = new Set([
  "image/png",
  "image/jpeg",
]);

const upload = multer({
  storage: multer.memoryStorage(),

  limits: {
    fileSize: 2 * 1024 * 1024,
    files: 1,
  },

  fileFilter: (_req, file, callback) => {
    if (!allowedTypes.has(file.mimetype)) {
      const error = new Error(
        "Only PNG and JPEG QR code images are allowed."
      );

      error.statusCode = 400;
      return callback(error);
    }

    callback(null, true);
  },
});

const uploadQrCode = upload.single("qrCode");

const websitePaymentQrUpload = (req, res, next) => {
  uploadQrCode(req, res, (error) => {
    if (error) {
      error.statusCode = 400;
      return next(error);
    }

    next();
  });
};

export default websitePaymentQrUpload;
