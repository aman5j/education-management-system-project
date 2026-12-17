import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { JSDOM } from "jsdom";
import {
  EMPTY_FIELD_PLACEHOLDER,
  PREVIEW_VERIFICATION_CODE,
  PREVIEW_VERIFICATION_QR_LABEL,
  PREVIEW_VERIFICATION_URL,
  createHallTicketProvider,
  formatHallTicketDate,
  formatHallTicketNumber,
  formatHallTicketOption,
  formatHallTicketTime,
  normalizeHallTicketPreviewData,
} from "./hallTicketMapper.js";
import {
  CANCELLED_HALL_TICKET_ERROR,
  INACTIVE_HALL_TICKET_ERROR,
  NO_ACTIVE_DEFAULT_HALL_TICKET_DESIGN_ERROR,
  buildHallTicketPdfFileBaseName,
  createHallTicketPdfDownloader,
  extractHallTicketId,
  selectActiveDefaultHallTicketDesign,
} from "./hallTicketPdfDownloader.js";
import {
  getDocumentFieldCategories,
  getDocumentFields,
  isDocumentFieldSupported,
} from "../registry/documentFieldRegistry.js";
import {
  getDocumentTypeById,
  isDocumentFieldAllowed,
} from "../registry/documentTypes.js";

let previewRendererModule;
let dom;
let previousWindow;
let previousDocument;
let previousDOMParser;
let previousHTMLElement;

before(async () => {
  dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
    url: "https://hall-ticket-preview.local/",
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

const buildSavedHallTicketDesign = ({
  id = "hallticket-default-1",
  name = "Standard Hall Ticket",
  status = "Active",
  isDefault = true,
  documentType = "hallTicket",
  canvas = { width: 794, height: 1123 },
  layout = null,
} = {}) => ({
  id,
  name,
  status,
  isDefault,
  documentType,
  version: 2,
  orientation: "portrait",
  canvas,
  layout:
    layout === null
      ? {
          backgroundColor: "#ffffff",
          fabric: {
            version: "6.7.1",
            objects: [
              {
                type: "i-text",
                left: 32,
                top: 30,
                text: "{{institute.name}}",
                dynamicFieldToken: "{{institute.name}}",
                dynamicFieldLabel: "Institute Name",
                dynamicFieldKind: "text",
                fill: "#172033",
                fontSize: 22,
                fontFamily: "Arial",
              },
              {
                type: "i-text",
                left: 32,
                top: 72,
                text: "{{hallTicket.number}} - {{student.name}}",
                fill: "#1e293b",
                fontSize: 16,
                fontFamily: "Arial",
              },
              {
                type: "ImagePlaceholder",
                left: 560,
                top: 30,
                width: 120,
                height: 150,
                dynamicFieldToken: "{{student.photo}}",
                dynamicFieldLabel: "Student Photo",
                dynamicFieldKind: "image",
              },
              {
                type: "ImagePlaceholder",
                left: 560,
                top: 220,
                width: 140,
                height: 140,
                dynamicFieldToken: "{{verification.qr}}",
                dynamicFieldLabel: "Verification QR",
                dynamicFieldKind: "image",
              },
            ],
          },
        }
      : layout,
});

test("Hall Ticket field catalog is unique, verified, isolated by document type, and preserves certificate/other catalogs", () => {
  const fields = getDocumentFields("hallTicket");
  assert.equal(fields.length, 28);

  const tokens = fields.map((field) => field.token);
  const paths = fields.map((field) => field.path);
  assert.equal(new Set(tokens).size, fields.length);
  assert.equal(new Set(paths).size, fields.length);

  assert.deepEqual(getDocumentFieldCategories("hallTicket"), [
    "Hall Ticket",
    "Student",
    "Course",
    "Examination",
    "Institute",
    "Verification",
  ]);

  assert.equal(
    isDocumentFieldSupported("hallTicket", "{{hallTicket.number}}"),
    true
  );
  assert.equal(
    isDocumentFieldSupported("hallTicket", "{{exam.reportingTime}}"),
    true
  );
  assert.equal(
    isDocumentFieldSupported("hallTicket", "{{student.signature}}"),
    true
  );
  assert.equal(
    isDocumentFieldSupported("hallTicket", "{{verification.qr}}"),
    true
  );

  // Isolated from payment/admission/invented exam fields
  assert.equal(
    isDocumentFieldAllowed("hallTicket", "payment.receiptNo"),
    false
  );
  assert.equal(isDocumentFieldAllowed("hallTicket", "exam.name"), false);
  assert.equal(isDocumentFieldAllowed("hallTicket", "fee.finalAmount"), false);

  // Existing document catalogs remain unchanged
  assert.equal(getDocumentFields("certificate").length, 29);
  assert.equal(getDocumentFields("studentIdCard").length, 24);

  const typeMeta = getDocumentTypeById("hallTicket");
  assert.equal(typeMeta.status, "planned");
  assert.equal(
    typeMeta.integration,
    "hall-ticket-preview-download-ready-issuance-pending"
  );
});

test("Hall Ticket mapper and provider map verified fields, reject unsafe assets, isolate Active tickets, and keep QR preview-only", async () => {
  assert.equal(formatHallTicketDate("2026-08-20T00:00:00.000Z"), "20 Aug 2026");
  assert.equal(formatHallTicketTime("09:30"), "09:30 AM");
  assert.equal(formatHallTicketTime("14:00"), "02:00 PM");
  assert.equal(formatHallTicketNumber(100), "100");
  assert.equal(formatHallTicketNumber(2.5), "2.5");

  const sampleTicket = {
    _id: "65f0c1111111111111111111",
    hallTicketNo: "HT-2026-ABC123",
    status: "Active",
    createdAt: "2026-08-01T00:00:00.000Z",
    examDate: "2026-08-20T00:00:00.000Z",
    reportingTime: "09:30",
    startTime: "10:00",
    endTime: "12:00",
    student_id: {
      _id: "65f0s2222222222222222222",
      firstName: "Aarav",
      surname: "Sharma",
      fatherName: "Rajesh Sharma",
      rollNo: "EMS-2026-042",
      profileImage: "/uploads/students/aarav.png",
      signature: "/uploads/students/aarav-sig.png",
    },
    course_id: {
      _id: "65f0c3333333333333333333",
      courseTitle: "Full Stack Web Development",
    },
    exam_id: {
      _id: "65f0e4444444444444444444",
      totalQuestions: 50,
      totalMarks: 100,
      marksPerQuestion: 2,
    },
  };

  const sampleSettings = {
    instituteName: "Apex Technical Institute",
    logoUrl: "/uploads/institute/logo.png",
    address: "221B MG Road",
    phone: "9822001100",
    email: "info@apex.edu.in",
    website: "https://apex.edu.in",
    stampUrl: "/uploads/institute/stamp.png",
    ownerName: "Dr. Meera Kulkarni",
    ownerSignatureUrl: "/uploads/institute/owner-sig.png",
  };

  const normalized = normalizeHallTicketPreviewData({
    hallTicket: sampleTicket,
    instituteSettings: sampleSettings,
    resolveAssetUrlFn: (asset) => `https://api.example.test${asset}`,
  });

  assert.equal(normalized.relations.hasHallTicket, true);
  assert.equal(normalized.relations.hasStudent, true);
  assert.equal(normalized.relations.hasCourse, true);
  assert.equal(normalized.relations.hasExam, true);

  assert.equal(normalized.tokenValues["{{hallTicket.number}}"], "HT-2026-ABC123");
  assert.equal(normalized.tokenValues["{{hallTicket.status}}"], "Active");
  assert.equal(normalized.tokenValues["{{hallTicket.issuedDate}}"], "01 Aug 2026");
  assert.equal(normalized.tokenValues["{{student.name}}"], "Aarav Sharma");
  assert.equal(normalized.tokenValues["{{student.rollNo}}"], "EMS-2026-042");
  assert.equal(normalized.tokenValues["{{student.fatherName}}"], "Rajesh Sharma");
  assert.equal(
    normalized.tokenValues["{{student.photo}}"],
    "https://api.example.test/uploads/students/aarav.png"
  );
  assert.equal(
    normalized.tokenValues["{{student.signature}}"],
    "https://api.example.test/uploads/students/aarav-sig.png"
  );
  assert.equal(
    normalized.tokenValues["{{course.name}}"],
    "Full Stack Web Development"
  );
  assert.equal(normalized.tokenValues["{{exam.date}}"], "20 Aug 2026");
  assert.equal(normalized.tokenValues["{{exam.reportingTime}}"], "09:30 AM");
  assert.equal(normalized.tokenValues["{{exam.startTime}}"], "10:00 AM");
  assert.equal(normalized.tokenValues["{{exam.endTime}}"], "12:00 PM");
  assert.equal(normalized.tokenValues["{{exam.totalQuestions}}"], "50");
  assert.equal(normalized.tokenValues["{{exam.totalMarks}}"], "100");
  assert.equal(normalized.tokenValues["{{exam.marksPerQuestion}}"], "2");
  assert.equal(
    normalized.tokenValues["{{institute.name}}"],
    "Apex Technical Institute"
  );
  assert.equal(
    normalized.tokenValues["{{institute.logo}}"],
    "https://api.example.test/uploads/institute/logo.png"
  );
  assert.equal(normalized.tokenValues["{{institute.address}}"], "221B MG Road");
  assert.equal(normalized.tokenValues["{{institute.phone}}"], "9822001100");
  assert.equal(normalized.tokenValues["{{institute.email}}"], "info@apex.edu.in");
  assert.equal(normalized.tokenValues["{{institute.website}}"], "https://apex.edu.in");
  assert.equal(
    normalized.tokenValues["{{institute.stamp}}"],
    "https://api.example.test/uploads/institute/stamp.png"
  );
  assert.equal(
    normalized.tokenValues["{{institute.ownerName}}"],
    "Dr. Meera Kulkarni"
  );
  assert.equal(
    normalized.tokenValues["{{institute.ownerSignature}}"],
    "https://api.example.test/uploads/institute/owner-sig.png"
  );

  // Preview-only QR values & zero ObjectId leaks
  assert.equal(normalized.tokenValues["{{verification.qr}}"], "");
  assert.equal(
    normalized.tokenValues["{{verification.code}}"],
    PREVIEW_VERIFICATION_CODE
  );
  assert.equal(
    normalized.tokenValues["{{verification.url}}"],
    PREVIEW_VERIFICATION_URL
  );
  assert.equal(
    normalized.values.verification.qrLabel,
    PREVIEW_VERIFICATION_QR_LABEL
  );
  const serializedTokens = JSON.stringify(normalized.tokenValues);
  assert.equal(serializedTokens.includes("65f0c1111111111111111111"), false);
  assert.equal(serializedTokens.includes("65f0s2222222222222222222"), false);
  assert.equal(serializedTokens.includes("65f0e4444444444444444444"), false);

  // Missing optional fields, invalid assets, missing relationships
  const missingData = normalizeHallTicketPreviewData({
    hallTicket: {
      _id: "ht-partial",
      hallTicketNo: "HT-PARTIAL",
      status: "Active",
      student_id: {
        firstName: "Neha",
        profileImage: "javascript:alert(1)",
      },
      course_id: null,
      exam_id: null,
    },
    instituteSettings: { logoUrl: "  " },
    resolveAssetUrlFn: (asset) => asset,
  });

  assert.equal(missingData.relations.hasStudent, true);
  assert.equal(missingData.relations.hasCourse, false);
  assert.equal(missingData.relations.hasExam, false);
  assert.equal(missingData.tokenValues["{{student.photo}}"], "");
  assert.equal(missingData.tokenValues["{{student.rollNo}}"], EMPTY_FIELD_PLACEHOLDER);
  assert.equal(missingData.tokenValues["{{course.name}}"], EMPTY_FIELD_PLACEHOLDER);
  assert.equal(
    missingData.tokenValues["{{exam.totalMarks}}"],
    EMPTY_FIELD_PLACEHOLDER
  );
  assert.equal(missingData.warnings.length >= 3, true);

  // Option list filtering keeps only Active hall tickets
  const optionPreview = formatHallTicketOption(sampleTicket);
  assert.equal(optionPreview.hallTicketNo, "HT-2026-ABC123");
  assert.equal(optionPreview.studentName, "Aarav Sharma");
  assert.equal(optionPreview.status, "Active");

  const capturedListParams = [];
  const provider = createHallTicketProvider({
    getHallTicketsFn: async (params) => {
      capturedListParams.push(params);
      return {
        data: {
          data: {
            hallTickets: [
              sampleTicket,
              { _id: "cancelled-1", hallTicketNo: "HT-CANC", status: "Cancelled" },
              { _id: "done-1", hallTicketNo: "HT-DONE", status: "Completed" },
            ],
            pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
          },
        },
      };
    },
    getHallTicketFn: async () => ({ data: { data: sampleTicket } }),
    getSettingsFn: async () => ({ data: sampleSettings }),
    resolveAssetUrlFn: (asset) => `https://api.example.test${asset}`,
  });

  const optionsResult = await provider.fetchHallTicketOptions({
    search: "Aarav",
    page: 2,
    limit: 10,
  });
  assert.equal(capturedListParams[0].status, "Active");
  assert.equal(optionsResult.items.length, 1);
  assert.equal(optionsResult.items[0].id, "65f0c1111111111111111111");

  const loadedPreview = await provider.loadHallTicketPreviewData(
    "65f0c1111111111111111111"
  );
  assert.equal(loadedPreview.summary.hallTicketNo, "HT-2026-ABC123");
});

test("Hall Ticket downloader validates Active+Default design, rejects cancelled/non-default tickets, uses JPEG 0.89 @ 3x, keeps layout immutable, and disposes resources", async () => {
  assert.equal(extractHallTicketId("ht-123"), "ht-123");
  assert.equal(extractHallTicketId({ _id: "ht-456" }), "ht-456");
  assert.equal(
    buildHallTicketPdfFileBaseName({
      previewData: { summary: { hallTicketNo: "HT-2026/ABC 123" } },
    }),
    "Hall-Ticket-HT-2026_ABC_123"
  );

  // Draft & non-default designs rejected
  assert.equal(
    selectActiveDefaultHallTicketDesign([
      { id: "d1", documentType: "hallTicket", status: "Draft", isDefault: true },
      { id: "d2", documentType: "hallTicket", status: "Active", isDefault: false },
      { id: "d3", documentType: "admissionForm", status: "Active", isDefault: true },
    ]),
    null
  );

  const savedDesign = buildSavedHallTicketDesign();
  const originalSnapshot = JSON.stringify(savedDesign);

  const disposed = [];
  const removed = [];
  const pdfCalls = [];
  const downloaded = [];

  const downloader = createHallTicketPdfDownloader({
    getDesignsFn: async () => ({
      data: {
        data: [
          { id: "draft-1", documentType: "hallTicket", status: "Draft", isDefault: true },
          { id: savedDesign.id, documentType: "hallTicket", status: "Active", isDefault: true },
        ],
      },
    }),
    getDesignFn: async () => ({ data: { data: savedDesign } }),
    loadHallTicketPreviewDataFn: async (id) =>
      normalizeHallTicketPreviewData({
        hallTicket: {
          _id: id,
          hallTicketNo: "HT-2026-ABC123",
          status: id === "cancelled-ticket" ? "Cancelled" : "Active",
          examDate: "2026-08-20T00:00:00.000Z",
          reportingTime: "09:30",
          startTime: "10:00",
          endTime: "12:00",
          student_id: { firstName: "Priya", surname: "Patel", rollNo: "HT-99" },
          course_id: { courseTitle: "Data Science" },
          exam_id: { totalQuestions: 40, totalMarks: 100, marksPerQuestion: 2.5 },
        },
        instituteSettings: { instituteName: "EMS Exam Board" },
      }),
    renderPreviewCanvasFn: async ({ design, tokenValues }) => {
      const result = await previewRendererModule.renderDocumentPreviewCanvas({
        canvasElement: document.createElement("canvas"),
        design,
        tokenValues,
        loadImageFn: async () => {
          throw new Error("Skipped image load in unit test");
        },
      });
      const origDispose = result.canvas.dispose.bind(result.canvas);
      result.canvas.dispose = () => {
        disposed.push(true);
        return origDispose();
      };
      return result;
    },
    createPdfBlobFn: async (opts) => {
      pdfCalls.push(opts);
      return new Blob(["pdf-bytes"], { type: "application/pdf" });
    },
    downloadPdfBlobFn: (blob, baseName) => {
      downloaded.push({ size: blob.size, baseName });
    },
    createCanvasElementFn: () => {
      const el = document.createElement("canvas");
      el.remove = () => removed.push(true);
      return el;
    },
  });

  const result = await downloader("65f0active123");
  assert.equal(result.fileName, "Hall-Ticket-HT-2026-ABC123.pdf");
  assert.equal(result.designId, "hallticket-default-1");
  assert.equal(result.verificationPreviewOnly, true);
  assert.equal(pdfCalls.length, 1);
  assert.equal(pdfCalls[0].multiplier, 3);
  assert.equal(pdfCalls[0].imageFormat, "jpeg");
  assert.equal(pdfCalls[0].imageQuality, 0.89);
  assert.deepEqual(downloaded, [{ size: 9, baseName: "Hall-Ticket-HT-2026-ABC123" }]);
  assert.equal(disposed.length, 1);
  assert.equal(removed.length, 1);
  assert.equal(JSON.stringify(savedDesign), originalSnapshot);

  // Cancelled ticket rejected before download
  await assert.rejects(
    downloader({ _id: "t-canc", status: "Cancelled" }),
    (err) => err.message === CANCELLED_HALL_TICKET_ERROR
  );
  await assert.rejects(
    downloader("cancelled-ticket"),
    (err) => err.message === CANCELLED_HALL_TICKET_ERROR
  );
  await assert.rejects(
    downloader({ _id: "t-comp", status: "Completed" }),
    (err) => err.message === INACTIVE_HALL_TICKET_ERROR
  );

  // Missing default design rejected without falling back
  const noDefaultDownloader = createHallTicketPdfDownloader({
    getDesignsFn: async () => ({
      data: {
        data: [
          { id: "d1", documentType: "hallTicket", status: "Active", isDefault: false },
        ],
      },
    }),
    getDesignFn: async () => ({}),
    loadHallTicketPreviewDataFn: async () => ({}),
  });
  await assert.rejects(
    noDefaultDownloader("ht-1"),
    (err) => err.message === NO_ACTIVE_DEFAULT_HALL_TICKET_DESIGN_ERROR
  );

  // Canvas & DOM cleaned up even when PDF generation throws
  const errorDisposed = [];
  const errorRemoved = [];
  const failingDownloader = createHallTicketPdfDownloader({
    getDesignsFn: async () => ({
      data: { data: [{ id: savedDesign.id, documentType: "hallTicket", status: "Active", isDefault: true }] },
    }),
    getDesignFn: async () => ({ data: { data: savedDesign } }),
    loadHallTicketPreviewDataFn: async () =>
      normalizeHallTicketPreviewData({
        hallTicket: {
          _id: "ht-err",
          hallTicketNo: "HT-ERR-1",
          status: "Active",
          student_id: { firstName: "Err" },
          course_id: { courseTitle: "C1" },
          exam_id: { totalQuestions: 1, totalMarks: 10, marksPerQuestion: 10 },
        },
        instituteSettings: {},
      }),
    renderPreviewCanvasFn: async () => ({
      canvas: { dispose: () => errorDisposed.push(true) },
      warnings: [],
    }),
    createPdfBlobFn: async () => {
      throw new Error("Simulated PDF export failure");
    },
    createCanvasElementFn: () => ({
      remove: () => errorRemoved.push(true),
    }),
  });

  await assert.rejects(failingDownloader("ht-err"), /Simulated PDF export failure/);
  assert.equal(errorDisposed.length, 1);
  assert.equal(errorRemoved.length, 1);
});

test("HallTicketManagement uses unified official Download Hall Ticket PDF while DocumentDesignEditor and DocumentStudio retain internal previews", async () => {
  const managementSource = await fs.readFile(
    path.resolve(process.cwd(), "src/pages/admin/students/HallTicketManagement.jsx"),
    "utf8"
  );
  const editorSource = await fs.readFile(
    path.resolve(process.cwd(), "src/pages/admin/document-studio/DocumentDesignEditor.jsx"),
    "utf8"
  );
  const modalSource = await fs.readFile(
    path.resolve(process.cwd(), "src/pages/admin/document-studio/components/HallTicketPreviewModal.jsx"),
    "utf8"
  );
  const studioSource = await fs.readFile(
    path.resolve(process.cwd(), "src/pages/admin/document-studio/DocumentStudio.jsx"),
    "utf8"
  );

  assert.equal(managementSource.includes("runOfficialIssuanceAction"), true);
  assert.equal(managementSource.includes("LuTicket"), true);
  assert.equal(
    managementSource.includes("Download Hall Ticket PDF"),
    true
  );
  assert.equal(
    managementSource.includes("downloadHallTicketFromDocumentStudio"),
    false
  );
  assert.equal(managementSource.includes("generateHallTicketPDF"), false);
  assert.equal(managementSource.includes("issuingTicketId"), true);
  assert.equal(managementSource.includes("openReissueModal"), true);
  assert.equal(managementSource.includes("issueDocumentVerification"), false);

  assert.equal(editorSource.includes("HallTicketPreviewModal"), true);
  assert.equal(editorSource.includes("setHallTicketPreviewOpen"), true);

  assert.equal(modalSource.includes("fetchHallTicketOptions"), true);
  assert.equal(modalSource.includes("loadHallTicketPreviewData"), true);
  assert.equal(modalSource.includes("dispose()"), true);
  assert.equal(modalSource.includes("issueDocumentVerification"), false);

  assert.equal(
    studioSource.includes(
      'hallTicket: { plural: "Hall Tickets", download: "hall tickets" }'
    ),
    true
  );
  assert.equal(studioSource.includes("`Default for ${usage.plural}`"), true);
});
