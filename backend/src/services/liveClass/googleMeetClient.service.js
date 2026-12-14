export const GOOGLE_MEET_SPACES_ENDPOINT =
  "https://meet.googleapis.com/v2/spaces";

export const GOOGLE_MEET_ALLOWED_ACCESS_TYPES = Object.freeze([
  "OPEN",
  "TRUSTED",
  "RESTRICTED",
]);

const DEFAULT_MEET_TIMEOUT_MS = 12000;

export class GoogleMeetClientError extends Error {
  constructor(
    message,
    {
      statusCode = 502,
      code = "GOOGLE_MEET_CLIENT_ERROR",
      outcomeCertainty = "definite_failure",
    } = {}
  ) {
    super(message);
    this.name = "GoogleMeetClientError";
    this.statusCode = statusCode;
    this.code = code;
    this.outcomeCertainty = outcomeCertainty;
  }
}

export const resolveConfiguredGoogleMeetAccessType = (overrideAccessType) => {
  const candidate = String(
    overrideAccessType ||
      process.env.GOOGLE_MEET_DEFAULT_ACCESS_TYPE ||
      "TRUSTED"
  )
    .trim()
    .toUpperCase();

  if (!GOOGLE_MEET_ALLOWED_ACCESS_TYPES.includes(candidate)) {
    throw new GoogleMeetClientError(
      `Unsupported Google Meet accessType: "${candidate}".`,
      {
        statusCode: 400,
        code: "INVALID_GOOGLE_MEET_ACCESS_TYPE",
        outcomeCertainty: "definite_failure",
      }
    );
  }

  return candidate;
};

const extractGoogleErrorReason = (payload) => {
  const details = Array.isArray(payload?.error?.details)
    ? payload.error.details
    : [];

  for (const detail of details) {
    if (typeof detail?.reason === "string" && detail.reason.trim()) {
      return detail.reason.trim();
    }
  }

  const errors = Array.isArray(payload?.error?.errors)
    ? payload.error.errors
    : [];

  for (const entry of errors) {
    if (typeof entry?.reason === "string" && entry.reason.trim()) {
      return entry.reason.trim();
    }
  }

  return typeof payload?.error?.status === "string"
    ? payload.error.status.trim()
    : "";
};

/**
 * Calls Google Meet REST API v2 spaces.create.
 *
 * Never logs accessToken or Authorization headers.
 * Distinguishes definite pre-creation failures from uncertain outcomes
 * (timeouts, network failures, 5xx, or malformed 2xx payloads).
 */
export const createMeetSpace = async (
  { accessToken, accessType } = {},
  { fetchImpl = fetch, timeoutMs = DEFAULT_MEET_TIMEOUT_MS } = {}
) => {
  const token = typeof accessToken === "string" ? accessToken.trim() : "";
  if (!token) {
    throw new GoogleMeetClientError(
      "A valid Google Meet access token is required.",
      {
        statusCode: 401,
        code: "GOOGLE_MEET_AUTH_MISSING",
        outcomeCertainty: "definite_failure",
      }
    );
  }

  const resolvedAccessType = resolveConfiguredGoogleMeetAccessType(accessType);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response;
  try {
    response = await fetchImpl(GOOGLE_MEET_SPACES_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        config: {
          accessType: resolvedAccessType,
        },
      }),
      signal: controller.signal,
    });
  } catch (error) {
    const isAbort = error?.name === "AbortError";
    throw new GoogleMeetClientError(
      isAbort
        ? "Google Meet space creation timed out; outcome is uncertain."
        : "Network error while creating Google Meet space; outcome is uncertain.",
      {
        statusCode: isAbort ? 504 : 502,
        code: "GOOGLE_MEET_PROVISIONING_UNKNOWN",
        outcomeCertainty: "uncertain",
      }
    );
  } finally {
    clearTimeout(timer);
  }

  let rawText = "";
  let parsedBody = null;
  try {
    rawText = await response.text();
    parsedBody = rawText ? JSON.parse(rawText) : null;
  } catch {
    throw new GoogleMeetClientError(
      "Google Meet API returned a malformed response; outcome is uncertain.",
      {
        statusCode: 502,
        code: "GOOGLE_MEET_PROVISIONING_UNKNOWN",
        outcomeCertainty: "uncertain",
      }
    );
  }

  if (!response.ok) {
    const reason = extractGoogleErrorReason(parsedBody).toLowerCase();

    if (response.status === 401) {
      throw new GoogleMeetClientError(
        "Google authorization was rejected. Please reconnect your Google account.",
        {
          statusCode: 401,
          code: "GOOGLE_MEET_RECONNECT_REQUIRED",
          outcomeCertainty: "definite_failure",
        }
      );
    }

    if (
      response.status === 429 ||
      (response.status === 403 &&
        (reason.includes("ratelimit") ||
          reason.includes("quota") ||
          reason.includes("resource_exhausted")))
    ) {
      throw new GoogleMeetClientError(
        "Google Meet API quota limit reached. Please retry later.",
        {
          statusCode: 429,
          code: "GOOGLE_MEET_QUOTA_EXCEEDED",
          outcomeCertainty: "definite_failure",
        }
      );
    }

    if (response.status === 403) {
      throw new GoogleMeetClientError(
        "Google account lacks permission to create Google Meet spaces.",
        {
          statusCode: 403,
          code: "GOOGLE_MEET_FORBIDDEN",
          outcomeCertainty: "definite_failure",
        }
      );
    }

    if (response.status === 400) {
      throw new GoogleMeetClientError(
        "Google Meet rejected the space configuration request.",
        {
          statusCode: 400,
          code: "GOOGLE_MEET_INVALID_REQUEST",
          outcomeCertainty: "definite_failure",
        }
      );
    }

    if (response.status >= 500) {
      throw new GoogleMeetClientError(
        "Google Meet service encountered a server error; outcome is uncertain.",
        {
          statusCode: 502,
          code: "GOOGLE_MEET_PROVISIONING_UNKNOWN",
          outcomeCertainty: "uncertain",
        }
      );
    }

    throw new GoogleMeetClientError(
      "Google Meet space creation failed.",
      {
        statusCode: 502,
        code: "GOOGLE_MEET_API_ERROR",
        outcomeCertainty: "definite_failure",
      }
    );
  }

  const spaceName =
    typeof parsedBody?.name === "string" ? parsedBody.name.trim() : "";
  const meetingUri =
    typeof parsedBody?.meetingUri === "string"
      ? parsedBody.meetingUri.trim()
      : "";
  const meetingCode =
    typeof parsedBody?.meetingCode === "string"
      ? parsedBody.meetingCode.trim()
      : "";

  if (
    !spaceName ||
    !/^spaces\/[a-zA-Z0-9_-]+$/.test(spaceName) ||
    !meetingUri ||
    !/^https:\/\/meet\.google\.com\//i.test(meetingUri)
  ) {
    throw new GoogleMeetClientError(
      "Google Meet API response was missing a valid space name or meeting URI; outcome is uncertain.",
      {
        statusCode: 502,
        code: "GOOGLE_MEET_PROVISIONING_UNKNOWN",
        outcomeCertainty: "uncertain",
      }
    );
  }

  return {
    spaceName,
    meetingUri,
    meetingCode,
    accessType:
      typeof parsedBody?.config?.accessType === "string" &&
      GOOGLE_MEET_ALLOWED_ACCESS_TYPES.includes(parsedBody.config.accessType)
        ? parsedBody.config.accessType
        : resolvedAccessType,
  };
};
