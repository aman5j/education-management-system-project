import crypto from "crypto";
import mongoose from "mongoose";
import QRCode from "qrcode";

import { getPlatformConnection } from "../config/platformDb.js";
import getInstituteModel from "../models/Institute.js";
import InstituteSettings from "../models/InstituteSettings.js";
import Certificate from "../models/Certificate.js";
import Student from "../models/Student.js";
import Payment from "../models/Payment.js";
import StudentAdmission from "../models/StudentAdmission.js";
import HallTicket from "../models/HallTicket.js";
import { getDocumentVerificationModel } from "../models/DocumentVerification.js";
import {
  ISSUANCE_DOCUMENT_TYPE_TO_SOURCE_MODEL,
  getDocumentIssuanceModel,
} from "../models/DocumentIssuance.js";
import { getDocumentIssuanceArtifactModel } from "../models/DocumentIssuanceArtifact.js";
import { verifyDocumentIssuancePdfIntegrity } from "./documentIssuanceArtifactStorage.service.js";

export const DOCUMENT_TYPE_TO_MODEL = Object.freeze({
  certificate: "Certificate",
  studentIdCard: "Student",
  paymentReceipt: "Payment",
  admissionForm: "StudentAdmission",
  hallTicket: "HallTicket",
});

export const ISSUANCE_VERIFICATION_DOCUMENT_TYPES = Object.freeze([
  "certificate",
  "paymentReceipt",
  "admissionForm",
  "studentIdCard",
  "hallTicket",
]);

const SIGNED_TOKEN_PATTERN =
  /^v1\.([a-f0-9]{24})\.([a-f0-9]{48})\.([A-Za-z0-9_-]{43})$/;

const getSigningSecret = () => {
  const secret =
    process.env.DOCUMENT_VERIFICATION_SECRET ||
    process.env.JWT_ACCESS_SECRET;

  if (!secret || typeof secret !== "string") {
    throw new Error(
      "DOCUMENT_VERIFICATION_SECRET or JWT_ACCESS_SECRET must be configured."
    );
  }

  return secret;
};

export const getOfficialIssuanceSigningSecret = () => {
  const dedicated = process.env.DOCUMENT_VERIFICATION_SECRET;

  if (dedicated && typeof dedicated === "string" && dedicated.trim()) {
    return dedicated;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "DOCUMENT_VERIFICATION_SECRET must be configured for official document verification issuance in production."
    );
  }

  const fallback = process.env.JWT_ACCESS_SECRET;
  if (!fallback || typeof fallback !== "string") {
    throw new Error(
      "DOCUMENT_VERIFICATION_SECRET must be configured for official document verification issuance."
    );
  }

  return fallback;
};

export const getFrontendVerificationBaseUrl = () => {
  const configuredUrl =
    process.env.FRONTEND_PUBLIC_URL || process.env.FRONTEND_URL;

  if (!configuredUrl) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "Set FRONTEND_PUBLIC_URL or FRONTEND_URL in the backend environment."
      );
    }

    return "http://localhost:5173";
  }

  let parsed;
  try {
    parsed = new URL(configuredUrl.trim());
  } catch {
    throw new Error(
      "FRONTEND_PUBLIC_URL or FRONTEND_URL is not a valid URL."
    );
  }

  if (
    !["http:", "https:"].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password
  ) {
    throw new Error(
      "The frontend URL must use HTTP or HTTPS and must not contain credentials."
    );
  }

  return parsed.origin;
};

const computeHmacSignature = (payload, secret = getSigningSecret()) =>
  crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");

export const hashVerificationSecret = (opaqueSecret) =>
  crypto.createHash("sha256").update(String(opaqueSecret)).digest("hex");

export const signVerificationToken = (
  instituteId,
  opaqueSecret,
  signingSecret = getSigningSecret()
) => {
  const normalizedInstituteId = String(instituteId || "").trim().toLowerCase();
  const normalizedSecret = String(opaqueSecret || "").trim().toLowerCase();

  if (
    !/^[a-f0-9]{24}$/.test(normalizedInstituteId) ||
    !/^[a-f0-9]{48}$/.test(normalizedSecret)
  ) {
    throw new Error("Invalid instituteId or verification secret format.");
  }

  const payload = `v1.${normalizedInstituteId}.${normalizedSecret}`;
  const signature = computeHmacSignature(payload, signingSecret);

  return `${payload}.${signature}`;
};

export const deriveIssuanceOpaqueSecret = ({
  instituteId,
  issuanceId,
  documentType,
  sourceRecordId,
  signingSecret = getOfficialIssuanceSigningSecret(),
} = {}) => {
  if (
    !mongoose.isValidObjectId(instituteId) ||
    !mongoose.isValidObjectId(issuanceId) ||
    !mongoose.isValidObjectId(sourceRecordId)
  ) {
    throw new Error(
      "Valid instituteId, issuanceId, and sourceRecordId are required to derive verification token."
    );
  }

  return crypto
    .createHmac("sha256", signingSecret)
    .update(
      `ems-issuance-qr-v1:${String(instituteId).toLowerCase()}:${String(
        issuanceId
      ).toLowerCase()}:${String(documentType || "").trim()}:${String(
        sourceRecordId
      ).toLowerCase()}`
    )
    .digest("hex")
    .slice(0, 48);
};

export const verifySignedVerificationToken = (token) => {
  const raw = String(token || "").trim();
  const match = SIGNED_TOKEN_PATTERN.exec(raw);

  if (!match) {
    return { valid: false, reason: "MALFORMED" };
  }

  const [, instituteId, opaqueSecret, providedSignature] = match;
  const payload = `v1.${instituteId}.${opaqueSecret}`;

  const secretsToCheck = [];
  if (process.env.DOCUMENT_VERIFICATION_SECRET) {
    secretsToCheck.push(process.env.DOCUMENT_VERIFICATION_SECRET);
  }
  if (
    process.env.JWT_ACCESS_SECRET &&
    process.env.JWT_ACCESS_SECRET !== process.env.DOCUMENT_VERIFICATION_SECRET
  ) {
    secretsToCheck.push(process.env.JWT_ACCESS_SECRET);
  }

  if (secretsToCheck.length === 0) {
    throw new Error(
      "DOCUMENT_VERIFICATION_SECRET or JWT_ACCESS_SECRET must be configured."
    );
  }

  const providedBuf = Buffer.from(providedSignature, "utf8");
  const isValidSignature = secretsToCheck.some((secret) => {
    const expectedSignature = computeHmacSignature(payload, secret);
    const expectedBuf = Buffer.from(expectedSignature, "utf8");
    return (
      providedBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(providedBuf, expectedBuf)
    );
  });

  if (!isValidSignature) {
    return { valid: false, reason: "INVALID_SIGNATURE" };
  }

  return {
    valid: true,
    instituteId,
    opaqueSecret,
    tokenHash: hashVerificationSecret(opaqueSecret),
  };
};

export const buildDocumentVerificationUrl = (token) => {
  const verified = verifySignedVerificationToken(token);

  if (!verified.valid) {
    throw new Error("Invalid document verification token.");
  }

  const baseUrl = getFrontendVerificationBaseUrl();

  return `${baseUrl}/verify-document/${encodeURIComponent(token)}`;
};

export const generateDocumentVerificationQrDataUrl = (verificationUrl) =>
  QRCode.toDataURL(verificationUrl, {
    errorCorrectionLevel: "M",
    margin: 2,
    scale: 12,
    color: { dark: "#000000", light: "#ffffff" },
  });

export const issueDocumentVerification = async ({
  instituteId,
  documentType,
  documentId,
  documentNumber = "",
  issuedBy = null,
  metadata = {},
} = {}) => {
  if (
    !mongoose.isValidObjectId(instituteId) ||
    !mongoose.isValidObjectId(documentId)
  ) {
    throw new Error("Valid instituteId and documentId are required.");
  }

  const documentModel = DOCUMENT_TYPE_TO_MODEL[documentType];
  if (!documentModel) {
    throw new Error(`Unsupported verification documentType: ${documentType}`);
  }

  const opaqueSecret = crypto.randomBytes(24).toString("hex");
  const token = signVerificationToken(instituteId, opaqueSecret);
  const tokenHash = hashVerificationSecret(opaqueSecret);
  const verificationUrl = buildDocumentVerificationUrl(token);
  const qrDataUrl = await generateDocumentVerificationQrDataUrl(verificationUrl);

  const DocumentVerification = getDocumentVerificationModel();
  const now = new Date();

  const verification = await DocumentVerification.findOneAndUpdate(
    {
      instituteId,
      documentType,
      documentId,
      issuanceId: null,
    },
    {
      $set: {
        documentModel,
        documentNumber: String(documentNumber || "").trim(),
        issuanceId: null,
        tokenHash,
        status: "Active",
        issuedAt: now,
        issuedBy: issuedBy || null,
        revokedAt: null,
        revokedBy: null,
        revocationReason: "",
        metadata: metadata && typeof metadata === "object" ? metadata : {},
      },
    },
    {
      upsert: true,
      new: true,
      runValidators: true,
      setDefaultsOnInsert: true,
    }
  );

  return {
    verification,
    token,
    verificationUrl,
    qrDataUrl,
  };
};

export const revokeDocumentVerification = async ({
  instituteId,
  documentType,
  documentId,
  revokedBy = null,
  reason = "",
} = {}) => {
  if (
    !mongoose.isValidObjectId(instituteId) ||
    !mongoose.isValidObjectId(documentId)
  ) {
    throw new Error("Valid instituteId and documentId are required.");
  }

  if (!DOCUMENT_TYPE_TO_MODEL[documentType]) {
    throw new Error(`Unsupported verification documentType: ${documentType}`);
  }

  const DocumentVerification = getDocumentVerificationModel();

  return DocumentVerification.findOneAndUpdate(
    {
      instituteId,
      documentType,
      documentId,
      issuanceId: null,
    },
    {
      $set: {
        status: "Revoked",
        revokedAt: new Date(),
        revokedBy: revokedBy || null,
        revocationReason: String(reason || "").trim().slice(0, 500),
      },
    },
    {
      new: true,
      runValidators: true,
    }
  );
};

export const prepareIssuanceVerification = async ({
  instituteId,
  issuance,
  issuedBy = null,
  skipQrImage = false,
} = {}) => {
  const issuanceId = issuance?.id || issuance?._id;
  const documentType = issuance?.documentType;
  const sourceRecordId = issuance?.sourceRecordId;

  if (
    !mongoose.isValidObjectId(instituteId) ||
    !mongoose.isValidObjectId(issuanceId) ||
    !mongoose.isValidObjectId(sourceRecordId)
  ) {
    throw new Error(
      "Valid instituteId, issuanceId, and sourceRecordId are required."
    );
  }

  if (!ISSUANCE_VERIFICATION_DOCUMENT_TYPES.includes(documentType)) {
    throw new Error(
      `Unsupported issuance verification documentType: ${documentType}`
    );
  }

  const expectedSourceModel =
    ISSUANCE_DOCUMENT_TYPE_TO_SOURCE_MODEL[documentType];
  if (issuance.sourceModel && issuance.sourceModel !== expectedSourceModel) {
    throw new Error(
      `Source model mismatch for issuance verification (${issuance.sourceModel} vs ${expectedSourceModel}).`
    );
  }

  const signingSecret = getOfficialIssuanceSigningSecret();
  const opaqueSecret = deriveIssuanceOpaqueSecret({
    instituteId,
    issuanceId,
    documentType,
    sourceRecordId,
    signingSecret,
  });
  const token = signVerificationToken(instituteId, opaqueSecret, signingSecret);
  const tokenHash = hashVerificationSecret(opaqueSecret);
  const verificationUrl = buildDocumentVerificationUrl(token);
  const qrDataUrl = skipQrImage
    ? null
    : await generateDocumentVerificationQrDataUrl(verificationUrl);

  const DocumentVerification = getDocumentVerificationModel();
  const existing = await DocumentVerification.findOne({
    instituteId,
    issuanceId,
  }).select("+tokenHash");

  if (existing) {
    if (existing.status === "Revoked") {
      const error = new Error(
        "Verification for this issuance has been revoked and cannot be re-prepared."
      );
      error.statusCode = 409;
      throw error;
    }

    if (
      existing.documentType !== documentType ||
      String(existing.documentId) !== String(sourceRecordId) ||
      existing.tokenHash !== tokenHash
    ) {
      const error = new Error(
        "Existing issuance verification record does not match this issuance."
      );
      error.statusCode = 409;
      throw error;
    }

    const safeRecord = existing.toObject();
    delete safeRecord.tokenHash;

    return {
      verification: safeRecord,
      created: false,
      verificationUrl,
      qrDataUrl,
    };
  }

  try {
    const created = await DocumentVerification.create({
      instituteId,
      documentType,
      documentModel: expectedSourceModel,
      documentId: sourceRecordId,
      issuanceId,
      documentNumber: String(
        issuance.sourceDocumentNumber || issuance.issuanceNumber || ""
      ).trim(),
      tokenHash,
      status: "Active",
      issuedAt: issuance.issuedAt || new Date(),
      issuedBy: issuedBy || issuance.issuedBy || null,
      metadata: {
        issuanceNumber: issuance.issuanceNumber || "",
        issuanceSequence: issuance.issuanceSequence || 1,
      },
    });

    const safeRecord = created.toObject();
    delete safeRecord.tokenHash;

    return {
      verification: safeRecord,
      created: true,
      verificationUrl,
      qrDataUrl,
    };
  } catch (error) {
    if (error?.code === 11000) {
      const winner = await DocumentVerification.findOne({
        instituteId,
        issuanceId,
      }).lean();

      if (winner) {
        if (winner.status === "Revoked") {
          const err = new Error(
            "Verification for this issuance has been revoked and cannot be re-prepared."
          );
          err.statusCode = 409;
          throw err;
        }

        return {
          verification: winner,
          created: false,
          verificationUrl,
          qrDataUrl,
        };
      }
    }

    throw error;
  }
};

export const revokeIssuanceVerification = async ({
  instituteId,
  issuanceId,
  revokedBy = null,
  reason = "",
} = {}) => {
  if (
    !mongoose.isValidObjectId(instituteId) ||
    !mongoose.isValidObjectId(issuanceId)
  ) {
    throw new Error("Valid instituteId and issuanceId are required.");
  }

  const DocumentVerification = getDocumentVerificationModel();

  return DocumentVerification.findOneAndUpdate(
    {
      instituteId,
      issuanceId,
    },
    {
      $set: {
        status: "Revoked",
        revokedAt: new Date(),
        revokedBy: revokedBy || null,
        revocationReason: String(reason || "").trim().slice(0, 500),
      },
    },
    {
      new: true,
      runValidators: true,
    }
  );
};

const formatStudentName = (student) =>
  [student?.firstName, student?.surname].filter(Boolean).join(" ").trim();

const formatInstituteBranding = (institute, settings) => {
  const address = [
    settings?.address,
    settings?.city,
    settings?.state,
    settings?.postalCode,
    settings?.country,
  ]
    .filter((item) => typeof item === "string" && item.trim())
    .map((item) => item.trim())
    .join(", ");

  return {
    name: settings?.instituteName || institute?.name || "",
    designation: settings?.designation || "",
    address,
    logoUrl: settings?.logoUrl || "",
  };
};

const resolveUnderlyingDocument = async ({
  documentType,
  documentId,
  instituteId,
}) => {
  switch (documentType) {
    case "certificate": {
      const cert = await Certificate.findOne({ _id: documentId, instituteId })
        .select(
          "certificateNo certificateType studentNameSnapshot rollNoSnapshot courseNameSnapshot passStatusSnapshot issueDate status generationState certificateUrl"
        )
        .lean();

      if (!cert) return { found: false };

      if (cert.status === "Revoked") {
        return {
          found: true,
          revoked: true,
          documentNumber: cert.certificateNo || "",
          documentStatus: cert.status,
          reason: "This certificate has been revoked.",
        };
      }

      if (cert.generationState !== "Generated" || !cert.certificateUrl) {
        return {
          found: true,
          invalid: true,
          documentNumber: cert.certificateNo || "",
          documentStatus: cert.generationState || "Unavailable",
          reason: "This certificate has not completed issuance.",
        };
      }

      return {
        found: true,
        documentNumber: cert.certificateNo || "",
        documentStatus: cert.status,
        issueDate: cert.issueDate,
        summary: {
          studentName: cert.studentNameSnapshot || "",
          rollNo: cert.rollNoSnapshot || "",
          courseName: cert.courseNameSnapshot || "",
          result: cert.passStatusSnapshot || "",
          certificateType: cert.certificateType || "",
        },
      };
    }

    case "studentIdCard": {
      const student = await Student.findOne({ _id: documentId, instituteId })
        .select("rollNo firstName surname status")
        .lean();

      if (!student) return { found: false };

      if (student.status !== "active") {
        return {
          found: true,
          revoked: true,
          documentNumber: student.rollNo || "",
          documentStatus: student.status,
          reason: "This student record is no longer active.",
        };
      }

      return {
        found: true,
        documentNumber: student.rollNo || "",
        documentStatus: student.status,
        summary: {
          studentName: formatStudentName(student),
          rollNo: student.rollNo || "",
        },
      };
    }

    case "paymentReceipt": {
      const payment = await Payment.findOne({ _id: documentId, instituteId })
        .select("receipt_no amount payment_date payment_mode status student_id admission_id")
        .populate({
          path: "student_id",
          select: "firstName surname rollNo",
          match: { instituteId },
        })
        .populate({
          path: "admission_id",
          select: "course_id",
          match: { instituteId },
          populate: {
            path: "course_id",
            select: "courseTitle",
            match: { instituteId },
          },
        })
        .lean();

      if (!payment || !payment.student_id) return { found: false };

      if (payment.status !== "Verified") {
        return {
          found: true,
          revoked: true,
          documentNumber: payment.receipt_no || "",
          documentStatus: payment.status,
          reason: `This payment receipt is not verified (status: ${payment.status}).`,
        };
      }

      return {
        found: true,
        documentNumber: payment.receipt_no || "",
        documentStatus: payment.status,
        issueDate: payment.payment_date,
        summary: {
          studentName: formatStudentName(payment.student_id),
          rollNo: payment.student_id.rollNo || "",
          courseName: payment.admission_id?.course_id?.courseTitle || "",
          amount: Number(payment.amount || 0),
          paymentMode: payment.payment_mode || "",
          paymentDate: payment.payment_date || null,
        },
      };
    }

    case "admissionForm": {
      const admission = await StudentAdmission.findOne({
        _id: documentId,
        instituteId,
      })
        .select("admission_date status student_id course_id")
        .populate({
          path: "student_id",
          select: "firstName surname rollNo",
          match: { instituteId },
        })
        .populate({
          path: "course_id",
          select: "courseTitle",
          match: { instituteId },
        })
        .lean();

      if (!admission || !admission.student_id) return { found: false };

      if (admission.status === "Dropped") {
        return {
          found: true,
          revoked: true,
          documentStatus: admission.status,
          reason: "This admission record is marked as Dropped.",
        };
      }

      return {
        found: true,
        documentStatus: admission.status,
        issueDate: admission.admission_date,
        summary: {
          studentName: formatStudentName(admission.student_id),
          rollNo: admission.student_id.rollNo || "",
          courseName: admission.course_id?.courseTitle || "",
          admissionDate: admission.admission_date || null,
        },
      };
    }

    case "hallTicket": {
      const ticket = await HallTicket.findOne({ _id: documentId, instituteId })
        .select("hallTicketNo examDate startTime endTime reportingTime status student_id course_id")
        .populate({
          path: "student_id",
          select: "firstName surname rollNo",
          match: { instituteId },
        })
        .populate({
          path: "course_id",
          select: "courseTitle",
          match: { instituteId },
        })
        .lean();

      if (!ticket || !ticket.student_id) return { found: false };

      if (ticket.status === "Cancelled") {
        return {
          found: true,
          revoked: true,
          documentNumber: ticket.hallTicketNo || "",
          documentStatus: ticket.status,
          reason: "This hall ticket has been cancelled.",
        };
      }

      return {
        found: true,
        documentNumber: ticket.hallTicketNo || "",
        documentStatus: ticket.status,
        issueDate: ticket.examDate,
        summary: {
          studentName: formatStudentName(ticket.student_id),
          rollNo: ticket.student_id.rollNo || "",
          courseName: ticket.course_id?.courseTitle || "",
          examDate: ticket.examDate || null,
          startTime: ticket.startTime || "",
          endTime: ticket.endTime || "",
          reportingTime: ticket.reportingTime || "",
        },
      };
    }

    default:
      return { found: false };
  }
};


const escapeRegex = (value) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Public certificate lookup by student roll number.
 *
 * Only returns certificates with:
 * - A completed certificate record.
 * - An official Issued DocumentIssuance record.
 * - An active DocumentVerification record.
 * - A stored PDF whose SHA-256 integrity check passes.
 */
export const findVerifiedCertificatesByRollNumber = async ({
  instituteId,
  rollNumber,
} = {}) => {
  if (!mongoose.isValidObjectId(instituteId)) {
    throw new Error("A valid institute context is required.");
  }

  const normalizedRollNumber = String(rollNumber || "").trim();

  if (!normalizedRollNumber || normalizedRollNumber.length > 120) {
    throw new Error("Please enter a valid student roll number.");
  }

  const CertificateModel = Certificate;
  const DocumentIssuance = getDocumentIssuanceModel();
  const DocumentVerification = getDocumentVerificationModel();
  const DocumentIssuanceArtifact =
    getDocumentIssuanceArtifactModel();

  const rollNumberPattern = new RegExp(
    `^${escapeRegex(normalizedRollNumber)}$`,
    "i"
  );

  const certificates = await CertificateModel.find({
    instituteId,
    rollNoSnapshot: rollNumberPattern,
    generationState: "Generated",
    status: { $ne: "Revoked" },
    certificateUrl: { $ne: "" },
  })
    .select(
      "_id certificateNo certificateType studentNameSnapshot rollNoSnapshot courseNameSnapshot passStatusSnapshot issueDate status generationState certificateUrl"
    )
    .sort({ issueDate: -1, createdAt: -1 })
    .limit(50)
    .lean();

  if (!certificates.length) {
    return [];
  }

  const certificateById = new Map(
    certificates.map((certificate) => [
      String(certificate._id),
      certificate,
    ])
  );

  const certificateIds = certificates.map(
    (certificate) => certificate._id
  );

  const issuances = await DocumentIssuance.find({
    instituteId,
    documentType: "certificate",
    sourceModel: "Certificate",
    sourceRecordId: { $in: certificateIds },
    status: "Issued",
    "artifact.storageStatus": "Stored",
  })
    .select(
      "_id instituteId documentType sourceModel sourceRecordId sourceDocumentNumber issuanceNumber status issuedAt artifact"
    )
    .sort({ issuedAt: -1, issuanceSequence: -1 })
    .limit(50)
    .lean();

  if (!issuances.length) {
    return [];
  }

  const issuanceIds = issuances.map((item) => item._id);

  const [verificationRecords, artifacts] = await Promise.all([
    DocumentVerification.find({
      instituteId,
      documentType: "certificate",
      documentModel: "Certificate",
      documentId: { $in: certificateIds },
      issuanceId: { $in: issuanceIds },
      status: "Active",
    })
      .select("documentId issuanceId status")
      .lean(),

    DocumentIssuanceArtifact.find({
      instituteId,
      issuanceId: { $in: issuanceIds },
    })
      .select(
        "+pdfData instituteId issuanceId sha256Checksum fileSizeBytes mimeType"
      )
      .lean(),
  ]);

  const verificationByIssuanceId = new Map(
    verificationRecords.map((record) => [
      String(record.issuanceId),
      record,
    ])
  );

  const artifactByIssuanceId = new Map(
    artifacts.map((artifact) => [
      String(artifact.issuanceId),
      artifact,
    ])
  );

  const results = [];

  for (const issuance of issuances) {
    const certificate = certificateById.get(
      String(issuance.sourceRecordId)
    );

    if (!certificate) continue;

    // Ensure the issuance and certificate are linked correctly.
    if (
      issuance.documentType !== "certificate" ||
      issuance.sourceModel !== "Certificate" ||
      String(issuance.sourceRecordId) !== String(certificate._id) ||
      issuance.status !== "Issued"
    ) {
      continue;
    }

    const verification = verificationByIssuanceId.get(
      String(issuance._id)
    );

    if (
      !verification ||
      verification.status !== "Active" ||
      String(verification.documentId) !== String(certificate._id)
    ) {
      continue;
    }

    const artifact = artifactByIssuanceId.get(
      String(issuance._id)
    );

    if (
      !artifact ||
      !artifact.pdfData ||
      !issuance.artifact?.sha256Checksum ||
      artifact.sha256Checksum !== issuance.artifact.sha256Checksum ||
      artifact.fileSizeBytes !== issuance.artifact.fileSizeBytes
    ) {
      continue;
    }

    try {
      verifyDocumentIssuancePdfIntegrity({
        buffer: artifact.pdfData,
        expectedChecksum: issuance.artifact.sha256Checksum,
        expectedSizeBytes: issuance.artifact.fileSizeBytes,
      });
    } catch {
      // A failed integrity check must never be reported as verified.
      continue;
    }

    results.push({
      valid: true,
      state: "VERIFIED",
      documentType: "certificate",
      documentNumber:
        issuance.sourceDocumentNumber ||
        certificate.certificateNo ||
        "",
      issuanceNumber: issuance.issuanceNumber || "",
      issueDate: issuance.issuedAt || certificate.issueDate || null,
      certificateType: certificate.certificateType || "",
      documentStatus: "Issued",
      summary: {
        studentName: certificate.studentNameSnapshot || "",
        courseName: certificate.courseNameSnapshot || "",
        result: certificate.passStatusSnapshot || "",
      },
      message:
        "This certificate is verified against the issuing institute's official records.",
    });
  }

  return results;
};


export const verifyPublicDocumentToken = async (token) => {
  const parsed = verifySignedVerificationToken(token);

  if (!parsed.valid) {
    return {
      httpStatus: 400,
      success: false,
      data: {
        valid: false,
        state: "INVALID",
        message: "Invalid or tampered document verification token.",
      },
    };
  }

  const instituteId = parsed.instituteId;
  const connection = getPlatformConnection();
  const Institute = getInstituteModel(connection);

  const institute = await Institute.findById(instituteId)
    .select("name status provisioningStatus")
    .lean();

  if (
    !institute ||
    institute.status !== "active" ||
    institute.provisioningStatus !== "ready"
  ) {
    return {
      httpStatus: 404,
      success: false,
      data: {
        valid: false,
        state: "NOT_FOUND",
        message: "Issuing institute is unavailable or could not be found.",
      },
    };
  }

  const DocumentVerification = getDocumentVerificationModel();
  const [record, settings] = await Promise.all([
    DocumentVerification.findOne({
      instituteId,
      tokenHash: parsed.tokenHash,
    }).lean(),
    InstituteSettings.findOne({ key: "default", instituteId })
      .select("instituteName designation address city state postalCode country logoUrl")
      .lean(),
  ]);

  if (!record) {
    return {
      httpStatus: 404,
      success: false,
      data: {
        valid: false,
        state: "NOT_FOUND",
        message: "Document verification record was not found.",
      },
    };
  }

  const resolveIssuanceSourceDocument = async ({
    documentType,
    documentId,
    instituteId,
  }) => {
    if (documentType === "studentIdCard") {
      const admission = await StudentAdmission.findOne({
        _id: documentId,
        instituteId,
      })
        .select("admission_date status student_id course_id batch_id")
        .populate({
          path: "student_id",
          select: "firstName surname rollNo status",
          match: { instituteId },
        })
        .populate({
          path: "course_id",
          select: "courseTitle",
          match: { instituteId },
        })
        .populate({
          path: "batch_id",
          select: "batch_name",
          match: { instituteId },
        })
        .lean();

      if (!admission || !admission.student_id) {
        return { found: false };
      }

      if (admission.status === "Dropped") {
        return {
          found: true,
          revoked: true,
          documentNumber: admission.student_id.rollNo || "",
          documentStatus: admission.status,
          reason: "This student admission record is marked as Dropped.",
        };
      }

      if (admission.student_id.status !== "active") {
        return {
          found: true,
          revoked: true,
          documentNumber: admission.student_id.rollNo || "",
          documentStatus: admission.student_id.status,
          reason: "This student record is no longer active.",
        };
      }

      return {
        found: true,
        documentNumber: admission.student_id.rollNo || "",
        documentStatus: admission.status,
        issueDate: admission.admission_date,
        summary: {
          studentName: formatStudentName(admission.student_id),
          rollNo: admission.student_id.rollNo || "",
          courseName: admission.course_id?.courseTitle || "",
          batchName: admission.batch_id?.batch_name || "",
          admissionDate: admission.admission_date || null,
        },
      };
    }

    return resolveUnderlyingDocument({
      documentType,
      documentId,
      instituteId,
    });
  };

  const verifyIssuanceLinkedRecord = async ({
    record,
    instituteId,
    instituteBranding,
  }) => {
    const DocumentIssuance = getDocumentIssuanceModel();
    const issuance = await DocumentIssuance.findOne({
      _id: record.issuanceId,
      instituteId,
    }).lean();

    if (!issuance) {
      return {
        httpStatus: 404,
        success: false,
        data: {
          valid: false,
          state: "NOT_FOUND",
          message: "The linked document issuance record could not be found.",
        },
      };
    }

    const expectedModel = ISSUANCE_DOCUMENT_TYPE_TO_SOURCE_MODEL[issuance.documentType];
    if (
      issuance.documentType !== record.documentType ||
      String(issuance.sourceRecordId) !== String(record.documentId) ||
      issuance.sourceModel !== record.documentModel ||
      (expectedModel && issuance.sourceModel !== expectedModel)
    ) {
      return {
        httpStatus: 200,
        success: true,
        data: {
          valid: false,
          state: "INVALID",
          documentType: record.documentType,
          documentNumber: issuance.sourceDocumentNumber || record.documentNumber || "",
          issuanceNumber: issuance.issuanceNumber || "",
          institute: instituteBranding,
          message: "Verification metadata does not match the issued document record.",
        },
      };
    }

    if (issuance.status === "Superseded") {
      return {
        httpStatus: 200,
        success: true,
        data: {
          valid: false,
          state: "SUPERSEDED",
          documentType: issuance.documentType,
          documentNumber: issuance.sourceDocumentNumber || record.documentNumber || "",
          issuanceNumber: issuance.issuanceNumber || "",
          documentStatus: "Superseded",
          issueDate: issuance.issuedAt || null,
          supersededAt: issuance.supersededAt || null,
          institute: instituteBranding,
          message:
            issuance.supersededReason ||
            "A newer copy of this document has been issued. This version is superseded.",
        },
      };
    }

    if (issuance.status === "Revoked" || record.status === "Revoked") {
      return {
        httpStatus: 200,
        success: true,
        data: {
          valid: false,
          state: "REVOKED",
          documentType: issuance.documentType,
          documentNumber: issuance.sourceDocumentNumber || record.documentNumber || "",
          issuanceNumber: issuance.issuanceNumber || "",
          documentStatus: "Revoked",
          issueDate: issuance.issuedAt || null,
          revokedAt: issuance.revokedAt || record.revokedAt || null,
          institute: instituteBranding,
          message:
            issuance.revocationReason ||
            record.revocationReason ||
            "This document issuance has been revoked.",
        },
      };
    }

    if (issuance.status === "Pending") {
      return {
        httpStatus: 200,
        success: true,
        data: {
          valid: false,
          state: "PENDING",
          documentType: issuance.documentType,
          documentNumber: issuance.sourceDocumentNumber || record.documentNumber || "",
          issuanceNumber: issuance.issuanceNumber || "",
          documentStatus: "Pending",
          institute: instituteBranding,
          message:
            "This document issuance is still pending finalization and cannot be verified yet.",
        },
      };
    }

    if (issuance.status !== "Issued") {
      return {
        httpStatus: 200,
        success: true,
        data: {
          valid: false,
          state: "INVALID",
          documentType: issuance.documentType,
          documentNumber: issuance.sourceDocumentNumber || record.documentNumber || "",
          issuanceNumber: issuance.issuanceNumber || "",
          documentStatus: issuance.status || "Failed",
          institute: instituteBranding,
          message:
            issuance.failureReason ||
            "This document issuance did not complete and is not valid.",
        },
      };
    }

    if (issuance.artifact?.storageStatus !== "Stored") {
      return {
        httpStatus: 200,
        success: true,
        data: {
          valid: false,
          state: "INVALID",
          documentType: issuance.documentType,
          documentNumber: issuance.sourceDocumentNumber || record.documentNumber || "",
          issuanceNumber: issuance.issuanceNumber || "",
          documentStatus: "Unavailable",
          issueDate: issuance.issuedAt || null,
          institute: instituteBranding,
          message: "The issued PDF artifact for this document is unavailable.",
        },
      };
    }

    const DocumentIssuanceArtifact = getDocumentIssuanceArtifactModel();
    const artifact = await DocumentIssuanceArtifact.findOne({
      instituteId,
      issuanceId: issuance._id,
    })
      .select("+pdfData")
      .lean();

    if (
      !artifact ||
      !artifact.pdfData ||
      !issuance.artifact?.sha256Checksum ||
      artifact.sha256Checksum !== issuance.artifact.sha256Checksum
    ) {
      return {
        httpStatus: 200,
        success: true,
        data: {
          valid: false,
          state: "INVALID",
          documentType: issuance.documentType,
          documentNumber: issuance.sourceDocumentNumber || record.documentNumber || "",
          issuanceNumber: issuance.issuanceNumber || "",
          documentStatus: "Unavailable",
          issueDate: issuance.issuedAt || null,
          institute: instituteBranding,
          message: "The stored document artifact failed verification checks.",
        },
      };
    }

    try {
      verifyDocumentIssuancePdfIntegrity({
        buffer: artifact.pdfData,
        expectedChecksum: issuance.artifact.sha256Checksum,
        expectedSizeBytes: issuance.artifact.fileSizeBytes,
      });
    } catch {
      return {
        httpStatus: 200,
        success: true,
        data: {
          valid: false,
          state: "INVALID",
          documentType: issuance.documentType,
          documentNumber: issuance.sourceDocumentNumber || record.documentNumber || "",
          issuanceNumber: issuance.issuanceNumber || "",
          documentStatus: "Invalid",
          issueDate: issuance.issuedAt || null,
          institute: instituteBranding,
          message: "The stored document artifact failed integrity verification.",
        },
      };
    }

    const underlying = await resolveIssuanceSourceDocument({
      documentType: issuance.documentType,
      documentId: issuance.sourceRecordId,
      instituteId,
    });

    if (!underlying.found) {
      return {
        httpStatus: 404,
        success: false,
        data: {
          valid: false,
          state: "NOT_FOUND",
          message: "The underlying issued document record could not be found.",
        },
      };
    }

    if (underlying.revoked) {
      return {
        httpStatus: 200,
        success: true,
        data: {
          valid: false,
          state: "REVOKED",
          documentType: issuance.documentType,
          documentNumber:
            underlying.documentNumber ||
            issuance.sourceDocumentNumber ||
            record.documentNumber ||
            "",
          issuanceNumber: issuance.issuanceNumber || "",
          documentStatus: underlying.documentStatus || "Revoked",
          issueDate: issuance.issuedAt || null,
          institute: instituteBranding,
          message: underlying.reason || "This document is no longer active.",
        },
      };
    }

    if (underlying.invalid) {
      return {
        httpStatus: 200,
        success: true,
        data: {
          valid: false,
          state: "INVALID",
          documentType: issuance.documentType,
          documentNumber:
            underlying.documentNumber ||
            issuance.sourceDocumentNumber ||
            record.documentNumber ||
            "",
          issuanceNumber: issuance.issuanceNumber || "",
          documentStatus: underlying.documentStatus || "Invalid",
          issueDate: issuance.issuedAt || null,
          institute: instituteBranding,
          message: underlying.reason || "This document is not valid.",
        },
      };
    }

    return {
      httpStatus: 200,
      success: true,
      data: {
        valid: true,
        state: "VERIFIED",
        documentType: issuance.documentType,
        documentNumber:
          underlying.documentNumber ||
          issuance.sourceDocumentNumber ||
          record.documentNumber ||
          "",
        issuanceNumber: issuance.issuanceNumber || "",
        documentStatus: underlying.documentStatus || issuance.status,
        issueDate: issuance.issuedAt || underlying.issueDate || null,
        institute: instituteBranding,
        summary: underlying.summary || {},
        message:
          "This document and its stored institute artifact are verified against official records.",
      },
    };
  };

  const instituteBranding = formatInstituteBranding(institute, settings);

  if (record.issuanceId) {
    return verifyIssuanceLinkedRecord({
      record,
      instituteId,
      instituteBranding,
    });
  }

  if (record.status === "Revoked") {
    return {
      httpStatus: 200,
      success: true,
      data: {
        valid: false,
        state: "REVOKED",
        documentType: record.documentType,
        documentNumber: record.documentNumber || "",
        issueDate: record.issuedAt || null,
        revokedAt: record.revokedAt || null,
        institute: instituteBranding,
        message:
          record.revocationReason ||
          "This document verification has been revoked.",
      },
    };
  }

  const underlying = await resolveUnderlyingDocument({
    documentType: record.documentType,
    documentId: record.documentId,
    instituteId,
  });

  if (!underlying.found) {
    return {
      httpStatus: 404,
      success: false,
      data: {
        valid: false,
        state: "NOT_FOUND",
        message: "The underlying issued document could not be found.",
      },
    };
  }

  if (underlying.revoked) {
    return {
      httpStatus: 200,
      success: true,
      data: {
        valid: false,
        state: "REVOKED",
        documentType: record.documentType,
        documentNumber: underlying.documentNumber || record.documentNumber || "",
        documentStatus: underlying.documentStatus || "Revoked",
        issueDate: record.issuedAt || null,
        institute: instituteBranding,
        message: underlying.reason || "This document is no longer active.",
      },
    };
  }

  if (underlying.invalid) {
    return {
      httpStatus: 200,
      success: true,
      data: {
        valid: false,
        state: "INVALID",
        documentType: record.documentType,
        documentNumber: underlying.documentNumber || record.documentNumber || "",
        documentStatus: underlying.documentStatus || "Invalid",
        issueDate: record.issuedAt || null,
        institute: instituteBranding,
        message: underlying.reason || "This document is not valid.",
      },
    };
  }

  return {
    httpStatus: 200,
    success: true,
    data: {
      valid: true,
      state: "VERIFIED",
      documentType: record.documentType,
      documentNumber: underlying.documentNumber || record.documentNumber || "",
      documentStatus: underlying.documentStatus || record.status,
      issueDate: underlying.issueDate || record.issuedAt || null,
      institute: instituteBranding,
      summary: underlying.summary || {},
      message: "This document is genuine and verified against institute records.",
    },
  };
};



/**
 * Public manual verification using a document number or issuance number.
 * The institute must be resolved from trusted hostname context by the controller.
 */
export const verifyPublicDocumentByNumber = async ({
  instituteId,
  documentType,
  documentNumber,
} = {}) => {
  if (!mongoose.isValidObjectId(instituteId)) {
    throw new Error("A valid institute context is required.");
  }

  if (!ISSUANCE_VERIFICATION_DOCUMENT_TYPES.includes(documentType)) {
    return {
      httpStatus: 400,
      success: false,
      data: {
        valid: false,
        state: "INVALID",
        message: "Unsupported document type.",
      },
    };
  }

  const normalizedNumber = String(documentNumber || "").trim();

  if (!normalizedNumber || normalizedNumber.length > 120) {
    return {
      httpStatus: 400,
      success: false,
      data: {
        valid: false,
        state: "INVALID",
        message: "Enter a valid document or issuance number.",
      },
    };
  }

  const DocumentIssuance = getDocumentIssuanceModel();

  const exactPattern = new RegExp(
    `^${escapeRegex(normalizedNumber)}$`,
    "i"
  );

  // An issuance number identifies one particular issuance version.
  let issuance = await DocumentIssuance.findOne({
    instituteId,
    documentType,
    issuanceNumber: exactPattern,
  }).lean();

  // Otherwise, search by the original document number.
  if (!issuance) {
    const matches = await DocumentIssuance.find({
      instituteId,
      documentType,
      sourceDocumentNumber: exactPattern,
    })
      .sort({ issuanceSequence: -1, issuedAt: -1 })
      .limit(50)
      .lean();

    if (matches.length) {
      const sourceIds = new Set(
        matches.map((item) => String(item.sourceRecordId))
      );

      // A document number matching multiple original documents is ambiguous.
      if (sourceIds.size > 1) {
        return {
          httpStatus: 200,
          success: true,
          data: {
            valid: false,
            state: "AMBIGUOUS",
            message:
              "This document number matches multiple records. Please use the unique issuance number printed on your document.",
          },
        };
      }

      // For a reissued document number, check its latest issuance.
      issuance = matches[0];
    }
  }

  if (!issuance) {
    return {
      httpStatus: 200,
      success: true,
      data: {
        valid: false,
        state: "NOT_FOUND",
        message:
          "No matching official document issuance was found for the selected document type.",
      },
    };
  }

  // Reconstruct the same deterministic token used by official issuance.
  // The token is used internally and is never returned by this endpoint.
  const signingSecret = getOfficialIssuanceSigningSecret();

  const opaqueSecret = deriveIssuanceOpaqueSecret({
    instituteId,
    issuanceId: issuance._id,
    documentType: issuance.documentType,
    sourceRecordId: issuance.sourceRecordId,
    signingSecret,
  });

  const token = signVerificationToken(
    instituteId,
    opaqueSecret,
    signingSecret
  );

  return verifyPublicDocumentToken(token);
};
