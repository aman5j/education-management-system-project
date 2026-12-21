import { createGoogleDriveError } from "./googleDriveToken.service.js";

export const SUPPORTED_LECTURE_VIDEO_MIME_TYPES = Object.freeze([
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-msvideo",
  "video/x-matroska",
]);

const SUPPORTED_LECTURE_VIDEO_MIME_SET = new Set(
  SUPPORTED_LECTURE_VIDEO_MIME_TYPES
);

const GOOGLE_FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";

const SAFE_GOOGLE_LINK_HOSTS = new Set([
  "drive.google.com",
  "docs.google.com",
]);

const MAX_LIST_PAGE_SIZE = 50;
const DEFAULT_LIST_PAGE_SIZE = 25;
const MAX_PAGE_TOKEN_LENGTH = 512;
const MAX_SEARCH_QUERY_LENGTH = 100;

const hasControlChars = (value) => {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
};

export const normalizeMimeType = (mimeType) => {
  if (typeof mimeType !== "string") {
    return "";
  }

  // Strip optional parameters (e.g. '; codecs="avc1..."') before matching.
  return mimeType.split(";")[0].trim().toLowerCase();
};

/**
 * Validates lecture video format strictly by MIME type, never by file extension.
 */
export const isSupportedLectureVideoMimeType = (mimeType) => {
  const normalized = normalizeMimeType(mimeType);
  return SUPPORTED_LECTURE_VIDEO_MIME_SET.has(normalized);
};

export const getDriveFileMediaCategory = (mimeType) => {
  const normalized = normalizeMimeType(mimeType);

  if (normalized === GOOGLE_FOLDER_MIME_TYPE) {
    return "folder";
  }

  if (SUPPORTED_LECTURE_VIDEO_MIME_SET.has(normalized)) {
    return "video";
  }

  return "unsupported";
};

export const isSafeGoogleUrl = (value) => {
  if (typeof value !== "string" || !value.trim()) {
    return false;
  }

  let parsed;

  try {
    parsed = new URL(value.trim());
  } catch {
    return false;
  }

  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password
  ) {
    return false;
  }

  const hostname = parsed.hostname.toLowerCase();

  return (
    SAFE_GOOGLE_LINK_HOSTS.has(hostname) ||
    hostname.endsWith(".googleusercontent.com")
  );
};

const normalizeFileSize = (value) => {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  const parsed = Number(value);

  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }

  return Math.floor(parsed);
};

/**
 * Returns only safe, allowlisted Google Drive file metadata.
 * Never includes download links (webContentLink), tokens, or raw API fields.
 */
export const sanitizeDriveFileMetadata = (
  file,
  { includeLinks = false } = {}
) => {
  if (!file || typeof file !== "object") {
    return null;
  }

  const mimeType = typeof file.mimeType === "string" ? file.mimeType : "";
  const isSupportedVideo = isSupportedLectureVideoMimeType(mimeType);
  const mediaCategory = getDriveFileMediaCategory(mimeType);

  const sanitized = {
    id: typeof file.id === "string" ? file.id : "",
    name: typeof file.name === "string" ? file.name : "",
    mimeType,
    size: normalizeFileSize(file.size),
    createdTime: typeof file.createdTime === "string" ? file.createdTime : null,
    modifiedTime:
      typeof file.modifiedTime === "string" ? file.modifiedTime : null,
    isSupportedVideo,
    mediaCategory,
  };

  if (includeLinks) {
    if (isSafeGoogleUrl(file.webViewLink)) {
      sanitized.webViewLink = file.webViewLink.trim();
    }

    if (isSafeGoogleUrl(file.thumbnailLink)) {
      sanitized.thumbnailLink = file.thumbnailLink.trim();
    }
  }

  return sanitized;
};

export const validatePageSize = (
  rawValue,
  { defaultSize = DEFAULT_LIST_PAGE_SIZE, maxSize = MAX_LIST_PAGE_SIZE } = {}
) => {
  if (rawValue === undefined || rawValue === null || rawValue === "") {
    return defaultSize;
  }

  const text = String(rawValue).trim();

  if (!/^\d+$/.test(text)) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INVALID_PAGE_SIZE",
      `pageSize must be a positive integer between 1 and ${maxSize}.`,
      400
    );
  }

  const parsed = Number(text);

  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maxSize) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INVALID_PAGE_SIZE",
      `pageSize must be a positive integer between 1 and ${maxSize}.`,
      400
    );
  }

  return parsed;
};

export const validatePageToken = (rawValue) => {
  if (rawValue === undefined || rawValue === null || rawValue === "") {
    return "";
  }

  if (typeof rawValue !== "string") {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INVALID_PAGE_TOKEN",
      "Invalid pageToken parameter.",
      400
    );
  }

  const trimmed = rawValue.trim();

  if (trimmed.length > MAX_PAGE_TOKEN_LENGTH || hasControlChars(trimmed)) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INVALID_PAGE_TOKEN",
      "Invalid pageToken parameter.",
      400
    );
  }

  return trimmed;
};

export const validateSearchQuery = (
  rawValue,
  { maxLength = MAX_SEARCH_QUERY_LENGTH } = {}
) => {
  if (typeof rawValue !== "string") {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INVALID_SEARCH_QUERY",
      "A non-empty search query (q) is required.",
      400
    );
  }

  const trimmed = rawValue.trim();

  if (!trimmed) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INVALID_SEARCH_QUERY",
      "A non-empty search query (q) is required.",
      400
    );
  }

  if (trimmed.length > maxLength) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INVALID_SEARCH_QUERY",
      `Search query cannot exceed ${maxLength} characters.`,
      400
    );
  }

  if (hasControlChars(trimmed)) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INVALID_SEARCH_QUERY",
      "Search query contains unsupported characters.",
      400
    );
  }

  return trimmed;
};

export const assertNoClientFolderOverride = (query = {}) => {
  const disallowedParams = [
    "folderId",
    "parentId",
    "driveRootFolderId",
    "lectureLibraryFolderId",
  ];

  for (const param of disallowedParams) {
    if (query?.[param] !== undefined) {
      throw createGoogleDriveError(
        "GOOGLE_DRIVE_FOLDER_ID_NOT_ALLOWED",
        "Custom folder IDs are not permitted. Files are scoped to this institute's Lecture Library.",
        400
      );
    }
  }
};
