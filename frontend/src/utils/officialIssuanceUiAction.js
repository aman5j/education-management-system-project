import toast from "react-hot-toast";
import {
  IssuancePendingTimeoutError,
  RecoverableIssuanceError,
} from "../document-studio/core/documentIssuanceOrchestrator";
import { issueOfficialDocumentFromDocumentStudio } from "./issueOfficialDocumentFromDocumentStudio";
import notification, { getApiErrorMessage } from "./notification";

const DOCUMENT_TYPE_LABELS = {
  certificate: "Certificate",
  paymentReceipt: "Payment Receipt",
  admissionForm: "Admission Form",
  studentIdCard: "Student ID Card",
  hallTicket: "Hall Ticket",
};

export const runOfficialIssuanceAction = async ({
  documentType,
  recordOrId,
  subjectLabel = "",
  requireConfirmation = false,
  reissueOf = null,
  supersedesIssuanceId = null,
  forceReissue = false,
  onStepChange = null,
} = {}) => {
  const docLabel = DOCUMENT_TYPE_LABELS[documentType] || "Document";
  const targetText = subjectLabel ? ` for ${subjectLabel}` : "";
  const needsConfirm =
    Boolean(requireConfirmation) ||
    Boolean(reissueOf) ||
    Boolean(supersedesIssuanceId) ||
    Boolean(forceReissue);

  if (needsConfirm) {
    const confirmed = await notification.confirm({
      title: `Reissue official ${docLabel}?`,
      text: `This creates a new Document Issuance ledger record and official verification QR${targetText}. (Use ordinary Download PDF if you want to reuse an existing valid PDF.)`,
      icon: "info",
      confirmText: "Confirm Reissue",
      cancelText: "Cancel",
      confirmButtonColor: "#1d4ed8",
    });

    if (!confirmed) {
      return null;
    }
  }

  let currentIdempotencyKey = "";
  const toastId = `official-issuance-${documentType}-${Date.now()}`;

  const attemptIssuance = async (retryKey = "") => {
    toast.loading(`Preparing ${docLabel} PDF...`, { id: toastId });

    try {
      const result = await issueOfficialDocumentFromDocumentStudio({
        documentType,
        recordOrId,
        idempotencyKey: retryKey,
        reissueOf,
        supersedesIssuanceId,
        forceReissue,
        onProgress: ({ label }) => {
          onStepChange?.(label);
          toast.loading(`${docLabel}: ${label}...`, { id: toastId });
        },
      });

      toast.dismiss(toastId);

      const issuanceRef = result.issuance?.issuanceNumber || "Issued";
      if (result.waitedForConcurrent) {
        notification.success(
          `Existing ${docLabel} issuance completed (${issuanceRef}) and PDF downloaded.`
        );
      } else if (result.reusedExisting) {
        notification.success(
          `Existing official ${docLabel} PDF downloaded (${issuanceRef}).`
        );
      } else {
        notification.success(
          `New official ${docLabel} (${issuanceRef}) issued and downloaded.`
        );
      }

      return result;
    } catch (error) {
      toast.dismiss(toastId);

      if (error instanceof IssuancePendingTimeoutError) {
        notification.info(error.message);
        return null;
      }

      if (error instanceof RecoverableIssuanceError && error.canRetry) {
        currentIdempotencyKey = error.idempotencyKey;
        const shouldRetry = await notification.confirm({
          title: "Upload interrupted — safely retry?",
          text: error.message,
          icon: "warning",
          confirmText: "Retry Issuance",
          cancelText: "Close",
          confirmButtonColor: "#d97706",
        });

        if (shouldRetry && currentIdempotencyKey) {
          return attemptIssuance(currentIdempotencyKey);
        }

        return null;
      }

      notification.error(getApiErrorMessage(error));
      return null;
    }
  };

  return attemptIssuance("");
};

export default runOfficialIssuanceAction;
