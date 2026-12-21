import {
  createGoogleDriveError,
  getGoogleDriveAccessToken,
} from "./googleDriveToken.service.js";

const DRIVE_API_BASE = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD_BASE = "https://www.googleapis.com/upload/drive/v3";
const DRIVE_REQUEST_TIMEOUT_MS = 15000;

export const DRIVE_FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";

const DRIVE_ID_PATTERN = /^[A-Za-z0-9_-]{3,256}$/;

const DEFAULT_FILE_FIELDS =
  "id,name,mimeType,parents,trashed,appProperties,size,createdTime,modifiedTime";
export const SAFE_LIBRARY_FILE_FIELDS =
  "id,name,mimeType,parents,trashed,size,createdTime,modifiedTime,webViewLink,thumbnailLink";
const DEFAULT_FOLDER_FIELDS =
  "id,name,mimeType,parents,trashed,appProperties";

export const validateDriveId = (fileId, label = "Drive file ID") => {
  if (typeof fileId !== "string" || !DRIVE_ID_PATTERN.test(fileId.trim())) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INVALID_FILE_ID",
      `Invalid ${label}.`,
      400
    );
  }

  return fileId.trim();
};

export const escapeDriveQueryValue = (value) =>
  String(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'");

const resolveAccessToken = async ({
  instituteId,
  accessToken,
  tokenService,
}) => {
  if (typeof accessToken === "string" && accessToken.trim()) {
    return accessToken.trim();
  }

  const tokenResult = await tokenService({ instituteId });

  if (
    typeof tokenResult?.accessToken !== "string" ||
    !tokenResult.accessToken.trim()
  ) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_TOKEN_REFRESH_FAILED",
      "Unable to obtain a valid Google Drive access token.",
      502
    );
  }

  return tokenResult.accessToken.trim();
};

const buildDriveResponseError = (status) => {
  if (status === 401) {
    return createGoogleDriveError(
      "GOOGLE_DRIVE_AUTH_FAILED",
      "Google Drive rejected the access token.",
      401
    );
  }

  if (status === 403) {
    return createGoogleDriveError(
      "GOOGLE_DRIVE_FILE_ACCESS_DENIED",
      "EMS does not have access to this Google Drive resource.",
      403
    );
  }

  if (status === 404) {
    return createGoogleDriveError(
      "GOOGLE_DRIVE_FILE_NOT_FOUND",
      "The requested Google Drive resource was not found.",
      404
    );
  }

  return createGoogleDriveError(
    "GOOGLE_DRIVE_API_ERROR",
    "Google Drive API request failed.",
    502
  );
};

const executeDriveJsonRequest = async ({
  url,
  method = "GET",
  accessToken,
  body,
  allowNotFound = false,
  fetchImpl = fetch,
}) => {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
  };

  if (body !== undefined) {
    headers["Content-Type"] = "application/json; charset=UTF-8";
  }

  let response;

  try {
    response = await fetchImpl(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(DRIVE_REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_NETWORK_ERROR",
      "Unable to reach Google Drive API.",
      502
    );
  }

  if (allowNotFound && response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw buildDriveResponseError(response.status);
  }

  const data = await response.json().catch(() => null);

  if (!data || typeof data !== "object") {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INVALID_RESPONSE",
      "Google Drive returned an invalid response.",
      502
    );
  }

  return data;
};

const sanitizeAppProperties = (appProperties = {}) => {
  if (!appProperties || typeof appProperties !== "object") {
    return {};
  }

  const sanitized = {};

  for (const [key, value] of Object.entries(appProperties)) {
    if (!key || value === undefined || value === null) continue;
    sanitized[String(key).trim()] = String(value);
  }

  return sanitized;
};

export const createDriveFolder = async ({
  instituteId,
  name,
  parentId = null,
  appProperties = {},
  accessToken = null,
  tokenService = getGoogleDriveAccessToken,
  fetchImpl = fetch,
}) => {
  const trimmedName = typeof name === "string" ? name.trim() : "";

  if (!trimmedName || trimmedName.length > 200) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INVALID_FOLDER_NAME",
      "A valid folder name is required.",
      400
    );
  }

  const body = {
    name: trimmedName,
    mimeType: DRIVE_FOLDER_MIME_TYPE,
    appProperties: sanitizeAppProperties(appProperties),
  };

  if (parentId) {
    body.parents = [validateDriveId(parentId, "parent folder ID")];
  }

  const token = await resolveAccessToken({
    instituteId,
    accessToken,
    tokenService,
  });

  const url = new URL(`${DRIVE_API_BASE}/files`);
  url.searchParams.set("fields", DEFAULT_FOLDER_FIELDS);

  const data = await executeDriveJsonRequest({
    url: url.toString(),
    method: "POST",
    accessToken: token,
    body,
    fetchImpl,
  });

  if (
    typeof data.id !== "string" ||
    !data.id.trim() ||
    data.mimeType !== DRIVE_FOLDER_MIME_TYPE
  ) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INVALID_RESPONSE",
      "Google Drive did not return a valid folder response.",
      502
    );
  }

  return {
    id: data.id,
    name: data.name || trimmedName,
    mimeType: data.mimeType,
    parents: Array.isArray(data.parents) ? data.parents : [],
    trashed: Boolean(data.trashed),
    appProperties:
      data.appProperties && typeof data.appProperties === "object"
        ? data.appProperties
        : {},
  };
};

export const getDriveFileMetadata = async ({
  instituteId,
  fileId,
  fields = DEFAULT_FILE_FIELDS,
  accessToken = null,
  tokenService = getGoogleDriveAccessToken,
  fetchImpl = fetch,
}) => {
  const safeId = validateDriveId(fileId);
  const token = await resolveAccessToken({
    instituteId,
    accessToken,
    tokenService,
  });

  const url = new URL(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(safeId)}`
  );
  url.searchParams.set("fields", fields || DEFAULT_FILE_FIELDS);

  const data = await executeDriveJsonRequest({
    url: url.toString(),
    method: "GET",
    accessToken: token,
    allowNotFound: true,
    fetchImpl,
  });

  if (!data) {
    return null;
  }

  if (typeof data.id !== "string" || !data.id.trim()) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INVALID_RESPONSE",
      "Google Drive returned incomplete file metadata.",
      502
    );
  }

  return data;
};

export const getDriveFileById = getDriveFileMetadata;

/**
 * Lists non-trashed files strictly within a known EMS-managed folder ID.
 * Never performs a global/unscoped scan of the user's Google Drive.
 */
export const listFilesInFolder = async ({
  instituteId,
  folderId,
  pageSize = 50,
  pageToken = "",
  nameContains = "",
  excludeFolders = false,
  fields = `nextPageToken,files(${DEFAULT_FILE_FIELDS})`,
  accessToken = null,
  tokenService = getGoogleDriveAccessToken,
  fetchImpl = fetch,
}) => {
  const safeFolderId = validateDriveId(folderId, "folder ID");
  const clampedPageSize = Math.min(Math.max(Number(pageSize) || 50, 1), 100);

  const token = await resolveAccessToken({
    instituteId,
    accessToken,
    tokenService,
  });

  const escapedFolderId = escapeDriveQueryValue(safeFolderId);
  const queryParts = [
    `'${escapedFolderId}' in parents`,
    "trashed = false",
  ];

  if (excludeFolders) {
    queryParts.push(`mimeType != '${DRIVE_FOLDER_MIME_TYPE}'`);
  }

  if (typeof nameContains === "string" && nameContains.trim()) {
    const escapedName = escapeDriveQueryValue(nameContains.trim());
    queryParts.push(`name contains '${escapedName}'`);
  }

  const url = new URL(`${DRIVE_API_BASE}/files`);
  url.searchParams.set("q", queryParts.join(" and "));
  url.searchParams.set("pageSize", String(clampedPageSize));
  url.searchParams.set(
    "fields",
    fields || `nextPageToken,files(${DEFAULT_FILE_FIELDS})`
  );

  if (typeof pageToken === "string" && pageToken.trim()) {
    url.searchParams.set("pageToken", pageToken.trim());
  }

  const data = await executeDriveJsonRequest({
    url: url.toString(),
    method: "GET",
    accessToken: token,
    fetchImpl,
  });

  return {
    files: Array.isArray(data.files) ? data.files : [],
    nextPageToken:
      typeof data.nextPageToken === "string" ? data.nextPageToken : "",
  };
};

/**
 * Reusable helper for initiating a Google Drive resumable upload session.
 * Not exposed by any API route in Phase 3A/3B.
 */
export const createResumableUploadSession = async ({
  instituteId,
  name,
  mimeType,
  parentId,
  sizeBytes = null,
  appProperties = {},
  origin = "",
  accessToken = null,
  tokenService = getGoogleDriveAccessToken,
  fetchImpl = fetch,
}) => {
  const trimmedName = typeof name === "string" ? name.trim() : "";
  const trimmedMimeType = typeof mimeType === "string" ? mimeType.trim() : "";

  if (!trimmedName || !trimmedMimeType) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INVALID_UPLOAD_METADATA",
      "File name and MIME type are required to start an upload.",
      400
    );
  }

  const safeParentId = validateDriveId(parentId, "parent folder ID");
  const token = await resolveAccessToken({
    instituteId,
    accessToken,
    tokenService,
  });

  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json; charset=UTF-8",
    "X-Upload-Content-Type": trimmedMimeType,
  };

  if (Number.isFinite(sizeBytes) && sizeBytes > 0) {
    headers["X-Upload-Content-Length"] = String(Math.floor(sizeBytes));
  }

  if (typeof origin === "string" && origin.trim()) {
    headers.Origin = origin.trim();
  }

  const url = new URL(`${DRIVE_UPLOAD_BASE}/files`);
  url.searchParams.set("uploadType", "resumable");

  let response;

  try {
    response = await fetchImpl(url.toString(), {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: trimmedName,
        mimeType: trimmedMimeType,
        parents: [safeParentId],
        appProperties: sanitizeAppProperties(appProperties),
      }),
      signal: AbortSignal.timeout(DRIVE_REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_NETWORK_ERROR",
      "Unable to reach Google Drive upload service.",
      502
    );
  }

  if (!response.ok) {
    throw buildDriveResponseError(response.status);
  }

  const location = response.headers?.get?.("location") || "";

  let parsedLocation;

  try {
    parsedLocation = new URL(location);
  } catch {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INVALID_RESPONSE",
      "Google Drive did not return a valid resumable upload URL.",
      502
    );
  }

  if (
    parsedLocation.protocol !== "https:" ||
    !parsedLocation.hostname.toLowerCase().endsWith("googleapis.com")
  ) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INVALID_RESPONSE",
      "Google Drive returned an untrusted upload URL.",
      502
    );
  }

  return {
    uploadUrl: parsedLocation.toString(),
  };
};

/**
 * Copies an authorized Drive file into a verified EMS-managed destination
 * folder without moving, renaming, modifying, or deleting the source file.
 */
export const copyDriveFile = async ({
  instituteId,
  sourceFileId,
  name,
  parentId,
  appProperties = {},
  fields = DEFAULT_FILE_FIELDS,
  accessToken = null,
  tokenService = getGoogleDriveAccessToken,
  fetchImpl = fetch,
}) => {
  const safeSourceId = validateDriveId(sourceFileId, "source Drive file ID");
  const safeParentId = validateDriveId(parentId, "destination folder ID");
  const trimmedName = typeof name === "string" ? name.trim() : "";

  if (!trimmedName || trimmedName.length > 200) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INVALID_FILE_NAME",
      "A valid copy file name is required.",
      400
    );
  }

  const token = await resolveAccessToken({
    instituteId,
    accessToken,
    tokenService,
  });

  const url = new URL(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(safeSourceId)}/copy`
  );
  url.searchParams.set("fields", fields || DEFAULT_FILE_FIELDS);

  const data = await executeDriveJsonRequest({
    url: url.toString(),
    method: "POST",
    accessToken: token,
    body: {
      name: trimmedName,
      parents: [safeParentId],
      appProperties: sanitizeAppProperties(appProperties),
    },
    fetchImpl,
  });

  if (typeof data.id !== "string" || !data.id.trim()) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INVALID_RESPONSE",
      "Google Drive did not return a valid copied file response.",
      502
    );
  }

  return data;
};

/**
 * Opens a streaming media response from Google Drive v3 (?alt=media) without
 * buffering the video body in memory or writing to disk.
 * Forwards an optional HTTP Range header and honors caller abort signals.
 */
export const fetchDriveFileMediaStream = async ({
  instituteId,
  fileId,
  rangeHeader = "",
  accessToken = null,
  tokenService = getGoogleDriveAccessToken,
  signal = undefined,
  fetchImpl = fetch,
}) => {
  const safeId = validateDriveId(fileId, "Drive file ID");
  const token = await resolveAccessToken({
    instituteId,
    accessToken,
    tokenService,
  });

  const headers = {
    Authorization: `Bearer ${token}`,
  };

  if (typeof rangeHeader === "string" && rangeHeader.trim()) {
    headers.Range = rangeHeader.trim();
  }

  const url = new URL(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(safeId)}`
  );
  url.searchParams.set("alt", "media");

  let response;

  try {
    response = await fetchImpl(url.toString(), {
      method: "GET",
      headers,
      signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") {
      throw createGoogleDriveError(
        "GOOGLE_DRIVE_STREAM_ABORTED",
        "Video stream was closed by the client.",
        499
      );
    }

    throw createGoogleDriveError(
      "GOOGLE_DRIVE_NETWORK_ERROR",
      "Unable to reach Google Drive media stream.",
      502
    );
  }

  return response;
};
