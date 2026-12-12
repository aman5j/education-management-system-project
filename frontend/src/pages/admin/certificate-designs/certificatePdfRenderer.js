
import { jsPDF } from "jspdf";
import { canvasToPngBlob, getSafeMultiplier } from "./certificateCanvasUtils.js";
import { addLosslessQrOverlays } from "../../../document-studio/core/documentPdfRenderer.js";

const MAX_PDF_BYTES = 25 * 1024 * 1024;
const PRINT_MULTIPLIER = 3;
const POINTS_PER_PIXEL_AT_96_DPI = 72 / 96;

const blobToUint8Array = async (blob) => {
  if (!(blob instanceof Blob)) {
    throw new Error("A valid PNG Blob is required.");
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
      reject(new Error("Unable to read the rendered certificate image."));
    };
    reader.onerror = () =>
      reject(new Error("Unable to prepare the certificate image for PDF."));
    reader.readAsArrayBuffer(blob);
  });
};

const validateCanvas = (canvas) => {
  if (
    !canvas ||
    typeof canvas.getWidth !== "function" ||
    typeof canvas.getHeight !== "function"
  ) {
    throw new Error("A rendered Fabric certificate canvas is required.");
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
    throw new Error("The certificate page dimensions are invalid.");
  }

  return { width, height };
};

/**
 * Converts the already-rendered Fabric StaticCanvas into a single-page PDF.
 *
 * The caller must render the saved certificate design first with
 * renderCertificate(). This module intentionally does not import Fabric
 * or attempt to render designs in Node.js.
 *
 * @param {object} options
 * @param {object} options.canvas - Fabric StaticCanvas returned by renderCertificate
 * @param {string} [options.fileName]
 * @param {number} [options.multiplier=3] - Raster export multiplier
 * @returns {Promise<Blob>} application/pdf Blob
 */
export const createCertificatePdfBlob = async ({
  canvas,
  fileName = "certificate.pdf",
  multiplier = PRINT_MULTIPLIER,
  qrOverlays = null,
} = {}) => {
  const { width, height } = validateCanvas(canvas);

  const requestedMultiplier = Number(multiplier);

  if (
    !Number.isFinite(requestedMultiplier) ||
    requestedMultiplier < 1 ||
    requestedMultiplier > 4
  ) {
    throw new Error("PDF image quality must be between 1× and 4×.");
  }

  const safeMultiplier = getSafeMultiplier(
    { width, height },
    requestedMultiplier
  );

  // PNG preserves the rendered design without JPEG compression artifacts.
  const pngBlob = await canvasToPngBlob(canvas, safeMultiplier);
  const pngBytes = await blobToUint8Array(pngBlob);

  // Convert the Fabric design's 96-DPI pixel dimensions into PDF points.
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

  pdf.setProperties({
    title: fileName.replace(/\.pdf$/i, ""),
    subject: "Institute-issued student certificate",
    creator: "Education Management System",
    author: "Education Management System",
  });

  // Fill the complete PDF page. No margins or aspect-ratio distortion.
  pdf.addImage(
    pngBytes,
    "PNG",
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
      "The generated PDF exceeds the 25 MB upload limit. Reduce image size or design complexity."
    );
  }

  return blob;
};

export const downloadCertificatePdfBlob = (
  blob,
  fileName = "certificate.pdf"
) => {
  if (!(blob instanceof Blob) || blob.type !== "application/pdf") {
    throw new Error("A valid PDF Blob is required for download.");
  }

  const safeName = String(fileName || "certificate.pdf")
    .replace(/[\\/:*?"<>|]+/g, "_")
    .replace(/\.pdf$/i, "");

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = `${safeName || "certificate"}.pdf`;

  document.body.appendChild(link);
  link.click();
  link.remove();

  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
};
