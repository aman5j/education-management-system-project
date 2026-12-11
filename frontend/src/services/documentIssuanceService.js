import api from "./api";
import {
  MAX_OFFICIAL_ISSUANCE_PDF_BYTES,
  createDocumentIssuanceService,
} from "./documentIssuanceClient";

export { MAX_OFFICIAL_ISSUANCE_PDF_BYTES, createDocumentIssuanceService };

const defaultService = createDocumentIssuanceService({ apiClient: api });

export const prepareDocumentIssuance = (payload) =>
  defaultService.prepareDocumentIssuance(payload);
export const uploadDocumentIssuanceArtifact = (issuanceId, pdfBlob, fileName) =>
  defaultService.uploadDocumentIssuanceArtifact(issuanceId, pdfBlob, fileName);
export const getDocumentIssuanceHistory = (params) =>
  defaultService.getDocumentIssuanceHistory(params);
export const getDocumentIssuanceById = (issuanceId) =>
  defaultService.getDocumentIssuanceById(issuanceId);
export const getDocumentIssuancePdf = (issuanceId) =>
  defaultService.getDocumentIssuancePdf(issuanceId);
export const failDocumentIssuance = (issuanceId, failureReason) =>
  defaultService.failDocumentIssuance(issuanceId, failureReason);
export const revokeDocumentIssuance = (issuanceId, reason) =>
  defaultService.revokeDocumentIssuance(issuanceId, reason);

export default defaultService;
