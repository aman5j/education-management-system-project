
import crypto from "node:crypto";

import GoogleDriveConnection from "../models/GoogleDriveConnection.js";
import GoogleDriveOAuthState from "../models/GoogleDriveOAuthState.js";
import User from "../models/User.js";

import getInstituteModel from "../models/Institute.js";
import { getPlatformConnection } from "../config/platformDb.js";

import {
  getMaxUploadSizeBytes,
  SUPPORTED_LECTURE_VIDEO_MIME_TYPES,
} from "../services/googleDrive/googleDriveFileValidation.service.js";

import {
  encryptGoogleDriveSecret,
  decryptGoogleDriveSecret,
} from "../services/googleDrive/googleDriveCrypto.service.js";

import {
  GOOGLE_DRIVE_SCOPE,
  buildGoogleDriveAuthorizationUrl,
  exchangeGoogleDriveAuthorizationCode,
  getGoogleDriveAccountProfile,
  revokeGoogleDriveToken,
} from "../services/googleDrive/googleDriveOAuth.service.js";

import { parsePlatformSubdomain } from "../utils/instituteDomain.js";

const STATE_TTL_MS = 10 * 60 * 1000;

const sendError = (res, status, message, code) =>
  res.status(status).json({
    success: false,
    message,
    ...(code ? { code } : {}),
  });

const hashState = (state) =>
  crypto.createHash("sha256").update(state).digest("hex");

const createPkceChallenge = (verifier) =>
  crypto
    .createHash("sha256")
    .update(verifier)
    .digest("base64url");

const getSafeOAuthError = (error) => {
  const allowed = new Set([
    "access_denied",
    "GOOGLE_TOKEN_EXCHANGE_FAILED",
    "GOOGLE_ACCOUNT_VERIFICATION_FAILED",
    "GOOGLE_DRIVE_OAUTH_NOT_CONFIGURED",
    "GOOGLE_DRIVE_REDIRECT_URI_INVALID",
  ]);

  return allowed.has(error) ? error : "oauth_failed";
};

const getValidatedReturnOrigin = async (origin, instituteId) => {
  if (!origin || typeof origin !== "string") {
    throw new Error("OAUTH_ORIGIN_REQUIRED");
  }

  let parsed;

  try {
    parsed = new URL(origin);
  } catch {
    throw new Error("OAUTH_ORIGIN_INVALID");
  }

  if (
    parsed.origin !== origin ||
    parsed.username ||
    parsed.password ||
    (process.env.NODE_ENV === "production" &&
      parsed.protocol !== "https:")
  ) {
    throw new Error("OAUTH_ORIGIN_INVALID");
  }

  const configuredOrigins = [
    process.env.FRONTEND_URL,
    process.env.FRONTEND_PUBLIC_URL,
  ]
    .filter(Boolean)
    .map((value) => {
      try {
        return new URL(value).origin;
      } catch {
        return null;
      }
    })
    .filter(Boolean);

  // Shared frontend origins are allowed only when explicitly configured.
  if (configuredOrigins.includes(parsed.origin)) {
    return parsed.origin;
  }

  const connection = getPlatformConnection();
  const Institute = getInstituteModel(connection);

  const institute = await Institute.findOne({
    _id: instituteId,
    status: "active",
    provisioningStatus: "ready",
  })
    .select(
      "slug domain domainVerificationStatus domainRoutingStatus domainSslStatus"
    )
    .lean();

  if (!institute) {
    throw new Error("OAUTH_INSTITUTE_UNAVAILABLE");
  }

  const hostname = parsed.hostname.toLowerCase();

  const isVerifiedCustomDomain =
    institute.domain &&
    hostname === institute.domain &&
    institute.domainVerificationStatus === "verified" &&
    institute.domainRoutingStatus === "verified" &&
    institute.domainSslStatus === "active";

  const subdomain = parsePlatformSubdomain(hostname);

  const isInstituteSubdomain =
    subdomain.isPlatformSubdomain &&
    subdomain.isValidSingleLabelSlug &&
    !subdomain.isReserved &&
    subdomain.slug === institute.slug;

  if (!isVerifiedCustomDomain && !isInstituteSubdomain) {
    throw new Error("OAUTH_ORIGIN_NOT_OWNED_BY_INSTITUTE");
  }

  return parsed.origin;
};

const redirectOAuthResult = (res, returnOrigin, status, errorCode = "") => {
  const destination = new URL("/", returnOrigin);

  destination.searchParams.set("google_drive", status);

  if (errorCode) {
    destination.searchParams.set("google_drive_error", errorCode);
  }

  return res.redirect(303, destination.toString());
};

// POST /api/google-drive/connect
export const startGoogleDriveConnection = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    const adminUserId = req.user?._id;

    if (!instituteId || !adminUserId) {
      return sendError(
        res,
        400,
        "A valid institute administrator session is required."
      );
    }

    const returnOrigin = await getValidatedReturnOrigin(
      req.get("origin"),
      instituteId
    );

    const state = crypto.randomBytes(32).toString("base64url");
    const codeVerifier = crypto.randomBytes(64).toString("base64url");
    const codeChallenge = createPkceChallenge(codeVerifier);

    const encryptedVerifier = encryptGoogleDriveSecret(codeVerifier);

    await GoogleDriveOAuthState.create({
      stateHash: hashState(state),
      instituteId,
      adminUserId,
      returnOrigin,
      codeVerifierCiphertext: encryptedVerifier.ciphertext,
      codeVerifierIv: encryptedVerifier.iv,
      codeVerifierAuthTag: encryptedVerifier.authTag,
      encryptionVersion: encryptedVerifier.encryptionVersion,
      expiresAt: new Date(Date.now() + STATE_TTL_MS),
    });

    const authorizationUrl = buildGoogleDriveAuthorizationUrl({
      state,
      codeChallenge,
    });

    return res.status(200).json({
      success: true,
      data: { authorizationUrl },
    });
  } catch (error) {
    if (error.message === "GOOGLE_DRIVE_OAUTH_NOT_CONFIGURED") {
      return sendError(
        res,
        503,
        "Google Drive OAuth is not configured on the backend.",
        "GOOGLE_DRIVE_OAUTH_NOT_CONFIGURED"
      );
    }

    if (error.message.startsWith("OAUTH_")) {
      return sendError(
        res,
        400,
        "The institute frontend origin could not be verified.",
        error.message
      );
    }

    return next(error);
  }
};

// GET /api/google-drive/status
export const getGoogleDriveConnectionStatus = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;

    const connection = await GoogleDriveConnection.findOne({
      instituteId,
    })
      .select(
        "connectedAccountEmail connectionStatus grantedScopes connectedAt disconnectedAt lastCheckedAt lastErrorCode"
      )
      .lean();

    return res.status(200).json({
      success: true,
      data: {
        connected: connection?.connectionStatus === "connected",
        connection: connection
          ? {
              connectedAccountEmail: connection.connectedAccountEmail,
              connectionStatus: connection.connectionStatus,
              grantedScopes: connection.grantedScopes,
              connectedAt: connection.connectedAt,
              disconnectedAt: connection.disconnectedAt,
              lastCheckedAt: connection.lastCheckedAt,
              lastErrorCode: connection.lastErrorCode,
            }
          : null,
      },
    });
  } catch (error) {
    return next(error);
  }
};

// GET /api/google-drive/oauth/callback
// This callback is protected by its one-time OAuth state, not by a browser JWT.
export const handleGoogleDriveOAuthCallback = async (req, res, next) => {
  let stateRecord = null;

  try {
    const state = typeof req.query.state === "string"
      ? req.query.state
      : "";

    if (!state || state.length > 512) {
      return res.status(400).send(
        "Invalid Google Drive authorization state."
      );
    }

    // Atomically consume the state exactly once.
    stateRecord = await GoogleDriveOAuthState.findOneAndUpdate(
      {
        stateHash: hashState(state),
        consumedAt: null,
        expiresAt: { $gt: new Date() },
      },
      {
        $set: { consumedAt: new Date() },
      },
      { new: true }
    ).select(
      "+codeVerifierCiphertext +codeVerifierIv +codeVerifierAuthTag +encryptionVersion"
    );

    if (!stateRecord) {
      return res.status(400).send(
        "This Google Drive authorization request is invalid or expired. Please start again from EMS."
      );
    }

    if (req.query.error) {
      return redirectOAuthResult(
        res,
        stateRecord.returnOrigin,
        "error",
        getSafeOAuthError(String(req.query.error))
      );
    }

    const code = typeof req.query.code === "string"
      ? req.query.code
      : "";

    if (!code) {
      return redirectOAuthResult(
        res,
        stateRecord.returnOrigin,
        "error",
        "oauth_failed"
      );
    }

    const connection = getPlatformConnection();
    const Institute = getInstituteModel(connection);

    const institute = await Institute.findOne({
      _id: stateRecord.instituteId,
      status: "active",
      provisioningStatus: "ready",
    })
      .select("_id")
      .lean();

    const admin = await User.findOne({
      _id: stateRecord.adminUserId,
      instituteId: stateRecord.instituteId,
      role: "admin",
      status: "active",
    })
      .select("_id")
      .lean();

    if (!institute || !admin) {
      return redirectOAuthResult(
        res,
        stateRecord.returnOrigin,
        "error",
        "oauth_failed"
      );
    }

    const codeVerifier = decryptGoogleDriveSecret({
      ciphertext: stateRecord.codeVerifierCiphertext,
      iv: stateRecord.codeVerifierIv,
      authTag: stateRecord.codeVerifierAuthTag,
      encryptionVersion: stateRecord.encryptionVersion,
    });

    const tokenResponse = await exchangeGoogleDriveAuthorizationCode({
      code,
      codeVerifier,
    });

    const grantedScopes = String(tokenResponse.scope || "")
      .split(/\s+/)
      .filter(Boolean);

    if (!grantedScopes.includes(GOOGLE_DRIVE_SCOPE)) {
      return redirectOAuthResult(
        res,
        stateRecord.returnOrigin,
        "error",
        "oauth_failed"
      );
    }

    const profile = await getGoogleDriveAccountProfile(
      tokenResponse.access_token
    );

    const existingConnection = await GoogleDriveConnection.findOne({
      instituteId: stateRecord.instituteId,
    }).select(
      "+refreshTokenCiphertext +refreshTokenIv +refreshTokenAuthTag +encryptionVersion"
    );

    let encryptedRefreshToken = null;

    if (tokenResponse.refresh_token) {
      encryptedRefreshToken = encryptGoogleDriveSecret(
        tokenResponse.refresh_token
      );
    } else if (
      existingConnection?.connectedAccountEmail === profile.email &&
      existingConnection?.refreshTokenCiphertext
    ) {
      // Google may omit a new refresh token when reconnecting the same account.
      encryptedRefreshToken = {
        ciphertext: existingConnection.refreshTokenCiphertext,
        iv: existingConnection.refreshTokenIv,
        authTag: existingConnection.refreshTokenAuthTag,
        encryptionVersion: existingConnection.encryptionVersion,
      };
    } else {
      return redirectOAuthResult(
        res,
        stateRecord.returnOrigin,
        "error",
        "oauth_failed"
      );
    }

    await GoogleDriveConnection.findOneAndUpdate(
      { instituteId: stateRecord.instituteId },
      {
        $set: {
          connectedAccountEmail: profile.email,
          refreshTokenCiphertext: encryptedRefreshToken.ciphertext,
          refreshTokenIv: encryptedRefreshToken.iv,
          refreshTokenAuthTag: encryptedRefreshToken.authTag,
          encryptionVersion: encryptedRefreshToken.encryptionVersion,
          grantedScopes,
          connectionStatus: "connected",
          connectedAt: new Date(),
          disconnectedAt: null,
          lastCheckedAt: new Date(),
          lastErrorCode: "",
          lastErrorMessage: "",
        },
      },
      {
        new: true,
        upsert: true,
        runValidators: true,
      }
    );

    return redirectOAuthResult(
      res,
      stateRecord.returnOrigin,
      "connected"
    );
  } catch (error) {
    // Never log authorization codes, tokens, or encrypted token values.
    console.error(
      "Google Drive OAuth callback failed:",
      error.code || error.name || "UNKNOWN_ERROR"
    );

    if (stateRecord?.returnOrigin) {
      return redirectOAuthResult(
        res,
        stateRecord.returnOrigin,
        "error",
        getSafeOAuthError(error.code || error.message)
      );
    }

    return next(error);
  }
};

// DELETE /api/google-drive/connection
export const disconnectGoogleDrive = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;

    const connection = await GoogleDriveConnection.findOne({
      instituteId,
    }).select(
      "+refreshTokenCiphertext +refreshTokenIv +refreshTokenAuthTag +encryptionVersion"
    );

    if (!connection) {
      return res.status(200).json({
        success: true,
        message: "No Google Drive account is currently connected.",
      });
    }

    if (connection.refreshTokenCiphertext) {
      try {
        const refreshToken = decryptGoogleDriveSecret({
          ciphertext: connection.refreshTokenCiphertext,
          iv: connection.refreshTokenIv,
          authTag: connection.refreshTokenAuthTag,
          encryptionVersion: connection.encryptionVersion,
        });

        await revokeGoogleDriveToken(refreshToken);
      } catch {
        // Local disconnection must still complete if Google's revocation
        // endpoint is temporarily unavailable.
      }
    }

    await GoogleDriveConnection.updateOne(
      { instituteId },
      {
        $set: {
          connectedAccountEmail: "",
          refreshTokenCiphertext: null,
          refreshTokenIv: null,
          refreshTokenAuthTag: null,
          encryptionVersion: null,
          grantedScopes: [],
          connectionStatus: "disconnected",
          disconnectedAt: new Date(),
          lastErrorCode: "",
          lastErrorMessage: "",
        },
      }
    );

    return res.status(200).json({
      success: true,
      message: "Google Drive has been disconnected from this institute.",
    });
  } catch (error) {
    return next(error);
  }
};


// GET /api/google-drive/uploads/config
export const getUploadConfig = async (req, res, next) => {
  try {
    if (!req.institute?.instituteId || !req.user?._id) {
      return sendError(
        res,
        400,
        "A valid institute administrator session is required.",
        "GOOGLE_DRIVE_SESSION_REQUIRED"
      );
    }

    return res.status(200).json({
      success: true,
      data: {
        maxUploadSizeBytes: getMaxUploadSizeBytes(),
        supportedMimeTypes: [...SUPPORTED_LECTURE_VIDEO_MIME_TYPES],
      },
    });
  } catch (error) {
    return handleGoogleDriveError(error, res, next);
  }
};