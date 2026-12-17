export const GOOGLE_MEET_API_BASE = "https://meet.googleapis.com/v2";

export const GOOGLE_MEET_SPACES_ENDPOINT = `${GOOGLE_MEET_API_BASE}/spaces`;

export const GOOGLE_MEET_ALLOWED_ACCESS_TYPES = Object.freeze([
  "OPEN",
  "TRUSTED",
  "RESTRICTED",
]);

export const GOOGLE_MEET_ALLOWED_MEMBER_ROLES = Object.freeze(["COHOST"]);

const DEFAULT_MEET_TIMEOUT_MS = 12000;
const SPACE_NAME_REGEX = /^spaces\/[a-zA-Z0-9_-]+$/;
const MEMBER_NAME_REGEX = /^spaces\/[a-zA-Z0-9_-]+\/members\/[a-zA-Z0-9_.-]+$/;
const EMAIL_BASIC_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

const requireAccessToken = (accessToken) => {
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
  return token;
};

const isPlainObject = (value) =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

export const validateMeetSpaceName = (spaceName) => {
  const normalized = typeof spaceName === "string" ? spaceName.trim() : "";
  if (!normalized || !SPACE_NAME_REGEX.test(normalized)) {
    throw new GoogleMeetClientError(
      "A valid Google Meet spaceName (spaces/{space}) is required.",
      {
        statusCode: 400,
        code: "INVALID_GOOGLE_MEET_SPACE_NAME",
        outcomeCertainty: "definite_failure",
      }
    );
  }
  return normalized;
};

export const validateMeetMemberName = (memberName) => {
  const normalized = typeof memberName === "string" ? memberName.trim() : "";
  const memberSegment = normalized.split("/")[3] || "";
  if (
    !normalized ||
    !MEMBER_NAME_REGEX.test(normalized) ||
    memberSegment === "." ||
    memberSegment === ".."
  ) {
    throw new GoogleMeetClientError(
      "A valid Google Meet memberName (spaces/{space}/members/{member}) is required.",
      {
        statusCode: 400,
        code: "INVALID_GOOGLE_MEET_MEMBER_NAME",
        outcomeCertainty: "definite_failure",
      }
    );
  }
  return normalized;
};

export const normalizeMeetMemberEmail = (email) => {
  const normalized = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (
    !normalized ||
    normalized.length > 254 ||
    normalized.includes("..") ||
    !EMAIL_BASIC_REGEX.test(normalized)
  ) {
    throw new GoogleMeetClientError(
      "A valid member email address is required.",
      {
        statusCode: 400,
        code: "INVALID_GOOGLE_MEET_MEMBER_EMAIL",
        outcomeCertainty: "definite_failure",
      }
    );
  }

  const [localPart, domainPart] = normalized.split("@");
  if (
    !localPart ||
    !domainPart ||
    localPart.startsWith(".") ||
    localPart.endsWith(".") ||
    domainPart.startsWith(".") ||
    domainPart.endsWith(".") ||
    domainPart.startsWith("-") ||
    domainPart.endsWith("-")
  ) {
    throw new GoogleMeetClientError(
      "A valid member email address is required.",
      {
        statusCode: 400,
        code: "INVALID_GOOGLE_MEET_MEMBER_EMAIL",
        outcomeCertainty: "definite_failure",
      }
    );
  }

  return normalized;
};

export const validateMeetMemberRole = (role = "COHOST") => {
  const normalized =
    role === undefined
      ? "COHOST"
      : typeof role === "string"
        ? role.trim().toUpperCase()
        : "";

  if (!GOOGLE_MEET_ALLOWED_MEMBER_ROLES.includes(normalized)) {
    throw new GoogleMeetClientError(
      `Unsupported Google Meet member role: "${String(role)}". Only COHOST is allowed.`,
      {
        statusCode: 400,
        code: "INVALID_GOOGLE_MEET_MEMBER_ROLE",
        outcomeCertainty: "definite_failure",
      }
    );
  }

  return normalized;
};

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

const executeGoogleMeetRequest = async (
  {
    url,
    method = "GET",
    accessToken,
    body,
    unknownErrorCode = "GOOGLE_MEET_MEMBER_OPERATION_UNKNOWN",
    timeoutMessage,
    networkErrorMessage,
    malformedMessage = "Google Meet API returned a malformed response; outcome is uncertain.",
    errorMessages = {},
    allowEmptyResponse = false,
  },
  { fetchImpl = fetch, timeoutMs = DEFAULT_MEET_TIMEOUT_MS } = {}
) => {
  const token = requireAccessToken(accessToken);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const headers = {
    Authorization: `Bearer ${token}`,
  };
  let serializedBody;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    serializedBody = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetchImpl(url, {
      method,
      headers,
      ...(serializedBody !== undefined ? { body: serializedBody } : {}),
      signal: controller.signal,
    });
  } catch (error) {
    const isAbort = error?.name === "AbortError";
    throw new GoogleMeetClientError(
      isAbort ? timeoutMessage : networkErrorMessage,
      {
        statusCode: isAbort ? 504 : 502,
        code: unknownErrorCode,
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
    throw new GoogleMeetClientError(malformedMessage, {
      statusCode: 502,
      code: unknownErrorCode,
      outcomeCertainty: "uncertain",
    });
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
          reason.includes("rate_limit") ||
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
        errorMessages.forbidden ||
          "Google account lacks permission or supported capability for this Google Meet operation.",
        {
          statusCode: 403,
          code: "GOOGLE_MEET_FORBIDDEN",
          outcomeCertainty: "definite_failure",
        }
      );
    }

    if (response.status === 404 && errorMessages.notFound) {
      throw new GoogleMeetClientError(errorMessages.notFound, {
        statusCode: 404,
        code: "GOOGLE_MEET_NOT_FOUND",
        outcomeCertainty: "definite_failure",
      });
    }

    if (response.status === 409 && errorMessages.conflict) {
      throw new GoogleMeetClientError(errorMessages.conflict, {
        statusCode: 409,
        code: "GOOGLE_MEET_MEMBER_CONFLICT",
        outcomeCertainty: "definite_failure",
      });
    }

    if (response.status === 400) {
      throw new GoogleMeetClientError(
        errorMessages.badRequest || "Google Meet rejected the request.",
        {
          statusCode: 400,
          code: "GOOGLE_MEET_INVALID_REQUEST",
          outcomeCertainty: "definite_failure",
        }
      );
    }

    if (response.status >= 500) {
      throw new GoogleMeetClientError(
        errorMessages.serverError ||
          "Google Meet service encountered a server error; outcome is uncertain.",
        {
          statusCode: 502,
          code: unknownErrorCode,
          outcomeCertainty: "uncertain",
        }
      );
    }

    throw new GoogleMeetClientError(
      errorMessages.fallback || "Google Meet API request failed.",
      {
        statusCode: 502,
        code: "GOOGLE_MEET_API_ERROR",
        outcomeCertainty: "definite_failure",
      }
    );
  }

  if (allowEmptyResponse && !rawText) {
    return null;
  }

  if (!isPlainObject(parsedBody)) {
    throw new GoogleMeetClientError(malformedMessage, {
      statusCode: 502,
      code: unknownErrorCode,
      outcomeCertainty: "uncertain",
    });
  }

  return parsedBody;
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
  requireAccessToken(accessToken);
  const resolvedAccessType = resolveConfiguredGoogleMeetAccessType(accessType);

  const parsedBody = await executeGoogleMeetRequest(
    {
      url: GOOGLE_MEET_SPACES_ENDPOINT,
      method: "POST",
      accessToken,
      body: {
        config: {
          accessType: resolvedAccessType,
        },
      },
      unknownErrorCode: "GOOGLE_MEET_PROVISIONING_UNKNOWN",
      timeoutMessage:
        "Google Meet space creation timed out; outcome is uncertain.",
      networkErrorMessage:
        "Network error while creating Google Meet space; outcome is uncertain.",
      errorMessages: {
        forbidden:
          "Google account lacks permission to create Google Meet spaces.",
        badRequest: "Google Meet rejected the space configuration request.",
        serverError:
          "Google Meet service encountered a server error; outcome is uncertain.",
        fallback: "Google Meet space creation failed.",
      },
    },
    { fetchImpl, timeoutMs }
  );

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
    !SPACE_NAME_REGEX.test(spaceName) ||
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

/**
 * Calls Google Meet REST API v2 spaces.members.create.
 *
 * Assigns a COHOST member to an existing meeting space using email + role="COHOST".
 * Never retries after an uncertain network/timeout/5xx failure.
 */
export const createMeetSpaceMember = async (
  { accessToken, spaceName, email, role = "COHOST" } = {},
  { fetchImpl = fetch, timeoutMs = DEFAULT_MEET_TIMEOUT_MS } = {}
) => {
  requireAccessToken(accessToken);
  const validatedSpaceName = validateMeetSpaceName(spaceName);
  const normalizedEmail = normalizeMeetMemberEmail(email);
  const validatedRole = validateMeetMemberRole(role);

  const parsedBody = await executeGoogleMeetRequest(
    {
      url: `${GOOGLE_MEET_API_BASE}/${validatedSpaceName}/members`,
      method: "POST",
      accessToken,
      body: {
        email: normalizedEmail,
        role: validatedRole,
      },
      unknownErrorCode: "GOOGLE_MEET_MEMBER_OPERATION_UNKNOWN",
      timeoutMessage:
        "Google Meet member creation timed out; outcome is uncertain.",
      networkErrorMessage:
        "Network error while creating Google Meet member; outcome is uncertain.",
      errorMessages: {
        badRequest: "Google Meet rejected the space member request.",
        forbidden:
          "Google account lacks permission or supported Workspace capability to manage meeting co-hosts.",
        notFound: "Google Meet space was not found.",
        conflict:
          "Google Meet member already exists or conflicts with an existing membership.",
        serverError:
          "Google Meet service encountered a server error; outcome is uncertain.",
        fallback: "Google Meet space member creation failed.",
      },
    },
    { fetchImpl, timeoutMs }
  );

  const memberName =
    typeof parsedBody.name === "string" ? parsedBody.name.trim() : "";
  const memberSegment = memberName.split("/")[3] || "";
  if (
    !memberName ||
    !MEMBER_NAME_REGEX.test(memberName) ||
    memberSegment === "." ||
    memberSegment === ".." ||
    !memberName.startsWith(`${validatedSpaceName}/members/`)
  ) {
    throw new GoogleMeetClientError(
      "Google Meet API response was missing a valid member resource name; outcome is uncertain.",
      {
        statusCode: 502,
        code: "GOOGLE_MEET_MEMBER_OPERATION_UNKNOWN",
        outcomeCertainty: "uncertain",
      }
    );
  }

  const returnedRole =
    typeof parsedBody.role === "string"
      ? parsedBody.role.trim().toUpperCase()
      : "";
  if (returnedRole !== "COHOST") {
    throw new GoogleMeetClientError(
      "Google Meet API response did not confirm COHOST role for the member; outcome is uncertain.",
      {
        statusCode: 502,
        code: "GOOGLE_MEET_MEMBER_ROLE_UNVERIFIED",
        outcomeCertainty: "uncertain",
      }
    );
  }

  const returnedEmail =
    typeof parsedBody.email === "string" && parsedBody.email.trim()
      ? parsedBody.email.trim().toLowerCase()
      : normalizedEmail;

  return {
    memberName,
    spaceName: validatedSpaceName,
    email: returnedEmail,
    role: "COHOST",
    user: typeof parsedBody.user === "string" ? parsedBody.user.trim() : "",
  };
};

/**
 * Calls Google Meet REST API v2 spaces.members.list.
 */
export const listMeetSpaceMembers = async (
  { accessToken, spaceName, pageSize, pageToken } = {},
  { fetchImpl = fetch, timeoutMs = DEFAULT_MEET_TIMEOUT_MS } = {}
) => {
  requireAccessToken(accessToken);
  const validatedSpaceName = validateMeetSpaceName(spaceName);

  const requestUrl = new URL(`${GOOGLE_MEET_API_BASE}/${validatedSpaceName}/members`);
  if (pageSize !== undefined && pageSize !== null && pageSize !== "") {
    const numericPageSize = Number(pageSize);
    if (!Number.isInteger(numericPageSize) || numericPageSize <= 0) {
      throw new GoogleMeetClientError(
        "Google Meet pageSize must be a positive integer.",
        {
          statusCode: 400,
          code: "INVALID_GOOGLE_MEET_PAGINATION",
          outcomeCertainty: "definite_failure",
        }
      );
    }
    requestUrl.searchParams.set("pageSize", String(numericPageSize));
  }
  if (typeof pageToken === "string" && pageToken.trim()) {
    requestUrl.searchParams.set("pageToken", pageToken.trim());
  }

  const parsedBody = await executeGoogleMeetRequest(
    {
      url: requestUrl.toString(),
      method: "GET",
      accessToken,
      unknownErrorCode: "GOOGLE_MEET_MEMBER_OPERATION_UNKNOWN",
      timeoutMessage:
        "Google Meet member listing timed out; outcome is uncertain.",
      networkErrorMessage:
        "Network error while listing Google Meet members; outcome is uncertain.",
      errorMessages: {
        badRequest: "Google Meet rejected the space member list request.",
        forbidden:
          "Google account lacks permission or supported Workspace capability to list meeting members.",
        notFound: "Google Meet space was not found.",
        conflict: "Google Meet space member list request conflicted.",
        serverError:
          "Google Meet service encountered a server error; outcome is uncertain.",
        fallback: "Google Meet space member listing failed.",
      },
    },
    { fetchImpl, timeoutMs }
  );

  if (parsedBody.members !== undefined && !Array.isArray(parsedBody.members)) {
    throw new GoogleMeetClientError(
      "Google Meet API returned a malformed members list; outcome is uncertain.",
      {
        statusCode: 502,
        code: "GOOGLE_MEET_MEMBER_OPERATION_UNKNOWN",
        outcomeCertainty: "uncertain",
      }
    );
  }

  const members = (parsedBody.members || []).map((entry) => {
    if (!isPlainObject(entry)) {
      throw new GoogleMeetClientError(
        "Google Meet API returned a malformed member entry; outcome is uncertain.",
        {
          statusCode: 502,
          code: "GOOGLE_MEET_MEMBER_OPERATION_UNKNOWN",
          outcomeCertainty: "uncertain",
        }
      );
    }

    return {
      memberName: typeof entry.name === "string" ? entry.name.trim() : "",
      email:
        typeof entry.email === "string"
          ? entry.email.trim().toLowerCase()
          : "",
      role:
        typeof entry.role === "string" && entry.role.trim()
          ? entry.role.trim().toUpperCase()
          : "ROLE_UNSPECIFIED",
      user: typeof entry.user === "string" ? entry.user.trim() : "",
    };
  });

  return {
    spaceName: validatedSpaceName,
    members,
    nextPageToken:
      typeof parsedBody.nextPageToken === "string"
        ? parsedBody.nextPageToken.trim()
        : "",
  };
};

/**
 * Calls Google Meet REST API v2 spaces.members.delete.
 * Never retries after an uncertain network/timeout/5xx failure.
 */
export const deleteMeetSpaceMember = async (
  { accessToken, memberName } = {},
  { fetchImpl = fetch, timeoutMs = DEFAULT_MEET_TIMEOUT_MS } = {}
) => {
  requireAccessToken(accessToken);
  const validatedMemberName = validateMeetMemberName(memberName);

  await executeGoogleMeetRequest(
    {
      url: `${GOOGLE_MEET_API_BASE}/${validatedMemberName}`,
      method: "DELETE",
      accessToken,
      allowEmptyResponse: true,
      unknownErrorCode: "GOOGLE_MEET_MEMBER_OPERATION_UNKNOWN",
      timeoutMessage:
        "Google Meet member removal timed out; outcome is uncertain.",
      networkErrorMessage:
        "Network error while removing Google Meet member; outcome is uncertain.",
      errorMessages: {
        badRequest: "Google Meet rejected the space member removal request.",
        forbidden:
          "Google account lacks permission or supported Workspace capability to remove meeting members.",
        notFound: "Google Meet member or space was not found.",
        conflict:
          "Google Meet member removal conflicted with current space state.",
        serverError:
          "Google Meet service encountered a server error; outcome is uncertain.",
        fallback: "Google Meet space member removal failed.",
      },
    },
    { fetchImpl, timeoutMs }
  );

  return {
    deleted: true,
    memberName: validatedMemberName,
  };
};
