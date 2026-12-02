
import mongoose from "mongoose";

import { getPlatformConnection } from "../config/platformDb.js";
import getInstituteModel from "../models/Institute.js";

const getRequestHostname = (req) => {
  const origin = req.get("origin");
  const referer = req.get("referer");

  try {
    if (origin) {
      return new URL(origin).hostname.toLowerCase();
    }

    if (referer) {
      return new URL(referer).hostname.toLowerCase();
    }
  } catch {
    return null;
  }

  return String(req.hostname || "").toLowerCase();
};

const isLocalHostname = (hostname) =>
  ["localhost", "127.0.0.1", "::1"].includes(hostname);

export const resolveInstitute = async (req, res, next) => {
  try {
    const hostname = getRequestHostname(req);

    if (!hostname) {
      return res.status(400).json({
        success: false,
        code: "INSTITUTE_DOMAIN_REQUIRED",
        message: "Unable to identify the institute domain.",
      });
    }

    const connection = getPlatformConnection();
    const Institute = getInstituteModel(connection);

    let institute = null;

    // Local development only: use an explicitly configured institute.
    // This fallback is never allowed in production.
    if (
      process.env.NODE_ENV !== "production" &&
      isLocalHostname(hostname)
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
    } else {
      // Production resolution uses the exact registered domain.
      // Do not accept instituteId from request data or custom headers.
      institute = await Institute.findOne({
        domain: hostname,
      }).lean();
    }

    if (!institute) {
      return res.status(404).json({
        success: false,
        code: "INSTITUTE_NOT_FOUND",
        message:
          "No institute is registered for this domain.",
      });
    }

    req.institute = {
      _id: institute._id,
      instituteId: institute._id,
      name: institute.name,
      slug: institute.slug,
      domain: institute.domain || "",
      status: institute.status,
      provisioningStatus: institute.provisioningStatus,
    };

    return next();
  } catch (error) {
    return next(error);
  }
};

export default resolveInstitute;
