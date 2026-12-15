import { v2 as cloudinary } from "cloudinary";
import { randomUUID } from "crypto";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const MAX_ALERT_NOTICE_IMAGE_SIZE = 8 * 1024 * 1024;
export const ALLOWED_ALERT_NOTICE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
];

let storageClientOverride = null;

const createStorageError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

export const normalizeAlertNoticeMimeType = (mimetype) => {
  const normalized = String(mimetype || "")
    .trim()
    .toLowerCase();

  if (normalized === "image/jpg") {
    return "image/jpeg";
  }

  return normalized;
};

export const detectImageTypeFromBuffer = (buffer) => {
  if (!Buffer.isBuffer(buffer)) {
    return null;
  }

  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }

  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return "image/jpeg";
  }

  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }

  return null;
};

export const validateAlertNoticeImage = ({ buffer, mimetype } = {}) => {
  const normalizedMime = normalizeAlertNoticeMimeType(mimetype);

  if (!ALLOWED_ALERT_NOTICE_MIME_TYPES.includes(normalizedMime)) {
    throw createStorageError(
      400,
      "Only JPG, PNG and WEBP images are allowed."
    );
  }

  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw createStorageError(400, "Please upload a valid notice image.");
  }

  if (buffer.length > MAX_ALERT_NOTICE_IMAGE_SIZE) {
    throw createStorageError(413, "Image size must not exceed 8 MB.");
  }

  const detectedMime = detectImageTypeFromBuffer(buffer);
  if (detectedMime !== normalizedMime) {
    throw createStorageError(
      400,
      "Uploaded file content does not match a valid JPG, PNG, or WEBP image."
    );
  }

  return {
    buffer,
    mimetype: normalizedMime,
  };
};

export const getCloudinaryCredentials = () => {
  const cloudName = String(process.env.CLOUDINARY_CLOUD_NAME || "").trim();
  const apiKey = String(process.env.CLOUDINARY_API_KEY || "").trim();
  const apiSecret = String(process.env.CLOUDINARY_API_SECRET || "").trim();

  if (cloudName && apiKey && apiSecret) {
    return {
      cloudName,
      apiKey,
      apiSecret,
    };
  }

  const cloudinaryUrl = String(process.env.CLOUDINARY_URL || "").trim();
  if (cloudinaryUrl) {
    try {
      const parsed = new URL(cloudinaryUrl);
      if (
        parsed.protocol === "cloudinary:" &&
        parsed.hostname &&
        parsed.username &&
        parsed.password
      ) {
        return {
          cloudName: decodeURIComponent(parsed.hostname),
          apiKey: decodeURIComponent(parsed.username),
          apiSecret: decodeURIComponent(parsed.password),
        };
      }
    } catch {
      return null;
    }
  }

  return null;
};

export const isCloudinaryConfigured = () => Boolean(getCloudinaryCredentials());

const resolveStorageClient = () => {
  if (storageClientOverride) {
    return storageClientOverride;
  }

  const credentials = getCloudinaryCredentials();
  if (!credentials) {
    return null;
  }

  cloudinary.config({
    cloud_name: credentials.cloudName,
    api_key: credentials.apiKey,
    api_secret: credentials.apiSecret,
    secure: true,
  });

  return {
    uploadBuffer: ({ buffer, folder, publicId }) =>
      new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          {
            folder,
            public_id: publicId,
            resource_type: "image",
            overwrite: false,
            unique_filename: false,
          },
          (error, result) => {
            if (error) {
              return reject(error);
            }
            return resolve(result);
          }
        );

        stream.end(buffer);
      }),
    destroyPublicId: (publicId) =>
      cloudinary.uploader.destroy(publicId, {
        resource_type: "image",
        invalidate: true,
      }),
  };
};

// Testing hook for injecting a mock storage client without live credentials.
export const setAlertNoticeStorageClient = (client) => {
  storageClientOverride = client || null;
};

export const resetAlertNoticeStorageClient = () => {
  storageClientOverride = null;
};

const getBaseFolder = () => {
  const rawFolder = String(
    process.env.CLOUDINARY_ALERT_NOTICE_FOLDER || "ems/alert-notices"
  ).trim();

  return rawFolder.replace(/^\/+|\/+$/g, "") || "ems/alert-notices";
};

const buildUploadFolder = (instituteId) => {
  const baseFolder = getBaseFolder();
  const safeInstitute = String(instituteId || "shared")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "");

  return safeInstitute ? `${baseFolder}/${safeInstitute}` : baseFolder;
};

export const uploadAlertNoticeImage = async ({
  buffer,
  mimetype,
  instituteId,
} = {}) => {
  const validated = validateAlertNoticeImage({ buffer, mimetype });
  const client = resolveStorageClient();

  if (!client) {
    throw createStorageError(
      503,
      "Cloud image storage is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET."
    );
  }

  const folder = buildUploadFolder(instituteId);
  const publicId = `alert-${randomUUID()}`;
  const result = await client.uploadBuffer({
    buffer: validated.buffer,
    mimetype: validated.mimetype,
    folder,
    publicId,
  });

  const secureUrl = String(result?.secure_url || "").trim();
  const storedPublicId = String(result?.public_id || "").trim();

  if (!secureUrl.startsWith("https://") || !storedPublicId) {
    throw createStorageError(
      502,
      "Cloud image upload returned an incomplete response."
    );
  }

  return {
    secureUrl,
    publicId: storedPublicId,
    storageProvider: "cloudinary",
  };
};

const deleteLegacyLocalImageFile = async (imagePath) => {
  if (
    typeof imagePath !== "string" ||
    !imagePath.startsWith("/uploads/alert-notices/")
  ) {
    return false;
  }

  const filename = path.basename(imagePath);
  if (!filename || filename === "." || filename === "..") {
    return false;
  }

  const candidatePaths = [
    path.join(process.cwd(), "uploads", "alert-notices", filename),
    path.resolve(__dirname, "../../uploads/alert-notices", filename),
  ];

  const uniquePaths = [...new Set(candidatePaths)];
  let deletedAny = false;

  for (const filePath of uniquePaths) {
    try {
      await fs.unlink(filePath);
      deletedAny = true;
    } catch (error) {
      if (error.code !== "ENOENT") {
        console.error("Legacy alert image cleanup failed:", error);
      }
    }
  }

  return deletedAny;
};

export const deleteAlertNoticeImage = async ({ image, imagePublicId } = {}) => {
  if (imagePublicId) {
    const client = resolveStorageClient();
    if (!client) {
      console.error(
        "Skipping cloud image deletion because Cloudinary is not configured:",
        imagePublicId
      );
      return { deleted: false, provider: "cloudinary" };
    }

    try {
      const result = await client.destroyPublicId(imagePublicId);
      const status = String(result?.result || "").toLowerCase();

      if (status && status !== "ok" && status !== "not found") {
        console.error(
          "Unexpected Cloudinary image deletion response:",
          imagePublicId,
          result
        );
      }

      return {
        deleted: status === "ok" || status === "not found",
        provider: "cloudinary",
      };
    } catch (error) {
      console.error("Cloudinary image deletion failed:", error);
      return { deleted: false, provider: "cloudinary" };
    }
  }

  if (typeof image === "string" && image.startsWith("/uploads/alert-notices/")) {
    const deleted = await deleteLegacyLocalImageFile(image);
    return { deleted, provider: "local" };
  }

  return { deleted: false, provider: null };
};
