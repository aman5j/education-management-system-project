export const OFFICIAL_DOCUMENT_TYPES = Object.freeze([
  "certificate",
  "studentIdCard",
  "paymentReceipt",
  "admissionForm",
  "hallTicket",
]);

export const OFFICIAL_DOCUMENT_TYPE_OPTIONS = Object.freeze([
  { value: "", label: "All Document Types" },
  { value: "certificate", label: "Certificate" },
  { value: "studentIdCard", label: "Student ID Card" },
  { value: "paymentReceipt", label: "Payment Receipt" },
  { value: "admissionForm", label: "Admission Form" },
  { value: "hallTicket", label: "Hall Ticket" },
]);

export const OFFICIAL_DOCUMENT_STATUS_OPTIONS = Object.freeze([
  { value: "", label: "All Eligible Statuses" },
  { value: "Issued", label: "Issued" },
  { value: "Superseded", label: "Superseded" },
  { value: "Revoked", label: "Revoked" },
]);

const DOCUMENT_TYPE_LABELS = Object.freeze({
  certificate: "Certificate",
  studentIdCard: "Student ID Card",
  paymentReceipt: "Payment Receipt",
  admissionForm: "Admission Form",
  hallTicket: "Hall Ticket",
});

const STATUS_META = Object.freeze({
  Issued: { label: "Issued", tone: "issued" },
  Superseded: { label: "Superseded", tone: "superseded" },
  Revoked: { label: "Revoked", tone: "revoked" },
});

export const getOfficialDocumentTypeLabel = (documentType) =>
  DOCUMENT_TYPE_LABELS[documentType] || "Official Document";

export const getOfficialStatusMeta = (status) =>
  STATUS_META[status] || {
    label: status ? String(status) : "Unknown",
    tone: "neutral",
  };

/**
 * Builds query params for GET /api/student-portal/documents/official.
 * Defaults includeHistory to "false" and never forwards studentId/instituteId.
 */
export const buildOfficialDocumentQueryParams = (filters = {}) => {
  const params = {
    includeHistory: filters.includeHistory ? "true" : "false",
  };

  const documentType = String(filters.documentType || "").trim();
  if (documentType && OFFICIAL_DOCUMENT_TYPES.includes(documentType)) {
    params.documentType = documentType;
  }

  const status = String(filters.status || "").trim();
  if (["Issued", "Superseded", "Revoked"].includes(status)) {
    params.status = status;
  }

  return params;
};

export const formatDocumentDate = (value, fallbackLabel = "") => {
  if (value) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
      return date.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
    }
  }

  return fallbackLabel || "—";
};

export const formatDocumentSize = (bytes) => {
  const size = Number(bytes);
  if (!Number.isFinite(size) || size <= 0) {
    return "";
  }

  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} KB`;
  }

  return `${(size / (1024 * 1024)).toFixed(2)} MB`;
};

export const sanitizeDownloadFileName = (
  fileName,
  fallback = "official-document.pdf"
) => {
  const safeFallback =
    String(fallback || "official-document.pdf")
      .replace(/[\r\n"\\/]+/g, "_")
      .trim() || "official-document.pdf";

  const raw = String(fileName || "")
    .replace(/[\r\n"\\/]+/g, "_")
    .replace(/^\.+/, "")
    .trim();

  const chosen = (raw || safeFallback).slice(0, 150);
  if (!chosen) return "official-document.pdf";

  return chosen.toLowerCase().endsWith(".pdf") ? chosen : `${chosen}.pdf`;
};

/**
 * Checks that a blob response is a non-empty PDF (not an error JSON blob).
 */
export const isValidPdfBlob = (blob) => {
  if (typeof Blob === "undefined" || !(blob instanceof Blob)) {
    return false;
  }

  if (blob.size <= 0) {
    return false;
  }

  const mime = String(blob.type || "").toLowerCase();
  if (mime.includes("application/json") || mime.includes("text/html")) {
    return false;
  }

  return true;
};

export const getOfficialDocumentDownloadName = (doc) => {
  if (doc?.fileName) {
    return sanitizeDownloadFileName(doc.fileName);
  }

  const fallbackBase = doc?.issuanceNumber || doc?.documentNumber || "official-document";
  return sanitizeDownloadFileName(`${fallbackBase}.pdf`);
};

export const getOfficialDocumentId = (doc) =>
  String(doc?.id || doc?._id || "");
