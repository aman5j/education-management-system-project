import crypto from "node:crypto";

import { getPlatformConnection } from "../../config/platformDb.js";
import GoogleMeetIntegration from "../../models/GoogleMeetIntegration.js";
import GoogleOAuthState from "../../models/GoogleOAuthState.js";
import getInstituteModel from "../../models/Institute.js";
import User from "../../models/User.js";
import {
  TokenCryptoError,
  decryptToken,
  encryptToken,
  resolveTokenEncryptionKey,
} from "./tokenCrypto.service.js";

export const GOOGLE_MEET_OAUTH_SCOPES = Object.freeze([
  "https://www.googleapis.com/auth/meetings.space.created",
  "openid",
  "email",
]);

export const OAUTH_BINDING_COOKIE_NAME = "ems_gmeet_oauth_binding";
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_ENDPOINT =
  "https://openidconnect.googleapis.com/v1/userinfo";
const GOOGLE_REVOKE_ENDPOINT = "https://oauth2.googleapis.com/revoke";
const GOOGLE_HTTP_TIMEOUT_MS = 10000;

export class GoogleOAuthError extends Error {
  constructor(
    message,
    { statusCode = 400, code = "GOOGLE_OAUTH_ERROR" } = {}
  ) {
    super(message);
    this.name = "GoogleOAuthError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

const sha256Hex = (value) =>
  crypto.createHash("sha256").update(String(value), "utf8").digest("hex");

const timingSafeEqualHex = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
};

const getGoogleOAuthConfig = () => {
  const clientId = String(process.env.GOOGLE_OAUTH_CLIENT_ID || "").trim();
  const clientSecret = String(
    process.env.GOOGLE_OAUTH_CLIENT_SECRET || ""
  ).trim();
  const redirectUri = String(
    process.env.GOOGLE_OAUTH_REDIRECT_URI || ""
  ).trim();

  if (!clientId || !clientSecret || !redirectUri) {
    throw new GoogleOAuthError(
      "Google OAuth server credentials are not configured.",
      {
        statusCode: 500,
        code: "GOOGLE_OAUTH_CONFIG_MISSING",
      }
    );
  }

  let parsedRedirect;
  try {
    parsedRedirect = new URL(redirectUri);
  } catch {
    throw new GoogleOAuthError("GOOGLE_OAUTH_REDIRECT_URI is invalid.", {
      statusCode: 500,
      code: "GOOGLE_OAUTH_CONFIG_INVALID",
    });
  }

  if (!["http:", "https:"].includes(parsedRedirect.protocol)) {
    throw new GoogleOAuthError(
      "GOOGLE_OAUTH_REDIRECT_URI must use http or https.",
      {
        statusCode: 500,
        code: "GOOGLE_OAUTH_CONFIG_INVALID",
      }
    );
  }

  // Ensure token encryption key is valid before initiating any OAuth flow.
  resolveTokenEncryptionKey();

  return {
    clientId,
    clientSecret,
    redirectUri,
    redirectOrigin: parsedRedirect.origin,
  };
};

const safeOriginFromUrl = (value) => {
  if (!value) return null;
  try {
    const parsed = new URL(String(value).trim());
    if (!["http:", "https:"].includes(parsed.protocol)) return null;
    return parsed.origin;
  } catch {
    return null;
  }
};

export const resolveValidatedReturnOrigin = (req) => {
  const candidateOrigin =
    safeOriginFromUrl(req.get("origin")) ||
    safeOriginFromUrl(req.get("referer")) ||
    safeOriginFromUrl(process.env.FRONTEND_URL);

  if (!candidateOrigin) {
    throw new GoogleOAuthError(
      "A valid institute frontend origin is required to start Google OAuth.",
      {
        statusCode: 400,
        code: "INVALID_RETURN_ORIGIN",
      }
    );
  }

  const staticAllowedOrigins = new Set(
    [
      "http://localhost:5173",
      "https://education-management-frontend.netlify.app",
      safeOriginFromUrl(process.env.FRONTEND_URL),
      safeOriginFromUrl(process.env.FRONTEND_PUBLIC_URL),
    ].filter(Boolean)
  );

  const isLocalDev = process.env.NODE_ENV !== "production";
  const parsedCandidate = new URL(candidateOrigin);
  const candidateHostname = parsedCandidate.hostname.toLowerCase();
  const isLocalOrigin =
    isLocalDev &&
    parsedCandidate.protocol === "http:" &&
    ["localhost", "127.0.0.1"].includes(candidateHostname);

  const instituteDomain = String(req.institute?.domain || "")
    .trim()
    .toLowerCase();

  const matchesInstituteDomain =
    Boolean(instituteDomain) && candidateHostname === instituteDomain;

  if (
    !staticAllowedOrigins.has(candidateOrigin) &&
    !matchesInstituteDomain &&
    !isLocalOrigin
  ) {
    throw new GoogleOAuthError(
      "Return origin is not authorized for this institute.",
      {
        statusCode: 403,
        code: "UNAUTHORIZED_RETURN_ORIGIN",
      }
    );
  }

  return candidateOrigin;
};

const buildReturnRedirectUrl = (returnOrigin, params = {}) => {
  const url = new URL("/admin/system-settings", returnOrigin);
  url.searchParams.set("integration", "google-meet");

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && String(value) !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  return url.toString();
};

export const serializeGoogleMeetIntegration = (integration) => {
  if (!integration) {
    return {
      provider: "google_meet",
      status: "disconnected",
      connectedGoogleEmail: "",
      grantedScopes: [],
      connectedAt: null,
      disconnectedAt: null,
      lastTokenRefreshAt: null,
      lastErrorCode: "",
      lastErrorMessage: "",
    };
  }

  return {
    provider: integration.provider || "google_meet",
    status: integration.status || "disconnected",
    connectedGoogleEmail: integration.connectedGoogleEmail || "",
    grantedScopes: Array.isArray(integration.grantedScopes)
      ? integration.grantedScopes
      : [],
    connectedAt: integration.connectedAt || null,
    disconnectedAt: integration.disconnectedAt || null,
    lastTokenRefreshAt: integration.lastTokenRefreshAt || null,
    lastErrorCode: integration.lastErrorCode || "",
    lastErrorMessage: integration.lastErrorMessage || "",
  };
};

const verifyActiveInstituteAndAdmin = async ({ instituteId, adminUserId }) => {
  const connection = getPlatformConnection();
  const Institute = getInstituteModel(connection);

  const [institute, adminUser] = await Promise.all([
    Institute.findById(instituteId)
      .select("_id status provisioningStatus domain")
      .lean(),
    User.findOne({ _id: adminUserId, instituteId })
      .select("_id instituteId role status")
      .lean(),
  ]);

  if (
    !institute ||
    institute.status !== "active" ||
    institute.provisioningStatus !== "ready"
  ) {
    throw new GoogleOAuthError("Institute is not active or available.", {
      statusCode: 403,
      code: "INSTITUTE_NOT_AVAILABLE",
    });
  }

  if (
    !adminUser ||
    adminUser.role !== "admin" ||
    adminUser.status !== "active"
  ) {
    throw new GoogleOAuthError(
      "Only an active institute administrator can complete Google OAuth.",
      {
        statusCode: 403,
        code: "ADMIN_AUTHORIZATION_REQUIRED",
      }
    );
  }

  return { institute, adminUser };
};

export const getBindingCookieOptions = () => {
  const isProduction = process.env.NODE_ENV === "production";
  const redirectIsHttps = String(
    process.env.GOOGLE_OAUTH_REDIRECT_URI || ""
  )
    .trim()
    .toLowerCase()
    .startsWith("https://");

  return {
    httpOnly: true,
    secure: isProduction && redirectIsHttps,
    sameSite: "lax",
    path: "/api/integrations/google-meet/oauth/callback",
    maxAge: OAUTH_STATE_TTL_MS,
  };
};

export const getClearBindingCookieOptions = () => {
  const { maxAge, ...rest } = getBindingCookieOptions();
  return rest;
};

export const getGoogleMeetStatusService = async ({ instituteId }) => {
  const integration = await GoogleMeetIntegration.findOne({
    instituteId,
  }).lean();

  return serializeGoogleMeetIntegration(integration);
};

export const initiateGoogleMeetOAuthService = async ({
  instituteId,
  adminUser,
  returnOrigin,
}) => {
  if (!adminUser || adminUser.role !== "admin" || adminUser.status !== "active") {
    throw new GoogleOAuthError(
      "Only an active institute administrator can connect Google Meet.",
      {
        statusCode: 403,
        code: "ADMIN_AUTHORIZATION_REQUIRED",
      }
    );
  }

  if (String(adminUser.instituteId) !== String(instituteId)) {
    throw new GoogleOAuthError("Cross-institute OAuth initiation is forbidden.", {
      statusCode: 403,
      code: "INSTITUTE_SESSION_MISMATCH",
    });
  }

  const config = getGoogleOAuthConfig();

  const launchTicket = crypto.randomBytes(32).toString("base64url");
  const launchTicketHash = sha256Hex(launchTicket);
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + OAUTH_STATE_TTL_MS);

  await GoogleOAuthState.create({
    instituteId,
    initiatedByUserId: adminUser._id,
    launchTicketHash,
    codeVerifier,
    returnOrigin,
    expiresAt,
  });

  // Preserve existing valid/reconnect_required credentials until OAuth succeeds.
  // Avoid leaving an unlinked integration stuck in "connecting" if consent is abandoned.
  const existing = await GoogleMeetIntegration.findOne({ instituteId });
  if (!existing) {
    await GoogleMeetIntegration.create({
      instituteId,
      status: "disconnected",
    });
  } else if (existing.status === "error") {
    existing.status = "disconnected";
    existing.lastErrorCode = "";
    existing.lastErrorMessage = "";
    await existing.save();
  }

  const launchUrl = new URL(
    "/api/integrations/google-meet/oauth/launch",
    config.redirectOrigin
  );
  launchUrl.searchParams.set("ticket", launchTicket);

  return {
    launchUrl: launchUrl.toString(),
    expiresAt,
  };
};

export const launchGoogleMeetOAuthService = async ({ ticket }) => {
  const rawTicket = typeof ticket === "string" ? ticket.trim() : "";
  if (!rawTicket) {
    throw new GoogleOAuthError("OAuth launch ticket is required.", {
      statusCode: 400,
      code: "MISSING_LAUNCH_TICKET",
    });
  }

  const config = getGoogleOAuthConfig();
  const launchTicketHash = sha256Hex(rawTicket);
  const rawState = crypto.randomBytes(32).toString("base64url");
  const stateHash = sha256Hex(rawState);
  const clientBindingNonce = crypto.randomBytes(32).toString("base64url");
  const clientBindingHash = sha256Hex(clientBindingNonce);
  const now = new Date();

  const stateDoc = await GoogleOAuthState.findOneAndUpdate(
    {
      launchTicketHash,
      launchConsumedAt: null,
      consumedAt: null,
      expiresAt: { $gt: now },
    },
    {
      $set: {
        launchConsumedAt: now,
        stateHash,
        clientBindingHash,
      },
    },
    { new: true }
  ).select("+codeVerifier");

  if (!stateDoc) {
    throw new GoogleOAuthError(
      "OAuth launch ticket is invalid, expired, or already used.",
      {
        statusCode: 400,
        code: "INVALID_OR_EXPIRED_LAUNCH_TICKET",
      }
    );
  }

  await verifyActiveInstituteAndAdmin({
    instituteId: stateDoc.instituteId,
    adminUserId: stateDoc.initiatedByUserId,
  });

  const codeChallenge = crypto
    .createHash("sha256")
    .update(stateDoc.codeVerifier, "utf8")
    .digest("base64url");

  const authUrl = new URL(GOOGLE_AUTH_ENDPOINT);
  authUrl.searchParams.set("client_id", config.clientId);
  authUrl.searchParams.set("redirect_uri", config.redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", GOOGLE_MEET_OAUTH_SCOPES.join(" "));
  authUrl.searchParams.set("access_type", "offline");
  authUrl.searchParams.set("prompt", "consent");
  authUrl.searchParams.set("include_granted_scopes", "false");
  authUrl.searchParams.set("state", rawState);
  authUrl.searchParams.set("code_challenge", codeChallenge);
  authUrl.searchParams.set("code_challenge_method", "S256");

  return {
    authorizationUrl: authUrl.toString(),
    clientBindingNonce,
  };
};

const fetchJsonWithTimeout = async (
  fetchImpl,
  url,
  options = {},
  timeoutMs = GOOGLE_HTTP_TIMEOUT_MS
) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(url, {
      ...options,
      signal: controller.signal,
    });
    const text = await response.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = {};
    }
    return { ok: response.ok, status: response.status, data: json };
  } finally {
    clearTimeout(timer);
  }
};

const extractIdentityFromIdToken = (idToken) => {
  if (typeof idToken !== "string") return null;
  const parts = idToken.split(".");
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8")
    );
    const sub = typeof payload?.sub === "string" ? payload.sub.trim() : "";
    const email =
      typeof payload?.email === "string"
        ? payload.email.trim().toLowerCase()
        : "";
    if (!sub || !email) return null;
    return { sub, email };
  } catch {
    return null;
  }
};

export const resolveSafeCallbackErrorRedirect = async ({
  state,
  reason = "oauth_error",
} = {}) => {
  const safeReason = String(reason || "oauth_error")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "_")
    .slice(0, 60);

  let targetOrigin = safeOriginFromUrl(process.env.FRONTEND_URL);

  const rawState = typeof state === "string" ? state.trim() : "";
  if (rawState) {
    const record = await GoogleOAuthState.findOne({
      stateHash: sha256Hex(rawState),
    })
      .select("returnOrigin")
      .lean()
      .catch(() => null);
    const stateOrigin = safeOriginFromUrl(record?.returnOrigin);
    if (stateOrigin) {
      targetOrigin = stateOrigin;
    }
  }

  if (!targetOrigin) return null;
  return buildReturnRedirectUrl(targetOrigin, {
    status: "error",
    reason: safeReason || "oauth_error",
  });
};

export const handleGoogleMeetOAuthCallbackService = async (
  { state, code, error, bindingNonce },
  { fetchImpl = fetch } = {}
) => {
  const rawState = typeof state === "string" ? state.trim() : "";
  if (!rawState) {
    throw new GoogleOAuthError("OAuth state parameter is missing.", {
      statusCode: 400,
      code: "MISSING_OAUTH_STATE",
    });
  }

  // Validate browser-binding cookie presence BEFORE touching/consuming state.
  const rawBinding =
    typeof bindingNonce === "string" ? bindingNonce.trim() : "";
  if (!rawBinding) {
    throw new GoogleOAuthError(
      "OAuth browser-binding verification failed.",
      {
        statusCode: 403,
        code: "INVALID_BROWSER_BINDING",
      }
    );
  }

  const stateHash = sha256Hex(rawState);
  const cookieBindingHash = sha256Hex(rawBinding);
  const now = new Date();

  // Atomically claim the state ONLY when the browser-binding hash also matches,
  // ensuring an invalid cookie never consumes a valid pending OAuth state.
  const stateDoc = await GoogleOAuthState.findOneAndUpdate(
    {
      stateHash,
      clientBindingHash: cookieBindingHash,
      launchConsumedAt: { $ne: null },
      consumedAt: null,
      expiresAt: { $gt: now },
    },
    {
      $set: { consumedAt: now },
    },
    { new: true }
  ).select("+codeVerifier");

  if (!stateDoc) {
    const existing = await GoogleOAuthState.findOne({ stateHash })
      .select("clientBindingHash consumedAt expiresAt launchConsumedAt")
      .lean();

    if (!existing) {
      throw new GoogleOAuthError("OAuth state was not found or has expired.", {
        statusCode: 400,
        code: "INVALID_OAUTH_STATE",
      });
    }

    if (!timingSafeEqualHex(existing.clientBindingHash, cookieBindingHash)) {
      throw new GoogleOAuthError(
        "OAuth browser-binding verification failed.",
        {
          statusCode: 403,
          code: "INVALID_BROWSER_BINDING",
        }
      );
    }

    if (existing.consumedAt) {
      throw new GoogleOAuthError("OAuth state has already been used.", {
        statusCode: 400,
        code: "OAUTH_STATE_REPLAYED",
      });
    }

    if (new Date(existing.expiresAt) <= now) {
      throw new GoogleOAuthError("OAuth state has expired.", {
        statusCode: 400,
        code: "OAUTH_STATE_EXPIRED",
      });
    }

    throw new GoogleOAuthError("OAuth state is invalid.", {
      statusCode: 400,
      code: "INVALID_OAUTH_STATE",
    });
  }

  await verifyActiveInstituteAndAdmin({
    instituteId: stateDoc.instituteId,
    adminUserId: stateDoc.initiatedByUserId,
  });

  const existingIntegration = await GoogleMeetIntegration.findOne({
    instituteId: stateDoc.instituteId,
  }).select(
    "+encryptedRefreshToken +tokenIv +tokenAuthTag +encryptionKeyVersion +connectedGoogleSub"
  );

  const hasStoredRefreshToken = Boolean(
    existingIntegration?.encryptedRefreshToken
  );

  if (error) {
    const safeErrorCode = String(error)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "_")
      .slice(0, 60);

    if (existingIntegration && !hasStoredRefreshToken) {
      existingIntegration.status =
        safeErrorCode === "access_denied" ? "disconnected" : "error";
      existingIntegration.lastErrorCode = safeErrorCode || "oauth_error";
      existingIntegration.lastErrorMessage =
        safeErrorCode === "access_denied"
          ? "Google authorization was cancelled."
          : "Google authorization did not complete.";
      await existingIntegration.save();
    }

    return {
      redirectUrl: buildReturnRedirectUrl(stateDoc.returnOrigin, {
        status: "error",
        reason: safeErrorCode || "oauth_error",
      }),
    };
  }

  const rawCode = typeof code === "string" ? code.trim() : "";
  if (!rawCode) {
    return {
      redirectUrl: buildReturnRedirectUrl(stateDoc.returnOrigin, {
        status: "error",
        reason: "missing_code",
      }),
    };
  }

  const config = getGoogleOAuthConfig();

  const tokenParams = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    code: rawCode,
    code_verifier: stateDoc.codeVerifier,
    grant_type: "authorization_code",
    redirect_uri: config.redirectUri,
  });

  const tokenRes = await fetchJsonWithTimeout(
    fetchImpl,
    GOOGLE_TOKEN_ENDPOINT,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: tokenParams.toString(),
    }
  );

  if (!tokenRes.ok || !tokenRes.data?.access_token) {
    const rawGoogleError = String(tokenRes.data?.error || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "_")
      .slice(0, 60);

    const tokenReason = [
      "redirect_uri_mismatch",
      "invalid_client",
      "invalid_grant",
      "unauthorized_client",
    ].includes(rawGoogleError)
      ? rawGoogleError
      : "token_exchange_failed";

    if (existingIntegration && !hasStoredRefreshToken) {
      existingIntegration.status = "error";
      existingIntegration.lastErrorCode = tokenReason.toUpperCase();
      existingIntegration.lastErrorMessage =
        tokenReason === "redirect_uri_mismatch"
          ? "Google OAuth redirect URI mismatch. Verify GOOGLE_OAUTH_REDIRECT_URI matches Google Cloud Console."
          : tokenReason === "invalid_client"
            ? "Google OAuth Client ID or Client Secret was rejected by Google."
            : "Could not complete token exchange with Google.";
      await existingIntegration.save();
    }

    return {
      redirectUrl: buildReturnRedirectUrl(stateDoc.returnOrigin, {
        status: "error",
        reason: tokenReason,
      }),
    };
  }

  const grantedScopes = String(tokenRes.data.scope || "")
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const hasMeetScope = grantedScopes.includes(
    "https://www.googleapis.com/auth/meetings.space.created"
  );

  if (!hasMeetScope) {
    if (existingIntegration && !hasStoredRefreshToken) {
      existingIntegration.status = "error";
      existingIntegration.lastErrorCode = "MISSING_MEET_SCOPE";
      existingIntegration.lastErrorMessage =
        "Required Google Meet permission was not granted.";
      await existingIntegration.save();
    }

    return {
      redirectUrl: buildReturnRedirectUrl(stateDoc.returnOrigin, {
        status: "error",
        reason: "missing_meet_scope",
      }),
    };
  }

  const userInfoRes = await fetchJsonWithTimeout(
    fetchImpl,
    GOOGLE_USERINFO_ENDPOINT,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${tokenRes.data.access_token}`,
      },
    }
  ).catch(() => ({ ok: false, data: null }));

  const idTokenIdentity = extractIdentityFromIdToken(tokenRes.data.id_token);
  const resolvedSub =
    (userInfoRes.ok && typeof userInfoRes.data?.sub === "string"
      ? userInfoRes.data.sub.trim()
      : "") ||
    idTokenIdentity?.sub ||
    "";
  const resolvedEmail =
    (userInfoRes.ok && typeof userInfoRes.data?.email === "string"
      ? userInfoRes.data.email.trim().toLowerCase()
      : "") ||
    idTokenIdentity?.email ||
    "";

  if (!resolvedSub || !resolvedEmail) {
    if (existingIntegration && !hasStoredRefreshToken) {
      existingIntegration.status = "error";
      existingIntegration.lastErrorCode = "GOOGLE_IDENTITY_UNAVAILABLE";
      existingIntegration.lastErrorMessage =
        "Could not verify the connected Google account email and identity.";
      await existingIntegration.save();
    }

    return {
      redirectUrl: buildReturnRedirectUrl(stateDoc.returnOrigin, {
        status: "error",
        reason: "google_identity_unavailable",
      }),
    };
  }

  const googleSub = resolvedSub;
  const googleEmail = resolvedEmail;
  const newRefreshToken =
    typeof tokenRes.data.refresh_token === "string"
      ? tokenRes.data.refresh_token.trim()
      : "";

  let encryptedPayload = null;

  if (newRefreshToken) {
    encryptedPayload = encryptToken(newRefreshToken, {
      instituteId: stateDoc.instituteId,
    });
  } else {
    const sameGoogleAccount =
      Boolean(existingIntegration?.connectedGoogleSub) &&
      existingIntegration.connectedGoogleSub === googleSub;

    if (!hasStoredRefreshToken || !sameGoogleAccount) {
      if (existingIntegration && !hasStoredRefreshToken) {
        existingIntegration.status = "reconnect_required";
        existingIntegration.lastErrorCode = "REFRESH_TOKEN_MISSING";
        existingIntegration.lastErrorMessage =
          "Google did not return an offline refresh token. Please reconnect and grant consent.";
        await existingIntegration.save();
      }

      return {
        redirectUrl: buildReturnRedirectUrl(stateDoc.returnOrigin, {
          status: "error",
          reason:
            hasStoredRefreshToken && !sameGoogleAccount
              ? "account_mismatch_reconnect_required"
              : "refresh_token_missing",
        }),
      };
    }
  }

  const integration =
    existingIntegration ||
    new GoogleMeetIntegration({
      instituteId: stateDoc.instituteId,
    });

  integration.status = "connected";
  integration.connectedGoogleEmail = googleEmail;
  integration.connectedGoogleSub = googleSub;
  integration.grantedScopes = grantedScopes;
  integration.connectedBy = stateDoc.initiatedByUserId;
  integration.connectedAt = new Date();
  integration.lastErrorCode = "";
  integration.lastErrorMessage = "";

  if (encryptedPayload) {
    integration.encryptedRefreshToken = encryptedPayload.encryptedRefreshToken;
    integration.tokenIv = encryptedPayload.tokenIv;
    integration.tokenAuthTag = encryptedPayload.tokenAuthTag;
    integration.encryptionKeyVersion = encryptedPayload.encryptionKeyVersion;
  }

  await integration.save();

  return {
    redirectUrl: buildReturnRedirectUrl(stateDoc.returnOrigin, {
      status: "connected",
    }),
  };
};

export const getValidGoogleMeetAccessToken = async (
  { instituteId },
  { fetchImpl = fetch } = {}
) => {
  const integration = await GoogleMeetIntegration.findOne({
    instituteId,
  }).select(
    "+encryptedRefreshToken +tokenIv +tokenAuthTag +encryptionKeyVersion +connectedGoogleSub"
  );

  if (
    !integration ||
    integration.status === "disconnected" ||
    (["connecting", "error"].includes(integration.status) &&
      !integration.encryptedRefreshToken)
  ) {
    throw new GoogleOAuthError(
      "Google Meet is not connected for this institute.",
      {
        statusCode: 412,
        code: "GOOGLE_MEET_NOT_CONNECTED",
      }
    );
  }

  if (integration.status === "reconnect_required") {
    throw new GoogleOAuthError(
      "Google Meet authorization has expired or been revoked. Reconnect your Google account.",
      {
        statusCode: 409,
        code: "GOOGLE_MEET_RECONNECT_REQUIRED",
      }
    );
  }

  if (!integration.encryptedRefreshToken) {
    integration.status = "reconnect_required";
    integration.lastErrorCode = "REFRESH_TOKEN_MISSING";
    integration.lastErrorMessage =
      "Stored Google credentials are missing. Reconnect your Google account.";
    await integration.save();

    throw new GoogleOAuthError(
      "Stored Google credentials are missing. Reconnect your Google account.",
      {
        statusCode: 409,
        code: "GOOGLE_MEET_RECONNECT_REQUIRED",
      }
    );
  }

  let refreshToken;
  try {
    refreshToken = decryptToken(
      {
        encryptedRefreshToken: integration.encryptedRefreshToken,
        tokenIv: integration.tokenIv,
        tokenAuthTag: integration.tokenAuthTag,
        encryptionKeyVersion: integration.encryptionKeyVersion,
      },
      { instituteId }
    );
  } catch (error) {
    if (error instanceof TokenCryptoError) {
      integration.status = "reconnect_required";
      integration.lastErrorCode = error.code;
      integration.lastErrorMessage =
        "Stored Google credentials could not be decrypted. Reconnect your Google account.";
      await integration.save();
    }
    throw error;
  }

  const config = getGoogleOAuthConfig();
  const refreshParams = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });

  const tokenRes = await fetchJsonWithTimeout(
    fetchImpl,
    GOOGLE_TOKEN_ENDPOINT,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: refreshParams.toString(),
    }
  );

  if (!tokenRes.ok || !tokenRes.data?.access_token) {
    const googleError = String(tokenRes.data?.error || "").toLowerCase();
    const isRevoked =
      googleError === "invalid_grant" ||
      tokenRes.status === 400 ||
      tokenRes.status === 401;

    integration.status = isRevoked ? "reconnect_required" : "error";
    integration.lastErrorCode = isRevoked
      ? "GOOGLE_TOKEN_REVOKED"
      : "GOOGLE_TOKEN_REFRESH_FAILED";
    integration.lastErrorMessage = isRevoked
      ? "Google authorization expired or was revoked. Reconnect your Google account."
      : "Unable to refresh Google access token right now.";
    await integration.save();

    throw new GoogleOAuthError(integration.lastErrorMessage, {
      statusCode: isRevoked ? 409 : 502,
      code: isRevoked
        ? "GOOGLE_MEET_RECONNECT_REQUIRED"
        : "GOOGLE_TOKEN_REFRESH_FAILED",
    });
  }

  if (integration.status !== "connected") {
    integration.status = "connected";
  }
  integration.lastTokenRefreshAt = new Date();
  integration.lastErrorCode = "";
  integration.lastErrorMessage = "";
  await integration.save();

  return {
    accessToken: tokenRes.data.access_token,
    integration: serializeGoogleMeetIntegration(integration),
  };
};

export const disconnectGoogleMeetService = async (
  { instituteId, adminUserId },
  { fetchImpl = fetch } = {}
) => {
  const integration = await GoogleMeetIntegration.findOne({
    instituteId,
  }).select(
    "+encryptedRefreshToken +tokenIv +tokenAuthTag +encryptionKeyVersion +connectedGoogleSub"
  );

  if (!integration) {
    return serializeGoogleMeetIntegration(null);
  }

  if (integration.encryptedRefreshToken) {
    try {
      const refreshToken = decryptToken(
        {
          encryptedRefreshToken: integration.encryptedRefreshToken,
          tokenIv: integration.tokenIv,
          tokenAuthTag: integration.tokenAuthTag,
          encryptionKeyVersion: integration.encryptionKeyVersion,
        },
        { instituteId }
      );

      await fetchJsonWithTimeout(
        fetchImpl,
        GOOGLE_REVOKE_ENDPOINT,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ token: refreshToken }).toString(),
        },
        5000
      ).catch(() => null);
    } catch {
      // Best-effort remote revocation; local credentials are always cleared.
    }
  }

  integration.status = "disconnected";
  integration.connectedGoogleEmail = "";
  integration.connectedGoogleSub = "";
  integration.grantedScopes = [];
  integration.encryptedRefreshToken = "";
  integration.tokenIv = "";
  integration.tokenAuthTag = "";
  integration.disconnectedBy = adminUserId || null;
  integration.disconnectedAt = new Date();
  integration.lastErrorCode = "";
  integration.lastErrorMessage = "";

  await integration.save();

  return serializeGoogleMeetIntegration(integration);
};
