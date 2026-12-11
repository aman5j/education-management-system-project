import { getPayment, getPayments } from "../../services/paymentService";
import instituteSettingsService from "../../services/instituteSettingsService";
import { getAssetUrl } from "../../utils/assetUrl";
import {
  EMPTY_FIELD_PLACEHOLDER,
  PREVIEW_VERIFICATION_CODE,
  PREVIEW_VERIFICATION_QR_LABEL,
  PREVIEW_VERIFICATION_URL,
  createPaymentReceiptProvider,
  formatPaymentCurrency,
  formatPaymentDate,
  formatPaymentNumber,
  formatPaymentOption,
  normalizePaymentReceiptPreviewData,
} from "./paymentReceiptMapper";

export {
  EMPTY_FIELD_PLACEHOLDER,
  PREVIEW_VERIFICATION_CODE,
  PREVIEW_VERIFICATION_QR_LABEL,
  PREVIEW_VERIFICATION_URL,
  formatPaymentCurrency,
  formatPaymentDate,
  formatPaymentNumber,
  formatPaymentOption,
  normalizePaymentReceiptPreviewData,
};

export const resolvePaymentReceiptAssetUrl = (filePath) => {
  if (typeof filePath !== "string") return "";

  const trimmed = filePath.trim();
  if (!trimmed) return "";

  return getAssetUrl(trimmed) || "";
};

const defaultProvider = createPaymentReceiptProvider({
  getPaymentsFn: getPayments,
  getPaymentFn: getPayment,
  getSettingsFn: () => instituteSettingsService.getSettings(),
  resolveAssetUrlFn: resolvePaymentReceiptAssetUrl,
});

export const fetchPaymentOptions = (options) =>
  defaultProvider.fetchPaymentOptions(options);

export const loadPaymentReceiptPreviewData = (paymentId) =>
  defaultProvider.loadPaymentReceiptPreviewData(paymentId);

export default {
  EMPTY_FIELD_PLACEHOLDER,
  PREVIEW_VERIFICATION_CODE,
  PREVIEW_VERIFICATION_URL,
  PREVIEW_VERIFICATION_QR_LABEL,
  formatPaymentCurrency,
  formatPaymentDate,
  formatPaymentNumber,
  resolvePaymentReceiptAssetUrl,
  formatPaymentOption,
  normalizePaymentReceiptPreviewData,
  fetchPaymentOptions,
  loadPaymentReceiptPreviewData,
};
