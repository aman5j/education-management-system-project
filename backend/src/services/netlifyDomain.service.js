import { normalizeDnsTargetHostname } from "../utils/instituteDomain.js";

const DEFAULT_NETLIFY_API_BASE_URL = "https://api.netlify.com/api/v1";
const DEFAULT_NETLIFY_TIMEOUT_MS = 10000;
const DEFAULT_CUSTOM_DOMAIN_ALIAS_CAPACITY = 50;
const MIN_ALIAS_CAPACITY = 1;
const MAX_ALIAS_CAPACITY = 500;
const DEFAULT_SSL_EXPIRY_WARNING_DAYS = 14;

const siteMutationLocks = new Map();

export class NetlifyServiceError extends Error {
  constructor(message, { status = 502, code = "NETLIFY_API_ERROR", details = "" } = {}) {
    super(message);
    this.name = "NetlifyServiceError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const splitCsv = (value) =>
  String(value || "")
    .split(/[\s,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);

export const getNetlifyConfig = () => {
  const apiToken = String(process.env.NETLIFY_API_TOKEN || "").trim();
  const accountSlug = String(process.env.NETLIFY_ACCOUNT_SLUG || "").trim();
  const wildcardSiteId = String(
    process.env.NETLIFY_WILDCARD_SITE_ID || ""
  ).trim();
  const customDomainSiteIds = Array.from(
    new Set(splitCsv(process.env.NETLIFY_CUSTOM_DOMAIN_SITE_IDS))
  ).filter((siteId) => siteId && siteId !== wildcardSiteId);

  const rawCapacity = Number.parseInt(
    process.env.NETLIFY_CUSTOM_DOMAIN_ALIAS_CAPACITY || "",
    10
  );
  const aliasCapacity =
    Number.isFinite(rawCapacity) &&
    rawCapacity >= MIN_ALIAS_CAPACITY &&
    rawCapacity <= MAX_ALIAS_CAPACITY
      ? rawCapacity
      : DEFAULT_CUSTOM_DOMAIN_ALIAS_CAPACITY;

  const rawTimeout = Number.parseInt(
    process.env.NETLIFY_API_TIMEOUT_MS || "",
    10
  );
  const timeoutMs =
    Number.isFinite(rawTimeout) && rawTimeout >= 1000 && rawTimeout <= 60000
      ? rawTimeout
      : DEFAULT_NETLIFY_TIMEOUT_MS;

  const apiBaseUrl = String(
    process.env.NETLIFY_API_BASE_URL || DEFAULT_NETLIFY_API_BASE_URL
  )
    .trim()
    .replace(/\/+$/, "");

  return {
    apiToken,
    accountSlug,
    wildcardSiteId,
    customDomainSiteIds,
    aliasCapacity,
    timeoutMs,
    apiBaseUrl,
    tokenConfigured: Boolean(apiToken),
    wildcardSiteConfigured: Boolean(wildcardSiteId),
    customSitesConfigured: customDomainSiteIds.length > 0,
  };
};

export const getSafeNetlifyConfigSummary = () => {
  const config = getNetlifyConfig();
  return {
    tokenConfigured: config.tokenConfigured,
    accountSlugConfigured: Boolean(config.accountSlug),
    wildcardSiteConfigured: config.wildcardSiteConfigured,
    customSitesConfigured: config.customSitesConfigured,
    customSiteCount: config.customDomainSiteIds.length,
    aliasCapacityPerSite: config.aliasCapacity,
  };
};

// Serialize read-modify-write site mutations so concurrent domain attaches/detaches
// do not clobber another institute's domain_aliases entry on the same Netlify site.
const withSiteMutationLock = async (siteId, task) => {
  const previous = siteMutationLocks.get(siteId) || Promise.resolve();
  let releaseCurrent;
  const currentGate = new Promise((resolve) => {
    releaseCurrent = resolve;
  });

  const queued = previous.then(() => currentGate);
  siteMutationLocks.set(siteId, queued);

  try {
    await previous;
    return await task();
  } finally {
    releaseCurrent();
    if (siteMutationLocks.get(siteId) === queued) {
      siteMutationLocks.delete(siteId);
    }
  }
};

const parseJsonSafe = async (response) => {
  const text = await response.text().catch(() => "");
  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    return { rawMessage: text.slice(0, 300) };
  }
};

const assertNetlifyTokenConfigured = (config) => {
  if (!config.apiToken) {
    throw new NetlifyServiceError(
      "Netlify API integration is not configured yet (NETLIFY_API_TOKEN missing).",
      {
        status: 503,
        code: "NETLIFY_NOT_CONFIGURED",
        details: "Set NETLIFY_API_TOKEN and NETLIFY_CUSTOM_DOMAIN_SITE_IDS before attaching custom domains.",
      }
    );
  }
};

const netlifyRequest = async (
  path,
  { method = "GET", body, fetchImpl = globalThis.fetch, config = getNetlifyConfig() } = {}
) => {
  assertNetlifyTokenConfigured(config);

  if (typeof fetchImpl !== "function") {
    throw new NetlifyServiceError("Fetch API is unavailable in this runtime.", {
      status: 500,
      code: "NETLIFY_FETCH_UNAVAILABLE",
    });
  }

  const url = `${config.apiBaseUrl}${path.startsWith("/") ? path : `/${path}`}`;
  const headers = {
    Authorization: `Bearer ${config.apiToken}`,
    Accept: "application/json",
  };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  let response;
  try {
    response = await fetchImpl(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(config.timeoutMs),
    });
  } catch (error) {
    const isTimeout =
      error?.name === "TimeoutError" ||
      error?.name === "AbortError" ||
      error?.code === "ETIMEDOUT";

    throw new NetlifyServiceError(
      isTimeout
        ? "Netlify API request timed out. Please retry shortly."
        : "Failed to communicate with the Netlify API.",
      {
        status: isTimeout ? 504 : 502,
        code: isTimeout ? "NETLIFY_API_TIMEOUT" : "NETLIFY_NETWORK_ERROR",
        details: String(error?.message || "").slice(0, 300),
      }
    );
  }

  const payload = await parseJsonSafe(response);

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new NetlifyServiceError(
        "Netlify API authentication failed or lacks permission for this site.",
        {
          status: 502,
          code: "NETLIFY_AUTH_FAILED",
          details: String(payload?.message || `HTTP ${response.status}`).slice(0, 300),
        }
      );
    }

    if (response.status === 429) {
      throw new NetlifyServiceError(
        "Netlify API rate limit exceeded. Please wait before retrying.",
        {
          status: 429,
          code: "NETLIFY_RATE_LIMITED",
          details: String(payload?.message || "HTTP 429").slice(0, 300),
        }
      );
    }

    throw new NetlifyServiceError(
      payload?.message ||
        `Netlify API request failed with status ${response.status}.`,
      {
        status: response.status === 404 ? 404 : 502,
        code:
          response.status === 404
            ? "NETLIFY_RESOURCE_NOT_FOUND"
            : "NETLIFY_API_HTTP_ERROR",
        details: String(
          payload?.message || payload?.error || `HTTP ${response.status}`
        ).slice(0, 300),
      }
    );
  }

  return payload;
};

const extractSiteDefaultDomain = (site) => {
  if (!site || typeof site !== "object") return "";

  const candidates = [site.default_domain];
  if (site.ssl_url) {
    try {
      candidates.push(new URL(site.ssl_url).hostname);
    } catch {
      // Ignore malformed ssl_url
    }
  }
  if (site.url) {
    try {
      candidates.push(new URL(site.url).hostname);
    } catch {
      // Ignore malformed url
    }
  }

  for (const candidate of candidates) {
    const normalized = normalizeDnsTargetHostname(String(candidate || ""));
    if (normalized) return normalized;
  }

  return "";
};

const normalizeAliasList = (aliases = []) => {
  const seen = new Set();
  const result = [];

  for (const entry of Array.isArray(aliases) ? aliases : []) {
    const normalized = normalizeDnsTargetHostname(String(entry || ""));
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }

  return result;
};

export const getNetlifySite = async (siteId, { fetchImpl } = {}) => {
  if (!siteId) {
    throw new NetlifyServiceError("Netlify site ID is required.", {
      status: 400,
      code: "NETLIFY_SITE_ID_REQUIRED",
    });
  }

  return netlifyRequest(`/sites/${encodeURIComponent(siteId)}`, {
    method: "GET",
    fetchImpl,
  });
};

export const getNetlifySiteSsl = async (siteId, { fetchImpl } = {}) => {
  if (!siteId) {
    throw new NetlifyServiceError("Netlify site ID is required.", {
      status: 400,
      code: "NETLIFY_SITE_ID_REQUIRED",
    });
  }

  try {
    const cert = await netlifyRequest(`/sites/${encodeURIComponent(siteId)}/ssl`, {
      method: "GET",
      fetchImpl,
    });
    return {
      found: true,
      certificate: cert,
    };
  } catch (error) {
    // Netlify returns 404 when no site TLS certificate has been issued yet.
    if (error instanceof NetlifyServiceError && error.code === "NETLIFY_RESOURCE_NOT_FOUND") {
      return {
        found: false,
        certificate: null,
      };
    }
    throw error;
  }
};

export const provisionNetlifySiteSsl = async (siteId, { fetchImpl } = {}) => {
  if (!siteId) {
    throw new NetlifyServiceError("Netlify site ID is required.", {
      status: 400,
      code: "NETLIFY_SITE_ID_REQUIRED",
    });
  }

  return netlifyRequest(`/sites/${encodeURIComponent(siteId)}/ssl`, {
    method: "POST",
    fetchImpl,
  });
};

/**
 * Evaluates Netlify site + TLS certificate data strictly for one requested hostname.
 * A certificate is marked active only when its `domains` array explicitly includes the hostname
 * and it is not expired.
 */
export const mapNetlifySslStateForDomain = ({
  hostname,
  routingStatus = "not_configured",
  site = null,
  certificate = null,
  certificateFound = false,
  now = new Date(),
}) => {
  const target = normalizeDnsTargetHostname(String(hostname || ""));
  const nowMs = now.getTime();

  const certState = String(certificate?.state || "")
    .trim()
    .toLowerCase();
  const certDomains = normalizeAliasList(certificate?.domains || []);
  const expiresAtRaw = certificate?.expires_at || null;
  const expiresAt = expiresAtRaw ? new Date(expiresAtRaw) : null;
  const validExpiry = expiresAt && !Number.isNaN(expiresAt.getTime());

  const hostnameCoveredByCert = Boolean(target && certDomains.includes(target));

  if (["error", "failed", "revoked", "canceled"].includes(certState)) {
    return {
      domainSslStatus: "failed",
      netlifySslStatus: "failed",
      netlifySslExpiresAt: validExpiry ? expiresAt : null,
      hostnameCoveredByCert,
      errorCode: "NETLIFY_SSL_PROVISION_FAILED",
      details: `Netlify certificate state reported "${certState}". Verify DNS routing records and retry SSL provisioning.`,
    };
  }

  if (validExpiry && expiresAt.getTime() <= nowMs) {
    return {
      domainSslStatus: "failed",
      netlifySslStatus: "expired",
      netlifySslExpiresAt: expiresAt,
      hostnameCoveredByCert,
      errorCode: "NETLIFY_SSL_EXPIRED",
      details: `The Netlify TLS certificate expired on ${expiresAt.toISOString()}.`,
    };
  }

  const activeCertStates = new Set(["", "active", "issued", "ready", "ok", "valid"]);
  const isCertActive =
    certificateFound &&
    certificate &&
    (activeCertStates.has(certState) || (!certState && certDomains.length > 0));

  if (isCertActive && hostnameCoveredByCert) {
    const warningMs = DEFAULT_SSL_EXPIRY_WARNING_DAYS * 24 * 60 * 60 * 1000;
    const isExpiringSoon =
      validExpiry && expiresAt.getTime() - nowMs <= warningMs;

    return {
      domainSslStatus: "active",
      netlifySslStatus: isExpiringSoon ? "expiring" : "active",
      netlifySslExpiresAt: validExpiry ? expiresAt : null,
      hostnameCoveredByCert: true,
      errorCode: "",
      details: isExpiringSoon
        ? `TLS certificate covers ${target} and is active (expires ${expiresAt.toISOString()}).`
        : `TLS certificate is active and covers ${target}.`,
    };
  }

  if (isCertActive && !hostnameCoveredByCert) {
    return {
      domainSslStatus: "pending",
      netlifySslStatus:
        routingStatus === "verified" ? "pending_provisioning" : "pending_dns",
      netlifySslExpiresAt: validExpiry ? expiresAt : null,
      hostnameCoveredByCert: false,
      errorCode: "NETLIFY_SSL_HOSTNAME_NOT_COVERED",
      details:
        routingStatus === "verified"
          ? `Site certificate exists, but ${target} is not in its SAN domain list yet. Trigger SSL provisioning or retry sync shortly.`
          : `DNS routing for ${target} is not verified yet; Netlify cannot include ${target} in the site certificate until DNS points to Netlify.`,
    };
  }

  // Fallback when Netlify indicates ssl: true/pending or 404 before issuance.
  const pendingState =
    routingStatus !== "verified" ? "pending_dns" : "pending_provisioning";

  return {
    domainSslStatus: "pending",
    netlifySslStatus: pendingState,
    netlifySslExpiresAt: validExpiry ? expiresAt : null,
    hostnameCoveredByCert: false,
    errorCode: "",
    details:
      routingStatus !== "verified"
        ? `Waiting for DNS routing to point ${target} to Netlify before SSL certificate issuance.`
        : `SSL certificate provisioning is in progress on Netlify (${site?.default_domain || site?.id || "custom-domain site"}).`,
  };
};

/**
 * Attaches a verified custom domain to one configured custom-domain Netlify site (Site B pool).
 * Never overwrites existing domain_aliases belonging to other institutes.
 */
export const attachCustomDomainToNetlify = async ({
  hostname,
  preferredSiteId = "",
  fetchImpl = globalThis.fetch,
}) => {
  const normalizedHost = normalizeDnsTargetHostname(hostname);
  if (!normalizedHost) {
    throw new NetlifyServiceError("Invalid custom domain hostname.", {
      status: 400,
      code: "INVALID_DOMAIN_FORMAT",
    });
  }

  const config = getNetlifyConfig();
  assertNetlifyTokenConfigured(config);

  const candidateSites = [];
  if (
    preferredSiteId &&
    config.customDomainSiteIds.includes(preferredSiteId)
  ) {
    candidateSites.push(preferredSiteId);
  }
  for (const siteId of config.customDomainSiteIds) {
    if (!candidateSites.includes(siteId)) {
      candidateSites.push(siteId);
    }
  }

  if (candidateSites.length === 0) {
    throw new NetlifyServiceError(
      "No Netlify custom-domain site IDs are configured (NETLIFY_CUSTOM_DOMAIN_SITE_IDS).",
      {
        status: 503,
        code: "NETLIFY_CUSTOM_SITES_NOT_CONFIGURED",
        details:
          "Configure at least one custom-domain Netlify site ID in NETLIFY_CUSTOM_DOMAIN_SITE_IDS.",
      }
    );
  }

  // First check whether any configured custom-domain site already holds this alias,
  // or select the first site under capacity.
  const inspectResults = [];
  for (const siteId of candidateSites) {
    const site = await getNetlifySite(siteId, { fetchImpl });
    const aliases = normalizeAliasList(site.domain_aliases);
    const primaryCustomDomain = normalizeDnsTargetHostname(
      String(site.custom_domain || "")
    );
    const alreadyPresent =
      aliases.includes(normalizedHost) || primaryCustomDomain === normalizedHost;

    if (alreadyPresent) {
      return {
        siteId,
        siteDefaultDomain: extractSiteDefaultDomain(site),
        alreadyAttached: true,
        aliasCount: aliases.length,
        site,
      };
    }

    inspectResults.push({ siteId, site, aliases });
  }

  const eligible = inspectResults.find(
    (entry) => entry.aliases.length < config.aliasCapacity
  );

  if (!eligible) {
    throw new NetlifyServiceError(
      `All configured custom-domain Netlify sites (${candidateSites.length}) have reached the alias capacity threshold (${config.aliasCapacity}). Add another custom-domain site ID to NETLIFY_CUSTOM_DOMAIN_SITE_IDS.`,
      {
        status: 409,
        code: "NETLIFY_SITE_CAPACITY_REACHED",
        details: `Configured custom-domain site pool is at capacity (${config.aliasCapacity} aliases per site).`,
      }
    );
  }

  return withSiteMutationLock(eligible.siteId, async () => {
    const latestSite = await getNetlifySite(eligible.siteId, { fetchImpl });
    const latestAliases = normalizeAliasList(latestSite.domain_aliases);
    const latestPrimary = normalizeDnsTargetHostname(
      String(latestSite.custom_domain || "")
    );

    if (
      latestAliases.includes(normalizedHost) ||
      latestPrimary === normalizedHost
    ) {
      return {
        siteId: eligible.siteId,
        siteDefaultDomain: extractSiteDefaultDomain(latestSite),
        alreadyAttached: true,
        aliasCount: latestAliases.length,
        site: latestSite,
      };
    }

    if (latestAliases.length >= config.aliasCapacity) {
      throw new NetlifyServiceError(
        `Selected Netlify custom-domain site ${eligible.siteId} reached capacity during attachment. Retry to use another pool site.`,
        {
          status: 409,
          code: "NETLIFY_SITE_CAPACITY_REACHED",
        }
      );
    }

    const updatedAliases = [...latestAliases, normalizedHost];
    const updatedSite = await netlifyRequest(
      `/sites/${encodeURIComponent(eligible.siteId)}`,
      {
        method: "PATCH",
        body: { domain_aliases: updatedAliases },
        fetchImpl,
        config,
      }
    );

    return {
      siteId: eligible.siteId,
      siteDefaultDomain: extractSiteDefaultDomain(updatedSite || latestSite),
      alreadyAttached: false,
      aliasCount: updatedAliases.length,
      site: updatedSite || latestSite,
    };
  });
};

/**
 * Safely detaches a custom domain from its assigned Netlify site without disturbing
 * other institutes' domain_aliases.
 */
export const detachCustomDomainFromNetlify = async ({
  hostname,
  siteId,
  fetchImpl = globalThis.fetch,
}) => {
  const normalizedHost = normalizeDnsTargetHostname(hostname);
  if (!normalizedHost || !siteId) {
    return {
      detached: true,
      alreadyAbsent: true,
      siteId: siteId || "",
    };
  }

  const config = getNetlifyConfig();
  assertNetlifyTokenConfigured(config);

  return withSiteMutationLock(siteId, async () => {
    const latestSite = await getNetlifySite(siteId, { fetchImpl });
    const latestAliases = normalizeAliasList(latestSite.domain_aliases);

    if (!latestAliases.includes(normalizedHost)) {
      return {
        detached: true,
        alreadyAbsent: true,
        siteId,
      };
    }

    const nextAliases = latestAliases.filter((alias) => alias !== normalizedHost);

    await netlifyRequest(`/sites/${encodeURIComponent(siteId)}`, {
      method: "PATCH",
      body: { domain_aliases: nextAliases },
      fetchImpl,
      config,
    });

    return {
      detached: true,
      alreadyAbsent: false,
      siteId,
    };
  });
};

export const syncCustomDomainSslFromNetlify = async ({
  hostname,
  siteId,
  routingStatus = "not_configured",
  triggerProvision = false,
  fetchImpl = globalThis.fetch,
}) => {
  const normalizedHost = normalizeDnsTargetHostname(hostname);
  if (!normalizedHost || !siteId) {
    throw new NetlifyServiceError(
      "Domain must be attached to a custom-domain Netlify site before syncing SSL.",
      {
        status: 400,
        code: "NETLIFY_SITE_NOT_ATTACHED",
      }
    );
  }

  const site = await getNetlifySite(siteId, { fetchImpl });
  const aliases = normalizeAliasList(site.domain_aliases);
  const primaryCustomDomain = normalizeDnsTargetHostname(
    String(site.custom_domain || "")
  );

  if (
    !aliases.includes(normalizedHost) &&
    primaryCustomDomain !== normalizedHost
  ) {
    throw new NetlifyServiceError(
      `Hostname ${normalizedHost} is not currently listed in site ${siteId} domain aliases.`,
      {
        status: 409,
        code: "NETLIFY_ALIAS_MISSING",
      }
    );
  }

  let provisionedCertificate = null;
  if (triggerProvision) {
    provisionedCertificate = await provisionNetlifySiteSsl(siteId, {
      fetchImpl,
    });
  }

  const sslResult = provisionedCertificate
    ? { found: true, certificate: provisionedCertificate }
    : await getNetlifySiteSsl(siteId, { fetchImpl });

  const mapped = mapNetlifySslStateForDomain({
    hostname: normalizedHost,
    routingStatus,
    site,
    certificate: sslResult.certificate,
    certificateFound: sslResult.found,
  });

  return {
    siteId,
    siteDefaultDomain: extractSiteDefaultDomain(site),
    syncedAt: new Date(),
    ...mapped,
  };
};
