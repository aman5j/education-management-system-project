import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { Rect } from "fabric";
import {
  MAX_OFFICIAL_ISSUANCE_PDF_BYTES,
  createDocumentIssuanceService,
} from "../../services/documentIssuanceClient.js";
import {
  ISSUANCE_PROGRESS_STEPS,
  IssuancePendingTimeoutError,
  OFFICIAL_ISSUANCE_DOCUMENT_TYPES,
  RecoverableIssuanceError,
  createDocumentIssuanceOrchestrator,
} from "./documentIssuanceOrchestrator.js";
import { createAdmissionFormOfficialPdfGenerator } from "../providers/admissionFormPdfDownloader.js";
import { createPaymentReceiptOfficialPdfGenerator } from "../providers/paymentReceiptPdfDownloader.js";
import { createStudentIdCardOfficialPdfGenerator } from "../providers/studentIdCardPdfDownloader.js";
import { createHallTicketOfficialPdfGenerator } from "../providers/hallTicketPdfDownloader.js";
import { createCertificateOfficialPdfGenerator } from "../providers/certificatePdfDownloader.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_SRC_ROOT = path.resolve(__dirname, "../..");

let previewRendererModule;
let dom;
let previousWindow;
let previousDocument;
let previousDOMParser;
let previousHTMLElement;

before(async () => {
  dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
    url: "https://preview.local/",
  });

  const createMock2dContext = (canvas) => ({
    canvas,
    fillStyle: "#000000",
    strokeStyle: "#000000",
    lineWidth: 1,
    font: "16px Arial",
    textAlign: "left",
    textBaseline: "alphabetic",
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    save() {},
    restore() {},
    scale() {},
    rotate() {},
    translate() {},
    transform() {},
    setTransform() {},
    resetTransform() {},
    clearRect() {},
    fillRect() {},
    strokeRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    bezierCurveTo() {},
    arc() {},
    rect() {},
    clip() {},
    fill() {},
    stroke() {},
    fillText() {},
    strokeText() {},
    drawImage() {},
    setLineDash() {},
    getLineDash() {
      return [];
    },
    measureText(text = "") {
      const sizeMatch = /(\d+(?:\.\d+)?)px/.exec(this.font || "");
      const fontSize = sizeMatch ? Number(sizeMatch[1]) : 16;
      return {
        width: String(text).length * fontSize * 0.55,
        actualBoundingBoxAscent: fontSize * 0.8,
        actualBoundingBoxDescent: fontSize * 0.2,
      };
    },
    getImageData(_x, _y, width = 1, height = 1) {
      return {
        data: new Uint8ClampedArray(Math.max(1, width * height * 4)),
        width,
        height,
      };
    },
    putImageData() {},
  });

  dom.window.HTMLCanvasElement.prototype.getContext = function getContext(type) {
    if (type !== "2d") return null;
    if (!this.__mock2dContext) {
      this.__mock2dContext = createMock2dContext(this);
    }
    return this.__mock2dContext;
  };
  dom.window.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  dom.window.cancelAnimationFrame = (id) => clearTimeout(id);

  previousWindow = globalThis.window;
  previousDocument = globalThis.document;
  previousDOMParser = globalThis.DOMParser;
  previousHTMLElement = globalThis.HTMLElement;

  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.DOMParser = dom.window.DOMParser;
  globalThis.HTMLElement = dom.window.HTMLElement;

  previewRendererModule = await import("./documentPreviewRenderer.js");
});

after(() => {
  globalThis.window = previousWindow;
  globalThis.document = previousDocument;
  globalThis.DOMParser = previousDOMParser;
  globalThis.HTMLElement = previousHTMLElement;
  dom?.window?.close();
});

const SAMPLE_QR_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO8B7x8AAAAASUVORK5CYII=";

const buildPdfBytes = (label = "SAMPLE", extraLength = 180) =>
  new TextEncoder().encode(
    `%PDF-1.4\n% ${label}\n${"0".repeat(extraLength)}\n%%EOF`
  );

const buildPdfBlob = (label = "SAMPLE", extraLength = 180) =>
  new Blob([buildPdfBytes(label, extraLength)], { type: "application/pdf" });

const buildDesignWithQr = (
  documentType,
  { includeQr = true, qrHidden = false } = {}
) => {
  const objects = [
    {
      type: "i-text",
      left: 40,
      top: 40,
      width: 320,
      fontSize: 20,
      fontFamily: "Arial",
      text: "{{institute.name}}",
      dynamicFieldToken: "{{institute.name}}",
      dynamicFieldLabel: "Institute Name",
      dynamicFieldKind: "text",
    },
    {
      type: "i-text",
      left: 40,
      top: 80,
      width: 320,
      fontSize: 16,
      fontFamily: "Arial",
      text: "{{student.name}}",
      dynamicFieldToken: "{{student.name}}",
      dynamicFieldLabel: "Student Name",
      dynamicFieldKind: "text",
    },
    {
      type: "i-text",
      left: 40,
      top: 115,
      width: 320,
      fontSize: 14,
      fontFamily: "Arial",
      text: "{{verification.code}}",
      dynamicFieldToken: "{{verification.code}}",
      dynamicFieldLabel: "Verification Code",
      dynamicFieldKind: "text",
    },
    {
      type: "i-text",
      left: 40,
      top: 145,
      width: 420,
      fontSize: 12,
      fontFamily: "Arial",
      text: "{{verification.url}}",
      dynamicFieldToken: "{{verification.url}}",
      dynamicFieldLabel: "Verification URL",
      dynamicFieldKind: "text",
    },
  ];

  if (includeQr) {
    objects.push({
      type: "group",
      left: 580,
      top: 60,
      width: 140,
      height: 140,
      angle: 0,
      opacity: 0.95,
      studioHidden: qrHidden,
      dynamicFieldToken: "{{verification.qr}}",
      dynamicFieldLabel: "Verification QR",
      dynamicFieldKind: "image",
      objects: [
        {
          type: "rect",
          left: -70,
          top: -70,
          width: 140,
          height: 140,
          fill: "#e2e8f0",
          stroke: "#64748b",
        },
        {
          type: "i-text",
          left: 0,
          top: 0,
          originX: "center",
          originY: "center",
          fontSize: 12,
          text: "Verification QR",
        },
      ],
    });
  }

  return {
    id: `design-${documentType}-default`,
    name: `Official ${documentType} Design`,
    documentType,
    status: "Active",
    isDefault: true,
    version: 3,
    orientation: "portrait",
    canvas: { width: 794, height: 1123 },
    layout: {
      backgroundColor: "#ffffff",
      fabric: {
        version: "6.7.1",
        objects,
      },
    },
  };
};

test("documentIssuanceService prepares, uploads multipart PDF, retrieves verified PDF blob, and normalizes HTTP errors", async () => {
  const calls = [];
  const storedBlob = buildPdfBlob("STORED_FROM_BACKEND");

  const apiClient = {
    async post(url, body, config) {
      calls.push({ method: "POST", url, body, config });
      if (url.endsWith("/prepare")) {
        return {
          data: {
            data: {
              issuance: { id: "iss-1", issuanceNumber: "ISS-001", status: "Pending" },
              verification: {
                qrDataUrl: SAMPLE_QR_DATA_URL,
                verificationUrl: "https://verify.local/verify-document/abc",
                verificationCode: "VER-001",
              },
            },
          },
        };
      }
      if (url.endsWith("/artifact")) {
        return {
          data: {
            data: {
              id: "iss-1",
              status: "Issued",
              artifact: { storageStatus: "Stored" },
            },
          },
        };
      }
      if (url.endsWith("/fail")) {
        return { data: { data: { id: "iss-1", status: "Failed" } } };
      }
      if (url.endsWith("/revoke")) {
        return { data: { data: { id: "iss-1", status: "Revoked" } } };
      }
      throw new Error(`Unexpected POST ${url}`);
    },
    async get(url, config) {
      calls.push({ method: "GET", url, config });
      if (url === "/document-issuances") {
        return { data: { data: [], pagination: { page: 1, limit: 15, total: 0 } } };
      }
      if (url === "/document-issuances/iss-1") {
        return { data: { data: { id: "iss-1", status: "Issued" } } };
      }
      if (url === "/document-issuances/iss-1/pdf") {
        return {
          data: storedBlob,
          headers: {
            "content-type": "application/pdf",
            "content-disposition": 'attachment; filename="Official Receipt #1.pdf"',
          },
        };
      }
      throw new Error(`Unexpected GET ${url}`);
    },
  };

  const service = createDocumentIssuanceService({ apiClient });

  const prep = await service.prepareDocumentIssuance({
    documentType: "paymentReceipt",
    sourceRecordId: "pay-1",
    idempotencyKey: "key-1",
    designSnapshot: { documentDesignId: "d1" },
    sourceSnapshot: { receiptNo: "RCP-1" },
    instituteId: "untrusted-client-institute",
  });
  assert.equal(prep.data.issuance.id, "iss-1");
  assert.equal("instituteId" in calls[0].body, false);

  const upload = await service.uploadDocumentIssuanceArtifact(
    "iss-1",
    buildPdfBlob("UPLOAD"),
    "../unsafe/my receipt.pdf"
  );
  assert.equal(upload.data.status, "Issued");
  assert.equal(calls[1].url, "/document-issuances/iss-1/artifact");
  assert.equal(calls[1].body instanceof FormData, true);
  assert.equal(calls[1].config.headers["Content-Type"], undefined);

  const oversized = new Blob([new Uint8Array(MAX_OFFICIAL_ISSUANCE_PDF_BYTES + 1)], {
    type: "application/pdf",
  });
  await assert.rejects(
    () => service.uploadDocumentIssuanceArtifact("iss-1", oversized, "big.pdf"),
    (err) => err.status === 413 && /10 MB/i.test(err.message)
  );

  const pdf = await service.getDocumentIssuancePdf("iss-1");
  assert.equal(pdf.mimeType, "application/pdf");
  assert.equal(pdf.fileName, "Official_Receipt_1.pdf");
  assert.equal(pdf.fileSizeBytes, storedBlob.size);

  await assert.rejects(
    () => service.revokeDocumentIssuance("iss-1", "no"),
    /at least 3 characters/i
  );

  // Validate HTTP error parsing including Blob JSON errors
  const failingApi = {
    async post() {
      const error = new Error("Request failed");
      error.response = {
        status: 409,
        data: { message: "Issuance conflict detected." },
      };
      throw error;
    },
    async get() {
      const error = new Error("Request failed");
      error.response = {
        status: 404,
        data: new Blob([JSON.stringify({ message: "Stored PDF missing." })], {
          type: "application/json",
        }),
      };
      throw error;
    },
  };
  const failingService = createDocumentIssuanceService({ apiClient: failingApi });

  await assert.rejects(
    () => failingService.prepareDocumentIssuance({ documentType: "paymentReceipt" }),
    (err) => err.status === 409 && /Issuance conflict/i.test(err.message)
  );
  await assert.rejects(
    () => failingService.getDocumentIssuancePdf("iss-missing"),
    (err) => err.status === 404 && /Stored PDF missing/i.test(err.message)
  );
});

test("documentPreviewRenderer distinguishes preview vs official mode and rejects missing/failed official QR without fallback", async () => {
  const { renderDocumentPreviewCanvas, hasVisibleOfficialQrPlaceholder } =
    previewRendererModule;

  const designWithQr = buildDesignWithQr("admissionForm", { includeQr: true });
  const designWithoutQr = buildDesignWithQr("admissionForm", { includeQr: false });
  const designHiddenQr = buildDesignWithQr("admissionForm", {
    includeQr: true,
    qrHidden: true,
  });

  assert.equal(hasVisibleOfficialQrPlaceholder(designWithQr.layout), true);
  assert.equal(hasVisibleOfficialQrPlaceholder(designWithoutQr.layout), false);
  assert.equal(hasVisibleOfficialQrPlaceholder(designHiddenQr.layout), false);

  const tokenValues = {
    "{{institute.name}}": "Sunrise Academy",
    "{{student.name}}": "Aarav Sharma",
  };

  // Preview mode never embeds official QR even if accidental officialVerification is supplied
  let previewLoadImageCalls = 0;
  const previewCanvasEl = document.createElement("canvas");
  const previewResult = await renderDocumentPreviewCanvas({
    canvasElement: previewCanvasEl,
    design: designWithQr,
    tokenValues,
    verificationMode: "preview",
    officialVerification: {
      qrDataUrl: SAMPLE_QR_DATA_URL,
      verificationCode: "SHOULD-NOT-APPEAR",
      verificationUrl: "https://verify.local/should-not-appear",
    },
    loadImageFn: async () => {
      previewLoadImageCalls += 1;
      return new Rect({ width: 120, height: 120 });
    },
  });
  assert.equal(previewLoadImageCalls, 0);
  const previewText = previewResult.canvas
    .getObjects()
    .map((obj) => obj.text || "")
    .join(" | ");
  assert.equal(
    previewText.includes("PREVIEW ONLY — NOT A REAL VERIFICATION QR"),
    true
  );
  assert.equal(previewText.includes("SHOULD-NOT-APPEAR"), false);
  previewResult.canvas.dispose();

  // Official mode embeds QR and resolves verification tokens at exact bounds
  let officialLoadImageCalls = 0;
  const officialCanvasEl = document.createElement("canvas");
  const officialResult = await renderDocumentPreviewCanvas({
    canvasElement: officialCanvasEl,
    design: designWithQr,
    tokenValues,
    verificationMode: "official",
    officialVerification: {
      qrDataUrl: SAMPLE_QR_DATA_URL,
      verificationCode: "ISS-ADM-999",
      verificationUrl: "https://verify.local/verify-document/token-999",
    },
    loadImageFn: async (src) => {
      officialLoadImageCalls += 1;
      assert.equal(src, SAMPLE_QR_DATA_URL);
      return new Rect({ width: 100, height: 100 });
    },
  });
  assert.equal(officialLoadImageCalls, 1);
  const officialText = officialResult.canvas
    .getObjects()
    .map((obj) => obj.text || "")
    .join(" | ");
  assert.equal(officialText.includes("ISS-ADM-999"), true);
  assert.equal(
    officialText.includes("https://verify.local/verify-document/token-999"),
    true
  );
  assert.equal(officialText.includes("PREVIEW ONLY — NOT A REAL VERIFICATION QR"), false);
  officialResult.canvas.dispose();

  // Official mode rejects templates missing visible {{verification.qr}}
  await assert.rejects(
    () =>
      renderDocumentPreviewCanvas({
        canvasElement: document.createElement("canvas"),
        design: designWithoutQr,
        tokenValues,
        verificationMode: "official",
        officialVerification: { qrDataUrl: SAMPLE_QR_DATA_URL },
      }),
    /Verification QR placeholder/i
  );

  // Official mode rejects failed QR image loads cleanly
  await assert.rejects(
    () =>
      renderDocumentPreviewCanvas({
        canvasElement: document.createElement("canvas"),
        design: designWithQr,
        tokenValues,
        verificationMode: "official",
        officialVerification: { qrDataUrl: SAMPLE_QR_DATA_URL },
        loadImageFn: async () => {
          throw new Error("corrupt data URL");
        },
      }),
    /failed to load and cannot be issued/i
  );
});

test("all 5 official PDF generators build PDF blobs cleanly without triggering browser download", async () => {
  const buildServiceDouble = (documentType) => ({
    async getDesigns() {
      return {
        data: [
          {
            id: `design-${documentType}-default`,
            documentType,
            status: "Active",
            isDefault: true,
          },
        ],
      };
    },
    async getDesign() {
      return { data: buildDesignWithQr(documentType) };
    },
  });

  const renderStub = async ({ canvasElement, verificationMode, officialVerification }) => {
    assert.equal(verificationMode, "official");
    assert.equal(Boolean(officialVerification?.qrDataUrl), true);
    return {
      canvas: { dispose() {}, el: canvasElement },
      warnings: [],
      size: { width: 794, height: 1123 },
    };
  };

  let createdBlobCount = 0;
  const pdfBlobStub = async () => {
    createdBlobCount += 1;
    return buildPdfBlob("GENERATED");
  };

  const admissionServiceDouble = buildServiceDouble("admissionForm");
  const admissionGen = createAdmissionFormOfficialPdfGenerator({
    getDesignsFn: admissionServiceDouble.getDesigns,
    getDesignFn: admissionServiceDouble.getDesign,
    loadAdmissionPreviewDataFn: async () => ({
      admission: { _id: "adm-1" },
      tokenValues: { "{{student.name}}": "Aarav" },
      warnings: [],
    }),
    renderPreviewCanvasFn: renderStub,
    createPdfBlobFn: pdfBlobStub,
  });

  const paymentServiceDouble = buildServiceDouble("paymentReceipt");
  const paymentGen = createPaymentReceiptOfficialPdfGenerator({
    getDesignsFn: paymentServiceDouble.getDesigns,
    getDesignFn: paymentServiceDouble.getDesign,
    loadPaymentReceiptPreviewDataFn: async () => ({
      payment: { _id: "pay-1", receiptNo: "RCP-101" },
      tokenValues: { "{{student.name}}": "Neha" },
      warnings: [],
    }),
    renderPreviewCanvasFn: renderStub,
    createPdfBlobFn: pdfBlobStub,
  });

  const idCardServiceDouble = buildServiceDouble("studentIdCard");
  const idCardGen = createStudentIdCardOfficialPdfGenerator({
    getDesignsFn: idCardServiceDouble.getDesigns,
    getDesignFn: idCardServiceDouble.getDesign,
    loadStudentIdCardPreviewDataFn: async () => ({
      admission: { _id: "adm-2" },
      tokenValues: { "{{student.name}}": "Rohan" },
      warnings: [],
    }),
    renderPreviewCanvasFn: renderStub,
    createPdfBlobFn: pdfBlobStub,
  });

  const hallTicketServiceDouble = buildServiceDouble("hallTicket");
  const hallTicketGen = createHallTicketOfficialPdfGenerator({
    getDesignsFn: hallTicketServiceDouble.getDesigns,
    getDesignFn: hallTicketServiceDouble.getDesign,
    loadHallTicketPreviewDataFn: async () => ({
      hallTicket: { _id: "ht-1", hallTicketNo: "HT-501", status: "Active" },
      summary: { status: "Active", hallTicketNo: "HT-501" },
      tokenValues: { "{{student.name}}": "Meera" },
      warnings: [],
    }),
    renderPreviewCanvasFn: renderStub,
    createPdfBlobFn: pdfBlobStub,
  });

  const certificateGen = createCertificateOfficialPdfGenerator({
    getCertificateContextFn: async () => ({
      data: {
        data: {
          certificateId: "cert-1",
          certificateNo: "ITTS-2026-001",
          issueDate: "2026-04-15T00:00:00.000Z",
          design: {
            id: "design-certificate-default",
            name: "Official certificate Design",
            orientation: "landscape",
            canvas: { width: 1123, height: 794 },
            version: 3,
            designConfiguration: {
              backgroundColor: "#ffffff",
              fabric: buildDesignWithQr("certificate").layout.fabric,
            },
          },
          designSnapshot: {
            documentDesignId: "design-certificate-default",
            documentType: "certificate",
            designVersion: 3,
          },
          sourceSnapshot: { certificateNo: "ITTS-2026-001" },
          tokenValues: {
            "{{student.name}}": "Aarav",
            "{{certificate.number}}": "ITTS-2026-001",
            "{{certificate.issueDate}}": "2026-04-15T00:00:00.000Z",
          },
        },
      },
    }),
    createCanvasElementFn: () => ({ id: "mock-cert-canvas" }),
    renderCertificateFn: async ({ canvasElement, tokenValues }) => {
      assert.equal(
        tokenValues["{{certificate.verificationUrl}}"],
        "https://verify.local/verify-document/123"
      );
      return {
        canvas: { dispose() {}, el: canvasElement },
        warnings: [],
        qrPlacements: [],
      };
    },
    createPdfBlobFn: pdfBlobStub,
    getApiOriginFn: () => "https://api.local",
  });

  for (const [docType, gen, record] of [
    ["certificate", certificateGen, { _id: "cert-1" }],
    ["admissionForm", admissionGen, { _id: "adm-1" }],
    ["paymentReceipt", paymentGen, { _id: "pay-1" }],
    ["studentIdCard", idCardGen, { _id: "adm-2" }],
    ["hallTicket", hallTicketGen, { _id: "ht-1" }],
  ]) {
    const context = await gen.prepareOfficialContext(record);
    assert.equal(context.designSnapshot.documentDesignId, `design-${docType}-default`);

    const generated = await gen.generateOfficialPdf({
      recordOrId: record,
      preloadedContext: context,
      officialVerification: {
        qrDataUrl: SAMPLE_QR_DATA_URL,
        verificationCode: "VER-123",
        verificationUrl: "https://verify.local/verify-document/123",
      },
    });
    assert.equal(generated.blob instanceof Blob, true);
    assert.equal(generated.fileName.endsWith(".pdf"), true);
  }

  assert.equal(createdBlobCount, 5);
});

test("documentIssuanceOrchestrator enforces call order, downloads stored PDF, deduplicates concurrent clicks, retries safely, and reconciles failures", async () => {
  const createGeneratorDouble = (documentType) => ({
    async prepareOfficialContext(recordOrId) {
      events.push(`preload:${documentType}`);
      const id = String(recordOrId?._id || recordOrId);
      return {
        sourceRecordId: id,
        designSnapshot: { documentDesignId: `design-${documentType}` },
        sourceSnapshot: { label: `snap-${id}` },
      };
    },
    async generateOfficialPdf({ officialVerification }) {
      events.push(`generate:${documentType}`);
      assert.equal(officialVerification.qrDataUrl, SAMPLE_QR_DATA_URL);
      return {
        blob: buildPdfBlob(`LOCAL_${documentType}`),
        fileName: `${documentType}-draft.pdf`,
        warnings: [],
      };
    },
  });

  const events = [];
  const storedBytesById = {};
  const downloads = [];
  const progressLog = [];

  const orchestrator = createDocumentIssuanceOrchestrator({
    officialGenerators: {
      certificate: createGeneratorDouble("certificate"),
      paymentReceipt: createGeneratorDouble("paymentReceipt"),
      admissionForm: createGeneratorDouble("admissionForm"),
      studentIdCard: createGeneratorDouble("studentIdCard"),
      hallTicket: createGeneratorDouble("hallTicket"),
    },
    async prepareDocumentIssuanceFn(payload) {
      events.push(`prepare:${payload.documentType}`);
      const issuanceId = `iss-${payload.documentType}-${payload.sourceRecordId}`;
      return {
        data: {
          issuance: {
            id: issuanceId,
            issuanceNumber: `NO-${issuanceId}`,
            status: "Pending",
          },
          verification: {
            qrDataUrl: SAMPLE_QR_DATA_URL,
            verificationCode: `VC-${issuanceId}`,
            verificationUrl: `https://verify.local/verify-document/${issuanceId}`,
          },
        },
      };
    },
    async uploadDocumentIssuanceArtifactFn(issuanceId, blob) {
      events.push(`upload:${issuanceId}`);
      assert.equal(blob instanceof Blob, true);
      storedBytesById[issuanceId] = buildPdfBlob(`STORED_BACKEND_${issuanceId}`);
      return {
        data: {
          id: issuanceId,
          issuanceNumber: `NO-${issuanceId}`,
          status: "Issued",
          artifact: { storageStatus: "Stored" },
        },
      };
    },
    async getDocumentIssuanceByIdFn(issuanceId) {
      events.push(`detail:${issuanceId}`);
      return { data: { id: issuanceId, status: "Pending" } };
    },
    async getDocumentIssuancePdfFn(issuanceId) {
      events.push(`getPdf:${issuanceId}`);
      return {
        blob: storedBytesById[issuanceId],
        fileName: `OFFICIAL_${issuanceId}.pdf`,
        mimeType: "application/pdf",
      };
    },
    async failDocumentIssuanceFn(issuanceId) {
      events.push(`fail:${issuanceId}`);
      return { data: { id: issuanceId, status: "Failed" } };
    },
    downloadPdfBlobFn(blob, baseName) {
      events.push(`download:${baseName}`);
      downloads.push({ blob, baseName });
    },
    generateIdempotencyKeyFn: ({ documentType, sourceRecordId }) =>
      `idem-${documentType}-${sourceRecordId}`,
  });

  // Verify all 5 document types follow exact order and download the backend-stored PDF
  assert.deepEqual(
    [...OFFICIAL_ISSUANCE_DOCUMENT_TYPES].sort(),
    ["admissionForm", "certificate", "hallTicket", "paymentReceipt", "studentIdCard"]
  );
  for (const [docType, id] of [
    ["certificate", "cert-5"],
    ["paymentReceipt", "pay-10"],
    ["admissionForm", "adm-20"],
    ["studentIdCard", "adm-30"],
    ["hallTicket", "ht-40"],
  ]) {
    events.length = 0;
    const res = await orchestrator.issueOfficialDocument({
      documentType: docType,
      recordOrId: { _id: id },
      onProgress: (p) => progressLog.push(p.step),
    });
    assert.equal(res.verificationPreviewOnly, false);
    assert.equal(res.storedPdfRetrieved, false);
    assert.equal(res.fileName, `${docType}-draft.pdf`);
    assert.deepEqual(events, [
      `preload:${docType}`,
      `prepare:${docType}`,
      `generate:${docType}`,
      `upload:iss-${docType}-${id}`,
      `download:${docType}-draft`,
    ]);
  }
  assert.equal(progressLog.includes(ISSUANCE_PROGRESS_STEPS.COMPLETED.step), true);

  // Verify the downloaded Blob is the original generated PDF object (no redundant GET after confirmed upload)
  assert.equal(downloads[0].blob instanceof Blob, true);
  assert.equal(downloads[0].blob.type, "application/pdf");
  assert.equal(
    (await downloads[0].blob.text()).includes("LOCAL_certificate"),
    true
  );
  assert.equal(downloads[1].blob instanceof Blob, true);
  assert.equal(downloads[1].blob.type, "application/pdf");
  assert.equal(
    (await downloads[1].blob.text()).includes("LOCAL_paymentReceipt"),
    true
  );

  // Concurrent duplicate click lock rejects second simultaneous click on same record
  let releasePrepare;
  const lockingOrchestrator = createDocumentIssuanceOrchestrator({
    officialGenerators: {
      paymentReceipt: {
        async prepareOfficialContext() {
          return { sourceRecordId: "pay-lock", designSnapshot: {}, sourceSnapshot: {} };
        },
        async generateOfficialPdf() {
          return { blob: buildPdfBlob("LOCK"), fileName: "lock.pdf", warnings: [] };
        },
      },
    },
    prepareDocumentIssuanceFn: () =>
      new Promise((resolve) => {
        releasePrepare = () =>
          resolve({
            data: {
              issuance: { id: "iss-lock", status: "Pending" },
              verification: { qrDataUrl: SAMPLE_QR_DATA_URL },
            },
          });
      }),
    uploadDocumentIssuanceArtifactFn: async () => ({
      data: { id: "iss-lock", status: "Issued", artifact: { storageStatus: "Stored" } },
    }),
    getDocumentIssuanceByIdFn: async () => ({}),
    getDocumentIssuancePdfFn: async () => ({
      blob: buildPdfBlob("STORED"),
      fileName: "lock.pdf",
    }),
    failDocumentIssuanceFn: async () => ({}),
    downloadPdfBlobFn: () => {},
  });

  const firstRun = lockingOrchestrator.issueOfficialDocument({
    documentType: "paymentReceipt",
    recordOrId: { _id: "pay-lock" },
  });
  await new Promise((r) => setTimeout(r, 15));
  await assert.rejects(
    () =>
      lockingOrchestrator.issueOfficialDocument({
        documentType: "paymentReceipt",
        recordOrId: { _id: "pay-lock" },
      }),
    /already in progress/i
  );
  releasePrepare();
  await firstRun;

  // Idempotent retry when backend already finished Issued + Stored skips generation & upload
  const retryCalls = [];
  const retryOrchestrator = createDocumentIssuanceOrchestrator({
    officialGenerators: {
      hallTicket: {
        async prepareOfficialContext() {
          retryCalls.push("preload");
          return { sourceRecordId: "ht-9", designSnapshot: {}, sourceSnapshot: {} };
        },
        async generateOfficialPdf() {
          retryCalls.push("generate");
          throw new Error("Should not regenerate already-issued record");
        },
      },
    },
    prepareDocumentIssuanceFn: async (p) => {
      retryCalls.push(`prepare:${p.idempotencyKey}`);
      return {
        data: {
          issuance: {
            id: "iss-ht-9",
            issuanceNumber: "ISS-HT-9",
            status: "Issued",
            artifact: { storageStatus: "Stored" },
          },
          verification: { qrDataUrl: SAMPLE_QR_DATA_URL },
        },
      };
    },
    uploadDocumentIssuanceArtifactFn: async () => {
      retryCalls.push("upload");
      throw new Error("Should not re-upload");
    },
    getDocumentIssuanceByIdFn: async () => ({}),
    getDocumentIssuancePdfFn: async () => {
      retryCalls.push("getPdf");
      return { blob: buildPdfBlob("EXISTING"), fileName: "existing.pdf" };
    },
    failDocumentIssuanceFn: async () => {},
    downloadPdfBlobFn: () => retryCalls.push("download"),
  });

  await retryOrchestrator.issueOfficialDocument({
    documentType: "hallTicket",
    recordOrId: { _id: "ht-9" },
    idempotencyKey: "stable-key-123",
  });
  assert.deepEqual(retryCalls, [
    "preload",
    "prepare:stable-key-123",
    "getPdf",
    "download",
  ]);

  // Generation error marks Pending issuance Failed cleanly
  const genFailCalls = [];
  const genFailOrchestrator = createDocumentIssuanceOrchestrator({
    officialGenerators: {
      admissionForm: {
        async prepareOfficialContext() {
          return { sourceRecordId: "adm-err", designSnapshot: {}, sourceSnapshot: {} };
        },
        async generateOfficialPdf() {
          throw new Error("Missing QR placeholder in layout");
        },
      },
    },
    prepareDocumentIssuanceFn: async () => ({
      data: {
        issuance: { id: "iss-gen-err", status: "Pending" },
        verification: { qrDataUrl: SAMPLE_QR_DATA_URL },
      },
    }),
    uploadDocumentIssuanceArtifactFn: async () => ({}),
    getDocumentIssuanceByIdFn: async () => ({}),
    getDocumentIssuancePdfFn: async () => ({}),
    failDocumentIssuanceFn: async (id, reason) => {
      genFailCalls.push({ id, reason });
    },
    downloadPdfBlobFn: () => {},
  });

  await assert.rejects(
    () =>
      genFailOrchestrator.issueOfficialDocument({
        documentType: "admissionForm",
        recordOrId: { _id: "adm-err" },
      }),
    /Missing QR placeholder/i
  );
  assert.equal(genFailCalls.length, 1);
  assert.equal(genFailCalls[0].id, "iss-gen-err");

  // Uncertain network error on upload reconciles cleanly:
  // Case A: backend finished Issued + Stored -> succeeds without calling fail
  let recoveredDownloaded = false;
  let failCalledOnRecovery = false;
  const recoverSuccessOrchestrator = createDocumentIssuanceOrchestrator({
    officialGenerators: {
      studentIdCard: createGeneratorDouble("studentIdCard"),
    },
    prepareDocumentIssuanceFn: async () => ({
      data: {
        issuance: { id: "iss-net-ok", status: "Pending" },
        verification: { qrDataUrl: SAMPLE_QR_DATA_URL },
      },
    }),
    uploadDocumentIssuanceArtifactFn: async () => {
      const err = new Error("Network timeout");
      err.isNetworkError = true;
      throw err;
    },
    getDocumentIssuanceByIdFn: async () => ({
      data: {
        id: "iss-net-ok",
        status: "Issued",
        artifact: { storageStatus: "Stored" },
      },
    }),
    getDocumentIssuancePdfFn: async () => ({
      blob: buildPdfBlob("RECOVERED"),
      fileName: "recovered.pdf",
    }),
    failDocumentIssuanceFn: async () => {
      failCalledOnRecovery = true;
    },
    downloadPdfBlobFn: () => {
      recoveredDownloaded = true;
    },
  });

  const recResult = await recoverSuccessOrchestrator.issueOfficialDocument({
    documentType: "studentIdCard",
    recordOrId: { _id: "adm-rec" },
  });
  assert.equal(recResult.storedPdfRetrieved, true);
  assert.equal(recoveredDownloaded, true);
  assert.equal(failCalledOnRecovery, false);

  // Case B: uncertain upload error while backend remains Pending -> throws RecoverableIssuanceError without fail
  let failCalledOnPending = false;
  const recoverPendingOrchestrator = createDocumentIssuanceOrchestrator({
    officialGenerators: {
      studentIdCard: createGeneratorDouble("studentIdCard"),
    },
    prepareDocumentIssuanceFn: async () => ({
      data: {
        issuance: {
          id: "iss-net-pend",
          issuanceNumber: "ISS-PEND-1",
          status: "Pending",
        },
        verification: { qrDataUrl: SAMPLE_QR_DATA_URL },
      },
    }),
    uploadDocumentIssuanceArtifactFn: async () => {
      const err = new Error("Connection reset");
      err.isNetworkError = true;
      throw err;
    },
    getDocumentIssuanceByIdFn: async () => ({
      data: { id: "iss-net-pend", status: "Pending" },
    }),
    getDocumentIssuancePdfFn: async () => ({}),
    failDocumentIssuanceFn: async () => {
      failCalledOnPending = true;
    },
    downloadPdfBlobFn: () => {},
    generateIdempotencyKeyFn: () => "retry-preserved-key",
  });

  await assert.rejects(
    () =>
      recoverPendingOrchestrator.issueOfficialDocument({
        documentType: "studentIdCard",
        recordOrId: { _id: "adm-pend" },
      }),
    (err) =>
      err instanceof RecoverableIssuanceError &&
      err.canRetry === true &&
      err.idempotencyKey === "retry-preserved-key" &&
      err.issuanceId === "iss-net-pend"
  );
  assert.equal(failCalledOnPending, false);
});

test("admin operational screens expose one official Download PDF action per document without obsolete preview buttons while preserving explicit confirmations, Saved Designs without Issuance History, certificates, and design previews", () => {
  const readRel = (relPath) =>
    fs.readFileSync(path.join(FRONTEND_SRC_ROOT, relPath), "utf8");

  const docStudio = readRel("pages/admin/document-studio/DocumentStudio.jsx");
  assert.equal(docStudio.includes("DocumentIssuanceHistoryTab"), false);
  assert.equal(docStudio.includes("Issuance History"), false);
  assert.equal(docStudio.includes("Saved Designs"), true);
  assert.equal(
    fs.existsSync(
      path.join(
        FRONTEND_SRC_ROOT,
        "pages/admin/document-studio/components/DocumentIssuanceHistoryTab.jsx"
      )
    ),
    false
  );
  assert.equal(
    fs.existsSync(
      path.join(
        FRONTEND_SRC_ROOT,
        "pages/admin/document-studio/components/DocumentIssuanceHistoryTab.css"
      )
    ),
    false
  );

  // Admissions: 1 official Admission Form (LuFileDown) + 1 official ID Card (FaIdCard), zero preview download imports
  const admissions = readRel("pages/admin/admissions/Admissions.jsx");
  assert.equal(admissions.includes("runOfficialIssuanceAction"), true);
  assert.equal(admissions.includes("LuFileDown"), true);
  assert.equal(admissions.includes("FaIdCard"), true);
  assert.equal(admissions.includes("Download Admission Form PDF"), true);
  assert.equal(admissions.includes("Download Student ID Card PDF"), true);
  assert.equal(admissions.includes("requireConfirmation: false"), true);
  assert.equal(
    admissions.includes("downloadAdmissionFormFromDocumentStudio"),
    false
  );
  assert.equal(
    admissions.includes("downloadStudentIdCardFromDocumentStudio"),
    false
  );
  assert.equal(/Download Preview/i.test(admissions), false);

  // Hall Ticket Management: 1 official Download Hall Ticket PDF (LuTicket) + separate Reissue confirmation modal
  const hallTickets = readRel("pages/admin/students/HallTicketManagement.jsx");
  assert.equal(hallTickets.includes("runOfficialIssuanceAction"), true);
  assert.equal(hallTickets.includes("LuTicket"), true);
  assert.equal(hallTickets.includes("Download Hall Ticket PDF"), true);
  assert.equal(hallTickets.includes("requireConfirmation: false"), true);
  assert.equal(hallTickets.includes("openReissueModal"), true);
  assert.equal(
    hallTickets.includes("downloadHallTicketFromDocumentStudio"),
    false
  );
  assert.equal(/Preview PDF/i.test(hallTickets), false);

  // Payment History, View Payment, Student Table: single official LuFileDown download action, zero preview-only receipt buttons
  const paymentHistory = readRel(
    "pages/admin/payments/StudentPaymentHistory.jsx"
  );
  const viewPayment = readRel("pages/admin/payments/ViewPayment.jsx");
  const studentTable = readRel("components/students/StudentTable.jsx");

  for (const src of [paymentHistory, viewPayment, studentTable]) {
    assert.equal(src.includes("runOfficialIssuanceAction"), true);
    assert.equal(src.includes("LuFileDown"), true);
    assert.equal(src.includes("requireConfirmation: false"), true);
    assert.equal(src.includes("downloadPaymentReceiptFromDocumentStudio"), false);
    assert.equal(/Download Preview/i.test(src), false);
  }
  assert.equal(paymentHistory.includes("Download Receipt PDF"), true);
  assert.equal(viewPayment.includes("Download Receipt PDF"), true);
  assert.equal(studentTable.includes("Download Receipt PDF"), true);

  // Explicit reissue confirmation preserved in officialIssuanceUiAction.js
  const uiAction = readRel("utils/officialIssuanceUiAction.js");
  assert.equal(uiAction.includes("requireConfirmation = false"), true);
  assert.equal(uiAction.includes("Confirm Reissue"), true);

  // All 5 generators are registered in issueOfficialDocumentFromDocumentStudio.js
  const entry = readRel("utils/issueOfficialDocumentFromDocumentStudio.js");
  for (const key of [
    "certificate: createCertificateOfficialPdfGenerator(",
    "admissionForm: createAdmissionFormOfficialPdfGenerator(",
    "paymentReceipt: createPaymentReceiptOfficialPdfGenerator(",
    "studentIdCard: createStudentIdCardOfficialPdfGenerator(",
    "hallTicket: createHallTicketOfficialPdfGenerator(",
  ]) {
    assert.equal(entry.includes(key), true);
  }

  // Certificates use shared official issuance for Download PDF across row, card, and details modal while retaining Generate Certificate lifecycle
  const certificates = readRel("pages/admin/certificates/Certificates.jsx");
  const certIssue = readRel("pages/admin/certificates/CertificateIssueAction.jsx");
  assert.equal(certificates.includes("runOfficialIssuanceAction"), true);
  assert.equal(certificates.includes('documentType: "certificate"'), true);
  assert.equal(certificates.includes("handleDownloadOfficialPdf(item)"), true);
  assert.equal(certificates.includes("handleDownloadOfficialPdf(selected)"), true);
  assert.equal(certificates.includes('status !== "Revoked"'), true);
  assert.equal(certificates.includes("CertificateIssueAction"), true);
  assert.equal(certificates.includes("getCertificatePdf"), false);
  assert.equal(certIssue.includes("FiAward"), true);
  assert.equal(certIssue.includes("Generate Certificate"), true);
  assert.equal(certIssue.includes("reserveCertificateGeneration"), true);

  // Internal Document Studio & Certificate design preview controls remain intact
  const designEditor = readRel(
    "pages/admin/document-studio/DocumentDesignEditor.jsx"
  );
  for (const modalName of [
    "CertificatePreviewModal",
    "AdmissionFormPreviewModal",
    "PaymentReceiptPreviewModal",
    "StudentIdCardPreviewModal",
    "HallTicketPreviewModal",
  ]) {
    assert.equal(designEditor.includes(modalName), true);
  }
});

test("HTTP 200 reusable issuance skips PDF generation/upload/QR, handles post-storage download retry, and creates new issuance when content changes", async () => {
  let prepareCalls = 0;
  let generateCalls = 0;
  let uploadCalls = 0;
  let failCalls = 0;
  let downloadAttempts = 0;

  const existingStoredBlob = buildPdfBlob("REUSED_STORED_PDF");
  const newStoredBlob = buildPdfBlob("NEW_STORED_PDF");
  const downloads = [];
  let contentChanged = false;
  let failNextBrowserDownload = true;

  const orchestrator = createDocumentIssuanceOrchestrator({
    officialGenerators: {
      paymentReceipt: {
        async prepareOfficialContext() {
          return {
            sourceRecordId: "pay-reuse-1",
            designSnapshot: { documentDesignId: "design-1" },
            sourceSnapshot: { receiptNo: "RCP-1" },
          };
        },
        async generateOfficialPdf() {
          generateCalls += 1;
          return {
            blob: buildPdfBlob("LOCAL_GENERATED"),
            fileName: "local.pdf",
            warnings: [],
          };
        },
      },
    },
    async prepareDocumentIssuanceFn() {
      prepareCalls += 1;
      if (!contentChanged) {
        return {
          data: {
            idempotentReplay: false,
            reusedExisting: true,
            inProgress: false,
            issuance: {
              id: "iss-reused-1",
              issuanceNumber: "ISS-RCPT-2026-000101",
              status: "Issued",
              artifact: { storageStatus: "Stored" },
            },
            // Intentionally omit QR verification data to prove reuse does not require it.
            verification: null,
          },
        };
      }

      return {
        data: {
          idempotentReplay: false,
          reusedExisting: false,
          inProgress: false,
          issuance: {
            id: "iss-new-2",
            issuanceNumber: "ISS-RCPT-2026-000102",
            status: "Pending",
          },
          verification: {
            qrDataUrl: SAMPLE_QR_DATA_URL,
            verificationCode: "ISS-RCPT-2026-000102",
            verificationUrl: "https://verify.local/verify-document/new-2",
          },
        },
      };
    },
    async uploadDocumentIssuanceArtifactFn(issuanceId) {
      uploadCalls += 1;
      return {
        data: {
          id: issuanceId,
          issuanceNumber: "ISS-RCPT-2026-000102",
          status: "Issued",
          artifact: { storageStatus: "Stored" },
        },
      };
    },
    async getDocumentIssuanceByIdFn() {
      return { data: {} };
    },
    async getDocumentIssuancePdfFn(issuanceId) {
      return {
        blob: issuanceId === "iss-reused-1" ? existingStoredBlob : newStoredBlob,
        fileName: `${issuanceId}.pdf`,
        mimeType: "application/pdf",
      };
    },
    async failDocumentIssuanceFn() {
      failCalls += 1;
    },
    downloadPdfBlobFn(blob, baseName) {
      downloadAttempts += 1;
      if (failNextBrowserDownload) {
        failNextBrowserDownload = false;
        throw new Error("Simulated browser save-file cancel");
      }
      downloads.push({ blob, baseName });
    },
  });

  // Simulated download failure after storage fails cleanly without calling backend fail
  await assert.rejects(
    () =>
      orchestrator.issueOfficialDocument({
        documentType: "paymentReceipt",
        recordOrId: "pay-reuse-1",
      }),
    /Simulated browser save-file cancel/i
  );
  assert.equal(failCalls, 0);
  assert.equal(generateCalls, 0);
  assert.equal(uploadCalls, 0);

  // Fresh click reuses same stored PDF directly without calling generateOfficialPdf or upload
  const reuseResult = await orchestrator.issueOfficialDocument({
    documentType: "paymentReceipt",
    recordOrId: "pay-reuse-1",
  });
  assert.equal(reuseResult.reusedExisting, true);
  assert.equal(reuseResult.waitedForConcurrent, false);
  assert.equal(reuseResult.storedPdfRetrieved, true);
  assert.equal(reuseResult.issuance.id, "iss-reused-1");
  assert.equal(generateCalls, 0);
  assert.equal(uploadCalls, 0);
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].blob, existingStoredBlob);

  // When backend detects changed content (HTTP 201 Pending), creates new issuance
  contentChanged = true;
  const newResult = await orchestrator.issueOfficialDocument({
    documentType: "paymentReceipt",
    recordOrId: "pay-reuse-1",
  });
  assert.equal(newResult.reusedExisting, false);
  assert.equal(newResult.issuance.id, "iss-new-2");
  assert.equal(prepareCalls, 3);
  assert.equal(generateCalls, 1);
  assert.equal(uploadCalls, 1);
  assert.equal(downloads.length, 2);
  assert.equal(downloads[1].blob instanceof Blob, true);
  assert.equal(downloads[1].blob.type, "application/pdf");
  assert.equal(newResult.storedPdfRetrieved, false);
  // 3 attempts were from the prior repeat-download retry test; 0 new GET /pdf after confirmed upload
  assert.equal(downloadAttempts, 3);
});

test("HTTP 202 concurrent in-progress polls safely, downloads on Issued+Stored, stops on terminal states, and handles bounded timeout without duplicating", async () => {
  const sleepCalls = [];
  const createPollingOrchestrator = ({
    pollResponses,
    tickStepMs = 2000,
    pollTimeoutMs = 10000,
  }) => {
    let currentTime = 0;
    let pollIdx = 0;
    let prepareCalls = 0;
    let generateCalls = 0;
    let uploadCalls = 0;
    let failCalls = 0;
    const downloads = [];
    const storedBlob = buildPdfBlob("CONCURRENT_WINNER_PDF");

    const orchestrator = createDocumentIssuanceOrchestrator({
      officialGenerators: {
        hallTicket: {
          async prepareOfficialContext() {
            return {
              sourceRecordId: "ht-poll-1",
              designSnapshot: { documentDesignId: "design-ht" },
              sourceSnapshot: { documentNumber: "HT-1" },
            };
          },
          async generateOfficialPdf() {
            generateCalls += 1;
            return { blob: buildPdfBlob("NEVER"), fileName: "never.pdf", warnings: [] };
          },
        },
      },
      async prepareDocumentIssuanceFn() {
        prepareCalls += 1;
        return {
          data: {
            idempotentReplay: false,
            reusedExisting: false,
            inProgress: true,
            issuance: {
              id: "iss-pending-winner",
              issuanceNumber: "ISS-HT-2026-000555",
              status: "Pending",
            },
            verification: null,
          },
        };
      },
      async uploadDocumentIssuanceArtifactFn() {
        uploadCalls += 1;
        throw new Error("Upload must never run on HTTP 202");
      },
      async getDocumentIssuanceByIdFn(id) {
        assert.equal(id, "iss-pending-winner");
        const resp =
          pollResponses[Math.min(pollIdx, pollResponses.length - 1)];
        pollIdx += 1;
        return { data: resp };
      },
      async getDocumentIssuancePdfFn() {
        return {
          blob: storedBlob,
          fileName: "HT-ISS-555.pdf",
          mimeType: "application/pdf",
        };
      },
      async failDocumentIssuanceFn() {
        failCalls += 1;
      },
      downloadPdfBlobFn(blob, baseName) {
        downloads.push({ blob, baseName });
      },
      sleepFn: async (ms) => {
        sleepCalls.push(ms);
        currentTime += tickStepMs;
      },
      nowFn: () => currentTime,
      pollIntervalMs: 2000,
      pollTimeoutMs,
    });

    return {
      orchestrator,
      getCounts: () => ({
        prepareCalls,
        generateCalls,
        uploadCalls,
        failCalls,
        pollCalls: pollIdx,
      }),
      downloads,
      storedBlob,
    };
  };

  // Case A: Polls Pending -> Pending -> Issued + Stored -> downloads winner PDF
  const winSetup = createPollingOrchestrator({
    pollResponses: [
      { id: "iss-pending-winner", status: "Pending" },
      { id: "iss-pending-winner", status: "Pending" },
      {
        id: "iss-pending-winner",
        issuanceNumber: "ISS-HT-2026-000555",
        status: "Issued",
        artifact: { storageStatus: "Stored" },
      },
    ],
  });
  const winRes = await winSetup.orchestrator.issueOfficialDocument({
    documentType: "hallTicket",
    recordOrId: "ht-poll-1",
  });
  assert.equal(winRes.waitedForConcurrent, true);
  assert.equal(winRes.reusedExisting, true);
  assert.equal(winSetup.downloads.length, 1);
  assert.equal(winSetup.downloads[0].blob, winSetup.storedBlob);
  assert.deepEqual(winSetup.getCounts(), {
    prepareCalls: 1,
    generateCalls: 0,
    uploadCalls: 0,
    failCalls: 0,
    pollCalls: 3,
  });

  // Case B: Stops cleanly on Failed
  const failSetup = createPollingOrchestrator({
    pollResponses: [
      { id: "iss-pending-winner", status: "Pending" },
      {
        id: "iss-pending-winner",
        status: "Failed",
        failureReason: "PDF exceeded 10 MB limit",
      },
    ],
  });
  await assert.rejects(
    () =>
      failSetup.orchestrator.issueOfficialDocument({
        documentType: "hallTicket",
        recordOrId: "ht-poll-1",
      }),
    /failed: PDF exceeded 10 MB limit/i
  );
  assert.equal(failSetup.getCounts().failCalls, 0);
  assert.equal(failSetup.getCounts().prepareCalls, 1);

  // Case C: Stops cleanly on Revoked & Superseded
  for (const terminalStatus of ["Revoked", "Superseded"]) {
    const termSetup = createPollingOrchestrator({
      pollResponses: [{ id: "iss-pending-winner", status: terminalStatus }],
    });
    await assert.rejects(
      () =>
        termSetup.orchestrator.issueOfficialDocument({
          documentType: "hallTicket",
          recordOrId: "ht-poll-1",
        }),
      new RegExp(`became ${terminalStatus}`, "i")
    );
    assert.equal(termSetup.getCounts().prepareCalls, 1);
  }

  // Case D: Bounded timeout throws IssuancePendingTimeoutError without failing or duplicating
  const timeoutSetup = createPollingOrchestrator({
    pollResponses: [{ id: "iss-pending-winner", status: "Pending" }],
    pollTimeoutMs: 6000,
  });
  await assert.rejects(
    () =>
      timeoutSetup.orchestrator.issueOfficialDocument({
        documentType: "hallTicket",
        recordOrId: "ht-poll-1",
      }),
    (err) =>
      err instanceof IssuancePendingTimeoutError &&
      err.stillInProgress === true &&
      err.canRetry === true &&
      /still processing/i.test(err.message)
  );
  assert.equal(timeoutSetup.getCounts().prepareCalls, 1);
  assert.equal(timeoutSetup.getCounts().failCalls, 0);
  assert.equal(timeoutSetup.getCounts().uploadCalls, 0);
});
