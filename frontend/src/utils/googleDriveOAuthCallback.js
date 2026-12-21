const CALLBACK_PARAM_STATUS = "google_drive";
const CALLBACK_PARAM_ERROR = "google_drive_error";
const GOOGLE_OAUTH_HOSTNAME = "accounts.google.com";

export const isValidGoogleAuthorizationUrl = (value) => {
  if (typeof value !== "string" || !value.trim()) {
    return false;
  }

  let parsed;

  try {
    parsed = new URL(value.trim());
  } catch {
    return false;
  }

  return (
    parsed.protocol === "https:" &&
    parsed.hostname.toLowerCase() === GOOGLE_OAUTH_HOSTNAME &&
    !parsed.username &&
    !parsed.password
  );
};

const SAFE_OAUTH_ERROR_MESSAGES = Object.freeze({
  access_denied:
    "Google Drive authorization was cancelled or denied.",
  GOOGLE_TOKEN_EXCHANGE_FAILED:
    "Unable to complete Google Drive authorization. Please try connecting again.",
  GOOGLE_ACCOUNT_VERIFICATION_FAILED:
    "The selected Google account email could not be verified. Please try again with a verified Google account.",
  GOOGLE_DRIVE_OAUTH_NOT_CONFIGURED:
    "Google Drive integration is not configured on the server yet. Please contact the platform administrator.",
  GOOGLE_DRIVE_REDIRECT_URI_INVALID:
    "Google Drive OAuth redirect configuration is invalid. Please contact the platform administrator.",
  oauth_failed:
    "Google Drive connection could not be completed. Please try again.",
});

const DEFAULT_OAUTH_ERROR_MESSAGE =
  "Google Drive connection failed. Please try again.";

export const getSafeGoogleDriveErrorMessage = (errorCode) => {
  if (typeof errorCode !== "string") {
    return DEFAULT_OAUTH_ERROR_MESSAGE;
  }

  const normalized = errorCode.trim();

  if (Object.hasOwn(SAFE_OAUTH_ERROR_MESSAGES, normalized)) {
    return SAFE_OAUTH_ERROR_MESSAGES[normalized];
  }

  return DEFAULT_OAUTH_ERROR_MESSAGE;
};

export const extractGoogleDriveCallback = (search = "") => {
  const params = new URLSearchParams(search || "");

  if (!params.has(CALLBACK_PARAM_STATUS) && !params.has(CALLBACK_PARAM_ERROR)) {
    return {
      hasCallback: false,
      status: "",
      errorCode: "",
      cleanSearch: search || "",
    };
  }

  const rawStatus = params.get(CALLBACK_PARAM_STATUS) || "";
  const status = rawStatus === "connected" || rawStatus === "error"
    ? rawStatus
    : "error";
  const errorCode = status === "error"
    ? params.get(CALLBACK_PARAM_ERROR) || "oauth_failed"
    : "";

  params.delete(CALLBACK_PARAM_STATUS);
  params.delete(CALLBACK_PARAM_ERROR);

  const nextQuery = params.toString();

  return {
    hasCallback: true,
    status,
    errorCode,
    cleanSearch: nextQuery ? `?${nextQuery}` : "",
  };
};
