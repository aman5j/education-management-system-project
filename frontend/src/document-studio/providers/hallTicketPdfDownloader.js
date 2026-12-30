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

export const NO_ACTIVE_DEFAULT_HALL_TICKET_DESIGN_ERROR =
  "No Active Default Hall Ticket design found. Open Document Studio, activate a Hall Ticket design, and select Set Default.";

export const CANCELLED_HALL_TICKET_ERROR =
  "A cancelled hall ticket cannot be downloaded as a valid ticket.";

export const INACTIVE_HALL_TICKET_ERROR =
  "Only Active hall tickets can be downloaded through Document Studio.";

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

export const extractHallTicketId = (ticketOrId) => {
  if (typeof ticketOrId === "string") {
    return normalizeId(ticketOrId);
  }
  return normalizeId(ticketOrId?._id || ticketOrId?.id);
};

export const selectActiveDefaultHallTicketDesign = (designs = []) => {
  if (!Array.isArray(designs)) return null;

  return (
    designs.find(
      (item) =>
        item &&
        item.documentType === "hallTicket" &&
        item.status === "Active" &&
        item.isDefault === true &&
        Boolean(extractDesignId(item))
    ) || null
  );
};

export const buildHallTicketPdfFileBaseName = ({
  previewData,
  hallTicket,
} = {}) => {
  const previewNumber = previewData?.summary?.hallTicketNo;
  const fallbackNumber = hallTicket?.hallTicketNo;
  const rawNumber =
    previewNumber && previewNumber !== "—"
      ? previewNumber
      : fallbackNumber || "ticket";

  const safeNumber =
    String(rawNumber)
      .trim()
      .replace(/[^a-z0-9_-]+/gi, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 80) || "ticket";

  return `Hall-Ticket-${safeNumber}`;
};

const defaultCreateCanvasElement = () => {
  if (typeof document === "undefined") {
    throw new Error("PDF generation requires a browser document environment.");
  }

  return document.createElement("canvas");
};

const loadAndValidateHallTicketDesignAndData = async ({
  ticketOrId,
  getDesignsFn,
  getDesignFn,
  loadHallTicketPreviewDataFn,
  requireOfficialQrPlaceholder = false,
}) => {
  const hallTicketId = extractHallTicketId(ticketOrId);
  if (!hallTicketId) {
    throw new Error("Hall ticket ID is required to download the Hall Ticket.");
  }

  if (
    ticketOrId &&
    typeof ticketOrId === "object" &&
    ticketOrId.status === "Cancelled"
  ) {
    throw new Error(CANCELLED_HALL_TICKET_ERROR);
  }

  if (
    ticketOrId &&
    typeof ticketOrId === "object" &&
    ticketOrId.status &&
    ticketOrId.status !== "Active"
  ) {
    throw new Error(INACTIVE_HALL_TICKET_ERROR);
  }

  const [listOutcome, previewOutcome] = await Promise.allSettled([
    getDesignsFn({
      documentType: "hallTicket",
      status: "Active",
    }),
    loadHallTicketPreviewDataFn(hallTicketId),
  ]);

  if (listOutcome.status === "rejected") {
    throw listOutcome.reason;
  }

  const listResponse = listOutcome.value;
  const candidates = extractDesignList(listResponse);
  const activeDefaultSummary =
    selectActiveDefaultHallTicketDesign(candidates);
  const selectedDesignId = extractDesignId(activeDefaultSummary);

  if (!selectedDesignId) {
    throw new Error(NO_ACTIVE_DEFAULT_HALL_TICKET_DESIGN_ERROR);
  }

  const detailResponse = await getDesignFn(selectedDesignId);
  const fullDesign = extractDesignDetail(detailResponse);
  const fullDesignId = extractDesignId(fullDesign);

  if (
    !fullDesign ||
    !fullDesignId ||
    fullDesign.documentType !== "hallTicket" ||
    fullDesign.status !== "Active" ||
    fullDesign.isDefault !== true
  ) {
    throw new Error(NO_ACTIVE_DEFAULT_HALL_TICKET_DESIGN_ERROR);
  }

  if (!validateCanvasDimensions(fullDesign.canvas)) {
    throw new Error(
      "The Active Default Hall Ticket design has invalid page dimensions. Open Document Studio and save valid dimensions."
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
      "The Active Default Hall Ticket design has no saved layout. Open Document Studio, design the hall ticket layout, and save it before downloading."
    );
  }

  if (requireOfficialQrPlaceholder) {
    assertDesignSupportsOfficialQr(fullDesign);
  }

  if (previewOutcome.status === "rejected") {
    throw previewOutcome.reason;
  }

  const previewData = previewOutcome.value;

  const serverStatus = previewData?.summary?.status;
  if (serverStatus === "Cancelled") {
    throw new Error(CANCELLED_HALL_TICKET_ERROR);
  }
  if (serverStatus !== "Active") {
    throw new Error(INACTIVE_HALL_TICKET_ERROR);
  }

  if (previewData?.relations && !previewData.relations.hasStudent) {
    throw new Error(
      "Hall ticket cannot be downloaded because the linked student record is missing."
    );
  }
  if (previewData?.relations && !previewData.relations.hasCourse) {
    throw new Error(
      "Hall ticket cannot be downloaded because the linked course record is missing."
    );
  }
  if (previewData?.relations && !previewData.relations.hasExam) {
    throw new Error(
      "Hall ticket cannot be downloaded because the linked examination record is missing."
    );
  }

  return {
    sourceRecordId: hallTicketId,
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
        previewData?.summary?.hallTicketNo !== "—"
          ? previewData?.summary?.hallTicketNo || ""
          : "",
      courseTitle: previewData?.summary?.courseTitle || "",
      instituteName: previewData?.values?.institute?.name || "",
    },
  };
};

export const createHallTicketOfficialPdfGenerator = ({
  getDesignsFn,
  getDesignFn,
  loadHallTicketPreviewDataFn,
  renderPreviewCanvasFn = renderDocumentPreviewCanvas,
  createPdfBlobFn = createDocumentPdfBlob,
  createCanvasElementFn = defaultCreateCanvasElement,
} = {}) => {
  if (
    typeof getDesignsFn !== "function" ||
    typeof getDesignFn !== "function" ||
    typeof loadHallTicketPreviewDataFn !== "function"
  ) {
    throw new Error(
      "Document design and hall ticket provider services are required."
    );
  }

  const prepareOfficialContext = (ticketOrId) =>
    loadAndValidateHallTicketDesignAndData({
      ticketOrId,
      getDesignsFn,
      getDesignFn,
      loadHallTicketPreviewDataFn,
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

    const fileBaseName = buildHallTicketPdfFileBaseName({
      previewData,
      hallTicket:
        typeof recordOrId === "object" && recordOrId !== null
          ? recordOrId
          : null,
    });
    const hallTicketNo = previewData?.summary?.hallTicketNo;
    const documentTitle =
      hallTicketNo && hallTicketNo !== "—"
        ? `${fullDesign.name || "Hall Ticket"} - ${hallTicketNo}`
        : fullDesign.name || "Hall Ticket";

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
      hallTicketNo: hallTicketNo || "",
      designSnapshot: context.designSnapshot,
      sourceSnapshot: context.sourceSnapshot,
    };
  };

  return {
    prepareOfficialContext,
    generateOfficialPdf,
  };
};

export const createHallTicketPdfDownloader = ({
  getDesignsFn,
  getDesignFn,
  loadHallTicketPreviewDataFn,
  renderPreviewCanvasFn = renderDocumentPreviewCanvas,
  createPdfBlobFn = createDocumentPdfBlob,
  downloadPdfBlobFn = downloadDocumentPdfBlob,
  createCanvasElementFn = defaultCreateCanvasElement,
} = {}) => {
  if (
    typeof getDesignsFn !== "function" ||
    typeof getDesignFn !== "function" ||
    typeof loadHallTicketPreviewDataFn !== "function"
  ) {
    throw new Error(
      "Document design and hall ticket provider services are required."
    );
  }

  const downloadPreview = async (ticketOrId) => {
    const { fullDesign, fullDesignId, previewData } =
      await loadAndValidateHallTicketDesignAndData({
        ticketOrId,
        getDesignsFn,
        getDesignFn,
        loadHallTicketPreviewDataFn,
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

      const fileBaseName = buildHallTicketPdfFileBaseName({
        previewData,
        hallTicket:
          typeof ticketOrId === "object" && ticketOrId !== null
            ? ticketOrId
            : null,
      });
      const hallTicketNo = previewData?.summary?.hallTicketNo;
      const documentTitle =
        hallTicketNo && hallTicketNo !== "—"
          ? `${fullDesign.name || "Hall Ticket"} - ${hallTicketNo}`
          : fullDesign.name || "Hall Ticket";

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
        hallTicketNo: hallTicketNo || "",
        designId: fullDesignId,
        designName: fullDesign.name || "Hall Ticket",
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

  const official = createHallTicketOfficialPdfGenerator({
    getDesignsFn,
    getDesignFn,
    loadHallTicketPreviewDataFn,
    renderPreviewCanvasFn,
    createPdfBlobFn,
    createCanvasElementFn,
  });

  downloadPreview.prepareOfficialContext = official.prepareOfficialContext;
  downloadPreview.generateOfficialPdf = official.generateOfficialPdf;

  return downloadPreview;
};

export default {
  NO_ACTIVE_DEFAULT_HALL_TICKET_DESIGN_ERROR,
  CANCELLED_HALL_TICKET_ERROR,
  INACTIVE_HALL_TICKET_ERROR,
  extractHallTicketId,
  selectActiveDefaultHallTicketDesign,
  buildHallTicketPdfFileBaseName,
  createHallTicketOfficialPdfGenerator,
  createHallTicketPdfDownloader,
};
