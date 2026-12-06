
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

const isInstituteLoginRequest = (req) =>
  req.method === "POST" &&
  String(req.originalUrl || "").split("?")[0] === "/api/auth/login";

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

    const isLoginRequest = isInstituteLoginRequest(req);
    const hasSubmittedDomain = Object.hasOwn(req.body || {}, "instituteDomain");

    // Shared-host login accepts a domain selection, never an institute ID.
    // The domain is resolved against the trusted Platform Institute registry.
    if (!institute && isLoginRequest && hasSubmittedDomain) {
      const selectedDomain = normalizeInstituteDomain(req.body.instituteDomain);
      if (!selectedDomain) {
        return res.status(400).json({
          success: false,
          code: "INVALID_INSTITUTE_DOMAIN",
          message: "Enter a valid registered institute domain.",
        });
      }
      institute = await Institute.findOne({ domain: selectedDomain }).lean();
      if (!institute) {
        return res.status(404).json({
          success: false,
          code: "INSTITUTE_NOT_FOUND",
          message: "No institute is registered for this domain.",
        });
      }
    }

    // The selector cookie stores a domain only. It is resolved through the
    // trusted registry, and auth middleware still binds tokens to instituteId.
    const selectedCookieDomain = normalizeInstituteDomain(
      req.cookies?.[getInstituteDomainCookieName()]
    );
    if (!institute && selectedCookieDomain) {
      institute = await Institute.findOne({ domain: selectedCookieDomain }).lean();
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
      const hasTenantSelector = Boolean(
        req.cookies?.[getInstituteDomainCookieName()] ||
        hasSubmittedDomain
      );
      const isSharedFrontend =
        originHostname === "education-management-frontend.netlify.app";
      return res.status(404).json({
        success: false,
        code: hasTenantSelector || !isSharedFrontend
          ? "INSTITUTE_NOT_FOUND"
          : "INSTITUTE_DOMAIN_REQUIRED",
        message:
          hasTenantSelector || !isSharedFrontend
            ? "No institute is registered for the selected domain."
            : "Select your institute domain to continue.",
      });
    }

    req.institute = createInstituteContext(institute);

    return next();
  } catch (error) {
    return next(error);
  }
};

export default resolveInstitute;
