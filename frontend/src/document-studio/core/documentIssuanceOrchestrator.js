import { downloadDocumentPdfBlob } from "./documentPdfRenderer.js";

export const OFFICIAL_ISSUANCE_DOCUMENT_TYPES = Object.freeze([
  "paymentReceipt",
  "admissionForm",
  "studentIdCard",
  "hallTicket",
]);

export const MAX_OFFICIAL_ISSUANCE_PDF_BYTES = 10 * 1024 * 1024;

export const ISSUANCE_PROGRESS_STEPS = Object.freeze({
  PREPARING: { step: "preparing", label: "Preparing issuance" },
  RENDERING_QR: { step: "renderingQr", label: "Rendering official QR" },
  GENERATING_PDF: { step: "generatingPdf", label: "Generating PDF" },
  UPLOADING_PDF: { step: "uploadingPdf", label: "Uploading PDF" },
  FINALIZING: { step: "finalizingIssuance", label: "Finalizing issuance" },
  RETRIEVING_PDF: { step: "retrievingPdf", label: "Retrieving issued PDF" },
  COMPLETED: { step: "completed", label: "Completed" },
});

export class RecoverableIssuanceError extends Error {
  constructor(
    message,
    {
      issuanceId = "",
      idempotencyKey = "",
      documentType = "",
      sourceRecordId = "",
      canRetry = true,
    } = {}
  ) {
    super(message);
    this.name = "RecoverableIssuanceError";
    this.issuanceId = issuanceId;
    this.idempotencyKey = idempotencyKey;
    this.documentType = documentType;
    this.sourceRecordId = sourceRecordId;
    this.canRetry = canRetry;
  }
}

const defaultGenerateIdempotencyKey = ({
  documentType,
  sourceRecordId,
} = {}) => {
  const randomPart =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

  return `iss-${documentType}-${sourceRecordId}-${randomPart}`;
};

const extractRecordId = (recordOrId) => {
  if (typeof recordOrId === "string") return recordOrId.trim();
  if (!recordOrId || typeof recordOrId !== "object") return "";
  return String(recordOrId._id || recordOrId.id || "").trim();
};

const isUncertainUploadFailure = (error) => {
  if (!error) return true;
  if (error.isNetworkError || error.isServerError) return true;
  if (!error.status) return true;
  return error.status >= 500 || error.status === 408 || error.status === 429;
};

export const createDocumentIssuanceOrchestrator = ({
  prepareDocumentIssuanceFn,
  uploadDocumentIssuanceArtifactFn,
  getDocumentIssuanceByIdFn,
  getDocumentIssuancePdfFn,
  failDocumentIssuanceFn,
  officialGenerators = {},
  downloadPdfBlobFn = downloadDocumentPdfBlob,
  generateIdempotencyKeyFn = defaultGenerateIdempotencyKey,
} = {}) => {
  if (
    typeof prepareDocumentIssuanceFn !== "function" ||
    typeof uploadDocumentIssuanceArtifactFn !== "function" ||
    typeof getDocumentIssuanceByIdFn !== "function" ||
    typeof getDocumentIssuancePdfFn !== "function" ||
    typeof failDocumentIssuanceFn !== "function"
  ) {
    throw new Error(
      "Document issuance service functions are required by the orchestrator."
    );
  }

  const inFlightKeys = new Set();

  const issueOfficialDocument = async ({
    documentType,
    recordOrId,
    idempotencyKey = "",
    reissueOf = null,
    supersedesIssuanceId = null,
    onProgress = null,
  } = {}) => {
    if (!OFFICIAL_ISSUANCE_DOCUMENT_TYPES.includes(documentType)) {
      throw new Error(
        `Unsupported official issuance document type "${documentType}".`
      );
    }

    const generator = officialGenerators?.[documentType];
    if (
      !generator ||
      typeof generator.prepareOfficialContext !== "function" ||
      typeof generator.generateOfficialPdf !== "function"
    ) {
      throw new Error(
        `Official PDF generator is not configured for "${documentType}".`
      );
    }

    const sourceRecordId = extractRecordId(recordOrId);
    if (!sourceRecordId) {
      throw new Error("A valid source record ID is required for issuance.");
    }

    const lockKey = `${documentType}:${sourceRecordId}`;
    if (inFlightKeys.has(lockKey)) {
      throw new Error(
        "An official issuance is already in progress for this record. Please wait for it to finish."
      );
    }

    inFlightKeys.add(lockKey);

    try {
      const effectiveIdempotencyKey =
        typeof idempotencyKey === "string" && idempotencyKey.trim()
          ? idempotencyKey.trim()
          : generateIdempotencyKeyFn({ documentType, sourceRecordId });

      onProgress?.({ ...ISSUANCE_PROGRESS_STEPS.PREPARING });

      const preloadedContext = await generator.prepareOfficialContext(recordOrId);

      const prepareResponse = await prepareDocumentIssuanceFn({
        documentType,
        sourceRecordId: preloadedContext.sourceRecordId || sourceRecordId,
        idempotencyKey: effectiveIdempotencyKey,
        designSnapshot: preloadedContext.designSnapshot,
        sourceSnapshot: preloadedContext.sourceSnapshot,
        ...(reissueOf ? { reissueOf } : {}),
        ...(supersedesIssuanceId ? { supersedesIssuanceId } : {}),
      });

      const preparedData = prepareResponse?.data || prepareResponse;
      const issuance = preparedData?.issuance;
      const verification = preparedData?.verification;
      const issuanceId = String(issuance?.id || issuance?._id || "").trim();

      if (!issuanceId) {
        throw new Error("Backend preparation did not return a valid issuance ID.");
      }

      if (
        !verification?.qrDataUrl ||
        typeof verification.qrDataUrl !== "string" ||
        !/^data:image\//i.test(verification.qrDataUrl.trim())
      ) {
        if (issuance?.status === "Pending") {
          await failDocumentIssuanceFn(
            issuanceId,
            "Preparation response did not include a valid QR image."
          ).catch(() => {});
        }
        throw new Error(
          "Backend preparation did not return a valid official QR image."
        );
      }

      let finalizedIssuance = issuance;
      let warnings = [];

      // If an idempotent retry hit a record that already finished storage & issuance,
      // skip PDF regeneration/upload and fetch the stored PDF directly.
      if (
        finalizedIssuance.status !== "Issued" ||
        finalizedIssuance.artifact?.storageStatus !== "Stored"
      ) {
        if (finalizedIssuance.status !== "Pending") {
          throw new Error(
            `Cannot issue document because issuance status is "${finalizedIssuance.status}".`
          );
        }

        onProgress?.({ ...ISSUANCE_PROGRESS_STEPS.RENDERING_QR });

        let pdfResult;
        try {
          onProgress?.({ ...ISSUANCE_PROGRESS_STEPS.GENERATING_PDF });
          pdfResult = await generator.generateOfficialPdf({
            recordOrId,
            preloadedContext,
            officialVerification: {
              qrDataUrl: verification.qrDataUrl,
              verificationCode:
                verification.verificationCode || issuance.issuanceNumber,
              verificationUrl: verification.verificationUrl,
            },
          });
        } catch (generationError) {
          await failDocumentIssuanceFn(
            issuanceId,
            generationError?.message || "Failed to generate official PDF."
          ).catch(() => {});
          throw generationError;
        }

        warnings = pdfResult?.warnings || [];

        if (
          !(pdfResult?.blob instanceof Blob) ||
          pdfResult.blob.size === 0
        ) {
          await failDocumentIssuanceFn(
            issuanceId,
            "Official PDF renderer returned an empty PDF."
          ).catch(() => {});
          throw new Error("Official PDF renderer returned an empty PDF.");
        }

        if (pdfResult.blob.size > MAX_OFFICIAL_ISSUANCE_PDF_BYTES) {
          await failDocumentIssuanceFn(
            issuanceId,
            "Generated official PDF exceeded the 10 MB backend storage limit."
          ).catch(() => {});
          throw new Error(
            "Generated PDF exceeds the 10 MB storage limit. Reduce template image resolution before issuing."
          );
        }

        try {
          onProgress?.({ ...ISSUANCE_PROGRESS_STEPS.UPLOADING_PDF });
          const uploadResponse = await uploadDocumentIssuanceArtifactFn(
            issuanceId,
            pdfResult.blob,
            pdfResult.fileName
          );
          onProgress?.({ ...ISSUANCE_PROGRESS_STEPS.FINALIZING });
          finalizedIssuance = uploadResponse?.data || uploadResponse;
        } catch (uploadError) {
          // Always reconcile backend issuance state before deciding how to respond.
          let reconciled = null;
          try {
            const detailRes = await getDocumentIssuanceByIdFn(issuanceId);
            reconciled = detailRes?.data || detailRes;
          } catch {
            reconciled = null;
          }

          if (
            reconciled?.status === "Issued" &&
            reconciled?.artifact?.storageStatus === "Stored"
          ) {
            finalizedIssuance = reconciled;
          } else if (reconciled?.status === "Failed" || reconciled?.status === "Revoked") {
            throw new Error(
              uploadError?.message ||
                `Issuance could not be completed (status: ${reconciled.status}).`
            );
          } else if (isUncertainUploadFailure(uploadError) || reconciled?.status === "Pending") {
            if (!isUncertainUploadFailure(uploadError) && errorStatusRequiresFail(uploadError)) {
              await failDocumentIssuanceFn(
                issuanceId,
                uploadError?.message || "Uploaded PDF failed backend validation."
              ).catch(() => {});
              throw uploadError;
            }

            // Do not fail Pending on uncertain/transient network errors — preserve idempotency for safe retry.
            throw new RecoverableIssuanceError(
              `${uploadError?.message || "PDF upload interrupted."} Issuance "${
                issuance.issuanceNumber || issuanceId
              }" remains Pending; you can safely retry without creating a duplicate.`,
              {
                issuanceId,
                idempotencyKey: effectiveIdempotencyKey,
                documentType,
                sourceRecordId,
                canRetry: true,
              }
            );
          } else {
            throw uploadError;
          }
        }
      }

      if (
        finalizedIssuance?.status !== "Issued" ||
        finalizedIssuance?.artifact?.storageStatus !== "Stored"
      ) {
        throw new Error(
          "Backend did not confirm Issued status and Stored artifact."
        );
      }

      onProgress?.({ ...ISSUANCE_PROGRESS_STEPS.RETRIEVING_PDF });
      const storedPdf = await getDocumentIssuancePdfFn(issuanceId);

      const safeDownloadBase = String(storedPdf.fileName || "issued-document.pdf")
        .replace(/\.pdf$/i, "");
      downloadPdfBlobFn(storedPdf.blob, safeDownloadBase);

      onProgress?.({ ...ISSUANCE_PROGRESS_STEPS.COMPLETED });

      return {
        issuance: finalizedIssuance,
        verification,
        fileName: storedPdf.fileName,
        warnings,
        verificationPreviewOnly: false,
        storedPdfRetrieved: true,
      };
    } finally {
      inFlightKeys.delete(lockKey);
    }
  };

  return {
    issueOfficialDocument,
  };
};

const errorStatusRequiresFail = (error) =>
  error?.status === 400 || error?.status === 413 || error?.status === 422;

export default {
  OFFICIAL_ISSUANCE_DOCUMENT_TYPES,
  MAX_OFFICIAL_ISSUANCE_PDF_BYTES,
  ISSUANCE_PROGRESS_STEPS,
  RecoverableIssuanceError,
  createDocumentIssuanceOrchestrator,
};
