import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import zlib from "node:zlib";
import QRCode from "qrcode";

import { createDocumentPdfBlob } from "./documentPdfRenderer.js";
import { createDocumentIssuanceOrchestrator } from "./documentIssuanceOrchestrator.js";
import { buildQrDataUrl } from "../../pages/admin/certificate-designs/certificateCanvasUtils.js";
import { createCertificatePdfBlob } from "../../pages/admin/certificate-designs/certificatePdfRenderer.js";
import {
  bumpAuthSessionEpoch,
  getAuthSessionEpoch,
} from "../../services/authSessionEpoch.js";

const require = createRequire(import.meta.url);
const ZXing = require("html5-qrcode/third_party/zxing-js.umd.js");

const SAMPLE_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  0x01, 0x01, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x0b,
  0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xd9,
]);

const SAMPLE_PNG_1X1_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4AWP4DwQACfsD/c8LaHIAAAAASUVORK5CYII=",
  "base64"
);

const paethPredictor = (a, b, c) => {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
};

const unfilterPngRows = (inflated, width, height, channels) => {
  const rowBytes = width * channels;
  const expectedLen = height * (rowBytes + 1);
  if (inflated.length === width * height * channels) {
    return inflated;
  }
  assert.equal(
    inflated.length,
    expectedLen,
    `Unexpected inflated scanline length (${inflated.length} vs ${expectedLen})`
  );

  const out = new Uint8Array(width * height * channels);
  for (let y = 0; y < height; y += 1) {
    const filterType = inflated[y * (rowBytes + 1)];
    const rowStart = y * (rowBytes + 1) + 1;
    const outRowStart = y * rowBytes;

    for (let x = 0; x < rowBytes; x += 1) {
      const raw = inflated[rowStart + x];
      const a = x >= channels ? out[outRowStart + x - channels] : 0;
      const b = y > 0 ? out[outRowStart - rowBytes + x] : 0;
      const c =
        x >= channels && y > 0 ? out[outRowStart - rowBytes + x - channels] : 0;

      let recon = raw;
      if (filterType === 1) recon = (raw + a) & 0xff;
      else if (filterType === 2) recon = (raw + b) & 0xff;
      else if (filterType === 3) recon = (raw + ((a + b) >> 1)) & 0xff;
      else if (filterType === 4) recon = (raw + paethPredictor(a, b, c)) & 0xff;

      out[outRowStart + x] = recon;
    }
  }
  return out;
};

const decodeQrFromPdfBuffer = (pdfBuffer) => {
  const text = pdfBuffer.toString("latin1");
  const decodedUrls = [];
  let cursor = 0;

  while ((cursor = text.indexOf("/Subtype /Image", cursor)) !== -1) {
    const dictStart = text.lastIndexOf("<<", cursor);
    const streamMarker = text.indexOf("stream", cursor);
    if (dictStart === -1 || streamMarker === -1) {
      cursor += 15;
      continue;
    }

    const dict = text.slice(dictStart, streamMarker);
    if (!dict.includes("/FlateDecode")) {
      cursor += 15;
      continue;
    }

    const width = Number(/\/Width\s+(\d+)/.exec(dict)?.[1] || 0);
    const height = Number(/\/Height\s+(\d+)/.exec(dict)?.[1] || 0);
    if (width < 64 || height < 64) {
      cursor += 15;
      continue;
    }

    let dataStart = streamMarker + "stream".length;
    if (pdfBuffer[dataStart] === 0x0d && pdfBuffer[dataStart + 1] === 0x0a) {
      dataStart += 2;
    } else if (
      pdfBuffer[dataStart] === 0x0a ||
      pdfBuffer[dataStart] === 0x0d
    ) {
      dataStart += 1;
    }

    const endStream = text.indexOf("endstream", dataStart);
    if (endStream === -1) {
      cursor += 15;
      continue;
    }

    let dataEnd = endStream;
    while (
      dataEnd > dataStart &&
      (pdfBuffer[dataEnd - 1] === 0x0a || pdfBuffer[dataEnd - 1] === 0x0d)
    ) {
      dataEnd -= 1;
    }

    const inflated = zlib.inflateSync(pdfBuffer.subarray(dataStart, dataEnd));
    const channels = dict.includes("/DeviceGray") ? 1 : 3;
    const pixels = unfilterPngRows(inflated, width, height, channels);

    const luminances = new Uint8ClampedArray(width * height);
    for (let i = 0; i < width * height; i += 1) {
      if (channels === 1) {
        luminances[i] = pixels[i];
      } else {
        const offset = i * 3;
        luminances[i] = Math.round(
          0.299 * pixels[offset] +
            0.587 * pixels[offset + 1] +
            0.114 * pixels[offset + 2]
        );
      }
    }

    const source = new ZXing.RGBLuminanceSource(luminances, width, height);
    const bitmap = new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(source));
    const reader = new ZXing.QRCodeReader();
    let result;
    try {
      result = reader.decode(bitmap);
    } catch {
      const fallbackBitmap = new ZXing.BinaryBitmap(
        new ZXing.GlobalHistogramBinarizer(source)
      );
      result = reader.decode(fallbackBitmap);
    }
    decodedUrls.push({
      text: result.getText(),
      width,
      height,
    });

    cursor = endStream + "endstream".length;
  }

  return decodedUrls;
};

test("embeds lossless high-resolution QR PNG into generated PDFs for all 4 generic documents and decodes cleanly with ZXing", async () => {
  const cases = [
    {
      documentType: "admissionForm",
      pageSize: { width: 794, height: 1123 },
      qrBox: { x: 610, y: 60, width: 120, height: 120, angle: 0 },
      url: "https://verify.ems.test/verify-document/v1.65f1a2b3c4d5e6f7a8b90001.9f8e7d6c5b4a39281726354453627180a9b8c7d6e5f4a3b2.AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdE",
    },
    {
      documentType: "studentIdCard",
      pageSize: { width: 321, height: 510 },
      qrBox: { x: 224, y: 414, width: 72, height: 72, angle: 0 },
      url: "https://verify.ems.test/verify-document/v1.65f1a2b3c4d5e6f7a8b90001.1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f7081.BcDeFgHiJkLmNoPqRsTuVwXyZ0123456789_-BcDeF",
    },
    {
      documentType: "paymentReceipt",
      pageSize: { width: 794, height: 1123 },
      qrBox: { x: 620, y: 80, width: 110, height: 110, angle: 0 },
      url: "https://verify.ems.test/verify-document/v1.65f1a2b3c4d5e6f7a8b90001.c4d5e6f7a8b90123456789abcdef0123456789abcdef0123.CdEfGhIjKlMnOpQrStUvWxYzA0123456789_-CdEfG",
    },
    {
      documentType: "hallTicket",
      pageSize: { width: 794, height: 1123 },
      qrBox: { x: 600, y: 70, width: 125, height: 125, angle: 0 },
      url: "https://verify.ems.test/verify-document/v1.65f1a2b3c4d5e6f7a8b90001.7b6a5c4d3e2f10987654321fedcba9876543210fedcba987.DeFgHiJkLmNoPqRsTuVwXyZAB0123456789_-DeFgH",
    },
  ];

  for (const item of cases) {
    const qrDataUrl = await QRCode.toDataURL(item.url, {
      errorCorrectionLevel: "M",
      margin: 2,
      scale: 12,
      color: { dark: "#000000", light: "#ffffff" },
    });

    const stubCanvas = {
      getWidth: () => item.pageSize.width,
      getHeight: () => item.pageSize.height,
    };

    const pdfBlob = await createDocumentPdfBlob({
      canvas: stubCanvas,
      fileName: `${item.documentType}-qr-check.pdf`,
      documentTitle: item.documentType,
      multiplier: 3,
      imageFormat: "jpeg",
      imageQuality: 0.89,
      encodeImageFn: async () =>
        new Blob([SAMPLE_JPEG_BYTES], { type: "image/jpeg" }),
      qrOverlays: [{ qrDataUrl, ...item.qrBox }],
    });

    const pdfBuffer = Buffer.from(await pdfBlob.arrayBuffer());
    const decoded = decodeQrFromPdfBuffer(pdfBuffer);

    assert.equal(
      decoded.length,
      1,
      `Expected 1 lossless QR image XObject in ${item.documentType} PDF`
    );
    assert.equal(decoded[0].text, item.url);
    assert.ok(
      decoded[0].width >= 500 && decoded[0].width === decoded[0].height,
      `Expected square high-res QR PNG for ${item.documentType}, got ${decoded[0].width}x${decoded[0].height}`
    );
  }
});

test("embeds lossless integer-scaled QR PNG into Certificate PDF (both legacy and shared Document Studio URL) and decodes cleanly with ZXing", async () => {
  for (const certUrl of [
    "https://verify.ems.test/verify-certificate/ABCDEF0123456789ABCDEF0123456789ABCDEF01",
    "https://verify.ems.test/verify-document/v1.65f1a2b3c4d5e6f7a8b90001.8e7d6c5b4a39281726354453627180a9b8c7d6e5f4a3b2c1.EfGhIjKlMnOpQrStUvWxYz0123456789_-EfGhI",
  ]) {
    const qrDataUrl = await buildQrDataUrl(certUrl);

    const stubCanvas = {
      getWidth: () => 1123,
      getHeight: () => 794,
      toDataURL: () =>
        `data:image/png;base64,${SAMPLE_PNG_1X1_BYTES.toString("base64")}`,
    };

    const pdfBlob = await createCertificatePdfBlob({
      canvas: stubCanvas,
      fileName: "CERT-QR-CHECK.pdf",
      multiplier: 3,
      qrOverlays: [
        {
          qrDataUrl,
          x: 920,
          y: 590,
          width: 140,
          height: 140,
          angle: 0,
        },
      ],
    });

    const pdfBuffer = Buffer.from(await pdfBlob.arrayBuffer());
    const decoded = decodeQrFromPdfBuffer(pdfBuffer);
    assert.equal(decoded.length, 1);
    assert.equal(decoded[0].text, certUrl);
    assert.ok(decoded[0].width >= 450 && decoded[0].width === decoded[0].height);
  }
});

test("authSessionEpoch increments on session rotation and orchestrator invalidates stale design cache on cross-admin version drift", async () => {
  const initialEpoch = getAuthSessionEpoch();
  const epochA = bumpAuthSessionEpoch();
  assert.ok(epochA > initialEpoch);
  assert.equal(getAuthSessionEpoch(), epochA);

  const epochB = bumpAuthSessionEpoch();
  assert.ok(epochB > epochA);
  assert.equal(getAuthSessionEpoch(), epochB);

  let contextLoads = 0;
  let cacheInvalidations = 0;
  let renderedVersion = null;
  const storedBytes = new TextEncoder().encode(
    `%PDF-1.4\n% DRIFT-OK\n${"0".repeat(160)}\n%%EOF`
  );

  const orchestrator = createDocumentIssuanceOrchestrator({
    invalidateDesignCacheFn: () => {
      cacheInvalidations += 1;
    },
    officialGenerators: {
      studentIdCard: {
        async prepareOfficialContext() {
          contextLoads += 1;
          return {
            sourceRecordId: "adm-drift-1",
            designVersion: contextLoads,
            designSnapshot: {
              documentDesignId: "des-1",
              designVersion: contextLoads,
            },
            sourceSnapshot: { recipientCode: "R-1" },
          };
        },
        async generateOfficialPdf({ preloadedContext }) {
          renderedVersion = preloadedContext.designVersion;
          return {
            blob: new Blob([storedBytes], { type: "application/pdf" }),
            fileName: "id.pdf",
            warnings: [],
          };
        },
      },
    },
    prepareDocumentIssuanceFn: async () => ({
      data: {
        issuance: {
          id: "iss-drift-1",
          issuanceNumber: "ISS-IDC-2026-000001",
          status: "Pending",
          designSnapshot: {
            documentDesignId: "des-1",
            designVersion: 2,
          },
        },
        verification: {
          qrDataUrl: `data:image/png;base64,${SAMPLE_PNG_1X1_BYTES.toString("base64")}`,
          verificationCode: "ISS-IDC-2026-000001",
          verificationUrl: "https://verify.ems.test/verify-document/1",
        },
      },
    }),
    uploadDocumentIssuanceArtifactFn: async () => ({
      data: {
        id: "iss-drift-1",
        issuanceNumber: "ISS-IDC-2026-000001",
        status: "Issued",
        artifact: { storageStatus: "Stored" },
      },
    }),
    getDocumentIssuanceByIdFn: async () => ({ data: {} }),
    getDocumentIssuancePdfFn: async () => ({
      blob: new Blob([storedBytes], { type: "application/pdf" }),
      fileName: "id.pdf",
    }),
    failDocumentIssuanceFn: async () => ({}),
    downloadPdfBlobFn: () => {},
  });

  await orchestrator.issueOfficialDocument({
    documentType: "studentIdCard",
    recordOrId: "adm-drift-1",
  });

  assert.equal(cacheInvalidations, 1);
  assert.equal(contextLoads, 2);
  assert.equal(renderedVersion, 2);
});
