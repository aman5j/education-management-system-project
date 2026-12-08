import mongoose from "mongoose";

import Certificate from "../models/Certificate.js";
import { storeCertificatePdf } from "../services/certificatePdfStorage.service.js";

const fail = (res, status, message) =>
  res.status(status).json({ success: false, message });
const actorId = (req) => req.user?._id || req.user?.id || null;
const getReservationToken = (req) =>
  String(req.get("x-certificate-reservation-token") || "").trim();

export const finalizeCertificatePdfUpload = async (req, res, next) => {
  try {
    const { id } = req.params;
    const instituteId = req.institute?.instituteId;
    const reservationToken = getReservationToken(req);
    const pdfFile = req.file;

    if (!mongoose.isValidObjectId(id))
      return fail(res, 400, "Invalid certificate ID.");
    if (!mongoose.isValidObjectId(instituteId))
      return fail(res, 400, "Institute context is missing or invalid.");
    if (
      !reservationToken ||
      reservationToken.length < 20 ||
      reservationToken.length > 200
    ) {
      return fail(
        res,
        400,
        "Certificate reservation token is missing or invalid."
      );
    }
    if (!pdfFile)
      return fail(res, 400, "Please upload the generated certificate PDF.");
    if (pdfFile.mimetype !== "application/pdf")
      return fail(res, 400, "Only PDF certificate files are allowed.");

    const certificate = await Certificate.findOne({
      _id: id,
      instituteId,
      generationState: "Generating",
      generationToken: reservationToken,
    })
      .select("+generationToken")
      .lean();

    if (!certificate) {
      return fail(
        res,
        409,
        "Certificate reservation was not found, has expired, or belongs to another request."
      );
    }
    if (certificate.status === "Revoked" || !certificate.certificateNo) {
      return fail(res, 409, "This certificate cannot be finalized.");
    }
    if (
      !certificate.certificateDesignSnapshot ||
      !certificate.certificateDesignId ||
      !certificate.certificateDesignVersion
    ) {
      return fail(
        res,
        409,
        "The certificate does not contain a valid saved design snapshot. Reserve generation again."
      );
    }

    const protectedPdfRoute = `/api/certificates/${certificate._id}/pdf`;
    const completed = await storeCertificatePdf({
      certificateId: certificate._id,
      instituteId,
      buffer: pdfFile.buffer,
      conditions: {
        generationState: "Generating",
        generationToken: reservationToken,
        status: { $ne: "Revoked" },
      },
      set: {
        generationState: "Generated",
        generationError: "",
        certificateUrl: protectedPdfRoute,
      },
      unset: { generationToken: 1 },
      push: {
        auditHistory: {
          action: "GENERATED",
          performedBy: actorId(req),
          performedAt: new Date(),
          remarks:
            "Browser-rendered certificate PDF stored in the Certificate record and finalized successfully.",
        },
      },
    });

    if (!completed) {
      return fail(
        res,
        409,
        "Certificate reservation changed during upload. The PDF was not finalized. Reload and reserve generation again."
      );
    }

    return res.status(200).json({
      success: true,
      message: "Certificate PDF uploaded and generated successfully.",
      data: completed,
    });
  } catch (error) {
    if (error.statusCode === 413) return fail(res, 413, error.message);
    if (error.statusCode === 400) return fail(res, 400, error.message);
    return next(error);
  }
};
