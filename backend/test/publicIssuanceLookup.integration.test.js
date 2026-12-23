import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_public_issuance_lookup_test_${runId}`;
const mongodbUri =
  process.env.EMS_PUBLIC_ISSUANCE_LOOKUP_TEST_URI ||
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
    /^ems_public_issuance_lookup_test_[a-z0-9_]+$/i.test(dbName),
    "Integration tests require a dedicated ems_public_issuance_lookup_test_* database."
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
let bundleA;
let bundleB;
let tokenA;
let issuedA;
let issuedB;
let supersededCertIssuanceNumber;
let revokedReceiptIssuanceNumber;
let certQrToken;

const httpRequest = (
  institute,
  route,
  { token, method = "GET", body, headers = {} } = {}
) =>
  new Promise((resolve, reject) => {
    const reqHeaders = { ...headers };
    if (institute?.domain) {
      reqHeaders.host = institute.domain;
    }
    if (token) {
      reqHeaders.authorization = `Bearer ${token}`;
    }

    let payload;
    if (body !== undefined) {
      payload = JSON.stringify(body);
      reqHeaders["content-type"] = "application/json";
      reqHeaders["content-length"] = Buffer.byteLength(payload);
    }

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

const uploadArtifact = (institute, token, issuanceId, pdfBuffer) =>
  new Promise((resolve, reject) => {
    const boundary = `----EMSTestBoundary${crypto.randomBytes(8).toString("hex")}`;
    const filename = `issued-${issuanceId}.pdf`;
    const prefix = Buffer.from(
      `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="pdf"; filename="${filename}"\r\n` +
        `Content-Type: application/pdf\r\n\r\n`,
      "utf8"
    );
    const suffix = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");
    const body = Buffer.concat([prefix, pdfBuffer, suffix]);

    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: server.address().port,
        path: `/api/document-issuances/${issuanceId}/artifact`,
        method: "POST",
        headers: {
          host: institute.domain,
          authorization: `Bearer ${token}`,
          origin: `http://${institute.domain}`,
          "content-type": `multipart/form-data; boundary=${boundary}`,
          "content-length": body.length,
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let data = text;
          try {
            data = JSON.parse(text);
          } catch {
            data = text;
          }
          resolve({ status: res.statusCode, data });
        });
      }
    );

    req.on("error", reject);
    req.write(body);
    req.end();
  });

const prepareAndIssue = async (bundle, token, documentType, sourceRecordId, label, extraBody = {}) => {
  const prep = await httpRequest(
    bundle.institute,
    "/api/document-issuances/prepare",
    {
      token,
      method: "POST",
      headers: { origin: `http://${bundle.institute.domain}` },
      body: { documentType, sourceRecordId, ...extraBody },
    }
  );
  assert.equal(prep.status, 201, `prepare ${documentType} failed: ${JSON.stringify(prep.data)}`);

  const issuanceId = prep.data.data.issuance.id;
  const issuanceNumber = prep.data.data.issuance.issuanceNumber;
  const verificationUrl = prep.data.data.verification.verificationUrl;

  const upload = await uploadArtifact(
    bundle.institute,
    token,
    issuanceId,
    buildValidPdf(`${label}-${issuanceNumber}`)
  );
  assert.equal(upload.status, 200, `upload ${documentType} failed: ${JSON.stringify(upload.data)}`);

  return {
    id: issuanceId,
    issuanceNumber,
    token: extractTokenFromUrl(verificationUrl),
  };
};

const createTenantBundle = async (key) => {
  const institute = await Institute.create({
    name: `Issuance Lookup Inst ${key.toUpperCase()} ${runId}`,
    slug: `iss-lookup-${key}-${domainRunId}`,
    contactEmail: `${key}-${runId}@test.invalid`,
    databaseName: `iss-lookup-${key}-${runId}`,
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
    instituteName: `Lookup Academy ${key.toUpperCase()}`,
    designation: "Affiliated Institute",
    address: `Road ${key.toUpperCase()}`,
    city: "Pune",
    country: "India",
    logoUrl: `/uploads/logos/lookup-${key}.png`,
  });

  const admin = await User.create({
    name: `Admin ${key.toUpperCase()}`,
    email: `admin-${key}-${runId}@test.invalid`,
    password: "LookupTestPass!234",
    role: "admin",
    status: "active",
    instituteId: institute._id,
  });

  const student = await Student.create({
    rollNo: `ROLL-${key.toUpperCase()}-0936`,
    firstName: `Sana${key.toUpperCase()}`,
    surname: "Verma",
    fatherName: `Raj${key.toUpperCase()}`,
    mobile: key === "a" ? "9810000001" : "9820000002",
    email: `sana-${key}-${runId}@test.invalid`,
    status: "active",
    instituteId: institute._id,
  });

  const course = await Course.create({
    courseTitle: `Full Stack ${key.toUpperCase()}`,
    courseType: "Offline",
    duration: 6,
    durationUnit: "Months",
    mrp: 15000,
    price: 12000,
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
    course_fee: 12000,
    final_amount: 12000,
    paid_amount: 12000,
    admission_date: new Date("2026-04-05T00:00:00.000Z"),
    status: "Active",
    instituteId: institute._id,
  });

  const payment = await Payment.create({
    student_id: student._id,
    admission_id: admission._id,
    amount: 12000,
    payment_date: new Date("2026-04-06T00:00:00.000Z"),
    payment_mode: "UPI",
    receipt_no: `RCP-${key.toUpperCase()}-${runId.slice(-4)}`,
    status: "Verified",
    instituteId: institute._id,
  });

  const revokedPayment = await Payment.create({
    student_id: student._id,
    admission_id: admission._id,
    amount: 500,
    payment_date: new Date("2026-04-07T00:00:00.000Z"),
    payment_mode: "Cash",
    receipt_no: `RCP-REV-${key.toUpperCase()}-${runId.slice(-4)}`,
    status: "Verified",
    instituteId: institute._id,
  });

  const subject = await Subject.create({
    subjectName: `Sub ${key.toUpperCase()}`,
    subjectCode: `SUB-${key.toUpperCase()}-${runId.slice(-4)}`,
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
    obtainedMarks: 88,
    percentage: 88,
    grade: "A",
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
    obtainedMarksSnapshot: 88,
    percentageSnapshot: 88,
    gradeSnapshot: "A",
    passStatusSnapshot: "Pass",
    generationState: "Generated",
    status: "Generated",
    certificateUrl: `/uploads/certificates/cert-${key}-${runId}.pdf`,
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
    revokedPayment,
    hallTicket,
    certificate,
  };
};

const loginAdmin = async (bundle) => {
  const res = await httpRequest(bundle.institute, "/api/auth/login", {
    method: "POST",
    headers: { origin: `http://${bundle.institute.domain}` },
    body: {
      email: bundle.admin.email,
      password: "LookupTestPass!234",
      role: "admin",
    },
  });
  assert.equal(res.status, 200);
  return res.data.data.accessToken;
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
  Subject = (await import("../src/models/Subject.js")).default;
  Exam = (await import("../src/models/Exam.js")).default;
  ExamResult = (await import("../src/models/ExamResult.js")).default;
  StudentAdmission = (await import("../src/models/StudentAdmission.js")).default;
  Payment = (await import("../src/models/Payment.js")).default;
  HallTicket = (await import("../src/models/HallTicket.js")).default;
  Certificate = (await import("../src/models/Certificate.js")).default;
  DocumentIssuance = (await import("../src/models/DocumentIssuance.js")).default;
  await DocumentIssuance.syncIndexes();
  DocumentIssuanceArtifact = (await import("../src/models/DocumentIssuanceArtifact.js")).default;
  await DocumentIssuanceArtifact.syncIndexes();
  DocumentVerification = (await import("../src/models/DocumentVerification.js")).default;
  await DocumentVerification.syncIndexes();

  const app = (await import("../src/app.js")).default;
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

  bundleA = await createTenantBundle("a");
  bundleB = await createTenantBundle("b");
  tokenA = await loginAdmin(bundleA);
  const tokenB = await loginAdmin(bundleB);

  // Issue first certificate, then reissue so first becomes Superseded.
  const firstCert = await prepareAndIssue(bundleA, tokenA, "certificate", bundleA.certificate._id, "CERT-A1");
  supersededCertIssuanceNumber = firstCert.issuanceNumber;
  const latestCert = await prepareAndIssue(bundleA, tokenA, "certificate", bundleA.certificate._id, "CERT-A2", {
    reissueOf: firstCert.id,
    supersedesIssuanceId: firstCert.id,
  });
  certQrToken = latestCert.token;

  const studentIdCard = await prepareAndIssue(bundleA, tokenA, "studentIdCard", bundleA.admission._id, "IDC-A");
  const paymentReceipt = await prepareAndIssue(bundleA, tokenA, "paymentReceipt", bundleA.payment._id, "RCPT-A");
  const admissionForm = await prepareAndIssue(bundleA, tokenA, "admissionForm", bundleA.admission._id, "ADM-A");
  const hallTicket = await prepareAndIssue(bundleA, tokenA, "hallTicket", bundleA.hallTicket._id, "HT-A");

  // Issue and revoke a receipt for revoked-state verification.
  const revokedReceipt = await prepareAndIssue(bundleA, tokenA, "paymentReceipt", bundleA.revokedPayment._id, "RCPT-REV-A");
  revokedReceiptIssuanceNumber = revokedReceipt.issuanceNumber;
  const revokeRes = await httpRequest(
    bundleA.institute,
    `/api/document-issuances/${revokedReceipt.id}/revoke`,
    {
      token: tokenA,
      method: "POST",
      headers: { origin: `http://${bundleA.institute.domain}` },
      body: { reason: "Issued in error during test." },
    }
  );
  assert.equal(revokeRes.status, 200);

  issuedA = {
    certificate: latestCert,
    studentIdCard,
    paymentReceipt,
    admissionForm,
    hallTicket,
  };

  issuedB = {
    studentIdCard: await prepareAndIssue(bundleB, tokenB, "studentIdCard", bundleB.admission._id, "IDC-B"),
  };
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

test("public issuance lookup enforces exact rules across all 5 types, blocks fallbacks, isolates tenants, and preserves QR", async () => {
  // 1. Certificate by Roll Number succeeds.
  const certByRoll = await httpRequest(
    bundleA.institute,
    "/api/public/document-verification/lookup/certificates-by-roll-number",
    { method: "POST", body: { rollNumber: bundleA.student.rollNo } }
  );
  assert.equal(certByRoll.status, 200);
  assert.equal(certByRoll.data.data.state, "RESULTS_FOUND");
  assert.equal(certByRoll.data.data.certificates[0].issuanceNumber, issuedA.certificate.issuanceNumber);

  // 2-6. All 5 document types succeed by exact Issuance Number.
  for (const [documentType, issued] of Object.entries(issuedA)) {
    const res = await httpRequest(
      bundleA.institute,
      "/api/public/document-verification/lookup/by-issuance-number",
      {
        method: "POST",
        body: { documentType, issuanceNumber: issued.issuanceNumber },
      }
    );
    assert.equal(res.status, 200, `${documentType} status`);
    assert.equal(res.data.data.valid, true, `${documentType} valid`);
    assert.equal(res.data.data.state, "VERIFIED", `${documentType} state`);
    assert.equal(res.data.data.documentType, documentType);
    assert.equal(res.data.data.issuanceNumber, issued.issuanceNumber);
  }

  // 7-10. Non-certificate types reject Student Roll Number (return NOT_FOUND).
  for (const documentType of ["studentIdCard", "paymentReceipt", "admissionForm", "hallTicket"]) {
    const res = await httpRequest(
      bundleA.institute,
      "/api/public/document-verification/lookup/by-issuance-number",
      {
        method: "POST",
        body: { documentType, issuanceNumber: bundleA.student.rollNo },
      }
    );
    assert.equal(res.status, 200);
    assert.equal(res.data.data.valid, false);
    assert.equal(res.data.data.state, "NOT_FOUND");
  }

  // 11. Document Number without matching issuanceNumber returns NOT_FOUND.
  const certDocNoRes = await httpRequest(
    bundleA.institute,
    "/api/public/document-verification/lookup/by-issuance-number",
    {
      method: "POST",
      body: { documentType: "certificate", issuanceNumber: bundleA.certificate.certificateNo },
    }
  );
  assert.equal(certDocNoRes.status, 200);
  assert.equal(certDocNoRes.data.data.valid, false);
  assert.equal(certDocNoRes.data.data.state, "NOT_FOUND");

  const receiptDocNoRes = await httpRequest(
    bundleA.institute,
    "/api/public/document-verification/lookup/by-issuance-number",
    {
      method: "POST",
      body: { documentType: "paymentReceipt", issuanceNumber: bundleA.payment.receipt_no },
    }
  );
  assert.equal(receiptDocNoRes.status, 200);
  assert.equal(receiptDocNoRes.data.data.valid, false);
  assert.equal(receiptDocNoRes.data.data.state, "NOT_FOUND");

  // 12. Mismatched documentType + issuanceNumber cannot verify another document.
  const wrongTypeRes = await httpRequest(
    bundleA.institute,
    "/api/public/document-verification/lookup/by-issuance-number",
    {
      method: "POST",
      body: { documentType: "studentIdCard", issuanceNumber: issuedA.certificate.issuanceNumber },
    }
  );
  assert.equal(wrongTypeRes.status, 200);
  assert.equal(wrongTypeRes.data.data.valid, false);
  assert.equal(wrongTypeRes.data.data.state, "NOT_FOUND");

  // 13. Missing issuanceNumber (even when obsolete documentNumber is sent) returns 400.
  const missingRes = await httpRequest(
    bundleA.institute,
    "/api/public/document-verification/lookup/by-issuance-number",
    {
      method: "POST",
      body: { documentType: "studentIdCard", documentNumber: issuedA.studentIdCard.issuanceNumber },
    }
  );
  assert.equal(missingRes.status, 400);
  assert.equal(missingRes.data.success, false);

  // 14a. Tenant isolation (unique issuance): Institute B cannot access Institute A's payment receipt
  // even with spoofed instituteId query/body, x-institute-id header, and Origin header.
  const crossTenantUniqueRes = await httpRequest(
    bundleB.institute,
    `/api/public/document-verification/lookup/by-issuance-number?instituteId=${bundleA.institute._id}`,
    {
      method: "POST",
      headers: {
        "x-institute-id": String(bundleA.institute._id),
        origin: `http://${bundleA.institute.domain}`,
      },
      body: {
        documentType: "paymentReceipt",
        issuanceNumber: issuedA.paymentReceipt.issuanceNumber,
        instituteId: bundleA.institute._id,
      },
    }
  );
  assert.equal(crossTenantUniqueRes.status, 200);
  assert.equal(crossTenantUniqueRes.data.data.valid, false);
  assert.equal(crossTenantUniqueRes.data.data.state, "NOT_FOUND");

  // 14b. Tenant isolation (colliding per-institute issuance number): Institute B receives ONLY its own record.
  assert.equal(issuedB.studentIdCard.issuanceNumber, issuedA.studentIdCard.issuanceNumber);
  const crossTenantCollidingRes = await httpRequest(
    bundleB.institute,
    `/api/public/document-verification/lookup/by-issuance-number?instituteId=${bundleA.institute._id}`,
    {
      method: "POST",
      headers: {
        "x-institute-id": String(bundleA.institute._id),
        origin: `http://${bundleA.institute.domain}`,
      },
      body: {
        documentType: "studentIdCard",
        issuanceNumber: issuedA.studentIdCard.issuanceNumber,
        instituteId: bundleA.institute._id,
      },
    }
  );
  assert.equal(crossTenantCollidingRes.status, 200);
  assert.equal(crossTenantCollidingRes.data.data.valid, true);
  assert.equal(crossTenantCollidingRes.data.data.institute.name, "Lookup Academy B");
  assert.equal(crossTenantCollidingRes.data.data.summary.rollNo, bundleB.student.rollNo);

  // 15. Superseded and Revoked issuance states remain correct.
  const supersededRes = await httpRequest(
    bundleA.institute,
    "/api/public/document-verification/lookup/by-issuance-number",
    {
      method: "POST",
      body: { documentType: "certificate", issuanceNumber: supersededCertIssuanceNumber },
    }
  );
  assert.equal(supersededRes.status, 200);
  assert.equal(supersededRes.data.data.valid, false);
  assert.equal(supersededRes.data.data.state, "SUPERSEDED");

  const revokedRes = await httpRequest(
    bundleA.institute,
    "/api/public/document-verification/lookup/by-issuance-number",
    {
      method: "POST",
      body: { documentType: "paymentReceipt", issuanceNumber: revokedReceiptIssuanceNumber },
    }
  );
  assert.equal(revokedRes.status, 200);
  assert.equal(revokedRes.data.data.valid, false);
  assert.equal(revokedRes.data.data.state, "REVOKED");

  // Old /lookup/by-document-number route is removed (returns 404).
  const oldRouteRes = await httpRequest(
    bundleA.institute,
    "/api/public/document-verification/lookup/by-document-number",
    {
      method: "POST",
      body: {
        documentType: "studentIdCard",
        documentNumber: bundleA.student.rollNo,
      },
    }
  );
  assert.equal(oldRouteRes.status, 404);

  // 16. Existing QR verification continues working.
  const qrRes = await httpRequest(
    null,
    `/api/public/document-verification/verify/${encodeURIComponent(certQrToken)}`
  );
  assert.equal(qrRes.status, 200);
  assert.equal(qrRes.data.data.valid, true);
  assert.equal(qrRes.data.data.state, "VERIFIED");
  assert.equal(qrRes.data.data.issuanceNumber, issuedA.certificate.issuanceNumber);
});
