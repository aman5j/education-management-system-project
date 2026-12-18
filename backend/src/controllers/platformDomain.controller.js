import crypto from "crypto";
import dnsPromises from "node:dns/promises";
import mongoose from "mongoose";

import { getPlatformConnection } from "../config/platformDb.js";
import getInstituteModel from "../models/Institute.js";
import getPlatformAuditLogModel from "../models/PlatformAuditLog.js";
import {
  attachCustomDomainToNetlify,
  detachCustomDomainFromNetlify,
  getSafeNetlifyConfigSummary,
  syncCustomDomainSslFromNetlify,
} from "../services/netlifyDomain.service.js";
import {
  getExpectedRoutingConfig,
  getInstituteFreeSubdomain,
  getVerificationTokenTtlHours,
  getVerificationTokenTtlMs,
  normalizeDnsTargetHostname,
  validateCustomDomainPolicy,
} from "../utils/instituteDomain.js";

const getInstituteModelInstance = () =>
  getInstituteModel(getPlatformConnection());

const getAuditLogModelInstance = () =>
  getPlatformAuditLogModel(getPlatformConnection());

const getVerificationRecordName = (domain) =>
  `_ems-verification.${domain}`;

const hashToken = (token) =>
  crypto.createHash("sha256").update(token).digest("hex");

const safeHashMatch = (storedHash, incomingToken) => {
  if (!storedHash || !incomingToken) return false;

  const stored = Buffer.from(storedHash, "hex");
  const incoming = Buffer.from(hashToken(incomingToken), "hex");

  return (
    stored.length === incoming.length &&
    crypto.timingSafeEqual(stored, incoming)
  );
};

const getEffectiveExpiresAt = (institute) => {
  if (institute.domainVerificationExpiresAt) {
    return new Date(institute.domainVerificationExpiresAt);
  }

  if (institute.domainVerificationRequestedAt) {
    return new Date(
      new Date(institute.domainVerificationRequestedAt).getTime() +
        getVerificationTokenTtlMs()
    );
  }

  return null;
};

const isPendingTokenExpired = (institute) => {
  if (institute?.domainVerificationStatus !== "pending") {
    return false;
  }

  const expiresAt = getEffectiveExpiresAt(institute);
  if (!expiresAt || Number.isNaN(expiresAt.getTime())) {
    return false;
  }

  return Date.now() > expiresAt.getTime();
};

const findInstitute = async (
  id,
  { includeVerificationToken = false } = {}
) => {
  if (!mongoose.Types.ObjectId.isValid(id)) return null;

  const Institute = getInstituteModelInstance();

  let query = Institute.findById(id);

  // The verification hash is select:false in the schema.
  // Load it only for the DNS verification operation.
  if (includeVerificationToken) {
    query = query.select("+domainVerificationTokenHash");
  }

  return query;
};

const recordAuditLog = async ({
  instituteId,
  actor,
  domain = "",
  previousDomain = "",
  action,
  previousStatus = "",
  newStatus = "",
  errorCode = "",
  details = "",
}) => {
  if (!actor?._id) return;

  const PlatformAuditLog = getAuditLogModelInstance();
  await PlatformAuditLog.create({
    instituteId,
    actorId: actor._id,
    actorEmail: actor.email || "",
    domain: domain || "",
    previousDomain: previousDomain || "",
    action,
    previousStatus: previousStatus || "",
    newStatus: newStatus || "",
    errorCode: errorCode || "",
    details: String(details || "").slice(0, 500),
  });
};

const serializeDomainState = (institute) => {
  const subdomainInfo = getInstituteFreeSubdomain(institute.slug);
  const expiresAt =
    institute.domainVerificationStatus === "pending"
      ? getEffectiveExpiresAt(institute)
      : institute.domainVerificationExpiresAt || null;

  const verificationStatus =
    institute.domainVerificationStatus || "not_started";
  const routingStatus = institute.domainRoutingStatus || "not_configured";
  const sslStatus = institute.domainSslStatus || "not_configured";
  const netlifyAttachStatus =
    institute.netlifyDomainAttachStatus || "not_attached";
  const baseExpectedRouting = getExpectedRoutingConfig();
  const netlifySiteDefaultDomain = institute.netlifySiteDefaultDomain || "";
  const cnameTargets = Array.from(
    new Set(
      [
        netlifySiteDefaultDomain,
        ...(baseExpectedRouting.cnameTargets || []),
      ].filter(Boolean)
    )
  );
  const expectedRouting = {
    configured:
      cnameTargets.length > 0 ||
      (baseExpectedRouting.ipAddresses || []).length > 0,
    cnameTargets,
    ipAddresses: baseExpectedRouting.ipAddresses || [],
  };

  return {
    instituteId: institute._id,
    instituteName: institute.name,
    slug: institute.slug,
    ...subdomainInfo,
    domain: institute.domain || "",
    verificationStatus,
    verificationRequestedAt:
      institute.domainVerificationRequestedAt || null,
    verificationExpiresAt: expiresAt,
    verificationExpired: isPendingTokenExpired(institute),
    verifiedAt: institute.domainVerifiedAt || null,
    recordName: institute.domain
      ? getVerificationRecordName(institute.domain)
      : null,
    routingStatus,
    routingCheckedAt: institute.domainRoutingCheckedAt || null,
    routingTarget: institute.domainRoutingTarget || "",
    routingDetails: institute.domainRoutingDetails || "",
    routingErrorCode: institute.domainRoutingErrorCode || "",
    sslStatus,
    sslUpdatedAt: institute.domainSslUpdatedAt || null,
    netlifySiteId: institute.netlifySiteId || "",
    netlifySiteDefaultDomain,
    netlifyAttachStatus,
    netlifyAttachedAt: institute.netlifyDomainAttachedAt || null,
    netlifySslStatus: institute.netlifySslStatus || "",
    netlifySslExpiresAt: institute.netlifySslExpiresAt || null,
    netlifyLastSyncedAt: institute.netlifyLastSyncedAt || null,
    netlifyLastErrorCode: institute.netlifyLastErrorCode || "",
    netlifyLastErrorDetails: institute.netlifyLastErrorDetails || "",
    netlifyConfig: getSafeNetlifyConfigSummary(),
    domainOperational: Boolean(
      institute.domain &&
        verificationStatus === "verified" &&
        routingStatus === "verified" &&
        sslStatus === "active"
    ),
    expectedRouting,
    verificationTokenTtlHours: getVerificationTokenTtlHours(),
    instituteStatus: institute.status,
    provisioningStatus: institute.provisioningStatus,
  };
};

// GET /api/platform/institutes/:id/domain
export const getPlatformDomainStatus = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid institute ID.",
      });
    }

    const institute = await findInstitute(req.params.id);

    if (!institute) {
      return res.status(404).json({
        success: false,
        message: "Institute not found.",
      });
    }

    return res.status(200).json({
      success: true,
      data: serializeDomainState(institute),
    });
  } catch (error) {
    return next(error);
  }
};

// PUT /api/platform/institutes/:id/domain
export const updatePlatformInstituteDomain = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid institute ID.",
      });
    }

    const rawDomain = req.body?.domain;
    if (typeof rawDomain !== "string" || !rawDomain.trim()) {
      return res.status(400).json({
        success: false,
        code: "INSTITUTE_DOMAIN_REQUIRED",
        message:
          "Enter a valid custom domain hostname. Use the remove action to clear an existing domain.",
      });
    }

    const domainPolicy = validateCustomDomainPolicy(rawDomain);
    if (!domainPolicy.valid) {
      return res.status(400).json({
        success: false,
        code: domainPolicy.code,
        message: domainPolicy.message,
      });
    }

    const Institute = getInstituteModelInstance();
    const institute = await findInstitute(req.params.id);

    if (!institute) {
      return res.status(404).json({
        success: false,
        message: "Institute not found.",
      });
    }

    const nextDomain = domainPolicy.normalized;
    const previousDomain = institute.domain || "";

    if (previousDomain === nextDomain) {
      return res.status(200).json({
        success: true,
        message: "Custom domain is unchanged.",
        data: serializeDomainState(institute),
      });
    }

    const duplicate = await Institute.findOne({
      domain: nextDomain,
      _id: { $ne: institute._id },
    })
      .select("_id")
      .lean();

    if (duplicate) {
      return res.status(409).json({
        success: false,
        code: "INSTITUTE_DOMAIN_ALREADY_EXISTS",
        message: "This domain is already registered to another institute.",
      });
    }

    const hasAttachedProviderHost = Boolean(
      previousDomain &&
        institute.netlifySiteId &&
        ["attached", "detach_pending", "failed"].includes(
          institute.netlifyDomainAttachStatus
        )
    );
    const detachedSiteId = institute.netlifySiteId || "";

    if (hasAttachedProviderHost) {
      try {
        await detachCustomDomainFromNetlify({
          hostname: previousDomain,
          siteId: detachedSiteId,
        });

        await recordAuditLog({
          instituteId: institute._id,
          actor: req.platformUser,
          domain: nextDomain,
          previousDomain,
          action: "netlify_detach_succeeded",
          previousStatus: institute.netlifyDomainAttachStatus,
          newStatus: "not_attached",
          details: `Detached previous domain ${previousDomain} from Netlify site ${detachedSiteId} prior to replacement.`,
        });
      } catch (detachError) {
        institute.netlifyDomainAttachStatus = "detach_pending";
        institute.netlifyLastSyncedAt = new Date();
        institute.netlifyLastErrorCode =
          detachError?.code || "NETLIFY_DETACH_FAILED";
        institute.netlifyLastErrorDetails = String(
          detachError?.message || "Failed to detach previous domain from Netlify."
        ).slice(0, 500);
        await institute.save();

        await recordAuditLog({
          instituteId: institute._id,
          actor: req.platformUser,
          domain: previousDomain,
          action: "netlify_detach_failed",
          previousStatus: institute.netlifyDomainAttachStatus,
          newStatus: "detach_pending",
          errorCode: institute.netlifyLastErrorCode,
          details: `Failed to detach ${previousDomain} from Netlify site ${detachedSiteId}: ${institute.netlifyLastErrorDetails}`,
        });

        return res.status(detachError?.status || 502).json({
          success: false,
          code: institute.netlifyLastErrorCode,
          message:
            "Could not detach the existing custom domain from Netlify before replacing it. Previous domain was preserved; retry shortly.",
          data: serializeDomainState(institute),
        });
      }
    }

    const previousStatus = institute.domainVerificationStatus || "not_started";
    institute.domain = nextDomain;
    await institute.save();

    await recordAuditLog({
      instituteId: institute._id,
      actor: req.platformUser,
      domain: nextDomain,
      previousDomain,
      action: previousDomain ? "domain_edited" : "domain_added",
      previousStatus,
      newStatus: institute.domainVerificationStatus || "not_started",
      details: previousDomain
        ? `Custom domain changed from ${previousDomain} to ${nextDomain}; ownership, routing, and SSL states reset.`
        : `Custom domain ${nextDomain} added.`,
    });

    return res.status(200).json({
      success: true,
      message: previousDomain
        ? "Custom domain updated. Ownership and routing verification have been reset."
        : "Custom domain added. Generate a DNS TXT record to verify ownership.",
      data: serializeDomainState(institute),
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        code: "INSTITUTE_DOMAIN_ALREADY_EXISTS",
        message: "This domain is already registered to another institute.",
      });
    }

    return next(error);
  }
};

// DELETE /api/platform/institutes/:id/domain
export const removePlatformInstituteDomain = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid institute ID.",
      });
    }

    const institute = await findInstitute(req.params.id);

    if (!institute) {
      return res.status(404).json({
        success: false,
        message: "Institute not found.",
      });
    }

    if (!institute.domain) {
      return res.status(400).json({
        success: false,
        code: "NO_CUSTOM_DOMAIN",
        message: "This institute does not have a custom domain to remove.",
      });
    }

    const previousDomain = institute.domain;
    const previousStatus = institute.domainVerificationStatus || "not_started";
    const detachedSiteId = institute.netlifySiteId || "";
    const hasAttachedProviderHost = Boolean(
      detachedSiteId &&
        ["attached", "detach_pending", "failed"].includes(
          institute.netlifyDomainAttachStatus
        )
    );

    if (hasAttachedProviderHost) {
      try {
        await detachCustomDomainFromNetlify({
          hostname: previousDomain,
          siteId: detachedSiteId,
        });

        await recordAuditLog({
          instituteId: institute._id,
          actor: req.platformUser,
          domain: "",
          previousDomain,
          action: "netlify_detach_succeeded",
          previousStatus: institute.netlifyDomainAttachStatus,
          newStatus: "not_attached",
          details: `Detached ${previousDomain} from Netlify site ${detachedSiteId}.`,
        });
      } catch (detachError) {
        institute.netlifyDomainAttachStatus = "detach_pending";
        institute.netlifyLastSyncedAt = new Date();
        institute.netlifyLastErrorCode =
          detachError?.code || "NETLIFY_DETACH_FAILED";
        institute.netlifyLastErrorDetails = String(
          detachError?.message || "Failed to detach custom domain from Netlify."
        ).slice(0, 500);
        await institute.save();

        await recordAuditLog({
          instituteId: institute._id,
          actor: req.platformUser,
          domain: previousDomain,
          action: "netlify_detach_failed",
          previousStatus: institute.netlifyDomainAttachStatus,
          newStatus: "detach_pending",
          errorCode: institute.netlifyLastErrorCode,
          details: `Failed to detach ${previousDomain} from Netlify site ${detachedSiteId}: ${institute.netlifyLastErrorDetails}`,
        });

        return res.status(detachError?.status || 502).json({
          success: false,
          code: institute.netlifyLastErrorCode,
          message:
            "Could not detach custom domain from Netlify. Domain association was preserved for safe retry.",
          data: serializeDomainState(institute),
        });
      }
    }

    institute.domain = "";
    await institute.save();

    await recordAuditLog({
      instituteId: institute._id,
      actor: req.platformUser,
      domain: "",
      previousDomain,
      action: "domain_removed",
      previousStatus,
      newStatus: "not_started",
      details: `Custom domain ${previousDomain} removed. Free platform subdomain preserved.`,
    });

    return res.status(200).json({
      success: true,
      message:
        "Custom domain removed safely. The institute's free subdomain remains active.",
      data: serializeDomainState(institute),
    });
  } catch (error) {
    return next(error);
  }
};

// POST /api/platform/institutes/:id/domain/request-verification
export const requestPlatformDomainVerification = async (
  req,
  res,
  next
) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid institute ID.",
      });
    }

    const institute = await findInstitute(req.params.id);

    if (!institute) {
      return res.status(404).json({
        success: false,
        message: "Institute not found.",
      });
    }

    if (!institute.domain) {
      return res.status(400).json({
        success: false,
        code: "INSTITUTE_DOMAIN_REQUIRED",
        message: "Add an institute domain before requesting verification.",
      });
    }

    const domainPolicy = validateCustomDomainPolicy(institute.domain);
    if (!domainPolicy.valid) {
      return res.status(400).json({
        success: false,
        code: domainPolicy.code,
        message: domainPolicy.message,
      });
    }

    if (institute.domainVerificationStatus === "verified") {
      return res.status(409).json({
        success: false,
        code: "DOMAIN_ALREADY_VERIFIED",
        message: "This domain is already verified.",
      });
    }

    const previousStatus = institute.domainVerificationStatus || "not_started";
    const token = crypto.randomBytes(32).toString("hex");
    const requestedAt = new Date();
    const expiresAt = new Date(
      requestedAt.getTime() + getVerificationTokenTtlMs()
    );

    institute.domainVerificationTokenHash = hashToken(token);
    institute.domainVerificationStatus = "pending";
    institute.domainVerificationRequestedAt = requestedAt;
    institute.domainVerificationExpiresAt = expiresAt;
    institute.domainVerifiedAt = null;

    await institute.save();

    await recordAuditLog({
      instituteId: institute._id,
      actor: req.platformUser,
      domain: institute.domain,
      action: "verification_requested",
      previousStatus,
      newStatus: "pending",
      details: `DNS TXT verification token generated (expires ${expiresAt.toISOString()}).`,
    });

    return res.status(200).json({
      success: true,
      message:
        "Add the following DNS TXT record to verify domain ownership.",
      data: {
        ...serializeDomainState(institute),
        dnsRecord: {
          type: "TXT",
          name: getVerificationRecordName(institute.domain),
          value: `ems-domain-verification=${token}`,
        },
      },
    });
  } catch (error) {
    return next(error);
  }
};

// POST /api/platform/institutes/:id/domain/verify
export const verifyPlatformDomain = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid institute ID.",
      });
    }

    // Important: explicitly load the select:false verification hash.
    const institute = await findInstitute(req.params.id, {
      includeVerificationToken: true,
    });

    if (!institute) {
      return res.status(404).json({
        success: false,
        message: "Institute not found.",
      });
    }

    if (!institute.domain) {
      return res.status(400).json({
        success: false,
        code: "INSTITUTE_DOMAIN_REQUIRED",
        message: "No domain is registered for this institute.",
      });
    }

    const domainPolicy = validateCustomDomainPolicy(institute.domain);
    if (!domainPolicy.valid) {
      return res.status(400).json({
        success: false,
        code: domainPolicy.code,
        message: domainPolicy.message,
      });
    }

    if (institute.domainVerificationStatus === "verified") {
      return res.status(200).json({
        success: true,
        message: "Domain is already verified.",
        data: serializeDomainState(institute),
      });
    }

    if (
      institute.domainVerificationStatus !== "pending" ||
      !institute.domainVerificationTokenHash
    ) {
      return res.status(409).json({
        success: false,
        code: "DOMAIN_VERIFICATION_NOT_REQUESTED",
        message: "Request domain verification before checking DNS.",
      });
    }

    if (isPendingTokenExpired(institute)) {
      institute.domainVerificationStatus = "not_started";
      institute.domainVerificationTokenHash = null;
      institute.domainVerificationExpiresAt = null;
      await institute.save();

      await recordAuditLog({
        instituteId: institute._id,
        actor: req.platformUser,
        domain: institute.domain,
        action: "verification_expired",
        previousStatus: "pending",
        newStatus: "not_started",
        errorCode: "DOMAIN_VERIFICATION_TOKEN_EXPIRED",
        details: "Verification token expired before DNS check succeeded.",
      });

      return res.status(410).json({
        success: false,
        code: "DOMAIN_VERIFICATION_TOKEN_EXPIRED",
        message:
          "The verification token has expired. Generate a fresh DNS TXT record and try again.",
        data: serializeDomainState(institute),
      });
    }

    const recordName = getVerificationRecordName(institute.domain);

    let records;

    try {
      records = await dnsPromises.resolveTxt(recordName);
    } catch (error) {
      if (error.code === "ENODATA" || error.code === "ENOTFOUND") {
        await recordAuditLog({
          instituteId: institute._id,
          actor: req.platformUser,
          domain: institute.domain,
          action: "verification_failed",
          previousStatus: "pending",
          newStatus: "pending",
          errorCode: "DOMAIN_TXT_RECORD_NOT_FOUND",
          details: `TXT lookup returned ${error.code} for ${recordName}.`,
        });

        return res.status(409).json({
          success: false,
          code: "DOMAIN_TXT_RECORD_NOT_FOUND",
          message:
            "The verification TXT record was not found. Check your DNS settings and try again after propagation.",
          data: {
            ...serializeDomainState(institute),
            recordName,
            dnsErrorCode: error.code,
          },
        });
      }

      if (
        error.code === "ESERVFAIL" ||
        error.code === "ETIMEOUT" ||
        error.code === "ECONNREFUSED"
      ) {
        await recordAuditLog({
          instituteId: institute._id,
          actor: req.platformUser,
          domain: institute.domain,
          action: "verification_failed",
          previousStatus: "pending",
          newStatus: "pending",
          errorCode: "DOMAIN_DNS_LOOKUP_FAILED",
          details: `DNS resolver error (${error.code}) while checking ${recordName}.`,
        });

        return res.status(503).json({
          success: false,
          code: "DOMAIN_DNS_LOOKUP_FAILED",
          message:
            "DNS lookup failed temporarily while checking the TXT record. Please retry shortly.",
          data: {
            ...serializeDomainState(institute),
            recordName,
            dnsErrorCode: error.code,
          },
        });
      }

      return next(error);
    }

    if (
      !Array.isArray(records) ||
      records.some(
        (entry) =>
          !Array.isArray(entry) && typeof entry !== "string"
      )
    ) {
      await recordAuditLog({
        instituteId: institute._id,
        actor: req.platformUser,
        domain: institute.domain,
        action: "verification_failed",
        previousStatus: "pending",
        newStatus: "pending",
        errorCode: "DOMAIN_DNS_MALFORMED_RESPONSE",
        details: `Malformed DNS TXT response received for ${recordName}.`,
      });

      return res.status(409).json({
        success: false,
        code: "DOMAIN_DNS_MALFORMED_RESPONSE",
        message: "Received an unexpected DNS TXT response format.",
        data: {
          ...serializeDomainState(institute),
          recordName,
        },
      });
    }

    const expectedPrefix = "ems-domain-verification=";

    const candidateTokens = records
      .map((parts) =>
        (Array.isArray(parts) ? parts.join("") : String(parts || "")).trim()
      )
      .filter((value) => value.startsWith(expectedPrefix))
      .map((value) => value.slice(expectedPrefix.length));

    const matched = candidateTokens.some((suppliedToken) =>
      safeHashMatch(institute.domainVerificationTokenHash, suppliedToken)
    );

    if (!matched) {
      await recordAuditLog({
        instituteId: institute._id,
        actor: req.platformUser,
        domain: institute.domain,
        action: "verification_failed",
        previousStatus: "pending",
        newStatus: "pending",
        errorCode: "DOMAIN_VERIFICATION_VALUE_MISMATCH",
        details: `TXT record(s) found for ${recordName}, but none matched the active verification token.`,
      });

      return res.status(409).json({
        success: false,
        code: "DOMAIN_VERIFICATION_VALUE_MISMATCH",
        message:
          "A TXT record exists, but its verification value does not match.",
        data: {
          ...serializeDomainState(institute),
          recordName,
        },
      });
    }

    institute.domainVerificationStatus = "verified";
    institute.domainVerifiedAt = new Date();
    institute.domainVerificationTokenHash = null;
    institute.domainVerificationExpiresAt = null;

    await institute.save();

    await recordAuditLog({
      instituteId: institute._id,
      actor: req.platformUser,
      domain: institute.domain,
      action: "verification_succeeded",
      previousStatus: "pending",
      newStatus: "verified",
      details: `Domain ownership verified via TXT record ${recordName}.`,
    });

    return res.status(200).json({
      success: true,
      message: "Domain ownership verified successfully.",
      data: serializeDomainState(institute),
    });
  } catch (error) {
    return next(error);
  }
};

const safeDnsQuery = async (fn) => {
  try {
    const records = await fn();
    return {
      records: Array.isArray(records) ? records : [],
      errorCode: null,
    };
  } catch (error) {
    return {
      records: [],
      errorCode: error?.code || "DNS_ERROR",
    };
  }
};

const TRANSIENT_DNS_ERRORS = new Set([
  "ESERVFAIL",
  "ETIMEOUT",
  "ECONNREFUSED",
]);

const MISSING_DNS_ERRORS = new Set(["ENODATA", "ENOTFOUND"]);

// POST /api/platform/institutes/:id/domain/check-routing
export const checkPlatformDomainRouting = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid institute ID.",
      });
    }

    const institute = await findInstitute(req.params.id);

    if (!institute) {
      return res.status(404).json({
        success: false,
        message: "Institute not found.",
      });
    }

    if (!institute.domain) {
      return res.status(400).json({
        success: false,
        code: "INSTITUTE_DOMAIN_REQUIRED",
        message: "Add an institute domain before checking DNS routing.",
      });
    }

    const domainPolicy = validateCustomDomainPolicy(institute.domain);
    if (!domainPolicy.valid) {
      return res.status(400).json({
        success: false,
        code: domainPolicy.code,
        message: domainPolicy.message,
      });
    }

    const domain = institute.domain;
    const previousRoutingStatus =
      institute.domainRoutingStatus || "not_configured";
    const baseExpectedRouting = getExpectedRoutingConfig();
    const expectedCnameTargets = Array.from(
      new Set(
        [
          institute.netlifySiteDefaultDomain || "",
          ...(baseExpectedRouting.cnameTargets || []),
        ].filter(Boolean)
      )
    );
    const expectedRouting = {
      configured:
        expectedCnameTargets.length > 0 ||
        (baseExpectedRouting.ipAddresses || []).length > 0,
      cnameTargets: expectedCnameTargets,
      ipAddresses: baseExpectedRouting.ipAddresses || [],
    };
    const checkedAt = new Date();

    if (!expectedRouting.configured) {
      institute.domainRoutingStatus = "not_configured";
      institute.domainRoutingCheckedAt = checkedAt;
      institute.domainRoutingTarget = "";
      institute.domainRoutingErrorCode = "ROUTING_TARGET_NOT_CONFIGURED";
      institute.domainRoutingDetails =
        "Expected DNS routing target (DOMAIN_ROUTING_EXPECTED_CNAME or DOMAIN_ROUTING_EXPECTED_IPS) is not configured.";
      await institute.save();

      await recordAuditLog({
        instituteId: institute._id,
        actor: req.platformUser,
        domain,
        action: "routing_check_performed",
        previousStatus: previousRoutingStatus,
        newStatus: "not_configured",
        errorCode: "ROUTING_TARGET_NOT_CONFIGURED",
        details: institute.domainRoutingDetails,
      });

      return res.status(409).json({
        success: false,
        code: "ROUTING_TARGET_NOT_CONFIGURED",
        message:
          "Platform DNS routing targets are not configured yet. Configure DOMAIN_ROUTING_EXPECTED_CNAME or DOMAIN_ROUTING_EXPECTED_IPS before verifying routing.",
        data: serializeDomainState(institute),
      });
    }

    const [cnameQuery, aQuery, aaaaQuery] = await Promise.all([
      safeDnsQuery(() => dnsPromises.resolveCname(domain)),
      safeDnsQuery(() => dnsPromises.resolve4(domain)),
      safeDnsQuery(() => dnsPromises.resolve6(domain)),
    ]);

    const observedCnames = cnameQuery.records
      .map((item) => normalizeDnsTargetHostname(String(item || "")))
      .filter(Boolean);
    const observedIpv4 = aQuery.records
      .map((item) => String(item || "").trim().toLowerCase())
      .filter(Boolean);
    const observedIpv6 = aaaaQuery.records
      .map((item) => String(item || "").trim().toLowerCase())
      .filter(Boolean);
    const observedIps = [...observedIpv4, ...observedIpv6];

    const matchedCname = observedCnames.find((target) =>
      expectedRouting.cnameTargets.includes(target)
    );
    const matchedIp = observedIps.find((ip) =>
      expectedRouting.ipAddresses.includes(ip)
    );

    const diagnostics = {
      cname: observedCnames,
      a: observedIpv4,
      aaaa: observedIpv6,
      cnameError: cnameQuery.errorCode,
      aError: aQuery.errorCode,
      aaaaError: aaaaQuery.errorCode,
    };

    const conflictingIps =
      !matchedCname && matchedIp && expectedRouting.ipAddresses.length > 0
        ? observedIps.filter(
            (ip) => !expectedRouting.ipAddresses.includes(ip)
          )
        : [];

    if (conflictingIps.length > 0) {
      const observedSummary = [...observedCnames, ...observedIps]
        .slice(0, 6)
        .join(", ");

      institute.domainRoutingStatus = "failed";
      institute.domainRoutingCheckedAt = checkedAt;
      institute.domainRoutingTarget = observedSummary.slice(0, 255);
      institute.domainRoutingErrorCode = "ROUTING_DNS_CONFLICT";
      institute.domainRoutingDetails = `Conflicting DNS records detected (${conflictingIps.join(", ")}) alongside the expected target (${matchedIp}). Remove old A/AAAA records at your DNS provider.`;
      await institute.save();

      await recordAuditLog({
        instituteId: institute._id,
        actor: req.platformUser,
        domain,
        action: "routing_check_performed",
        previousStatus: previousRoutingStatus,
        newStatus: "failed",
        errorCode: "ROUTING_DNS_CONFLICT",
        details: institute.domainRoutingDetails,
      });

      return res.status(409).json({
        success: false,
        code: "ROUTING_DNS_CONFLICT",
        message: institute.domainRoutingDetails,
        data: {
          ...serializeDomainState(institute),
          diagnostics,
        },
      });
    }

    if (matchedCname || matchedIp) {
      const matchedTarget = matchedCname || matchedIp;
      institute.domainRoutingStatus = "verified";
      institute.domainRoutingCheckedAt = checkedAt;
      institute.domainRoutingTarget = matchedTarget;
      institute.domainRoutingErrorCode = "";
      institute.domainRoutingDetails = matchedCname
        ? `CNAME record points to expected target (${matchedCname}).`
        : `A/AAAA record points to expected IP (${matchedIp}).`;

      await institute.save();

      await recordAuditLog({
        instituteId: institute._id,
        actor: req.platformUser,
        domain,
        action: "routing_verified",
        previousStatus: previousRoutingStatus,
        newStatus: "verified",
        details: institute.domainRoutingDetails,
      });

      return res.status(200).json({
        success: true,
        message: "DNS routing verified successfully.",
        data: {
          ...serializeDomainState(institute),
          diagnostics,
        },
      });
    }

    const queryErrors = [
      cnameQuery.errorCode,
      aQuery.errorCode,
      aaaaQuery.errorCode,
    ].filter(Boolean);

    const hasObservedRecords =
      observedCnames.length > 0 || observedIps.length > 0;
    const hasTransientError =
      !hasObservedRecords &&
      queryErrors.some((code) => TRANSIENT_DNS_ERRORS.has(code));

    if (hasTransientError) {
      institute.domainRoutingStatus = "pending";
      institute.domainRoutingCheckedAt = checkedAt;
      institute.domainRoutingTarget = "";
      institute.domainRoutingErrorCode = "ROUTING_DNS_LOOKUP_FAILED";
      institute.domainRoutingDetails =
        "DNS lookup failed temporarily while checking routing records. Retry shortly.";
      await institute.save();

      await recordAuditLog({
        instituteId: institute._id,
        actor: req.platformUser,
        domain,
        action: "routing_check_performed",
        previousStatus: previousRoutingStatus,
        newStatus: "pending",
        errorCode: "ROUTING_DNS_LOOKUP_FAILED",
        details: `Transient DNS error during routing check (${queryErrors.join(", ")}).`,
      });

      return res.status(503).json({
        success: false,
        code: "ROUTING_DNS_LOOKUP_FAILED",
        message: institute.domainRoutingDetails,
        data: {
          ...serializeDomainState(institute),
          diagnostics,
        },
      });
    }

    if (!hasObservedRecords) {
      const onlyMissingErrors =
        queryErrors.length > 0 &&
        queryErrors.every((code) => MISSING_DNS_ERRORS.has(code));

      const isApexCandidate = domain.split(".").length === 2;
      const apexHint = isApexCandidate
        ? " Note: apex/root domains often require ALIAS/ANAME flattening or A/AAAA records at the registrar instead of a standard CNAME."
        : "";

      institute.domainRoutingStatus = onlyMissingErrors ? "pending" : "failed";
      institute.domainRoutingCheckedAt = checkedAt;
      institute.domainRoutingTarget = "";
      institute.domainRoutingErrorCode = "ROUTING_DNS_RECORD_NOT_FOUND";
      institute.domainRoutingDetails =
        `No CNAME, A, or AAAA routing records were found for ${domain}. DNS propagation may still be in progress.${apexHint}`;
      await institute.save();

      await recordAuditLog({
        instituteId: institute._id,
        actor: req.platformUser,
        domain,
        action: "routing_check_performed",
        previousStatus: previousRoutingStatus,
        newStatus: institute.domainRoutingStatus,
        errorCode: "ROUTING_DNS_RECORD_NOT_FOUND",
        details: institute.domainRoutingDetails,
      });

      return res.status(409).json({
        success: false,
        code: "ROUTING_DNS_RECORD_NOT_FOUND",
        message: institute.domainRoutingDetails,
        data: {
          ...serializeDomainState(institute),
          diagnostics,
        },
      });
    }

    const observedSummary = [...observedCnames, ...observedIps]
      .slice(0, 5)
      .join(", ");

    institute.domainRoutingStatus = "failed";
    institute.domainRoutingCheckedAt = checkedAt;
    institute.domainRoutingTarget = observedSummary.slice(0, 255);
    institute.domainRoutingErrorCode = "ROUTING_TARGET_MISMATCH";
    institute.domainRoutingDetails =
      `DNS records (${observedSummary}) do not match the expected platform routing target.`;
    await institute.save();

    await recordAuditLog({
      instituteId: institute._id,
      actor: req.platformUser,
      domain,
      action: "routing_check_performed",
      previousStatus: previousRoutingStatus,
      newStatus: "failed",
      errorCode: "ROUTING_TARGET_MISMATCH",
      details: institute.domainRoutingDetails,
    });

    return res.status(409).json({
      success: false,
      code: "ROUTING_TARGET_MISMATCH",
      message: institute.domainRoutingDetails,
      data: {
        ...serializeDomainState(institute),
        diagnostics,
      },
    });
  } catch (error) {
    return next(error);
  }
};

// GET /api/platform/institutes/:id/domain/history
export const getPlatformDomainHistory = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid institute ID.",
      });
    }

    const institute = await findInstitute(req.params.id);
    if (!institute) {
      return res.status(404).json({
        success: false,
        message: "Institute not found.",
      });
    }

    const limit = Math.min(
      Math.max(Number.parseInt(req.query.limit, 10) || 25, 1),
      100
    );

    const PlatformAuditLog = getAuditLogModelInstance();
    const history = await PlatformAuditLog.find({ instituteId: institute._id })
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .lean();

    return res.status(200).json({
      success: true,
      data: {
        instituteId: institute._id,
        history,
      },
    });
  } catch (error) {
    return next(error);
  }
};

// POST /api/platform/institutes/:id/domain/attach-netlify
export const attachPlatformDomainToNetlify = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid institute ID.",
      });
    }

    const Institute = getInstituteModelInstance();
    const institute = await findInstitute(req.params.id);
    if (!institute) {
      return res.status(404).json({
        success: false,
        message: "Institute not found.",
      });
    }

    if (!institute.domain) {
      return res.status(400).json({
        success: false,
        code: "INSTITUTE_DOMAIN_REQUIRED",
        message: "Add an institute custom domain before attaching it to Netlify.",
      });
    }

    const domainPolicy = validateCustomDomainPolicy(institute.domain);
    if (!domainPolicy.valid) {
      return res.status(400).json({
        success: false,
        code: domainPolicy.code,
        message: domainPolicy.message,
      });
    }

    if (institute.domainVerificationStatus !== "verified") {
      return res.status(409).json({
        success: false,
        code: "DOMAIN_OWNERSHIP_NOT_VERIFIED",
        message:
          "Verify custom domain ownership via DNS TXT before attaching it to Netlify.",
        data: serializeDomainState(institute),
      });
    }

    const duplicate = await Institute.findOne({
      domain: institute.domain,
      _id: { $ne: institute._id },
    })
      .select("_id")
      .lean();

    if (duplicate) {
      return res.status(409).json({
        success: false,
        code: "INSTITUTE_DOMAIN_ALREADY_EXISTS",
        message: "This domain is already registered to another institute.",
      });
    }

    const previousAttachStatus =
      institute.netlifyDomainAttachStatus || "not_attached";

    try {
      const attachResult = await attachCustomDomainToNetlify({
        hostname: institute.domain,
        preferredSiteId: institute.netlifySiteId || "",
      });

      const now = new Date();
      institute.netlifySiteId = attachResult.siteId;
      institute.netlifySiteDefaultDomain =
        attachResult.siteDefaultDomain || "";
      institute.netlifyDomainAttachStatus = "attached";
      institute.netlifyDomainAttachedAt =
        institute.netlifyDomainAttachedAt || now;
      institute.netlifyLastSyncedAt = now;
      institute.netlifyLastErrorCode = "";
      institute.netlifyLastErrorDetails = "";

      if (institute.domainSslStatus !== "active") {
        institute.domainSslStatus = "pending";
        institute.netlifySslStatus =
          institute.domainRoutingStatus === "verified"
            ? "pending_provisioning"
            : "pending_dns";
        institute.domainSslUpdatedAt = now;
      }

      await institute.save();

      await recordAuditLog({
        instituteId: institute._id,
        actor: req.platformUser,
        domain: institute.domain,
        action: "netlify_attach_succeeded",
        previousStatus: previousAttachStatus,
        newStatus: "attached",
        details: attachResult.alreadyAttached
          ? `Synced existing Netlify custom-domain alias on site ${attachResult.siteId} (${attachResult.siteDefaultDomain || "default target"}).`
          : `Attached ${institute.domain} to Netlify site ${attachResult.siteId} (${attachResult.siteDefaultDomain || "custom-domain site"}).`,
      });

      return res.status(200).json({
        success: true,
        message: attachResult.alreadyAttached
          ? "Custom domain alias is already present on Netlify and synced."
          : "Custom domain attached to Netlify site successfully.",
        data: serializeDomainState(institute),
      });
    } catch (error) {
      const now = new Date();
      institute.netlifyDomainAttachStatus = "failed";
      institute.netlifyLastSyncedAt = now;
      institute.netlifyLastErrorCode = error?.code || "NETLIFY_ATTACH_FAILED";
      institute.netlifyLastErrorDetails = String(
        error?.details || error?.message || "Failed to attach domain to Netlify."
      ).slice(0, 500);
      await institute.save();

      await recordAuditLog({
        instituteId: institute._id,
        actor: req.platformUser,
        domain: institute.domain,
        action: "netlify_attach_failed",
        previousStatus: previousAttachStatus,
        newStatus: "failed",
        errorCode: institute.netlifyLastErrorCode,
        details: institute.netlifyLastErrorDetails,
      });

      return res.status(error?.status || 502).json({
        success: false,
        code: institute.netlifyLastErrorCode,
        message: error?.message || "Failed to attach domain to Netlify.",
        data: serializeDomainState(institute),
      });
    }
  } catch (error) {
    return next(error);
  }
};

const handleNetlifySslOperation = async (
  req,
  res,
  next,
  { triggerProvision = false } = {}
) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid institute ID.",
      });
    }

    const institute = await findInstitute(req.params.id);
    if (!institute) {
      return res.status(404).json({
        success: false,
        message: "Institute not found.",
      });
    }

    if (!institute.domain) {
      return res.status(400).json({
        success: false,
        code: "INSTITUTE_DOMAIN_REQUIRED",
        message: "Add a custom domain before managing SSL.",
      });
    }

    if (institute.domainVerificationStatus !== "verified") {
      return res.status(409).json({
        success: false,
        code: "DOMAIN_OWNERSHIP_NOT_VERIFIED",
        message:
          "Verify custom domain ownership via DNS TXT before provisioning or syncing SSL.",
        data: serializeDomainState(institute),
      });
    }

    if (
      !institute.netlifySiteId ||
      institute.netlifyDomainAttachStatus !== "attached"
    ) {
      return res.status(409).json({
        success: false,
        code: "NETLIFY_SITE_NOT_ATTACHED",
        message:
          "Attach the custom domain to Netlify before provisioning or syncing SSL.",
        data: serializeDomainState(institute),
      });
    }

    const previousSslStatus = institute.domainSslStatus || "not_configured";

    try {
      const syncResult = await syncCustomDomainSslFromNetlify({
        hostname: institute.domain,
        siteId: institute.netlifySiteId,
        routingStatus: institute.domainRoutingStatus,
        triggerProvision,
      });

      institute.netlifySiteDefaultDomain =
        syncResult.siteDefaultDomain || institute.netlifySiteDefaultDomain;
      institute.domainSslStatus = syncResult.domainSslStatus;
      institute.netlifySslStatus = syncResult.netlifySslStatus;
      institute.netlifySslExpiresAt = syncResult.netlifySslExpiresAt;
      institute.domainSslUpdatedAt = syncResult.syncedAt;
      institute.netlifyLastSyncedAt = syncResult.syncedAt;
      institute.netlifyLastErrorCode = syncResult.errorCode || "";
      institute.netlifyLastErrorDetails = syncResult.errorCode
        ? String(syncResult.details || "").slice(0, 500)
        : "";

      await institute.save();

      const action = triggerProvision
        ? "ssl_provision_requested"
        : syncResult.domainSslStatus === "active"
          ? "ssl_activated"
          : syncResult.domainSslStatus === "failed"
            ? "ssl_failed"
            : "ssl_sync_checked";

      await recordAuditLog({
        instituteId: institute._id,
        actor: req.platformUser,
        domain: institute.domain,
        action,
        previousStatus: previousSslStatus,
        newStatus: institute.domainSslStatus,
        errorCode: syncResult.errorCode || "",
        details: syncResult.details,
      });

      return res.status(200).json({
        success: true,
        message: syncResult.details,
        data: serializeDomainState(institute),
      });
    } catch (error) {
      const now = new Date();
      institute.netlifyLastSyncedAt = now;
      institute.netlifySslStatus = "sync_error";
      institute.netlifyLastErrorCode =
        error?.code || "NETLIFY_SSL_SYNC_FAILED";
      institute.netlifyLastErrorDetails = String(
        error?.details || error?.message || "Failed to synchronize Netlify SSL."
      ).slice(0, 500);
      await institute.save();

      await recordAuditLog({
        instituteId: institute._id,
        actor: req.platformUser,
        domain: institute.domain,
        action: "ssl_failed",
        previousStatus: previousSslStatus,
        newStatus: institute.domainSslStatus || "pending",
        errorCode: institute.netlifyLastErrorCode,
        details: institute.netlifyLastErrorDetails,
      });

      return res.status(error?.status || 502).json({
        success: false,
        code: institute.netlifyLastErrorCode,
        message: error?.message || "Failed to synchronize SSL status with Netlify.",
        data: serializeDomainState(institute),
      });
    }
  } catch (error) {
    return next(error);
  }
};

// POST /api/platform/institutes/:id/domain/provision-ssl
export const provisionPlatformDomainSsl = (req, res, next) =>
  handleNetlifySslOperation(req, res, next, { triggerProvision: true });

// POST /api/platform/institutes/:id/domain/sync-ssl
export const syncPlatformDomainSsl = (req, res, next) =>
  handleNetlifySslOperation(req, res, next, { triggerProvision: false });

