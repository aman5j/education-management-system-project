
import mongoose from "mongoose";
import { randomUUID } from "crypto";

import CertificateDesign from "../models/CertificateDesign.js";
import Certificate from "../models/Certificate.js";
import InstituteSettings from "../models/InstituteSettings.js";

import {
  buildCertificateVerificationUrl,
} from "../services/certificateVerificationUrl.service.js";

import {
  storeCertificatePdf,
  validateCertificatePdfBuffer,
} from "../services/certificatePdfStorage.service.js";

const fail = (res, status, message) =>
  res.status(status).json({
    success: false,
    message,
  });

const actorId = (req) =>
  req.user?._id || req.user?.id || null;

const getRefreshToken = (req) =>
  String(
    req.get("x-certificate-qr-refresh-token") || ""
  ).trim();

const releaseRefreshLock = (
  certificateId,
  instituteId,
  refreshToken
) =>
  Certificate.updateOne(
    {
      _id: certificateId,
      instituteId,
      qrRefreshToken: refreshToken,
    },
    {
      $unset: {
        qrRefreshToken: 1,
        qrRefreshStartedAt: 1,
      },
    }
  );

const buildRefreshTokenValues = ({
  certificate,
  settings,
  verificationUrl,
}) => {
  const issueDate = new Date(
    certificate.issueDate
  );

  if (Number.isNaN(issueDate.getTime())) {
    throw new Error(
      "The original certificate issue date is invalid."
    );
  }

  return {
    "{{institute.name}}":
      settings.instituteName || "",

    "{{institute.legalName}}":
      settings.legalName || "",

    "{{institute.address}}":
      settings.address || "",

    "{{institute.city}}":
      settings.city || "",

    "{{institute.state}}":
      settings.state || "",

    "{{institute.postalCode}}":
      settings.postalCode || "",

    "{{institute.country}}":
      settings.country || "",

    "{{institute.logo}}":
      settings.logoUrl || "",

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

    "{{student.name}}":
      certificate.studentNameSnapshot || "",

    "{{student.rollNo}}":
      certificate.rollNoSnapshot || "",

    "{{student.photo}}":
      certificate.studentPhotoSnapshot || "",

    "{{student.signature}}":
      certificate.studentSignatureSnapshot || "",

    "{{course.name}}":
      certificate.courseNameSnapshot || "",

    "{{course.duration}}":
      certificate.courseDurationSnapshot || "",

    "{{certificate.number}}":
      certificate.certificateNo,

    "{{certificate.issueDate}}":
      issueDate.toISOString(),

    "{{certificate.verificationUrl}}":
      verificationUrl,

    "{{certificate.verificationCode}}":
      certificate.verificationCode,

    "{{result.totalMarks}}": String(
      Number(certificate.totalMarksSnapshot || 0)
    ),

    "{{result.obtainedMarks}}": String(
      Number(certificate.obtainedMarksSnapshot || 0)
    ),

    "{{result.percentage}}": String(
      Number(certificate.percentageSnapshot || 0)
    ),

    "{{result.grade}}":
      certificate.gradeSnapshot || "",

    "{{result.status}}":
      certificate.passStatusSnapshot || "",
  };
};


/*
|--------------------------------------------------------------------------
| GET /api/certificates/:id/document-studio-context
|--------------------------------------------------------------------------
|
| Read-only context for regenerating an existing certificate using the
| latest active default CertificateDesign.
|
| Certificate identity and original snapshots remain unchanged.
|
*/

export const getCertificateDocumentStudioContext = async (
  req,
  res,
  next
) => {
  try {
    const { id } = req.params;
    const instituteId = req.institute?.instituteId;

    if (!mongoose.isValidObjectId(id)) {
      return fail(res, 400, "Invalid certificate ID.");
    }

    if (!mongoose.isValidObjectId(instituteId)) {
      return fail(res, 403, "Institute context is missing or invalid.");
    }

    const certificate = await Certificate.findOne({
      _id: id,
      instituteId,
    }).lean();

    if (!certificate) {
      return fail(res, 404, "Certificate not found.");
    }

    if (certificate.status === "Revoked") {
      return fail(res, 409, "A revoked certificate cannot be regenerated.");
    }

    if (
      certificate.generationState !== "Generated" ||
      !certificate.certificateUrl
    ) {
      return fail(
        res,
        409,
        "Only successfully generated certificates can be regenerated."
      );
    }

    if (
      !certificate.studentNameSnapshot ||
      !certificate.certificateNo ||
      !certificate.verificationCode ||
      !certificate.issueDate
    ) {
      return fail(
        res,
        409,
        "The original certificate identity snapshot is incomplete."
      );
    }

    const [design, settings] = await Promise.all([
      CertificateDesign.findOne({
        instituteId,
        status: "Active",
        isDefault: true,
      }).lean(),

      InstituteSettings.findOne({
        key: "default",
        instituteId,
      }).lean(),
    ]);

    if (
      !design ||
      !design.designConfiguration?.fabric ||
      !design.canvas?.width ||
      !design.canvas?.height
    ) {
      return fail(
        res,
        409,
        "The latest active default certificate design is missing or invalid. Save a valid default design first."
      );
    }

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
        error.message ||
          "Certificate verification URL configuration is invalid."
      );
    }

    const tokenValues = buildRefreshTokenValues({
      certificate,
      settings,
      verificationUrl,
    });

    const latestDesign = {
      id: String(design._id),
      name: design.name,
      description: design.description || "",
      orientation: design.orientation,
      canvas: {
        width: Number(design.canvas.width),
        height: Number(design.canvas.height),
      },
      designConfiguration: design.designConfiguration || {},
      version: Number(design.version || 1),
    };

    return res.status(200).json({
      success: true,
      message: "Latest certificate Document Studio context loaded.",
      data: {
        certificateId: String(certificate._id),
        certificateNo: certificate.certificateNo,
        verificationCode: certificate.verificationCode,
        issueDate: certificate.issueDate,
        design: latestDesign,
        designSnapshot: {
          documentDesignId: String(design._id),
          documentType: "certificate",
          designNameSnapshot: design.name || "",
          designVersion: Number(design.version || 1),
          orientation: design.orientation,
          canvas: latestDesign.canvas,
          layout: {
            fabric: design.designConfiguration.fabric,
            backgroundColor:
              design.designConfiguration.backgroundColor || "#ffffff",
          },
        },
        sourceSnapshot: {
          certificateNo: certificate.certificateNo,
          certificateType: certificate.certificateType || "",
          studentName: certificate.studentNameSnapshot || "",
          rollNo: certificate.rollNoSnapshot || "",
          courseName: certificate.courseNameSnapshot || "",
          courseDuration: certificate.courseDurationSnapshot || "",
          issueDate: certificate.issueDate,
          verificationCode: certificate.verificationCode,
          totalMarks: certificate.totalMarksSnapshot ?? null,
          obtainedMarks: certificate.obtainedMarksSnapshot ?? null,
          percentage: certificate.percentageSnapshot ?? null,
          grade: certificate.gradeSnapshot || "",
          passStatus: certificate.passStatusSnapshot || "",
        },
        tokenValues,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/*
|--------------------------------------------------------------------------
| POST /api/certificates/:id/refresh-qr/reserve
|--------------------------------------------------------------------------
|
| This endpoint also supports recovery when the old PDF binary is missing.
| It never creates a new certificate or changes certificate identity.
|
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
      return fail(
        res,
        400,
        "Invalid certificate ID."
      );
    }

    if (!mongoose.isValidObjectId(instituteId)) {
      return fail(
        res,
        403,
        "Institute context is missing or invalid."
      );
    }

    const certificate = await Certificate.findOne({
      _id: id,
      instituteId,
    })
      .select("+pdfChecksum")
      .lean();

    if (!certificate) {
      return fail(
        res,
        404,
        "Certificate not found."
      );
    }

    if (certificate.status === "Revoked") {
      return fail(
        res,
        409,
        "A revoked certificate cannot be refreshed."
      );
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

    const design =
      certificate.certificateDesignSnapshot;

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

    if (
      !certificate.studentNameSnapshot ||
      !certificate.certificateNo ||
      !certificate.verificationCode ||
      !certificate.issueDate
    ) {
      return fail(
        res,
        409,
        "The original certificate identity snapshot is incomplete."
      );
    }

    const settings = await InstituteSettings.findOne({
      key: "default",
      instituteId,
    }).lean();

    if (!settings?.instituteName) {
      return fail(
        res,
        409,
        "Institute settings are missing."
      );
    }

    let verificationUrl;

    try {
      verificationUrl =
        buildCertificateVerificationUrl(
          certificate.verificationCode
        );
    } catch (error) {
      return fail(
        res,
        500,
        error.message ||
          "Certificate verification URL configuration is invalid."
      );
    }

    const now = new Date();

    const lockMinutes = Math.max(
      Number(
        process.env.CERTIFICATE_QR_REFRESH_LOCK_MINUTES ||
          10
      ),
      1
    );

    const staleBefore = new Date(
      now.getTime() - lockMinutes * 60 * 1000
    );

    const previousChecksum =
      certificate.pdfChecksum || "";

    /*
     * Reserve the refresh atomically.
     * The previous PDF is deliberately NOT required:
     * this operation must also repair missing PDF binaries.
     */
    const updated = await Certificate.findOneAndUpdate(
      {
        _id: id,
        instituteId,
        generationState: "Generated",
        status: { $ne: "Revoked" },
        pdfChecksum: previousChecksum,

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
        "Another QR refresh is already in progress, or the certificate changed. Reload and try again."
      );
    }

    const tokenValues = buildRefreshTokenValues({
      certificate,
      settings,
      verificationUrl,
    });

    return res.status(200).json({
      success: true,
      message:
        "QR refresh reserved successfully.",
      data: {
        certificateId: String(certificate._id),
        certificateNo: certificate.certificateNo,
        refreshToken,
        design,
        tokenValues,
      },
    });
  } catch (error) {
    next(error);
  }
};

/*
|--------------------------------------------------------------------------
| POST /api/certificates/:id/refresh-qr/finalize
|--------------------------------------------------------------------------
|
| Stores the replacement PDF in MongoDB.
| It can replace an existing PDF or repair a missing PDF.
|
*/

export const finalizeCertificateQrRefresh = async (
  req,
  res,
  next
) => {
  let certificateId = null;
  let instituteId = null;
  let refreshToken = "";

  try {
    const { id } = req.params;

    instituteId = req.institute?.instituteId;
    refreshToken = getRefreshToken(req);

    const pdfFile = req.file;

    if (!mongoose.isValidObjectId(id)) {
      return fail(
        res,
        400,
        "Invalid certificate ID."
      );
    }

    certificateId = id;

    if (!mongoose.isValidObjectId(instituteId)) {
      return fail(
        res,
        403,
        "Institute context is missing or invalid."
      );
    }

    if (
      !refreshToken ||
      refreshToken.length < 20 ||
      refreshToken.length > 200
    ) {
      return fail(
        res,
        400,
        "QR refresh token is missing or invalid."
      );
    }

    if (!pdfFile) {
      return fail(
        res,
        400,
        "Please upload the refreshed certificate PDF."
      );
    }

    if (pdfFile.mimetype !== "application/pdf") {
      return fail(
        res,
        400,
        "Only PDF certificate files are allowed."
      );
    }

    try {
      validateCertificatePdfBuffer(
        pdfFile.buffer
      );
    } catch (error) {
      return fail(
        res,
        error.statusCode || 400,
        error.message
      );
    }

    const certificate = await Certificate.findOne({
      _id: id,
      instituteId,
      generationState: "Generated",
      status: { $ne: "Revoked" },
      qrRefreshToken: refreshToken,
    })
      .select(
        "+qrRefreshToken +pdfChecksum"
      )
      .lean();

    if (!certificate) {
      return fail(
        res,
        409,
        "QR refresh reservation was not found, expired, or belongs to another request."
      );
    }

    /*
     * Read the previous checksum to protect against concurrent changes.
     * The old PDF binary is allowed to be absent.
     */
    const previousChecksum =
      certificate.pdfChecksum || "";

    const updated = await storeCertificatePdf({
      certificateId: certificate._id,
      instituteId,

      buffer: pdfFile.buffer,

      conditions: {
        generationState: "Generated",
        status: { $ne: "Revoked" },
        qrRefreshToken: refreshToken,
        pdfChecksum: previousChecksum,
      },

      set: {
        certificateUrl:
          `/api/certificates/${certificate._id}/pdf`,
      },

      unset: {
        qrRefreshToken: 1,
        qrRefreshStartedAt: 1,
      },

      push: {
        auditHistory: {
          action: "QR_REFRESHED",
          performedBy: actorId(req),
          performedAt: new Date(),
          remarks:
            "Certificate PDF was regenerated from its original saved design snapshot and stored in MongoDB. Certificate identity and issue date were preserved.",
        },
      },

      select: [
        "_id",
        "certificateNo",
        "verificationCode",
        "status",
        "generationState",
        "certificateUrl",
        "pdfSize",
        "issueDate",
      ].join(" "),
    });

    if (!updated) {
      await releaseRefreshLock(
        certificate._id,
        instituteId,
        refreshToken
      );

      return fail(
        res,
        409,
        "Certificate changed during QR refresh. The replacement was not saved. Reload and try again."
      );
    }

    return res.status(200).json({
      success: true,
      message:
        "Certificate PDF repaired/refreshed successfully. The original certificate number, verification code, issue date and saved design were preserved.",
      data: updated,
    });
  } catch (error) {
    if (certificateId && instituteId && refreshToken) {
      await releaseRefreshLock(
        certificateId,
        instituteId,
        refreshToken
      ).catch(() => {});
    }

    if (error.statusCode === 413) {
      return fail(res, 413, error.message);
    }

    if (error.statusCode === 400) {
      return fail(res, 400, error.message);
    }

    next(error);
  }
};
