import documentDesignService from "../services/documentDesignService";
import { loadPaymentReceiptPreviewData } from "../document-studio/providers/paymentReceiptProvider";
import {
  NO_ACTIVE_DEFAULT_PAYMENT_RECEIPT_DESIGN_ERROR,
  createPaymentReceiptPdfDownloader,
} from "../document-studio/providers/paymentReceiptPdfDownloader";

export { NO_ACTIVE_DEFAULT_PAYMENT_RECEIPT_DESIGN_ERROR };

export const downloadPaymentReceiptFromDocumentStudio =
  createPaymentReceiptPdfDownloader({
    getDesignsFn: (params) => documentDesignService.getDesigns(params),
    getDesignFn: (id) => documentDesignService.getDesign(id),
    loadPaymentReceiptPreviewDataFn: (paymentId) =>
      loadPaymentReceiptPreviewData(paymentId),
  });

export default downloadPaymentReceiptFromDocumentStudio;
