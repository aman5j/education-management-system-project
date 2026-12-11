import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_PDF_IMAGE_FORMAT,
  DEFAULT_PDF_IMAGE_QUALITY,
  DEFAULT_PDF_MULTIPLIER,
  MAX_PDF_IMAGE_QUALITY,
  MIN_PDF_IMAGE_QUALITY,
  canvasToPdfImageBlob,
  createDocumentPdfBlob,
  resolvePdfImageOptions,
} from "./documentPdfRenderer.js";

// Valid 1x1 JPEG bytes (SOI + APP0 + SOF0 + EOI minimal parseable stream for jsPDF)
const SAMPLE_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  0x01, 0x01, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x0b,
  0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xd9,
]);

const createStubCanvas = ({
  width = 794,
  height = 1123,
  onToBlob = null,
  toDataURLFn = null,
} = {}) => {
  const stub = {
    getWidth: () => width,
    getHeight: () => height,
  };

  if (onToBlob) {
    stub.toCanvasElement = (multiplier) => ({
      width: Math.round(width * multiplier),
      height: Math.round(height * multiplier),
      toBlob: (callback, mimeType, quality) =>
        onToBlob({ multiplier, mimeType, quality, callback }),
    });
  }

  if (toDataURLFn) {
    stub.toDataURL = toDataURLFn;
  }

  return stub;
};

test("uses JPEG defaults within approved quality range and preserves 3x multiplier", () => {
  assert.equal(DEFAULT_PDF_IMAGE_FORMAT, "jpeg");
  assert.ok(
    DEFAULT_PDF_IMAGE_QUALITY >= 0.88 && DEFAULT_PDF_IMAGE_QUALITY <= 0.9,
    "Default JPEG quality should be in [0.88, 0.90]"
  );
  assert.equal(DEFAULT_PDF_MULTIPLIER, 3);

  const resolved = resolvePdfImageOptions();
  assert.deepEqual(resolved, {
    multiplier: 3,
    imageFormat: "jpeg",
    imageQuality: DEFAULT_PDF_IMAGE_QUALITY,
  });

  // Backward-compatible jpg alias normalizes to jpeg
  assert.equal(
    resolvePdfImageOptions({ imageFormat: "JPG", imageQuality: 0.9 }).imageFormat,
    "jpeg"
  );
});

test("rejects invalid quality, unsupported format, invalid multiplier, and invalid canvas dimensions", async () => {
  for (const invalidQuality of [
    0.49,
    1.01,
    -0.5,
    NaN,
    Infinity,
    true,
    false,
  ]) {
    assert.throws(
      () => resolvePdfImageOptions({ imageQuality: invalidQuality }),
      new RegExp(`${MIN_PDF_IMAGE_QUALITY}.*${MAX_PDF_IMAGE_QUALITY}`)
    );
  }

  for (const invalidFormat of ["webp", "gif", "bmp", "svg", "tiff"]) {
    assert.throws(
      () => resolvePdfImageOptions({ imageFormat: invalidFormat }),
      /Unsupported PDF image format/
    );
  }

  for (const invalidMult of [0.5, 5, NaN, true]) {
    assert.throws(
      () => resolvePdfImageOptions({ multiplier: invalidMult }),
      /between 1× and 4×/
    );
  }

  const tinyCanvas = createStubCanvas({ width: 50, height: 1123 });
  await assert.rejects(
    () => createDocumentPdfBlob({ canvas: tinyCanvas }),
    /Document page dimensions are invalid/
  );
});

test("passes JPEG mime type, configured quality, and 3x multiplier to canvas.toCanvasElement().toBlob", async () => {
  let observed = null;

  const canvas = createStubCanvas({
    width: 794,
    height: 1123,
    onToBlob: ({ multiplier, mimeType, quality, callback }) => {
      observed = { multiplier, mimeType, quality };
      callback(new Blob([SAMPLE_JPEG_BYTES], { type: mimeType }));
    },
  });

  const pdfBlob = await createDocumentPdfBlob({
    canvas,
    fileName: "Payment-Receipt-Test",
    documentTitle: "Fee Receipt Sample",
    multiplier: 3,
    imageFormat: "jpeg",
    imageQuality: 0.88,
  });

  assert.deepEqual(observed, {
    multiplier: 3,
    mimeType: "image/jpeg",
    quality: 0.88,
  });
  assert.ok(pdfBlob instanceof Blob);
  assert.equal(pdfBlob.type, "application/pdf");

  const pdfText = Buffer.from(await pdfBlob.arrayBuffer()).toString("latin1");
  assert.ok(pdfText.includes("/DCTDecode"), "Expected JPEG DCTDecode image stream inside PDF");
  assert.ok(pdfText.includes("Fee Receipt Sample"), "Expected PDF title metadata");
  assert.ok(pdfText.includes("Education Management System"), "Expected PDF creator/author metadata");
  assert.ok(
    pdfText.includes("595.5") && pdfText.includes("842.25"),
    "Expected exact A4 portrait PDF dimensions in points (794x1123 px at 96 DPI)"
  );
  // Original mock canvas dimensions untouched
  assert.equal(canvas.getWidth(), 794);
  assert.equal(canvas.getHeight(), 1123);
});

test("preserves backward-compatible calls without format/quality arguments and scales multiplier only at 16M pixel cap", async () => {
  let observedCall = null;
  const largeCanvas = createStubCanvas({
    width: 3000,
    height: 3000,
    onToBlob: ({ multiplier, mimeType, quality, callback }) => {
      observedCall = { multiplier, mimeType, quality };
      callback(new Blob([SAMPLE_JPEG_BYTES], { type: mimeType }));
    },
  });

  const blob = await createDocumentPdfBlob({
    canvas: largeCanvas,
    fileName: "Large Poster",
    documentTitle: "Large Poster",
  });

  // 3000 * 1.5 = 4500? Wait: 3000*1.5 * 3000*1.5 = 20.25M > 16M -> reduced cleanly to 1x
  assert.equal(observedCall.multiplier, 1);
  assert.equal(observedCall.mimeType, "image/jpeg");
  assert.equal(observedCall.quality, DEFAULT_PDF_IMAGE_QUALITY);
  assert.ok(blob.size > 100);
});

test("supports JPEG toDataURL fallback and refuses silent PNG fallback when JPEG is requested", async () => {
  let dataUrlArgs = null;
  const base64Jpeg = Buffer.from(SAMPLE_JPEG_BYTES).toString("base64");
  const fallbackCanvas = createStubCanvas({
    width: 1123,
    height: 794,
    toDataURLFn: (opts) => {
      dataUrlArgs = opts;
      return `data:image/jpeg;base64,${base64Jpeg}`;
    },
  });

  const jpegBlob = await canvasToPdfImageBlob(fallbackCanvas, {
    multiplier: 3,
    imageFormat: "jpeg",
    imageQuality: 0.9,
  });

  assert.equal(jpegBlob.type, "image/jpeg");
  assert.deepEqual(dataUrlArgs, {
    format: "jpeg",
    quality: 0.9,
    multiplier: 3,
    enableRetinaScaling: false,
  });

  // Refuse silent PNG output when JPEG is requested via toDataURL
  const brokenFallbackCanvas = createStubCanvas({
    width: 794,
    height: 1123,
    toDataURLFn: () => "data:image/png;base64,iVBORw0KGgo=",
  });
  await assert.rejects(
    () =>
      canvasToPdfImageBlob(brokenFallbackCanvas, {
        multiplier: 3,
        imageFormat: "jpeg",
        imageQuality: 0.89,
      }),
    /Expected JPEG encoding/
  );

  // Refuse silent PNG output when JPEG is requested via toBlob
  const brokenBlobCanvas = createStubCanvas({
    width: 794,
    height: 1123,
    onToBlob: ({ callback }) =>
      callback(new Blob(["fake-png"], { type: "image/png" })),
  });
  await assert.rejects(
    () =>
      canvasToPdfImageBlob(brokenBlobCanvas, {
        multiplier: 3,
        imageFormat: "jpeg",
        imageQuality: 0.89,
      }),
    /Expected image\/jpeg encoding/
  );

  // Clear error when encoder fails / produces null blob
  const nullBlobCanvas = createStubCanvas({
    width: 794,
    height: 1123,
    onToBlob: ({ callback }) => callback(null),
  });
  await assert.rejects(
    () => createDocumentPdfBlob({ canvas: nullBlobCanvas }),
    /could not create the JPEG image/
  );
});

test("rejects oversized PDFs exceeding the 25 MB limit", async () => {
  const oversizedCanvas = createStubCanvas({ width: 794, height: 1123 });
  const bigBytes = new Uint8Array(25 * 1024 * 1024 + 5000);
  // Start with JPEG SOI/SOF markers? jsPDF stores raw DCT bytes cleanly without decompressing!
  bigBytes.set(SAMPLE_JPEG_BYTES, 0);
  bigBytes[bigBytes.length - 2] = 0xff;
  bigBytes[bigBytes.length - 1] = 0xd9;

  await assert.rejects(
    () =>
      createDocumentPdfBlob({
        canvas: oversizedCanvas,
        encodeImageFn: async () => new Blob([bigBytes], { type: "image/jpeg" }),
      }),
    /exceeds the 25 MB limit/
  );
});
