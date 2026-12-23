const getApiBaseUrl = () => {
  const env = typeof import.meta !== "undefined" ? import.meta.env || {} : {};
  const configured =
    env.VITE_API_URL ||
    (env.DEV ? env.VITE_API_BASE_URL || "http://localhost:5000/api" : "/api");

  return String(configured || "/api").replace(/\/+$/, "");
};

export const getDocumentVerificationEndpoint = (token) =>
  `${getApiBaseUrl()}/public/document-verification/verify/${encodeURIComponent(
    token
  )}`;

export const getCertificateRollNumberLookupEndpoint = () =>
  `${getApiBaseUrl()}/public/document-verification/lookup/certificates-by-roll-number`;

export const getDocumentNumberLookupEndpoint = () =>
  `${getApiBaseUrl()}/public/document-verification/lookup/by-document-number`;

export const LOOKUP_DOCUMENT_TYPES = Object.freeze([
  "certificate",
  "studentIdCard",
  "paymentReceipt",
  "admissionForm",
  "hallTicket",
]);

const sanitizeInstitute = (institute) => {
  if (!institute || typeof institute !== "object") return {};

  return {
    ...(typeof institute.name === "string" && institute.name.trim()
      ? { name: institute.name.trim() }
      : {}),
    ...(typeof institute.designation === "string" && institute.designation.trim()
      ? { designation: institute.designation.trim() }
      : {}),
    ...(typeof institute.address === "string" && institute.address.trim()
      ? { address: institute.address.trim() }
      : {}),
    ...(typeof institute.logoUrl === "string" && institute.logoUrl.trim()
      ? { logoUrl: institute.logoUrl.trim() }
      : {}),
  };
};

const sanitizeSummary = (summary) => {
  if (!summary || typeof summary !== "object") return {};

  const safe = {};
  const stringFields = [
    "studentName",
    "rollNo",
    "courseName",
    "batchName",
    "result",
    "certificateType",
    "paymentMode",
    "startTime",
    "endTime",
    "reportingTime",
  ];

  for (const field of stringFields) {
    if (typeof summary[field] === "string" && summary[field].trim()) {
      safe[field] = summary[field].trim();
    }
  }

  const dateFields = ["paymentDate", "admissionDate", "examDate"];
  for (const field of dateFields) {
    if (summary[field]) {
      safe[field] = summary[field];
    }
  }

  if (
    summary.amount !== undefined &&
    summary.amount !== null &&
    summary.amount !== "" &&
    Number.isFinite(Number(summary.amount))
  ) {
    safe.amount = Number(summary.amount);
  }

  return safe;
};

const sanitizeDocumentRecord = (data, { includeSummary = false, fallbackStatus = "" } = {}) => {
  if (!data || typeof data !== "object") return null;

  const doc = {
    documentType: typeof data.documentType === "string" ? data.documentType : "",
    documentNumber: typeof data.documentNumber === "string" ? data.documentNumber : "",
    issuanceNumber: typeof data.issuanceNumber === "string" ? data.issuanceNumber : "",
    documentStatus:
      typeof data.documentStatus === "string" && data.documentStatus.trim()
        ? data.documentStatus.trim()
        : fallbackStatus,
    issueDate: data.issueDate || null,
    institute: sanitizeInstitute(data.institute),
  };

  if (typeof data.certificateType === "string" && data.certificateType.trim()) {
    doc.certificateType = data.certificateType.trim();
  }
  if (data.supersededAt) {
    doc.supersededAt = data.supersededAt;
  }
  if (data.revokedAt) {
    doc.revokedAt = data.revokedAt;
  }
  if (includeSummary) {
    doc.summary = sanitizeSummary(data.summary);
  }

  return doc;
};

export const resolveVerificationAssetUrl = (filePath) => {
  if (!filePath || typeof filePath !== "string") return "";

  const trimmed = filePath.trim();
  if (!trimmed) return "";

  if (/^(https?:\/\/|data:image\/)/i.test(trimmed)) {
    return trimmed;
  }

  const baseUrl = getApiBaseUrl();
  const serverBase = baseUrl.replace(/\/api$/i, "");
  const cleanPath = trimmed.replace(/^\/+/, "");

  if (!serverBase || serverBase === "") {
    return `/${cleanPath}`;
  }

  return `${serverBase}/${cleanPath}`;
};

const VALID_STATES = new Set([
  "VERIFIED",
  "REVOKED",
  "SUPERSEDED",
  "PENDING",
  "INVALID",
  "NOT_FOUND",
]);

export const verifyPublicDocument = async (
  token,
  { signal, fetchImpl = globalThis.fetch } = {}
) => {
  const normalizedToken = String(token || "").trim();

  if (!normalizedToken) {
    return {
      state: "INVALID",
      valid: false,
      message: "The verification link is missing a verification token.",
      document: null,
    };
  }

  if (typeof fetchImpl !== "function") {
    return {
      state: "NETWORK_ERROR",
      valid: false,
      message: "Verification requests are unavailable in this browser.",
      document: null,
    };
  }

  let response;
  try {
    response = await fetchImpl(
      getDocumentVerificationEndpoint(normalizedToken),
      {
        method: "GET",
        credentials: "omit",
        headers: {
          Accept: "application/json",
        },
        signal,
      }
    );
  } catch (error) {
    if (error?.name === "AbortError") {
      throw error;
    }

    return {
      state: "NETWORK_ERROR",
      valid: false,
      message:
        "Verification could not be completed due to a connection issue. Please check your internet connection and try again.",
      document: null,
    };
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    return {
      state: "NETWORK_ERROR",
      valid: false,
      message:
        "The verification server returned an unreadable response. Please try again.",
      document: null,
    };
  }

  const data = payload?.data && typeof payload.data === "object" ? payload.data : null;
  const rawState = typeof data?.state === "string" ? data.state.toUpperCase() : "";

  if (
    response.ok &&
    payload?.success === true &&
    data?.valid === true &&
    rawState === "VERIFIED"
  ) {
    return {
      state: "VERIFIED",
      valid: true,
      message:
        data.message ||
        payload.message ||
        "This document is genuine and verified against institute records.",
      document: {
        documentType: data.documentType || "",
        documentNumber: data.documentNumber || "",
        issuanceNumber: data.issuanceNumber || "",
        documentStatus: data.documentStatus || "",
        issueDate: data.issueDate || null,
        institute: data.institute || {},
        summary: data.summary || {},
      },
    };
  }

  if (rawState === "PENDING" && data?.valid === false) {
    return {
      state: "PENDING",
      valid: false,
      message:
        data.message ||
        payload?.message ||
        "This document issuance is still pending finalization.",
      document: {
        documentType: data.documentType || "",
        documentNumber: data.documentNumber || "",
        issuanceNumber: data.issuanceNumber || "",
        documentStatus: data.documentStatus || "Pending",
        institute: data.institute || {},
      },
    };
  }

  if (rawState === "SUPERSEDED" && data?.valid === false) {
    return {
      state: "SUPERSEDED",
      valid: false,
      message:
        data.message ||
        payload?.message ||
        "A newer version of this document has been issued. This copy is superseded.",
      document: {
        documentType: data.documentType || "",
        documentNumber: data.documentNumber || "",
        issuanceNumber: data.issuanceNumber || "",
        documentStatus: data.documentStatus || "Superseded",
        issueDate: data.issueDate || null,
        supersededAt: data.supersededAt || null,
        institute: data.institute || {},
      },
    };
  }

  if (rawState === "REVOKED" && data?.valid === false) {
    return {
      state: "REVOKED",
      valid: false,
      message:
        data.message ||
        payload?.message ||
        "This document verification has been revoked.",
      document: {
        documentType: data.documentType || "",
        documentNumber: data.documentNumber || "",
        issuanceNumber: data.issuanceNumber || "",
        documentStatus: data.documentStatus || "Revoked",
        issueDate: data.issueDate || null,
        revokedAt: data.revokedAt || null,
        institute: data.institute || {},
      },
    };
  }

  if (rawState === "NOT_FOUND" || response.status === 404) {
    return {
      state: "NOT_FOUND",
      valid: false,
      message:
        data?.message ||
        payload?.message ||
        "Document verification record or issuing institute was not found.",
      document: null,
    };
  }

  if (rawState === "INVALID" || response.status === 400) {
    return {
      state: "INVALID",
      valid: false,
      message:
        data?.message ||
        payload?.message ||
        "This verification link is invalid or has been tampered with.",
      document: null,
    };
  }

  if (response.status >= 500) {
    return {
      state: "NETWORK_ERROR",
      valid: false,
      message:
        "The verification service is temporarily unavailable. Please try again.",
      document: null,
    };
  }

  return {
    state: VALID_STATES.has(rawState) && rawState !== "VERIFIED" ? rawState : "INVALID",
    valid: false,
    message:
      data?.message ||
      payload?.message ||
      "This document could not be verified.",
    document: null,
  };
};

const postJsonLookup = async (
  endpoint,
  body,
  { signal, fetchImpl = globalThis.fetch } = {}
) => {
  if (typeof fetchImpl !== "function") {
    return {
      ok: false,
      networkError: true,
      message: "Verification requests are unavailable in this browser.",
    };
  }

  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: "POST",
      credentials: "omit",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") {
      throw error;
    }

    return {
      ok: false,
      networkError: true,
      message:
        "Verification could not be completed due to a connection issue. Please check your internet connection and try again.",
    };
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    return {
      ok: false,
      networkError: true,
      statusCode: response.status,
      message:
        "The verification server returned an unreadable response. Please try again.",
    };
  }

  return {
    ok: true,
    response,
    payload,
  };
};

export const lookupCertificatesByRollNumber = async (
  rollNumber,
  { signal, fetchImpl = globalThis.fetch } = {}
) => {
  const normalizedRollNumber = String(rollNumber || "").trim();

  if (!normalizedRollNumber) {
    return {
      state: "INVALID",
      valid: false,
      certificates: [],
      message: "Please enter a student roll number.",
    };
  }

  if (normalizedRollNumber.length > 120) {
    return {
      state: "INVALID",
      valid: false,
      certificates: [],
      message: "Roll number must be 120 characters or fewer.",
    };
  }

  const request = await postJsonLookup(
    getCertificateRollNumberLookupEndpoint(),
    { rollNumber: normalizedRollNumber },
    { signal, fetchImpl }
  );

  if (!request.ok) {
    return {
      state: "NETWORK_ERROR",
      valid: false,
      statusCode: request.statusCode,
      certificates: [],
      message: request.message,
    };
  }

  const { response, payload } = request;
  const data = payload?.data && typeof payload.data === "object" ? payload.data : null;
  const rawState = typeof data?.state === "string" ? data.state.toUpperCase() : "";

  if (response.status === 429) {
    return {
      state: "NETWORK_ERROR",
      valid: false,
      statusCode: 429,
      certificates: [],
      message:
        payload?.message ||
        "Too many certificate lookup attempts. Please try again later.",
    };
  }

  if (response.status >= 500) {
    return {
      state: "NETWORK_ERROR",
      valid: false,
      statusCode: response.status,
      certificates: [],
      message:
        "The verification service is temporarily unavailable. Please try again.",
    };
  }

  if (response.status === 404) {
    return {
      state: "NOT_FOUND",
      valid: false,
      statusCode: 404,
      certificates: [],
      message:
        data?.message ||
        payload?.message ||
        "The issuing institute could not be resolved for this verification request.",
    };
  }

  if (response.status === 403 || response.status === 400) {
    return {
      state: "INVALID",
      valid: false,
      statusCode: response.status,
      certificates: [],
      message:
        data?.message ||
        payload?.message ||
        "Please enter a valid student roll number.",
    };
  }

  if (response.ok && payload?.success === true && rawState === "RESULTS_FOUND") {
    const rawCertificates = Array.isArray(data?.certificates)
      ? data.certificates
      : [];

    const verifiedCertificates = rawCertificates
      .filter(
        (item) =>
          item &&
          typeof item === "object" &&
          item.valid === true &&
          String(item.state || "").toUpperCase() === "VERIFIED"
      )
      .map((item) => ({
        valid: true,
        state: "VERIFIED",
        ...sanitizeDocumentRecord(item, {
          includeSummary: true,
          fallbackStatus: "",
        }),
        message: typeof item.message === "string" ? item.message : "",
      }));

    if (verifiedCertificates.length > 0) {
      return {
        state: "VERIFIED",
        valid: true,
        certificates: verifiedCertificates,
        message:
          data?.message ||
          payload?.message ||
          "Matching certificates were checked against official institute issuance records.",
      };
    }

    return {
      state: "NOT_FOUND",
      valid: false,
      certificates: [],
      message:
        "No officially issued and verifiable certificates were found for this roll number.",
    };
  }

  if (rawState === "NOT_FOUND") {
    return {
      state: "NOT_FOUND",
      valid: false,
      certificates: [],
      message:
        data?.message ||
        payload?.message ||
        "No officially issued and verifiable certificates were found for this roll number.",
    };
  }

  return {
    state: "INVALID",
    valid: false,
    certificates: [],
    message:
      data?.message ||
      payload?.message ||
      "Certificates could not be verified.",
  };
};

export const lookupPublicDocumentByNumber = async (
  { documentType, documentNumber } = {},
  { signal, fetchImpl = globalThis.fetch } = {}
) => {
  const normalizedType = String(documentType || "").trim();
  const normalizedNumber = String(documentNumber || "").trim();

  if (!LOOKUP_DOCUMENT_TYPES.includes(normalizedType)) {
    return {
      state: "INVALID",
      valid: false,
      document: null,
      message: "Please select a valid document type.",
    };
  }

  if (!normalizedNumber) {
    return {
      state: "INVALID",
      valid: false,
      document: null,
      message: "Please enter the document number or issuance number.",
    };
  }

  if (normalizedNumber.length > 120) {
    return {
      state: "INVALID",
      valid: false,
      document: null,
      message: "Document or issuance number must be 120 characters or fewer.",
    };
  }

  const request = await postJsonLookup(
    getDocumentNumberLookupEndpoint(),
    {
      documentType: normalizedType,
      documentNumber: normalizedNumber,
    },
    { signal, fetchImpl }
  );

  if (!request.ok) {
    return {
      state: "NETWORK_ERROR",
      valid: false,
      statusCode: request.statusCode,
      document: null,
      message: request.message,
    };
  }

  const { response, payload } = request;
  const data = payload?.data && typeof payload.data === "object" ? payload.data : null;
  const rawState = typeof data?.state === "string" ? data.state.toUpperCase() : "";

  if (response.status === 429) {
    return {
      state: "NETWORK_ERROR",
      valid: false,
      statusCode: 429,
      document: null,
      message:
        payload?.message ||
        "Too many certificate lookup attempts. Please try again later.",
    };
  }

  if (response.status >= 500) {
    return {
      state: "NETWORK_ERROR",
      valid: false,
      statusCode: response.status,
      document: null,
      message:
        "The verification service is temporarily unavailable. Please try again.",
    };
  }

  if (
    response.ok &&
    payload?.success === true &&
    data?.valid === true &&
    rawState === "VERIFIED"
  ) {
    return {
      state: "VERIFIED",
      valid: true,
      message:
        data.message ||
        payload.message ||
        "This document is genuine and verified against institute records.",
      document: sanitizeDocumentRecord(data, { includeSummary: true }),
    };
  }

  if (rawState === "SUPERSEDED" && data?.valid === false) {
    return {
      state: "SUPERSEDED",
      valid: false,
      message:
        data.message ||
        payload?.message ||
        "A newer version of this document has been issued. This copy is superseded.",
      document: sanitizeDocumentRecord(data, { fallbackStatus: "Superseded" }),
    };
  }

  if (rawState === "REVOKED" && data?.valid === false) {
    return {
      state: "REVOKED",
      valid: false,
      message:
        data.message ||
        payload?.message ||
        "This document verification has been revoked.",
      document: sanitizeDocumentRecord(data, { fallbackStatus: "Revoked" }),
    };
  }

  if (rawState === "PENDING" && data?.valid === false) {
    return {
      state: "PENDING",
      valid: false,
      message:
        data.message ||
        payload?.message ||
        "This document issuance is still pending finalization.",
      document: sanitizeDocumentRecord(data, { fallbackStatus: "Pending" }),
    };
  }

  if (rawState === "AMBIGUOUS" && data?.valid === false) {
    return {
      state: "INVALID",
      reasonCode: "AMBIGUOUS",
      valid: false,
      message:
        data.message ||
        payload?.message ||
        "This document number matches multiple records. Please use the unique issuance number printed on your document.",
      document: null,
    };
  }

  if (rawState === "NOT_FOUND" || response.status === 404) {
    return {
      state: "NOT_FOUND",
      valid: false,
      statusCode: response.status,
      message:
        data?.message ||
        payload?.message ||
        "No matching official document issuance was found for the selected document type.",
      document: null,
    };
  }

  if (response.status === 403) {
    return {
      state: "INVALID",
      valid: false,
      statusCode: 403,
      message:
        data?.message ||
        payload?.message ||
        "Verification is currently unavailable for this institute.",
      document: null,
    };
  }

  if (rawState === "INVALID" || response.status === 400) {
    return {
      state: "INVALID",
      valid: false,
      statusCode: response.status,
      message:
        data?.message ||
        payload?.message ||
        "This document could not be verified.",
      document: data
        ? sanitizeDocumentRecord(data, { includeSummary: false })
        : null,
    };
  }

  return {
    state: VALID_STATES.has(rawState) && rawState !== "VERIFIED" ? rawState : "INVALID",
    valid: false,
    message:
      data?.message ||
      payload?.message ||
      "This document could not be verified.",
    document: null,
  };
};
