import {
  getHallTicket,
  getHallTickets,
} from "../../services/hallTicketService";
import instituteSettingsService from "../../services/instituteSettingsService";
import { getAssetUrl } from "../../utils/assetUrl";
import {
  EMPTY_FIELD_PLACEHOLDER,
  PREVIEW_VERIFICATION_CODE,
  PREVIEW_VERIFICATION_QR_LABEL,
  PREVIEW_VERIFICATION_URL,
  createHallTicketProvider,
  formatHallTicketDate,
  formatHallTicketNumber,
  formatHallTicketOption,
  formatHallTicketTime,
  normalizeHallTicketPreviewData,
} from "./hallTicketMapper";

export {
  EMPTY_FIELD_PLACEHOLDER,
  PREVIEW_VERIFICATION_CODE,
  PREVIEW_VERIFICATION_QR_LABEL,
  PREVIEW_VERIFICATION_URL,
  formatHallTicketDate,
  formatHallTicketNumber,
  formatHallTicketOption,
  formatHallTicketTime,
  normalizeHallTicketPreviewData,
};

export const resolveHallTicketAssetUrl = (filePath) => {
  if (typeof filePath !== "string") return "";

  const trimmed = filePath.trim();
  if (!trimmed) return "";
  if (/^(javascript|vbscript):/i.test(trimmed)) return "";

  return getAssetUrl(trimmed) || "";
};

const defaultProvider = createHallTicketProvider({
  getHallTicketsFn: getHallTickets,
  getHallTicketFn: getHallTicket,
  getSettingsFn: () => instituteSettingsService.getSettings(),
  resolveAssetUrlFn: resolveHallTicketAssetUrl,
});

export const fetchHallTicketOptions = (options) =>
  defaultProvider.fetchHallTicketOptions(options);

export const loadHallTicketPreviewData = (hallTicketId) =>
  defaultProvider.loadHallTicketPreviewData(hallTicketId);

export default {
  EMPTY_FIELD_PLACEHOLDER,
  PREVIEW_VERIFICATION_CODE,
  PREVIEW_VERIFICATION_URL,
  PREVIEW_VERIFICATION_QR_LABEL,
  formatHallTicketDate,
  formatHallTicketTime,
  formatHallTicketNumber,
  resolveHallTicketAssetUrl,
  formatHallTicketOption,
  normalizeHallTicketPreviewData,
  fetchHallTicketOptions,
  loadHallTicketPreviewData,
};
