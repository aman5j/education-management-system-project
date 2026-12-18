const HOSTNAME_REGEX =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const DEFAULT_RESERVED_SUBDOMAINS = Object.freeze([
  "www",
  "admin",
  "api",
  "platform",
  "app",
  "auth",
  "mail",
  "cdn",
  "static",
  "assets",
  "support",
  "status",
  "root",
  "localhost",
  "ns1",
  "ns2",
  "ftp",
  "smtp",
  "imap",
  "pop",
  "webmail",
  "portal",
  "billing",
  "docs",
  "help",
  "blog",
  "dev",
  "staging",
  "test",
]);

const DEFAULT_RESERVED_SET = new Set(DEFAULT_RESERVED_SUBDOMAINS);

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1"]);

const LEGACY_SHARED_FRONTEND_HOSTS = new Set([
  "education-management-frontend.netlify.app",
]);

const LEGACY_SHARED_API_HOSTS = new Set([
  "education-management-backend-79g1.onrender.com",
]);

const hostnameFromUrl = (value) => {
  if (!value || typeof value !== "string") return "";

  try {
    return new URL(value.trim()).hostname
      .toLowerCase()
      .replace(/^\[|\]$/g, "");
  } catch {
    return "";
  }
};

const splitCsvEnv = (value) =>
  String(value || "")
    .split(/[\s,]+/)
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);

export const normalizeHostname = (value) => {
  if (typeof value !== "string") return null;

  const trimmed = value.trim().toLowerCase();
  if (!trimmed || trimmed.length > 253) return null;
  if (!HOSTNAME_REGEX.test(trimmed)) return null;

  return trimmed;
};

export const slugifyInstituteName = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export const isValidSlugFormat = (slug) =>
  typeof slug === "string" &&
  slug.length >= 1 &&
  slug.length <= 150 &&
  SLUG_REGEX.test(slug);

export const isLocalHostname = (hostname) =>
  LOCAL_HOSTNAMES.has(String(hostname || "").toLowerCase());

/**
 * Extracts and normalizes the hostname from the raw HTTP Host header.
 * Never reads X-Forwarded-Host, Origin, or Referer so clients cannot spoof host identity.
 */
export const extractRequestHost = (req) => {
  const rawHost = String(req?.get?.("host") || "").trim().toLowerCase();
  if (!rawHost) return "";

  if (rawHost.startsWith("[")) {
    const closingIdx = rawHost.indexOf("]");
    if (closingIdx === -1) return "";
    return rawHost.slice(1, closingIdx);
  }

  const colonIdx = rawHost.indexOf(":");
  const withoutPort = colonIdx !== -1 ? rawHost.slice(0, colonIdx) : rawHost;
  return withoutPort.trim();
};

export const getPlatformBaseDomain = () => {
  const raw = String(process.env.PLATFORM_BASE_DOMAIN || "")
    .trim()
    .toLowerCase()
    .replace(/^\*\.+/, "")
    .replace(/^\.+|\.+$/g, "");

  if (!raw || !HOSTNAME_REGEX.test(raw)) {
    return "";
  }

  return raw;
};

const getReservedConfig = () => {
  const labels = new Set(DEFAULT_RESERVED_SET);
  const hostnames = new Set();

  for (const entry of splitCsvEnv(process.env.PLATFORM_RESERVED_HOSTS)) {
    const cleaned = entry.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    if (!cleaned) continue;

    if (cleaned.includes(".")) {
      const normalized = normalizeHostname(cleaned);
      if (normalized) hostnames.add(normalized);
    } else if (SLUG_REGEX.test(cleaned)) {
      labels.add(cleaned);
    }
  }

  return { labels, hostnames };
};

export const getSharedFrontendHostnames = () => {
  const hosts = new Set(LEGACY_SHARED_FRONTEND_HOSTS);

  for (const host of splitCsvEnv(process.env.SHARED_FRONTEND_HOSTS)) {
    const normalized = normalizeHostname(host);
    if (normalized) hosts.add(normalized);
  }

  return hosts;
};

export const getSharedApiHostnames = () => {
  const hosts = new Set(LEGACY_SHARED_API_HOSTS);

  const backendPublicHost = hostnameFromUrl(process.env.BACKEND_PUBLIC_URL);
  if (backendPublicHost) hosts.add(backendPublicHost);

  const renderHost = normalizeHostname(process.env.RENDER_EXTERNAL_HOSTNAME);
  if (renderHost) hosts.add(renderHost);

  return hosts;
};

export const isSharedPlatformEndpointHost = (hostname) => {
  const normalized = String(hostname || "").toLowerCase();
  if (!normalized) return false;

  return (
    isLocalHostname(normalized) ||
    getSharedFrontendHostnames().has(normalized) ||
    getSharedApiHostnames().has(normalized)
  );
};

export const isReservedSlug = (slug) => {
  const normalized = String(slug || "").trim().toLowerCase();
  if (!normalized) return false;

  const { labels, hostnames } = getReservedConfig();
  if (labels.has(normalized)) return true;

  const baseDomain = getPlatformBaseDomain();
  if (baseDomain && hostnames.has(`${normalized}.${baseDomain}`)) {
    return true;
  }

  return false;
};

export const parsePlatformSubdomain = (hostname) => {
  const normalized = normalizeHostname(hostname);
  const baseDomain = getPlatformBaseDomain();

  if (!normalized || !baseDomain) {
    return {
      isPlatformSubdomain: false,
      slug: null,
      isValidSingleLabelSlug: false,
      isReserved: false,
    };
  }

  const suffix = `.${baseDomain}`;
  if (!normalized.endsWith(suffix)) {
    return {
      isPlatformSubdomain: false,
      slug: null,
      isValidSingleLabelSlug: false,
      isReserved: false,
    };
  }

  const prefix = normalized.slice(0, -suffix.length);
  const isSingleLabel =
    Boolean(prefix) && !prefix.includes(".") && SLUG_REGEX.test(prefix);

  return {
    isPlatformSubdomain: true,
    slug: isSingleLabel ? prefix : null,
    isValidSingleLabelSlug: isSingleLabel,
    isReserved: isSingleLabel
      ? isReservedSlug(prefix)
      : true,
  };
};

export const isReservedPlatformHostname = (hostname) => {
  const normalized = String(hostname || "").trim().toLowerCase();
  if (!normalized) return false;

  if (isLocalHostname(normalized)) return true;
  if (getSharedFrontendHostnames().has(normalized)) return true;
  if (getSharedApiHostnames().has(normalized)) return true;

  const { hostnames } = getReservedConfig();
  if (hostnames.has(normalized)) return true;

  const baseDomain = getPlatformBaseDomain();
  if (baseDomain) {
    if (normalized === baseDomain) return true;

    const sub = parsePlatformSubdomain(normalized);
    if (sub.isPlatformSubdomain && sub.isReserved) {
      return true;
    }
  }

  return false;
};

/**
 * Validates whether a hostname may be registered as a custom institute domain.
 * Rejects reserved platform hosts, local/internal domains, and any subdomain of PLATFORM_BASE_DOMAIN.
 */
export const validateCustomDomainPolicy = (domain) => {
  if (!domain) {
    return { valid: true, normalized: "" };
  }

  const normalized = normalizeHostname(domain);
  if (!normalized) {
    return {
      valid: false,
      code: "INVALID_DOMAIN_FORMAT",
      message: "Enter a valid hostname without protocol, port, or path.",
    };
  }

  if (
    normalized.endsWith(".localhost") ||
    normalized.endsWith(".local") ||
    normalized.endsWith(".internal")
  ) {
    return {
      valid: false,
      code: "RESERVED_PLATFORM_DOMAIN",
      message: "Local or internal hostnames cannot be registered as institute domains.",
    };
  }

  const sub = parsePlatformSubdomain(normalized);
  if (sub.isPlatformSubdomain) {
    return {
      valid: false,
      code: "PLATFORM_SUBDOMAIN_NOT_ALLOWED",
      message:
        "Platform-owned subdomains cannot be registered as custom institute domains.",
    };
  }

  if (isReservedPlatformHostname(normalized)) {
    return {
      valid: false,
      code: "RESERVED_PLATFORM_DOMAIN",
      message: "This reserved platform hostname cannot be used as an institute domain.",
    };
  }

  return { valid: true, normalized };
};

export const parseOriginHostname = (originValue) => {
  if (!originValue || typeof originValue !== "string") return "";
  return hostnameFromUrl(originValue);
};

export const DEFAULT_VERIFICATION_TOKEN_TTL_HOURS = 48;
const MIN_VERIFICATION_TOKEN_TTL_HOURS = 1;
const MAX_VERIFICATION_TOKEN_TTL_HOURS = 720;

export const getVerificationTokenTtlHours = () => {
  const raw = process.env.DOMAIN_VERIFICATION_TOKEN_TTL_HOURS;
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return DEFAULT_VERIFICATION_TOKEN_TTL_HOURS;
  }

  const parsed = Number(raw);
  if (
    !Number.isFinite(parsed) ||
    parsed < MIN_VERIFICATION_TOKEN_TTL_HOURS ||
    parsed > MAX_VERIFICATION_TOKEN_TTL_HOURS
  ) {
    return DEFAULT_VERIFICATION_TOKEN_TTL_HOURS;
  }

  return parsed;
};

export const getVerificationTokenTtlMs = () =>
  getVerificationTokenTtlHours() * 60 * 60 * 1000;

export const getInstituteFreeSubdomain = (slug) => {
  const baseDomain = getPlatformBaseDomain();
  const normalizedSlug = String(slug || "").trim().toLowerCase();

  if (!baseDomain || !isValidSlugFormat(normalizedSlug)) {
    return {
      platformBaseDomain: baseDomain || "",
      freeSubdomain: "",
      freeSubdomainUrl: "",
    };
  }

  const freeSubdomain = `${normalizedSlug}.${baseDomain}`;
  return {
    platformBaseDomain: baseDomain,
    freeSubdomain,
    freeSubdomainUrl: `https://${freeSubdomain}`,
  };
};

const IPV4_OR_IPV6_REGEX =
  /^(?:(?:\d{1,3}\.){3}\d{1,3}|[0-9a-f:]+)$/i;

export const normalizeDnsTargetHostname = (value) => {
  if (typeof value !== "string") return "";
  const cleaned = value.trim().toLowerCase().replace(/\.+$/, "");
  return normalizeHostname(cleaned) || "";
};

export const getExpectedRoutingConfig = () => {
  const cnameTargets = [];
  for (const item of splitCsvEnv(process.env.DOMAIN_ROUTING_EXPECTED_CNAME)) {
    const normalized = normalizeDnsTargetHostname(item);
    if (normalized && !cnameTargets.includes(normalized)) {
      cnameTargets.push(normalized);
    }
  }

  const ipAddresses = [];
  for (const item of splitCsvEnv(process.env.DOMAIN_ROUTING_EXPECTED_IPS)) {
    const cleaned = item.trim().toLowerCase();
    if (cleaned && IPV4_OR_IPV6_REGEX.test(cleaned) && !ipAddresses.includes(cleaned)) {
      ipAddresses.push(cleaned);
    }
  }

  return {
    configured: cnameTargets.length > 0 || ipAddresses.length > 0,
    cnameTargets,
    ipAddresses,
  };
};
