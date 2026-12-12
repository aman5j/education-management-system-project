import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { JSDOM } from "jsdom";
import {
  NO_ACTIVE_DEFAULT_PAYMENT_RECEIPT_DESIGN_ERROR,
  buildPaymentReceiptPdfFileBaseName,
  createPaymentReceiptPdfDownloader,
  extractPaymentRecordId,
  selectActiveDefaultPaymentReceiptDesign,
} from "./paymentReceiptPdfDownloader.js";
import { createPaymentReceiptProvider } from "./paymentReceiptMapper.js";

let previewRendererModule;
let dom;
let previousWindow;
let previousDocument;
let previousDOMParser;
let previousHTMLElement;

before(async () => {
  dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
    url: "https://receipt-preview.local/",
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

const buildSavedReceiptDesign = ({
  id = "receipt-design-1",
  name = "Official Fee Receipt Layout",
  status = "Active",
  isDefault = true,
  documentType = "paymentReceipt",
  canvas = { width: 794, height: 1123 },
  layout = null,
} = {}) => ({
  id,
  name,
  status,
  isDefault,
  documentType,
  version: 3,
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
                left: 40,
                top: 30,
                fontSize: 22,
                fontFamily: "Arial",
                text: "{{institute.name}}",
                dynamicFieldToken: "{{institute.name}}",
              },
              {
                type: "i-text",
                left: 40,
                top: 75,
                fontSize: 18,
                fontFamily: "Arial",
                text: "Receipt: {{payment.receiptNo}} | Student: {{student.name}}",
              },
              {
                type: "i-text",
                left: 40,
                top: 115,
                fontSize: 18,
                fontFamily: "Arial",
                text: "Receipt Amt: {{payment.amount}} | Cumulative Paid: {{admission.paidAmount}} | Balance: {{admission.remainingAmount}}",
              },
              {
                type: "i-text",
                left: 40,
                top: 155,
                fontSize: 16,
                fontFamily: "Arial",
                text: "{{verification.code}}",
                dynamicFieldToken: "{{verification.code}}",
              },
              {
                type: "ImagePlaceholder",
                left: 40,
                top: 200,
                width: 120,
                height: 120,
                dynamicFieldToken: "{{institute.logo}}",
                dynamicFieldLabel: "Institute Logo",
                dynamicFieldKind: "image",
              },
              {
                type: "ImagePlaceholder",
                left: 200,
                top: 200,
                width: 140,
                height: 140,
                dynamicFieldToken: "{{verification.qr}}",
                dynamicFieldLabel: "Verification QR Code",
                dynamicFieldKind: "image",
              },
            ],
          },
        }
      : layout,
});

const createMockPaymentApiRecord = ({
  id = "pay-verified-1",
  status = "Verified",
  receiptNo = "RCP-20261117-E6E786F1",
  amount = 4500,
  finalAmount = 20000,
  paidAmount = 12000,
  student = {
    _id: "stu-1",
    rollNo: "RN-2026-108",
    firstName: "Ishaan",
    surname: "Kulkarni",
    fatherName: "Mohan Kulkarni",
    motherName: "Sunita Kulkarni",
    mobile: "9898989898",
    email: "ishaan@example.edu",
    profileImage: "/uploads/students/ishaan.png",
  },
  admission = {
    _id: "adm-1",
    admission_date: "2026-01-10T00:00:00.000Z",
    status: "Active",
    course_type: "Offline",
    course_fee: 20000,
    discount_type: "Amount",
    discount_value: 0,
    gst_amount: 0,
    admission_fee: 0,
    final_amount: finalAmount,
    paid_amount: paidAmount,
    course_id: {
      courseTitle: "Full Stack Development",
      courseType: "Offline",
      duration: 6,
      durationUnit: "Months",
    },
    batch_id: {
      batch_name: "Morning 2026",
      status: "Ongoing",
    },
  },
} = {}) => ({
  _id: id,
  receipt_no: receiptNo,
  amount,
  payment_date: "2026-11-17T00:00:00.000Z",
  payment_mode: "UPI",
  status,
  notes: "Third installment",
  createdAt: "2026-11-17T09:15:00.000Z",
  student_id: student,
  admission_id: admission,
});

test("selectActiveDefaultPaymentReceiptDesign selects only Active + Default paymentReceipt with valid ID", () => {
  assert.equal(
    selectActiveDefaultPaymentReceiptDesign([
      { id: "draft-def", documentType: "paymentReceipt", status: "Draft", isDefault: true },
      { id: "active-nondef", documentType: "paymentReceipt", status: "Active", isDefault: false },
      { id: "wrong-type", documentType: "admissionForm", status: "Active", isDefault: true },
      { documentType: "paymentReceipt", status: "Active", isDefault: true },
    ]),
    null
  );

  const selected = selectActiveDefaultPaymentReceiptDesign([
    { id: "draft-1", documentType: "paymentReceipt", status: "Draft", isDefault: false },
    { id: "active-1", documentType: "paymentReceipt", status: "Active", isDefault: false },
    { id: "active-default", documentType: "paymentReceipt", status: "Active", isDefault: true },
  ]);

  assert.equal(selected?.id, "active-default");
});

test("rejects invalid payment IDs, missing default designs, Draft/non-default/wrong-type designs, and invalid layouts", async () => {
  const realProvider = createPaymentReceiptProvider({
    getPaymentsFn: async () => ({ data: { data: { payments: [] } } }),
    getPaymentFn: async () => ({ data: { data: createMockPaymentApiRecord() } }),
    getSettingsFn: async () => ({ instituteName: "Horizon Academy" }),
  });

  // Invalid / empty payment IDs
  const baseDownloader = createPaymentReceiptPdfDownloader({
    getDesignsFn: async () => ({
      success: true,
      data: [{ id: "d1", documentType: "paymentReceipt", status: "Active", isDefault: true }],
    }),
    getDesignFn: async () => ({ success: true, data: buildSavedReceiptDesign({ id: "d1" }) }),
    loadPaymentReceiptPreviewDataFn: realProvider.loadPaymentReceiptPreviewData,
  });

  for (const invalidInput of ["", "   ", null, undefined, {}]) {
    await assert.rejects(
      () => baseDownloader(invalidInput),
      /Payment ID is required/
    );
  }
  assert.equal(extractPaymentRecordId("  pay-99 "), "pay-99");
  assert.equal(extractPaymentRecordId({ _id: "pay-100" }), "pay-100");

  // Missing Active Default design
  const missingDefaultDownloader = createPaymentReceiptPdfDownloader({
    getDesignsFn: async () => ({
      success: true,
      data: [
        { id: "d-draft", documentType: "paymentReceipt", status: "Draft", isDefault: true },
        { id: "d-nondef", documentType: "paymentReceipt", status: "Active", isDefault: false },
        { id: "d-cert", documentType: "certificate", status: "Active", isDefault: true },
      ],
    }),
    getDesignFn: async () => {
      throw new Error("Should not fetch design when none is active + default");
    },
    loadPaymentReceiptPreviewDataFn: async () => {
      throw new Error("Should not fetch payment when design is missing");
    },
  });

  await assert.rejects(
    () => missingDefaultDownloader("pay-1"),
    (err) => err?.message === NO_ACTIVE_DEFAULT_PAYMENT_RECEIPT_DESIGN_ERROR
  );

  // Full design fails re-validation (Draft / non-default / wrong type)
  for (const invalidDesign of [
    buildSavedReceiptDesign({ status: "Draft", isDefault: true }),
    buildSavedReceiptDesign({ status: "Active", isDefault: false }),
    buildSavedReceiptDesign({ documentType: "admissionForm", status: "Active", isDefault: true }),
  ]) {
    const staleDownloader = createPaymentReceiptPdfDownloader({
      getDesignsFn: async () => ({
        success: true,
        data: [{ id: invalidDesign.id, documentType: "paymentReceipt", status: "Active", isDefault: true }],
      }),
      getDesignFn: async () => ({ success: true, data: invalidDesign }),
      loadPaymentReceiptPreviewDataFn: async () => {
        throw new Error("Should reject invalid design before loading payment");
      },
    });
    await assert.rejects(
      () => staleDownloader("pay-1"),
      (err) => err?.message === NO_ACTIVE_DEFAULT_PAYMENT_RECEIPT_DESIGN_ERROR
    );
  }

  // Invalid dimensions & missing layout
  const badDimDownloader = createPaymentReceiptPdfDownloader({
    getDesignsFn: async () => ({
      success: true,
      data: [{ id: "d-bad-dim", documentType: "paymentReceipt", status: "Active", isDefault: true }],
    }),
    getDesignFn: async () => ({
      success: true,
      data: buildSavedReceiptDesign({ id: "d-bad-dim", canvas: { width: 50, height: 1123 } }),
    }),
    loadPaymentReceiptPreviewDataFn: realProvider.loadPaymentReceiptPreviewData,
  });
  await assert.rejects(() => badDimDownloader("pay-1"), /invalid page dimensions/);

  const noLayoutDownloader = createPaymentReceiptPdfDownloader({
    getDesignsFn: async () => ({
      success: true,
      data: [{ id: "d-no-layout", documentType: "paymentReceipt", status: "Active", isDefault: true }],
    }),
    getDesignFn: async () => ({
      success: true,
      data: buildSavedReceiptDesign({ id: "d-no-layout", layout: {} }),
    }),
    loadPaymentReceiptPreviewDataFn: realProvider.loadPaymentReceiptPreviewData,
  });
  await assert.rejects(() => noLayoutDownloader("pay-1"), /no saved layout/);
});

test("rejects missing, Pending, Failed, Overdue payments and payments missing student or admission relations", async () => {
  const statusMap = {
    "pay-pending": createMockPaymentApiRecord({ id: "pay-pending", status: "Pending" }),
    "pay-failed": createMockPaymentApiRecord({ id: "pay-failed", status: "Failed" }),
    "pay-overdue": createMockPaymentApiRecord({ id: "pay-overdue", status: "Overdue" }),
    "pay-no-student": createMockPaymentApiRecord({ id: "pay-no-student", student: null }),
    "pay-no-admission": createMockPaymentApiRecord({ id: "pay-no-admission", admission: null }),
  };

  const provider = createPaymentReceiptProvider({
    getPaymentsFn: async () => ({ data: { data: { payments: [] } } }),
    getPaymentFn: async (id) => ({
      data: { data: id === "pay-missing" ? null : statusMap[id] || null },
    }),
    getSettingsFn: async () => ({ instituteName: "Horizon Academy" }),
  });

  const downloader = createPaymentReceiptPdfDownloader({
    getDesignsFn: async () => ({
      success: true,
      data: [{ id: "d1", documentType: "paymentReceipt", status: "Active", isDefault: true }],
    }),
    getDesignFn: async () => ({ success: true, data: buildSavedReceiptDesign({ id: "d1" }) }),
    loadPaymentReceiptPreviewDataFn: provider.loadPaymentReceiptPreviewData,
  });

  await assert.rejects(() => downloader("pay-missing"), /Payment record was not found/);

  for (const statusId of ["pay-pending", "pay-failed", "pay-overdue"]) {
    await assert.rejects(
      () => downloader(statusId),
      /Only Verified payments can be previewed as receipts/
    );
  }

  for (const brokenRelId of ["pay-no-student", "pay-no-admission"]) {
    await assert.rejects(
      () => downloader(brokenRelId),
      /linked student or admission record is missing/
    );
  }
});

test("loads full payment via getPayment(id), renders Active Default Document Studio layout with branding & preview-only QR, preserves individual vs cumulative amounts, downloads PDF, preserves layout, and disposes canvas on success & failure", async () => {
  const savedDesign = buildSavedReceiptDesign({
    id: "receipt-default-1",
    name: "Primary Tax Receipt",
  });
  const originalLayoutSnapshot = JSON.stringify(savedDesign.layout);

  let fetchedPaymentId = "";
  let designListQuery = null;
  let fetchedDesignId = "";
  let downloadedFileBase = "";
  let downloadedBlob = null;
  let pdfArgs = null;
  let disposedOnSuccess = false;
  let renderedTexts = [];
  let loadedUrls = [];

  const mockPayment = createMockPaymentApiRecord({
    id: "pay-real-900",
    receiptNo: "RCP-20261117-E6E786F1",
    amount: 4500,
    finalAmount: 20000,
    paidAmount: 12000,
  });

  const provider = createPaymentReceiptProvider({
    getPaymentsFn: async () => ({ data: { data: { payments: [] } } }),
    getPaymentFn: async (id) => {
      fetchedPaymentId = id;
      return { data: { data: mockPayment } };
    },
    getSettingsFn: async () => ({
      instituteName: "Takshila Institute",
      logoUrl: "/uploads/logos/takshila.png",
    }),
    resolveAssetUrlFn: (assetPath) => `https://cdn.example.edu${assetPath}`,
  });

  const downloader = createPaymentReceiptPdfDownloader({
    getDesignsFn: async (params) => {
      designListQuery = params;
      return {
        success: true,
        data: [
          { id: "draft-1", documentType: "paymentReceipt", status: "Draft", isDefault: false },
          { id: savedDesign.id, documentType: "paymentReceipt", status: "Active", isDefault: true },
        ],
      };
    },
    getDesignFn: async (id) => {
      fetchedDesignId = id;
      return { success: true, data: savedDesign };
    },
    loadPaymentReceiptPreviewDataFn: provider.loadPaymentReceiptPreviewData,
    renderPreviewCanvasFn: async (args) => {
      const rendered = await previewRendererModule.renderDocumentPreviewCanvas({
        ...args,
        loadImageFn: async (url) => {
          loadedUrls.push(url);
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
      return new Blob(["%PDF-1.4 receipt payload"], { type: "application/pdf" });
    },
    downloadPdfBlobFn: (blob, fileBase) => {
      downloadedBlob = blob;
      downloadedFileBase = fileBase;
    },
  });

  const result = await downloader("pay-real-900");

  assert.deepEqual(designListQuery, {
    documentType: "paymentReceipt",
    status: "Active",
  });
  assert.equal(fetchedDesignId, "receipt-default-1");
  assert.equal(fetchedPaymentId, "pay-real-900");
  assert.ok(loadedUrls.includes("https://cdn.example.edu/uploads/logos/takshila.png"));
  assert.equal(downloadedFileBase, "Payment-Receipt-RCP-20261117-E6E786F1");
  assert.equal(result.fileName, "Payment-Receipt-RCP-20261117-E6E786F1.pdf");
  assert.equal(result.designName, "Primary Tax Receipt");
  assert.equal(result.verificationPreviewOnly, true);
  assert.ok(downloadedBlob instanceof Blob);
  assert.equal(downloadedBlob.type, "application/pdf");
  assert.equal(pdfArgs?.multiplier, 3);
  assert.equal(pdfArgs?.imageFormat, "jpeg");
  assert.equal(pdfArgs?.imageQuality, 0.89);
  assert.equal(disposedOnSuccess, true);
  assert.equal(JSON.stringify(savedDesign.layout), originalLayoutSnapshot);

  // Every token resolved cleanly; no unresolved {{...}} strings on rendered canvas
  for (const text of renderedTexts) {
    assert.equal(/\{\{[^}]+\}\}/.test(text), false, `Unresolved token found: ${text}`);
  }
  assert.ok(renderedTexts.includes("Takshila Institute"));
  assert.ok(renderedTexts.includes("Receipt: RCP-20261117-E6E786F1 | Student: Ishaan Kulkarni"));
  assert.ok(
    renderedTexts.includes(
      "Receipt Amt: Rs. 4,500.00 | Cumulative Paid: Rs. 12,000.00 | Balance: Rs. 8,000.00"
    )
  );
  assert.ok(renderedTexts.includes("PREVIEW-ONLY"));
  assert.ok(renderedTexts.includes(previewRendererModule.PREVIEW_ONLY_QR_TEXT));

  // Renderer failure & PDF failure both still dispose temporary canvas
  let disposedOnRenderFailure = false;
  const failingRenderDownloader = createPaymentReceiptPdfDownloader({
    getDesignsFn: async () => ({
      success: true,
      data: [{ id: savedDesign.id, documentType: "paymentReceipt", status: "Active", isDefault: true }],
    }),
    getDesignFn: async () => ({ success: true, data: savedDesign }),
    loadPaymentReceiptPreviewDataFn: provider.loadPaymentReceiptPreviewData,
    renderPreviewCanvasFn: async () => {
      throw new Error("Simulated render crash");
    },
    createCanvasElementFn: () => {
      const el = document.createElement("canvas");
      const origRemove = el.remove.bind(el);
      el.remove = () => {
        disposedOnRenderFailure = true;
        origRemove();
      };
      return el;
    },
  });
  await assert.rejects(() => failingRenderDownloader("pay-real-900"), /Simulated render crash/);
  assert.equal(disposedOnRenderFailure, true);

  let disposedOnPdfFailure = false;
  const failingPdfDownloader = createPaymentReceiptPdfDownloader({
    getDesignsFn: async () => ({
      success: true,
      data: [{ id: savedDesign.id, documentType: "paymentReceipt", status: "Active", isDefault: true }],
    }),
    getDesignFn: async () => ({ success: true, data: savedDesign }),
    loadPaymentReceiptPreviewDataFn: provider.loadPaymentReceiptPreviewData,
    renderPreviewCanvasFn: async (args) => {
      const rendered = await previewRendererModule.renderDocumentPreviewCanvas({
        ...args,
        loadImageFn: async () => {
          throw new Error("Simulated offline image load");
        },
      });
      const origDispose = rendered.canvas.dispose.bind(rendered.canvas);
      rendered.canvas.dispose = () => {
        disposedOnPdfFailure = true;
        origDispose();
      };
      return rendered;
    },
    createPdfBlobFn: async () => {
      throw new Error("Simulated PDF size limit exceeded");
    },
  });
  await assert.rejects(() => failingPdfDownloader("pay-real-900"), /Simulated PDF size limit exceeded/);
  assert.equal(disposedOnPdfFailure, true);

  assert.equal(
    buildPaymentReceiptPdfFileBaseName({ receiptNo: "RCP 2026/01" }),
    "Payment-Receipt-RCP_2026_01"
  );
});

test("all operational payment receipt download entry points use unified official issuance without legacy generatePaymentReceipt or preview-only buttons", async () => {
  const root = path.resolve(process.cwd(), "src");
  const entryPoints = [
    path.join(root, "pages/admin/payments/StudentPaymentHistory.jsx"),
    path.join(root, "pages/admin/payments/ViewPayment.jsx"),
    path.join(root, "components/students/StudentTable.jsx"),
  ];

  for (const filePath of entryPoints) {
    const source = await fs.readFile(filePath, "utf8");
    assert.ok(
      source.includes("runOfficialIssuanceAction"),
      `${path.basename(filePath)} must import/call runOfficialIssuanceAction`
    );
    assert.ok(
      source.includes("LuFileDown"),
      `${path.basename(filePath)} must use consistent LuFileDown receipt download icon`
    );
    assert.equal(
      source.includes("downloadPaymentReceiptFromDocumentStudio"),
      false,
      `${path.basename(filePath)} must not expose duplicate preview-only receipt downloads`
    );
    assert.equal(
      /generatePaymentReceipt\s*\(/.test(source),
      false,
      `${path.basename(filePath)} must no longer invoke legacy generatePaymentReceipt()`
    );
    assert.equal(
      /from\s+["'][^"']*generatePaymentReceipt["']/.test(source),
      false,
      `${path.basename(filePath)} must no longer import legacy generatePaymentReceipt`
    );
  }
});
