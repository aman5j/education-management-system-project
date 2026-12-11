import { getDocumentFields } from "./documentFieldRegistry.js";

const getFieldPaths = (documentTypeId) =>
  getDocumentFields(documentTypeId).map((field) => field.path);

const DOCUMENT_TYPES = [
  {
    id: "certificate",
    label: "Certificate",
    description: "Institute certificate designs.",
    category: "academic",
    status: "available",
    integration: "existing-certificate-module",
    page: {
      width: 1123,
      height: 794,
      unit: "px",
    },
    fields: getFieldPaths("certificate"),
  },
  {
    id: "paymentReceipt",
    label: "Payment Receipt",
    description:
      "Payment receipt layout (real-data preview available; official issuance pending).",
    category: "finance",
    status: "planned",
    integration: "payment-preview-ready-issuance-pending",
    page: {
      width: 794,
      height: 1123,
      unit: "px",
    },
    fields: getFieldPaths("paymentReceipt"),
  },
  {
    id: "admissionForm",
    label: "Admission Form",
    description:
      "Student admission form layout (real-data preview available; official issuance pending).",
    category: "admission",
    status: "planned",
    integration: "admission-preview-ready-issuance-pending",
    page: {
      width: 794,
      height: 1123,
      unit: "px",
    },
    fields: getFieldPaths("admissionForm"),
  },
  {
    id: "studentIdCard",
    label: "Student ID Card",
    description:
      "Student identity card layout (real-data preview and PDF download available; official QR issuance and public verification pending).",
    category: "student",
    status: "planned",
    integration: "student-id-card-preview-download-ready-issuance-pending",
    page: {
      width: 321,
      height: 510,
      unit: "px",
    },
    fields: getFieldPaths("studentIdCard"),
  },
  {
    id: "hallTicket",
    label: "Hall Ticket",
    description:
      "Examination hall ticket layout (real-data preview and PDF download available; official QR issuance and public verification pending).",
    category: "examination",
    status: "planned",
    integration: "hall-ticket-preview-download-ready-issuance-pending",
    page: {
      width: 794,
      height: 1123,
      unit: "px",
    },
    fields: getFieldPaths("hallTicket"),
  },
];

const cloneDocumentType = (documentType) => ({
  ...documentType,
  page: { ...documentType.page },
  fields: [...documentType.fields],
});

export const getDocumentTypes = () =>
  DOCUMENT_TYPES.map(cloneDocumentType);

export const getDocumentTypeById = (documentTypeId) => {
  const documentType = DOCUMENT_TYPES.find(
    (item) => item.id === documentTypeId
  );

  return documentType ? cloneDocumentType(documentType) : null;
};

export const getAvailableDocumentTypes = () =>
  DOCUMENT_TYPES.filter((item) => item.status === "available").map(
    cloneDocumentType
  );

export const getPlannedDocumentTypes = () =>
  DOCUMENT_TYPES.filter((item) => item.status === "planned").map(
    cloneDocumentType
  );

export const isDocumentFieldAllowed = (documentTypeId, fieldPath) => {
  if (
    typeof documentTypeId !== "string" ||
    typeof fieldPath !== "string"
  ) {
    return false;
  }

  const documentType = DOCUMENT_TYPES.find(
    (item) => item.id === documentTypeId
  );

  return Boolean(documentType?.fields.includes(fieldPath));
};

export const getDocumentPageSize = (documentTypeId) => {
  const documentType = getDocumentTypeById(documentTypeId);

  if (!documentType) {
    throw new Error(`Unknown document type: ${documentTypeId}`);
  }

  return { ...documentType.page };
};

export default DOCUMENT_TYPES;
