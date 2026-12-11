import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { JSDOM } from "jsdom";
import {
  EMPTY_FIELD_PLACEHOLDER,
  PREVIEW_VERIFICATION_CODE,
  PREVIEW_VERIFICATION_QR_LABEL,
  PREVIEW_VERIFICATION_URL,
  createAdmissionFormProvider,
  formatAdmissionBoolean,
  formatAdmissionCurrency,
  formatAdmissionDate,
  formatAdmissionNumber,
  formatAdmissionOption,
  normalizeAdmissionPreviewData,
} from "./admissionFormMapper.js";
import {
  getDocumentFieldByToken,
  getDocumentFieldCategories,
  getDocumentFields,
  isDocumentFieldSupported,
} from "../registry/documentFieldRegistry.js";
import {
  getDocumentTypeById,
  isDocumentFieldAllowed,
} from "../registry/documentTypes.js";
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

test("maps all supported admissionForm registry fields without exposing internal IDs", () => {
  const admission = {
    _id: "65f000000000000000000101",
    instituteId: "65f000000000000000000999",
    status: "Active",
    admission_date: "2026-04-12T00:00:00.000Z",
    course_type: "Offline",
    course_fee: 15000,
    discount_type: "Amount",
    discount_value: 2000,
    is_gst_taken: true,
    gst_amount: 500,
    admission_fee: 1000,
    final_amount: 14500,
    paid_amount: 6000,
    remaining_amount: 8500,
    referral_source: "Website",
    remark: "Merit scholarship candidate",
    student_id: {
      _id: "65f000000000000000000202",
      rollNo: "RN-2026-042",
      firstName: "Aarav",
      surname: "Sharma",
      fatherName: "Rajesh Sharma",
      motherName: "Meena Sharma",
      relationship: "Father",
      dob: "2004-08-19T00:00:00.000Z",
      gender: "Male",
      mobile: "9876543210",
      alternateMobile: "9876500000",
      email: "aarav.sharma@example.edu",
      address: "42 MG Road, Civil Lines",
      pincode: "474001",
      profileImage: "/uploads/students/aarav.png",
      signature: "/uploads/students/aarav-sign.png",
    },
    course_id: {
      _id: "65f000000000000000000303",
      courseTitle: "Diploma in Computer Science",
      courseType: "Offline",
      courseCategory: "Diploma",
      duration: 6,
      durationUnit: "Months",
      mrp: 18000,
      price: 15000,
    },
    batch_id: {
      _id: "65f000000000000000000404",
      batch_name: "Morning Batch A",
      status: "Ongoing",
      max_seats: 30,
      available_seats: 12,
    },
  };

  const instituteSettings = {
    instituteName: "Sunrise Institute of Technology",
    legalName: "Sunrise Education Trust",
    registrationNumber: "REG-MP-2026-77",
    designation: "Skill & Technical Training Institute",
    email: "admissions@sunrise.example.edu",
    phone: "07512345678",
    alternatePhone: "07512345679",
    website: "https://sunrise.example.edu",
    address: "10 University Road",
    city: "Gwalior",
    state: "Madhya Pradesh",
    postalCode: "474011",
    country: "India",
    ownerName: "Dr. R. K. Verma",
    logoUrl: "/uploads/logos/sunrise.png",
    stampUrl: "/uploads/stamps/sunrise-stamp.png",
    ownerSignatureUrl: "/uploads/signatures/owner-sign.png",
  };

  const result = normalizeAdmissionPreviewData({
    admission,
    instituteSettings,
    resolveAssetUrlFn: (path) => `https://api.example.edu${path}`,
  });

  const supportedFields = getDocumentFields("admissionForm");
  assert.equal(supportedFields.length, 60);

  for (const field of supportedFields) {
    assert.ok(
      Object.prototype.hasOwnProperty.call(result.tokenValues, field.token),
      `Expected normalized tokenValues to include ${field.token}`
    );
  }

  // Student
  assert.equal(result.values.student.name, "Aarav Sharma");
  assert.equal(result.values.student.firstName, "Aarav");
  assert.equal(result.values.student.surname, "Sharma");
  assert.equal(result.values.student.rollNo, "RN-2026-042");
  assert.equal(result.values.student.fatherName, "Rajesh Sharma");
  assert.equal(result.values.student.motherName, "Meena Sharma");
  assert.equal(result.values.student.relationship, "Father");
  assert.equal(result.values.student.dateOfBirth, "19 Aug 2004");
  assert.equal(result.values.student.gender, "Male");
  assert.equal(result.values.student.phone, "9876543210");
  assert.equal(result.values.student.alternatePhone, "9876500000");
  assert.equal(result.values.student.email, "aarav.sharma@example.edu");
  assert.equal(result.values.student.address, "42 MG Road, Civil Lines");
  assert.equal(result.values.student.pincode, "474001");
  assert.equal(
    result.values.student.photo,
    "https://api.example.edu/uploads/students/aarav.png"
  );
  assert.equal(
    result.values.student.signature,
    "https://api.example.edu/uploads/students/aarav-sign.png"
  );

  // Admission
  assert.equal(result.values.admission.date, "12 Apr 2026");
  assert.equal(result.values.admission.status, "Active");
  assert.equal(result.values.admission.courseType, "Offline");
  assert.equal(result.values.admission.referralSource, "Website");
  assert.equal(result.values.admission.remark, "Merit scholarship candidate");

  // Course & Batch
  assert.equal(result.values.course.name, "Diploma in Computer Science");
  assert.equal(result.values.course.type, "Offline");
  assert.equal(result.values.course.category, "Diploma");
  assert.equal(result.values.course.duration, "6 Months");
  assert.equal(result.values.course.mrp, "Rs. 18,000.00");
  assert.equal(result.values.course.price, "Rs. 15,000.00");
  assert.equal(result.values.batch.name, "Morning Batch A");
  assert.equal(result.values.batch.status, "Ongoing");
  assert.equal(result.values.batch.maxSeats, "30");
  assert.equal(result.values.batch.availableSeats, "12");

  // Fee
  assert.equal(result.values.fee.courseFee, "Rs. 15,000.00");
  assert.equal(result.values.fee.discountType, "Amount");
  assert.equal(result.values.fee.discountValue, "2,000");
  assert.equal(result.values.fee.gstApplicable, "Yes");
  assert.equal(result.values.fee.gstAmount, "Rs. 500.00");
  assert.equal(result.values.fee.admissionFee, "Rs. 1,000.00");
  assert.equal(result.values.fee.finalAmount, "Rs. 14,500.00");
  assert.equal(result.values.fee.paidAmount, "Rs. 6,000.00");
  assert.equal(result.values.fee.remainingAmount, "Rs. 8,500.00");

  // Institute
  assert.equal(
    result.values.institute.name,
    "Sunrise Institute of Technology"
  );
  assert.equal(result.values.institute.legalName, "Sunrise Education Trust");
  assert.equal(
    result.values.institute.registrationNumber,
    "REG-MP-2026-77"
  );
  assert.equal(result.values.institute.city, "Gwalior");
  assert.equal(result.values.institute.ownerName, "Dr. R. K. Verma");
  assert.equal(
    result.values.institute.logo,
    "https://api.example.edu/uploads/logos/sunrise.png"
  );
  assert.equal(
    result.values.institute.stamp,
    "https://api.example.edu/uploads/stamps/sunrise-stamp.png"
  );
  assert.equal(
    result.values.institute.ownerSignature,
    "https://api.example.edu/uploads/signatures/owner-sign.png"
  );

  // Verification
  assert.equal(result.values.verification.qr, "");
  assert.equal(result.values.verification.code, PREVIEW_VERIFICATION_CODE);
  assert.equal(result.values.verification.url, PREVIEW_VERIFICATION_URL);
  assert.equal(
    result.values.verification.qrLabel,
    PREVIEW_VERIFICATION_QR_LABEL
  );

  const serializedPreview = JSON.stringify({
    values: result.values,
    tokenValues: result.tokenValues,
    summary: result.summary,
  });
  assert.equal(
    serializedPreview.includes("65f000000000000000000101"),
    false
  );
  assert.equal(
    serializedPreview.includes("65f000000000000000000202"),
    false
  );
  assert.equal(
    serializedPreview.includes("65f000000000000000000999"),
    false
  );
});

test("handles missing student_id, invalid dates, and missing images safely", () => {
  assert.equal(formatAdmissionDate("invalid-date"), EMPTY_FIELD_PLACEHOLDER);

  const result = normalizeAdmissionPreviewData({
    admission: {
      _id: "adm-missing-student",
      student_id: null,
      course_id: null,
      batch_id: null,
      status: "Active",
    },
    instituteSettings: {},
  });

  assert.equal(result.values.student.name, EMPTY_FIELD_PLACEHOLDER);
  assert.equal(result.values.student.rollNo, EMPTY_FIELD_PLACEHOLDER);
  assert.equal(result.values.student.dateOfBirth, EMPTY_FIELD_PLACEHOLDER);
  assert.equal(result.values.student.phone, EMPTY_FIELD_PLACEHOLDER);
  assert.equal(result.values.student.email, EMPTY_FIELD_PLACEHOLDER);
  assert.equal(result.values.student.photo, "");
  assert.equal(result.values.institute.name, EMPTY_FIELD_PLACEHOLDER);
  assert.equal(result.values.institute.logo, "");
  assert.ok(result.warnings.length >= 2);
});

test("handles API errors cleanly and preserves graceful degradation if settings fail", async () => {
  const providerWithAdmissionError = createAdmissionFormProvider({
    getAdmissionsFn: async () => ({ data: { data: { admissions: [] } } }),
    getAdmissionFn: async () => {
      const error = new Error("Request failed with status code 404");
      error.response = { data: { message: "Admission record not found." } };
      throw error;
    },
    getSettingsFn: async () => ({ instituteName: "Test Academy" }),
  });

  await assert.rejects(
    () => providerWithAdmissionError.loadAdmissionPreviewData("missing-id"),
    /Admission record not found\./
  );

  const providerWithSettingsError = createAdmissionFormProvider({
    getAdmissionsFn: async () => ({
      data: {
        data: {
          admissions: [
            {
              _id: "adm-1",
              student_id: { firstName: "Neha", surname: "Patel", rollNo: "R1" },
            },
          ],
          pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
        },
      },
    }),
    getAdmissionFn: async () => ({
      data: {
        data: {
          _id: "adm-1",
          status: "Active",
          student_id: { firstName: "Neha", surname: "Patel", rollNo: "R1" },
        },
      },
    }),
    getSettingsFn: async () => {
      throw new Error("Settings endpoint unavailable");
    },
  });

  const options = await providerWithSettingsError.fetchAdmissionOptions({
    search: "Neha",
    page: 1,
  });
  assert.equal(options.items.length, 1);
  assert.equal(options.items[0].studentName, "Neha Patel");

  const preview = await providerWithSettingsError.loadAdmissionPreviewData("adm-1");
  assert.equal(preview.values.student.name, "Neha Patel");
  assert.ok(
    preview.warnings.some((warning) =>
      warning.includes("Institute branding settings could not be loaded.")
    )
  );
  assert.equal(formatAdmissionOption({}).studentName, EMPTY_FIELD_PLACEHOLDER);
});

test("keeps admissionForm marked planned while preview integration note is accurate", () => {
  const admissionType = getDocumentTypeById("admissionForm");
  assert.equal(admissionType?.status, "planned");
  assert.equal(
    admissionType?.integration,
    "admission-preview-ready-issuance-pending"
  );
});

test("preview renderer substitutes tokens, draws preview-only QR warning, falls back on failed images, and never mutates input layout", async () => {
  const {
    PREVIEW_ONLY_QR_TEXT,
    cloneDocumentLayout,
    renderDocumentPreviewCanvas,
    resolvePreviewTokens,
  } = previewRendererModule;

  assert.equal(
    resolvePreviewTokens("Hello {{student.name}} ({{verification.code}})", {
      "{{student.name}}": "Riya Kulkarni",
      "{{verification.code}}": PREVIEW_VERIFICATION_CODE,
    }),
    "Hello Riya Kulkarni (PREVIEW-ONLY)"
  );

  assert.equal(
    resolvePreviewTokens("QR: {{verification.qr}}", {
      "{{verification.qr}}": "should-never-appear-as-real-url",
    }),
    `QR: ${PREVIEW_ONLY_QR_TEXT}`
  );

  const originalDesign = {
    documentType: "admissionForm",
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
            width: 300,
            fontSize: 24,
            fontFamily: "Arial",
            text: "{{student.name}}",
            backgroundColor: "#eef2ff",
            dynamicFieldToken: "{{student.name}}",
            dynamicFieldLabel: "Student Name",
            dynamicFieldKind: "text",
          },
          {
            type: "i-text",
            left: 520,
            top: 90,
            width: 240,
            fontSize: 22,
            fontFamily: "Arial",
            text: "{{student.email}}",
            dynamicFieldToken: "{{student.email}}",
            dynamicFieldLabel: "Email Address",
            dynamicFieldKind: "text",
          },
          {
            type: "ImagePlaceholder",
            left: 40,
            top: 150,
            width: 120,
            height: 140,
            dynamicFieldToken: "{{student.photo}}",
            dynamicFieldLabel: "Student Photo",
            dynamicFieldKind: "image",
          },
          {
            type: "ImagePlaceholder",
            left: 200,
            top: 150,
            width: 140,
            height: 140,
            dynamicFieldToken: "{{verification.qr}}",
            dynamicFieldLabel: "Verification QR Code",
            dynamicFieldKind: "image",
          },
          {
            type: "i-text",
            left: 40,
            top: 320,
            text: "Hidden field {{student.rollNo}}",
            studioHidden: true,
          },
        ],
      },
    },
  };

  const beforeSnapshot = JSON.stringify(cloneDocumentLayout(originalDesign.layout));

  const longEmail =
    "very.long.student.admission.preview.email.address.exceeding.margins@institute-example.edu.in";

  let imageLoadAttempted = false;
  const result = await renderDocumentPreviewCanvas({
    canvasElement: document.createElement("canvas"),
    design: originalDesign,
    tokenValues: {
      "{{student.name}}": "Siddharth Deshmukh-Chatterjee",
      "{{student.email}}": longEmail,
      "{{student.photo}}": "https://cdn.example.invalid/broken-photo.png",
      "{{verification.qr}}": "https://verify.invalid/must-be-ignored",
    },
    loadImageFn: async () => {
      imageLoadAttempted = true;
      throw new Error("Simulated image 404");
    },
  });

  try {
    const afterSnapshot = JSON.stringify(originalDesign.layout);
    assert.equal(afterSnapshot, beforeSnapshot);
    assert.equal(imageLoadAttempted, true);
    assert.ok(
      result.warnings.some((warning) => warning.includes("Unable to load")),
      "Expected broken image warning"
    );

    const renderedObjects = result.canvas.getObjects();
    const texts = renderedObjects
      .filter((obj) => typeof obj.text === "string")
      .map((obj) => obj.text);

    assert.ok(texts.includes("Siddharth Deshmukh-Chatterjee"));
    assert.ok(texts.includes(longEmail));
    assert.ok(
      texts.includes(PREVIEW_ONLY_QR_TEXT),
      "Expected preview-only QR box text on detached canvas"
    );
    assert.ok(
      texts.some((item) => item.includes("Unavailable")),
      "Expected fallback label for broken image"
    );

    const emailObj = renderedObjects.find((obj) => obj.text === longEmail);
    assert.ok(emailObj);
    assert.ok(
      emailObj.getScaledWidth() <= 794 - 520,
      "Expected long email text to scale down cleanly inside canvas edge"
    );

    const hiddenObj = renderedObjects.find((obj) =>
      typeof obj.text === "string" && obj.text.startsWith("Hidden field")
    );
    assert.equal(hiddenObj.visible, false);
  } finally {
    result.canvas.dispose();
  }
});

test("admissionForm registry enforces uniqueness, categories, type isolation, and preserves all 29 certificate fields", () => {
  const admissionFields = getDocumentFields("admissionForm");
  const uniquePaths = new Set(admissionFields.map((field) => field.path));
  const uniqueTokens = new Set(admissionFields.map((field) => field.token));

  assert.equal(uniquePaths.size, admissionFields.length);
  assert.equal(uniqueTokens.size, admissionFields.length);

  for (const field of admissionFields) {
    assert.equal(field.token, `{{${field.path}}}`);
    assert.equal(isDocumentFieldAllowed("admissionForm", field.path), true);
    assert.equal(isDocumentFieldSupported("admissionForm", field.token), true);
  }

  const categories = getDocumentFieldCategories("admissionForm");
  assert.deepEqual(categories, [
    "Student",
    "Admission",
    "Course",
    "Batch",
    "Fee",
    "Institute",
    "Verification",
  ]);

  assert.equal(isDocumentFieldAllowed("paymentReceipt", "fee.finalAmount"), false);
  assert.equal(
    getDocumentFieldByToken("admissionForm", "{{fee.remainingAmount}}")?.kind,
    "currency"
  );
  assert.equal(
    getDocumentFieldByToken("admissionForm", "{{fee.gstApplicable}}")?.kind,
    "boolean"
  );

  // Zero-value formatters and missing optional fallbacks
  assert.equal(formatAdmissionCurrency(0), "Rs. 0.00");
  assert.equal(formatAdmissionCurrency(null), EMPTY_FIELD_PLACEHOLDER);
  assert.equal(formatAdmissionNumber(0), "0");
  assert.equal(formatAdmissionBoolean(false), "No");
  assert.equal(formatAdmissionBoolean(null), EMPTY_FIELD_PLACEHOLDER);

  // Preserve exact 29 certificate fields & adapter compatibility
  const certificateFields = getDocumentFields("certificate");
  assert.equal(certificateFields.length, 29);
  assert.equal(
    isDocumentFieldSupported("certificate", "{{certificate.qr}}"),
    true
  );
  assert.equal(
    isDocumentFieldSupported("certificate", "{{certificate.verificationCode}}"),
    true
  );
  assert.equal(
    isDocumentFieldSupported("certificate", "{{certificate.verificationUrl}}"),
    true
  );

  const adaptedCert = adaptCertificateToEditorDesign({
    id: "cert-1",
    name: "Sample Certificate",
    designConfiguration: {
      backgroundColor: "#ffffff",
      fabric: { version: "6.7.1", objects: [] },
    },
  });
  assert.equal(adaptedCert.documentType, "certificate");
  assert.equal(adaptedCert.source, "certificate");
});
