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

export const NO_ACTIVE_DEFAULT_STUDENT_ID_CARD_DESIGN_ERROR =
  "No Active Default Student ID Card design found. Open Document Studio, activate your Student ID Card design, and select Set Default.";

const normalizeId = (value) => {
  if (typeof value === "string") return value.trim();
  if (value === null || value === undefined) return "";
  return String(value).trim();
};

const extractDesignId = (design) => normalizeId(design?.id || design?._id);

const extractDesignList = (response) => {
  if (Array.isArray(response?.data?.data)) return response.data.data;
  if (Array.isArray(response?.data)) return response.data;
  if (Array.isArray(response)) return response;
  return [];
};

const extractDesignDetail = (response) => {
  if (
    response?.data &&
    typeof response.data === "object" &&
    !Array.isArray(response.data)
  ) {
    if (
      response.data.data &&
      typeof response.data.data === "object" &&
      !Array.isArray(response.data.data)
    ) {
      return response.data.data;
    }
    if (response.data.id || response.data._id || response.data.documentType) {
      return response.data;
    }
  }
  if (response && typeof response === "object" && (response.id || response._id)) {
    return response;
  }
  return null;
};

const validateCanvasDimensions = (canvas) => {
  const width = Number(canvas?.width);
  const height = Number(canvas?.height);

  return (
    Number.isFinite(width) &&
    Number.isFinite(height) &&
    width >= 100 &&
    height >= 100 &&
    width <= 5000 &&
    height <= 5000
  );
};

export const extractAdmissionIdForIdCard = (admissionOrId) => {
  if (typeof admissionOrId === "string") {
    return normalizeId(admissionOrId);
  }
  return normalizeId(admissionOrId?._id || admissionOrId?.id);
};

export const selectActiveDefaultStudentIdCardDesign = (designs = []) => {
  if (!Array.isArray(designs)) return null;

  return (
    designs.find(
      (item) =>
        item &&
        item.documentType === "studentIdCard" &&
        item.status === "Active" &&
        item.isDefault === true &&
        Boolean(extractDesignId(item))
    ) || null
  );
};

export const buildStudentIdCardPdfFileBaseName = ({
  previewData,
  admission,
} = {}) => {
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

  return `Student-ID-${safeRollNo}`;
};

const defaultCreateCanvasElement = () => {
  if (typeof document === "undefined") {
    throw new Error("PDF generation requires a browser document environment.");
  }

  return document.createElement("canvas");
};

const loadAndValidateIdCardDesignAndData = async ({
  admissionOrId,
  getDesignsFn,
  getDesignFn,
  loadStudentIdCardPreviewDataFn,
  requireOfficialQrPlaceholder = false,
}) => {
  const admissionId = extractAdmissionIdForIdCard(admissionOrId);
  if (!admissionId) {
    throw new Error("Admission ID is required to download the Student ID Card.");
  }

  const [listOutcome, previewOutcome] = await Promise.allSettled([
    getDesignsFn({
      documentType: "studentIdCard",
      status: "Active",
    }),
    loadStudentIdCardPreviewDataFn(admissionId),
  ]);

  if (listOutcome.status === "rejected") {
    throw listOutcome.reason;
  }

  const listResponse = listOutcome.value;
  const candidates = extractDesignList(listResponse);
  const activeDefaultSummary =
    selectActiveDefaultStudentIdCardDesign(candidates);
  const selectedDesignId = extractDesignId(activeDefaultSummary);

  if (!selectedDesignId) {
    throw new Error(NO_ACTIVE_DEFAULT_STUDENT_ID_CARD_DESIGN_ERROR);
  }

  const detailResponse = await getDesignFn(selectedDesignId);
  const fullDesign = extractDesignDetail(detailResponse);
  const fullDesignId = extractDesignId(fullDesign);

  if (
    !fullDesign ||
    !fullDesignId ||
    fullDesign.documentType !== "studentIdCard" ||
    fullDesign.status !== "Active" ||
    fullDesign.isDefault !== true
  ) {
    throw new Error(NO_ACTIVE_DEFAULT_STUDENT_ID_CARD_DESIGN_ERROR);
  }

  if (!validateCanvasDimensions(fullDesign.canvas)) {
    throw new Error(
      "The Active Default Student ID Card design has invalid page dimensions. Open Document Studio and save valid dimensions."
    );
  }

  if (
    !fullDesign.layout ||
    typeof fullDesign.layout !== "object" ||
    Array.isArray(fullDesign.layout) ||
    !fullDesign.layout.fabric ||
    typeof fullDesign.layout.fabric !== "object" ||
    !Array.isArray(fullDesign.layout.fabric.objects)
  ) {
    throw new Error(
      "The Active Default Student ID Card design has no saved layout. Open Document Studio, design the ID card layout, and save it before downloading."
    );
  }

  if (requireOfficialQrPlaceholder) {
    assertDesignSupportsOfficialQr(fullDesign);
  }

  if (previewOutcome.status === "rejected") {
    throw previewOutcome.reason;
  }

  const previewData = previewOutcome.value;

  if (previewData?.relations && !previewData.relations.hasStudent) {
    throw new Error(
      "Student ID Card cannot be generated because the linked student record is missing."
    );
  }

  return {
    sourceRecordId: admissionId,
    fullDesign: { ...fullDesign, id: fullDesignId },
    fullDesignId,
    previewData,
    designSnapshot: buildOfficialDesignSnapshot({
      ...fullDesign,
      id: fullDesignId,
    }),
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
      extraSummary: {
        batchName: previewData?.summary?.batchName || "",
      },
    },
  };
};

export const createStudentIdCardOfficialPdfGenerator = ({
  getDesignsFn,
  getDesignFn,
  loadStudentIdCardPreviewDataFn,
  renderPreviewCanvasFn = renderDocumentPreviewCanvas,
  createPdfBlobFn = createDocumentPdfBlob,
  createCanvasElementFn = defaultCreateCanvasElement,
} = {}) => {
  if (
    typeof getDesignsFn !== "function" ||
    typeof getDesignFn !== "function" ||
    typeof loadStudentIdCardPreviewDataFn !== "function"
  ) {
    throw new Error(
      "Document design and student ID card provider services are required."
    );
  }

  const prepareOfficialContext = (admissionOrId) =>
    loadAndValidateIdCardDesignAndData({
      admissionOrId,
      getDesignsFn,
      getDesignFn,
      loadStudentIdCardPreviewDataFn,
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

    const fileBaseName = buildStudentIdCardPdfFileBaseName({
      previewData,
      admission:
        typeof recordOrId === "object" && recordOrId !== null
          ? recordOrId
          : null,
    });
    const studentName = previewData?.summary?.studentName;
    const documentTitle =
      studentName && studentName !== "—"
        ? `${fullDesign.name || "Student ID Card"} - ${studentName}`
        : fullDesign.name || "Student ID Card";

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

export const createStudentIdCardPdfDownloader = ({
  getDesignsFn,
  getDesignFn,
  loadStudentIdCardPreviewDataFn,
  renderPreviewCanvasFn = renderDocumentPreviewCanvas,
  createPdfBlobFn = createDocumentPdfBlob,
  downloadPdfBlobFn = downloadDocumentPdfBlob,
  createCanvasElementFn = defaultCreateCanvasElement,
} = {}) => {
  if (
    typeof getDesignsFn !== "function" ||
    typeof getDesignFn !== "function" ||
    typeof loadStudentIdCardPreviewDataFn !== "function"
  ) {
    throw new Error(
      "Document design and student ID card provider services are required."
    );
  }

  const downloadPreview = async (admissionOrId) => {
    const { fullDesign, fullDesignId, previewData } =
      await loadAndValidateIdCardDesignAndData({
        admissionOrId,
        getDesignsFn,
        getDesignFn,
        loadStudentIdCardPreviewDataFn,
        requireOfficialQrPlaceholder: false,
      });

    const designSnapshot = {
      ...fullDesign,
      id: fullDesignId,
      canvas: { ...fullDesign.canvas },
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

      const fileBaseName = buildStudentIdCardPdfFileBaseName({
        previewData,
        admission:
          typeof admissionOrId === "object" && admissionOrId !== null
            ? admissionOrId
            : null,
      });
      const studentName = previewData?.summary?.studentName;
      const documentTitle =
        studentName && studentName !== "—"
          ? `${fullDesign.name || "Student ID Card"} - ${studentName}`
          : fullDesign.name || "Student ID Card";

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
        designId: fullDesignId,
        designName: fullDesign.name || "Student ID Card",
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

  const official = createStudentIdCardOfficialPdfGenerator({
    getDesignsFn,
    getDesignFn,
    loadStudentIdCardPreviewDataFn,
    renderPreviewCanvasFn,
    createPdfBlobFn,
    createCanvasElementFn,
  });

  downloadPreview.prepareOfficialContext = official.prepareOfficialContext;
  downloadPreview.generateOfficialPdf = official.generateOfficialPdf;

  return downloadPreview;
};

export default {
  NO_ACTIVE_DEFAULT_STUDENT_ID_CARD_DESIGN_ERROR,
  extractAdmissionIdForIdCard,
  selectActiveDefaultStudentIdCardDesign,
  buildStudentIdCardPdfFileBaseName,
  createStudentIdCardOfficialPdfGenerator,
  createStudentIdCardPdfDownloader,
};
