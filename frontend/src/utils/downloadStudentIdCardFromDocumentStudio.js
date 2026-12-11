import documentDesignService from "../services/documentDesignService";
import { loadStudentIdCardPreviewData } from "../document-studio/providers/studentIdCardProvider";
import {
  NO_ACTIVE_DEFAULT_STUDENT_ID_CARD_DESIGN_ERROR,
  createStudentIdCardPdfDownloader,
} from "../document-studio/providers/studentIdCardPdfDownloader";

export { NO_ACTIVE_DEFAULT_STUDENT_ID_CARD_DESIGN_ERROR };

export const downloadStudentIdCardFromDocumentStudio =
  createStudentIdCardPdfDownloader({
    getDesignsFn: (params) => documentDesignService.getDesigns(params),
    getDesignFn: (id) => documentDesignService.getDesign(id),
    loadStudentIdCardPreviewDataFn: (admissionId) =>
      loadStudentIdCardPreviewData(admissionId),
  });

export default downloadStudentIdCardFromDocumentStudio;
