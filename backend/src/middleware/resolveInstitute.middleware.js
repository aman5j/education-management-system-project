import mongoose from "mongoose";

import { getPlatformConnection } from "../config/platformDb.js";
import getInstituteModel from "../models/Institute.js";
import { getInstituteDomainCookieName } from "../utils/instituteDomainCookie.js";
import {
  isLegacySharedHostEnabled,
  verifyEdgeProxyHeaders,
} from "../utils/edgeProxy.js";
import {
  extractRequestHost,
  getSharedFrontendHostnames,
  isLocalHostname,
  isReservedPlatformHostname,
  isSharedPlatformEndpointHost,
  normalizeHostname,
  parseOriginHostname,
  parsePlatformSubdomain,
} from "../utils/instituteDomain.js";

// Only fetch fields consumed by validateAvailability() and createInstituteContext().
// Authorization/domain results are intentionally NOT cached in memory because
// institute status, domain verification, routing, SSL, provisioning, and deletion
// changes must take effect immediately across all server instances.
const INSTITUTE_CONTEXT_PROJECTION =
  "_id name slug domain domainVerificationStatus domainRoutingStatus domainSslStatus status provisioningStatus";

export const createInstituteContext = (institute) => ({
  _id: institute._id,
  instituteId: institute._id,
  name: institute.name,
  slug: institute.slug,
  domain: institute.domain || "",
  domainVerificationStatus: institute.domainVerificationStatus || "not_started",
  domainRoutingStatus: institute.domainRoutingStatus || "not_configured",
  domainSslStatus: institute.domainSslStatus || "not_configured",
  status: institute.status,
  provisioningStatus: institute.provisioningStatus,
});

const validateAvailability = (institute) => {
  if (!institute) {
    return {
      status: 404,
      code: "INSTITUTE_NOT_FOUND",
      message: "This institute could not be found.",
    };
  }

  if (
    institute.status !== "active" ||
    institute.provisioningStatus !== "ready"
  ) {
    return {
      status: 403,
      code: "INSTITUTE_NOT_AVAILABLE",
      message:
        "This institute is not active or its provisioning is incomplete.",
    };
  }

  return null;
};

/**
 * Resolves an institute from either signed Netlify Edge Proxy headers or, when
 * strict edge mode is disabled during migration, the HTTP Host header.
 * Never trusts Origin, Referer, or unsigned X-Forwarded-Host.
 *
 * Returns:
 * - { mode: "subdomain" | "custom_domain", institute, error: null }
 * - { mode: "reserved_host" | "edge_rejected" | "shared_disabled", institute: null, error: { status, code, message } }
 * - { mode: "subdomain" | "custom_domain", institute: null, error: { status, code, message } }
 * - { mode: "shared_or_local", institute: null, error: null }
 */
export const resolveHostInstitute = async (req) => {
  const edgeVerification = verifyEdgeProxyHeaders(req);
  const directHostname = extractRequestHost(req);

  // Reject any request carrying invalid, forged, or expired edge headers.
  if (edgeVerification.present && !edgeVerification.verified) {
    return {
      mode: "edge_rejected",
      requestHostname: "",
      edgeVerified: false,
      institute: null,
      error: {
        status: 403,
        code: edgeVerification.code,
        message: edgeVerification.message,
      },
    };
  }

  // Enforce strict edge proxy mode except for direct local development traffic.
  if (!edgeVerification.present && edgeVerification.strict) {
    const isAllowedLocalDev =
      process.env.NODE_ENV !== "production" && isLocalHostname(directHostname);

    if (!isAllowedLocalDev) {
      return {
        mode: "edge_rejected",
        requestHostname: directHostname,
        edgeVerified: false,
        institute: null,
        error: {
          status: 403,
          code: "EDGE_PROXY_SIGNATURE_REQUIRED",
          message: "Signed edge proxy headers are required.",
        },
      };
    }
  }

  const requestHostname = edgeVerification.verified
    ? edgeVerification.hostname
    : directHostname;

  if (!requestHostname) {
    return {
      mode: "shared_or_local",
      requestHostname: "",
      edgeVerified: edgeVerification.verified,
      institute: null,
      error: null,
    };
  }

  if (isSharedPlatformEndpointHost(requestHostname)) {
    const isLocalRequest =
      isLocalHostname(requestHostname) && process.env.NODE_ENV !== "production";

    if (!isLocalRequest && !isLegacySharedHostEnabled()) {
      return {
        mode: "shared_disabled",
        requestHostname,
        edgeVerified: edgeVerification.verified,
        institute: null,
        error: {
          status: 403,
          code: "LEGACY_SHARED_HOST_DISABLED",
          message:
            "Shared platform domain access is disabled. Use your institute domain.",
        },
      };
    }

    return {
      mode: "shared_or_local",
      requestHostname,
      edgeVerified: edgeVerification.verified,
      institute: null,
      error: null,
    };
  }

  if (isReservedPlatformHostname(requestHostname)) {
    return {
      mode: "reserved_host",
      requestHostname,
      edgeVerified: edgeVerification.verified,
      institute: null,
      error: {
        status: 404,
        code: "INSTITUTE_NOT_FOUND",
        message: "This host does not correspond to a registered institute.",
      },
    };
  }

  const connection = getPlatformConnection();
  const Institute = getInstituteModel(connection);

  // 1. Free platform subdomain: <slug>.<PLATFORM_BASE_DOMAIN>
  const subdomain = parsePlatformSubdomain(requestHostname);
  if (subdomain.isPlatformSubdomain) {
    if (!subdomain.isValidSingleLabelSlug || subdomain.isReserved) {
      return {
        mode: "subdomain",
        requestHostname,
        institute: null,
        error: {
          status: 404,
          code: "INSTITUTE_NOT_FOUND",
          message: "Institute not found for this subdomain.",
        },
      };
    }

    const institute = await Institute.findOne({ slug: subdomain.slug })
      .select(INSTITUTE_CONTEXT_PROJECTION)
      .lean();
    const availabilityError = validateAvailability(institute);

    if (availabilityError) {
      return {
        mode: "subdomain",
        requestHostname,
        institute: null,
        error: availabilityError,
      };
    }

    return {
      mode: "subdomain",
      requestHostname,
      institute,
      error: null,
    };
  }

  // 2. Custom institute domain: requires verified ownership + active + ready
  const normalizedDomain = normalizeHostname(requestHostname);
  if (!normalizedDomain) {
    return {
      mode: "custom_domain",
      requestHostname,
      institute: null,
      error: {
        status: 404,
        code: "INSTITUTE_NOT_FOUND",
        message: "Institute not found for this domain.",
      },
    };
  }

  const institute = await Institute.findOne({
    domain: normalizedDomain,
  })
    .select(INSTITUTE_CONTEXT_PROJECTION)
    .lean();

  if (!institute || institute.domainVerificationStatus !== "verified") {
    return {
      mode: "custom_domain",
      requestHostname,
      edgeVerified: edgeVerification.verified,
      institute: null,
      error: {
        status: 404,
        code: "INSTITUTE_NOT_FOUND",
        message: "Institute not found or domain ownership is not verified.",
      },
    };
  }

  const availabilityError = validateAvailability(institute);
  if (availabilityError) {
    return {
      mode: "custom_domain",
      requestHostname,
      edgeVerified: edgeVerification.verified,
      institute: null,
      error: availabilityError,
    };
  }

  if (institute.domainRoutingStatus !== "verified") {
    return {
      mode: "custom_domain",
      requestHostname,
      edgeVerified: edgeVerification.verified,
      institute: null,
      error: {
        status: 403,
        code: "DOMAIN_ROUTING_NOT_VERIFIED",
        message: "This custom domain is not configured for active traffic yet.",
      },
    };
  }

  if (institute.domainSslStatus !== "active") {
    return {
      mode: "custom_domain",
      requestHostname,
      edgeVerified: edgeVerification.verified,
      institute: null,
      error: {
        status: 403,
        code: "DOMAIN_SSL_NOT_ACTIVE",
        message: "SSL certificate activation for this custom domain is not complete.",
      },
    };
  }

  return {
    mode: "custom_domain",
    requestHostname,
    edgeVerified: edgeVerification.verified,
    institute,
    error: null,
  };
};

export const resolveInstitute = async (req, res, next) => {
  try {
    const hostResolution = await resolveHostInstitute(req);

    if (hostResolution.error) {
      return res.status(hostResolution.error.status).json({
        success: false,
        code: hostResolution.error.code,
        message: hostResolution.error.message,
      });
    }

    if (hostResolution.institute) {
      req.institute = createInstituteContext(hostResolution.institute);
      req.instituteResolutionMode = hostResolution.mode;
      return next();
    }

    // Shared legacy frontend / shared API proxy / localhost development path.
    const connection = getPlatformConnection();
    const Institute = getInstituteModel(connection);
    const requestHostname = hostResolution.requestHostname;
    const originHostname = parseOriginHostname(req.get("origin"));
    const sharedFrontendHostnames = getSharedFrontendHostnames();

    let institute = null;

    // The HttpOnly selector cookie is issued only after server-verified login.
    const selectedInstitute = String(
      req.cookies?.[getInstituteDomainCookieName()] || ""
    ).trim();

    if (selectedInstitute) {
      if (mongoose.Types.ObjectId.isValid(selectedInstitute)) {
        institute = await Institute.findById(selectedInstitute)
          .select(INSTITUTE_CONTEXT_PROJECTION)
          .lean();
      } else {
        const selectedDomain = normalizeHostname(selectedInstitute);
        if (selectedDomain) {
          institute = await Institute.findOne({
            domain: selectedDomain,
            domainVerificationStatus: "verified",
            domainRoutingStatus: "verified",
            domainSslStatus: "active",
          })
            .select(INSTITUTE_CONTEXT_PROJECTION)
            .lean();
        }
      }

      if (institute) {
        const availabilityError = validateAvailability(institute);
        if (availabilityError) {
          return res.status(availabilityError.status).json({
            success: false,
            code: availabilityError.code,
            message: availabilityError.message,
          });
        }
      }
    }

    const isSharedFrontendRequest =
      sharedFrontendHostnames.has(requestHostname) ||
      sharedFrontendHostnames.has(originHostname);

    // Local development only: explicit EMS_DEV_INSTITUTE_ID fallback.
    // Never enabled in production, and bypassed when emulating the shared Netlify host.
    if (
      !institute &&
      !selectedInstitute &&
      process.env.NODE_ENV !== "production" &&
      isLocalHostname(requestHostname) &&
      !isSharedFrontendRequest
    ) {
      const developmentInstituteId = process.env.EMS_DEV_INSTITUTE_ID;

      if (
        !developmentInstituteId ||
        !mongoose.Types.ObjectId.isValid(developmentInstituteId)
      ) {
        return res.status(400).json({
          success: false,
          code: "DEV_INSTITUTE_NOT_CONFIGURED",
          message:
            "Set a valid EMS_DEV_INSTITUTE_ID in the backend .env file for local development.",
        });
      }

      institute = await Institute.findById(developmentInstituteId)
        .select(INSTITUTE_CONTEXT_PROJECTION)
        .lean();
      const availabilityError = validateAvailability(institute);
      if (availabilityError) {
        return res.status(availabilityError.status).json({
          success: false,
          code: availabilityError.code,
          message: availabilityError.message,
        });
      }
    }

    if (!institute) {
      const missingSharedSession =
        isSharedFrontendRequest && !selectedInstitute;

      return res.status(missingSharedSession ? 401 : 404).json({
        success: false,
        code: missingSharedSession
          ? "INSTITUTE_SESSION_REQUIRED"
          : "INSTITUTE_NOT_FOUND",
        message: missingSharedSession
          ? "Sign in to restore your institute session."
          : "This institute session could not be restored. Please sign in again.",
      });
    }

    req.institute = createInstituteContext(institute);
    req.instituteResolutionMode = "shared_or_local";

    return next();
  } catch (error) {
    return next(error);
  }
};

export default resolveInstitute;
