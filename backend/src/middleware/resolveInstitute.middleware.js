
import mongoose from "mongoose";

import { getPlatformConnection } from "../config/platformDb.js";
import getInstituteModel from "../models/Institute.js";
import { getInstituteDomainCookieName } from "../utils/instituteDomainCookie.js";

const hostnameFromUrl = (value) => {
  if (!value) return null;
  try {
    return new URL(value).hostname.toLowerCase().replace(/^\[|\]$/g, "");
  } catch {
    return null;
  }
};

const normalizeInstituteDomain = (value) => {
  if (typeof value !== "string") return null;
  const domain = value.trim().toLowerCase();
  if (
    !domain ||
    domain.length > 253 ||
    !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(domain)
  ) {
    return null;
  }
  return domain;
};

const createInstituteContext = (institute) => ({
  _id: institute._id,
  instituteId: institute._id,
  name: institute.name,
  slug: institute.slug,
  domain: institute.domain || "",
  status: institute.status,
  provisioningStatus: institute.provisioningStatus,
});

const isLocalHostname = (hostname) =>
  ["localhost", "127.0.0.1", "::1"].includes(hostname);

export const resolveInstitute = async (req, res, next) => {
  try {
    const connection = getPlatformConnection();
    const Institute = getInstituteModel(connection);
    let institute = null;

    const originHostname = hostnameFromUrl(req.get("origin"));
    const refererHostname = hostnameFromUrl(req.get("referer"));
    const requestHostname = String(req.hostname || "").toLowerCase();
    const clientHostname = originHostname || refererHostname || requestHostname;

    // A registered institute origin or request host is authoritative. A shared
    // frontend/proxy origin is not an institute domain and must not be guessed.
    for (const hostname of [originHostname, requestHostname, refererHostname]) {
      const domain = normalizeInstituteDomain(hostname);
      if (!domain) continue;
      institute = await Institute.findOne({ domain }).lean();
      if (institute) break;
    }

    // The HttpOnly selector stores the account's institute ID. Older selector
    // cookies stored a domain, so continue resolving those during transition.
    // In either case this only locates a candidate; auth verifies token ownership.
    const selectedInstitute = String(
      req.cookies?.[getInstituteDomainCookieName()] || ""
    ).trim();
    if (!institute && selectedInstitute) {
      if (mongoose.Types.ObjectId.isValid(selectedInstitute)) {
        institute = await Institute.findById(selectedInstitute).lean();
      } else {
        const selectedDomain = normalizeInstituteDomain(selectedInstitute);
        if (selectedDomain) {
          institute = await Institute.findOne({ domain: selectedDomain }).lean();
        }
      }
    }

    // Local development only: use an explicitly configured institute.
    // This fallback is never allowed in production.
    if (
      !institute &&
      process.env.NODE_ENV !== "production" &&
      isLocalHostname(clientHostname)
    ) {
      const developmentInstituteId =
        process.env.EMS_DEV_INSTITUTE_ID;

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

      institute = await Institute.findById(
        developmentInstituteId
      ).lean();
    }

    if (!institute) {
      const isSharedFrontend =
        originHostname === "education-management-frontend.netlify.app";
      const missingSharedSession = isSharedFrontend && !selectedInstitute;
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

    return next();
  } catch (error) {
    return next(error);
  }
};

export default resolveInstitute;
