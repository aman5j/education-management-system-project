
import mongoose from "mongoose";

import Certificate from "../models/Certificate.js";

import {
  uploadCertificatePdf,
  deleteCertificatePdfObject,
} from "../services/certificateStorage.service.js";

const fail = (res, status, message) =>
  res.status(status).json({
    success: false,
    message,
  });

const actorId = (req) =>
  req.user?._id || req.user?.id || null;

const getReservationToken = (req) =>
  String(
    req.get("x-certificate-reservation-token") || ""
  ).trim();

const validatePdfBuffer = (buffer) => {
  if (!Buffer.isBuffer(buffer)) {
    return "PDF file is missing or invalid.";
  }

  if (buffer.length < 100) {
    return "The uploaded PDF is empty or incomplete.";
  }

  if (buffer.length > 25 * 1024 * 1024) {
    return "Certificate PDF cannot exceed 25 MB.";
  }

  if (buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
    return "The uploaded file is not a valid PDF.";
  }

  const tail = buffer
    .subarray(Math.max(0, buffer.length - 2048))
    .toString("latin1");

  if (!tail.includes("%%EOF")) {
    return "The uploaded PDF is incomplete.";
  }

  return "";
};

/**
 * POST /api/certificates/:id/finalize
 *
 * Accepts a browser-generated PDF, verifies reservation ownership,
 * uploads it to private R2, and marks the certificate Generated only
 * after the R2 upload succeeds.
 */
export const finalizeCertificatePdfUpload = async (
  req,
  res,
  next
) => {
  let uploadedObjectKey = "";

  try {
    const { id } = req.params;
    const instituteId = req.institute?.instituteId;
    const reservationToken = getReservationToken(req);
    const pdfFile = req.file;

    if (!mongoose.isValidObjectId(id)) {
      return fail(res, 400, "Invalid certificate ID.");
    }

    if (!mongoose.isValidObjectId(instituteId)) {
      return fail(res, 400, "Institute context is missing or invalid.");
    }

    if (
      !reservationToken ||
      reservationToken.length < 20 ||
      reservationToken.length > 200
    ) {
      return fail(res, 400, "Certificate reservation token is missing or invalid.");
    }

    if (!pdfFile) {
      return fail(res, 400, "Please upload the generated certificate PDF.");
    }

    const pdfError = validatePdfBuffer(pdfFile.buffer);

    if (pdfError) {
      return fail(res, 400, pdfError);
    }

    // Select the hidden token only for this exact reservation check.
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

    if (
      certificate.status === "Revoked" ||
      !certificate.certificateNo
    ) {
      return fail(
        res,
        409,
        "This certificate cannot be finalized."
      );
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

    // Upload to private R2. No public URL is created or returned.
    const uploaded = await uploadCertificatePdf({
      instituteId,
      certificateNo: certificate.certificateNo,
      buffer: pdfFile.buffer,
    });

    uploadedObjectKey = uploaded.objectKey;

    const protectedPdfRoute = `/api/certificates/${certificate._id}/pdf`;

    // Complete only if this request still owns the active reservation.
    const completed = await Certificate.findOneAndUpdate(
      {
        _id: certificate._id,
        instituteId,
        generationState: "Generating",
        generationToken: reservationToken,
        status: { $ne: "Revoked" },
      },
      {
        $set: {
          generationState: "Generated",
          generationError: "",
          certificateStorageKey: uploaded.objectKey,
          pdfChecksum: uploaded.checksum,
          pdfSize: uploaded.size,
          pdfContentType: "application/pdf",
          certificateUrl: protectedPdfRoute,
        },

        $unset: {
          generationToken: 1,
        },

        $push: {
          auditHistory: {
            action: "GENERATED",
            performedBy: actorId(req),
            performedAt: new Date(),
            remarks: "Browser-rendered certificate PDF uploaded to private storage and finalized successfully.",
          },
        },
      },
      {
        new: true,
        runValidators: true,
      }
    ).select(
      "_id certificateNo certificateType generationState status certificateUrl issueDate pdfSize"
    );

    if (!completed) {
      // The reservation may have expired or been reclaimed while the
      // PDF was uploading. Remove the orphaned object from R2.
      await deleteCertificatePdfObject(uploadedObjectKey).catch(() => {});
      uploadedObjectKey = "";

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
    if (uploadedObjectKey) {
      await deleteCertificatePdfObject(uploadedObjectKey).catch(() => {});
    }

    if (
      /Certificate storage configuration is incomplete/.test(
        error.message || ""
      )
    ) {
      return fail(res, 500, error.message);
    }

    next(error);
  }
};
