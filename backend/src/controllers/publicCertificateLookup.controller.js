
import mongoose from "mongoose";

import {
  findVerifiedCertificatesByRollNumber,
} from "../services/documentVerification.service.js";

import {
  resolveHostInstitute,
} from "../middleware/resolveInstitute.middleware.js";

import {
  isLocalHostname,
} from "../utils/instituteDomain.js";

import {
  getPlatformConnection,
} from "../config/platformDb.js";

import {
  findVerifiedCertificatesByRollNumber,
  verifyPublicDocumentByNumber,
} from "../services/documentVerification.service.js";

import getInstituteModel from "../models/Institute.js";

const resolvePublicLookupInstitute = async (req) => {
  const hostResolution = await resolveHostInstitute(req);

  if (hostResolution.error) {
    const error = new Error(hostResolution.error.message);
    error.statusCode = hostResolution.error.status;
    throw error;
  }

  let institute = hostResolution.institute;

  // Local development only.
  // Production requests must resolve through the trusted domain context.
  if (
    !institute &&
    process.env.NODE_ENV !== "production" &&
    isLocalHostname(hostResolution.requestHostname)
  ) {
    const developmentInstituteId =
      process.env.EMS_DEV_INSTITUTE_ID;

    if (!mongoose.isValidObjectId(developmentInstituteId)) {
      const error = new Error(
        "Set a valid EMS_DEV_INSTITUTE_ID for local development."
      );
      error.statusCode = 400;
      throw error;
    }

    const connection = getPlatformConnection();
    const Institute = getInstituteModel(connection);

    institute = await Institute.findById(developmentInstituteId).lean();
  }

  if (
    !institute ||
    institute.status !== "active" ||
    institute.provisioningStatus !== "ready"
  ) {
    const error = new Error(
      "The issuing institute could not be resolved for this verification request."
    );
    error.statusCode = 404;
    throw error;
  }

  return institute;
};

export const lookupCertificatesByRollNumber = async (
  req,
  res,
  next
) => {
  try {
    const rollNumber = String(req.body?.rollNumber || "").trim();

    if (!rollNumber || rollNumber.length > 120) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid student roll number.",
      });
    }

    const institute = await resolvePublicLookupInstitute(req);

    const certificates = await findVerifiedCertificatesByRollNumber({
      instituteId: institute._id,
      rollNumber,
    });

    if (!certificates.length) {
      return res.status(200).json({
        success: true,
        data: {
          state: "NOT_FOUND",
          certificates: [],
          message:
            "No officially issued and verifiable certificates were found for this roll number.",
        },
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        state: "RESULTS_FOUND",
        certificates,
        message:
          "Matching certificates were checked against official institute issuance records.",
      },
    });
  } catch (error) {
    return next(error);
  }
};




export const lookupPublicDocumentByNumber = async (
  req,
  res,
  next
) => {
  try {
    const documentType = String(
      req.body?.documentType || ""
    ).trim();

    const documentNumber = String(
      req.body?.documentNumber || ""
    ).trim();

    if (!documentType || !documentNumber) {
      return res.status(400).json({
        success: false,
        message: "Document type and document number are required.",
      });
    }

    const institute = await resolvePublicLookupInstitute(req);

    const result = await verifyPublicDocumentByNumber({
      instituteId: institute._id,
      documentType,
      documentNumber,
    });

    return res.status(result.httpStatus).json({
      success: result.success,
      message: result.data?.message || "",
      data: result.data,
    });
  } catch (error) {
    return next(error);
  }
};
