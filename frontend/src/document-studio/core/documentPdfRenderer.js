import { jsPDF } from "jspdf";

import { getSafeMultiplier } from "../../pages/admin/certificate-designs/certificateCanvasUtils.js";

const MAX_PDF_BYTES = 25 * 1024 * 1024;
const POINTS_PER_PIXEL_AT_96_DPI = 72 / 96;

export const DEFAULT_PDF_MULTIPLIER = 3;
export const DEFAULT_PDF_IMAGE_FORMAT = "jpeg";
export const DEFAULT_PDF_IMAGE_QUALITY = 0.89;
export const MIN_PDF_IMAGE_QUALITY = 0.5;
export const MAX_PDF_IMAGE_QUALITY = 1.0;
export const SUPPORTED_PDF_IMAGE_FORMATS = Object.freeze(["jpeg", "png"]);

const MIME_BY_FORMAT = Object.freeze({
  jpeg: "image/jpeg",
  png: "image/png",
});

const JSPDF_FORMAT_BY_IMAGE_FORMAT = Object.freeze({
  jpeg: "JPEG",
  png: "PNG",
});

const validateCanvas = (canvas) => {
  if (
    !canvas ||
    typeof canvas.getWidth !== "function" ||
    typeof canvas.getHeight !== "function"
  ) {
    throw new Error("A rendered Fabric document canvas is required.");
  }

  const width = Number(canvas.getWidth());
  const height = Number(canvas.getHeight());

  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 100 ||
    height < 100 ||
    width > 5000 ||
    height > 5000
  ) {
    throw new Error("Document page dimensions are invalid.");
  }

  return {
    width,
    height,
  };
};

const safeFileName = (value) =>
  String(value || "document")
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "_")
    .replace(/\.pdf$/i, "")
    .slice(0, 120) || "document";

export const resolvePdfImageOptions = ({
  multiplier = DEFAULT_PDF_MULTIPLIER,
  imageFormat = DEFAULT_PDF_IMAGE_FORMAT,
  imageQuality = DEFAULT_PDF_IMAGE_QUALITY,
} = {}) => {
  if (typeof multiplier === "boolean") {
    throw new Error("PDF image quality multiplier must be between 1× and 4×.");
  }

  const requestedMultiplier = Number(multiplier);
  if (
    !Number.isFinite(requestedMultiplier) ||
    requestedMultiplier < 1 ||
    requestedMultiplier > 4
  ) {
    throw new Error("PDF image quality must be between 1× and 4×.");
  }

  const rawFormat = String(imageFormat ?? DEFAULT_PDF_IMAGE_FORMAT)
    .trim()
    .toLowerCase();
  const normalizedFormat = rawFormat === "jpg" ? "jpeg" : rawFormat;

  if (!SUPPORTED_PDF_IMAGE_FORMATS.includes(normalizedFormat)) {
    throw new Error(
      `Unsupported PDF image format "${imageFormat}". Supported formats are: jpeg, png.`
    );
  }

  if (typeof imageQuality === "boolean") {
    throw new Error(
      `PDF image quality must be a number between ${MIN_PDF_IMAGE_QUALITY} and ${MAX_PDF_IMAGE_QUALITY}.`
    );
  }

  const requestedQuality = Number(imageQuality);
  if (
    !Number.isFinite(requestedQuality) ||
    requestedQuality < MIN_PDF_IMAGE_QUALITY ||
    requestedQuality > MAX_PDF_IMAGE_QUALITY
  ) {
    throw new Error(
      `PDF image quality must be between ${MIN_PDF_IMAGE_QUALITY} and ${MAX_PDF_IMAGE_QUALITY}.`
    );
  }

  return {
    multiplier: requestedMultiplier,
    imageFormat: normalizedFormat,
    imageQuality: requestedQuality,
  };
};

const compositeOpaqueWhiteForJpeg = (sourceCanvas) => {
  if (
    !sourceCanvas ||
    typeof document === "undefined" ||
    typeof sourceCanvas.getContext !== "function"
  ) {
    return { exportCanvas: sourceCanvas, cleanupExtra: null };
  }

  const width = Number(sourceCanvas.width) || 0;
  const height = Number(sourceCanvas.height) || 0;
  if (width <= 0 || height <= 0) {
    return { exportCanvas: sourceCanvas, cleanupExtra: null };
  }

  const whiteCanvas = document.createElement("canvas");
  whiteCanvas.width = width;
  whiteCanvas.height = height;

  const ctx =
    typeof whiteCanvas.getContext === "function"
      ? whiteCanvas.getContext("2d")
      : null;

  if (!ctx || typeof whiteCanvas.toBlob !== "function") {
    whiteCanvas.width = 0;
    whiteCanvas.height = 0;
    return { exportCanvas: sourceCanvas, cleanupExtra: null };
  }

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(sourceCanvas, 0, 0);
  releaseCanvasBitmap(sourceCanvas);

  return {
    exportCanvas: whiteCanvas,
    cleanupExtra: () => {
      whiteCanvas.width = 0;
      whiteCanvas.height = 0;
    },
  };
};

const releaseCanvasBitmap = (target) => {
  if (!target) return;
  if (typeof target.width === "number") target.width = 0;
  if (typeof target.height === "number") target.height = 0;
};

const dataUrlToBlob = (dataUrl, expectedMime) => {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:")) {
    throw new Error("The canvas fallback returned an invalid data URL.");
  }

  const commaIndex = dataUrl.indexOf(",");
  if (commaIndex === -1) {
    throw new Error("The canvas fallback returned a malformed data URL.");
  }

  const header = dataUrl.slice(5, commaIndex);
  const body = dataUrl.slice(commaIndex + 1);
  const mime = header.split(";")[0]?.toLowerCase() || "";

  if (expectedMime === "image/jpeg" && mime && mime !== "image/jpeg") {
    throw new Error(
      `Expected JPEG encoding but browser fallback produced "${mime}".`
    );
  }

  if (!header.includes(";base64")) {
    const textBytes = new TextEncoder().encode(decodeURIComponent(body));
    return new Blob([textBytes], { type: mime || expectedMime });
  }

  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return new Blob([bytes], { type: mime || expectedMime });
};

export const canvasToPdfImageBlob = (
  canvas,
  {
    multiplier = DEFAULT_PDF_MULTIPLIER,
    imageFormat = DEFAULT_PDF_IMAGE_FORMAT,
    imageQuality = DEFAULT_PDF_IMAGE_QUALITY,
  } = {}
) => {
  const { width, height } = validateCanvas(canvas);
  const resolved = resolvePdfImageOptions({
    multiplier,
    imageFormat,
    imageQuality,
  });

  const safeMultiplier = getSafeMultiplier(
    { width, height },
    resolved.multiplier
  );
  const targetMime = MIME_BY_FORMAT[resolved.imageFormat];
  const qualityArg =
    resolved.imageFormat === "jpeg" ? resolved.imageQuality : undefined;

  return new Promise((resolve, reject) => {
    try {
      if (typeof canvas.toCanvasElement === "function") {
        const sourceCanvas = canvas.toCanvasElement(safeMultiplier);
        if (!sourceCanvas || typeof sourceCanvas.toBlob !== "function") {
          releaseCanvasBitmap(sourceCanvas);
          reject(new Error("Browser canvas could not export PDF image."));
          return;
        }

        const { exportCanvas, cleanupExtra } =
          resolved.imageFormat === "jpeg"
            ? compositeOpaqueWhiteForJpeg(sourceCanvas)
            : { exportCanvas: sourceCanvas, cleanupExtra: null };

        exportCanvas.toBlob(
          (blob) => {
            try {
              cleanupExtra?.();
              releaseCanvasBitmap(sourceCanvas);

              if (!(blob instanceof Blob) || blob.size === 0) {
                reject(
                  new Error(
                    `The browser could not create the ${resolved.imageFormat.toUpperCase()} image.`
                  )
                );
                return;
              }

              const actualType = String(blob.type || "").toLowerCase();
              if (
                resolved.imageFormat === "jpeg" &&
                actualType &&
                actualType !== "image/jpeg"
              ) {
                reject(
                  new Error(
                    `Expected image/jpeg encoding but browser produced "${actualType}".`
                  )
                );
                return;
              }

              resolve(blob);
            } catch (finishError) {
              reject(finishError);
            }
          },
          targetMime,
          qualityArg
        );

        return;
      }

      if (typeof canvas.toDataURL === "function") {
        const dataUrl = canvas.toDataURL({
          format: resolved.imageFormat,
          quality: resolved.imageFormat === "jpeg" ? resolved.imageQuality : 1,
          multiplier: safeMultiplier,
          enableRetinaScaling: false,
        });

        resolve(dataUrlToBlob(dataUrl, targetMime));
        return;
      }

      reject(new Error("Canvas export method is unavailable."));
    } catch (error) {
      reject(error);
    }
  });
};

const blobToImageBytes = async (blob) => {
  if (!(blob instanceof Blob)) {
    throw new Error("A valid image Blob is required.");
  }

  if (typeof blob.arrayBuffer === "function") {
    return new Uint8Array(await blob.arrayBuffer());
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(new Uint8Array(reader.result));
        return;
      }
      reject(new Error("Unable to read encoded PDF image bytes."));
    };
    reader.onerror = () => {
      reject(new Error("Unable to prepare encoded PDF image bytes."));
    };
    reader.readAsArrayBuffer(blob);
  });
};

const decodePngDataUrlBytes = (dataUrl) => {
  if (typeof dataUrl !== "string") return null;
  const trimmed = dataUrl.trim();
  const match = /^data:image\/png(?:;[^,]*)?;base64,(.+)$/i.exec(trimmed);
  if (!match?.[1]) return null;

  try {
    const binary = atob(match[1]);
    if (binary.length < 8) return null;
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    if (
      bytes[0] !== 0x89 ||
      bytes[1] !== 0x50 ||
      bytes[2] !== 0x4e ||
      bytes[3] !== 0x47
    ) {
      return null;
    }
    return bytes;
  } catch {
    return null;
  }
};

export const addLosslessQrOverlays = (pdf, qrOverlays) => {
  if (!Array.isArray(qrOverlays) || qrOverlays.length === 0) return;

  for (const overlay of qrOverlays) {
    if (!overlay || typeof overlay !== "object") continue;

    const angle = Number(overlay.angle) || 0;
    if (Math.abs(angle % 360) >= 0.01) continue;

    const x = Number(overlay.x);
    const y = Number(overlay.y);
    const width = Number(overlay.width);
    const height = Number(overlay.height);
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width <= 0 ||
      height <= 0
    ) {
      continue;
    }

    const pngBytes = decodePngDataUrlBytes(overlay.qrDataUrl);
    if (!pngBytes) continue;

    const xPt = x * POINTS_PER_PIXEL_AT_96_DPI;
    const yPt = y * POINTS_PER_PIXEL_AT_96_DPI;
    const wPt = width * POINTS_PER_PIXEL_AT_96_DPI;
    const hPt = height * POINTS_PER_PIXEL_AT_96_DPI;

    // Crisp opaque white backing ensures JPEG page bleed cannot reach the quiet zone.
    pdf.setFillColor(255, 255, 255);
    pdf.rect(xPt, yPt, wPt, hPt, "F");
    pdf.addImage(pngBytes, "PNG", xPt, yPt, wPt, hPt, undefined, "FAST");
  }
};

/**
 * Convert an already-rendered Fabric StaticCanvas into a PDF Blob.
 *
 * Defaults to 3x resolution encoded with JPEG compression (quality 0.89)
 * so single-page document PDFs stay compact while keeping text, photos,
 * and line art readable. Optional `qrOverlays` embed lossless PNG QR
 * graphics directly onto the PDF page to prevent JPEG artifacts on QR edges.
 */
export const createDocumentPdfBlob = async ({
  canvas,
  fileName = "document.pdf",
  documentTitle = "EMS Document",
  multiplier = DEFAULT_PDF_MULTIPLIER,
  imageFormat = DEFAULT_PDF_IMAGE_FORMAT,
  imageQuality = DEFAULT_PDF_IMAGE_QUALITY,
  encodeImageFn = null,
  qrOverlays = null,
} = {}) => {
  const { width, height } = validateCanvas(canvas);
  const resolved = resolvePdfImageOptions({
    multiplier,
    imageFormat,
    imageQuality,
  });

  const safeMultiplier = getSafeMultiplier(
    { width, height },
    resolved.multiplier
  );

  const imageBlob =
    typeof encodeImageFn === "function"
      ? await encodeImageFn(canvas, {
          multiplier: safeMultiplier,
          imageFormat: resolved.imageFormat,
          imageQuality: resolved.imageQuality,
        })
      : await canvasToPdfImageBlob(canvas, {
          multiplier: safeMultiplier,
          imageFormat: resolved.imageFormat,
          imageQuality: resolved.imageQuality,
        });

  const imageBytes = await blobToImageBytes(imageBlob);
  if (!imageBytes.byteLength) {
    throw new Error("The encoded PDF image is empty.");
  }

  const pageWidth = width * POINTS_PER_PIXEL_AT_96_DPI;
  const pageHeight = height * POINTS_PER_PIXEL_AT_96_DPI;

  const pdf = new jsPDF({
    orientation: width >= height ? "landscape" : "portrait",
    unit: "pt",
    format: [pageWidth, pageHeight],
    compress: true,
    precision: 12,
    putOnlyUsedFonts: true,
  });

  const title = safeFileName(documentTitle);
  safeFileName(fileName);

  pdf.setProperties({
    title,
    subject: "Education Management System document",
    creator: "Education Management System",
    author: "Education Management System",
  });

  // Preserve the exact canvas proportions without margins or distortion.
  pdf.addImage(
    imageBytes,
    JSPDF_FORMAT_BY_IMAGE_FORMAT[resolved.imageFormat],
    0,
    0,
    pageWidth,
    pageHeight,
    undefined,
    "FAST"
  );

  addLosslessQrOverlays(pdf, qrOverlays);

  const blob = pdf.output("blob");

  if (!(blob instanceof Blob) || blob.size < 100) {
    throw new Error("The PDF renderer returned an empty document.");
  }

  if (blob.size > MAX_PDF_BYTES) {
    throw new Error(
      "The generated PDF exceeds the 25 MB limit. Reduce image size or design complexity."
    );
  }

  return blob;
};

/**
 * Download a generated PDF Blob in the browser.
 */
export const downloadDocumentPdfBlob = (
  blob,
  fileName = "document.pdf"
) => {
  if (!(blob instanceof Blob) || blob.type !== "application/pdf") {
    throw new Error("A valid application/pdf Blob is required.");
  }

  const safeName = safeFileName(fileName);

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = `${safeName}.pdf`;

  document.body.appendChild(link);
  link.click();
  link.remove();

  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 2000);
};
