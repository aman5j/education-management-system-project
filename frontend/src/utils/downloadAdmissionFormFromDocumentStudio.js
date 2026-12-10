import documentDesignService from "../services/documentDesignService";
import { loadAdmissionPreviewData } from "../document-studio/providers/admissionFormProvider";
import {
  NO_ACTIVE_DEFAULT_ADMISSION_DESIGN_ERROR,
  createAdmissionFormPdfDownloader,
} from "../document-studio/providers/admissionFormPdfDownloader";

export { NO_ACTIVE_DEFAULT_ADMISSION_DESIGN_ERROR };

export const downloadAdmissionFormFromDocumentStudio =
  createAdmissionFormPdfDownloader({
    getDesignsFn: (params) => documentDesignService.getDesigns(params),
    getDesignFn: (id) => documentDesignService.getDesign(id),
    loadAdmissionPreviewDataFn: (admissionId) =>
      loadAdmissionPreviewData(admissionId),
  });

export default downloadAdmissionFormFromDocumentStudio;
