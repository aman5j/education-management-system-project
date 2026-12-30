import {
  hasVisibleOfficialQrPlaceholder,
  renderDocumentPreviewCanvas,
} from "./documentPreviewRenderer.js";
import { createDocumentPdfBlob } from "./documentPdfRenderer.js";

export const buildOfficialDesignSnapshot = (fullDesign = {}) => ({
  documentDesignId: String(fullDesign.id || fullDesign._id || ""),
  designSource: "documentDesign",
  designNameSnapshot: String(fullDesign.name || "").trim(),
  designVersion: Number(fullDesign.version) || 1,
  orientation: fullDesign.orientation || "",
  canvas:
    fullDesign.canvas?.width && fullDesign.canvas?.height
      ? {
          width: Number(fullDesign.canvas.width),
          height: Number(fullDesign.canvas.height),
        }
      : undefined,
  rendererVersion: "5.7.11",
});

export const assertDesignSupportsOfficialQr = (fullDesign) => {
  if (!hasVisibleOfficialQrPlaceholder(fullDesign?.layout)) {
    throw new Error(
      "The Active Default design does not contain a visible Verification QR placeholder ({{verification.qr}}). Open Document Studio, add Verification QR to the template, and save it before issuing an official document."
    );
  }
};

export const renderAndBuildOfficialPdfBlob = async ({
  design,
  tokenValues,
  fileBaseName,
  documentTitle,
  officialVerification,
  renderPreviewCanvasFn = renderDocumentPreviewCanvas,
  createPdfBlobFn = createDocumentPdfBlob,
  createCanvasElementFn,
  sourceWarnings = [],
} = {}) => {
  if (
    !officialVerification ||
    typeof officialVerification.qrDataUrl !== "string" ||
    !/^data:image\//i.test(officialVerification.qrDataUrl.trim())
  ) {
    throw new Error(
      "Official verification QR code is required before generating an official PDF."
    );
  }

  assertDesignSupportsOfficialQr(design);

  const designId = String(design?.id || design?._id || "");
  const designSnapshot = buildOfficialDesignSnapshot(design);
  const isolatedDesign = {
    ...design,
    id: designId,
    canvas: design.canvas ? { ...design.canvas } : undefined,
    layout: design.layout,
  };

  let canvasElement = null;
  let rendered = null;

  try {
    canvasElement = createCanvasElementFn();

    rendered = await renderPreviewCanvasFn({
      canvasElement,
      design: isolatedDesign,
      tokenValues,
      verificationMode: "official",
      officialVerification,
      retina: false,
    });

    const blob = await createPdfBlobFn({
      canvas: rendered.canvas,
      fileName: fileBaseName,
      documentTitle,
      multiplier: 3,
      imageFormat: "jpeg",
      imageQuality: 0.89,
      ...(Array.isArray(rendered?.qrPlacements) &&
      rendered.qrPlacements.length > 0
        ? { qrOverlays: rendered.qrPlacements }
        : {}),
    });

    return {
      blob,
      fileName: `${fileBaseName}.pdf`,
      designId,
      designName: design.name || "Document",
      designVersion: design.version || 1,
      designSnapshot,
      warnings: [...sourceWarnings, ...(rendered.warnings || [])],
      verificationPreviewOnly: false,
    };
  } finally {
    try {
      rendered?.canvas?.dispose?.();
    } finally {
      canvasElement?.remove?.();
    }
  }
};
