import mongoose from "mongoose";

import Student from "../models/Student.js";
import Certificate from "../models/Certificate.js";
import Payment from "../models/Payment.js";
import StudentAdmission from "../models/StudentAdmission.js";
import HallTicket from "../models/HallTicket.js";
import {
  ISSUANCE_DOCUMENT_TYPES,
  ISSUANCE_DOCUMENT_TYPE_TO_SOURCE_MODEL,
  getDocumentIssuanceModel,
} from "../models/DocumentIssuance.js";
import { getDocumentIssuanceArtifactModel } from "../models/DocumentIssuanceArtifact.js";
import { getDocumentIssuancePdf } from "./documentIssuanceArtifactStorage.service.js";
import { IssuanceServiceError } from "./documentIssuance.service.js";

export const STUDENT_VISIBLE_ISSUANCE_STATUSES = Object.freeze([
  "Issued",
  "Superseded",
  "Revoked",
]);

const OFFICIAL_SOURCE_MODEL_MAP = Object.freeze({
  certificate: Object.freeze({
    sourceModel: "Certificate",
    Model: Certificate,
    requireShared: true,
  }),
  paymentReceipt: Object.freeze({
    sourceModel: "Payment",
    Model: Payment,
    requireShared: false,
  }),
  admissionForm: Object.freeze({
    sourceModel: "StudentAdmission",
    Model: StudentAdmission,
    requireShared: false,
  }),
  studentIdCard: Object.freeze({
    sourceModel: "StudentAdmission",
    Model: StudentAdmission,
    requireShared: false,
  }),
  hallTicket: Object.freeze({
    sourceModel: "HallTicket",
    Model: HallTicket,
    requireShared: false,
  }),
});

const STUDENT_ISSUANCE_SELECT = [
  "_id",
  "documentType",
  "sourceModel",
  "sourceRecordId",
  "sourceDocumentNumber",
  "issuanceNumber",
  "issuanceSequence",
  "status",
  "issuedAt",
  "revokedAt",
  "revocationReason",
  "supersededAt",
  "supersededReason",
  "supersededByIssuanceId",
  "sourceSnapshot.recipientName",
  "sourceSnapshot.recipientCode",
  "sourceSnapshot.documentNumber",
  "sourceSnapshot.courseTitle",
  "sourceSnapshot.instituteName",
  "sourceSnapshot.issuedDateLabel",
  "artifact.fileSizeBytes",
  "artifact.storageStatus",
].join(" ");

const createError = (statusCode, message) =>
  new IssuanceServiceError(statusCode, message);

const isValidSourceMapping = (documentType, sourceModel) => {
  if (!ISSUANCE_DOCUMENT_TYPES.includes(documentType)) return false;

  const mapping = OFFICIAL_SOURCE_MODEL_MAP[documentType];
  if (!mapping) return false;

  const canonicalModel = ISSUANCE_DOCUMENT_TYPE_TO_SOURCE_MODEL[documentType];
  if (mapping.sourceModel !== canonicalModel) return false;

  return sourceModel ? mapping.sourceModel === sourceModel : true;
};

export const buildStudentPdfFileName = (issuanceNumber) => {
  const safeBase =
    String(issuanceNumber || "official-document")
      .replace(/[^a-zA-Z0-9._-]+/g, "_")
      .replace(/^[_.-]+|[_.-]+$/g, "")
      .slice(0, 120) || "official-document";

  return safeBase.toLowerCase().endsWith(".pdf")
    ? safeBase
    : `${safeBase}.pdf`;
};

const parseIncludeHistory = (value) => {
  if (value === undefined || value === null || value === "") {
    return false;
  }

  if (typeof value === "boolean") {
    return value;
  }

  const normalized = String(value).trim().toLowerCase();
  if (normalized === "true") return true;
  if (normalized === "false") return false;

  throw createError(
    400,
    "Invalid includeHistory filter. Use 'true' or 'false'."
  );
};

export const validateOfficialDocumentFilters = ({
  documentType,
  status,
  includeHistory,
} = {}) => {
  const normalizedType =
    documentType === undefined || documentType === null
      ? ""
      : String(documentType).trim();

  if (
    normalizedType &&
    !Object.prototype.hasOwnProperty.call(
      OFFICIAL_SOURCE_MODEL_MAP,
      normalizedType
    )
  ) {
    throw createError(
      400,
      `Invalid documentType filter. Allowed values: ${ISSUANCE_DOCUMENT_TYPES.join(", ")}.`
    );
  }

  const normalizedStatus =
    status === undefined || status === null ? "" : String(status).trim();

  if (
    normalizedStatus &&
    !STUDENT_VISIBLE_ISSUANCE_STATUSES.includes(normalizedStatus)
  ) {
    throw createError(
      400,
      `Invalid status filter. Allowed values: ${STUDENT_VISIBLE_ISSUANCE_STATUSES.join(", ")}.`
    );
  }

  const parsedIncludeHistory = parseIncludeHistory(includeHistory);

  return {
    documentType: normalizedType || null,
    status: normalizedStatus || null,
    includeHistory: parsedIncludeHistory,
  };
};

export const serializeStudentOfficialDocumentDto = (
  issuance,
  { hasPdf = true } = {}
) => {
  const snapshot =
    issuance?.sourceSnapshot && typeof issuance.sourceSnapshot === "object"
      ? issuance.sourceSnapshot
      : {};
  const pdfAvailable = Boolean(hasPdf);
  const fileSizeRaw = Number(issuance?.artifact?.fileSizeBytes);
  const fileSizeBytes =
    Number.isFinite(fileSizeRaw) && fileSizeRaw > 0 ? fileSizeRaw : null;

  return {
    id: String(issuance._id),
    issuanceNumber: issuance.issuanceNumber || "",
    documentType: issuance.documentType,
    status: issuance.status,
    issuedAt: issuance.issuedAt || null,
    issuedDateLabel: snapshot.issuedDateLabel || "",
    documentNumber:
      issuance.sourceDocumentNumber || snapshot.documentNumber || "",
    recipientName: snapshot.recipientName || "",
    recipientCode: snapshot.recipientCode || "",
    courseTitle: snapshot.courseTitle || "",
    instituteName: snapshot.instituteName || "",
    fileName: buildStudentPdfFileName(issuance.issuanceNumber),
    fileSizeBytes,
    mimeType: "application/pdf",
    hasPdf: pdfAvailable,
    canPreview: pdfAvailable,
    canDownload: pdfAvailable,
    supersededAt:
      issuance.status === "Superseded" ? issuance.supersededAt || null : null,
    supersededReason:
      issuance.status === "Superseded" ? issuance.supersededReason || "" : "",
    supersededByIssuanceId:
      issuance.status === "Superseded" && issuance.supersededByIssuanceId
        ? String(issuance.supersededByIssuanceId)
        : null,
    revokedAt:
      issuance.status === "Revoked" ? issuance.revokedAt || null : null,
    revocationReason:
      issuance.status === "Revoked" ? issuance.revocationReason || "" : "",
  };
};

/**
 * Resolves and verifies the authenticated student and institute strictly from
 * trusted request context (never from query/body/params/headers).
 */
export const resolveAuthenticatedStudentContext = async ({
  user,
  institute,
  StudentModel = Student,
} = {}) => {
  if (user?.role !== "student") {
    throw createError(403, "Student portal access only.");
  }

  const instituteId = institute?.instituteId;
  if (!instituteId || !mongoose.isValidObjectId(instituteId)) {
    throw createError(403, "Institute context is missing or invalid.");
  }

  const studentId = user?.studentRecord;
  if (!studentId || !mongoose.isValidObjectId(studentId)) {
    throw createError(
      409,
      "Your login is not linked to a valid student record."
    );
  }

  const student = await StudentModel.findOne({
    _id: studentId,
    instituteId,
  })
    .select("_id")
    .lean();

  if (!student) {
    throw createError(
      409,
      "Your login is not linked to a valid student record."
    );
  }

  return {
    instituteId: instituteId,
    studentId: student._id,
  };
};

const fetchOwnedSourceIdsByType = async ({
  instituteId,
  studentId,
  requestedDocumentTypes,
}) => {
  const needsCertificate = requestedDocumentTypes.includes("certificate");
  const needsPayment = requestedDocumentTypes.includes("paymentReceipt");
  const needsAdmission =
    requestedDocumentTypes.includes("admissionForm") ||
    requestedDocumentTypes.includes("studentIdCard");
  const needsHallTicket = requestedDocumentTypes.includes("hallTicket");

  const [certificates, payments, admissions, hallTickets] = await Promise.all([
    needsCertificate
      ? Certificate.find({
          student_id: studentId,
          instituteId,
          status: "Shared",
        })
          .select("_id")
          .lean()
      : [],
    needsPayment
      ? Payment.find({
          student_id: studentId,
          instituteId,
        })
          .select("_id")
          .lean()
      : [],
    needsAdmission
      ? StudentAdmission.find({
          student_id: studentId,
          instituteId,
        })
          .select("_id")
          .lean()
      : [],
    needsHallTicket
      ? HallTicket.find({
          student_id: studentId,
          instituteId,
        })
          .select("_id")
          .lean()
      : [],
  ]);

  const toIds = (rows) => rows.map((row) => row._id);

  return {
    certificate: toIds(certificates),
    paymentReceipt: toIds(payments),
    admissionForm: toIds(admissions),
    studentIdCard: toIds(admissions),
    hallTicket: toIds(hallTickets),
  };
};

const verifySourceOwnership = async ({
  instituteId,
  studentId,
  documentType,
  sourceModel,
  sourceRecordId,
}) => {
  if (!isValidSourceMapping(documentType, sourceModel)) {
    return false;
  }

  if (!sourceRecordId || !mongoose.isValidObjectId(sourceRecordId)) {
    return false;
  }

  const mapping = OFFICIAL_SOURCE_MODEL_MAP[documentType];
  const filter = {
    _id: sourceRecordId,
    student_id: studentId,
    instituteId,
  };

  if (mapping.requireShared) {
    filter.status = "Shared";
  }

  const exists = await mapping.Model.exists(filter);
  return Boolean(exists);
};

const resolveOwnedIssuanceRecord = async ({
  instituteId,
  studentId,
  issuanceId,
  DocumentIssuanceModel = getDocumentIssuanceModel(),
}) => {
  if (!issuanceId || !mongoose.isValidObjectId(issuanceId)) {
    throw createError(404, "Document not found.");
  }

  const issuance = await DocumentIssuanceModel.findOne({
    _id: issuanceId,
    instituteId,
    status: { $in: STUDENT_VISIBLE_ISSUANCE_STATUSES },
    "artifact.storageStatus": "Stored",
  })
    .select(STUDENT_ISSUANCE_SELECT)
    .lean();

  if (!issuance) {
    throw createError(404, "Document not found.");
  }

  const isOwned = await verifySourceOwnership({
    instituteId,
    studentId,
    documentType: issuance.documentType,
    sourceModel: issuance.sourceModel,
    sourceRecordId: issuance.sourceRecordId,
  });

  if (!isOwned) {
    throw createError(404, "Document not found.");
  }

  return issuance;
};

export const listStudentOfficialDocuments = async ({
  instituteId,
  studentId,
  documentType,
  status,
  includeHistory,
  DocumentIssuanceModel = getDocumentIssuanceModel(),
  DocumentIssuanceArtifactModel = getDocumentIssuanceArtifactModel(),
} = {}) => {
  const filters = validateOfficialDocumentFilters({
    documentType,
    status,
    includeHistory,
  });

  const targetTypes = filters.documentType
    ? [filters.documentType]
    : [...ISSUANCE_DOCUMENT_TYPES];

  const ownedIdsByType = await fetchOwnedSourceIdsByType({
    instituteId,
    studentId,
    requestedDocumentTypes: targetTypes,
  });

  const orClauses = [];
  for (const type of targetTypes) {
    const ids = ownedIdsByType[type] || [];
    if (ids.length === 0) continue;

    const mapping = OFFICIAL_SOURCE_MODEL_MAP[type];
    orClauses.push({
      documentType: type,
      sourceModel: mapping.sourceModel,
      sourceRecordId: { $in: ids },
    });
  }

  if (orClauses.length === 0) {
    return {
      totalDocuments: 0,
      documents: [],
    };
  }

  const query = {
    instituteId,
    "artifact.storageStatus": "Stored",
    $or: orClauses,
  };

  if (filters.status) {
    query.status = filters.status;
    if (filters.status === "Issued") {
      query.$and = [
        {
          $or: [
            { supersededByIssuanceId: null },
            { supersededByIssuanceId: { $exists: false } },
          ],
        },
      ];
    }
  } else if (filters.includeHistory) {
    query.status = { $in: STUDENT_VISIBLE_ISSUANCE_STATUSES };
  } else {
    query.status = "Issued";
    query.$and = [
      {
        $or: [
          { supersededByIssuanceId: null },
          { supersededByIssuanceId: { $exists: false } },
        ],
      },
    ];
  }

  const issuances = await DocumentIssuanceModel.find(query)
    .select(STUDENT_ISSUANCE_SELECT)
    .sort({ issuedAt: -1, issuanceSequence: -1, _id: -1 })
    .lean();

  if (issuances.length === 0) {
    return {
      totalDocuments: 0,
      documents: [],
    };
  }

  // Batch-verify artifact metadata exists without loading PDF binary buffers.
  const artifacts = await DocumentIssuanceArtifactModel.find({
    instituteId,
    issuanceId: { $in: issuances.map((item) => item._id) },
    storageProvider: "mongodb_binary",
    mimeType: "application/pdf",
  })
    .select("issuanceId")
    .lean();

  const storedArtifactIds = new Set(
    artifacts.map((item) => String(item.issuanceId))
  );

  const documents = issuances
    .filter(
      (item) =>
        isValidSourceMapping(item.documentType, item.sourceModel) &&
        storedArtifactIds.has(String(item._id))
    )
    .map((item) =>
      serializeStudentOfficialDocumentDto(item, { hasPdf: true })
    );

  return {
    totalDocuments: documents.length,
    documents,
  };
};

export const getStudentOfficialDocumentById = async ({
  instituteId,
  studentId,
  issuanceId,
  DocumentIssuanceModel = getDocumentIssuanceModel(),
  DocumentIssuanceArtifactModel = getDocumentIssuanceArtifactModel(),
} = {}) => {
  const issuance = await resolveOwnedIssuanceRecord({
    instituteId,
    studentId,
    issuanceId,
    DocumentIssuanceModel,
  });

  const artifactExists = await DocumentIssuanceArtifactModel.exists({
    instituteId,
    issuanceId: issuance._id,
    storageProvider: "mongodb_binary",
    mimeType: "application/pdf",
  });

  if (!artifactExists) {
    throw createError(404, "Document not found.");
  }

  return serializeStudentOfficialDocumentDto(issuance, { hasPdf: true });
};

export const getStudentOfficialDocumentPdf = async ({
  instituteId,
  studentId,
  issuanceId,
  DocumentIssuanceModel = getDocumentIssuanceModel(),
  getDocumentIssuancePdfFn = getDocumentIssuancePdf,
} = {}) => {
  const issuance = await resolveOwnedIssuanceRecord({
    instituteId,
    studentId,
    issuanceId,
    DocumentIssuanceModel,
  });

  const pdfResult = await getDocumentIssuancePdfFn({
    instituteId,
    issuanceId: issuance._id,
  });

  return {
    buffer: pdfResult.buffer,
    fileSizeBytes: pdfResult.fileSizeBytes,
    mimeType: "application/pdf",
    fileName: buildStudentPdfFileName(issuance.issuanceNumber),
  };
};
