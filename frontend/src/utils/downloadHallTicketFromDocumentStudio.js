import documentDesignService from "../services/documentDesignService";
import { loadHallTicketPreviewData } from "../document-studio/providers/hallTicketProvider";
import {
  CANCELLED_HALL_TICKET_ERROR,
  INACTIVE_HALL_TICKET_ERROR,
  NO_ACTIVE_DEFAULT_HALL_TICKET_DESIGN_ERROR,
  createHallTicketPdfDownloader,
} from "../document-studio/providers/hallTicketPdfDownloader";

export const downloadHallTicketFromDocumentStudio =
  createHallTicketPdfDownloader({
    getDesignsFn: (params) => documentDesignService.getDesigns(params),
    getDesignFn: (id) => documentDesignService.getDesign(id),
    loadHallTicketPreviewDataFn: loadHallTicketPreviewData,
  });

export {
  NO_ACTIVE_DEFAULT_HALL_TICKET_DESIGN_ERROR,
  CANCELLED_HALL_TICKET_ERROR,
  INACTIVE_HALL_TICKET_ERROR,
};

export default downloadHallTicketFromDocumentStudio;
