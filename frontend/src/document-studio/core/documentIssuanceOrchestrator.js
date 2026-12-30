import { downloadDocumentPdfBlob } from "./documentPdfRenderer.js";

export const OFFICIAL_ISSUANCE_DOCUMENT_TYPES = Object.freeze([
  "certificate",
  "paymentReceipt",
  "admissionForm",
  "studentIdCard",
  "hallTicket",
]);


export const MAX_OFFICIAL_ISSUANCE_PDF_BYTES = 10 * 1024 * 1024;
export const DEFAULT_POLL_INTERVAL_MS = 2000;
export const DEFAULT_POLL_TIMEOUT_MS = 130000;

export const ISSUANCE_PROGRESS_STEPS = Object.freeze({
  PREPARING: { step: "preparing", label: "Checking existing issuance" },
  REUSING_STORED: {
    step: "reusingStored",
    label: "Reusing existing official PDF",
  },
  WAITING_IN_PROGRESS: {
    step: "waitingInProgress",
    label: "Waiting for in-progress issuance",
  },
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

export class IssuancePendingTimeoutError extends Error {
  constructor(
    message,
    {
      issuanceId = "",
      issuanceNumber = "",
      documentType = "",
      sourceRecordId = "",
      canRetry = true,
    } = {}
  ) {
    super(message);
    this.name = "IssuancePendingTimeoutError";
    this.issuanceId = issuanceId;
    this.issuanceNumber = issuanceNumber;
    this.documentType = documentType;
    this.sourceRecordId = sourceRecordId;
    this.canRetry = canRetry;
    this.stillInProgress = true;
  }
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

const errorStatusRequiresFail = (error) =>
  error?.status === 400 || error?.status === 413 || error?.status === 422;

const isFatalPollStatusError = (error) =>
  error?.status === 400 ||
  error?.status === 401 ||
  error?.status === 403 ||
  error?.status === 404;

export const createDocumentIssuanceOrchestrator = ({
  prepareDocumentIssuanceFn,
  uploadDocumentIssuanceArtifactFn,
  getDocumentIssuanceByIdFn,
  getDocumentIssuancePdfFn,
  failDocumentIssuanceFn,
  officialGenerators = {},
  invalidateDesignCacheFn = null,
  downloadPdfBlobFn = downloadDocumentPdfBlob,
  generateIdempotencyKeyFn = defaultGenerateIdempotencyKey,
  sleepFn = defaultSleep,
  nowFn = () => Date.now(),
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  pollTimeoutMs = DEFAULT_POLL_TIMEOUT_MS,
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

  const pollPendingIssuanceUntilTerminal = async ({
    issuanceId,
    issuanceNumber,
    documentType,
    sourceRecordId,
    onProgress,
  }) => {
    const startMs = nowFn();

    while (true) {
      onProgress?.({ ...ISSUANCE_PROGRESS_STEPS.WAITING_IN_PROGRESS });

      let polled = null;
      try {
        const detailRes = await getDocumentIssuanceByIdFn(issuanceId);
        polled = detailRes?.data || detailRes;
      } catch (pollError) {
        if (isFatalPollStatusError(pollError)) {
          throw pollError;
        }
        polled = null;
      }

      if (
        polled?.status === "Issued" &&
        polled?.artifact?.storageStatus === "Stored"
      ) {
        return polled;
      }

      if (polled?.status === "Failed") {
        throw new Error(
          `In-progress issuance "${
            issuanceNumber || issuanceId
          }" failed${
            polled.failureReason ? `: ${polled.failureReason}` : "."
          } Please click Download PDF again to start a new attempt.`
        );
      }

      if (
        polled?.status === "Revoked" ||
        polled?.status === "Superseded"
      ) {
        throw new Error(
          `Issuance "${
            issuanceNumber || issuanceId
          }" became ${polled.status} and cannot be reused. Please click Download PDF again to issue a replacement.`
        );
      }

      if (nowFn() - startMs >= pollTimeoutMs) {
        throw new IssuancePendingTimeoutError(
          `Issuance "${
            issuanceNumber || issuanceId
          }" is still processing. No duplicate record was created—please try Download PDF again in a moment.`,
          {
            issuanceId,
            issuanceNumber,
            documentType,
            sourceRecordId,
            canRetry: true,
          }
        );
      }

      await sleepFn(pollIntervalMs);
    }
  };

  const issueOfficialDocument = async ({
    documentType,
    recordOrId,
    idempotencyKey = "",
    reissueOf = null,
    supersedesIssuanceId = null,
    reuseExisting,
    forceReissue = false,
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
        "A document download is already in progress for this record. Please wait for it to finish."
      );
    }

    inFlightKeys.add(lockKey);

    try {
      const effectiveIdempotencyKey =
        typeof idempotencyKey === "string" && idempotencyKey.trim()
          ? idempotencyKey.trim()
          : generateIdempotencyKeyFn({ documentType, sourceRecordId });

      onProgress?.({ ...ISSUANCE_PROGRESS_STEPS.PREPARING });

      const canCheckReuseFirst =
        reuseExisting !== false &&
        !forceReissue &&
        !reissueOf &&
        !supersedesIssuanceId;

      let preloadedContext = null;
      let prepareResponse;

      if (canCheckReuseFirst) {
        // Optimization P5-A: Ask backend to check authoritative reuse eligibility first.
        // On HTTP 200 reuse or HTTP 202 in-progress, we completely skip loading frontend
        // design lists, full design details, student/source preview data, and Fabric JSON.
        prepareResponse = await prepareDocumentIssuanceFn({
          documentType,
          sourceRecordId,
          idempotencyKey: effectiveIdempotencyKey,
          ...(typeof reuseExisting === "boolean" ? { reuseExisting } : {}),
        });
      } else {
        preloadedContext = await generator.prepareOfficialContext(recordOrId);

        prepareResponse = await prepareDocumentIssuanceFn({
          documentType,
          sourceRecordId: preloadedContext.sourceRecordId || sourceRecordId,
          idempotencyKey: effectiveIdempotencyKey,
          designSnapshot: preloadedContext.designSnapshot,
          sourceSnapshot: preloadedContext.sourceSnapshot,
          ...(reissueOf ? { reissueOf } : {}),
          ...(supersedesIssuanceId ? { supersedesIssuanceId } : {}),
          ...(typeof reuseExisting === "boolean" ? { reuseExisting } : {}),
          ...(forceReissue ? { forceReissue: true } : {}),
        });
      }

      const preparedData = prepareResponse?.data || prepareResponse;
      const issuance = preparedData?.issuance;
      const verification = preparedData?.verification || null;
      const issuanceId = String(issuance?.id || issuance?._id || "").trim();

      if (!issuanceId) {
        throw new Error("Backend preparation did not return a valid issuance ID.");
      }

      let finalizedIssuance = issuance;
      let warnings = [];
      let reusedExisting = false;
      let waitedForConcurrent = false;
      let verifiedUploadBlob = null;
      let verifiedUploadFileName = "";

      // Branch A: HTTP 200 Existing Reusable Issued + Stored PDF (never requires QR or PDF regeneration)
      if (
        preparedData?.reusedExisting === true ||
        (finalizedIssuance.status === "Issued" &&
          finalizedIssuance.artifact?.storageStatus === "Stored")
      ) {
        if (
          finalizedIssuance.status !== "Issued" ||
          finalizedIssuance.artifact?.storageStatus !== "Stored"
        ) {
          throw new Error(
            "Backend marked issuance reusable without Issued status and Stored artifact."
          );
        }

        reusedExisting = true;
        onProgress?.({ ...ISSUANCE_PROGRESS_STEPS.REUSING_STORED });
      }
      // Branch C: HTTP 202 Concurrent in-progress Pending reservation owned by another request
      else if (
        preparedData?.inProgress === true &&
        preparedData?.idempotentReplay !== true
      ) {
        if (finalizedIssuance.status !== "Pending") {
          throw new Error(
            `Cannot wait on issuance with unexpected status "${finalizedIssuance.status}".`
          );
        }

        finalizedIssuance = await pollPendingIssuanceUntilTerminal({
          issuanceId,
          issuanceNumber: finalizedIssuance.issuanceNumber || "",
          documentType,
          sourceRecordId,
          onProgress,
        });
        reusedExisting = true;
        waitedForConcurrent = true;
      }
      // Branch B: HTTP 201 New Pending issuance (or same-session idempotent Pending retry)
      else {
        if (finalizedIssuance.status !== "Pending") {
          throw new Error(
            `Cannot issue document because issuance status is "${finalizedIssuance.status}".`
          );
        }

        if (
          !verification?.qrDataUrl ||
          typeof verification.qrDataUrl !== "string" ||
          !/^data:image\//i.test(verification.qrDataUrl.trim())
        ) {
          await failDocumentIssuanceFn(
            issuanceId,
            "Preparation response did not include a valid QR image."
          ).catch(() => {});
          throw new Error(
            "Backend preparation did not return a valid official QR image."
          );
        }

        onProgress?.({ ...ISSUANCE_PROGRESS_STEPS.RENDERING_QR });

        // In reuse-first mode, load frontend design + source context only when actually issuing a new PDF.
        if (!preloadedContext) {
          preloadedContext = await generator.prepareOfficialContext(recordOrId);
        }

        // If another admin modified or switched the active default design while our
        // local design cache was warm, refresh the context once before rendering.
        const serverDesignId = String(
          issuance?.designSnapshot?.documentDesignId || ""
        ).trim();
        const serverDesignVersion = Number(
          issuance?.designSnapshot?.designVersion
        );
        const localDesignId = String(
          preloadedContext?.designSnapshot?.documentDesignId || ""
        ).trim();
        const localDesignVersion = Number(
          preloadedContext?.designSnapshot?.designVersion
        );
        const designDriftDetected =
          (serverDesignId && localDesignId && serverDesignId !== localDesignId) ||
          (Number.isInteger(serverDesignVersion) &&
            Number.isInteger(localDesignVersion) &&
            serverDesignVersion !== localDesignVersion);

        if (designDriftDetected && typeof invalidateDesignCacheFn === "function") {
          invalidateDesignCacheFn();
          preloadedContext = await generator.prepareOfficialContext(recordOrId);
        }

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

          const uploadedSize = Number(finalizedIssuance?.artifact?.fileSizeBytes);
          const sizeMatches =
            !Number.isFinite(uploadedSize) ||
            uploadedSize <= 0 ||
            uploadedSize === pdfResult.blob.size;
          if (
            finalizedIssuance?.status === "Issued" &&
            finalizedIssuance?.artifact?.storageStatus === "Stored" &&
            sizeMatches
          ) {
            verifiedUploadBlob =
              pdfResult.blob.type === "application/pdf"
                ? pdfResult.blob
                : new Blob([pdfResult.blob], { type: "application/pdf" });
            verifiedUploadFileName =
              finalizedIssuance?.artifact?.originalFileName ||
              pdfResult.fileName ||
              "issued-document.pdf";
          }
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
          } else if (
            reconciled?.status === "Failed" ||
            reconciled?.status === "Revoked"
          ) {
            throw new Error(
              uploadError?.message ||
                `Issuance could not be completed (status: ${reconciled.status}).`
            );
          } else if (
            isUncertainUploadFailure(uploadError) ||
            reconciled?.status === "Pending"
          ) {
            if (
              !isUncertainUploadFailure(uploadError) &&
              errorStatusRequiresFail(uploadError)
            ) {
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

      let pdfBlobToDownload;
      let resolvedFileName;
      let storedPdfRetrieved = false;

      if (verifiedUploadBlob) {
        // Optimization A: After an unambiguous Issued + Stored upload confirmation,
        // reuse the original verified PDF Blob instead of re-downloading it from storage.
        pdfBlobToDownload = verifiedUploadBlob;
        resolvedFileName = verifiedUploadFileName || "issued-document.pdf";
      } else {
        onProgress?.({ ...ISSUANCE_PROGRESS_STEPS.RETRIEVING_PDF });
        const storedPdf = await getDocumentIssuancePdfFn(issuanceId);
        pdfBlobToDownload = storedPdf.blob;
        resolvedFileName = storedPdf.fileName || "issued-document.pdf";
        storedPdfRetrieved = true;
      }

      const safeDownloadBase = String(resolvedFileName).replace(/\.pdf$/i, "");
      downloadPdfBlobFn(pdfBlobToDownload, safeDownloadBase);

      onProgress?.({ ...ISSUANCE_PROGRESS_STEPS.COMPLETED });

      return {
        issuance: finalizedIssuance,
        verification,
        fileName: resolvedFileName,
        warnings,
        verificationPreviewOnly: false,
        storedPdfRetrieved,
        reusedExisting,
        waitedForConcurrent,
      };
    } finally {
      inFlightKeys.delete(lockKey);
    }
  };

  return {
    issueOfficialDocument,
  };
};

export default {
  OFFICIAL_ISSUANCE_DOCUMENT_TYPES,
  MAX_OFFICIAL_ISSUANCE_PDF_BYTES,
  DEFAULT_POLL_INTERVAL_MS,
  DEFAULT_POLL_TIMEOUT_MS,
  ISSUANCE_PROGRESS_STEPS,
  RecoverableIssuanceError,
  IssuancePendingTimeoutError,
  createDocumentIssuanceOrchestrator,
};
