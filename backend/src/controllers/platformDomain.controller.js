
import crypto from "crypto";
import { resolveTxt } from "node:dns/promises";
import mongoose from "mongoose";

import { getPlatformConnection } from "../config/platformDb.js";
import getInstituteModel from "../models/Institute.js";
import { validateCustomDomainPolicy } from "../utils/instituteDomain.js";

const getInstituteModelInstance = () =>
  getInstituteModel(getPlatformConnection());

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

// GET /api/platform/institutes/:id/domain
export const getPlatformDomainStatus = async (req, res, next) => {
  try {
    const institute = await findInstitute(req.params.id);

    if (!institute) {
      return res.status(404).json({
        success: false,
        message: "Institute not found.",
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        instituteId: institute._id,
        domain: institute.domain || "",
        verificationStatus:
          institute.domainVerificationStatus || "not_started",
        verificationRequestedAt:
          institute.domainVerificationRequestedAt || null,
        verifiedAt: institute.domainVerifiedAt || null,
        recordName: institute.domain
          ? getVerificationRecordName(institute.domain)
          : null,
      },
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

    const token = crypto.randomBytes(32).toString("hex");

    institute.domainVerificationTokenHash = hashToken(token);
    institute.domainVerificationStatus = "pending";
    institute.domainVerificationRequestedAt = new Date();
    institute.domainVerifiedAt = null;

    await institute.save();

    return res.status(200).json({
      success: true,
      message:
        "Add the following DNS TXT record to verify domain ownership.",
      data: {
        instituteId: institute._id,
        domain: institute.domain,
        verificationStatus: institute.domainVerificationStatus,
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
        data: {
          domain: institute.domain,
          verificationStatus: "verified",
          verifiedAt: institute.domainVerifiedAt,
        },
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

    const recordName = getVerificationRecordName(institute.domain);

    let records;

    try {
      records = await resolveTxt(recordName);
    } catch (error) {
      if (
        error.code === "ENODATA" ||
        error.code === "ENOTFOUND" ||
        error.code === "ESERVFAIL" ||
        error.code === "ETIMEOUT"
      ) {
        return res.status(409).json({
          success: false,
          code: "DOMAIN_TXT_RECORD_NOT_FOUND",
          message:
            "The verification TXT record was not found. Check your DNS settings and try again after propagation.",
          data: {
            domain: institute.domain,
            recordName,
          },
        });
      }

      return next(error);
    }

    const expectedPrefix = "ems-domain-verification=";

    const candidateTokens = records
      .map((parts) => parts.join("").trim())
      .filter((value) => value.startsWith(expectedPrefix))
      .map((value) => value.slice(expectedPrefix.length));

    const matched = candidateTokens.some((suppliedToken) =>
      safeHashMatch(institute.domainVerificationTokenHash, suppliedToken)
    );

    if (!matched) {
      return res.status(409).json({
        success: false,
        code: "DOMAIN_VERIFICATION_VALUE_MISMATCH",
        message:
          "A TXT record exists, but its verification value does not match.",
        data: {
          domain: institute.domain,
          recordName,
        },
      });
    }

    institute.domainVerificationStatus = "verified";
    institute.domainVerifiedAt = new Date();
    institute.domainVerificationTokenHash = null;

    await institute.save();

    return res.status(200).json({
      success: true,
      message: "Domain ownership verified successfully.",
      data: {
        domain: institute.domain,
        verificationStatus: institute.domainVerificationStatus,
        verifiedAt: institute.domainVerifiedAt,
      },
    });
  } catch (error) {
    return next(error);
  }
};
