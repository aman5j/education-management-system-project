import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { JSDOM } from "jsdom";
import {
  NO_ACTIVE_DEFAULT_ADMISSION_DESIGN_ERROR,
  buildAdmissionPdfFileBaseName,
  createAdmissionFormPdfDownloader,
  extractAdmissionRecordId,
  selectActiveDefaultAdmissionDesign,
} from "./admissionFormPdfDownloader.js";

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

  previewRendererModule = await import("../core/documentPreviewRenderer.js");
});

after(() => {
  globalThis.window = previousWindow;
  globalThis.document = previousDocument;
  globalThis.DOMParser = previousDOMParser;
  globalThis.HTMLElement = previousHTMLElement;
  dom?.window?.close();
});

const buildDesignRecord = ({
  id = "design-active-default",
  name = "Primary Admission Form",
  status = "Active",
  isDefault = true,
  documentType = "admissionForm",
  headingText = "Institute Admission Form",
} = {}) => ({
  id,
  name,
  status,
  isDefault,
  documentType,
  version: 2,
  orientation: "portrait",
  canvas: { width: 794, height: 1123 },
  layout: {
    backgroundColor: "#ffffff",
    fabric: {
      version: "6.7.1",
      objects: [
        {
          type: "i-text",
          left: 40,
          top: 40,
          width: 400,
          fontSize: 22,
          fontFamily: "Arial",
          text: headingText,
        },
        {
          type: "i-text",
          left: 40,
          top: 90,
          width: 300,
          fontSize: 18,
          fontFamily: "Arial",
          text: "{{student.name}}",
          dynamicFieldToken: "{{student.name}}",
          dynamicFieldLabel: "Student Name",
          dynamicFieldKind: "text",
        },
        {
          type: "i-text",
          left: 40,
          top: 130,
          width: 240,
          fontSize: 16,
          fontFamily: "Arial",
          text: "{{verification.code}}",
          dynamicFieldToken: "{{verification.code}}",
          dynamicFieldLabel: "Verification Code",
          dynamicFieldKind: "text",
        },
        {
          type: "ImagePlaceholder",
          left: 40,
          top: 180,
          width: 140,
          height: 140,
          dynamicFieldToken: "{{verification.qr}}",
          dynamicFieldLabel: "Verification QR Code",
          dynamicFieldKind: "image",
        },
      ],
    },
  },
});

test("selects strictly Active Default admissionForm design and rejects Draft or non-default", () => {
  assert.equal(
    selectActiveDefaultAdmissionDesign([
      { id: "d1", documentType: "admissionForm", status: "Draft", isDefault: true },
      { id: "d2", documentType: "admissionForm", status: "Active", isDefault: false },
      { id: "d3", documentType: "paymentReceipt", status: "Active", isDefault: true },
    ]),
    null
  );

  const chosen = selectActiveDefaultAdmissionDesign([
    { id: "d1", documentType: "admissionForm", status: "Draft", isDefault: false },
    { id: "d2", documentType: "admissionForm", status: "Active", isDefault: false },
    { id: "d3", documentType: "admissionForm", status: "Active", isDefault: true },
  ]);
  assert.equal(chosen?.id, "d3");
});

test("throws clear actionable error when no Active Default Admission Form design exists", async () => {
  const downloader = createAdmissionFormPdfDownloader({
    getDesignsFn: async () => ({
      success: true,
      data: [
        { id: "draft-1", documentType: "admissionForm", status: "Draft", isDefault: true },
        { id: "active-non-default", documentType: "admissionForm", status: "Active", isDefault: false },
      ],
    }),
    getDesignFn: async () => {
      throw new Error("Should not fetch full design when no active default exists");
    },
    loadAdmissionPreviewDataFn: async () => {
      throw new Error("Should not load admission preview data when design is missing");
    },
  });

  await assert.rejects(
    () => downloader({ _id: "adm-100" }),
    (error) => error?.message === NO_ACTIVE_DEFAULT_ADMISSION_DESIGN_ERROR
  );

  await assert.rejects(
    () => downloader({}),
    /Admission ID is required/
  );
  assert.equal(extractAdmissionRecordId({ _id: " adm-12 " }), "adm-12");
});

test("rejects fetched design if status changed to Draft or default changed concurrently", async () => {
  const downloader = createAdmissionFormPdfDownloader({
    getDesignsFn: async () => ({
      success: true,
      data: [
        { id: "design-1", documentType: "admissionForm", status: "Active", isDefault: true },
      ],
    }),
    getDesignFn: async () => ({
      success: true,
      data: buildDesignRecord({ id: "design-1", status: "Draft", isDefault: true }),
    }),
    loadAdmissionPreviewDataFn: async () => {
      throw new Error("Should not fetch admission data for Draft design");
    },
  });

  await assert.rejects(
    () => downloader({ _id: "adm-100" }),
    (error) => error?.message === NO_ACTIVE_DEFAULT_ADMISSION_DESIGN_ERROR
  );
});

test("loads fresh admission data, renders Document Studio layout with preview-only QR, preserves original layout, generates PDF, uses safe filename, and disposes canvas", async () => {
  const savedDesign = buildDesignRecord({
    id: "design-v2",
    name: "Studio Admission 2026",
    headingText: "Custom Saved Studio Heading",
  });
  const originalSnapshot = JSON.stringify(savedDesign.layout);

  let requestedQuery = null;
  let fetchedDesignId = null;
  let loadedAdmissionId = null;
  let pdfCallArgs = null;
  let downloadedFileBase = null;
  let disposedOnSuccess = false;
  let renderedQrWarningVisible = false;

  const downloader = createAdmissionFormPdfDownloader({
    getDesignsFn: async (params) => {
      requestedQuery = params;
      return {
        success: true,
        data: [
          {
            id: "active-other",
            documentType: "admissionForm",
            status: "Active",
            isDefault: false,
          },
          {
            id: savedDesign.id,
            documentType: "admissionForm",
            status: "Active",
            isDefault: true,
          },
        ],
      };
    },
    getDesignFn: async (designId) => {
      fetchedDesignId = designId;
      return { success: true, data: savedDesign };
    },
    loadAdmissionPreviewDataFn: async (admissionId) => {
      loadedAdmissionId = admissionId;
      return {
        tokenValues: {
          "{{student.name}}": "Ananya Verma",
          "{{verification.code}}": "PREVIEW-ONLY",
          "{{verification.qr}}": "",
        },
        summary: {
          studentName: "Ananya Verma",
          rollNo: "RN/2026 07",
        },
        warnings: [],
      };
    },
    renderPreviewCanvasFn: async (args) => {
      const rendered = await previewRendererModule.renderDocumentPreviewCanvas(args);
      const originalDispose = rendered.canvas.dispose.bind(rendered.canvas);
      const texts = rendered.canvas
        .getObjects()
        .filter((obj) => typeof obj.text === "string")
        .map((obj) => obj.text);

      renderedQrWarningVisible =
        texts.includes(previewRendererModule.PREVIEW_ONLY_QR_TEXT) &&
        texts.includes("PREVIEW-ONLY") &&
        texts.includes("Ananya Verma") &&
        texts.includes("Custom Saved Studio Heading");

      rendered.canvas.dispose = () => {
        disposedOnSuccess = true;
        originalDispose();
      };
      return rendered;
    },
    createPdfBlobFn: async (args) => {
      pdfCallArgs = args;
      return new Blob(["%PDF-1.4 sample"], { type: "application/pdf" });
    },
    downloadPdfBlobFn: (_blob, fileBase) => {
      downloadedFileBase = fileBase;
    },
  });

  const result = await downloader({
    _id: "adm-555",
    student_id: { firstName: "Stale Name", rollNo: "STALE" },
  });

  assert.deepEqual(requestedQuery, {
    documentType: "admissionForm",
    status: "Active",
  });
  assert.equal(fetchedDesignId, "design-v2");
  assert.equal(loadedAdmissionId, "adm-555");
  assert.equal(renderedQrWarningVisible, true);
  assert.equal(downloadedFileBase, "Admission-Form-RN_2026_07");
  assert.equal(result.fileName, "Admission-Form-RN_2026_07.pdf");
  assert.equal(result.designName, "Studio Admission 2026");
  assert.equal(result.verificationPreviewOnly, true);
  assert.equal(pdfCallArgs?.fileName, "Admission-Form-RN_2026_07");
  assert.equal(pdfCallArgs?.documentTitle, "Studio Admission 2026 - Ananya Verma");
  assert.equal(pdfCallArgs?.multiplier, 3);
  assert.equal(pdfCallArgs?.imageFormat, "jpeg");
  assert.equal(pdfCallArgs?.imageQuality, 0.89);
  assert.equal(disposedOnSuccess, true);
  assert.equal(JSON.stringify(savedDesign.layout), originalSnapshot);
});

test("disposes temporary Fabric canvas even when createPdfBlob fails (e.g., oversized PDF)", async () => {
  let disposedOnFailure = false;

  const downloader = createAdmissionFormPdfDownloader({
    getDesignsFn: async () => ({
      success: true,
      data: [
        { id: "design-1", documentType: "admissionForm", status: "Active", isDefault: true },
      ],
    }),
    getDesignFn: async () => ({
      success: true,
      data: buildDesignRecord({ id: "design-1" }),
    }),
    loadAdmissionPreviewDataFn: async () => ({
      tokenValues: { "{{student.name}}": "Karan Mehta" },
      summary: { studentName: "Karan Mehta", rollNo: "RN-99" },
      warnings: [],
    }),
    renderPreviewCanvasFn: async (args) => {
      const rendered = await previewRendererModule.renderDocumentPreviewCanvas(args);
      const originalDispose = rendered.canvas.dispose.bind(rendered.canvas);
      rendered.canvas.dispose = () => {
        disposedOnFailure = true;
        originalDispose();
      };
      return rendered;
    },
    createPdfBlobFn: async () => {
      throw new Error(
        "The generated PDF exceeds the 25 MB limit. Reduce image size or design complexity."
      );
    },
    downloadPdfBlobFn: () => {
      throw new Error("Should not trigger download on PDF failure");
    },
  });

  await assert.rejects(
    () => downloader({ _id: "adm-99" }),
    /25 MB limit/
  );
  assert.equal(disposedOnFailure, true);
});

test("switching default template selects the newly updated default on next download", async () => {
  let currentDefaultId = "template-a";
  const templates = {
    "template-a": buildDesignRecord({
      id: "template-a",
      name: "Template A",
      isDefault: true,
    }),
    "template-b": buildDesignRecord({
      id: "template-b",
      name: "Template B",
      isDefault: false,
    }),
  };

  const downloader = createAdmissionFormPdfDownloader({
    getDesignsFn: async () => ({
      success: true,
      data: Object.values(templates).map((item) => ({
        id: item.id,
        name: item.name,
        documentType: item.documentType,
        status: item.status,
        isDefault: item.id === currentDefaultId,
      })),
    }),
    getDesignFn: async (id) => ({
      success: true,
      data: {
        ...templates[id],
        isDefault: id === currentDefaultId,
      },
    }),
    loadAdmissionPreviewDataFn: async () => ({
      tokenValues: { "{{student.name}}": "Meera Iyer" },
      summary: { studentName: "Meera Iyer", rollNo: "RN-2026-88" },
      warnings: [],
    }),
    createPdfBlobFn: async () =>
      new Blob(["%PDF-1.4 ok"], { type: "application/pdf" }),
    downloadPdfBlobFn: () => {},
  });

  const first = await downloader({ _id: "adm-88" });
  assert.equal(first.designId, "template-a");
  assert.equal(first.designName, "Template A");

  // Simulate admin changing the default design in Document Studio.
  currentDefaultId = "template-b";

  const second = await downloader({ _id: "adm-88" });
  assert.equal(second.designId, "template-b");
  assert.equal(second.designName, "Template B");
  assert.equal(
    buildAdmissionPdfFileBaseName({
      previewData: { summary: { rollNo: "—" } },
      admission: { student_id: { rollNo: "R/10#2" } },
    }),
    "Admission-Form-R_10_2"
  );
});
