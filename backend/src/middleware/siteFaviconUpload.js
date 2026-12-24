
import multer from "multer";

const allowedTypes = new Set([
  "image/png",
  "image/x-icon",
  "image/vnd.microsoft.icon",
]);

const uploadSiteFavicon = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 1 * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, callback) => {
    if (!allowedTypes.has(file.mimetype)) {
      return callback(
        new Error("Only PNG and ICO favicon files are allowed.")
      );
    }

    callback(null, true);
  },
});

export default uploadSiteFavicon;
