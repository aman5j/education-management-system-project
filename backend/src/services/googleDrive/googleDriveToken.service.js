import GoogleDriveConnection from "../../models/GoogleDriveConnection.js";
import { decryptGoogleDriveSecret } from "./googleDriveCrypto.service.js";
import { getGoogleDriveOAuthConfig } from "./googleDriveOAuth.service.js";
import {
  getCachedDriveAccessToken,
  invalidateGoogleDriveInstituteCache,
  setCachedDriveAccessToken,
} from "./googleDriveCache.service.js";

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const TOKEN_REFRESH_TIMEOUT_MS = 15000;
const DEFAULT_EXPIRES_IN_SECONDS = 3600;

export const createGoogleDriveError = (
  code,
  message,
  statusCode = 500
) => {
  const error = new Error(message);
  error.name = "GoogleDriveError";
  error.code = code;
  error.statusCode = statusCode;
  return error;
};

const getSafeRefreshTokenErrorMessage = (code) => {
  if (code === "invalid_grant") {
    return "Google Drive authorization has expired or been revoked. Please reconnect.";
  }

  return "Unable to refresh Google Drive access token.";
};

/**
 * Exchanges the institute's encrypted refresh token for a short-lived
 * Google OAuth access token. Never persists plaintext tokens or exposes
 * credentials in error messages.
 */
export const getGoogleDriveAccessToken = async ({
  instituteId,
  connectionModel = GoogleDriveConnection,
  decryptSecret = decryptGoogleDriveSecret,
  oauthConfigGetter = getGoogleDriveOAuthConfig,
  fetchImpl = fetch,
  useCache = null,
} = {}) => {
  if (!instituteId) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_INSTITUTE_REQUIRED",
      "A valid institute context is required.",
      400
    );
  }

  // Only enable shared module cache by default for real runtime dependencies
  // so injected unit-test mocks stay completely isolated and deterministic.
  const cachingEnabled =
    useCache === true ||
    (useCache === null &&
      connectionModel === GoogleDriveConnection &&
      decryptSecret === decryptGoogleDriveSecret &&
      oauthConfigGetter === getGoogleDriveOAuthConfig &&
      fetchImpl === fetch);

  if (cachingEnabled) {
    const cached = getCachedDriveAccessToken(instituteId);
    if (cached) {
      return cached;
    }
  }

  const connection = await connectionModel
    .findOne({ instituteId })
    .select(
      "+refreshTokenCiphertext +refreshTokenIv +refreshTokenAuthTag +encryptionVersion connectionStatus"
    );

  if (!connection) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_NOT_CONNECTED",
      "No Google Drive account is connected for this institute.",
      404
    );
  }

  if (connection.connectionStatus === "reconnect_required") {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_RECONNECT_REQUIRED",
      "Google Drive authorization has expired or been revoked. Please reconnect.",
      409
    );
  }

  if (connection.connectionStatus !== "connected") {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_NOT_CONNECTED",
      "Google Drive is not currently connected for this institute.",
      409
    );
  }

  if (
    !connection.refreshTokenCiphertext ||
    !connection.refreshTokenIv ||
    !connection.refreshTokenAuthTag ||
    connection.encryptionVersion === null ||
    connection.encryptionVersion === undefined
  ) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_RECONNECT_REQUIRED",
      "Stored Google Drive credentials are incomplete. Please reconnect.",
      409
    );
  }

  let refreshToken;

  try {
    refreshToken = decryptSecret({
      ciphertext: connection.refreshTokenCiphertext,
      iv: connection.refreshTokenIv,
      authTag: connection.refreshTokenAuthTag,
      encryptionVersion: connection.encryptionVersion,
    });
  } catch {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_TOKEN_DECRYPT_FAILED",
      "Stored Google Drive credentials could not be read. Please reconnect.",
      500
    );
  }

  if (typeof refreshToken !== "string" || !refreshToken.trim()) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_RECONNECT_REQUIRED",
      "Stored Google Drive credentials are invalid. Please reconnect.",
      409
    );
  }

  let config;

  try {
    config = oauthConfigGetter();
  } catch (error) {
    throw createGoogleDriveError(
      error.message || "GOOGLE_DRIVE_OAUTH_NOT_CONFIGURED",
      "Google Drive OAuth is not properly configured on the backend.",
      503
    );
  }

  let response;

  try {
    response = await fetchImpl(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
      signal: AbortSignal.timeout(TOKEN_REFRESH_TIMEOUT_MS),
    });
  } catch {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_TOKEN_REFRESH_FAILED",
      "Unable to reach Google OAuth token service.",
      502
    );
  }

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    if (result?.error === "invalid_grant") {
      invalidateGoogleDriveInstituteCache(instituteId);

      await connectionModel.updateOne(
        {
          _id: connection._id,
          instituteId,
        },
        {
          $set: {
            connectionStatus: "reconnect_required",
            lastCheckedAt: new Date(),
            lastErrorCode: "invalid_grant",
            lastErrorMessage: getSafeRefreshTokenErrorMessage("invalid_grant"),
          },
        }
      );

      throw createGoogleDriveError(
        "GOOGLE_DRIVE_RECONNECT_REQUIRED",
        getSafeRefreshTokenErrorMessage("invalid_grant"),
        401
      );
    }

    throw createGoogleDriveError(
      "GOOGLE_DRIVE_TOKEN_REFRESH_FAILED",
      getSafeRefreshTokenErrorMessage(result?.error),
      502
    );
  }

  if (
    typeof result?.access_token !== "string" ||
    !result.access_token.trim()
  ) {
    throw createGoogleDriveError(
      "GOOGLE_DRIVE_TOKEN_REFRESH_FAILED",
      "Google OAuth did not return a valid access token.",
      502
    );
  }

  const rawExpiresIn = Number(result.expires_in);
  const expiresIn =
    Number.isFinite(rawExpiresIn) && rawExpiresIn > 0
      ? rawExpiresIn
      : DEFAULT_EXPIRES_IN_SECONDS;

  const tokenResult = {
    accessToken: result.access_token,
    expiresIn,
    expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
    tokenType:
      typeof result.token_type === "string" && result.token_type.trim()
        ? result.token_type.trim()
        : "Bearer",
    scope: typeof result.scope === "string" ? result.scope : "",
  };

  if (cachingEnabled) {
    setCachedDriveAccessToken(instituteId, tokenResult);
  }

  return tokenResult;
};
