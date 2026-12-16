import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { JSDOM } from "jsdom";
import {
  PREVIEW_VERIFICATION_CODE,
  PREVIEW_VERIFICATION_QR_LABEL,
  PREVIEW_VERIFICATION_URL,
  createCertificatePreviewProvider,
  formatCertificatePreviewDate,
  formatEligibleResultOption,
  normalizeCertificatePreviewData,
} from "./certificatePreviewMapper.js";
import { adaptCertificateToEditorDesign } from "../core/certificateDesignAdapter.js";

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

test("fetchCertificateOptions forwards search and pagination params and normalizes results", async () => {
  const capturedCalls = [];
  const provider = createCertificatePreviewProvider({
    getEligibleResultsFn: async (params) => {
      capturedCalls.push(params);
      return {
        data: {
          success: true,
          data: {
            results: [
              {
                resultId: "res-1",
                student: {
                  id: "stu-1",
                  name: "Aarav Sharma",
                  rollNo: "ITTS-101",
                  email: "aarav@example.com",
                },
                course: {
                  id: "crs-1",
                  name: "Full Stack Development",
                  duration: "6 Months",
                },
                exam: {
                  id: "ex-1",
                  totalMarks: 100,
                },
                result: {
                  obtainedMarks: 92,
                  percentage: 92,
                  grade: "A+",
                  passStatus: "Pass",
                },
                certificateType: "COURSE_COMPLETION",
              },
            ],
            pagination: {
              page: 2,
              limit: 10,
              total: 15,
              totalPages: 2,
            },
          },
        },
      };
    },
    getPreviewDataFn: async () => ({}),
  });

  const list = await provider.fetchCertificateOptions({
    search: "  Aarav  ",
    page: 2,
    limit: 10,
  });

  assert.deepEqual(capturedCalls, [{ search: "Aarav", page: 2, limit: 10 }]);
  assert.equal(list.items.length, 1);
  assert.deepEqual(list.pagination, {
    page: 2,
    limit: 10,
    total: 15,
    totalPages: 2,
  });
  assert.deepEqual(
    formatEligibleResultOption({
      resultId: "res-1",
      student: { name: "Aarav Sharma", rollNo: "ITTS-101" },
      course: { name: "Full Stack Development" },
      result: { percentage: 92, grade: "A+", passStatus: "Pass" },
    }),
    {
      id: "res-1",
      resultId: "res-1",
      studentName: "Aarav Sharma",
      rollNo: "ITTS-101",
      email: "",
      courseTitle: "Full Stack Development",
      courseDuration: "",
      obtainedMarks: null,
      totalMarks: null,
      percentage: "92%",
      grade: "A+",
      passStatus: "Pass",
      certificateType: "",
    }
  );
});

test("normalizeCertificatePreviewData preserves API tokens, resolves assets, and sets preview-only verification fields", async () => {
  const samplePayload = {
    previewOnly: true,
    resultId: "res-1",
    values: {
      institute: { name: "Apex Academy" },
      student: { name: "Aarav Sharma", rollNo: "ITTS-101" },
      course: { name: "Full Stack Development", duration: "6 Months" },
      certificate: {
        number: "PREVIEW-CERTIFICATE",
        issueDate: "2026-12-16T00:00:00.000Z",
      },
      result: {
        totalMarks: 100,
        obtainedMarks: 92,
        percentage: 92,
        grade: "A+",
        status: "Pass",
      },
    },
    tokenValues: {
      "{{institute.name}}": "Apex Academy",
      "{{institute.logo}}": "/uploads/logo.png",
      "{{institute.address}}": "12 MG Road",
      "{{institute.controllerSignature}}": "/uploads/ctrl-sign.png",
      "{{student.name}}": "Aarav Sharma",
      "{{student.rollNo}}": "ITTS-101",
      "{{student.photo}}": "/uploads/student.jpg",
      "{{student.signature}}": "/uploads/student-sign.png",
      "{{course.name}}": "Full Stack Development",
      "{{course.duration}}": "6 Months",
      "{{certificate.number}}": "PREVIEW-CERTIFICATE",
      "{{certificate.issueDate}}": "2026-12-16T00:00:00.000Z",
      "{{result.totalMarks}}": "100",
      "{{result.obtainedMarks}}": "92",
      "{{result.percentage}}": "92",
      "{{result.grade}}": "A+",
      "{{result.status}}": "Pass",
    },
  };

  const normalized = normalizeCertificatePreviewData({
    previewPayload: samplePayload,
    resolveAssetUrlFn: (path) => `https://api.example.com${path}`,
  });

  assert.equal(normalized.previewOnly, true);
  assert.equal(normalized.tokenValues["{{institute.name}}"], "Apex Academy");
  assert.equal(
    normalized.tokenValues["{{institute.logo}}"],
    "https://api.example.com/uploads/logo.png"
  );
  assert.equal(
    normalized.tokenValues["{{institute.controllerSignature}}"],
    "https://api.example.com/uploads/ctrl-sign.png"
  );
  assert.equal(
    normalized.tokenValues["{{student.photo}}"],
    "https://api.example.com/uploads/student.jpg"
  );
  assert.equal(
    normalized.tokenValues["{{student.signature}}"],
    "https://api.example.com/uploads/student-sign.png"
  );
  assert.equal(
    normalized.tokenValues["{{certificate.number}}"],
    "PREVIEW-CERTIFICATE"
  );
  assert.equal(
    normalized.tokenValues["{{certificate.issueDate}}"],
    formatCertificatePreviewDate("2026-12-16T00:00:00.000Z")
  );
  assert.equal(normalized.tokenValues["{{result.obtainedMarks}}"], "92");
  assert.equal(normalized.tokenValues["{{result.totalMarks}}"], "100");
  assert.equal(normalized.tokenValues["{{result.percentage}}"], "92");
  assert.equal(normalized.tokenValues["{{result.grade}}"], "A+");
  assert.equal(normalized.tokenValues["{{result.status}}"], "Pass");
  assert.equal(normalized.tokenValues["{{verification.qr}}"], "");
  assert.equal(
    normalized.tokenValues["{{certificate.qr}}"],
    PREVIEW_VERIFICATION_QR_LABEL
  );
  assert.equal(
    normalized.tokenValues["{{verification.code}}"],
    PREVIEW_VERIFICATION_CODE
  );
  assert.equal(
    normalized.tokenValues["{{verification.url}}"],
    PREVIEW_VERIFICATION_URL
  );
  assert.equal(
    normalized.tokenValues["{{certificate.verificationCode}}"],
    PREVIEW_VERIFICATION_CODE
  );
  assert.equal(
    normalized.tokenValues["{{certificate.verificationUrl}}"],
    PREVIEW_VERIFICATION_URL
  );
  assert.equal(normalized.warnings.length, 0);
});

test("renderDocumentPreviewCanvas renders unsaved certificate edits and preview-only QR placeholder", async () => {
  const adapted = adaptCertificateToEditorDesign({
    _id: "cert-design-1",
    name: "Merit Certificate",
    orientation: "landscape",
    canvas: { width: 1123, height: 794 },
    designConfiguration: {
      backgroundColor: "#fdfbf7",
      fabric: {
        version: "6.0.0",
        objects: [
          {
            type: "IText",
            left: 80,
            top: 80,
            text: "{{student.name}} — {{course.name}}",
            dynamicFieldToken: "{{student.name}}",
            backgroundColor: "#eef2ff",
          },
          {
            type: "ImagePlaceholder",
            left: 900,
            top: 560,
            width: 140,
            height: 140,
            dynamicFieldToken: "{{certificate.qr}}",
            dynamicFieldKind: "image",
            dynamicFieldLabel: "Verification QR Code",
          },
          {
            type: "IText",
            left: 80,
            top: 140,
            text: "Code: {{certificate.verificationCode}}",
          },
        ],
      },
    },
  });

  // Simulate unsaved editor edit on top of adapted design.
  const liveDesign = {
    ...adapted,
    layout: {
      ...adapted.layout,
      backgroundColor: "#ffffff",
      fabric: {
        ...adapted.layout.fabric,
        objects: [
          ...adapted.layout.fabric.objects,
          {
            type: "IText",
            left: 80,
            top: 200,
            text: "Unsaved Draft Edit: {{certificate.number}}",
          },
        ],
      },
    },
  };

  const normalized = normalizeCertificatePreviewData({
    previewPayload: {
      resultId: "res-1",
      tokenValues: {
        "{{student.name}}": "Aarav Sharma",
        "{{course.name}}": "Full Stack Development",
        "{{certificate.number}}": "PREVIEW-CERTIFICATE",
      },
    },
  });

  const canvasElement = dom.window.document.createElement("canvas");
  const rendered = await previewRendererModule.renderDocumentPreviewCanvas({
    canvasElement,
    design: liveDesign,
    tokenValues: normalized.tokenValues,
    verificationMode: "preview",
  });

  try {
    const texts = rendered.canvas
      .getObjects()
      .map((obj) => obj.text)
      .filter(Boolean);

    assert.equal(rendered.verificationMode, "preview");
    assert.equal(rendered.officialQrRenderedCount, 0);
    assert.equal(rendered.qrPlacements.length, 0);
    assert.ok(texts.includes("Aarav Sharma — Full Stack Development"));
    assert.ok(texts.includes("Unsaved Draft Edit: PREVIEW-CERTIFICATE"));
    assert.ok(texts.includes(`Code: ${PREVIEW_VERIFICATION_CODE}`));
    assert.ok(texts.includes(previewRendererModule.PREVIEW_ONLY_QR_TEXT));
  } finally {
    rendered.canvas.dispose();
  }
});
