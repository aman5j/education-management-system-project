const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1"]);

const DEFAULT_LEGACY_SHARED_HOSTS = Object.freeze([
  "education-management-frontend.netlify.app",
]);

const RESERVED_SUBDOMAINS = new Set([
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
]);

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const PUBLIC_VERIFICATION_PREFIXES = Object.freeze([
  "/verify-receipt",
  "/verify-hall-ticket",
  "/verify-certificate",
  "/verify-document",
]);

const getEnvObject = (overrideEnv) => {
  if (overrideEnv && typeof overrideEnv === "object") {
    return overrideEnv;
  }
  return (typeof import.meta !== "undefined" && import.meta.env) || {};
};

const splitCsvHosts = (value) =>
  String(value || "")
    .split(/[\s,]+/)
    .map((entry) => normalizeClientHostname(entry))
    .filter(Boolean);

export const normalizeClientHostname = (rawHost) => {
  if (typeof rawHost !== "string") return "";

  let cleaned = rawHost.trim().toLowerCase();
  if (!cleaned) return "";

  if (cleaned.startsWith("http://") || cleaned.startsWith("https://")) {
    try {
      cleaned = new URL(cleaned).hostname.toLowerCase();
    } catch {
      return "";
    }
  }

  if (cleaned.startsWith("[")) {
    const closeIdx = cleaned.indexOf("]");
    if (closeIdx === -1) return "";
    cleaned = cleaned.slice(1, closeIdx);
  } else {
    const colonCount = (cleaned.match(/:/g) || []).length;
    if (colonCount === 1) {
      cleaned = cleaned.split(":")[0];
    }
  }

  return cleaned.replace(/\.+$/, "");
};

export const getPlatformHostConfig = (overrideEnv = null) => {
  const env = getEnvObject(overrideEnv);

  const rawBaseDomain = String(env.VITE_PLATFORM_BASE_DOMAIN || "")
    .trim()
    .toLowerCase()
    .replace(/^\*\.+/, "")
    .replace(/^\.+|\.+$/g, "");

  const configuredAdminHost = normalizeClientHostname(
    String(env.VITE_PLATFORM_ADMIN_HOST || "")
  );
  const adminHost =
    configuredAdminHost || (rawBaseDomain ? `admin.${rawBaseDomain}` : "");

  const configuredShared = splitCsvHosts(env.VITE_LEGACY_SHARED_HOSTS);
  const legacySharedHosts = new Set([
    ...DEFAULT_LEGACY_SHARED_HOSTS,
    ...configuredShared,
  ]);

  const allowLegacyPlatformRoutes =
    String(env.VITE_ALLOW_LEGACY_PLATFORM_ROUTES ?? "true")
      .trim()
      .toLowerCase() !== "false";

  return {
    baseDomain: rawBaseDomain,
    adminHost,
    legacySharedHosts,
    allowLegacyPlatformRoutes,
  };
};

export const classifyHost = (
  hostname = typeof window !== "undefined" ? window.location.hostname : "",
  overrideEnv = null
) => {
  const normalized = normalizeClientHostname(hostname);
  const config = getPlatformHostConfig(overrideEnv);

  if (!normalized || LOCAL_HOSTNAMES.has(normalized)) {
    return {
      hostname: normalized,
      mode: "shared_or_local",
      isPlatformHost: false,
      isTenantHost: false,
      isSharedOrLocal: true,
      isFreeSubdomain: false,
      isCustomDomain: false,
      isReservedPlatformHost: false,
      subdomainSlug: "",
      config,
    };
  }

  if (config.adminHost && normalized === config.adminHost) {
    return {
      hostname: normalized,
      mode: "platform",
      isPlatformHost: true,
      isTenantHost: false,
      isSharedOrLocal: false,
      isFreeSubdomain: false,
      isCustomDomain: false,
      isReservedPlatformHost: true,
      subdomainSlug: "",
      config,
    };
  }

  if (config.legacySharedHosts.has(normalized)) {
    return {
      hostname: normalized,
      mode: "shared_or_local",
      isPlatformHost: false,
      isTenantHost: false,
      isSharedOrLocal: true,
      isFreeSubdomain: false,
      isCustomDomain: false,
      isReservedPlatformHost: false,
      subdomainSlug: "",
      config,
    };
  }

  if (config.baseDomain) {
    if (normalized === config.baseDomain) {
      return {
        hostname: normalized,
        mode: "tenant",
        isPlatformHost: false,
        isTenantHost: true,
        isSharedOrLocal: false,
        isFreeSubdomain: false,
        isCustomDomain: false,
        isReservedPlatformHost: true,
        subdomainSlug: "",
        config,
      };
    }

    const suffix = `.${config.baseDomain}`;
    if (normalized.endsWith(suffix)) {
      const prefix = normalized.slice(0, -suffix.length);
      const isSingleLabel =
        Boolean(prefix) && !prefix.includes(".") && SLUG_REGEX.test(prefix);
      const isReserved = !isSingleLabel || RESERVED_SUBDOMAINS.has(prefix);

      return {
        hostname: normalized,
        mode: "tenant",
        isPlatformHost: false,
        isTenantHost: true,
        isSharedOrLocal: false,
        isFreeSubdomain: isSingleLabel && !isReserved,
        isCustomDomain: false,
        isReservedPlatformHost: isReserved,
        subdomainSlug: isSingleLabel && !isReserved ? prefix : "",
        config,
      };
    }
  }

  return {
    hostname: normalized,
    mode: "tenant",
    isPlatformHost: false,
    isTenantHost: true,
    isSharedOrLocal: false,
    isFreeSubdomain: false,
    isCustomDomain: true,
    isReservedPlatformHost: false,
    subdomainSlug: "",
    config,
  };
};

export const isPlatformPath = (pathname = "") =>
  pathname === "/platform" || pathname.startsWith("/platform/");

export const isPublicVerificationPath = (pathname = "") =>
  PUBLIC_VERIFICATION_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );

export const getRouteAccessDecision = ({
  pathname = "/",
  hostClassification,
} = {}) => {
  const host = hostClassification || classifyHost();
  const normalizedPath = pathname || "/";

  if (isPublicVerificationPath(normalizedPath)) {
    return {
      action: "allow",
      requiresTenantResolution: false,
    };
  }

  if (host.isPlatformHost) {
    if (isPlatformPath(normalizedPath)) {
      return {
        action: "allow",
        requiresTenantResolution: false,
      };
    }

    if (normalizedPath === "/") {
      return {
        action: "redirect_platform_login",
        requiresTenantResolution: false,
      };
    }

    return {
      action: "block_tenant_on_platform_host",
      requiresTenantResolution: false,
    };
  }

  if (host.isTenantHost) {
    if (isPlatformPath(normalizedPath)) {
      return {
        action: "block_platform_on_tenant_host",
        requiresTenantResolution: false,
      };
    }

    return {
      action: "allow",
      requiresTenantResolution: true,
    };
  }

  // Legacy shared host or localhost development
  if (
    isPlatformPath(normalizedPath) &&
    !host.config.allowLegacyPlatformRoutes
  ) {
    return {
      action: "block_platform_on_tenant_host",
      requiresTenantResolution: false,
    };
  }

  return {
    action: "allow",
    requiresTenantResolution: false,
  };
};
