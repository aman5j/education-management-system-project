import { getAdmission, getAdmissions } from "../../services/admissionService";
import instituteSettingsService from "../../services/instituteSettingsService";
import { getAssetUrl } from "../../utils/assetUrl";
import {
  EMPTY_FIELD_PLACEHOLDER,
  PREVIEW_VERIFICATION_CODE,
  PREVIEW_VERIFICATION_QR_LABEL,
  PREVIEW_VERIFICATION_URL,
  createStudentIdCardProvider,
  formatStudentIdCardDate,
  formatStudentIdCardOption,
  normalizeStudentIdCardPreviewData,
} from "./studentIdCardMapper";

export {
  EMPTY_FIELD_PLACEHOLDER,
  PREVIEW_VERIFICATION_CODE,
  PREVIEW_VERIFICATION_QR_LABEL,
  PREVIEW_VERIFICATION_URL,
  formatStudentIdCardDate,
  formatStudentIdCardOption,
  normalizeStudentIdCardPreviewData,
};

export const resolveStudentIdCardAssetUrl = (filePath) => {
  if (typeof filePath !== "string") return "";

  const trimmed = filePath.trim();
  if (!trimmed) return "";

  return getAssetUrl(trimmed) || "";
};

const defaultProvider = createStudentIdCardProvider({
  getAdmissionsFn: getAdmissions,
  getAdmissionFn: getAdmission,
  getSettingsFn: () => instituteSettingsService.getSettings(),
  resolveAssetUrlFn: resolveStudentIdCardAssetUrl,
});

export const fetchStudentIdCardOptions = (options) =>
  defaultProvider.fetchStudentIdCardOptions(options);

export const loadStudentIdCardPreviewData = (admissionId) =>
  defaultProvider.loadStudentIdCardPreviewData(admissionId);

export default {
  EMPTY_FIELD_PLACEHOLDER,
  PREVIEW_VERIFICATION_CODE,
  PREVIEW_VERIFICATION_URL,
  PREVIEW_VERIFICATION_QR_LABEL,
  formatStudentIdCardDate,
  resolveStudentIdCardAssetUrl,
  formatStudentIdCardOption,
  normalizeStudentIdCardPreviewData,
  fetchStudentIdCardOptions,
  loadStudentIdCardPreviewData,
};
