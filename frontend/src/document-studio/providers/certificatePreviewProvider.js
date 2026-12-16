import certificateService from "../../services/certificateService";
import certificateDesignService from "../../services/certificateDesignService";
import { getAssetUrl } from "../../utils/assetUrl";
import {
  EMPTY_FIELD_PLACEHOLDER,
  PREVIEW_VERIFICATION_CODE,
  PREVIEW_VERIFICATION_QR_LABEL,
  PREVIEW_VERIFICATION_URL,
  createCertificatePreviewProvider,
  formatCertificatePreviewDate,
  formatEligibleResultOption,
  normalizeCertificatePreviewData,
} from "./certificatePreviewMapper";

export {
  EMPTY_FIELD_PLACEHOLDER,
  PREVIEW_VERIFICATION_CODE,
  PREVIEW_VERIFICATION_QR_LABEL,
  PREVIEW_VERIFICATION_URL,
  createCertificatePreviewProvider,
  formatCertificatePreviewDate,
  formatEligibleResultOption,
  normalizeCertificatePreviewData,
};

export const resolveCertificateAssetUrl = (filePath) => {
  if (typeof filePath !== "string") return "";

  const trimmed = filePath.trim();
  if (!trimmed) return "";
  if (/^(javascript|vbscript):/i.test(trimmed)) return "";

  return getAssetUrl(trimmed) || "";
};

const defaultProvider = createCertificatePreviewProvider({
  getEligibleResultsFn: (params) =>
    certificateService.getEligibleResults(params),
  getPreviewDataFn: (resultId) =>
    certificateDesignService.getPreviewData(resultId),
  resolveAssetUrlFn: resolveCertificateAssetUrl,
});

export const fetchCertificateOptions = (options) =>
  defaultProvider.fetchCertificateOptions(options);

export const loadCertificatePreviewData = (resultId) =>
  defaultProvider.loadCertificatePreviewData(resultId);

export default {
  EMPTY_FIELD_PLACEHOLDER,
  PREVIEW_VERIFICATION_CODE,
  PREVIEW_VERIFICATION_URL,
  PREVIEW_VERIFICATION_QR_LABEL,
  formatCertificatePreviewDate,
  resolveCertificateAssetUrl,
  formatEligibleResultOption,
  normalizeCertificatePreviewData,
  fetchCertificateOptions,
  loadCertificatePreviewData,
};
