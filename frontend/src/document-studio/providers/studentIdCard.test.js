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
  createStudentIdCardProvider,
  formatStudentIdCardDate,
  formatStudentIdCardOption,
  normalizeStudentIdCardPreviewData,
} from "./studentIdCardMapper.js";
import {
  NO_ACTIVE_DEFAULT_STUDENT_ID_CARD_DESIGN_ERROR,
  buildStudentIdCardPdfFileBaseName,
  createStudentIdCardPdfDownloader,
  extractAdmissionIdForIdCard,
  selectActiveDefaultStudentIdCardDesign,
} from "./studentIdCardPdfDownloader.js";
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
    url: "https://id-card-preview.local/",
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

const buildSavedIdCardDesign = ({
  id = "idcard-default-1",
  name = "Standard Portrait ID Card",
  status = "Active",
  isDefault = true,
  documentType = "studentIdCard",
  canvas = { width: 321, height: 510 },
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
                left: 16,
                top: 20,
                fontSize: 16,
                fontFamily: "Arial",
                text: "{{institute.name}}",
                dynamicFieldToken: "{{institute.name}}",
              },
              {
                type: "i-text",
                left: 16,
                top: 60,
                fontSize: 15,
                fontFamily: "Arial",
                text: "{{student.name}} ({{student.rollNo}})",
              },
              {
                type: "i-text",
                left: 16,
                top: 90,
                fontSize: 12,
                fontFamily: "Arial",
                text: "Course: {{course.name}} | Batch: {{batch.name}}",
              },
              {
                type: "i-text",
                left: 16,
                top: 120,
                fontSize: 12,
                fontFamily: "Arial",
                text: "{{verification.code}}",
                dynamicFieldToken: "{{verification.code}}",
              },
              {
                type: "ImagePlaceholder",
                left: 20,
                top: 160,
                width: 90,
                height: 110,
                dynamicFieldToken: "{{student.photo}}",
                dynamicFieldLabel: "Student Photo",
                dynamicFieldKind: "image",
              },
              {
                type: "ImagePlaceholder",
                left: 150,
                top: 160,
                width: 110,
                height: 110,
                dynamicFieldToken: "{{verification.qr}}",
                dynamicFieldLabel: "Verification QR Code",
                dynamicFieldKind: "image",
              },
              {
                type: "ImagePlaceholder",
                left: 20,
                top: 300,
                width: 80,
                height: 80,
                dynamicFieldToken: "{{institute.stamp}}",
                dynamicFieldLabel: "Institute Stamp",
                dynamicFieldKind: "image",
              },
            ],
          },
        }
      : layout,
});

const buildMockAdmissionRecord = ({
  id = "65f000000000000000000501",
  student = {
    _id: "65f000000000000000000601",
    rollNo: "RN-2026-305",
    firstName: "Diya",
    surname: "Patel",
    fatherName: "Ramesh Patel",
    mobile: "9765432109",
    status: "active",
    profileImage: "/uploads/students/diya.png",
  },
  course = {
    courseTitle: "Diploma in Cloud Engineering",
  },
  batch = {
    batch_name: "Cloud Batch B",
  },
} = {}) => ({
  _id: id,
  instituteId: "65f000000000000000000999",
  admission_date: "2026-03-10T00:00:00.000Z",
  status: "Active",
  student_id: student,
  course_id: course,
  batch_id: batch,
});

test("studentIdCard registry includes verified fields only, preserves categories & certificate compatibility, and keeps Hall Ticket planned for official QR issuance", () => {
  const fields = getDocumentFields("studentIdCard");
  assert.equal(fields.length, 24);

  const paths = new Set(fields.map((item) => item.path));
  const tokens = new Set(fields.map((item) => item.token));
  assert.equal(paths.size, fields.length);
  assert.equal(tokens.size, fields.length);

  for (const field of fields) {
    assert.equal(field.token, `{{${field.path}}}`);
    assert.equal(isDocumentFieldAllowed("studentIdCard", field.path), true);
    assert.equal(isDocumentFieldSupported("studentIdCard", field.token), true);
  }

  assert.deepEqual(getDocumentFieldCategories("studentIdCard"), [
    "Student",
    "Admission",
    "Course",
    "Batch",
    "Institute",
    "Verification",
  ]);

  assert.equal(getDocumentFields("certificate").length, 29);

  const idCardType = getDocumentTypeById("studentIdCard");
  assert.equal(idCardType?.status, "planned");
  assert.equal(
    idCardType?.integration,
    "student-id-card-preview-download-ready-issuance-pending"
  );

  const hallTicketType = getDocumentTypeById("hallTicket");
  assert.equal(hallTicketType?.status, "planned");
  assert.equal(
    hallTicketType?.integration,
    "hall-ticket-preview-download-ready-issuance-pending"
  );
});

test("maps all 24 studentIdCard fields, handles missing relationships/optional fields/invalid assets, and never leaks MongoDB IDs", async () => {
  const admission = buildMockAdmissionRecord();
  const settings = {
    instituteName: "Vikramshila Institute",
    address: "15 Civil Lines",
    city: "Indore",
    state: "Madhya Pradesh",
    postalCode: "452001",
    phone: "07312400500",
    website: "https://vikramshila.example.edu",
    ownerName: "Prof. S. Joshi",
    logoUrl: "/uploads/logos/vikram.png",
    stampUrl: "/uploads/stamps/vikram-stamp.png",
    ownerSignatureUrl: "/uploads/signatures/vikram-sign.png",
  };

  const mapped = normalizeStudentIdCardPreviewData({
    admission,
    instituteSettings: settings,
    resolveAssetUrlFn: (assetPath) => `https://api.example.edu${assetPath}`,
  });

  for (const field of getDocumentFields("studentIdCard")) {
    assert.ok(
      Object.prototype.hasOwnProperty.call(mapped.tokenValues, field.token),
      `Missing tokenValues for ${field.token}`
    );
  }

  assert.equal(mapped.values.student.name, "Diya Patel");
  assert.equal(mapped.values.student.rollNo, "RN-2026-305");
  assert.equal(mapped.values.student.fatherName, "Ramesh Patel");
  assert.equal(mapped.values.student.phone, "9765432109");
  assert.equal(mapped.values.student.status, "Active");
  assert.equal(
    mapped.values.student.photo,
    "https://api.example.edu/uploads/students/diya.png"
  );
  assert.equal(mapped.values.admission.date, "10 Mar 2026");
  assert.equal(mapped.values.admission.status, "Active");
  assert.equal(mapped.values.course.name, "Diploma in Cloud Engineering");
  assert.equal(mapped.values.batch.name, "Cloud Batch B");
  assert.equal(mapped.values.institute.name, "Vikramshila Institute");
  assert.equal(
    mapped.values.institute.logo,
    "https://api.example.edu/uploads/logos/vikram.png"
  );
  assert.equal(
    mapped.values.institute.stamp,
    "https://api.example.edu/uploads/stamps/vikram-stamp.png"
  );
  assert.equal(
    mapped.values.institute.ownerSignature,
    "https://api.example.edu/uploads/signatures/vikram-sign.png"
  );
  assert.equal(mapped.values.verification.qr, "");
  assert.equal(mapped.values.verification.code, PREVIEW_VERIFICATION_CODE);
  assert.equal(mapped.values.verification.url, PREVIEW_VERIFICATION_URL);
  assert.equal(
    mapped.values.verification.qrLabel,
    PREVIEW_VERIFICATION_QR_LABEL
  );

  // Never leak raw MongoDB ObjectIds into preview content
  const serialized = JSON.stringify({
    values: mapped.values,
    tokenValues: mapped.tokenValues,
    summary: mapped.summary,
  });
  assert.equal(serialized.includes("65f000000000000000000501"), false);
  assert.equal(serialized.includes("65f000000000000000000601"), false);
  assert.equal(serialized.includes("65f000000000000000000999"), false);

  // Missing optional fields & invalid asset paths fallback safely
  const fallbackMapped = normalizeStudentIdCardPreviewData({
    admission: {
      _id: "adm-broken",
      admission_date: "not-a-date",
      student_id: {
        firstName: "Aman",
        profileImage: 12345, // invalid non-string asset path
      },
      course_id: null,
      batch_id: null,
    },
    instituteSettings: { logoUrl: "   " },
  });
  assert.equal(fallbackMapped.values.student.name, "Aman");
  assert.equal(fallbackMapped.values.student.fatherName, EMPTY_FIELD_PLACEHOLDER);
  assert.equal(fallbackMapped.values.student.photo, "");
  assert.equal(fallbackMapped.values.admission.date, EMPTY_FIELD_PLACEHOLDER);
  assert.equal(fallbackMapped.values.course.name, EMPTY_FIELD_PLACEHOLDER);
  assert.equal(fallbackMapped.values.batch.name, EMPTY_FIELD_PLACEHOLDER);
  assert.equal(fallbackMapped.values.institute.logo, "");
  assert.equal(formatStudentIdCardDate(null), EMPTY_FIELD_PLACEHOLDER);
  assert.equal(formatStudentIdCardOption({}).studentName, EMPTY_FIELD_PLACEHOLDER);

  // Provider error on missing admission record
  const provider = createStudentIdCardProvider({
    getAdmissionsFn: async () => ({
      data: {
        data: {
          admissions: [admission],
          pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
        },
      },
    }),
    getAdmissionFn: async (id) => ({
      data: { data: id === "missing-adm" ? null : admission },
    }),
    getSettingsFn: async () => settings,
  });
  const listResult = await provider.fetchStudentIdCardOptions({ search: "Diya" });
  assert.equal(listResult.items.length, 1);
  assert.equal(listResult.items[0].studentName, "Diya Patel");
  await assert.rejects(
    () => provider.loadStudentIdCardPreviewData("missing-adm"),
    /Admission record was not found/
  );
});

test("studentIdCardPdfDownloader enforces Active + Default design, JPEG 0.89 @ 3x, safe filename, layout immutability, preview-only QR, and canvas disposal", async () => {
  assert.equal(
    selectActiveDefaultStudentIdCardDesign([
      { id: "d1", documentType: "studentIdCard", status: "Draft", isDefault: true },
      { id: "d2", documentType: "studentIdCard", status: "Active", isDefault: false },
      { id: "d3", documentType: "admissionForm", status: "Active", isDefault: true },
    ]),
    null
  );

  const chosen = selectActiveDefaultStudentIdCardDesign([
    { id: "d1", documentType: "studentIdCard", status: "Active", isDefault: false },
    { id: "d2", documentType: "studentIdCard", status: "Active", isDefault: true },
  ]);
  assert.equal(chosen?.id, "d2");
  assert.equal(extractAdmissionIdForIdCard(" adm-1 "), "adm-1");
  assert.equal(extractAdmissionIdForIdCard({ _id: "adm-2" }), "adm-2");

  const savedDesign = buildSavedIdCardDesign();
  const originalSnapshot = JSON.stringify(savedDesign.layout);
  const admissionRecord = buildMockAdmissionRecord();

  const provider = createStudentIdCardProvider({
    getAdmissionsFn: async () => ({ data: { data: { admissions: [] } } }),
    getAdmissionFn: async (id) => ({
      data: { data: id === "no-student" ? { _id: id, student_id: null } : admissionRecord },
    }),
    getSettingsFn: async () => ({
      instituteName: "Vikramshila Institute",
      logoUrl: "/uploads/logos/vikram.png",
    }),
    resolveAssetUrlFn: (assetPath) => `https://api.example.edu${assetPath}`,
  });

  // No default design error
  const noDefaultDownloader = createStudentIdCardPdfDownloader({
    getDesignsFn: async () => ({
      success: true,
      data: [{ id: "d1", documentType: "studentIdCard", status: "Active", isDefault: false }],
    }),
    getDesignFn: async () => ({}),
    loadStudentIdCardPreviewDataFn: provider.loadStudentIdCardPreviewData,
  });
  await assert.rejects(
    () => noDefaultDownloader("adm-1"),
    (error) => error?.message === NO_ACTIVE_DEFAULT_STUDENT_ID_CARD_DESIGN_ERROR
  );

  // Invalid layout error
  const invalidLayoutDownloader = createStudentIdCardPdfDownloader({
    getDesignsFn: async () => ({
      success: true,
      data: [{ id: savedDesign.id, documentType: "studentIdCard", status: "Active", isDefault: true }],
    }),
    getDesignFn: async () => ({
      success: true,
      data: buildSavedIdCardDesign({ layout: {} }),
    }),
    loadStudentIdCardPreviewDataFn: provider.loadStudentIdCardPreviewData,
  });
  await assert.rejects(() => invalidLayoutDownloader("adm-1"), /no saved layout/);

  // Missing linked student rejected
  const brokenStudentDownloader = createStudentIdCardPdfDownloader({
    getDesignsFn: async () => ({
      success: true,
      data: [{ id: savedDesign.id, documentType: "studentIdCard", status: "Active", isDefault: true }],
    }),
    getDesignFn: async () => ({ success: true, data: savedDesign }),
    loadStudentIdCardPreviewDataFn: provider.loadStudentIdCardPreviewData,
  });
  await assert.rejects(
    () => brokenStudentDownloader("no-student"),
    /linked student record is missing/
  );

  // Successful end-to-end download flow with JPEG 0.89 @ 3x & preview-only QR
  let pdfArgs = null;
  let downloadedFileBase = "";
  let disposedOnSuccess = false;
  let renderedTexts = [];

  const downloader = createStudentIdCardPdfDownloader({
    getDesignsFn: async () => ({
      success: true,
      data: [{ id: savedDesign.id, documentType: "studentIdCard", status: "Active", isDefault: true }],
    }),
    getDesignFn: async () => ({ success: true, data: savedDesign }),
    loadStudentIdCardPreviewDataFn: provider.loadStudentIdCardPreviewData,
    renderPreviewCanvasFn: async (args) => {
      const rendered = await previewRendererModule.renderDocumentPreviewCanvas({
        ...args,
        loadImageFn: async () => {
          throw new Error("Simulated offline image load");
        },
      });
      const origDispose = rendered.canvas.dispose.bind(rendered.canvas);
      renderedTexts = rendered.canvas
        .getObjects()
        .filter((obj) => typeof obj.text === "string")
        .map((obj) => obj.text);
      rendered.canvas.dispose = () => {
        disposedOnSuccess = true;
        origDispose();
      };
      return rendered;
    },
    createPdfBlobFn: async (args) => {
      pdfArgs = args;
      return new Blob(["%PDF-1.4 idcard"], { type: "application/pdf" });
    },
    downloadPdfBlobFn: (_blob, fileBase) => {
      downloadedFileBase = fileBase;
    },
  });

  const result = await downloader(admissionRecord._id);

  assert.equal(downloadedFileBase, "Student-ID-RN-2026-305");
  assert.equal(result.fileName, "Student-ID-RN-2026-305.pdf");
  assert.equal(result.verificationPreviewOnly, true);
  assert.equal(pdfArgs?.multiplier, 3);
  assert.equal(pdfArgs?.imageFormat, "jpeg");
  assert.equal(pdfArgs?.imageQuality, 0.89);
  assert.equal(disposedOnSuccess, true);
  assert.equal(JSON.stringify(savedDesign.layout), originalSnapshot);

  assert.ok(renderedTexts.includes("Vikramshila Institute"));
  assert.ok(renderedTexts.includes("Diya Patel (RN-2026-305)"));
  assert.ok(renderedTexts.includes("Course: Diploma in Cloud Engineering | Batch: Cloud Batch B"));
  assert.ok(renderedTexts.includes("PREVIEW-ONLY"));
  assert.ok(renderedTexts.includes(previewRendererModule.PREVIEW_ONLY_QR_TEXT));

  // Canvas & element cleanup on failure
  let disposedOnFailure = false;
  let removedOnFailure = false;
  const failingDownloader = createStudentIdCardPdfDownloader({
    getDesignsFn: async () => ({
      success: true,
      data: [{ id: savedDesign.id, documentType: "studentIdCard", status: "Active", isDefault: true }],
    }),
    getDesignFn: async () => ({ success: true, data: savedDesign }),
    loadStudentIdCardPreviewDataFn: provider.loadStudentIdCardPreviewData,
    renderPreviewCanvasFn: async (args) => {
      const rendered = await previewRendererModule.renderDocumentPreviewCanvas({
        ...args,
        loadImageFn: async () => {
          throw new Error("Simulated offline image load");
        },
      });
      const origDispose = rendered.canvas.dispose.bind(rendered.canvas);
      rendered.canvas.dispose = () => {
        disposedOnFailure = true;
        origDispose();
      };
      return rendered;
    },
    createPdfBlobFn: async () => {
      throw new Error("Simulated PDF encoding failure");
    },
    createCanvasElementFn: () => {
      const el = document.createElement("canvas");
      const origRemove = el.remove.bind(el);
      el.remove = () => {
        removedOnFailure = true;
        origRemove();
      };
      return el;
    },
  });

  await assert.rejects(() => failingDownloader(admissionRecord._id), /Simulated PDF encoding failure/);
  assert.equal(disposedOnFailure, true);
  assert.equal(removedOnFailure, true);

  assert.equal(
    buildStudentIdCardPdfFileBaseName({
      admission: { student_id: { rollNo: "RN/2026#9" } },
    }),
    "Student-ID-RN_2026_9"
  );
});

test("Admissions page uses unified official Student ID Card download without legacy or preview-only buttons while DocumentDesignEditor retains preview modal", async () => {
  const root = path.resolve(process.cwd(), "src");

  const admissionsSource = await fs.readFile(
    path.join(root, "pages/admin/admissions/Admissions.jsx"),
    "utf8"
  );
  assert.ok(
    admissionsSource.includes("runOfficialIssuanceAction"),
    "Admissions.jsx must call runOfficialIssuanceAction for official Student ID Card downloads"
  );
  assert.ok(
    admissionsSource.includes("FaIdCard"),
    "Admissions.jsx must use FaIdCard icon for Student ID Card download"
  );
  assert.equal(
    admissionsSource.includes("downloadStudentIdCardFromDocumentStudio"),
    false,
    "Admissions.jsx must not expose preview-only Student ID Card download"
  );
  assert.equal(
    admissionsSource.includes("downloadAdmissionIdCard"),
    false,
    "Admissions.jsx must not call legacy downloadAdmissionIdCard"
  );
  assert.ok(
    admissionsSource.includes("downloadingDocs"),
    "Admissions.jsx must maintain independent per-document/per-row loading state"
  );

  const editorSource = await fs.readFile(
    path.join(root, "pages/admin/document-studio/DocumentDesignEditor.jsx"),
    "utf8"
  );
  assert.ok(
    editorSource.includes("StudentIdCardPreviewModal"),
    "DocumentDesignEditor.jsx must render StudentIdCardPreviewModal"
  );
});
