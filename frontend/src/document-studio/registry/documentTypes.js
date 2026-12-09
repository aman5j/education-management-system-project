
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
    fields: [
      "student.name",
      "student.rollNo",
      "student.photo",
      "student.signature",
      "course.name",
      "course.duration",
      "certificate.number",
      "certificate.issueDate",
      "certificate.qr",
      "certificate.verificationCode",
      "certificate.verificationUrl",
      "result.totalMarks",
      "result.obtainedMarks",
      "result.percentage",
      "result.grade",
      "result.status",
      "institute.name",
      "institute.legalName",
      "institute.address",
      "institute.city",
      "institute.state",
      "institute.postalCode",
      "institute.country",
      "institute.logo",
      "institute.controllerSignature",
      "institute.ownerSignature",
      "institute.controllerName",
      "institute.controllerDesignation",
      "institute.ownerName",
    ],
  },
  {
    id: "paymentReceipt",
    label: "Payment Receipt",
    description: "Payment receipt layout.",
    category: "finance",
    status: "planned",
    integration: "payment-module-audit-required",
    page: {
      width: 794,
      height: 1123,
      unit: "px",
    },
    fields: [],
  },
  {
    id: "admissionForm",
    label: "Admission Form",
    description: "Student admission form layout.",
    category: "admission",
    status: "planned",
    integration: "admission-module-audit-required",
    page: {
      width: 794,
      height: 1123,
      unit: "px",
    },
    fields: [],
  },
  {
    id: "studentIdCard",
    label: "Student ID Card",
    description: "Student identity card layout.",
    category: "student",
    status: "planned",
    integration: "student-module-audit-required",
    page: {
      width: 321,
      height: 510,
      unit: "px",
    },
    fields: [],
  },
  {
    id: "hallTicket",
    label: "Hall Ticket",
    description: "Examination hall ticket layout.",
    category: "examination",
    status: "planned",
    integration: "hall-ticket-module-audit-required",
    page: {
      width: 794,
      height: 1123,
      unit: "px",
    },
    fields: [],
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
