import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_issuance_verify_test_${runId}`;
const mongodbUri =
  process.env.EMS_ISSUANCE_VERIFY_TEST_URI ||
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
    /^ems_issuance_verify_test_[a-z0-9_]+$/i.test(dbName),
    "Integration tests require a dedicated ems_issuance_verify_test_* database."
  );
};

assertIsolatedTestUri(mongodbUri);
process.env.MONGO_URI = mongodbUri;
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = `access-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.JWT_REFRESH_SECRET = `refresh-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.DOCUMENT_VERIFICATION_SECRET = `official-verify-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.FRONTEND_PUBLIC_URL = "https://education-management-frontend.netlify.app";
delete process.env.EMS_DEV_INSTITUTE_ID;

const buildValidPdf = (label = "OFFICIAL-ISSUED") =>
  Buffer.from(
    `%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj\n% ${label}\nstartxref\n0\n%%EOF\n`,
    "latin1"
  );

const extractTokenFromUrl = (verificationUrl) => {
  const parsed = new URL(verificationUrl);
  return decodeURIComponent(parsed.pathname.split("/").pop() || "");
};

let mongoose;
let server;
let baseUrl;
let Institute;
let InstituteSettings;
let User;
let Student;
let Course;
let Batch;
let Subject;
let Exam;
let ExamResult;
let StudentAdmission;
let Payment;
let HallTicket;
let Certificate;
let DocumentIssuance;
let DocumentIssuanceArtifact;
let DocumentVerification;
let verificationService;
let migrateDocumentVerificationIndexes;
let bundleA;
let bundleB;
let tokenA;
let tokenB;

const request = async (
  institute,
  route,
  { token, method = "GET", body, headers = {}, includeOrigin = true } = {}
) => {
  const reqHeaders = { ...headers };
  if (institute?.domain) {
    reqHeaders.host = institute.domain;
  }
  if (includeOrigin && institute?.domain) {
    reqHeaders.origin = `http://${institute.domain}`;
  }
  if (token) reqHeaders.authorization = `Bearer ${token}`;

  let payload;
  if (body instanceof FormData) {
    const serialized = new Response(body);
    reqHeaders["content-type"] = serialized.headers.get("content-type");
    payload = Buffer.from(await serialized.arrayBuffer());
    reqHeaders["content-length"] = payload.length;
  } else if (body !== undefined) {
    reqHeaders["content-type"] = "application/json";
    payload = Buffer.from(JSON.stringify(body), "utf8");
    reqHeaders["content-length"] = payload.length;
  }

  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: server.address().port,
        path: route,
        method,
        headers: reqHeaders,
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          const contentType = res.headers["content-type"] || "";
          let data = text;
          if (contentType.includes("application/json")) {
            try {
              data = JSON.parse(text);
            } catch {
              data = text;
            }
          }

          resolve({ status: res.statusCode, data });
        });
      }
    );

    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
};

const uploadPdf = async (institute, token, issuanceId, pdfBuffer) => {
  const form = new FormData();
  form.append(
    "pdf",
    new Blob([pdfBuffer], { type: "application/pdf" }),
    `issued-${issuanceId}.pdf`
  );
  return request(institute, `/api/document-issuances/${issuanceId}/artifact`, {
    token,
    method: "POST",
    body: form,
  });
};

const createTenantBundle = async (key) => {
  const institute = await Institute.create({
    name: `Verify Orch Institute ${key.toUpperCase()} ${runId}`,
    slug: `ver-orch-${key}-${domainRunId}`,
    contactEmail: `${key}-${runId}@test.invalid`,
    databaseName: `ver-orch-${key}-${runId}`,
    domain: `${key}-${domainRunId}.test.invalid`,
    domainVerificationStatus: "verified",
    domainRoutingStatus: "verified",
    domainSslStatus: "active",
    domainVerifiedAt: new Date(),
    status: "active",
    provisioningStatus: "ready",
  });

  await InstituteSettings.create({
    key: "default",
    instituteId: institute._id,
    instituteName: `Academy ${key.toUpperCase()}`,
    designation: "Affiliated Center",
    address: `Lane ${key.toUpperCase()}`,
    city: "Pune",
    country: "India",
    logoUrl: `/uploads/logos/ver-${key}.png`,
  });

  const admin = await User.create({
    name: `Admin ${key.toUpperCase()}`,
    email: `admin-${key}-${runId}@test.invalid`,
    password: "VerifyOrchPass!234",
    role: "admin",
    status: "active",
    instituteId: institute._id,
  });

  const student = await Student.create({
    rollNo: `VOR-${key.toUpperCase()}-101`,
    firstName: `Riya${key.toUpperCase()}`,
    surname: "Mehta",
    fatherName: `Kiran${key.toUpperCase()}`,
    mobile: key === "a" ? "9850000001" : "9860000002",
    email: `riya-${key}-${runId}@test.invalid`,
    status: "active",
    instituteId: institute._id,
  });

  const course = await Course.create({
    courseTitle: `Cloud Architecture ${key.toUpperCase()}`,
    courseType: "Offline",
    duration: 6,
    durationUnit: "Months",
    mrp: 18000,
    price: 15000,
    status: "Published",
    instituteId: institute._id,
  });

  const batch = await Batch.create({
    course_id: course._id,
    batch_name: `Batch ${key.toUpperCase()}`,
    max_seats: 30,
    available_seats: 28,
    status: "Ongoing",
    instituteId: institute._id,
  });

  const admission = await StudentAdmission.create({
    student_id: student._id,
    course_id: course._id,
    batch_id: batch._id,
    course_fee: 15000,
    final_amount: 15000,
    paid_amount: 15000,
    admission_date: new Date("2026-04-05T00:00:00.000Z"),
    status: "Active",
    instituteId: institute._id,
  });

  const payment = await Payment.create({
    student_id: student._id,
    admission_id: admission._id,
    amount: 15000,
    payment_date: new Date("2026-04-06T00:00:00.000Z"),
    payment_mode: "UPI",
    receipt_no: `RCPT-${key.toUpperCase()}-${runId.slice(-4)}`,
    status: "Verified",
    instituteId: institute._id,
  });

  const subject = await Subject.create({
    subjectName: `Sub ${key.toUpperCase()}`,
    subjectCode: `SB-${key.toUpperCase()}-${runId.slice(-4)}`,
    course_id: course._id,
    instituteId: institute._id,
  });

  const exam = await Exam.create({
    course_id: course._id,
    totalQuestions: 1,
    totalMarks: 100,
    marksPerQuestion: 100,
    selectedQuestions: [
      {
        subject_id: subject._id,
        question_id: new mongoose.Types.ObjectId(),
      },
    ],
    instituteId: institute._id,
  });

  const hallTicket = await HallTicket.create({
    exam_id: exam._id,
    course_id: course._id,
    student_id: student._id,
    hallTicketNo: `HT-${key.toUpperCase()}-${runId.slice(-4)}`,
    examDate: new Date("2026-09-01T00:00:00.000Z"),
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
    totalQuestions: 1,
    totalMarks: 100,
    marksPerQuestion: 100,
    obtainedMarks: 92,
    percentage: 92,
    grade: "A+",
    passStatus: "Pass",
    attemptStatus: "Submitted",
    resultStatus: "Published",
    instituteId: institute._id,
  });

  const certificate = await Certificate.create({
    student_id: student._id,
    course_id: course._id,
    exam_id: exam._id,
    exam_result_id: examResult._id,
    certificateNo: `CERT-${key.toUpperCase()}-${runId.slice(-4)}`,
    verificationCode: `VC-${key.toUpperCase()}-${runId}`,
    certificateType: "COURSE_COMPLETION",
    studentNameSnapshot: `${student.firstName} ${student.surname}`,
    rollNoSnapshot: student.rollNo,
    courseNameSnapshot: course.courseTitle,
    totalMarksSnapshot: 100,
    obtainedMarksSnapshot: 92,
    percentageSnapshot: 92,
    gradeSnapshot: "A+",
    passStatusSnapshot: "Pass",
    generationState: "Generated",
    status: "Generated",
    instituteId: institute._id,
  });

  return {
    institute,
    admin,
    student,
    course,
    batch,
    admission,
    payment,
    hallTicket,
    certificate,
  };
};

const loginAdmin = async (bundle) => {
  const res = await request(bundle.institute, "/api/auth/login", {
    method: "POST",
    body: {
      email: bundle.admin.email,
      password: "VerifyOrchPass!234",
      role: "admin",
    },
  });
  assert.equal(res.status, 200);
  return res.data.data.accessToken;
};

before(async () => {
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(mongodbUri, { serverSelectionTimeoutMS: 5000 });

  Institute = (await import("../src/models/Institute.js")).default(
    mongoose.connection
  );
  InstituteSettings = (await import("../src/models/InstituteSettings.js"))
    .default;
  User = (await import("../src/models/User.js")).default;
  Student = (await import("../src/models/Student.js")).default;
  Course = (await import("../src/models/Course.js")).default;
  Batch = (await import("../src/models/Batch.js")).default;
  Subject = (await import("../src/models/Subject.js")).default;
  Exam = (await import("../src/models/Exam.js")).default;
  ExamResult = (await import("../src/models/ExamResult.js")).default;
  StudentAdmission = (await import("../src/models/StudentAdmission.js"))
    .default;
  Payment = (await import("../src/models/Payment.js")).default;
  HallTicket = (await import("../src/models/HallTicket.js")).default;
  Certificate = (await import("../src/models/Certificate.js")).default;
  DocumentIssuance = (await import("../src/models/DocumentIssuance.js"))
    .default;
  await DocumentIssuance.syncIndexes();
  DocumentIssuanceArtifact = (
    await import("../src/models/DocumentIssuanceArtifact.js")
  ).default;
  await DocumentIssuanceArtifact.syncIndexes();
  DocumentVerification = (await import("../src/models/DocumentVerification.js"))
    .default;
  await DocumentVerification.syncIndexes();
  verificationService = await import(
    "../src/services/documentVerification.service.js"
  );
  ({ migrateDocumentVerificationIndexes } = await import(
    "../scripts/migrateDocumentVerificationIndexes.js"
  ));

  const app = (await import("../src/app.js")).default;
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  bundleA = await createTenantBundle("a");
  bundleB = await createTenantBundle("b");
  tokenA = await loginAdmin(bundleA);
  tokenB = await loginAdmin(bundleB);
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

test("Production official verification secret requirement and index migration preserving legacy records", async () => {
  // Production mode must require dedicated DOCUMENT_VERIFICATION_SECRET (no JWT_ACCESS_SECRET fallback)
  const prevNodeEnv = process.env.NODE_ENV;
  const prevDocSecret = process.env.DOCUMENT_VERIFICATION_SECRET;
  try {
    process.env.NODE_ENV = "production";
    delete process.env.DOCUMENT_VERIFICATION_SECRET;
    assert.throws(
      () => verificationService.getOfficialIssuanceSigningSecret(),
      /DOCUMENT_VERIFICATION_SECRET must be configured/
    );
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
    process.env.DOCUMENT_VERIFICATION_SECRET = prevDocSecret;
  }

  // Simulate legacy collection having obsolete uniq_document_verification_per_record index
  const tempCol = mongoose.connection.collection(
    `docver_migration_probe_${runId}`
  );
  await tempCol.createIndex(
    { instituteId: 1, documentType: 1, documentId: 1 },
    { unique: true, name: "uniq_document_verification_per_record" }
  );
  const legacyId = new mongoose.Types.ObjectId();
  await tempCol.insertOne({
    instituteId: bundleA.institute._id,
    documentType: "paymentReceipt",
    documentModel: "Payment",
    documentId: legacyId,
    tokenHash: "a".repeat(64),
    status: "Active",
  });

  const firstRun = await migrateDocumentVerificationIndexes(tempCol);
  assert.equal(firstRun.droppedObsoleteIndex, true);
  assert.equal(firstRun.totalDocumentsBefore, 1);
  assert.equal(firstRun.totalDocumentsAfter, 1);
  assert.ok(
    firstRun.indexesAfter.includes("uniq_document_verification_per_record_issuance")
  );
  assert.ok(firstRun.indexesAfter.includes("uniq_document_verification_per_issuance"));
  assert.equal(
    firstRun.indexesAfter.includes("uniq_document_verification_per_record"),
    false
  );

  // Idempotent re-run succeeds cleanly
  const secondRun = await migrateDocumentVerificationIndexes(tempCol);
  assert.equal(secondRun.droppedObsoleteIndex, false);
  assert.equal(secondRun.totalDocumentsAfter, 1);

  // Replacement indexes allow multiple issuanceIds for the same legacy source record
  await tempCol.insertOne({
    instituteId: bundleA.institute._id,
    documentType: "paymentReceipt",
    documentModel: "Payment",
    documentId: legacyId,
    issuanceId: new mongoose.Types.ObjectId(),
    tokenHash: "b".repeat(64),
    status: "Active",
  });
  await tempCol.insertOne({
    instituteId: bundleA.institute._id,
    documentType: "paymentReceipt",
    documentModel: "Payment",
    documentId: legacyId,
    issuanceId: new mongoose.Types.ObjectId(),
    tokenHash: "c".repeat(64),
    status: "Active",
  });
  await tempCol.drop();
});

test("Orchestration prepares deterministic idempotent QR tokens, enforces StudentAdmission mapping for ID Cards, and requires Issued artifact before public verification", async () => {
  // Unsupported documentType rejected by generic prepare endpoint -> 400
  const unsupportedPrep = await request(bundleA.institute, "/api/document-issuances/prepare", {
    token: tokenA,
    method: "POST",
    body: {
      documentType: "unknownDocumentType",
      sourceRecordId: bundleA.certificate._id,
    },
  });
  assert.equal(unsupportedPrep.status, 400);

  // Student ID Card uses StudentAdmission and spoofed instituteId/status/issuanceNumber are ignored
  const prep1 = await request(
    bundleA.institute,
    `/api/document-issuances/prepare?instituteId=${bundleB.institute._id}`,
    {
      token: tokenA,
      method: "POST",
      headers: { "x-institute-id": String(bundleB.institute._id) },
      body: {
        documentType: "studentIdCard",
        sourceRecordId: bundleA.admission._id,
        idempotencyKey: `idc-prep-${runId}`,
        instituteId: bundleB.institute._id,
        status: "Issued",
        issuanceNumber: "FAKE-CLIENT-NO",
        verificationUrl: "https://evil.invalid/verify",
        designSnapshot: {
          designNameSnapshot: "Official ID Card",
          designVersion: 2,
          orientation: "portrait",
          canvas: { width: 321, height: 510 },
        },
      },
    }
  );

  assert.equal(prep1.status, 201);
  assert.equal(prep1.data.data.idempotentReplay, false);
  assert.equal(prep1.data.data.issuance.status, "Pending");
  assert.equal(prep1.data.data.issuance.sourceModel, "StudentAdmission");
  assert.notEqual(prep1.data.data.issuance.issuanceNumber, "FAKE-CLIENT-NO");
  assert.ok(
    prep1.data.data.verification.verificationUrl.startsWith(
      "https://education-management-frontend.netlify.app/verify-document/"
    )
  );
  assert.ok(
    prep1.data.data.verification.qrDataUrl.startsWith("data:image/png;base64,")
  );

  // Check zero plaintext token stored in MongoDB
  const verDoc = await DocumentVerification.findById(
    prep1.data.data.verification.verificationId
  )
    .select("+tokenHash")
    .lean();
  const rawToken1 = extractTokenFromUrl(
    prep1.data.data.verification.verificationUrl
  );
  assert.equal(JSON.stringify(verDoc).includes(rawToken1), false);
  assert.match(verDoc.tokenHash, /^[a-f0-9]{64}$/);
  assert.equal("tokenHash" in prep1.data.data.verification, false);
  assert.equal("storageKey" in prep1.data.data.issuance.artifact, false);

  // Retry prepare with same idempotencyKey returns EXACT same QR URL & issuance without creating duplicate
  const prepRetry = await request(
    bundleA.institute,
    "/api/document-issuances/prepare",
    {
      token: tokenA,
      method: "POST",
      body: {
        documentType: "studentIdCard",
        sourceRecordId: bundleA.admission._id,
        idempotencyKey: `idc-prep-${runId}`,
      },
    }
  );
  assert.equal(prepRetry.status, 200);
  assert.equal(prepRetry.data.data.idempotentReplay, true);
  assert.equal(prepRetry.data.data.issuance.id, prep1.data.data.issuance.id);
  assert.equal(
    prepRetry.data.data.verification.verificationUrl,
    prep1.data.data.verification.verificationUrl
  );

  // Public verification MUST NOT verify while issuance is still Pending
  const pendingVerify = await request(
    null,
    `/api/public/document-verification/verify/${encodeURIComponent(rawToken1)}`,
    { includeOrigin: false }
  );
  assert.equal(pendingVerify.status, 200);
  assert.equal(pendingVerify.data.data.valid, false);
  assert.equal(pendingVerify.data.data.state, "PENDING");

  // Upload PDF artifact -> Issued -> public verification returns VERIFIED with StudentAdmission batch/course summary
  const uploadRes = await uploadPdf(
    bundleA.institute,
    tokenA,
    prep1.data.data.issuance.id,
    buildValidPdf("IDC-1")
  );
  assert.equal(uploadRes.status, 200);
  assert.equal(uploadRes.data.data.status, "Issued");

  const verifiedRes = await request(
    null,
    `/api/public/document-verification/verify/${encodeURIComponent(rawToken1)}`,
    { includeOrigin: false }
  );
  assert.equal(verifiedRes.status, 200);
  assert.equal(verifiedRes.data.data.valid, true);
  assert.equal(verifiedRes.data.data.state, "VERIFIED");
  assert.equal(verifiedRes.data.data.documentType, "studentIdCard");
  assert.equal(
    verifiedRes.data.data.issuanceNumber,
    prep1.data.data.issuance.issuanceNumber
  );
  assert.equal(verifiedRes.data.data.summary.rollNo, bundleA.student.rollNo);
  assert.equal(verifiedRes.data.data.summary.courseName, bundleA.course.courseTitle);
  assert.equal(verifiedRes.data.data.summary.batchName, bundleA.batch.batch_name);
  assert.equal("storageKey" in verifiedRes.data.data, false);
  assert.equal("tokenHash" in verifiedRes.data.data, false);
  assert.equal("pdfData" in verifiedRes.data.data, false);

  // Corrupt artifact binary -> public verify rejects (INVALID)
  const checksumVerify = buildValidPdf("IDC-1-CORRUPTED");
  await DocumentIssuanceArtifact.updateOne(
    { instituteId: bundleA.institute._id, issuanceId: prep1.data.data.issuance.id },
    { $set: { pdfData: checksumVerify } }
  );
  const corruptRes = await request(
    null,
    `/api/public/document-verification/verify/${encodeURIComponent(rawToken1)}`,
    { includeOrigin: false }
  );
  assert.equal(corruptRes.status, 200);
  assert.equal(corruptRes.data.data.valid, false);
  assert.equal(corruptRes.data.data.state, "INVALID");

  // Missing artifact -> public verify rejects (INVALID)
  await DocumentIssuanceArtifact.deleteOne({
    instituteId: bundleA.institute._id,
    issuanceId: prep1.data.data.issuance.id,
  });
  const missingArtifactRes = await request(
    null,
    `/api/public/document-verification/verify/${encodeURIComponent(rawToken1)}`,
    { includeOrigin: false }
  );
  assert.equal(missingArtifactRes.status, 200);
  assert.equal(missingArtifactRes.data.data.valid, false);
  assert.equal(missingArtifactRes.data.data.state, "INVALID");
});

test("Supports multiple issuances, Superseded QR state, Revocation preserving artifact, Failure revocation, cross-institute isolation, and Legacy QR compatibility", async () => {
  // 1. Legacy QR on same Payment record (issuanceId: null) works identically
  const legacyPaymentQr = await verificationService.issueDocumentVerification({
    instituteId: bundleA.institute._id,
    documentType: "paymentReceipt",
    documentId: bundleA.payment._id,
    documentNumber: bundleA.payment.receipt_no,
    issuedBy: bundleA.admin._id,
  });

  // 2. First issuance QR on same Payment record
  const payPrep1 = await request(
    bundleA.institute,
    "/api/document-issuances/prepare",
    {
      token: tokenA,
      method: "POST",
      body: {
        documentType: "paymentReceipt",
        sourceRecordId: bundleA.payment._id,
      },
    }
  );
  assert.equal(payPrep1.status, 201);
  await uploadPdf(
    bundleA.institute,
    tokenA,
    payPrep1.data.data.issuance.id,
    buildValidPdf("RCPT-1")
  );
  const tokenPay1 = extractTokenFromUrl(
    payPrep1.data.data.verification.verificationUrl
  );

  // 3. Reissue on same Payment record superseding first issuance
  const payPrep2 = await request(
    bundleA.institute,
    "/api/document-issuances/prepare",
    {
      token: tokenA,
      method: "POST",
      body: {
        documentType: "paymentReceipt",
        sourceRecordId: bundleA.payment._id,
        reissueOf: payPrep1.data.data.issuance.id,
        supersedesIssuanceId: payPrep1.data.data.issuance.id,
      },
    }
  );
  assert.equal(payPrep2.status, 201);
  await uploadPdf(
    bundleA.institute,
    tokenA,
    payPrep2.data.data.issuance.id,
    buildValidPdf("RCPT-2")
  );
  const tokenPay2 = extractTokenFromUrl(
    payPrep2.data.data.verification.verificationUrl
  );
  assert.notEqual(tokenPay1, tokenPay2);

  // Old issuance QR reports SUPERSEDED; replacement QR reports VERIFIED; legacy QR still VERIFIED!
  const [resPay1, resPay2, resLegacy] = await Promise.all([
    request(
      null,
      `/api/public/document-verification/verify/${encodeURIComponent(tokenPay1)}`,
      { includeOrigin: false }
    ),
    request(
      null,
      `/api/public/document-verification/verify/${encodeURIComponent(tokenPay2)}`,
      { includeOrigin: false }
    ),
    request(
      null,
      `/api/public/document-verification/verify/${encodeURIComponent(
        legacyPaymentQr.token
      )}`,
      { includeOrigin: false }
    ),
  ]);
  assert.equal(resPay1.data.data.valid, false);
  assert.equal(resPay1.data.data.state, "SUPERSEDED");
  assert.equal(resPay2.data.data.valid, true);
  assert.equal(resPay2.data.data.state, "VERIFIED");
  assert.equal(resLegacy.data.data.valid, true);
  assert.equal(resLegacy.data.data.state, "VERIFIED");

  // 4. Revocation revokes linked verification and preserves private artifact
  const revokeRes = await request(
    bundleA.institute,
    `/api/document-issuances/${payPrep2.data.data.issuance.id}/revoke`,
    {
      token: tokenA,
      method: "POST",
      body: { reason: "Duplicate receipt issued in error." },
    }
  );
  assert.equal(revokeRes.status, 200);
  assert.equal(revokeRes.data.data.status, "Revoked");

  const revokedPublicRes = await request(
    null,
    `/api/public/document-verification/verify/${encodeURIComponent(tokenPay2)}`,
    { includeOrigin: false }
  );
  assert.equal(revokedPublicRes.data.data.valid, false);
  assert.equal(revokedPublicRes.data.data.state, "REVOKED");

  // Private artifact remains intact after revocation
  const artifactCount = await DocumentIssuanceArtifact.countDocuments({
    instituteId: bundleA.institute._id,
    issuanceId: payPrep2.data.data.issuance.id,
  });
  assert.equal(artifactCount, 1);

  // 5. Failed Pending issuance revokes linked QR and rejects verification
  const htPrep = await request(
    bundleA.institute,
    "/api/document-issuances/prepare",
    {
      token: tokenA,
      method: "POST",
      body: {
        documentType: "hallTicket",
        sourceRecordId: bundleA.hallTicket._id,
      },
    }
  );
  assert.equal(htPrep.status, 201);
  const htToken = extractTokenFromUrl(
    htPrep.data.data.verification.verificationUrl
  );

  const failRes = await request(
    bundleA.institute,
    `/api/document-issuances/${htPrep.data.data.issuance.id}/fail`,
    {
      token: tokenA,
      method: "POST",
      body: { failureReason: "Client cancelled export before upload." },
    }
  );
  assert.equal(failRes.status, 200);
  assert.equal(failRes.data.data.status, "Failed");

  const failedVerifyRes = await request(
    null,
    `/api/public/document-verification/verify/${encodeURIComponent(htToken)}`,
    { includeOrigin: false }
  );
  assert.equal(failedVerifyRes.data.data.valid, false);
  assert.equal(failedVerifyRes.data.data.state, "REVOKED");

  // 6. Cross-institute rejection & spoofed instituteId blocked
  const crossPrepare = await request(
    bundleB.institute,
    `/api/document-issuances/prepare?instituteId=${bundleA.institute._id}`,
    {
      token: tokenB,
      method: "POST",
      headers: { "x-institute-id": String(bundleA.institute._id) },
      body: {
        documentType: "admissionForm",
        sourceRecordId: bundleA.admission._id,
        instituteId: bundleA.institute._id,
      },
    }
  );
  assert.equal(crossPrepare.status, 404);

  const crossRevoke = await request(
    bundleB.institute,
    `/api/document-issuances/${payPrep2.data.data.issuance.id}/revoke`,
    {
      token: tokenB,
      method: "POST",
      body: { reason: "Unauthorized attempt" },
    }
  );
  assert.equal(crossRevoke.status, 404);
});
