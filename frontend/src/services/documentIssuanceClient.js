export const MAX_OFFICIAL_ISSUANCE_PDF_BYTES = 10 * 1024 * 1024;
const BASE_URL = "/document-issuances";

const sanitizeUploadFileName = (fileName, fallback = "document.pdf") => {
  if (typeof fileName !== "string" || !fileName.trim()) {
    return fallback;
  }

  const base = fileName.trim().split(/[/\\]/).pop() || fallback;
  const cleaned = base
    .replace(/\.pdf$/i, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^[_.-]+|[_.-]+$/g, "")
    .slice(0, 100);

  return `${cleaned || "document"}.pdf`;
};

const extractFilenameFromContentDisposition = (
  headerValue,
  fallback = "issued-document.pdf"
) => {
  if (typeof headerValue !== "string" || !headerValue.trim()) {
    return fallback;
  }

  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(headerValue);
  if (utf8Match?.[1]) {
    try {
      return sanitizeUploadFileName(decodeURIComponent(utf8Match[1]), fallback);
    } catch {
      return fallback;
    }
  }

  const plainMatch = /filename="?([^";]+)"?/i.exec(headerValue);
  if (plainMatch?.[1]) {
    return sanitizeUploadFileName(plainMatch[1], fallback);
  }

  return fallback;
};

const readBlobErrorMessage = async (data) => {
  if (!(data instanceof Blob)) return "";

  const type = String(data.type || "").toLowerCase();
  if (!type.includes("json") && !type.includes("text")) {
    return "";
  }

  try {
    const raw = await data.text();
    const parsed = JSON.parse(raw);
    return parsed?.message || "";
  } catch {
    return "";
  }
};

const buildServiceError = async (error, fallbackMessage) => {
  const status = error?.response?.status;
  const blobMessage = await readBlobErrorMessage(error?.response?.data);
  const serverMessage =
    blobMessage ||
    error?.response?.data?.message ||
    (Array.isArray(error?.response?.data?.errors)
      ? error.response.data.errors[0]
      : "");

  const err = new Error(serverMessage || error?.message || fallbackMessage);
  err.status = status;
  err.isNetworkError = !error?.response;
  err.isServerError = Boolean(status && status >= 500);
  return err;
};

export const createDocumentIssuanceService = ({ apiClient } = {}) => {
  if (!apiClient || typeof apiClient.get !== "function" || typeof apiClient.post !== "function") {
    throw new Error("A configured API client is required for document issuance.");
  }

  const prepareDocumentIssuance = async (payload = {}) => {
    const allowedPayload = {
      documentType: payload.documentType,
      sourceRecordId: payload.sourceRecordId,
      idempotencyKey: payload.idempotencyKey,
      designSnapshot: payload.designSnapshot,
      sourceSnapshot: payload.sourceSnapshot,
      reissueOf: payload.reissueOf,
      supersedesIssuanceId: payload.supersedesIssuanceId,
      ...(typeof payload.reuseExisting === "boolean"
        ? { reuseExisting: payload.reuseExisting }
        : {}),
      ...(typeof payload.forceReissue === "boolean"
        ? { forceReissue: payload.forceReissue }
        : {}),
    };

    try {
      const response = await apiClient.post(`${BASE_URL}/prepare`, allowedPayload, {
        silent: true,
      });
      return response.data;
    } catch (error) {
      throw await buildServiceError(
        error,
        "Unable to prepare official document issuance."
      );
    }
  };

  const uploadDocumentIssuanceArtifact = async (
    issuanceId,
    pdfBlob,
    fileName = "document.pdf"
  ) => {
    const cleanId = String(issuanceId || "").trim();
    if (!cleanId) {
      throw new Error("Issuance ID is required to upload PDF artifact.");
    }

    if (!(pdfBlob instanceof Blob) || pdfBlob.size === 0) {
      throw new Error("A valid generated PDF Blob is required.");
    }

    if (pdfBlob.size > MAX_OFFICIAL_ISSUANCE_PDF_BYTES) {
      const limitErr = new Error(
        "Document PDF cannot exceed the 10 MB upload limit."
      );
      limitErr.status = 413;
      throw limitErr;
    }

    const safeName = sanitizeUploadFileName(fileName, `issuance-${cleanId}.pdf`);
    const formData = new FormData();
    formData.append("pdf", pdfBlob, safeName);

    try {
      const response = await apiClient.post(
        `${BASE_URL}/${encodeURIComponent(cleanId)}/artifact`,
        formData,
        {
          headers: {
            // Let Axios/browser construct the multipart/form-data boundary automatically.
            "Content-Type": undefined,
          },
          silent: true,
        }
      );
      return response.data;
    } catch (error) {
      throw await buildServiceError(
        error,
        "Unable to upload official document PDF artifact."
      );
    }
  };

  const getDocumentIssuanceHistory = async (params = {}) => {
    try {
      const response = await apiClient.get(BASE_URL, {
        params,
        silent: true,
      });
      return response.data;
    } catch (error) {
      throw await buildServiceError(
        error,
        "Unable to load document issuance history."
      );
    }
  };

  const getDocumentIssuanceById = async (issuanceId) => {
    const cleanId = String(issuanceId || "").trim();
    if (!cleanId) {
      throw new Error("Issuance ID is required.");
    }

    try {
      const response = await apiClient.get(
        `${BASE_URL}/${encodeURIComponent(cleanId)}`,
        { silent: true }
      );
      return response.data;
    } catch (error) {
      throw await buildServiceError(
        error,
        "Unable to load document issuance details."
      );
    }
  };

  const getDocumentIssuancePdf = async (issuanceId) => {
    const cleanId = String(issuanceId || "").trim();
    if (!cleanId) {
      throw new Error("Issuance ID is required to retrieve PDF.");
    }

    let response;
    try {
      response = await apiClient.get(
        `${BASE_URL}/${encodeURIComponent(cleanId)}/pdf`,
        {
          responseType: "blob",
          silent: true,
        }
      );
    } catch (error) {
      throw await buildServiceError(
        error,
        "Unable to retrieve issued PDF from backend storage."
      );
    }

    const blob = response?.data;
    const headerType = String(
      response?.headers?.["content-type"] || blob?.type || ""
    ).toLowerCase();

    if (!(blob instanceof Blob) || blob.size < 100) {
      throw new Error("Stored PDF response was empty or invalid.");
    }

    if (headerType && !headerType.includes("application/pdf")) {
      throw new Error(
        `Unexpected response content type "${headerType}" instead of application/pdf.`
      );
    }

    const normalizedBlob =
      blob.type === "application/pdf"
        ? blob
        : new Blob([blob], { type: "application/pdf" });

    const disposition = response?.headers?.["content-disposition"];
    const fileName = extractFilenameFromContentDisposition(
      disposition,
      `document-issuance-${cleanId}.pdf`
    );

    return {
      blob: normalizedBlob,
      fileName,
      mimeType: "application/pdf",
      fileSizeBytes: normalizedBlob.size,
    };
  };

  const failDocumentIssuance = async (
    issuanceId,
    failureReason = "Document issuance aborted."
  ) => {
    const cleanId = String(issuanceId || "").trim();
    if (!cleanId) {
      throw new Error("Issuance ID is required.");
    }

    try {
      const response = await apiClient.post(
        `${BASE_URL}/${encodeURIComponent(cleanId)}/fail`,
        { failureReason: String(failureReason || "").trim() },
        { silent: true }
      );
      return response.data;
    } catch (error) {
      throw await buildServiceError(
        error,
        "Unable to mark document issuance as Failed."
      );
    }
  };

  const revokeDocumentIssuance = async (issuanceId, reason) => {
    const cleanId = String(issuanceId || "").trim();
    const cleanReason = String(reason || "").trim();

    if (!cleanId) {
      throw new Error("Issuance ID is required.");
    }

    if (cleanReason.length < 3) {
      throw new Error(
        "Please provide a revocation reason of at least 3 characters."
      );
    }

    try {
      const response = await apiClient.post(
        `${BASE_URL}/${encodeURIComponent(cleanId)}/revoke`,
        { reason: cleanReason },
        { silent: true }
      );
      return response.data;
    } catch (error) {
      throw await buildServiceError(
        error,
        "Unable to revoke document issuance."
      );
    }
  };

  return {
    prepareDocumentIssuance,
    uploadDocumentIssuanceArtifact,
    getDocumentIssuanceHistory,
    getDocumentIssuanceById,
    getDocumentIssuancePdf,
    failDocumentIssuance,
    revokeDocumentIssuance,
  };
};
