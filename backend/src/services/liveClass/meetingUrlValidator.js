import { LiveClassPolicyError } from "./liveClassErrors.js";

export const LIVE_CLASS_MEETING_MODES = Object.freeze(["manual", "provider"]);

export const LIVE_CLASS_MEETING_PLATFORMS = Object.freeze([
  "google_meet",
  "zoom",
  "microsoft_teams",
  "other",
]);

export const LIVE_CLASS_MEETING_PLATFORM_LABELS = Object.freeze({
  google_meet: "Google Meet",
  zoom: "Zoom",
  microsoft_teams: "Microsoft Teams",
  other: "Other",
});

export const LIVE_CLASS_MEETING_PLATFORM_OPTIONS = Object.freeze(
  LIVE_CLASS_MEETING_PLATFORMS.map((value) =>
    Object.freeze({
      value,
      label: LIVE_CLASS_MEETING_PLATFORM_LABELS[value],
    })
  )
);

const MAX_MEETING_URL_LENGTH = 2048;

const isZoomHostname = (hostname) =>
  hostname === "zoom.us" ||
  hostname.endsWith(".zoom.us") ||
  hostname === "zoom.com" ||
  hostname.endsWith(".zoom.com") ||
  hostname === "zoomgov.com" ||
  hostname.endsWith(".zoomgov.com");

const isTeamsHostname = (hostname) =>
  hostname === "teams.microsoft.com" ||
  hostname.endsWith(".teams.microsoft.com") ||
  hostname === "teams.live.com" ||
  hostname.endsWith(".teams.live.com") ||
  hostname === "teams.microsoft.us" ||
  hostname.endsWith(".teams.microsoft.us");

export const getMeetingPlatformLabel = (platform) =>
  LIVE_CLASS_MEETING_PLATFORM_LABELS[platform] || "";

export const normalizeMeetingPlatform = (
  platform,
  { required = true, statusCode = 400 } = {}
) => {
  if (
    platform === undefined ||
    platform === null ||
    (typeof platform === "string" && platform.trim() === "")
  ) {
    if (!required) {
      return undefined;
    }

    throw new LiveClassPolicyError("Meeting platform is required.", {
      statusCode,
      code: "MEETING_PLATFORM_REQUIRED",
    });
  }

  if (typeof platform !== "string") {
    throw new LiveClassPolicyError("Invalid meeting platform.", {
      statusCode,
      code: "INVALID_MEETING_PLATFORM",
    });
  }

  const normalized = platform.trim().toLowerCase();
  if (!LIVE_CLASS_MEETING_PLATFORMS.includes(normalized)) {
    throw new LiveClassPolicyError(
      "Unsupported meeting platform. Allowed platforms: Google Meet, Zoom, Microsoft Teams, or Other.",
      {
        statusCode,
        code: "INVALID_MEETING_PLATFORM",
      }
    );
  }

  return normalized;
};

export const validateAndNormalizeMeetingUrl = (
  rawUrl,
  platform,
  { statusCode = 400 } = {}
) => {
  if (rawUrl === undefined || rawUrl === null) {
    throw new LiveClassPolicyError("Meeting URL is required.", {
      statusCode,
      code: "MEETING_URL_REQUIRED",
    });
  }

  if (typeof rawUrl !== "string") {
    throw new LiveClassPolicyError(
      "Meeting URL must be a valid absolute HTTPS URL.",
      {
        statusCode,
        code: "INVALID_MEETING_URL",
      }
    );
  }

  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new LiveClassPolicyError("Meeting URL is required.", {
      statusCode,
      code: "MEETING_URL_REQUIRED",
    });
  }

  if (trimmed.length > MAX_MEETING_URL_LENGTH) {
    throw new LiveClassPolicyError(
      `Meeting URL cannot exceed ${MAX_MEETING_URL_LENGTH} characters.`,
      {
        statusCode,
        code: "INVALID_MEETING_URL",
      }
    );
  }

  if (/[\u0000-\u001F\u007F\s]/.test(trimmed)) {
    throw new LiveClassPolicyError(
      "Meeting URL must not contain whitespace or control characters.",
      {
        statusCode,
        code: "INVALID_MEETING_URL",
      }
    );
  }

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !/^https:/i.test(trimmed)) {
    throw new LiveClassPolicyError(
      "Meeting URL must use the HTTPS protocol.",
      {
        statusCode,
        code: "UNSUPPORTED_MEETING_URL_PROTOCOL",
      }
    );
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new LiveClassPolicyError(
      "Meeting URL must be a valid absolute HTTPS URL.",
      {
        statusCode,
        code: "INVALID_MEETING_URL",
      }
    );
  }

  if (parsed.protocol !== "https:") {
    throw new LiveClassPolicyError(
      "Meeting URL must use the HTTPS protocol.",
      {
        statusCode,
        code: "UNSUPPORTED_MEETING_URL_PROTOCOL",
      }
    );
  }

  const afterScheme = trimmed.slice(8); // after "https://" (case-insensitive verified above)
  const authorityMatch = afterScheme.match(/^([^/?#]*)/);
  const authority = authorityMatch ? authorityMatch[1] : "";

  if (
    parsed.username !== "" ||
    parsed.password !== "" ||
    authority.includes("@")
  ) {
    throw new LiveClassPolicyError(
      "Meeting URL must not contain embedded credentials.",
      {
        statusCode,
        code: "MEETING_URL_CREDENTIALS_FORBIDDEN",
      }
    );
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || !authority) {
    throw new LiveClassPolicyError(
      "Meeting URL must include a valid hostname.",
      {
        statusCode,
        code: "INVALID_MEETING_URL",
      }
    );
  }

  if (platform === "google_meet") {
    if (
      hostname !== "meet.google.com" ||
      parsed.port !== "" ||
      !parsed.pathname ||
      parsed.pathname === "/"
    ) {
      throw new LiveClassPolicyError(
        "Meeting URL must be a valid Google Meet link on meet.google.com.",
        {
          statusCode,
          code: "MEETING_URL_PLATFORM_MISMATCH",
        }
      );
    }
  } else if (platform === "zoom") {
    if (
      !isZoomHostname(hostname) ||
      parsed.port !== "" ||
      !parsed.pathname ||
      parsed.pathname === "/"
    ) {
      throw new LiveClassPolicyError(
        "Meeting URL must be a valid Zoom link on a zoom.us, zoom.com, or zoomgov.com domain.",
        {
          statusCode,
          code: "MEETING_URL_PLATFORM_MISMATCH",
        }
      );
    }
  } else if (platform === "microsoft_teams") {
    if (
      !isTeamsHostname(hostname) ||
      parsed.port !== "" ||
      !parsed.pathname ||
      parsed.pathname === "/"
    ) {
      throw new LiveClassPolicyError(
        "Meeting URL must be a valid Microsoft Teams link on teams.microsoft.com, teams.live.com, or teams.microsoft.us.",
        {
          statusCode,
          code: "MEETING_URL_PLATFORM_MISMATCH",
        }
      );
    }
  }

  const afterAuthority = afterScheme.slice(authority.length);
  const normalizedHost = parsed.port ? `${hostname}:${parsed.port}` : hostname;

  return `https://${normalizedHost}${afterAuthority}`;
};

export const validateManualMeetingInput = (
  { meetingPlatform, meetingUrl } = {},
  { statusCode = 400 } = {}
) => {
  const normalizedPlatform = normalizeMeetingPlatform(meetingPlatform, {
    required: true,
    statusCode,
  });
  const normalizedUrl = validateAndNormalizeMeetingUrl(
    meetingUrl,
    normalizedPlatform,
    { statusCode }
  );

  return {
    meetingMode: "manual",
    meetingPlatform: normalizedPlatform,
    meetingPlatformLabel: getMeetingPlatformLabel(normalizedPlatform),
    meetingUrl: normalizedUrl,
  };
};
