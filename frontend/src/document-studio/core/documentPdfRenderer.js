
import { jsPDF } from "jspdf";

import {
  canvasToPngBlob,
  getSafeMultiplier,
} from "../../pages/admin/certificate-designs/certificateCanvasUtils.js";

const MAX_PDF_BYTES = 25 * 1024 * 1024;
const DEFAULT_MULTIPLIER = 3;
const POINTS_PER_PIXEL_AT_96_DPI = 72 / 96;

const blobToDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    if (!(blob instanceof Blob)) {
      reject(new Error("A valid PNG Blob is required."));
      return;
    }

    const reader = new FileReader();

    reader.onload = () => {
      if (typeof reader.result !== "string") {
        reject(new Error("Unable to read the rendered document image."));
        return;
      }

      resolve(reader.result);
    };

    reader.onerror = () => {
      reject(new Error("Unable to prepare the document PDF image."));
    };

    reader.readAsDataURL(blob);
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

/**
 * Convert an already-rendered Fabric StaticCanvas into a PDF Blob.
 *
 * This function does not:
 * - Fetch student or payment data.
 * - Decide whether a document may be issued.
 * - Save files to the backend.
 * - Change an existing certificate or document record.
 *
 * Those responsibilities remain with the relevant EMS module.
 */
export const createDocumentPdfBlob = async ({
  canvas,
  fileName = "document.pdf",
  documentTitle = "EMS Document",
  multiplier = DEFAULT_MULTIPLIER,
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

  const pngBlob = await canvasToPngBlob(canvas, safeMultiplier);
  const pngDataUrl = await blobToDataUrl(pngBlob);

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
  const outputName = safeFileName(fileName);

  pdf.setProperties({
    title,
    subject: "Education Management System document",
    creator: "Education Management System",
    author: "Education Management System",
  });

  // Preserve the exact canvas proportions without margins or distortion.
  pdf.addImage(
    pngDataUrl,
    "PNG",
    0,
    0,
    pageWidth,
    pageHeight,
    undefined,
    "FAST"
  );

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
