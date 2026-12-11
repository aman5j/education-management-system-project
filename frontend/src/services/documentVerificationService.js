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
