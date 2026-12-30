import {
  cloneDocumentLayout,
  renderDocumentPreviewCanvas,
} from "../core/documentPreviewRenderer.js";
import {
  createDocumentPdfBlob,
  downloadDocumentPdfBlob,
} from "../core/documentPdfRenderer.js";
import {
  assertDesignSupportsOfficialQr,
  buildOfficialDesignSnapshot,
  renderAndBuildOfficialPdfBlob,
} from "../core/officialDesignHelper.js";

export const NO_ACTIVE_DEFAULT_ADMISSION_DESIGN_ERROR =
  "No Active Default Admission Form design found. Please open Document Studio, activate an Admission Form design, and set it as Default.";

const normalizeId = (value) => {
  if (typeof value === "string") return value.trim();
  if (value === null || value === undefined) return "";
  return String(value).trim();
};

export const extractAdmissionRecordId = (admission) =>
  normalizeId(admission?._id || admission?.id);

export const selectActiveDefaultAdmissionDesign = (designs = []) => {
  if (!Array.isArray(designs)) return null;

  return (
    designs.find(
      (item) =>
        item &&
        item.documentType === "admissionForm" &&
        item.status === "Active" &&
        item.isDefault === true
    ) || null
  );
};

export const buildAdmissionPdfFileBaseName = ({ previewData, admission } = {}) => {
  const previewRoll = previewData?.summary?.rollNo;
  const fallbackRoll = admission?.student_id?.rollNo;
  const rawRoll =
    previewRoll && previewRoll !== "—"
      ? previewRoll
      : fallbackRoll || "student";

  const safeRollNo =
    String(rawRoll)
      .trim()
      .replace(/[^a-z0-9_-]+/gi, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 60) || "student";

  return `Admission-Form-${safeRollNo}`;
};

const defaultCreateCanvasElement = () => {
  if (typeof document === "undefined") {
    throw new Error("PDF generation requires a browser document environment.");
  }

  return document.createElement("canvas");
};

const loadAndValidateAdmissionDesignAndData = async ({
  admission,
  getDesignsFn,
  getDesignFn,
  loadAdmissionPreviewDataFn,
  requireOfficialQrPlaceholder = false,
}) => {
  const admissionId = extractAdmissionRecordId(admission);
  if (!admissionId) {
    throw new Error("Admission ID is required to download the Admission Form.");
  }

  const [listOutcome, previewOutcome] = await Promise.allSettled([
    getDesignsFn({
      documentType: "admissionForm",
      status: "Active",
    }),
    loadAdmissionPreviewDataFn(admissionId),
  ]);

  if (listOutcome.status === "rejected") {
    throw listOutcome.reason;
  }

  const listResponse = listOutcome.value;
  const candidates = Array.isArray(listResponse?.data)
    ? listResponse.data
    : [];
  const activeDefaultSummary = selectActiveDefaultAdmissionDesign(candidates);

  if (!activeDefaultSummary?.id) {
    throw new Error(NO_ACTIVE_DEFAULT_ADMISSION_DESIGN_ERROR);
  }

  const detailResponse = await getDesignFn(activeDefaultSummary.id);
  const fullDesign = detailResponse?.data || null;

  if (
    !fullDesign ||
    fullDesign.documentType !== "admissionForm" ||
    fullDesign.status !== "Active" ||
    fullDesign.isDefault !== true
  ) {
    throw new Error(NO_ACTIVE_DEFAULT_ADMISSION_DESIGN_ERROR);
  }

  if (
    !fullDesign.layout ||
    typeof fullDesign.layout !== "object" ||
    !fullDesign.layout.fabric ||
    typeof fullDesign.layout.fabric !== "object"
  ) {
    throw new Error(
      "The Active Default Admission Form design has no saved layout. Open Document Studio, edit the template, and save it before downloading."
    );
  }

  if (requireOfficialQrPlaceholder) {
    assertDesignSupportsOfficialQr(fullDesign);
  }

  if (previewOutcome.status === "rejected") {
    throw previewOutcome.reason;
  }

  const previewData = previewOutcome.value;

  return {
    sourceRecordId: admissionId,
    fullDesign,
    previewData,
    designSnapshot: buildOfficialDesignSnapshot(fullDesign),
    sourceSnapshot: {
      recipientName:
        previewData?.summary?.studentName !== "—"
          ? previewData?.summary?.studentName || ""
          : "",
      recipientCode:
        previewData?.summary?.rollNo !== "—"
          ? previewData?.summary?.rollNo || ""
          : "",
      documentNumber:
        previewData?.summary?.rollNo !== "—"
          ? previewData?.summary?.rollNo || ""
          : "",
      courseTitle: previewData?.summary?.courseTitle || "",
      instituteName: previewData?.values?.institute?.name || "",
    },
  };
};

export const createAdmissionFormOfficialPdfGenerator = ({
  getDesignsFn,
  getDesignFn,
  loadAdmissionPreviewDataFn,
  renderPreviewCanvasFn = renderDocumentPreviewCanvas,
  createPdfBlobFn = createDocumentPdfBlob,
  createCanvasElementFn = defaultCreateCanvasElement,
} = {}) => {
  if (
    typeof getDesignsFn !== "function" ||
    typeof getDesignFn !== "function" ||
    typeof loadAdmissionPreviewDataFn !== "function"
  ) {
    throw new Error(
      "Document design and admission preview services are required."
    );
  }

  const prepareOfficialContext = (admissionOrId) =>
    loadAndValidateAdmissionDesignAndData({
      admission:
        typeof admissionOrId === "string"
          ? { _id: admissionOrId }
          : admissionOrId,
      getDesignsFn,
      getDesignFn,
      loadAdmissionPreviewDataFn,
      requireOfficialQrPlaceholder: true,
    });

  const generateOfficialPdf = async ({
    recordOrId,
    preloadedContext = null,
    officialVerification,
  } = {}) => {
    const context =
      preloadedContext || (await prepareOfficialContext(recordOrId));
    const { fullDesign, previewData } = context;

    const fileBaseName = buildAdmissionPdfFileBaseName({
      previewData,
      admission: typeof recordOrId === "object" ? recordOrId : null,
    });
    const studentName = previewData?.summary?.studentName;
    const documentTitle =
      studentName && studentName !== "—"
        ? `${fullDesign.name || "Admission Form"} - ${studentName}`
        : fullDesign.name || "Admission Form";

    const result = await renderAndBuildOfficialPdfBlob({
      design: fullDesign,
      tokenValues: previewData.tokenValues,
      fileBaseName,
      documentTitle,
      officialVerification,
      renderPreviewCanvasFn,
      createPdfBlobFn,
      createCanvasElementFn,
      sourceWarnings: previewData.warnings || [],
    });

    return {
      ...result,
      designSnapshot: context.designSnapshot,
      sourceSnapshot: context.sourceSnapshot,
    };
  };

  return {
    prepareOfficialContext,
    generateOfficialPdf,
  };
};

export const createAdmissionFormPdfDownloader = ({
  getDesignsFn,
  getDesignFn,
  loadAdmissionPreviewDataFn,
  renderPreviewCanvasFn = renderDocumentPreviewCanvas,
  createPdfBlobFn = createDocumentPdfBlob,
  downloadPdfBlobFn = downloadDocumentPdfBlob,
  createCanvasElementFn = defaultCreateCanvasElement,
} = {}) => {
  if (
    typeof getDesignsFn !== "function" ||
    typeof getDesignFn !== "function" ||
    typeof loadAdmissionPreviewDataFn !== "function"
  ) {
    throw new Error(
      "Document design and admission preview services are required."
    );
  }

  const downloadPreview = async (admission) => {
    const { fullDesign, previewData } =
      await loadAndValidateAdmissionDesignAndData({
        admission,
        getDesignsFn,
        getDesignFn,
        loadAdmissionPreviewDataFn,
        requireOfficialQrPlaceholder: false,
      });

    const designSnapshot = {
      ...fullDesign,
      canvas: fullDesign.canvas ? { ...fullDesign.canvas } : undefined,
      layout: cloneDocumentLayout(fullDesign.layout),
    };

    let canvasElement = null;
    let rendered = null;

    try {
      canvasElement = createCanvasElementFn();

      rendered = await renderPreviewCanvasFn({
        canvasElement,
        design: designSnapshot,
        tokenValues: previewData.tokenValues,
        verificationMode: "preview",
      });

      const fileBaseName = buildAdmissionPdfFileBaseName({
        previewData,
        admission,
      });
      const studentName = previewData?.summary?.studentName;
      const documentTitle =
        studentName && studentName !== "—"
          ? `${fullDesign.name || "Admission Form"} - ${studentName}`
          : fullDesign.name || "Admission Form";

      const pdfBlob = await createPdfBlobFn({
        canvas: rendered.canvas,
        fileName: fileBaseName,
        documentTitle,
        multiplier: 3,
        imageFormat: "jpeg",
        imageQuality: 0.89,
      });

      downloadPdfBlobFn(pdfBlob, fileBaseName);

      return {
        fileName: `${fileBaseName}.pdf`,
        designId: fullDesign.id,
        designName: fullDesign.name || "Admission Form",
        designVersion: fullDesign.version || 1,
        warnings: [
          ...(previewData.warnings || []),
          ...(rendered.warnings || []),
        ],
        verificationPreviewOnly: true,
      };
    } finally {
      try {
        rendered?.canvas?.dispose?.();
      } finally {
        canvasElement?.remove?.();
      }
    }
  };

  const official = createAdmissionFormOfficialPdfGenerator({
    getDesignsFn,
    getDesignFn,
    loadAdmissionPreviewDataFn,
    renderPreviewCanvasFn,
    createPdfBlobFn,
    createCanvasElementFn,
  });

  downloadPreview.prepareOfficialContext = official.prepareOfficialContext;
  downloadPreview.generateOfficialPdf = official.generateOfficialPdf;

  return downloadPreview;
};

export default {
  NO_ACTIVE_DEFAULT_ADMISSION_DESIGN_ERROR,
  extractAdmissionRecordId,
  selectActiveDefaultAdmissionDesign,
  buildAdmissionPdfFileBaseName,
  createAdmissionFormOfficialPdfGenerator,
  createAdmissionFormPdfDownloader,
};
