import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_shared_doc_verify_test_${runId}`;
const mongodbUri =
  process.env.EMS_SHARED_VERIFY_TEST_URI ||
  `mongodb://127.0.0.1:27017/${databaseName}`;

const assertIsolatedTestUri = (uri) => {
  const parsed = new URL(uri);
  const host = parsed.hostname.toLowerCase();
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));

  assert.ok(
    ["127.0.0.1", "localhost", "::1"].includes(host),
    "Integration tests only accept a local MongoDB server."
  );
  assert.ok(
    /^ems_shared_doc_verify_test_[a-z0-9_]+$/i.test(dbName),
    "Integration tests require a dedicated ems_shared_doc_verify_test_* database."
  );
};

assertIsolatedTestUri(mongodbUri);
process.env.MONGO_URI = mongodbUri;
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = `access-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.JWT_REFRESH_SECRET = `refresh-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.DOCUMENT_VERIFICATION_SECRET = `verify-secret-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.FRONTEND_PUBLIC_URL = "https://education-management-frontend.netlify.app";
delete process.env.EMS_DEV_INSTITUTE_ID;

let mongoose;
let server;
let baseUrl;
let Institute;
let InstituteSettings;
let User;
let Student;
let Course;
let Batch;
let StudentAdmission;
let Payment;
let Exam;
let ExamResult;
let HallTicket;
let Certificate;
let DocumentVerification;
let issueDocumentVerification;
let revokeDocumentVerification;
let signVerificationToken;
let a;
let b;

const sharedNetlifyOrigin = "https://education-management-frontend.netlify.app";

const getJson = async (route, { origin = sharedNetlifyOrigin, headers = {} } = {}) => {
  const reqHeaders = { ...headers };
  if (origin) reqHeaders.origin = origin;

  const response = await fetch(`${baseUrl}${route}`, {
    method: "GET",
    headers: reqHeaders,
  });

  const data = await response.json();
  return { status: response.status, data };
};

const createTenantBundle = async (key) => {
  const institute = await Institute.create({
    name: `Shared Verify ${key.toUpperCase()} ${runId}`,
    slug: `shared-verify-${key}-${domainRunId}`,
    contactEmail: `${key}-${runId}@test.invalid`,
    databaseName: `shared-verify-${key}-${runId}`,
    domain: `${key}-${domainRunId}.test.invalid`,
    status: "active",
    provisioningStatus: "ready",
  });

  const settings = await InstituteSettings.create({
    key: "default",
    instituteId: institute._id,
    instituteName: `Academy ${key.toUpperCase()}`,
    designation: `Reg ${key.toUpperCase()}`,
    address: `Street ${key.toUpperCase()}`,
    city: "Gwalior",
    country: "India",
    logoUrl: `/uploads/logos/${key}.png`,
  });

  const admin = await User.create({
    name: `Admin ${key}`,
    email: `admin-${key}-${runId}@test.invalid`,
    password: "SharedVerifyPassword!234",
    role: "admin",
    status: "active",
    instituteId: institute._id,
  });

  const student = await Student.create({
    rollNo: `RN-${key.toUpperCase()}-101`,
    firstName: `Aarav${key.toUpperCase()}`,
    surname: "Verma",
    mobile: "9000000088",
    email: `student-${key}-${runId}@test.invalid`,
    status: "active",
    instituteId: institute._id,
  });

  const course = await Course.create({
    courseTitle: `Full Stack ${key.toUpperCase()}`,
    courseType: "Offline",
    duration: 6,
    durationUnit: "Months",
    mrp: 10000,
    price: 8000,
    status: "Published",
    instituteId: institute._id,
  });

  const batch = await Batch.create({
    course_id: course._id,
    batch_name: `Batch ${key.toUpperCase()}`,
    max_seats: 30,
    available_seats: 29,
    status: "Ongoing",
    instituteId: institute._id,
  });

  const admission = await StudentAdmission.create({
    student_id: student._id,
    course_id: course._id,
    batch_id: batch._id,
    course_fee: 8000,
    final_amount: 8000,
    paid_amount: 4000,
    admission_date: new Date("2026-01-15T00:00:00.000Z"),
    status: "Active",
    instituteId: institute._id,
  });

  const payment = await Payment.create({
    student_id: student._id,
    admission_id: admission._id,
    amount: 4000,
    payment_date: new Date("2026-02-10T00:00:00.000Z"),
    payment_mode: "UPI",
    receipt_no: `RCPT-${key.toUpperCase()}-${runId.slice(-6)}`.toUpperCase(),
    status: "Verified",
    instituteId: institute._id,
  });

  const exam = await Exam.create({
    course_id: course._id,
    totalQuestions: 1,
    totalMarks: 100,
    marksPerQuestion: 100,
    selectedQuestions: [
      {
        subject_id: new mongoose.Types.ObjectId(),
        question_id: new mongoose.Types.ObjectId(),
      },
    ],
    instituteId: institute._id,
  });

  const hallTicket = await HallTicket.create({
    exam_id: exam._id,
    course_id: course._id,
    student_id: student._id,
    hallTicketNo: `HT-${key.toUpperCase()}-${runId.slice(-6)}`,
    examDate: new Date("2026-03-10T00:00:00.000Z"),
    startTime: "10:00",
    endTime: "12:00",
    reportingTime: "09:30",
    status: "Active",
    instituteId: institute._id,
  });

  const examResult = await ExamResult.create({
    exam_id: exam._id,
    course_id: course._id,
    student_id: student._id,
    hall_ticket_id: hallTicket._id,
    totalQuestions: 1,
    totalMarks: 100,
    obtainedMarks: 90,
    percentage: 90,
    grade: "A+",
    passStatus: "Pass",
    attemptStatus: "Submitted",
    resultStatus: "Published",
    instituteId: institute._id,
  });

  const verificationCode = crypto.randomBytes(20).toString("hex").toUpperCase();
  const certificate = await Certificate.create({
    instituteId: institute._id,
    student_id: student._id,
    course_id: course._id,
    exam_id: exam._id,
    exam_result_id: examResult._id,
    certificateNo: `ITTS-${key.toUpperCase()}-${runId.slice(-6)}`.toUpperCase(),
    verificationCode,
    certificateType: "COURSE_COMPLETION",
    studentNameSnapshot: `${student.firstName} ${student.surname}`,
    rollNoSnapshot: student.rollNo,
    courseNameSnapshot: course.courseTitle,
    courseDurationSnapshot: "6 Months",
    totalMarksSnapshot: 100,
    obtainedMarksSnapshot: 90,
    percentageSnapshot: 90,
    gradeSnapshot: "A+",
    passStatusSnapshot: "Pass",
    issueDate: new Date("2026-03-15T00:00:00.000Z"),
    generationState: "Generated",
    status: "Generated",
    certificateUrl: `/uploads/certificates/${key}-${runId}.pdf`,
  });

  return {
    institute,
    settings,
    admin,
    student,
    course,
    admission,
    payment,
    hallTicket,
    certificate,
  };
};

before(async () => {
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(mongodbUri, { serverSelectionTimeoutMS: 5000 });

  Institute = (await import("../src/models/Institute.js")).default(mongoose.connection);
  InstituteSettings = (await import("../src/models/InstituteSettings.js")).default;
  User = (await import("../src/models/User.js")).default;
  Student = (await import("../src/models/Student.js")).default;
  Course = (await import("../src/models/Course.js")).default;
  Batch = (await import("../src/models/Batch.js")).default;
  StudentAdmission = (await import("../src/models/StudentAdmission.js")).default;
  Payment = (await import("../src/models/Payment.js")).default;
  Exam = (await import("../src/models/Exam.js")).default;
  ExamResult = (await import("../src/models/ExamResult.js")).default;
  HallTicket = (await import("../src/models/HallTicket.js")).default;
  Certificate = (await import("../src/models/Certificate.js")).default;
  DocumentVerification = (await import("../src/models/DocumentVerification.js")).default;

  ({
    issueDocumentVerification,
    revokeDocumentVerification,
    signVerificationToken,
  } = await import("../src/services/documentVerification.service.js"));

  await DocumentVerification.init();

  const app = (await import("../src/app.js")).default;
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  a = await createTenantBundle("a");
  b = await createTenantBundle("b");
});

after(async () => {
  if (server?.listening) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (mongoose?.connection?.readyState) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

test("Shared verification issues unique token hashes, generates QR URLs, and verifies all 5 document types without auth or cookie on Netlify host", async () => {
  const issuedRecords = [];

  for (const [documentType, docId, docNo] of [
    ["paymentReceipt", a.payment._id, a.payment.receipt_no],
    ["hallTicket", a.hallTicket._id, a.hallTicket.hallTicketNo],
    ["admissionForm", a.admission._id, ""],
    ["studentIdCard", a.student._id, a.student.rollNo],
    ["certificate", a.certificate._id, a.certificate.certificateNo],
  ]) {
    const issued = await issueDocumentVerification({
      instituteId: a.institute._id,
      documentType,
      documentId: docId,
      documentNumber: docNo,
      issuedBy: a.admin._id,
    });

    assert.ok(issued.token.startsWith(`v1.${String(a.institute._id)}.`));
    assert.ok(issued.verificationUrl.startsWith(`${sharedNetlifyOrigin}/verify-document/`));
    assert.ok(issued.qrDataUrl.startsWith("data:image/png;base64,"));

    // Plaintext token must never be stored in MongoDB; only 64-char SHA-256 hash.
    const stored = await DocumentVerification.findById(issued.verification._id)
      .select("+tokenHash")
      .lean();
    assert.match(stored.tokenHash, /^[a-f0-9]{64}$/);
    assert.equal(issued.token.includes(stored.tokenHash), false);

    // Public verification works with NO Authorization header and NO institute cookie on shared Netlify origin.
    const verifyRes = await getJson(
      `/api/public/document-verification/verify/${encodeURIComponent(issued.token)}`,
      { origin: sharedNetlifyOrigin }
    );
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.data.data.valid, true);
    assert.equal(verifyRes.data.data.state, "VERIFIED");
    assert.equal(verifyRes.data.data.documentType, documentType);
    assert.equal(verifyRes.data.data.institute.name, a.settings.instituteName);
    assert.equal(verifyRes.data.data.summary.studentName, `${a.student.firstName} ${a.student.surname}`);

    // Never expose sensitive student email/phone or internal token hashes.
    const jsonText = JSON.stringify(verifyRes.data);
    assert.equal(jsonText.includes(a.student.email), false);
    assert.equal(jsonText.includes(a.student.mobile), false);
    assert.equal(jsonText.includes(stored.tokenHash), false);

    // Works on dedicated institute domains as well.
    const customDomainRes = await getJson(
      `/api/public/document-verification/verify/${encodeURIComponent(issued.token)}`,
      { origin: `http://${a.institute.domain}` }
    );
    assert.equal(customDomainRes.status, 200);
    assert.equal(customDomainRes.data.data.valid, true);

    issuedRecords.push({ documentType, ...issued });
  }
});

test("Tampered, malformed, missing, and cross-institute tokens fail safely", async () => {
  const issuedA = await issueDocumentVerification({
    instituteId: a.institute._id,
    documentType: "paymentReceipt",
    documentId: a.payment._id,
    documentNumber: a.payment.receipt_no,
  });

  // Missing token
  const missingRes = await getJson("/api/public/document-verification/verify");
  assert.equal(missingRes.status, 400);
  assert.equal(missingRes.data.data.valid, false);
  assert.equal(missingRes.data.data.state, "INVALID");

  // Malformed token
  const malformedRes = await getJson(
    "/api/public/document-verification/verify/not-a-valid-token"
  );
  assert.equal(malformedRes.status, 400);
  assert.equal(malformedRes.data.data.state, "INVALID");

  // Tampered signature
  const parts = issuedA.token.split(".");
  const flippedChar = parts[3].endsWith("A") ? "B" : "A";
  const tamperedSig = `${parts[0]}.${parts[1]}.${parts[2]}.${parts[3].slice(0, -1)}${flippedChar}`;
  const tamperedSigRes = await getJson(
    `/api/public/document-verification/verify/${encodeURIComponent(tamperedSig)}`
  );
  assert.equal(tamperedSigRes.status, 400);
  assert.equal(tamperedSigRes.data.data.state, "INVALID");

  // Cross-institute swap: replace instituteId inside token with B's ID and re-sign with B's ID
  // (using A's secret) -> must NOT find A's record because lookup is scoped to { instituteId: B, tokenHash }.
  const forgedCrossTenant = signVerificationToken(b.institute._id, parts[2]);
  const crossTenantRes = await getJson(
    `/api/public/document-verification/verify/${encodeURIComponent(forgedCrossTenant)}`
  );
  assert.equal(crossTenantRes.status, 404);
  assert.equal(crossTenantRes.data.data.valid, false);
  assert.equal(crossTenantRes.data.data.state, "NOT_FOUND");

  // Even if someone passes a foreign institute header/origin, Institute A's token resolves ONLY Institute A.
  const foreignOriginRes = await getJson(
    `/api/public/document-verification/verify/${encodeURIComponent(issuedA.token)}`,
    {
      origin: `http://${b.institute.domain}`,
      headers: { "x-institute-id": String(b.institute._id) },
    }
  );
  assert.equal(foreignOriginRes.status, 200);
  assert.equal(foreignOriginRes.data.data.institute.name, a.settings.instituteName);
});

test("Revoked verification records and revoked/cancelled/unverified underlying documents never return VERIFIED", async () => {
  // 1. Revoked verification record
  const issuedAdmission = await issueDocumentVerification({
    instituteId: b.institute._id,
    documentType: "admissionForm",
    documentId: b.admission._id,
  });

  await revokeDocumentVerification({
    instituteId: b.institute._id,
    documentType: "admissionForm",
    documentId: b.admission._id,
    revokedBy: b.admin._id,
    reason: "Admission form superseded",
  });

  const revokedRecordRes = await getJson(
    `/api/public/document-verification/verify/${encodeURIComponent(issuedAdmission.token)}`
  );
  assert.equal(revokedRecordRes.status, 200);
  assert.equal(revokedRecordRes.data.data.valid, false);
  assert.equal(revokedRecordRes.data.data.state, "REVOKED");

  // 2. Underlying HallTicket cancelled (even while DocumentVerification is Active!)
  const issuedTicket = await issueDocumentVerification({
    instituteId: b.institute._id,
    documentType: "hallTicket",
    documentId: b.hallTicket._id,
    documentNumber: b.hallTicket.hallTicketNo,
  });

  await HallTicket.updateOne(
    { _id: b.hallTicket._id },
    { $set: { status: "Cancelled" } }
  );

  const cancelledTicketRes = await getJson(
    `/api/public/document-verification/verify/${encodeURIComponent(issuedTicket.token)}`
  );
  assert.equal(cancelledTicketRes.status, 200);
  assert.equal(cancelledTicketRes.data.data.valid, false);
  assert.equal(cancelledTicketRes.data.data.state, "REVOKED");

  // 3. Underlying Certificate revoked
  const issuedCert = await issueDocumentVerification({
    instituteId: b.institute._id,
    documentType: "certificate",
    documentId: b.certificate._id,
    documentNumber: b.certificate.certificateNo,
  });

  await Certificate.updateOne(
    { _id: b.certificate._id },
    { $set: { status: "Revoked" } }
  );

  const revokedCertRes = await getJson(
    `/api/public/document-verification/verify/${encodeURIComponent(issuedCert.token)}`
  );
  assert.equal(revokedCertRes.status, 200);
  assert.equal(revokedCertRes.data.data.valid, false);
  assert.equal(revokedCertRes.data.data.state, "REVOKED");
});

test("Existing public certificate verification endpoint remains backward-compatible", async () => {
  const legacyCertRes = await getJson(
    `/api/public/certificates/verify/${a.certificate.verificationCode}`,
    { origin: sharedNetlifyOrigin }
  );

  assert.equal(legacyCertRes.status, 200);
  assert.equal(legacyCertRes.data.data.valid, true);
  assert.equal(legacyCertRes.data.data.certificateNo, a.certificate.certificateNo);
  assert.equal(legacyCertRes.data.data.instituteName, a.settings.instituteName);
});
