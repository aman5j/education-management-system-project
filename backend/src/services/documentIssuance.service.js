import mongoose from "mongoose";

import Certificate from "../models/Certificate.js";
import Payment from "../models/Payment.js";
import StudentAdmission from "../models/StudentAdmission.js";
import HallTicket from "../models/HallTicket.js";
import InstituteSettings from "../models/InstituteSettings.js";
import {
  ALLOWED_ISSUANCE_TRANSITIONS,
  ISSUANCE_DOCUMENT_TYPES,
  ISSUANCE_DOCUMENT_TYPE_TO_SOURCE_MODEL,
  ISSUANCE_STATUSES,
  getDocumentIssuanceCounterModel,
  getDocumentIssuanceModel,
} from "../models/DocumentIssuance.js";
import { getDocumentVerificationModel } from "../models/DocumentVerification.js";

/**
 * Future Phase Note (Official Verification Association):
 * In a subsequent phase after PDF storage integration, each issued
 * DocumentIssuance row will link to a dedicated verification token/record
 * (e.g., DocumentVerification.issuanceId + an index allowing multiple
 * historical issuances for the same underlying source record while preserving
 * legacy Certificate and DocumentVerification backward compatibility).
 * This foundation phase deliberately leaves DocumentVerification untouched.
 */

export const ISSUANCE_TYPE_CODE_MAP = Object.freeze({
  certificate: "CERT",
  paymentReceipt: "RCPT",
  admissionForm: "ADM",
  studentIdCard: "IDC",
  hallTicket: "HT",
});

const SENSITIVE_KEY_PATTERN =
  /password|secret|token|authorization|jwt|cookie|storagekey|privateurl/i;

export class IssuanceServiceError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = "IssuanceServiceError";
    this.statusCode = statusCode;
  }
}

const createHttpError = (statusCode, message) =>
  new IssuanceServiceError(statusCode, message);

const validId = (value) => mongoose.isValidObjectId(value);

const escapeRegex = (value) =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const normalizeTrimmedString = (value, maxLength = 200) => {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
};

export const sanitizeSnapshotObject = (value, depth = 0) => {
  if (depth > 3 || value === null || value === undefined) {
    return undefined;
  }

  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (Array.isArray(value)) {
    return value
      .slice(0, 20)
      .map((item) => sanitizeSnapshotObject(item, depth + 1))
      .filter((item) => item !== undefined);
  }

  if (typeof value === "object") {
    const clean = {};
    for (const [key, entryValue] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) continue;
      const sanitized = sanitizeSnapshotObject(entryValue, depth + 1);
      if (sanitized !== undefined) {
        clean[key] = sanitized;
      }
    }
    return clean;
  }

  return undefined;
};

const normalizeDesignSnapshot = (snapshot) => {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    return {};
  }

  const normalized = {
    designSource: [
      "documentDesign",
      "certificateDesign",
      "legacy",
      "unknown",
    ].includes(snapshot.designSource)
      ? snapshot.designSource
      : "documentDesign",
    designNameSnapshot: normalizeTrimmedString(
      snapshot.designNameSnapshot || snapshot.name || "",
      150
    ),
    orientation: ["portrait", "landscape"].includes(snapshot.orientation)
      ? snapshot.orientation
      : "",
    rendererVersion: normalizeTrimmedString(
      snapshot.rendererVersion || "",
      64
    ),
  };

  if (validId(snapshot.documentDesignId)) {
    normalized.documentDesignId = snapshot.documentDesignId;
  }

  if (
    Number.isInteger(Number(snapshot.designVersion)) &&
    Number(snapshot.designVersion) >= 1
  ) {
    normalized.designVersion = Number(snapshot.designVersion);
  }

  const width = Number(snapshot.canvas?.width);
  const height = Number(snapshot.canvas?.height);
  if (
    Number.isFinite(width) &&
    Number.isFinite(height) &&
    width >= 100 &&
    height >= 100 &&
    width <= 5000 &&
    height <= 5000
  ) {
    normalized.canvas = {
      width: Math.round(width),
      height: Math.round(height),
    };
  }

  return normalized;
};

const normalizeSourceSnapshot = (snapshot = {}, fallbackSnapshot = {}) => {
  const merged = {
    ...fallbackSnapshot,
    ...(snapshot && typeof snapshot === "object" && !Array.isArray(snapshot)
      ? snapshot
      : {}),
  };

  return {
    recipientName: normalizeTrimmedString(merged.recipientName || "", 160),
    recipientCode: normalizeTrimmedString(merged.recipientCode || "", 80),
    documentNumber: normalizeTrimmedString(merged.documentNumber || "", 120),
    courseTitle: normalizeTrimmedString(merged.courseTitle || "", 200),
    instituteName: normalizeTrimmedString(merged.instituteName || "", 160),
    issuedDateLabel: normalizeTrimmedString(merged.issuedDateLabel || "", 60),
    extraSummary: sanitizeSnapshotObject(merged.extraSummary) || {},
  };
};

export const validateIssuanceTransition = (currentStatus, nextStatus) => {
  if (!ISSUANCE_STATUSES.includes(currentStatus)) {
    throw createHttpError(400, `Unknown issuance status: ${currentStatus}`);
  }

  if (!ISSUANCE_STATUSES.includes(nextStatus)) {
    throw createHttpError(400, `Unknown target issuance status: ${nextStatus}`);
  }

  const allowed = ALLOWED_ISSUANCE_TRANSITIONS[currentStatus] || [];
  if (!allowed.includes(nextStatus)) {
    throw createHttpError(
      409,
      `Invalid issuance state transition from "${currentStatus}" to "${nextStatus}".`
    );
  }

  return true;
};

export const serializeIssuanceDto = (item) => {
  if (!item || typeof item !== "object") return null;

  const artifact =
    item.artifact && typeof item.artifact === "object" ? item.artifact : {};
  const designSnapshot =
    item.designSnapshot && typeof item.designSnapshot === "object"
      ? item.designSnapshot
      : {};
  const sourceSnapshot =
    item.sourceSnapshot && typeof item.sourceSnapshot === "object"
      ? item.sourceSnapshot
      : {};

  // Explicitly construct safe DTO and NEVER expose private artifact.storageKey.
  return {
    id: String(item._id || item.id),
    documentType: item.documentType,
    sourceModel: item.sourceModel,
    sourceRecordId: item.sourceRecordId ? String(item.sourceRecordId) : null,
    sourceDocumentNumber: item.sourceDocumentNumber || "",
    issuanceNumber: item.issuanceNumber,
    issuanceSequence: item.issuanceSequence,
    idempotencyKey: item.idempotencyKey || null,
    status: item.status,
    issuedAt: item.issuedAt || null,
    issuedBy: item.issuedBy ? String(item.issuedBy) : null,
    failedAt: item.failedAt || null,
    failureReason: item.failureReason || "",
    revokedAt: item.revokedAt || null,
    revokedBy: item.revokedBy ? String(item.revokedBy) : null,
    revocationReason: item.revocationReason || "",
    supersededAt: item.supersededAt || null,
    supersededBy: item.supersededBy ? String(item.supersededBy) : null,
    supersededReason: item.supersededReason || "",
    reissueOf: item.reissueOf ? String(item.reissueOf) : null,
    supersedesIssuanceId: item.supersedesIssuanceId
      ? String(item.supersedesIssuanceId)
      : null,
    supersededByIssuanceId: item.supersededByIssuanceId
      ? String(item.supersededByIssuanceId)
      : null,
    designSnapshot: {
      documentDesignId: designSnapshot.documentDesignId
        ? String(designSnapshot.documentDesignId)
        : null,
      designSource: designSnapshot.designSource || "documentDesign",
      designNameSnapshot: designSnapshot.designNameSnapshot || "",
      designVersion: designSnapshot.designVersion ?? null,
      orientation: designSnapshot.orientation || "",
      canvas:
        designSnapshot.canvas?.width && designSnapshot.canvas?.height
          ? {
              width: designSnapshot.canvas.width,
              height: designSnapshot.canvas.height,
            }
          : null,
      rendererVersion: designSnapshot.rendererVersion || "",
    },
    sourceSnapshot: {
      recipientName: sourceSnapshot.recipientName || "",
      recipientCode: sourceSnapshot.recipientCode || "",
      documentNumber: sourceSnapshot.documentNumber || "",
      courseTitle: sourceSnapshot.courseTitle || "",
      instituteName: sourceSnapshot.instituteName || "",
      issuedDateLabel: sourceSnapshot.issuedDateLabel || "",
      extraSummary: sanitizeSnapshotObject(sourceSnapshot.extraSummary) || {},
    },
    artifact: {
      storageProvider: artifact.storageProvider || "none",
      storageStatus: artifact.storageStatus || "NotStored",
      mimeType: artifact.mimeType || "application/pdf",
      fileSizeBytes: artifact.fileSizeBytes ?? null,
      sha256Checksum: artifact.sha256Checksum || "",
      originalFileName: artifact.originalFileName || "",
      generatedAt: artifact.generatedAt || null,
      hasPrivateArtifact: artifact.storageStatus === "Stored",
    },
    createdAt: item.createdAt || null,
    updatedAt: item.updatedAt || null,
  };
};

const defaultSourceLoader = async ({
  instituteId,
  documentType,
  sourceRecordId,
}) => {
  const settings = await InstituteSettings.findOne({ instituteId })
    .select("instituteName legalName")
    .lean();
  const instituteName =
    settings?.instituteName?.trim() || settings?.legalName?.trim() || "";

  if (documentType === "certificate") {
    const cert = await Certificate.findOne({
      _id: sourceRecordId,
      instituteId,
    })
      .select(
        "_id certificateNo studentNameSnapshot rollNoSnapshot courseNameSnapshot issueDate status"
      )
      .lean();

    if (!cert) {
      throw createHttpError(
        404,
        "Certificate record not found for this institute."
      );
    }

    if (cert.status === "Revoked") {
      throw createHttpError(
        409,
        "Cannot create a new issuance for a revoked certificate."
      );
    }

    return {
      sourceDocumentNumber: cert.certificateNo || "",
      sourceSnapshot: {
        recipientName: cert.studentNameSnapshot || "",
        recipientCode: cert.rollNoSnapshot || "",
        documentNumber: cert.certificateNo || "",
        courseTitle: cert.courseNameSnapshot || "",
        instituteName,
      },
    };
  }

  if (documentType === "paymentReceipt") {
    const payment = await Payment.findOne({
      _id: sourceRecordId,
      instituteId,
    })
      .select("_id receipt_no amount status payment_date student_id admission_id")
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

    if (!payment) {
      throw createHttpError(404, "Payment record not found for this institute.");
    }

    if (payment.status !== "Verified") {
      throw createHttpError(
        409,
        "Payment Receipt issuances require a Verified payment record."
      );
    }

    const studentName = [
      payment.student_id?.firstName,
      payment.student_id?.surname,
    ]
      .filter(Boolean)
      .join(" ");

    return {
      sourceDocumentNumber: payment.receipt_no || "",
      sourceSnapshot: {
        recipientName: studentName,
        recipientCode: payment.student_id?.rollNo || "",
        documentNumber: payment.receipt_no || "",
        courseTitle: payment.admission_id?.course_id?.courseTitle || "",
        instituteName,
      },
    };
  }

  if (documentType === "admissionForm" || documentType === "studentIdCard") {
    const admission = await StudentAdmission.findOne({
      _id: sourceRecordId,
      instituteId,
    })
      .select("_id status admission_date student_id course_id")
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
      .lean();

    if (!admission) {
      throw createHttpError(
        404,
        "Student admission record not found for this institute."
      );
    }

    if (admission.status === "Dropped") {
      throw createHttpError(
        409,
        "Cannot create an issuance for a Dropped admission record."
      );
    }

    if (documentType === "studentIdCard") {
      if (!admission.student_id) {
        throw createHttpError(
          409,
          "Student ID Card issuance requires a linked student record."
        );
      }
      if (admission.student_id.status !== "active") {
        throw createHttpError(
          409,
          "Cannot create a Student ID Card issuance for an inactive student."
        );
      }
    }

    const studentName = [
      admission.student_id?.firstName,
      admission.student_id?.surname,
    ]
      .filter(Boolean)
      .join(" ");

    return {
      sourceDocumentNumber: admission.student_id?.rollNo || "",
      sourceSnapshot: {
        recipientName: studentName,
        recipientCode: admission.student_id?.rollNo || "",
        documentNumber: admission.student_id?.rollNo || "",
        courseTitle: admission.course_id?.courseTitle || "",
        instituteName,
      },
    };
  }

  if (documentType === "hallTicket") {
    const ticket = await HallTicket.findOne({
      _id: sourceRecordId,
      instituteId,
    })
      .select("_id hallTicketNo status student_id course_id")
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

    if (!ticket) {
      throw createHttpError(
        404,
        "Hall ticket record not found for this institute."
      );
    }

    if (ticket.status === "Cancelled") {
      throw createHttpError(
        409,
        "Cannot create an issuance for a cancelled hall ticket."
      );
    }

    const studentName = [ticket.student_id?.firstName, ticket.student_id?.surname]
      .filter(Boolean)
      .join(" ");

    return {
      sourceDocumentNumber: ticket.hallTicketNo || "",
      sourceSnapshot: {
        recipientName: studentName,
        recipientCode: ticket.student_id?.rollNo || "",
        documentNumber: ticket.hallTicketNo || "",
        courseTitle: ticket.course_id?.courseTitle || "",
        instituteName,
      },
    };
  }

  throw createHttpError(400, `Unsupported documentType: ${documentType}`);
};

const defaultNextCounter = async (DocumentIssuanceCounter, instituteId, scopeKey) => {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const counter = await DocumentIssuanceCounter.findOneAndUpdate(
        { instituteId, scopeKey },
        { $inc: { sequence: 1 } },
        {
          upsert: true,
          new: true,
          setDefaultsOnInsert: true,
        }
      ).lean();

      return Number(counter.sequence);
    } catch (error) {
      // Retry when two parallel first-time upserts race on the counter index.
      if (error?.code === 11000 && attempt < 4) {
        continue;
      }
      throw error;
    }
  }

  throw createHttpError(500, "Failed to allocate atomic issuance sequence.");
};

export const createDocumentIssuanceService = ({
  DocumentIssuanceModel = getDocumentIssuanceModel(),
  DocumentIssuanceCounterModel = getDocumentIssuanceCounterModel(),
  loadSourceRecordFn = defaultSourceLoader,
  nextCounterFn,
} = {}) => {
  const getNextCounter =
    nextCounterFn ||
    ((instituteId, scopeKey) =>
      defaultNextCounter(DocumentIssuanceCounterModel, instituteId, scopeKey));

  const requireValidContext = (instituteId, documentType, sourceRecordId) => {
    if (!validId(instituteId)) {
      throw createHttpError(400, "Valid instituteId is required.");
    }
    if (!ISSUANCE_DOCUMENT_TYPES.includes(documentType)) {
      throw createHttpError(400, `Unsupported documentType: ${documentType}`);
    }
    if (!validId(sourceRecordId)) {
      throw createHttpError(400, "Valid sourceRecordId is required.");
    }

    return ISSUANCE_DOCUMENT_TYPE_TO_SOURCE_MODEL[documentType];
  };

  const validateParentReference = async ({
    instituteId,
    documentType,
    sourceRecordId,
    referenceId,
    label,
  }) => {
    if (!referenceId) return null;

    if (!validId(referenceId)) {
      throw createHttpError(400, `Invalid ${label} ID.`);
    }

    const parent = await DocumentIssuanceModel.findOne({
      _id: referenceId,
      instituteId,
    })
      .select("_id documentType sourceRecordId status")
      .lean();

    if (!parent) {
      throw createHttpError(
        404,
        `${label} issuance record not found for this institute.`
      );
    }

    if (
      parent.documentType !== documentType ||
      String(parent.sourceRecordId) !== String(sourceRecordId)
    ) {
      throw createHttpError(
        409,
        `${label} must reference an issuance of the same document type and source record.`
      );
    }

    if (parent.status === "Pending" || parent.status === "Failed") {
      throw createHttpError(
        409,
        `${label} cannot reference a Pending or Failed issuance.`
      );
    }

    return parent._id;
  };

  const formatIssuanceNumber = (documentType, seq, now = new Date()) => {
    const typeCode = ISSUANCE_TYPE_CODE_MAP[documentType] || "DOC";
    const year = now.getUTCFullYear();
    return `ISS-${typeCode}-${year}-${String(seq).padStart(6, "0")}`;
  };

  const createPendingIssuance = async ({
    instituteId,
    documentType,
    sourceRecordId,
    issuedBy = null,
    idempotencyKey = "",
    reissueOf = null,
    supersedesIssuanceId = null,
    designSnapshot = {},
    sourceSnapshot = {},
    originalFileName = "",
    storageProvider = "none",
  } = {}) => {
    const sourceModel = requireValidContext(
      instituteId,
      documentType,
      sourceRecordId
    );

    const normalizedKey =
      typeof idempotencyKey === "string" && idempotencyKey.trim()
        ? idempotencyKey.trim().slice(0, 160)
        : undefined;

    if (normalizedKey) {
      const existing = await DocumentIssuanceModel.findOne({
        instituteId,
        idempotencyKey: normalizedKey,
      }).lean();

      if (existing) {
        if (
          existing.documentType !== documentType ||
          String(existing.sourceRecordId) !== String(sourceRecordId)
        ) {
          throw createHttpError(
            409,
            "Idempotency key is already associated with a different document or source record."
          );
        }

        return {
          issuance: serializeIssuanceDto(existing),
          created: false,
          idempotentReplay: true,
        };
      }
    }

    const loadedSource = await loadSourceRecordFn({
      instituteId,
      documentType,
      sourceRecordId,
    });

    const validatedReissueOf = await validateParentReference({
      instituteId,
      documentType,
      sourceRecordId,
      referenceId: reissueOf,
      label: "reissueOf",
    });

    const validatedSupersedesId = await validateParentReference({
      instituteId,
      documentType,
      sourceRecordId,
      referenceId: supersedesIssuanceId,
      label: "supersedesIssuanceId",
    });

    const now = new Date();
    const year = now.getUTCFullYear();
    const [issuanceSequence, globalTypeSeq] = await Promise.all([
      getNextCounter(
        instituteId,
        `source:${documentType}:${String(sourceRecordId)}`
      ),
      getNextCounter(
        instituteId,
        `number:${ISSUANCE_TYPE_CODE_MAP[documentType] || documentType}:${year}`
      ),
    ]);

    const issuanceNumber = formatIssuanceNumber(
      documentType,
      globalTypeSeq,
      now
    );

    const payload = {
      instituteId,
      documentType,
      sourceModel,
      sourceRecordId,
      sourceDocumentNumber: normalizeTrimmedString(
        loadedSource?.sourceDocumentNumber || "",
        120
      ),
      issuanceNumber,
      issuanceSequence,
      idempotencyKey: normalizedKey,
      status: "Pending",
      issuedBy: validId(issuedBy) ? issuedBy : null,
      reissueOf: validatedReissueOf,
      supersedesIssuanceId: validatedSupersedesId,
      designSnapshot: normalizeDesignSnapshot(designSnapshot),
      sourceSnapshot: normalizeSourceSnapshot(
        sourceSnapshot,
        loadedSource?.sourceSnapshot || {}
      ),
      artifact: {
        storageProvider: storageProvider || "none",
        storageStatus: "NotStored",
        mimeType: "application/pdf",
        originalFileName: normalizeTrimmedString(originalFileName, 255),
      },
    };

    try {
      const created = await DocumentIssuanceModel.create(payload);

      return {
        issuance: serializeIssuanceDto(created.toObject()),
        created: true,
        idempotentReplay: false,
      };
    } catch (error) {
      if (error?.code === 11000 && normalizedKey) {
        const winner = await DocumentIssuanceModel.findOne({
          instituteId,
          idempotencyKey: normalizedKey,
        }).lean();

        if (winner) {
          if (
            winner.documentType !== documentType ||
            String(winner.sourceRecordId) !== String(sourceRecordId)
          ) {
            throw createHttpError(
              409,
              "Idempotency key is already associated with a different document or source record."
            );
          }

          return {
            issuance: serializeIssuanceDto(winner),
            created: false,
            idempotentReplay: true,
          };
        }
      }

      throw error;
    }
  };

  const markIssuanceIssued = async ({
    instituteId,
    issuanceId,
    issuedAt = new Date(),
    issuedBy = null,
    artifact = {},
    designSnapshot = null,
    sourceSnapshot = null,
  } = {}) => {
    if (!validId(instituteId) || !validId(issuanceId)) {
      throw createHttpError(400, "Valid instituteId and issuanceId are required.");
    }

    const checksum = normalizeTrimmedString(
      artifact?.sha256Checksum || "",
      64
    ).toLowerCase();
    const fileSizeBytes = Number(artifact?.fileSizeBytes);

    if (!/^[a-f0-9]{64}$/.test(checksum)) {
      throw createHttpError(
        400,
        "A valid 64-character SHA-256 checksum is required to mark an issuance as Issued."
      );
    }

    if (!Number.isFinite(fileSizeBytes) || fileSizeBytes <= 0) {
      throw createHttpError(
        400,
        "A positive PDF file size in bytes is required to mark an issuance as Issued."
      );
    }

    const storageStatus = artifact?.storageStatus || "Stored";
    const storageProvider = artifact?.storageProvider || "mongodb_binary";
    const storageKey = normalizeTrimmedString(artifact?.storageKey || "", 500);

    if (storageStatus === "Stored" && !storageKey) {
      throw createHttpError(
        400,
        "Private storageKey is required when artifact storageStatus is Stored."
      );
    }

    const setFields = {
      status: "Issued",
      issuedAt: issuedAt instanceof Date ? issuedAt : new Date(issuedAt),
      artifact: {
        storageProvider,
        storageKey,
        mimeType: normalizeTrimmedString(
          artifact?.mimeType || "application/pdf",
          100
        ),
        fileSizeBytes: Math.round(fileSizeBytes),
        sha256Checksum: checksum,
        originalFileName: normalizeTrimmedString(
          artifact?.originalFileName || "",
          255
        ),
        generatedAt:
          artifact?.generatedAt instanceof Date
            ? artifact.generatedAt
            : new Date(),
        storageStatus,
      },
    };

    if (validId(issuedBy)) {
      setFields.issuedBy = issuedBy;
    }

    if (designSnapshot && typeof designSnapshot === "object") {
      setFields.designSnapshot = normalizeDesignSnapshot(designSnapshot);
    }

    if (sourceSnapshot && typeof sourceSnapshot === "object") {
      setFields.sourceSnapshot = normalizeSourceSnapshot(sourceSnapshot);
    }

    const updated = await DocumentIssuanceModel.findOneAndUpdate(
      {
        _id: issuanceId,
        instituteId,
        status: "Pending",
      },
      { $set: setFields },
      {
        new: true,
        runValidators: true,
      }
    ).lean();

    if (!updated) {
      const existing = await DocumentIssuanceModel.findOne({
        _id: issuanceId,
        instituteId,
      })
        .select("_id status")
        .lean();

      if (!existing) {
        throw createHttpError(
          404,
          "Document issuance record not found for this institute."
        );
      }

      validateIssuanceTransition(existing.status, "Issued");
    }

    if (updated.supersedesIssuanceId) {
      await DocumentIssuanceModel.findOneAndUpdate(
        {
          _id: updated.supersedesIssuanceId,
          instituteId,
          documentType: updated.documentType,
          sourceRecordId: updated.sourceRecordId,
          status: "Issued",
        },
        {
          $set: {
            status: "Superseded",
            supersededAt: new Date(),
            supersededBy: updated.issuedBy || null,
            supersededByIssuanceId: updated._id,
            supersededReason: `Superseded by ${updated.issuanceNumber}.`,
          },
        }
      );
    }

    return serializeIssuanceDto(updated);
  };

  const markIssuanceFailed = async ({
    instituteId,
    issuanceId,
    failureReason = "Document generation failed.",
    storageStatus = "Failed",
  } = {}) => {
    if (!validId(instituteId) || !validId(issuanceId)) {
      throw createHttpError(400, "Valid instituteId and issuanceId are required.");
    }

    const reason = normalizeTrimmedString(
      failureReason || "Document generation failed.",
      1000
    );

    const updated = await DocumentIssuanceModel.findOneAndUpdate(
      {
        _id: issuanceId,
        instituteId,
        status: "Pending",
      },
      {
        $set: {
          status: "Failed",
          failedAt: new Date(),
          failureReason: reason,
          "artifact.storageStatus": storageStatus || "Failed",
        },
      },
      {
        new: true,
        runValidators: true,
      }
    ).lean();

    if (!updated) {
      const existing = await DocumentIssuanceModel.findOne({
        _id: issuanceId,
        instituteId,
      })
        .select("_id status")
        .lean();

      if (!existing) {
        throw createHttpError(
          404,
          "Document issuance record not found for this institute."
        );
      }

      validateIssuanceTransition(existing.status, "Failed");
    }

    await getDocumentVerificationModel().findOneAndUpdate(
      {
        instituteId,
        issuanceId,
      },
      {
        $set: {
          status: "Revoked",
          revokedAt: new Date(),
          revocationReason: reason,
        },
      }
    );

    return serializeIssuanceDto(updated);
  };

  const revokeIssuance = async ({
    instituteId,
    issuanceId,
    revokedBy = null,
    reason = "",
  } = {}) => {
    if (!validId(instituteId) || !validId(issuanceId)) {
      throw createHttpError(400, "Valid instituteId and issuanceId are required.");
    }

    const normalizedReason = normalizeTrimmedString(reason, 500);
    if (normalizedReason.length < 3) {
      throw createHttpError(
        400,
        "A revocation reason of at least 3 characters is required."
      );
    }

    const updated = await DocumentIssuanceModel.findOneAndUpdate(
      {
        _id: issuanceId,
        instituteId,
        status: "Issued",
      },
      {
        $set: {
          status: "Revoked",
          revokedAt: new Date(),
          revokedBy: validId(revokedBy) ? revokedBy : null,
          revocationReason: normalizedReason,
        },
      },
      {
        new: true,
        runValidators: true,
      }
    ).lean();

    if (!updated) {
      const existing = await DocumentIssuanceModel.findOne({
        _id: issuanceId,
        instituteId,
      })
        .select("_id status")
        .lean();

      if (!existing) {
        throw createHttpError(
          404,
          "Document issuance record not found for this institute."
        );
      }

      validateIssuanceTransition(existing.status, "Revoked");
    }

    await getDocumentVerificationModel().findOneAndUpdate(
      {
        instituteId,
        issuanceId,
      },
      {
        $set: {
          status: "Revoked",
          revokedAt: new Date(),
          revokedBy: validId(revokedBy) ? revokedBy : null,
          revocationReason: normalizedReason,
        },
      }
    );

    return serializeIssuanceDto(updated);
  };

  const supersedeIssuance = async ({
    instituteId,
    issuanceId,
    supersededByIssuanceId,
    supersededBy = null,
    reason = "",
  } = {}) => {
    if (
      !validId(instituteId) ||
      !validId(issuanceId) ||
      !validId(supersededByIssuanceId)
    ) {
      throw createHttpError(
        400,
        "Valid instituteId, issuanceId, and supersededByIssuanceId are required."
      );
    }

    if (String(issuanceId) === String(supersededByIssuanceId)) {
      throw createHttpError(400, "An issuance cannot supersede itself.");
    }

    const [current, replacement] = await Promise.all([
      DocumentIssuanceModel.findOne({
        _id: issuanceId,
        instituteId,
      })
        .select("_id documentType sourceRecordId status")
        .lean(),
      DocumentIssuanceModel.findOne({
        _id: supersededByIssuanceId,
        instituteId,
      })
        .select("_id issuanceNumber documentType sourceRecordId status")
        .lean(),
    ]);

    if (!current) {
      throw createHttpError(
        404,
        "Target issuance record not found for this institute."
      );
    }

    validateIssuanceTransition(current.status, "Superseded");

    if (!replacement) {
      throw createHttpError(
        404,
        "Replacement issuance record not found for this institute."
      );
    }

    if (
      replacement.documentType !== current.documentType ||
      String(replacement.sourceRecordId) !== String(current.sourceRecordId)
    ) {
      throw createHttpError(
        409,
        "Replacement issuance must belong to the same document type and source record."
      );
    }

    if (replacement.status !== "Issued") {
      throw createHttpError(
        409,
        "Only an Issued replacement can supersede an existing issuance."
      );
    }

    const updated = await DocumentIssuanceModel.findOneAndUpdate(
      {
        _id: issuanceId,
        instituteId,
        status: "Issued",
      },
      {
        $set: {
          status: "Superseded",
          supersededAt: new Date(),
          supersededBy: validId(supersededBy) ? supersededBy : null,
          supersededByIssuanceId: replacement._id,
          supersededReason: normalizeTrimmedString(
            reason || `Superseded by ${replacement.issuanceNumber}.`,
            500
          ),
        },
      },
      {
        new: true,
        runValidators: true,
      }
    ).lean();

    if (!updated) {
      throw createHttpError(
        409,
        "Issuance state changed before supersede completed."
      );
    }

    return serializeIssuanceDto(updated);
  };

  const getIssuanceById = async ({ instituteId, issuanceId } = {}) => {
    if (!validId(instituteId)) {
      throw createHttpError(400, "Valid instituteId is required.");
    }
    if (!validId(issuanceId)) {
      throw createHttpError(400, "Invalid document issuance ID.");
    }

    const record = await DocumentIssuanceModel.findOne({
      _id: issuanceId,
      instituteId,
    }).lean();

    if (!record) {
      throw createHttpError(404, "Document issuance not found.");
    }

    return serializeIssuanceDto(record);
  };

  const listIssuanceHistory = async ({
    instituteId,
    documentType,
    status,
    sourceRecordId,
    search = "",
    page = 1,
    limit = 20,
  } = {}) => {
    if (!validId(instituteId)) {
      throw createHttpError(400, "Valid instituteId is required.");
    }

    const pageNumber = Math.max(Number.parseInt(page, 10) || 1, 1);
    const limitNumber = Math.min(
      Math.max(Number.parseInt(limit, 10) || 20, 1),
      100
    );

    const filter = { instituteId };

    if (documentType) {
      if (!ISSUANCE_DOCUMENT_TYPES.includes(documentType)) {
        throw createHttpError(400, "Invalid documentType filter.");
      }
      filter.documentType = documentType;
    }

    if (status) {
      if (!ISSUANCE_STATUSES.includes(status)) {
        throw createHttpError(400, "Invalid status filter.");
      }
      filter.status = status;
    }

    if (sourceRecordId) {
      if (!validId(sourceRecordId)) {
        throw createHttpError(400, "Invalid sourceRecordId filter.");
      }
      filter.sourceRecordId = sourceRecordId;
    }

    const searchValue = String(search || "").trim();
    if (searchValue) {
      const regex = new RegExp(escapeRegex(searchValue), "i");
      filter.$or = [
        { issuanceNumber: regex },
        { sourceDocumentNumber: regex },
        { "sourceSnapshot.recipientName": regex },
        { "sourceSnapshot.recipientCode": regex },
      ];
    }

    const [items, total] = await Promise.all([
      DocumentIssuanceModel.find(filter)
        .sort({ issuedAt: -1, issuanceSequence: -1, createdAt: -1, _id: -1 })
        .skip((pageNumber - 1) * limitNumber)
        .limit(limitNumber)
        .lean(),
      DocumentIssuanceModel.countDocuments(filter),
    ]);

    return {
      issuances: items.map(serializeIssuanceDto),
      pagination: {
        page: pageNumber,
        limit: limitNumber,
        total,
        totalPages: Math.max(Math.ceil(total / limitNumber), 1),
      },
    };
  };

  return {
    validateIssuanceTransition,
    serializeIssuanceDto,
    createPendingIssuance,
    markIssuanceIssued,
    markIssuanceFailed,
    revokeIssuance,
    supersedeIssuance,
    getIssuanceById,
    listIssuanceHistory,
  };
};

const defaultService = createDocumentIssuanceService();

export const createPendingIssuance = (args) =>
  defaultService.createPendingIssuance(args);
export const markIssuanceIssued = (args) =>
  defaultService.markIssuanceIssued(args);
export const markIssuanceFailed = (args) =>
  defaultService.markIssuanceFailed(args);
export const revokeIssuance = (args) => defaultService.revokeIssuance(args);
export const supersedeIssuance = (args) =>
  defaultService.supersedeIssuance(args);
export const getIssuanceById = (args) => defaultService.getIssuanceById(args);
export const listIssuanceHistory = (args) =>
  defaultService.listIssuanceHistory(args);

export default defaultService;
