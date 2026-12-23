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

const PDF_SIGNATURE_BYTES = Object.freeze([0x25, 0x50, 0x44, 0x46, 0x2d]); // "%PDF-"
const MIN_PDF_HEADER_SIZE = 8; // e.g. "%PDF-1.4"

/**
 * Verifies that a response Blob is a non-empty PDF by inspecting only its
 * first 5 bytes for the "%PDF-" signature without reading the full file.
 * Empty MIME type is accepted only when the binary header matches "%PDF-".
 */
export const isValidPdfBlob = async (blob) => {
  if (typeof Blob === "undefined" || !(blob instanceof Blob)) {
    return false;
  }

  if (blob.size < MIN_PDF_HEADER_SIZE) {
    return false;
  }

  const mime = String(blob.type || "").trim().toLowerCase();
  if (
    mime.includes("application/json") ||
    mime.includes("text/html") ||
    mime.includes("text/plain")
  ) {
    return false;
  }

  if (
    mime &&
    !mime.startsWith("application/pdf") &&
    !mime.startsWith("application/octet-stream")
  ) {
    return false;
  }

  try {
    const headerBuffer = await blob.slice(0, 5).arrayBuffer();
    const headerBytes = new Uint8Array(headerBuffer);
    if (headerBytes.length < PDF_SIGNATURE_BYTES.length) {
      return false;
    }

    return PDF_SIGNATURE_BYTES.every(
      (expectedByte, index) => headerBytes[index] === expectedByte
    );
  } catch {
    return false;
  }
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
