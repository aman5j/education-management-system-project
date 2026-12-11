import toast from "react-hot-toast";
import { RecoverableIssuanceError } from "../document-studio/core/documentIssuanceOrchestrator";
import { issueOfficialDocumentFromDocumentStudio } from "./issueOfficialDocumentFromDocumentStudio";
import notification, { getApiErrorMessage } from "./notification";

const DOCUMENT_TYPE_LABELS = {
  paymentReceipt: "Payment Receipt",
  admissionForm: "Admission Form",
  studentIdCard: "Student ID Card",
  hallTicket: "Hall Ticket",
};

export const runOfficialIssuanceAction = async ({
  documentType,
  recordOrId,
  subjectLabel = "",
  onStepChange = null,
} = {}) => {
  const docLabel = DOCUMENT_TYPE_LABELS[documentType] || "Document";
  const targetText = subjectLabel ? ` for ${subjectLabel}` : "";

  const confirmed = await notification.confirm({
    title: `Issue official ${docLabel}?`,
    text: `This creates a permanent Document Issuance ledger record and official verification QR${targetText}. Stored PDFs remain verifiable until explicitly revoked. (Use Download Preview PDF if you only want an unissued preview copy.)`,
    icon: "info",
    confirmText: "Issue Official Document",
    cancelText: "Cancel",
    confirmButtonColor: "#1d4ed8",
  });

  if (!confirmed) {
    return null;
  }

  let currentIdempotencyKey = "";
  const toastId = `official-issuance-${documentType}-${Date.now()}`;

  const attemptIssuance = async (retryKey = "") => {
    toast.loading(`Preparing ${docLabel}...`, { id: toastId });

    try {
      const result = await issueOfficialDocumentFromDocumentStudio({
        documentType,
        recordOrId,
        idempotencyKey: retryKey,
        onProgress: ({ label }) => {
          onStepChange?.(label);
          toast.loading(`${docLabel}: ${label}...`, { id: toastId });
        },
      });

      toast.dismiss(toastId);
      notification.success(
        `Official ${docLabel} issued (${result.issuance?.issuanceNumber || "Issued"}) and downloaded from secure storage.`
      );
      return result;
    } catch (error) {
      toast.dismiss(toastId);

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
