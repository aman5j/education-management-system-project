
const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL =
  "https://openidconnect.googleapis.com/v1/userinfo";
const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";

export const GOOGLE_DRIVE_SCOPE =
  "https://www.googleapis.com/auth/drive.file";

export const getGoogleDriveOAuthConfig = () => {
  const clientId = process.env.GOOGLE_DRIVE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_DRIVE_CLIENT_SECRET?.trim();
  const redirectUri = process.env.GOOGLE_DRIVE_REDIRECT_URI?.trim();

  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error("GOOGLE_DRIVE_OAUTH_NOT_CONFIGURED");
  }

  let parsedRedirect;

  try {
    parsedRedirect = new URL(redirectUri);
  } catch {
    throw new Error("GOOGLE_DRIVE_REDIRECT_URI_INVALID");
  }

  if (
    parsedRedirect.username ||
    parsedRedirect.password ||
    (process.env.NODE_ENV === "production" &&
      parsedRedirect.protocol !== "https:")
  ) {
    throw new Error("GOOGLE_DRIVE_REDIRECT_URI_INVALID");
  }

  return { clientId, clientSecret, redirectUri };
};

export const buildGoogleDriveAuthorizationUrl = ({
  state,
  codeChallenge,
}) => {
  const config = getGoogleDriveOAuthConfig();

  const url = new URL(GOOGLE_AUTH_URL);

  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: `openid email ${GOOGLE_DRIVE_SCOPE}`,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  }).toString();

  return url.toString();
};

export const exchangeGoogleDriveAuthorizationCode = async ({
  code,
  codeVerifier,
}) => {
  const config = getGoogleDriveOAuthConfig();

  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      grant_type: "authorization_code",
      code_verifier: codeVerifier,
    }),
    signal: AbortSignal.timeout(15000),
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok || !result.access_token) {
    const error = new Error("GOOGLE_TOKEN_EXCHANGE_FAILED");
    error.code = "GOOGLE_TOKEN_EXCHANGE_FAILED";
    throw error;
  }

  return result;
};

export const getGoogleDriveAccountProfile = async (accessToken) => {
  const response = await fetch(GOOGLE_USERINFO_URL, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    signal: AbortSignal.timeout(15000),
  });

  const profile = await response.json().catch(() => ({}));

  if (
    !response.ok ||
    !profile.email ||
    profile.email_verified !== true
  ) {
    const error = new Error("GOOGLE_ACCOUNT_VERIFICATION_FAILED");
    error.code = "GOOGLE_ACCOUNT_VERIFICATION_FAILED";
    throw error;
  }

  return {
    email: String(profile.email).trim().toLowerCase(),
    googleUserId: String(profile.sub || ""),
  };
};

export const revokeGoogleDriveToken = async (token) => {
  if (!token) return;

  const response = await fetch(GOOGLE_REVOKE_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ token }),
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    const error = new Error("GOOGLE_TOKEN_REVOCATION_FAILED");
    error.code = "GOOGLE_TOKEN_REVOCATION_FAILED";
    throw error;
  }
};
