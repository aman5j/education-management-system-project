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

export const DOCUMENT_TYPE_TO_MODEL = Object.freeze({
  certificate: "Certificate",
  studentIdCard: "Student",
  paymentReceipt: "Payment",
  admissionForm: "StudentAdmission",
  hallTicket: "HallTicket",
});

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

const computeHmacSignature = (payload) =>
  crypto
    .createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("base64url");

export const hashVerificationSecret = (opaqueSecret) =>
  crypto.createHash("sha256").update(String(opaqueSecret)).digest("hex");

export const signVerificationToken = (instituteId, opaqueSecret) => {
  const normalizedInstituteId = String(instituteId || "").trim().toLowerCase();
  const normalizedSecret = String(opaqueSecret || "").trim().toLowerCase();

  if (
    !/^[a-f0-9]{24}$/.test(normalizedInstituteId) ||
    !/^[a-f0-9]{48}$/.test(normalizedSecret)
  ) {
    throw new Error("Invalid instituteId or verification secret format.");
  }

  const payload = `v1.${normalizedInstituteId}.${normalizedSecret}`;
  const signature = computeHmacSignature(payload);

  return `${payload}.${signature}`;
};

export const verifySignedVerificationToken = (token) => {
  const raw = String(token || "").trim();
  const match = SIGNED_TOKEN_PATTERN.exec(raw);

  if (!match) {
    return { valid: false, reason: "MALFORMED" };
  }

  const [, instituteId, opaqueSecret, providedSignature] = match;
  const payload = `v1.${instituteId}.${opaqueSecret}`;
  const expectedSignature = computeHmacSignature(payload);

  const providedBuf = Buffer.from(providedSignature, "utf8");
  const expectedBuf = Buffer.from(expectedSignature, "utf8");

  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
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
    width: 600,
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
    },
    {
      $set: {
        documentModel,
        documentNumber: String(documentNumber || "").trim(),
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

  const instituteBranding = formatInstituteBranding(institute, settings);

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
