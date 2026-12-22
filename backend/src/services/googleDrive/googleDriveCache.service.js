/**
 * Bounded, institute-scoped in-memory TTL cache for Google Drive playback metadata.
 *
 * SECURITY CONTRACT:
 * - Never caches student identity, user status, admission eligibility, or lecture status.
 * - Strictly keyed by trusted instituteId (and folderId/fileId where applicable).
 * - Never exposes cached tokens to callers outside backend Drive services.
 * - Explicitly invalidated on disconnect, reconnect, invalid_grant, or Drive 401/403/404.
 * - Hard entry caps prevent unbounded memory growth on Render.
 */

const TOKEN_MAX_ENTRIES = 200;
const FOLDER_MAX_ENTRIES = 200;
const MEDIA_MAX_ENTRIES = 500;

export const MAX_TOKEN_CACHE_TTL_MS = 30 * 60 * 1000; // 30 min max
export const TOKEN_EXPIRY_SAFETY_BUFFER_MS = 5 * 60 * 1000; // refresh 5 min early
export const FOLDER_CONTEXT_CACHE_TTL_MS = 60 * 1000; // 60 seconds
export const MEDIA_METADATA_CACHE_TTL_MS = 45 * 1000; // 45 seconds

const tokenCache = new Map();
const folderCache = new Map();
const mediaCache = new Map();

const getEntry = (store, key, nowMs) => {
  const entry = store.get(key);
  if (!entry) return null;

  if (entry.expiresAt <= nowMs) {
    store.delete(key);
    return null;
  }

  return entry.value;
};

const setEntry = (store, key, value, ttlMs, maxEntries, nowMs) => {
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
    return;
  }

  // Delete first so re-insertion refreshes insertion order for FIFO/LRU-style eviction.
  if (store.has(key)) {
    store.delete(key);
  } else if (store.size >= maxEntries) {
    const oldestKey = store.keys().next().value;
    if (oldestKey !== undefined) {
      store.delete(oldestKey);
    }
  }

  store.set(key, {
    value,
    expiresAt: nowMs + ttlMs,
  });
};

const deleteByPrefix = (store, prefix) => {
  for (const key of store.keys()) {
    if (key === prefix || key.startsWith(`${prefix}:`)) {
      store.delete(key);
    }
  }
};

export const getCachedDriveAccessToken = (instituteId, nowMs = Date.now()) =>
  getEntry(tokenCache, String(instituteId), nowMs);

export const setCachedDriveAccessToken = (
  instituteId,
  tokenResult,
  nowMs = Date.now()
) => {
  if (!instituteId || !tokenResult?.accessToken) return;

  const expiresInMs = Number(tokenResult.expiresIn || 3600) * 1000;
  const safeTtlMs = Math.min(
    Math.max(expiresInMs - TOKEN_EXPIRY_SAFETY_BUFFER_MS, 0),
    MAX_TOKEN_CACHE_TTL_MS
  );

  setEntry(
    tokenCache,
    String(instituteId),
    tokenResult,
    safeTtlMs,
    TOKEN_MAX_ENTRIES,
    nowMs
  );
};

export const getCachedFolderContext = (
  instituteId,
  rootFolderId,
  libraryFolderId,
  nowMs = Date.now()
) =>
  getEntry(
    folderCache,
    `${instituteId}:${rootFolderId}:${libraryFolderId}`,
    nowMs
  );

export const setCachedFolderContext = (
  instituteId,
  rootFolderId,
  libraryFolderId,
  context,
  ttlMs = FOLDER_CONTEXT_CACHE_TTL_MS,
  nowMs = Date.now()
) => {
  if (!instituteId || !rootFolderId || !libraryFolderId || !context) return;

  setEntry(
    folderCache,
    `${instituteId}:${rootFolderId}:${libraryFolderId}`,
    context,
    ttlMs,
    FOLDER_MAX_ENTRIES,
    nowMs
  );
};

export const getCachedMediaMetadata = (
  instituteId,
  libraryFolderId,
  fileId,
  nowMs = Date.now()
) =>
  getEntry(
    mediaCache,
    `${instituteId}:${libraryFolderId}:${fileId}`,
    nowMs
  );

export const setCachedMediaMetadata = (
  instituteId,
  libraryFolderId,
  fileId,
  metadata,
  ttlMs = MEDIA_METADATA_CACHE_TTL_MS,
  nowMs = Date.now()
) => {
  if (!instituteId || !libraryFolderId || !fileId || !metadata) return;

  setEntry(
    mediaCache,
    `${instituteId}:${libraryFolderId}:${fileId}`,
    metadata,
    ttlMs,
    MEDIA_MAX_ENTRIES,
    nowMs
  );
};

export const invalidateGoogleDriveFileCache = (instituteId, fileId) => {
  if (!instituteId || !fileId) return;
  const prefix = `${instituteId}:`;
  const suffix = `:${fileId}`;
  for (const key of mediaCache.keys()) {
    if (key.startsWith(prefix) && key.endsWith(suffix)) {
      mediaCache.delete(key);
    }
  }
};

export const invalidateGoogleDriveInstituteCache = (instituteId) => {
  if (!instituteId) return;
  const id = String(instituteId);
  tokenCache.delete(id);
  deleteByPrefix(folderCache, id);
  deleteByPrefix(mediaCache, id);
};

export const clearAllGoogleDriveCaches = () => {
  tokenCache.clear();
  folderCache.clear();
  mediaCache.clear();
};

export const getGoogleDriveCacheSizes = () => ({
  tokens: tokenCache.size,
  folders: folderCache.size,
  media: mediaCache.size,
});
