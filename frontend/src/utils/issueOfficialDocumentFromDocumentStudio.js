import documentDesignService from "../services/documentDesignService";
import documentIssuanceService from "../services/documentIssuanceService";
import certificateService from "../services/certificateService";
import { loadAdmissionPreviewData } from "../document-studio/providers/admissionFormProvider";
import { loadHallTicketPreviewData } from "../document-studio/providers/hallTicketProvider";
import { loadPaymentReceiptPreviewData } from "../document-studio/providers/paymentReceiptProvider";
import { loadStudentIdCardPreviewData } from "../document-studio/providers/studentIdCardProvider";
import { createAdmissionFormOfficialPdfGenerator } from "../document-studio/providers/admissionFormPdfDownloader";
import { createHallTicketOfficialPdfGenerator } from "../document-studio/providers/hallTicketPdfDownloader";
import { createPaymentReceiptOfficialPdfGenerator } from "../document-studio/providers/paymentReceiptPdfDownloader";
import { createStudentIdCardOfficialPdfGenerator } from "../document-studio/providers/studentIdCardPdfDownloader";
import { createDocumentIssuanceOrchestrator } from "../document-studio/core/documentIssuanceOrchestrator";
import { createCertificateOfficialPdfGenerator } from "../document-studio/providers/certificatePdfDownloader";

const getDesignsFn = (params) => documentDesignService.getDesigns(params);
const getDesignFn = (id) => documentDesignService.getDesign(id);

const defaultOrchestrator = createDocumentIssuanceOrchestrator({
  prepareDocumentIssuanceFn: (payload) =>
    documentIssuanceService.prepareDocumentIssuance(payload),
  uploadDocumentIssuanceArtifactFn: (issuanceId, blob, fileName) =>
    documentIssuanceService.uploadDocumentIssuanceArtifact(
      issuanceId,
      blob,
      fileName
    ),
  getDocumentIssuanceByIdFn: (issuanceId) =>
    documentIssuanceService.getDocumentIssuanceById(issuanceId),
  getDocumentIssuancePdfFn: (issuanceId) =>
    documentIssuanceService.getDocumentIssuancePdf(issuanceId),
  failDocumentIssuanceFn: (issuanceId, reason) =>
    documentIssuanceService.failDocumentIssuance(issuanceId, reason),
  invalidateDesignCacheFn: () => documentDesignService.invalidateCache(),
  officialGenerators: {

    certificate: createCertificateOfficialPdfGenerator({
      getCertificateContextFn: (id) =>
        certificateService.getDocumentStudioContext(id),
    }),
    
    admissionForm: createAdmissionFormOfficialPdfGenerator({
      getDesignsFn,
      getDesignFn,
      loadAdmissionPreviewDataFn: loadAdmissionPreviewData,
    }),
    paymentReceipt: createPaymentReceiptOfficialPdfGenerator({
      getDesignsFn,
      getDesignFn,
      loadPaymentReceiptPreviewDataFn: loadPaymentReceiptPreviewData,
    }),
    studentIdCard: createStudentIdCardOfficialPdfGenerator({
      getDesignsFn,
      getDesignFn,
      loadStudentIdCardPreviewDataFn: loadStudentIdCardPreviewData,
    }),
    hallTicket: createHallTicketOfficialPdfGenerator({
      getDesignsFn,
      getDesignFn,
      loadHallTicketPreviewDataFn: loadHallTicketPreviewData,
    }),
  },
});

export const issueOfficialDocumentFromDocumentStudio = (options) =>
  defaultOrchestrator.issueOfficialDocument(options);

export default issueOfficialDocumentFromDocumentStudio;
