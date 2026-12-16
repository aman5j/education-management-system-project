import assert from "node:assert/strict";
import { test } from "node:test";
import mongoose from "mongoose";

import {
  buildCanonicalIssuanceSourceData,
  createDocumentIssuanceContextService,
} from "../src/services/documentIssuanceContext.service.js";
import { DOCUMENT_FINGERPRINT_VERSION } from "../src/services/documentFingerprint.service.js";

const INST_A = new mongoose.Types.ObjectId("65f1a2b3c4d5e6f7a8b90001");
const INST_B = new mongoose.Types.ObjectId("65f1a2b3c4d5e6f7a8b90002");
const PAYMENT_ID = new mongoose.Types.ObjectId("65f1a2b3c4d5e6f7a8b90011");
const ADMISSION_ID = new mongoose.Types.ObjectId("65f1a2b3c4d5e6f7a8b90012");
const STUDENT_ID = new mongoose.Types.ObjectId("65f1a2b3c4d5e6f7a8b90013");
const COURSE_ID = new mongoose.Types.ObjectId("65f1a2b3c4d5e6f7a8b90014");
const BATCH_ID = new mongoose.Types.ObjectId("65f1a2b3c4d5e6f7a8b90015");
const EXAM_ID = new mongoose.Types.ObjectId("65f1a2b3c4d5e6f7a8b90016");
const HALL_TICKET_ID = new mongoose.Types.ObjectId("65f1a2b3c4d5e6f7a8b90017");
const CERTIFICATE_ID = new mongoose.Types.ObjectId("65f1a2b3c4d5e6f7a8b90018");

const designIdFor = (type) =>
  ({
    certificate: new mongoose.Types.ObjectId("65f1a2b3c4d5e6f7a8b90100"),
    paymentReceipt: new mongoose.Types.ObjectId("65f1a2b3c4d5e6f7a8b90101"),
    admissionForm: new mongoose.Types.ObjectId("65f1a2b3c4d5e6f7a8b90102"),
    studentIdCard: new mongoose.Types.ObjectId("65f1a2b3c4d5e6f7a8b90103"),
    hallTicket: new mongoose.Types.ObjectId("65f1a2b3c4d5e6f7a8b90104"),
  })[type];

const makeQuerySpy = (resultResolver, callLog, modelName) => ({
  findOne(filter) {
    const record = { model: modelName, filter, selects: [], populates: [] };
    callLog.push(record);
    const chain = {
      select(sel) {
        record.selects.push(sel);
        return chain;
      },
      populate(spec) {
        record.populates.push(spec);
        return chain;
      },
      async lean() {
        return typeof resultResolver === "function"
          ? resultResolver(filter, record)
          : resultResolver;
      },
    };
    return chain;
  },
});

const buildFixtures = () => {
  const settings = {
    _id: new mongoose.Types.ObjectId("65f1a2b3c4d5e6f7a8b90099"),
    instituteId: INST_A,
    instituteName: "Horizon Institute",
    legalName: "Horizon Education Trust",
    registrationNumber: "REG-2026-88",
    designation: "Premier Computer Training",
    address: "42 MG Road",
    city: "Pune",
    state: "Maharashtra",
    postalCode: "411001",
    country: "India",
    phone: "9822001100",
    alternatePhone: "9822001101",
    email: "hello@horizon.example",
    website: "https://horizon.example",
    ownerName: "Dr. R. Kulkarni",
    controllerName: "Unrelated Exam Controller",
    logoUrl: "/uploads/logo-a.png",
    stampUrl: "/uploads/stamp-a.png",
    ownerSignatureUrl: "/uploads/sign-a.png",
  };

  const student = {
    _id: STUDENT_ID,
    instituteId: INST_A,
    rollNo: "HRZ-101",
    firstName: "Neha",
    surname: "Verma",
    fatherName: "Rajesh Verma",
    motherName: "Sunita Verma",
    relationship: "Father",
    dob: new Date("2004-05-12T00:00:00.000Z"),
    gender: "Female",
    mobile: "9988776655",
    alternateMobile: "9988776600",
    email: "neha@student.example",
    address: "18 FC Road",
    pincode: "411004",
    profileImage: "/uploads/students/neha-v1.jpg",
    signature: "/uploads/students/neha-sig.png",
    status: "active",
  };

  const course = {
    _id: COURSE_ID,
    instituteId: INST_A,
    courseTitle: "Full Stack Development",
    courseType: "Offline",
    courseCategory: "Software",
    duration: 6,
    durationUnit: "Months",
    mrp: 50000,
    price: 45000,
  };

  const batch = {
    _id: BATCH_ID,
    instituteId: INST_A,
    batch_name: "Morning Batch A",
    max_seats: 40,
    available_seats: 12,
    status: "Ongoing",
  };

  const admission = {
    _id: ADMISSION_ID,
    instituteId: INST_A,
    student_id: student,
    course_id: course,
    batch_id: batch,
    admission_date: new Date("2026-06-01T00:00:00.000Z"),
    status: "Active",
    course_type: "Offline",
    referral_source: "Website",
    remark: "Scholarship approved",
    course_fee: 45000,
    discount_type: "Amount",
    discount_value: 5000,
    is_gst_taken: true,
    gst_amount: 1800,
    admission_fee: 1000,
    final_amount: 42800,
    paid_amount: 20000,
    updatedAt: new Date("2026-06-02T00:00:00.000Z"),
    __v: 0,
  };

  const payment = {
    _id: PAYMENT_ID,
    instituteId: INST_A,
    receipt_no: "RCPT-2026-001",
    amount: 10000,
    payment_date: new Date("2026-06-05T11:15:00.000Z"),
    payment_mode: "UPI",
    status: "Verified",
    notes: "Second installment",
    createdAt: new Date("2026-06-05T11:16:00.000Z"),
    student_id: student,
    admission_id: admission,
  };

  const exam = {
    _id: EXAM_ID,
    instituteId: INST_A,
    totalQuestions: 100,
    totalMarks: 200,
    marksPerQuestion: 2,
  };

  const hallTicket = {
    _id: HALL_TICKET_ID,
    instituteId: INST_A,
    hallTicketNo: "HT-2026-501",
    status: "Active",
    createdAt: new Date("2026-07-01T09:00:00.000Z"),
    examDate: new Date("2026-07-15T00:00:00.000Z"),
    reportingTime: "09:15",
    startTime: "10:00",
    endTime: "12:00",
    student_id: student,
    course_id: course,
    exam_id: exam,
  };

  const makeDesign = (documentType, overrides = {}) => ({
    _id: designIdFor(documentType),
    instituteId: INST_A,
    documentType,
    name: `Default ${documentType}`,
    orientation: documentType === "studentIdCard" ? "landscape" : "portrait",
    canvas:
      documentType === "studentIdCard"
        ? { width: 1011, height: 638 }
        : { width: 794, height: 1123 },
    status: "Active",
    isDefault: true,
    version: 3,
    layout: {
      backgroundColor: "#ffffff",
      fabric: {
        version: "6.7.1",
        objects: [
          {
            type: "i-text",
            left: 30,
            top: 30,
            fontSize: 18,
            text: "{{student.name}}",
            dynamicFieldToken: "{{student.name}}",
            dynamicFieldKind: "text",
          },
          {
            type: "rect",
            left: 600,
            top: 40,
            width: 120,
            height: 120,
            dynamicFieldToken: "{{verification.qr}}",
            dynamicFieldKind: "image",
          },
        ],
      },
    },
    ...overrides,
  });

  const certificate = {
    _id: CERTIFICATE_ID,
    instituteId: INST_A,
    certificateNo: "ITTS-2026-CERT01",
    verificationCode: "A".repeat(40),
    certificateType: "COURSE_COMPLETION",
    studentNameSnapshot: "Neha Verma",
    rollNoSnapshot: "HRZ-101",
    studentEmailSnapshot: "neha@student.example",
    studentPhotoSnapshot: "/uploads/students/neha-v1.jpg",
    studentSignatureSnapshot: "/uploads/students/neha-sig.png",
    courseNameSnapshot: "Full Stack Development",
    courseDurationSnapshot: "6 Months",
    totalMarksSnapshot: 200,
    obtainedMarksSnapshot: 180,
    percentageSnapshot: 90,
    gradeSnapshot: "A+",
    passStatusSnapshot: "Pass",
    resultPublishedAt: new Date("2026-07-20T00:00:00.000Z"),
    issueDate: new Date("2026-07-21T00:00:00.000Z"),
    status: "Generated",
    generationState: "Generated",
  };

  const certificateDesign = {
    _id: designIdFor("certificate"),
    instituteId: INST_A,
    name: "Default certificate",
    orientation: "landscape",
    canvas: { width: 1123, height: 794 },
    status: "Active",
    isDefault: true,
    version: 3,
    designConfiguration: {
      backgroundColor: "#ffffff",
      fabric: {
        version: "6.7.1",
        objects: [
          {
            type: "i-text",
            left: 30,
            top: 30,
            fontSize: 18,
            text: "{{student.name}}",
            dynamicFieldToken: "{{student.name}}",
            dynamicFieldKind: "text",
          },
          {
            type: "ImagePlaceholder",
            left: 900,
            top: 540,
            width: 140,
            height: 140,
            dynamicFieldToken: "{{certificate.qr}}",
            dynamicFieldKind: "image",
          },
        ],
      },
    },
  };

  return {
    settings,
    student,
    course,
    batch,
    admission,
    payment,
    exam,
    hallTicket,
    certificate,
    certificateDesign,
    designs: {
      paymentReceipt: makeDesign("paymentReceipt"),
      admissionForm: makeDesign("admissionForm"),
      studentIdCard: makeDesign("studentIdCard"),
      hallTicket: makeDesign("hallTicket"),
    },
  };
};

const createMockService = (fixtures, callLog = []) =>
  createDocumentIssuanceContextService({
    CertificateDesignModel: makeQuerySpy(
      (filter) => {
        const candidate = fixtures.certificateDesign || null;
        if (!candidate) return null;
        if (filter.instituteId && String(candidate.instituteId) !== String(filter.instituteId)) {
          return null;
        }
        return candidate;
      },
      callLog,
      "CertificateDesign"
    ),
    CertificateModel: makeQuerySpy(
      (filter) =>
        fixtures.certificate &&
        String(fixtures.certificate._id) === String(filter._id) &&
        String(fixtures.certificate.instituteId) === String(filter.instituteId)
          ? fixtures.certificate
          : null,
      callLog,
      "Certificate"
    ),
    DocumentDesignModel: makeQuerySpy(
      (filter) => {
        const candidate = fixtures.designs[filter.documentType] || null;
        if (!candidate) return null;
        if (filter.instituteId && String(candidate.instituteId) !== String(filter.instituteId)) {
          return null;
        }
        return candidate;
      },
      callLog,
      "DocumentDesign"
    ),
    InstituteSettingsModel: makeQuerySpy(
      (filter) =>
        String(fixtures.settings?.instituteId) === String(filter.instituteId)
          ? fixtures.settings
          : null,
      callLog,
      "InstituteSettings"
    ),
    PaymentModel: makeQuerySpy(
      (filter) =>
        fixtures.payment &&
        String(fixtures.payment._id) === String(filter._id) &&
        String(fixtures.payment.instituteId) === String(filter.instituteId)
          ? fixtures.payment
          : null,
      callLog,
      "Payment"
    ),
    StudentAdmissionModel: makeQuerySpy(
      (filter) =>
        fixtures.admission &&
        String(fixtures.admission._id) === String(filter._id) &&
        String(fixtures.admission.instituteId) === String(filter.instituteId)
          ? fixtures.admission
          : null,
      callLog,
      "StudentAdmission"
    ),
    HallTicketModel: makeQuerySpy(
      (filter) =>
        fixtures.hallTicket &&
        String(fixtures.hallTicket._id) === String(filter._id) &&
        String(fixtures.hallTicket.instituteId) === String(filter.instituteId)
          ? fixtures.hallTicket
          : null,
      callLog,
      "HallTicket"
    ),
  });

test("Loads authoritative source, design, derived calculations, and fingerprints across all 4 document types with strict tenant query & populate guards", async () => {
  const fixtures = buildFixtures();
  const callLog = [];
  const service = createMockService(fixtures, callLog);

  const cases = [
    ["paymentReceipt", PAYMENT_ID, "RCPT-2026-001"],
    ["admissionForm", ADMISSION_ID, "HRZ-101"],
    ["studentIdCard", ADMISSION_ID, "HRZ-101"],
    ["hallTicket", HALL_TICKET_ID, "HT-2026-501"],
  ];

  for (const [documentType, sourceRecordId, expectedDocNumber] of cases) {
    callLog.length = 0;

    const result = await service.prepareDocumentIssuanceFingerprint({
      instituteId: INST_A,
      documentType,
      sourceRecordId,
    });

    assert.equal(result.documentType, documentType);
    assert.equal(result.fingerprintVersion, DOCUMENT_FINGERPRINT_VERSION);
    assert.equal(result.sourceDocumentNumber, expectedDocNumber);
    assert.equal(result.hasVisibleQrPlaceholder, true);
    assert.match(result.contentFingerprint, /^[a-f0-9]{64}$/);
    assert.match(result.sourceDataHash, /^[a-f0-9]{64}$/);
    assert.match(result.designContentHash, /^[a-f0-9]{64}$/);
    assert.equal(result.designSnapshot.designVersion, 3);
    assert.equal(result.sourceSnapshot.recipientName, "Neha Verma");

    // Verify every root query and every nested populate enforces instituteId
    for (const entry of callLog) {
      assert.equal(String(entry.filter.instituteId), String(INST_A));
      for (const pop of entry.populates) {
        assert.equal(
          String(pop.match?.instituteId),
          String(INST_A),
          `${entry.model}.${pop.path} must include match.instituteId`
        );
        if (Array.isArray(pop.populate)) {
          for (const nested of pop.populate) {
            assert.equal(
              String(nested.match?.instituteId),
              String(INST_A),
              `${entry.model}.${pop.path}.${nested.path} must include match.instituteId`
            );
          }
        }
      }
    }

    const designCall = callLog.find((c) => c.model === "DocumentDesign");
    assert.equal(designCall.filter.status, "Active");
    assert.equal(designCall.filter.isDefault, true);
    assert.equal(designCall.filter.documentType, documentType);
  }

  // Verify derived remaining_amount matches (42800 - 20000 = 22800)
  const receiptResult = await service.prepareDocumentIssuanceFingerprint({
    instituteId: INST_A,
    documentType: "paymentReceipt",
    sourceRecordId: PAYMENT_ID,
  });
  assert.equal(receiptResult.sourceData.admission.remaining_amount, 22800);
});

test("Rejects foreign-institute linked records even if a broken populate returns them", async () => {
  const fixtures = buildFixtures();
  // Simulate a bug or bypass where populated child has INST_B instituteId
  fixtures.hallTicket.student_id = {
    ...fixtures.student,
    instituteId: INST_B,
  };

  const service = createMockService(fixtures);
  await assert.rejects(
    () =>
      service.loadAuthoritativeIssuanceSource({
        instituteId: INST_A,
        documentType: "hallTicket",
        sourceRecordId: HALL_TICKET_ID,
      }),
    (err) => err.statusCode === 409 && /belongs to another institute/i.test(err.message)
  );

  // Also test missing populated relation on paymentReceipt (when match filters out foreign student)
  const fixtures2 = buildFixtures();
  fixtures2.payment.student_id = null;
  const service2 = createMockService(fixtures2);
  await assert.rejects(
    () =>
      service2.loadAuthoritativeIssuanceSource({
        instituteId: INST_A,
        documentType: "paymentReceipt",
        sourceRecordId: PAYMENT_ID,
      }),
    (err) => err.statusCode === 409 && /student record is missing/i.test(err.message)
  );
});

test("Enforces source eligibility rules across all 4 types and rejects certificate", async () => {
  // Pending payment rejected
  const f1 = buildFixtures();
  f1.payment.status = "Pending";
  await assert.rejects(
    () =>
      createMockService(f1).loadAuthoritativeIssuanceSource({
        instituteId: INST_A,
        documentType: "paymentReceipt",
        sourceRecordId: PAYMENT_ID,
      }),
    (err) => err.statusCode === 409 && /Verified payment/i.test(err.message)
  );

  // Dropped admission rejected for admissionForm & studentIdCard
  const f2 = buildFixtures();
  f2.admission.status = "Dropped";
  await assert.rejects(
    () =>
      createMockService(f2).loadAuthoritativeIssuanceSource({
        instituteId: INST_A,
        documentType: "admissionForm",
        sourceRecordId: ADMISSION_ID,
      }),
    (err) => err.statusCode === 409 && /Dropped/i.test(err.message)
  );

  // Inactive student rejected for studentIdCard
  const f3 = buildFixtures();
  f3.student.status = "inactive";
  await assert.rejects(
    () =>
      createMockService(f3).loadAuthoritativeIssuanceSource({
        instituteId: INST_A,
        documentType: "studentIdCard",
        sourceRecordId: ADMISSION_ID,
      }),
    (err) => err.statusCode === 409 && /inactive student/i.test(err.message)
  );

  // Cancelled or Completed hall ticket rejected
  const f4 = buildFixtures();
  f4.hallTicket.status = "Cancelled";
  await assert.rejects(
    () =>
      createMockService(f4).loadAuthoritativeIssuanceSource({
        instituteId: INST_A,
        documentType: "hallTicket",
        sourceRecordId: HALL_TICKET_ID,
      }),
    (err) => err.statusCode === 409 && /cancelled hall ticket/i.test(err.message)
  );

  f4.hallTicket.status = "Completed";
  await assert.rejects(
    () =>
      createMockService(f4).loadAuthoritativeIssuanceSource({
        instituteId: INST_A,
        documentType: "hallTicket",
        sourceRecordId: HALL_TICKET_ID,
      }),
    (err) => err.statusCode === 409 && /Active hall tickets/i.test(err.message)
  );

  // Revoked or non-generated certificate rejected
  const fCertRevoked = buildFixtures();
  fCertRevoked.certificate.status = "Revoked";
  await assert.rejects(
    () =>
      createMockService(fCertRevoked).prepareDocumentIssuanceFingerprint({
        instituteId: INST_A,
        documentType: "certificate",
        sourceRecordId: CERTIFICATE_ID,
      }),
    (err) => err.statusCode === 409 && /revoked certificate/i.test(err.message)
  );

  const fCertPending = buildFixtures();
  fCertPending.certificate.generationState = "Generating";
  await assert.rejects(
    () =>
      createMockService(fCertPending).prepareDocumentIssuanceFingerprint({
        instituteId: INST_A,
        documentType: "certificate",
        sourceRecordId: CERTIFICATE_ID,
      }),
    (err) => err.statusCode === 409 && /successfully generated/i.test(err.message)
  );

  // Valid certificate computes fingerprint and changes when CertificateDesign changes
  const certBase = await createMockService(buildFixtures()).prepareDocumentIssuanceFingerprint({
    instituteId: INST_A,
    documentType: "certificate",
    sourceRecordId: CERTIFICATE_ID,
  });
  assert.equal(certBase.documentType, "certificate");
  assert.equal(certBase.sourceDocumentNumber, "ITTS-2026-CERT01");
  assert.match(certBase.contentFingerprint, /^[a-f0-9]{64}$/);

  const fCertUpdatedDesign = buildFixtures();
  fCertUpdatedDesign.certificateDesign.version = 4;
  fCertUpdatedDesign.certificateDesign.designConfiguration.fabric.objects[0].left = 120;
  const certAfterDesignEdit = await createMockService(
    fCertUpdatedDesign
  ).prepareDocumentIssuanceFingerprint({
    instituteId: INST_A,
    documentType: "certificate",
    sourceRecordId: CERTIFICATE_ID,
  });
  assert.notEqual(certAfterDesignEdit.designContentHash, certBase.designContentHash);
  assert.notEqual(certAfterDesignEdit.contentFingerprint, certBase.contentFingerprint);

  // Unknown documentType explicitly rejected
  await assert.rejects(
    () =>
      createMockService(buildFixtures()).prepareDocumentIssuanceFingerprint({
        instituteId: INST_A,
        documentType: "unknownType",
        sourceRecordId: ADMISSION_ID,
      }),
    (err) => err.statusCode === 400 && /Unsupported documentType/i.test(err.message)
  );
});

test("Rejects missing, foreign, wrong-type, inactive, non-default, invalid-version, invalid-canvas, and invalid-layout designs", async () => {
  // Missing design
  const missingFixtures = buildFixtures();
  delete missingFixtures.designs.admissionForm;
  await assert.rejects(
    () =>
      createMockService(missingFixtures).loadAuthoritativeIssuanceDesign({
        instituteId: INST_A,
        documentType: "admissionForm",
      }),
    (err) => err.statusCode === 409
  );

  // Mock that returns unfiltered foreign design directly
  const foreignDesignService = createDocumentIssuanceContextService({
    DocumentDesignModel: makeQuerySpy(
      () => ({
        ...buildFixtures().designs.paymentReceipt,
        instituteId: INST_B,
      }),
      [],
      "DocumentDesign"
    ),
  });
  await assert.rejects(
    () =>
      foreignDesignService.loadAuthoritativeIssuanceDesign({
        instituteId: INST_A,
        documentType: "paymentReceipt",
      }),
    (err) => err.statusCode === 404 && /another institute/i.test(err.message)
  );

  const testInvalidDesign = async (override, regex) => {
    const svc = createDocumentIssuanceContextService({
      DocumentDesignModel: makeQuerySpy(
        () => ({
          ...buildFixtures().designs.paymentReceipt,
          ...override,
        }),
        [],
        "DocumentDesign"
      ),
    });
    await assert.rejects(
      () =>
        svc.loadAuthoritativeIssuanceDesign({
          instituteId: INST_A,
          documentType: "paymentReceipt",
        }),
      (err) => err.statusCode === 409 && regex.test(err.message)
    );
  };

  await testInvalidDesign({ documentType: "hallTicket" }, /does not match/i);
  await testInvalidDesign({ status: "Draft" }, /Active/i);
  await testInvalidDesign({ isDefault: false }, /Default/i);
  await testInvalidDesign({ isDefault: "true" }, /Default/i);
  await testInvalidDesign({ version: 0 }, /positive integer/i);
  await testInvalidDesign({ orientation: "square" }, /orientation/i);
  await testInvalidDesign({ canvas: { width: 50, height: 1123 } }, /canvas/i);
  await testInvalidDesign({ layout: null }, /Fabric layout/i);
  await testInvalidDesign({ layout: { fabric: {} } }, /Fabric layout/i);
  await testInvalidDesign(
    { layout: { fabric: { objects: ["bad-object"] } } },
    /invalid Fabric object/i
  );
});

test("Detects renderable source and design changes, ignores unrelated DB fields, and ignores spoofed client payload values", async () => {
  const baseFixtures = buildFixtures();
  const baseService = createMockService(baseFixtures);

  const baseline = await baseService.prepareDocumentIssuanceFingerprint({
    instituteId: INST_A,
    documentType: "paymentReceipt",
    sourceRecordId: PAYMENT_ID,
    // Spoofed client fields must have zero effect
    sourceData: { student: { name: "SPOOFED" } },
    contentFingerprint: "0".repeat(64),
    layout: { hacked: true },
  });

  // Unrelated field (updatedAt / controllerName on paymentReceipt) keeps identical hash
  const unrelatedFixtures = buildFixtures();
  unrelatedFixtures.settings.controllerName = "Completely Different Controller";
  unrelatedFixtures.admission.updatedAt = new Date("2027-01-01T00:00:00.000Z");
  const unrelatedResult = await createMockService(
    unrelatedFixtures
  ).prepareDocumentIssuanceFingerprint({
    instituteId: INST_A,
    documentType: "paymentReceipt",
    sourceRecordId: PAYMENT_ID,
  });
  assert.equal(unrelatedResult.contentFingerprint, baseline.contentFingerprint);

  // Changing renderable payment note changes fingerprint
  const modifiedNoteFixtures = buildFixtures();
  modifiedNoteFixtures.payment.notes = "Cleared via NEFT";
  const modifiedNote = await createMockService(
    modifiedNoteFixtures
  ).prepareDocumentIssuanceFingerprint({
    instituteId: INST_A,
    documentType: "paymentReceipt",
    sourceRecordId: PAYMENT_ID,
  });
  assert.notEqual(modifiedNote.sourceDataHash, baseline.sourceDataHash);
  assert.notEqual(modifiedNote.contentFingerprint, baseline.contentFingerprint);

  // Changing institute logo URL changes fingerprint
  const modifiedLogoFixtures = buildFixtures();
  modifiedLogoFixtures.settings.logoUrl = "/uploads/logo-a-v2.png";
  const modifiedLogo = await createMockService(
    modifiedLogoFixtures
  ).prepareDocumentIssuanceFingerprint({
    instituteId: INST_A,
    documentType: "paymentReceipt",
    sourceRecordId: PAYMENT_ID,
  });
  assert.notEqual(modifiedLogo.contentFingerprint, baseline.contentFingerprint);

  // Changing saved design layout changes designContentHash & contentFingerprint
  const modifiedLayoutFixtures = buildFixtures();
  modifiedLayoutFixtures.designs.paymentReceipt.layout.fabric.objects[0].left = 48;
  const modifiedLayout = await createMockService(
    modifiedLayoutFixtures
  ).prepareDocumentIssuanceFingerprint({
    instituteId: INST_A,
    documentType: "paymentReceipt",
    sourceRecordId: PAYMENT_ID,
  });
  assert.notEqual(modifiedLayout.designContentHash, baseline.designContentHash);
  assert.notEqual(modifiedLayout.contentFingerprint, baseline.contentFingerprint);

  // buildCanonicalIssuanceSourceData validates invalid inputs cleanly
  assert.throws(
    () =>
      buildCanonicalIssuanceSourceData({
        documentType: "admissionForm",
        sourceRecord: null,
      }),
    /valid sourceRecord/i
  );
});
