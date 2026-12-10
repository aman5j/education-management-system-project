import { getAdmission, getAdmissions } from "../../services/admissionService";
import instituteSettingsService from "../../services/instituteSettingsService";
import { getAssetUrl } from "../../utils/assetUrl";
import {
  EMPTY_FIELD_PLACEHOLDER,
  PREVIEW_VERIFICATION_CODE,
  PREVIEW_VERIFICATION_QR_LABEL,
  PREVIEW_VERIFICATION_URL,
  createAdmissionFormProvider,
  formatAdmissionBoolean,
  formatAdmissionCurrency,
  formatAdmissionDate,
  formatAdmissionNumber,
  formatAdmissionOption,
  normalizeAdmissionPreviewData,
} from "./admissionFormMapper";

export {
  EMPTY_FIELD_PLACEHOLDER,
  PREVIEW_VERIFICATION_CODE,
  PREVIEW_VERIFICATION_QR_LABEL,
  PREVIEW_VERIFICATION_URL,
  formatAdmissionBoolean,
  formatAdmissionCurrency,
  formatAdmissionDate,
  formatAdmissionNumber,
  formatAdmissionOption,
  normalizeAdmissionPreviewData,
};

export const resolveAdmissionAssetUrl = (filePath) => {
  if (typeof filePath !== "string") return "";

  const trimmed = filePath.trim();
  if (!trimmed) return "";

  return getAssetUrl(trimmed) || "";
};

const defaultProvider = createAdmissionFormProvider({
  getAdmissionsFn: getAdmissions,
  getAdmissionFn: getAdmission,
  getSettingsFn: () => instituteSettingsService.getSettings(),
  resolveAssetUrlFn: resolveAdmissionAssetUrl,
});

export const fetchAdmissionOptions = (options) =>
  defaultProvider.fetchAdmissionOptions(options);

export const loadAdmissionPreviewData = (admissionId) =>
  defaultProvider.loadAdmissionPreviewData(admissionId);

export default {
  EMPTY_FIELD_PLACEHOLDER,
  PREVIEW_VERIFICATION_CODE,
  PREVIEW_VERIFICATION_URL,
  PREVIEW_VERIFICATION_QR_LABEL,
  formatAdmissionDate,
  resolveAdmissionAssetUrl,
  formatAdmissionOption,
  normalizeAdmissionPreviewData,
  fetchAdmissionOptions,
  loadAdmissionPreviewData,
};
