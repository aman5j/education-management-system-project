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

export const NO_ACTIVE_DEFAULT_PAYMENT_RECEIPT_DESIGN_ERROR =
  "No Active Default Payment Receipt design found. Open Document Studio, activate your Payment Receipt design, and select Set Default.";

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
  if (response?.data && typeof response.data === "object" && !Array.isArray(response.data)) {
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

export const extractPaymentRecordId = (paymentOrId) => {
  if (typeof paymentOrId === "string") {
    return normalizeId(paymentOrId);
  }
  return normalizeId(paymentOrId?._id || paymentOrId?.id);
};

export const selectActiveDefaultPaymentReceiptDesign = (designs = []) => {
  if (!Array.isArray(designs)) return null;

  return (
    designs.find(
      (item) =>
        item &&
        item.documentType === "paymentReceipt" &&
        item.status === "Active" &&
        item.isDefault === true &&
        Boolean(extractDesignId(item))
    ) || null
  );
};

export const buildPaymentReceiptPdfFileBaseName = ({
  previewData,
  receiptNo,
} = {}) => {
  const previewReceiptNo = previewData?.summary?.receiptNo;
  const rawReceiptNo =
    previewReceiptNo && previewReceiptNo !== "—"
      ? previewReceiptNo
      : receiptNo || "receipt";

  const safeReceiptNo =
    String(rawReceiptNo)
      .trim()
      .replace(/[^a-z0-9_-]+/gi, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 80) || "receipt";

  return `Payment-Receipt-${safeReceiptNo}`;
};

const defaultCreateCanvasElement = () => {
  if (typeof document === "undefined") {
    throw new Error("PDF generation requires a browser document environment.");
  }

  return document.createElement("canvas");
};

const loadAndValidatePaymentReceiptDesignAndData = async ({
  paymentOrId,
  getDesignsFn,
  getDesignFn,
  loadPaymentReceiptPreviewDataFn,
  requireOfficialQrPlaceholder = false,
}) => {
  const paymentId = extractPaymentRecordId(paymentOrId);
  if (!paymentId) {
    throw new Error("Payment ID is required to download the Payment Receipt.");
  }

  const [listOutcome, previewOutcome] = await Promise.allSettled([
    getDesignsFn({
      documentType: "paymentReceipt",
      status: "Active",
    }),
    loadPaymentReceiptPreviewDataFn(paymentId),
  ]);

  if (listOutcome.status === "rejected") {
    throw listOutcome.reason;
  }

  const listResponse = listOutcome.value;
  const candidates = extractDesignList(listResponse);
  const activeDefaultSummary =
    selectActiveDefaultPaymentReceiptDesign(candidates);
  const selectedDesignId = extractDesignId(activeDefaultSummary);

  if (!selectedDesignId) {
    throw new Error(NO_ACTIVE_DEFAULT_PAYMENT_RECEIPT_DESIGN_ERROR);
  }

  const detailResponse = await getDesignFn(selectedDesignId);
  const fullDesign = extractDesignDetail(detailResponse);
  const fullDesignId = extractDesignId(fullDesign);

  if (
    !fullDesign ||
    !fullDesignId ||
    fullDesign.documentType !== "paymentReceipt" ||
    fullDesign.status !== "Active" ||
    fullDesign.isDefault !== true
  ) {
    throw new Error(NO_ACTIVE_DEFAULT_PAYMENT_RECEIPT_DESIGN_ERROR);
  }

  if (!validateCanvasDimensions(fullDesign.canvas)) {
    throw new Error(
      "The Active Default Payment Receipt design has invalid page dimensions. Open Document Studio and save valid dimensions."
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
      "The Active Default Payment Receipt design has no saved layout. Open Document Studio, design the receipt layout, and save it before downloading."
    );
  }

  if (requireOfficialQrPlaceholder) {
    assertDesignSupportsOfficialQr(fullDesign);
  }

  if (previewOutcome.status === "rejected") {
    throw previewOutcome.reason;
  }

  const previewData = previewOutcome.value;

  if (
    previewData?.relations &&
    (!previewData.relations.hasStudent || !previewData.relations.hasAdmission)
  ) {
    throw new Error(
      "Payment receipt cannot be generated because the linked student or admission record is missing."
    );
  }

  return {
    sourceRecordId: paymentId,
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
        previewData?.summary?.receiptNo !== "—"
          ? previewData?.summary?.receiptNo || ""
          : "",
      courseTitle: previewData?.summary?.courseTitle || "",
      instituteName: previewData?.values?.institute?.name || "",
    },
  };
};

export const createPaymentReceiptOfficialPdfGenerator = ({
  getDesignsFn,
  getDesignFn,
  loadPaymentReceiptPreviewDataFn,
  renderPreviewCanvasFn = renderDocumentPreviewCanvas,
  createPdfBlobFn = createDocumentPdfBlob,
  createCanvasElementFn = defaultCreateCanvasElement,
} = {}) => {
  if (
    typeof getDesignsFn !== "function" ||
    typeof getDesignFn !== "function" ||
    typeof loadPaymentReceiptPreviewDataFn !== "function"
  ) {
    throw new Error(
      "Document design and payment receipt provider services are required."
    );
  }

  const prepareOfficialContext = (paymentOrId) =>
    loadAndValidatePaymentReceiptDesignAndData({
      paymentOrId,
      getDesignsFn,
      getDesignFn,
      loadPaymentReceiptPreviewDataFn,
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

    const fileBaseName = buildPaymentReceiptPdfFileBaseName({ previewData });
    const receiptNo =
      previewData?.summary?.receiptNo && previewData.summary.receiptNo !== "—"
        ? previewData.summary.receiptNo
        : "Receipt";
    const documentTitle = `${fullDesign.name || "Payment Receipt"} - ${receiptNo}`;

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
      receiptNo,
      designSnapshot: context.designSnapshot,
      sourceSnapshot: context.sourceSnapshot,
    };
  };

  return {
    prepareOfficialContext,
    generateOfficialPdf,
  };
};

export const createPaymentReceiptPdfDownloader = ({
  getDesignsFn,
  getDesignFn,
  loadPaymentReceiptPreviewDataFn,
  renderPreviewCanvasFn = renderDocumentPreviewCanvas,
  createPdfBlobFn = createDocumentPdfBlob,
  downloadPdfBlobFn = downloadDocumentPdfBlob,
  createCanvasElementFn = defaultCreateCanvasElement,
} = {}) => {
  if (
    typeof getDesignsFn !== "function" ||
    typeof getDesignFn !== "function" ||
    typeof loadPaymentReceiptPreviewDataFn !== "function"
  ) {
    throw new Error(
      "Document design and payment receipt provider services are required."
    );
  }

  const downloadPreview = async (paymentOrId) => {
    const { fullDesign, fullDesignId, previewData } =
      await loadAndValidatePaymentReceiptDesignAndData({
        paymentOrId,
        getDesignsFn,
        getDesignFn,
        loadPaymentReceiptPreviewDataFn,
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

      const fileBaseName = buildPaymentReceiptPdfFileBaseName({
        previewData,
      });
      const receiptNo =
        previewData?.summary?.receiptNo && previewData.summary.receiptNo !== "—"
          ? previewData.summary.receiptNo
          : "Receipt";
      const documentTitle = `${fullDesign.name || "Payment Receipt"} - ${receiptNo}`;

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
        receiptNo,
        designId: fullDesignId,
        designName: fullDesign.name || "Payment Receipt",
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

  const official = createPaymentReceiptOfficialPdfGenerator({
    getDesignsFn,
    getDesignFn,
    loadPaymentReceiptPreviewDataFn,
    renderPreviewCanvasFn,
    createPdfBlobFn,
    createCanvasElementFn,
  });

  downloadPreview.prepareOfficialContext = official.prepareOfficialContext;
  downloadPreview.generateOfficialPdf = official.generateOfficialPdf;

  return downloadPreview;
};

export default {
  NO_ACTIVE_DEFAULT_PAYMENT_RECEIPT_DESIGN_ERROR,
  extractPaymentRecordId,
  selectActiveDefaultPaymentReceiptDesign,
  buildPaymentReceiptPdfFileBaseName,
  createPaymentReceiptOfficialPdfGenerator,
  createPaymentReceiptPdfDownloader,
};
