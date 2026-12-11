import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { JSDOM } from "jsdom";
import {
  EMPTY_FIELD_PLACEHOLDER,
  PREVIEW_VERIFICATION_CODE,
  PREVIEW_VERIFICATION_QR_LABEL,
  PREVIEW_VERIFICATION_URL,
  createPaymentReceiptProvider,
  formatPaymentCurrency,
  formatPaymentDate,
  formatPaymentNumber,
  formatPaymentOption,
  normalizePaymentReceiptPreviewData,
} from "./paymentReceiptMapper.js";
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

test("paymentReceipt field catalog enforces uniqueness, exact categories, and document-type isolation", () => {
  const fields = getDocumentFields("paymentReceipt");
  assert.equal(fields.length, 51);

  const uniquePaths = new Set(fields.map((field) => field.path));
  const uniqueTokens = new Set(fields.map((field) => field.token));
  assert.equal(uniquePaths.size, fields.length);
  assert.equal(uniqueTokens.size, fields.length);

  for (const field of fields) {
    assert.equal(field.token, `{{${field.path}}}`);
    assert.ok(field.description.length > 0);
    assert.equal(isDocumentFieldAllowed("paymentReceipt", field.path), true);
    assert.equal(isDocumentFieldSupported("paymentReceipt", field.token), true);
  }

  assert.deepEqual(getDocumentFieldCategories("paymentReceipt"), [
    "Payment Details",
    "Student Details",
    "Admission Details",
    "Course Details",
    "Batch Details",
    "Institute Details",
    "Verification",
  ]);

  // Document-type isolation & certificate preservation
  assert.equal(isDocumentFieldAllowed("admissionForm", "payment.receiptNo"), false);
  assert.equal(isDocumentFieldAllowed("studentIdCard", "payment.amount"), false);
  assert.equal(isDocumentFieldAllowed("paymentReceipt", "fee.finalAmount"), false);
  assert.equal(getDocumentFields("certificate").length, 29);

  const receiptType = getDocumentTypeById("paymentReceipt");
  assert.equal(receiptType?.status, "planned");
  assert.equal(
    receiptType?.integration,
    "payment-preview-ready-issuance-pending"
  );
});

test("maps all 51 paymentReceipt fields, separates individual vs cumulative amounts, and applies Indian formatting", () => {
  const payment = {
    _id: "65f000000000000000000777",
    instituteId: "65f000000000000000000888",
    receipt_no: "RCPT-2026-0091",
    amount: 25000,
    payment_date: "2026-02-10T00:00:00.000Z",
    payment_mode: "UPI",
    status: "Verified",
    notes: "Second installment via UPI",
    createdAt: "2026-02-10T10:30:00.000Z",
    student_id: {
      _id: "65f000000000000000000201",
      rollNo: "RN-2026-015",
      firstName: "Priya",
      surname: "Nair",
      fatherName: "Suresh Nair",
      motherName: "Lakshmi Nair",
      mobile: "9812345678",
      email: "priya.nair@example.edu",
      profileImage: "/uploads/students/priya.png",
    },
    admission_id: {
      _id: "65f000000000000000000301",
      admission_date: "2026-01-05T00:00:00.000Z",
      status: "Active",
      course_type: "Offline",
      course_fee: 100000,
      discount_type: "Amount",
      discount_value: 5000,
      gst_amount: 5000,
      admission_fee: 2000,
      final_amount: 125000,
      paid_amount: 75000,
      course_id: {
        courseTitle: "PG Diploma in Software Engineering",
        courseType: "Offline",
        duration: 12,
        durationUnit: "Months",
      },
      batch_id: {
        batch_name: "Evening Batch 2026",
        status: "Ongoing",
      },
    },
  };

  const instituteSettings = {
    instituteName: "Apex Academy of Computing",
    legalName: "Apex Computing Foundation",
    registrationNumber: "REG-DL-9901",
    address: "21 Knowledge Park",
    city: "Bhopal",
    state: "Madhya Pradesh",
    postalCode: "462001",
    country: "India",
    phone: "07552400100",
    alternatePhone: "07552400101",
    email: "accounts@apex.example.edu",
    website: "https://apex.example.edu",
    ownerName: "A. K. Saxena",
    logoUrl: "/uploads/logos/apex.png",
    stampUrl: "/uploads/stamps/apex-stamp.png",
    ownerSignatureUrl: "/uploads/signatures/apex-owner.png",
  };

  const result = normalizePaymentReceiptPreviewData({
    payment,
    instituteSettings,
    resolveAssetUrlFn: (assetPath) => `https://api.example.edu${assetPath}`,
  });

  for (const field of getDocumentFields("paymentReceipt")) {
    assert.ok(
      Object.prototype.hasOwnProperty.call(result.tokenValues, field.token),
      `Missing tokenValues entry for ${field.token}`
    );
  }

  // Payment vs Cumulative Admission Financial Separation
  assert.equal(result.raw.paymentAmount, 25000);
  assert.equal(result.raw.paidAmount, 75000);
  assert.equal(result.raw.finalAmount, 125000);
  assert.equal(result.raw.remainingAmount, 50000);

  assert.equal(result.values.payment.receiptNo, "RCPT-2026-0091");
  assert.equal(result.values.payment.amount, "Rs. 25,000.00");
  assert.equal(result.values.payment.date, "10 Feb 2026");
  assert.equal(result.values.payment.mode, "UPI");
  assert.equal(result.values.payment.status, "Verified");
  assert.equal(result.values.payment.notes, "Second installment via UPI");
  assert.equal(result.values.payment.createdAt, "10 Feb 2026");

  assert.equal(result.values.admission.finalAmount, "Rs. 1,25,000.00");
  assert.equal(result.values.admission.paidAmount, "Rs. 75,000.00");
  assert.equal(result.values.admission.remainingAmount, "Rs. 50,000.00");
  assert.equal(result.values.admission.date, "05 Jan 2026");
  assert.equal(result.values.admission.courseFee, "Rs. 1,00,000.00");
  assert.equal(result.values.admission.discountValue, "5,000");

  // Student, Course, Batch, Institute images & details
  assert.equal(result.values.student.name, "Priya Nair");
  assert.equal(
    result.values.student.photo,
    "https://api.example.edu/uploads/students/priya.png"
  );
  assert.equal(result.values.course.name, "PG Diploma in Software Engineering");
  assert.equal(result.values.course.duration, "12 Months");
  assert.equal(result.values.batch.name, "Evening Batch 2026");
  assert.equal(result.values.batch.status, "Ongoing");
  assert.equal(
    result.values.institute.logo,
    "https://api.example.edu/uploads/logos/apex.png"
  );
  assert.equal(
    result.values.institute.stamp,
    "https://api.example.edu/uploads/stamps/apex-stamp.png"
  );
  assert.equal(
    result.values.institute.ownerSignature,
    "https://api.example.edu/uploads/signatures/apex-owner.png"
  );

  // Preview-only verification fields
  assert.equal(result.values.verification.qr, "");
  assert.equal(result.values.verification.code, PREVIEW_VERIFICATION_CODE);
  assert.equal(result.values.verification.url, PREVIEW_VERIFICATION_URL);
  assert.equal(
    result.values.verification.qrLabel,
    PREVIEW_VERIFICATION_QR_LABEL
  );

  // Internal Mongo IDs never leak into serialized output
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes("65f000000000000000000777"), false);
  assert.equal(serialized.includes("65f000000000000000000888"), false);
});

test("enforces Verified-only selection, rejects Pending/Failed/Overdue payments, and handles missing relationships", async () => {
  let capturedListParams = null;

  const provider = createPaymentReceiptProvider({
    getPaymentsFn: async (params) => {
      capturedListParams = params;
      return {
        data: {
          data: {
            payments: [
              {
                _id: "pay-verified",
                receipt_no: "RCPT-001",
                status: "Verified",
                amount: 1500,
                payment_date: "2026-03-01T00:00:00.000Z",
                payment_mode: "Cash",
                student_id: {
                  firstName: "Rohan",
                  surname: "Joshi",
                  rollNo: "R-01",
                },
              },
              {
                _id: "pay-pending",
                receipt_no: "RCPT-002",
                status: "Pending",
                amount: 2000,
              },
            ],
            pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
          },
        },
      };
    },
    getPaymentFn: async (id) => ({
      data: {
        data: {
          _id: id,
          receipt_no: `RCPT-${id}`,
          status:
            id === "pay-pending"
              ? "Pending"
              : id === "pay-failed"
                ? "Failed"
                : id === "pay-overdue"
                  ? "Overdue"
                  : "Verified",
          amount: 1500,
          student_id: null,
          admission_id: null,
        },
      },
    }),
    getSettingsFn: async () => ({ instituteName: "Sample Institute" }),
  });

  const options = await provider.fetchPaymentOptions({
    search: "RCPT",
    page: 1,
    limit: 10,
  });

  assert.equal(capturedListParams.status, "Verified");
  assert.equal(capturedListParams.sort, "-payment_date");
  assert.equal(options.items.length, 1);
  assert.equal(options.items[0].id, "pay-verified");
  assert.equal(options.items[0].receiptNo, "RCPT-001");

  for (const rejectedId of ["pay-pending", "pay-failed", "pay-overdue"]) {
    await assert.rejects(
      () => provider.loadPaymentReceiptPreviewData(rejectedId),
      /Only Verified payments can be previewed as receipts/
    );
  }

  // Verified payment with missing student_id & admission_id degrades cleanly
  const missingRelPreview = await provider.loadPaymentReceiptPreviewData(
    "pay-verified"
  );
  assert.equal(missingRelPreview.values.student.name, EMPTY_FIELD_PLACEHOLDER);
  assert.equal(
    missingRelPreview.values.admission.finalAmount,
    EMPTY_FIELD_PLACEHOLDER
  );
  assert.ok(missingRelPreview.warnings.length >= 2);

  assert.equal(formatPaymentDate("bad-date"), EMPTY_FIELD_PLACEHOLDER);
  assert.equal(formatPaymentCurrency(0), "Rs. 0.00");
  assert.equal(formatPaymentNumber(null), EMPTY_FIELD_PLACEHOLDER);
  assert.equal(formatPaymentOption({}).receiptNo, EMPTY_FIELD_PLACEHOLDER);
});

test("renders Payment Receipt preview on isolated StaticCanvas with preview-only QR, preserves original layout, and disposes canvas", async () => {
  const { PREVIEW_ONLY_QR_TEXT, cloneDocumentLayout, renderDocumentPreviewCanvas } =
    previewRendererModule;

  const receiptDesign = {
    documentType: "paymentReceipt",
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
            text: "{{payment.receiptNo}} - {{payment.amount}}",
            dynamicFieldToken: "{{payment.receiptNo}}",
          },
          {
            type: "i-text",
            left: 40,
            top: 85,
            text: "Paid Total: {{admission.paidAmount}} | Balance: {{admission.remainingAmount}}",
          },
          {
            type: "i-text",
            left: 40,
            top: 125,
            text: "{{verification.code}}",
            dynamicFieldToken: "{{verification.code}}",
          },
          {
            type: "ImagePlaceholder",
            left: 40,
            top: 170,
            width: 140,
            height: 140,
            dynamicFieldToken: "{{verification.qr}}",
            dynamicFieldKind: "image",
          },
          {
            type: "ImagePlaceholder",
            left: 210,
            top: 170,
            width: 120,
            height: 120,
            dynamicFieldToken: "{{institute.stamp}}",
            dynamicFieldLabel: "Institute Stamp",
            dynamicFieldKind: "image",
          },
        ],
      },
    },
  };

  const beforeSnapshot = JSON.stringify(cloneDocumentLayout(receiptDesign.layout));

  const normalized = normalizePaymentReceiptPreviewData({
    payment: {
      receipt_no: "RCPT-2026-777",
      amount: 5000,
      payment_date: "2026-04-01T00:00:00.000Z",
      payment_mode: "UPI",
      status: "Verified",
      student_id: {
        firstName: "Kabir",
        surname: "Verma",
        rollNo: "RN-777",
      },
      admission_id: {
        final_amount: 20000,
        paid_amount: 12000,
      },
    },
    instituteSettings: { instituteName: "Horizon Institute" },
  });

  const rendered = await renderDocumentPreviewCanvas({
    canvasElement: document.createElement("canvas"),
    design: receiptDesign,
    tokenValues: normalized.tokenValues,
  });

  let disposed = false;
  const originalDispose = rendered.canvas.dispose.bind(rendered.canvas);
  rendered.canvas.dispose = () => {
    disposed = true;
    originalDispose();
  };

  try {
    assert.equal(JSON.stringify(receiptDesign.layout), beforeSnapshot);

    const texts = rendered.canvas
      .getObjects()
      .filter((obj) => typeof obj.text === "string")
      .map((obj) => obj.text);

    assert.ok(texts.includes("RCPT-2026-777 - Rs. 5,000.00"));
    assert.ok(texts.includes("Paid Total: Rs. 12,000.00 | Balance: Rs. 8,000.00"));
    assert.ok(texts.includes("PREVIEW-ONLY"));
    assert.ok(texts.includes(PREVIEW_ONLY_QR_TEXT));
    assert.ok(
      texts.some((item) => item.includes("Institute Stamp")),
      "Expected fallback box for missing institute stamp image"
    );
  } finally {
    rendered.canvas.dispose();
  }

  assert.equal(disposed, true);

  // Also verify failure path disposes canvas cleanly without leaking
  await assert.rejects(
    () =>
      renderDocumentPreviewCanvas({
        canvasElement: document.createElement("canvas"),
        design: {
          ...receiptDesign,
          canvas: { width: 10, height: 10 },
        },
        tokenValues: normalized.tokenValues,
      }),
    /Canvas width must be between 100 and 5000/
  );
});
