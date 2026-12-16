import assert from "node:assert/strict";
import { test } from "node:test";
import mongoose from "mongoose";

import {
  DOCUMENT_FINGERPRINT_VERSION,
  canonicalizeFingerprintValue,
  computeDesignContentHash,
  computeDocumentContentFingerprint,
  computeSourceDataHash,
  createSha256Hash,
  stableStringify,
} from "../src/services/documentFingerprint.service.js";

const DESIGN_ID_HEX = "65f1a2b3c4d5e6f7a8b9c0d1";
const SOURCE_ID_HEX = "65f1a2b3c4d5e6f7a8b9c0d2";
const STUDENT_ID_HEX = "65f1a2b3c4d5e6f7a8b9c0d3";

const buildSampleSourceData = () => ({
  institute: {
    instituteName: "Apex Coding Academy",
    legalName: "Apex Educational Trust",
    logoUrl: "/uploads/institutes/apex-logo.png",
    stampUrl: "/uploads/institutes/apex-stamp.png",
    address: "101 MG Road, Bengaluru",
    phone: "9876543210",
    email: "office@apexacademy.example",
  },
  student: {
    _id: new mongoose.Types.ObjectId(STUDENT_ID_HEX),
    firstName: "Aarav",
    surname: "Sharma",
    rollNo: "ADM-2026-001",
    mobile: "9988776655",
    profileImage: "/uploads/students/aarav-v1.jpg",
  },
  payment: {
    receipt_no: "RCPT-2026-014",
    amount: 12500,
    payment_mode: "UPI",
    payment_date: new Date("2026-08-15T10:30:00.000Z"),
    notes: "First installment verified",
    status: "Verified",
  },
  admission: {
    course_fee: 45000,
    discount_value: 5000,
    gst_amount: 0,
    final_amount: 40000,
    paid_amount: 12500,
    status: "Active",
  },
  hallTicket: {
    hallTicketNo: "HT-2026-077",
    examDate: new Date("2026-09-10T00:00:00.000Z"),
    startTime: "10:00",
    endTime: "13:00",
    reportingTime: "09:30",
    status: "Active",
  },
});

const buildSampleDesignData = () => ({
  documentDesignId: new mongoose.Types.ObjectId(DESIGN_ID_HEX),
  documentType: "paymentReceipt",
  version: 4,
  status: "Active",
  isDefault: true,
  orientation: "portrait",
  canvas: { width: 794, height: 1123 },
  layout: {
    backgroundColor: "#ffffff",
    fabric: {
      version: "6.7.1",
      objects: [
        {
          type: "rect",
          left: 24,
          top: 24,
          width: 746,
          height: 120,
          fill: "#1e3a8a",
          stroke: "#0f172a",
        },
        {
          type: "i-text",
          left: 48,
          top: 52,
          fontSize: 22,
          fontFamily: "Arial",
          fill: "#ffffff",
          text: "  Official   Payment Receipt  ",
          dynamicFieldToken: "{{payment.receiptNo}}",
          dynamicFieldLabel: "Receipt Number",
          dynamicFieldKind: "text",
        },
      ],
    },
  },
});

test("1 & 2. Identical objects and nested Fabric layouts with different key ordering produce identical hashes", () => {
  const sourceA = {
    b: 2,
    a: 1,
    nested: { z: "last", a: "first", list: [{ d: 4, c: 3 }] },
  };
  const sourceB = {
    nested: { list: [{ c: 3, d: 4 }], a: "first", z: "last" },
    a: 1,
    b: 2,
  };

  assert.equal(stableStringify(sourceA), stableStringify(sourceB));
  assert.equal(computeSourceDataHash(sourceA), computeSourceDataHash(sourceB));

  const designA = buildSampleDesignData();
  const designB = {
    orientation: designA.orientation,
    layout: {
      fabric: {
        objects: [
          {
            stroke: "#0f172a",
            fill: "#1e3a8a",
            height: 120,
            width: 746,
            top: 24,
            left: 24,
            type: "rect",
          },
          {
            dynamicFieldKind: "text",
            dynamicFieldLabel: "Receipt Number",
            dynamicFieldToken: "{{payment.receiptNo}}",
            text: "  Official   Payment Receipt  ",
            fill: "#ffffff",
            fontFamily: "Arial",
            fontSize: 22,
            top: 52,
            left: 48,
            type: "i-text",
          },
        ],
        version: "6.7.1",
      },
      backgroundColor: "#ffffff",
    },
    canvas: { height: 1123, width: 794 },
    isDefault: true,
    status: "Active",
    version: 4,
    documentType: "paymentReceipt",
    documentDesignId: new mongoose.Types.ObjectId(DESIGN_ID_HEX),
  };

  const fpA = computeDocumentContentFingerprint({
    documentType: "paymentReceipt",
    sourceRecordId: SOURCE_ID_HEX,
    sourceData: buildSampleSourceData(),
    designData: designA,
  });
  const fpB = computeDocumentContentFingerprint({
    documentType: "paymentReceipt",
    sourceRecordId: SOURCE_ID_HEX,
    sourceData: buildSampleSourceData(),
    designData: designB,
  });

  assert.equal(fpA.fingerprintVersion, DOCUMENT_FINGERPRINT_VERSION);
  assert.match(fpA.contentFingerprint, /^[a-f0-9]{64}$/);
  assert.equal(fpA.designContentHash, fpB.designContentHash);
  assert.equal(fpA.contentFingerprint, fpB.contentFingerprint);
});

test("3, 4, 5, 6 & 7. Changing layout coordinates, shape color, text/fontSize, design version, orientation, or canvas changes the fingerprint", () => {
  const basePayload = () => ({
    documentType: "paymentReceipt",
    sourceRecordId: SOURCE_ID_HEX,
    sourceData: buildSampleSourceData(),
    designData: buildSampleDesignData(),
  });

  const baseline = computeDocumentContentFingerprint(basePayload());

  // 3. Layout coordinates
  const movedCoord = basePayload();
  movedCoord.designData.layout.fabric.objects[0].left = 25;
  assert.notEqual(
    computeDocumentContentFingerprint(movedCoord).contentFingerprint,
    baseline.contentFingerprint
  );

  // 4. Shape color
  const recolored = basePayload();
  recolored.designData.layout.fabric.objects[0].fill = "#0f766e";
  assert.notEqual(
    computeDocumentContentFingerprint(recolored).contentFingerprint,
    baseline.contentFingerprint
  );

  // 5a. Text font size
  const resizedText = basePayload();
  resizedText.designData.layout.fabric.objects[1].fontSize = 24;
  assert.notEqual(
    computeDocumentContentFingerprint(resizedText).contentFingerprint,
    baseline.contentFingerprint
  );

  // 5b. Text content + intentional whitespace preservation
  const trimmedWhitespaceText = basePayload();
  trimmedWhitespaceText.designData.layout.fabric.objects[1].text =
    "Official Payment Receipt";
  assert.notEqual(
    computeDocumentContentFingerprint(trimmedWhitespaceText).contentFingerprint,
    baseline.contentFingerprint
  );

  // 6. Design version
  const bumpedVersion = basePayload();
  bumpedVersion.designData.version = 5;
  assert.notEqual(
    computeDocumentContentFingerprint(bumpedVersion).contentFingerprint,
    baseline.contentFingerprint
  );

  // 7a. Orientation
  const landscape = basePayload();
  landscape.designData.orientation = "landscape";
  assert.notEqual(
    computeDocumentContentFingerprint(landscape).contentFingerprint,
    baseline.contentFingerprint
  );

  // 7b. Canvas dimensions
  const resizedCanvas = basePayload();
  resizedCanvas.designData.canvas = { width: 1123, height: 794 };
  assert.notEqual(
    computeDocumentContentFingerprint(resizedCanvas).contentFingerprint,
    baseline.contentFingerprint
  );
});

test("8, 9, 10 & 11. Changing student, institute branding, payment/admission, or hall-ticket fields changes source hash", () => {
  const baseSource = buildSampleSourceData();
  const baseHash = computeSourceDataHash(baseSource);

  // 8. Student mobile and profile image
  const changedMobile = buildSampleSourceData();
  changedMobile.student.mobile = "9000000001";
  assert.notEqual(computeSourceDataHash(changedMobile), baseHash);

  const changedPhoto = buildSampleSourceData();
  changedPhoto.student.profileImage = "/uploads/students/aarav-v2.jpg";
  assert.notEqual(computeSourceDataHash(changedPhoto), baseHash);

  // 9. Institute logo and address
  const changedLogo = buildSampleSourceData();
  changedLogo.institute.logoUrl = "/uploads/institutes/apex-logo-v2.png";
  assert.notEqual(computeSourceDataHash(changedLogo), baseHash);

  const changedAddress = buildSampleSourceData();
  changedAddress.institute.address = "202 Residency Road, Bengaluru";
  assert.notEqual(computeSourceDataHash(changedAddress), baseHash);

  // 10. Payment notes and admission fee values
  const changedNotes = buildSampleSourceData();
  changedNotes.payment.notes = "Updated installment remark";
  assert.notEqual(computeSourceDataHash(changedNotes), baseHash);

  const changedAdmissionFee = buildSampleSourceData();
  changedAdmissionFee.admission.paid_amount = 20000;
  assert.notEqual(computeSourceDataHash(changedAdmissionFee), baseHash);

  // 11. Hall ticket schedule values
  const changedSchedule = buildSampleSourceData();
  changedSchedule.hallTicket.startTime = "10:30";
  assert.notEqual(computeSourceDataHash(changedSchedule), baseHash);
});

test("12 & 13. Different document types and different source record IDs produce different fingerprints", () => {
  const sourceData = buildSampleSourceData();

  const admissionDesign = { ...buildSampleDesignData(), documentType: "admissionForm" };
  const idCardDesign = { ...buildSampleDesignData(), documentType: "studentIdCard" };

  const admissionFp = computeDocumentContentFingerprint({
    documentType: "admissionForm",
    sourceRecordId: SOURCE_ID_HEX,
    sourceData,
    designData: admissionDesign,
  });

  const idCardFp = computeDocumentContentFingerprint({
    documentType: "studentIdCard",
    sourceRecordId: SOURCE_ID_HEX,
    sourceData,
    designData: idCardDesign,
  });

  assert.notEqual(admissionFp.contentFingerprint, idCardFp.contentFingerprint);
  assert.notEqual(admissionFp.designContentHash, idCardFp.designContentHash);

  const otherSourceIdFp = computeDocumentContentFingerprint({
    documentType: "admissionForm",
    sourceRecordId: "65f1a2b3c4d5e6f7a8b9c0ff",
    sourceData,
    designData: admissionDesign,
  });

  assert.notEqual(admissionFp.contentFingerprint, otherSourceIdFp.contentFingerprint);
});

test("14 & 15. ObjectId representations and Date normalization are deterministic", () => {
  const sourceObjId = new mongoose.Types.ObjectId(SOURCE_ID_HEX);
  const designObjId = new mongoose.Types.ObjectId(DESIGN_ID_HEX);

  const fpObjectId = computeDocumentContentFingerprint({
    documentType: "hallTicket",
    sourceRecordId: sourceObjId,
    sourceData: {
      studentId: new mongoose.Types.ObjectId(STUDENT_ID_HEX),
      examDate: new Date("2026-09-10T00:00:00.000Z"),
    },
    designData: {
      ...buildSampleDesignData(),
      documentType: "hallTicket",
      documentDesignId: designObjId,
    },
  });

  const fpStringId = computeDocumentContentFingerprint({
    documentType: "hallTicket",
    sourceRecordId: SOURCE_ID_HEX.toUpperCase(),
    sourceData: {
      studentId: STUDENT_ID_HEX,
      examDate: new Date(Date.UTC(2026, 8, 10, 0, 0, 0, 0)),
    },
    designData: {
      ...buildSampleDesignData(),
      documentType: "hallTicket",
      documentDesignId: DESIGN_ID_HEX.toUpperCase(),
    },
  });

  assert.equal(fpObjectId.sourceRecordId, SOURCE_ID_HEX);
  assert.equal(fpObjectId.sourceDataHash, fpStringId.sourceDataHash);
  assert.equal(fpObjectId.designContentHash, fpStringId.designContentHash);
  assert.equal(fpObjectId.contentFingerprint, fpStringId.contentFingerprint);
});

test("16. Original input objects are not mutated and edge values (-0, NaN, Infinity, undefined, NFC Unicode, __v) normalize deterministically", () => {
  const sourceInput = {
    label: "Cafe\u0301",
    zero: -0,
    omitted: undefined,
    __v: 3,
    nanValue: Number.NaN,
    infValue: Number.POSITIVE_INFINITY,
    negInfValue: Number.NEGATIVE_INFINITY,
    nested: { __v: 1, b: 2, a: 1 },
  };
  const designInput = buildSampleDesignData();
  designInput.layout.__v = 9;

  const sourceSnapshotBefore = JSON.stringify({
    keys: Object.keys(sourceInput),
    zeroIsNegZero: Object.is(sourceInput.zero, -0),
    nestedKeys: Object.keys(sourceInput.nested),
  });
  const designKeysBefore = Object.keys(designInput.layout);

  const equivalentCleanSource = {
    label: "Caf\u00e9",
    zero: 0,
    nanValue: Number.NaN,
    infValue: Number.POSITIVE_INFINITY,
    negInfValue: Number.NEGATIVE_INFINITY,
    nested: { a: 1, b: 2 },
  };

  assert.equal(
    computeSourceDataHash(sourceInput),
    computeSourceDataHash(equivalentCleanSource)
  );

  // Confirm stableStringify emits valid JSON even with NaN and Infinity
  const parsed = JSON.parse(stableStringify(sourceInput));
  assert.equal(parsed.zero, 0);
  assert.equal("__v" in parsed, false);
  assert.equal("__v" in parsed.nested, false);
  assert.equal("omitted" in parsed, false);

  // Non-finite numbers remain distinct from null and each other
  assert.notEqual(
    createSha256Hash({ value: Number.NaN }),
    createSha256Hash({ value: null })
  );
  assert.notEqual(
    createSha256Hash({ value: Number.POSITIVE_INFINITY }),
    createSha256Hash({ value: Number.NEGATIVE_INFINITY })
  );

  // Ensure canonicalizeFingerprintValue ignores unrelated __v inside saved layout without mutating input
  const cleanDesign = buildSampleDesignData();
  assert.equal(
    computeDesignContentHash(designInput),
    computeDesignContentHash(cleanDesign)
  );

  assert.equal(
    JSON.stringify({
      keys: Object.keys(sourceInput),
      zeroIsNegZero: Object.is(sourceInput.zero, -0),
      nestedKeys: Object.keys(sourceInput.nested),
    }),
    sourceSnapshotBefore
  );
  assert.deepEqual(Object.keys(designInput.layout), designKeysBefore);
  assert.equal(canonicalizeFingerprintValue(undefined), undefined);
});

test("Supports certificate fingerprinting, rejects unsupported documentType, mismatched design documentType, invalid ObjectIds, and circular references", () => {
  const certFp = computeDocumentContentFingerprint({
    documentType: "certificate",
    sourceRecordId: SOURCE_ID_HEX,
    sourceData: {
      institute: { instituteName: "Apex Academy" },
      certificate: { certificateNo: "CERT-2026-001", issueDate: "2026-04-15T00:00:00.000Z" },
    },
    designData: {
      ...buildSampleDesignData(),
      documentType: "certificate",
    },
  });
  assert.match(certFp.contentFingerprint, /^[a-f0-9]{64}$/);

  assert.throws(
    () =>
      computeDocumentContentFingerprint({
        documentType: "unknownDocumentType",
        sourceRecordId: SOURCE_ID_HEX,
        sourceData: {},
        designData: buildSampleDesignData(),
      }),
    /Unsupported documentType/i
  );

  assert.throws(
    () =>
      computeDocumentContentFingerprint({
        documentType: "admissionForm",
        sourceRecordId: SOURCE_ID_HEX,
        sourceData: {},
        designData: buildSampleDesignData(), // paymentReceipt
      }),
    /does not match target documentType/i
  );

  assert.throws(
    () =>
      computeDocumentContentFingerprint({
        documentType: "paymentReceipt",
        sourceRecordId: "not-an-object-id",
        sourceData: {},
        designData: buildSampleDesignData(),
      }),
    /Valid sourceRecordId ObjectId is required/i
  );

  const circular = {};
  circular.self = circular;
  assert.throws(
    () => canonicalizeFingerprintValue(circular),
    /Circular reference/i
  );
});

test("Hardens Set ordering, NFC duplicate keys, strict isDefault, invalid canvas dimensions, and missing design layout", () => {
  const setA = { tags: new Set(["zeta", "alpha", { b: 2, a: 1 }]) };
  const setB = { tags: new Set([{ a: 1, b: 2 }, "alpha", "zeta"]) };
  assert.equal(stableStringify(setA), stableStringify(setB));
  assert.equal(computeSourceDataHash(setA), computeSourceDataHash(setB));

  const nfcCollision = {
    ["Cafe\u0301"]: "first",
    ["Caf\u00e9"]: "second",
  };
  assert.throws(
    () => canonicalizeFingerprintValue(nfcCollision),
    /Duplicate key .* after NFC normalization/i
  );

  const nonBoolDefault = buildSampleDesignData();
  nonBoolDefault.isDefault = "true";
  assert.throws(
    () => computeDesignContentHash(nonBoolDefault),
    /isDefault must be a strict boolean/i
  );

  const invalidCanvas = buildSampleDesignData();
  invalidCanvas.canvas = { width: 50, height: 1123 };
  assert.throws(
    () => computeDesignContentHash(invalidCanvas),
    /canvas must define finite dimensions/i
  );

  const missingLayout = buildSampleDesignData();
  missingLayout.layout = null;
  assert.throws(
    () => computeDesignContentHash(missingLayout),
    /layout must be a valid layout object/i
  );
});

