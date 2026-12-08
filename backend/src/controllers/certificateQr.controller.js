
import mongoose from "mongoose";
import { randomUUID } from "crypto";

import Certificate from "../models/Certificate.js";
import InstituteSettings from "../models/InstituteSettings.js";

import {
  buildCertificateVerificationUrl,
} from "../services/certificateVerificationUrl.service.js";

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

const getStudentName = (certificate) =>
  String(certificate.studentNameSnapshot || "").trim();

const getRefreshToken = (req) =>
  String(req.get("x-certificate-qr-refresh-token") || "").trim();

const validatePdfBuffer = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 100) {
    return "The uploaded PDF is missing or incomplete.";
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

const buildRefreshTokenValues = ({
  certificate,
  settings,
  verificationUrl,
}) => {
  const issueDate = new Date(certificate.issueDate).toISOString();

  const values = {
    "{{institute.name}}": settings.instituteName || "",
    "{{institute.legalName}}": settings.legalName || "",
    "{{institute.address}}": settings.address || "",
    "{{institute.city}}": settings.city || "",
    "{{institute.state}}": settings.state || "",
    "{{institute.postalCode}}": settings.postalCode || "",
    "{{institute.country}}": settings.country || "",
    "{{institute.logo}}": settings.logoUrl || "",

    "{{institute.controllerName}}":
      settings.controllerName || "",

    "{{institute.controllerDesignation}}":
      settings.controllerDesignation || "",

    "{{institute.controllerSignature}}":
      settings.showControllerSignatureOnCertificate
        ? settings.controllerSignatureUrl || ""
        : "",

    "{{institute.ownerName}}":
      settings.showOwnerOnCertificate
        ? settings.ownerName || ""
        : "",

    "{{institute.ownerSignature}}":
      settings.showOwnerOnCertificate
        ? settings.ownerSignatureUrl || ""
        : "",

    "{{student.name}}": getStudentName(certificate),
    "{{student.rollNo}}": certificate.rollNoSnapshot || "",
    "{{student.photo}}": certificate.studentPhotoSnapshot || "",
    "{{student.signature}}": certificate.studentSignatureSnapshot || "",

    "{{course.name}}": certificate.courseNameSnapshot || "",
    "{{course.duration}}": certificate.courseDurationSnapshot || "",

    "{{certificate.number}}": certificate.certificateNo,
    "{{certificate.issueDate}}": issueDate,
    "{{certificate.verificationUrl}}": verificationUrl,
    "{{certificate.verificationCode}}": certificate.verificationCode,

    "{{result.totalMarks}}": String(
      Number(certificate.totalMarksSnapshot || 0)
    ),
    "{{result.obtainedMarks}}": String(
      Number(certificate.obtainedMarksSnapshot || 0)
    ),
    "{{result.percentage}}": String(
      Number(certificate.percentageSnapshot || 0)
    ),
    "{{result.grade}}": certificate.gradeSnapshot || "",
    "{{result.status}}": certificate.passStatusSnapshot || "",
  };

  return values;
};

/**
 * POST /api/certificates/:id/refresh-qr/reserve
 *
 * Creates a short-lived, single-use refresh reservation.
 * Returns the original saved design snapshot, never the current default.
 */
export const reserveCertificateQrRefresh = async (
  req,
  res,
  next
) => {
  const refreshToken = randomUUID();

  try {
    const { id } = req.params;
    const instituteId = req.institute?.instituteId;

    if (!mongoose.isValidObjectId(id)) {
      return fail(res, 400, "Invalid certificate ID.");
    }

    if (!mongoose.isValidObjectId(instituteId)) {
      return fail(res, 400, "Institute context is missing or invalid.");
    }

    const certificate = await Certificate.findOne({
      _id: id,
      instituteId,
    })
      .select("+certificateStorageKey")
      .lean();

    if (!certificate) {
      return fail(res, 404, "Certificate not found.");
    }

    if (certificate.status === "Revoked") {
      return fail(res, 409, "A revoked certificate cannot be refreshed.");
    }

    if (
      certificate.generationState !== "Generated" ||
      !certificate.certificateUrl
    ) {
      return fail(
        res,
        409,
        "Only successfully generated certificates can be refreshed."
      );
    }

    if (
      !certificate.certificateStorageKey ||
      !certificate.certificateStorageKey.startsWith(
        `certificates/${instituteId}/`
      )
    ) {
      return fail(
        res,
        409,
        "This certificate is not stored in private R2. Legacy PDF migration is required before QR refresh."
      );
    }

    const design = certificate.certificateDesignSnapshot;

    if (
      !design?.designConfiguration?.fabric ||
      !design?.canvas?.width ||
      !design?.canvas?.height
    ) {
      return fail(
        res,
        409,
        "The original saved certificate design snapshot is missing or invalid. QR refresh cannot safely use a different design."
      );
    }

    const settings = await InstituteSettings.findOne({
      key: "default",
      instituteId,
    }).lean();

    if (!settings?.instituteName) {
      return fail(res, 409, "Institute settings are missing.");
    }

    let verificationUrl;

    try {
      verificationUrl = buildCertificateVerificationUrl(
        certificate.verificationCode
      );
    } catch (error) {
      return fail(
        res,
        500,
        error.message || "Certificate verification URL configuration is invalid."
      );
    }

    if (!getStudentName(certificate)) {
      return fail(res, 409, "Certificate student snapshot is incomplete.");
    }

    const now = new Date();
    const lockMinutes = Math.max(
      Number(process.env.CERTIFICATE_QR_REFRESH_LOCK_MINUTES || 10),
      1
    );

    const staleBefore = new Date(
      now.getTime() - lockMinutes * 60 * 1000
    );

    const updated = await Certificate.findOneAndUpdate(
      {
        _id: id,
        instituteId,
        generationState: "Generated",
        status: { $ne: "Revoked" },
        certificateStorageKey: certificate.certificateStorageKey,
        $or: [
          { qrRefreshToken: "" },
          { qrRefreshToken: { $exists: false } },
          { qrRefreshStartedAt: { $lte: staleBefore } },
          { qrRefreshStartedAt: null },
        ],
      },
      {
        $set: {
          qrRefreshToken: refreshToken,
          qrRefreshStartedAt: now,
        },
      },
      {
        new: true,
      }
    ).select("_id");

    if (!updated) {
      return fail(
        res,
        409,
        "Another QR refresh is already in progress. Please wait and try again."
      );
    }

    const tokenValues = buildRefreshTokenValues({
      certificate,
      settings,
      verificationUrl,
    });

    return res.status(200).json({
      success: true,
      message: "QR refresh reserved successfully.",
      data: {
        certificateId: String(certificate._id),
        certificateNo: certificate.certificateNo,
        refreshToken,
        design: certificate.certificateDesignSnapshot,
        tokenValues,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/certificates/:id/refresh-qr/finalize
 *
 * Uploads a browser-rendered PDF to a new private R2 object.
 * The existing R2 object is deleted only after the database swap succeeds.
 */
export const finalizeCertificateQrRefresh = async (
  req,
  res,
  next
) => {
  let newObjectKey = "";

  try {
    const { id } = req.params;
    const instituteId = req.institute?.instituteId;
    const refreshToken = getRefreshToken(req);
    const pdfFile = req.file;

    if (!mongoose.isValidObjectId(id)) {
      return fail(res, 400, "Invalid certificate ID.");
    }

    if (!mongoose.isValidObjectId(instituteId)) {
      return fail(res, 400, "Institute context is missing or invalid.");
    }

    if (
      !refreshToken ||
      refreshToken.length < 20 ||
      refreshToken.length > 200
    ) {
      return fail(res, 400, "QR refresh token is missing or invalid.");
    }

    if (!pdfFile) {
      return fail(res, 400, "Please upload the refreshed certificate PDF.");
    }

    const pdfError = validatePdfBuffer(pdfFile.buffer);

    if (pdfError) {
      return fail(res, 400, pdfError);
    }

    const certificate = await Certificate.findOne({
      _id: id,
      instituteId,
      generationState: "Generated",
      status: { $ne: "Revoked" },
      qrRefreshToken: refreshToken,
    })
      .select("+qrRefreshToken +certificateStorageKey")
      .lean();

    if (!certificate) {
      return fail(
        res,
        409,
        "QR refresh reservation was not found, expired, or belongs to another request."
      );
    }

    const oldObjectKey = certificate.certificateStorageKey;

    if (
      !oldObjectKey ||
      !oldObjectKey.startsWith(`certificates/${instituteId}/`)
    ) {
      return fail(res, 409, "The original private PDF is unavailable.");
    }

    const uploaded = await uploadCertificatePdf({
      instituteId,
      certificateNo: certificate.certificateNo,
      buffer: pdfFile.buffer,
    });

    newObjectKey = uploaded.objectKey;

    const updated = await Certificate.findOneAndUpdate(
      {
        _id: certificate._id,
        instituteId,
        generationState: "Generated",
        status: { $ne: "Revoked" },
        qrRefreshToken: refreshToken,
        certificateStorageKey: oldObjectKey,
      },
      {
        $set: {
          certificateStorageKey: newObjectKey,
          pdfChecksum: uploaded.checksum,
          pdfSize: uploaded.size,
          pdfContentType: "application/pdf",
        },
        $unset: {
          qrRefreshToken: 1,
          qrRefreshStartedAt: 1,
        },
        $push: {
          auditHistory: {
            action: "QR_REFRESHED",
            performedBy: actorId(req),
            performedAt: new Date(),
            remarks:
              "Certificate PDF was re-rendered from its original saved design snapshot and safely replaced in private R2 storage.",
          },
        },
      },
      {
        new: true,
        runValidators: true,
      }
    ).select(
      "_id certificateNo verificationCode status generationState certificateUrl pdfSize"
    );

    if (!updated) {
      await deleteCertificatePdfObject(newObjectKey).catch(() => {});
      newObjectKey = "";

      return fail(
        res,
        409,
        "Certificate changed during QR refresh. The original PDF was preserved. Reload and try again."
      );
    }

    // The database now points to the new object. Only now delete the old one.
    try {
      await deleteCertificatePdfObject(oldObjectKey);
    } catch (cleanupError) {
      // Keep the successful replacement. The old object is an orphan
      // and can be cleaned up later; do not roll back the new PDF.
      console.error(
        "Old certificate PDF cleanup failed after QR refresh:",
        cleanupError.message
      );
    }

    newObjectKey = "";

    return res.status(200).json({
      success: true,
      message:
        "Certificate QR refreshed successfully. The original certificate number, verification code, issue date and design were preserved.",
      data: updated,
    });
  } catch (error) {
    if (newObjectKey) {
      await deleteCertificatePdfObject(newObjectKey).catch(() => {});
    }

    next(error);
  }
};
