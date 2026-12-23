import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_issuance_reusable_test_${runId}`;
const mongodbUri =
  process.env.EMS_ISSUANCE_REUSABLE_TEST_URI ||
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
    /^ems_issuance_reusable_test_[a-z0-9_]+$/i.test(dbName),
    "Integration tests require a dedicated ems_issuance_reusable_test_* database."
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

const buildValidPdf = (label = "REUSABLE-OFFICIAL") =>
  Buffer.from(
    `%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj\n% ${label}\nstartxref\n0\n%%EOF\n`,
    "latin1"
  );

const buildDefaultDesignLayout = (label = "Template Header") => ({
  backgroundColor: "#ffffff",
  fabric: {
    version: "6.7.1",
    objects: [
      {
        type: "i-text",
        left: 36,
        top: 36,
        fontSize: 20,
        fontFamily: "Arial",
        text: label,
      },
      {
        type: "i-text",
        left: 36,
        top: 84,
        fontSize: 16,
        fontFamily: "Arial",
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
});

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
let CertificateDesign;
let DocumentDesign;
let DocumentIssuance;
let DocumentIssuanceArtifact;
let DocumentVerification;
let issuanceService;
let bundleA;
let bundleB;
let tokenA;
let tokenA2;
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
          const buffer = Buffer.concat(chunks);
          const contentType = res.headers["content-type"] || "";
          let data;
          if (contentType.includes("application/json")) {
            try {
              data = JSON.parse(buffer.toString("utf8"));
            } catch {
              data = buffer.toString("utf8");
            }
          } else if (contentType.includes("application/pdf")) {
            data = buffer;
          } else {
            data = buffer.toString("utf8");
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
    `official-${issuanceId}.pdf`
  );
  return request(institute, `/api/document-issuances/${issuanceId}/artifact`, {
    token,
    method: "POST",
    body: form,
  });
};

const createActiveDefaultDesigns = async (instituteId, labelSuffix) => {
  const docs = {};
  for (const docType of [
    "paymentReceipt",
    "admissionForm",
    "studentIdCard",
    "hallTicket",
  ]) {
    docs[docType] = await DocumentDesign.create({
      instituteId,
      documentType: docType,
      name: `Official ${docType} ${labelSuffix}`,
      orientation: docType === "studentIdCard" ? "landscape" : "portrait",
      canvas:
        docType === "studentIdCard"
          ? { width: 1011, height: 638 }
          : { width: 794, height: 1123 },
      status: "Active",
      isDefault: true,
      version: 1,
      layout: buildDefaultDesignLayout(`${docType} ${labelSuffix}`),
    });
  }
  return docs;
};

const createTenantBundle = async (key) => {
  const institute = await Institute.create({
    name: `Reusable Institute ${key.toUpperCase()} ${runId}`,
    slug: `reusable-${key}-${domainRunId}`,
    contactEmail: `${key}-${runId}@test.invalid`,
    databaseName: `reusable-${key}-${runId}`,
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
    instituteName: `Reusable Academy ${key.toUpperCase()}`,
    address: `Street ${key.toUpperCase()}`,
    city: "Pune",
    country: "India",
    logoUrl: `/uploads/logos/reusable-${key}.png`,
  });

  const admin = await User.create({
    name: `Admin ${key.toUpperCase()} 1`,
    email: `admin-${key}-1-${runId}@test.invalid`,
    password: "ReusablePass!234",
    role: "admin",
    status: "active",
    instituteId: institute._id,
  });

  const admin2 = await User.create({
    name: `Admin ${key.toUpperCase()} 2`,
    email: `admin-${key}-2-${runId}@test.invalid`,
    password: "ReusablePass!234",
    role: "admin",
    status: "active",
    instituteId: institute._id,
  });

  const student = await Student.create({
    rollNo: `REU-${key.toUpperCase()}-101`,
    firstName: `Kiran${key.toUpperCase()}`,
    surname: "Patil",
    fatherName: `Suresh${key.toUpperCase()}`,
    mobile: key === "a" ? "9810000001" : "9820000002",
    email: `kiran-${key}-${runId}@test.invalid`,
    status: "active",
    instituteId: institute._id,
  });

  const course = await Course.create({
    courseTitle: `Data Engineering ${key.toUpperCase()}`,
    courseType: "Offline",
    duration: 6,
    durationUnit: "Months",
    mrp: 20000,
    price: 18000,
    status: "Published",
    instituteId: institute._id,
  });

  const batch = await Batch.create({
    course_id: course._id,
    batch_name: `Batch ${key.toUpperCase()}`,
    max_seats: 30,
    available_seats: 25,
    status: "Ongoing",
    instituteId: institute._id,
  });

  const admission = await StudentAdmission.create({
    student_id: student._id,
    course_id: course._id,
    batch_id: batch._id,
    course_fee: 18000,
    final_amount: 18000,
    paid_amount: 9000,
    admission_date: new Date("2026-05-01T00:00:00.000Z"),
    status: "Active",
    instituteId: institute._id,
  });

  const admission2 = await StudentAdmission.create({
    student_id: student._id,
    course_id: course._id,
    batch_id: batch._id,
    course_fee: 18000,
    final_amount: 18000,
    paid_amount: 18000,
    admission_date: new Date("2026-05-02T00:00:00.000Z"),
    status: "Active",
    instituteId: institute._id,
  });

  const payment = await Payment.create({
    student_id: student._id,
    admission_id: admission._id,
    amount: 9000,
    payment_date: new Date("2026-05-03T00:00:00.000Z"),
    payment_mode: "UPI",
    receipt_no: `RCPT-${key.toUpperCase()}-1-${runId.slice(-4)}`,
    notes: "First verified payment",
    status: "Verified",
    instituteId: institute._id,
  });

  const payment2 = await Payment.create({
    student_id: student._id,
    admission_id: admission._id,
    amount: 9000,
    payment_date: new Date("2026-05-04T00:00:00.000Z"),
    payment_mode: "Card",
    receipt_no: `RCPT-${key.toUpperCase()}-2-${runId.slice(-4)}`,
    notes: "Second verified payment",
    status: "Verified",
    instituteId: institute._id,
  });

  const subject = await Subject.create({
    subjectName: `Sub ${key.toUpperCase()}`,
    subjectCode: `RSUB-${key.toUpperCase()}-${runId.slice(-4)}`,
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
    examDate: new Date("2026-09-10T00:00:00.000Z"),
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
    instituteId: institute._id,
  });

  const designs = await createActiveDefaultDesigns(
    institute._id,
    key.toUpperCase()
  );

  return {
    institute,
    admin,
    admin2,
    student,
    course,
    batch,
    admission,
    admission2,
    payment,
    payment2,
    hallTicket,
    certificate,
    designs,
  };
};

const loginAdmin = async (institute, email) => {
  const res = await request(institute, "/api/auth/login", {
    method: "POST",
    body: {
      email,
      password: "ReusablePass!234",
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
  CertificateDesign = (await import("../src/models/CertificateDesign.js")).default;
  DocumentDesign = (await import("../src/models/DocumentDesign.js")).default;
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

  issuanceService = await import("../src/services/documentIssuance.service.js");

  const app = (await import("../src/app.js")).default;
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  bundleA = await createTenantBundle("a");
  bundleB = await createTenantBundle("b");
  tokenA = await loginAdmin(bundleA.institute, bundleA.admin.email);
  tokenA2 = await loginAdmin(bundleA.institute, bundleA.admin2.email);
  tokenB = await loginAdmin(bundleB.institute, bundleB.admin.email);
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

test("1-4 & 16. Automatically reuses Issued+Stored PDF across admins when fingerprint matches; separates types, sources, changed data/designs, and preserves history/verification", async () => {
  const prep1 = await request(bundleA.institute, "/api/document-issuances/prepare", {
    token: tokenA,
    method: "POST",
    body: {
      documentType: "paymentReceipt",
      sourceRecordId: bundleA.payment._id,
      designSnapshot: {
        documentDesignId: bundleA.designs.paymentReceipt._id,
        rendererVersion: "5.7.11",
      },
    },
  });
  assert.equal(prep1.status, 201);
  assert.equal(prep1.data.data.reusedExisting, false);
  assert.equal(prep1.data.data.inProgress, false);
  assert.equal(prep1.data.data.issuance.fingerprintVersion, 1);
  assert.match(prep1.data.data.issuance.contentFingerprint, /^[a-f0-9]{64}$/);
  assert.equal("contentReservationKey" in prep1.data.data.issuance, false);
  assert.equal("storageKey" in prep1.data.data.issuance.artifact, false);

  const issuanceId1 = prep1.data.data.issuance.id;
  const upload1 = await uploadPdf(
    bundleA.institute,
    tokenA,
    issuanceId1,
    buildValidPdf("PAY-STORED-1")
  );
  assert.equal(upload1.status, 200);
  assert.equal(upload1.data.data.status, "Issued");

  // Failed download retry / different admin calling with new key reuses existing Issued PDF
  const prepReuse = await request(
    bundleA.institute,
    "/api/document-issuances/prepare",
    {
      token: tokenA2,
      method: "POST",
      body: {
        documentType: "paymentReceipt",
        sourceRecordId: bundleA.payment._id,
        idempotencyKey: `different-admin-session-${runId}`,
      },
    }
  );
  assert.equal(prepReuse.status, 200);
  assert.equal(prepReuse.data.data.reusedExisting, true);
  assert.equal(prepReuse.data.data.inProgress, false);
  assert.equal(prepReuse.data.data.reuseReason, "content_fingerprint_match");
  assert.equal(prepReuse.data.data.issuance.id, issuanceId1);
  assert.equal(
    prepReuse.data.data.issuance.issuanceNumber,
    prep1.data.data.issuance.issuanceNumber
  );
  assert.equal(
    prepReuse.data.data.verification.verificationUrl,
    prep1.data.data.verification.verificationUrl
  );
  assert.equal("contentReservationKey" in prepReuse.data.data.issuance, false);
  assert.equal("storageKey" in prepReuse.data.data.issuance.artifact, false);

  // Confirm stored PDF still streams and public QR verifies cleanly
  const pdfStream = await request(
    bundleA.institute,
    `/api/document-issuances/${issuanceId1}/pdf`,
    { token: tokenA2 }
  );
  assert.equal(pdfStream.status, 200);
  assert.equal(pdfStream.data.subarray(0, 5).toString("ascii"), "%PDF-");

  const token = extractTokenFromUrl(prepReuse.data.data.verification.verificationUrl);
  const publicVerify = await request(
    null,
    `/api/public/document-verification/verify/${encodeURIComponent(token)}`,
    { includeOrigin: false }
  );
  assert.equal(publicVerify.status, 200);
  assert.equal(publicVerify.data.data.valid, true);
  assert.equal(publicVerify.data.data.state, "VERIFIED");

  // 4. Different sourceRecordId (payment2) does NOT reuse payment1
  const prepOtherSource = await request(
    bundleA.institute,
    "/api/document-issuances/prepare",
    {
      token: tokenA,
      method: "POST",
      body: {
        documentType: "paymentReceipt",
        sourceRecordId: bundleA.payment2._id,
      },
    }
  );
  assert.equal(prepOtherSource.status, 201);
  assert.equal(prepOtherSource.data.data.reusedExisting, false);
  assert.notEqual(prepOtherSource.data.data.issuance.id, issuanceId1);

  // 2a. Changing renderable source data changes fingerprint -> creates new Pending -> Issued
  await Payment.updateOne(
    { _id: bundleA.payment._id, instituteId: bundleA.institute._id },
    { $set: { notes: "Updated payment remark after audit" } }
  );
  const prepSourceChanged = await request(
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
  assert.equal(prepSourceChanged.status, 201);
  assert.equal(prepSourceChanged.data.data.reusedExisting, false);
  assert.notEqual(prepSourceChanged.data.data.issuance.id, issuanceId1);
  assert.notEqual(
    prepSourceChanged.data.data.issuance.contentFingerprint,
    prep1.data.data.issuance.contentFingerprint
  );
  await uploadPdf(
    bundleA.institute,
    tokenA,
    prepSourceChanged.data.data.issuance.id,
    buildValidPdf("PAY-STORED-2")
  );

  // 2b. Changing saved DocumentDesign layout & version changes fingerprint -> creates new Pending
  await DocumentDesign.updateOne(
    { _id: bundleA.designs.paymentReceipt._id, instituteId: bundleA.institute._id },
    {
      $set: { layout: buildDefaultDesignLayout("Updated Template v2") },
      $inc: { version: 1 },
    }
  );
  const prepDesignChanged = await request(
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
  assert.equal(prepDesignChanged.status, 201);
  assert.notEqual(
    prepDesignChanged.data.data.issuance.designContentHash,
    prepSourceChanged.data.data.issuance.designContentHash
  );

  // 3. Different document types sharing same StudentAdmission (admissionForm vs studentIdCard) do NOT reuse
  const admFormPrep = await request(
    bundleA.institute,
    "/api/document-issuances/prepare",
    {
      token: tokenA,
      method: "POST",
      body: {
        documentType: "admissionForm",
        sourceRecordId: bundleA.admission._id,
      },
    }
  );
  assert.equal(admFormPrep.status, 201);
  await uploadPdf(
    bundleA.institute,
    tokenA,
    admFormPrep.data.data.issuance.id,
    buildValidPdf("ADM-FORM-1")
  );

  const idCardPrep = await request(
    bundleA.institute,
    "/api/document-issuances/prepare",
    {
      token: tokenA,
      method: "POST",
      body: {
        documentType: "studentIdCard",
        sourceRecordId: bundleA.admission._id,
      },
    }
  );
  assert.equal(idCardPrep.status, 201);
  assert.equal(idCardPrep.data.data.reusedExisting, false);
  assert.notEqual(idCardPrep.data.data.issuance.id, admFormPrep.data.data.issuance.id);

  // History preserves all historical records cleanly
  const historyRes = await request(
    bundleA.institute,
    `/api/document-issuances?documentType=paymentReceipt&sourceRecordId=${bundleA.payment._id}`,
    { token: tokenA }
  );
  assert.equal(historyRes.status, 200);
  assert.equal(historyRes.data.data.issuances.length, 3);
});

test("5. Enforces strict tenant isolation on reusable lookup, design selection, spoofed instituteId, and spoofed fingerprint", async () => {
  const prepA = await request(bundleA.institute, "/api/document-issuances/prepare", {
    token: tokenA,
    method: "POST",
    body: {
      documentType: "studentIdCard",
      sourceRecordId: bundleA.admission2._id,
    },
  });
  assert.equal(prepA.status, 201);
  await uploadPdf(
    bundleA.institute,
    tokenA,
    prepA.data.data.issuance.id,
    buildValidPdf("IDC-TENANT-A")
  );

  // Tenant B cannot lookup Tenant A's reusable issuance directly
  const foreignReusable = await issuanceService.findReusableIssuedDocument({
    instituteId: bundleB.institute._id,
    documentType: "studentIdCard",
    sourceRecordId: bundleA.admission2._id,
    fingerprintVersion: 1,
    contentFingerprint: prepA.data.data.issuance.contentFingerprint,
  });
  assert.equal(foreignReusable.reusable, false);
  assert.equal(foreignReusable.issuance, null);

  // Tenant B HTTP prepare targeting Tenant A record with spoofed instituteId fails 404
  const crossPrepare = await request(
    bundleB.institute,
    `/api/document-issuances/prepare?instituteId=${bundleA.institute._id}`,
    {
      token: tokenB,
      method: "POST",
      headers: { "x-institute-id": String(bundleA.institute._id) },
      body: {
        documentType: "studentIdCard",
        sourceRecordId: bundleA.admission2._id,
        instituteId: bundleA.institute._id,
        contentFingerprint: prepA.data.data.issuance.contentFingerprint,
      },
    }
  );
  assert.equal(crossPrepare.status, 404);

  // Tenant B using Tenant A's designId for Tenant B's source fails cleanly
  const foreignDesignPrep = await request(
    bundleB.institute,
    "/api/document-issuances/prepare",
    {
      token: tokenB,
      method: "POST",
      body: {
        documentType: "studentIdCard",
        sourceRecordId: bundleB.admission._id,
        designSnapshot: {
          documentDesignId: bundleA.designs.studentIdCard._id,
        },
      },
    }
  );
  assert.equal(foreignDesignPrep.status, 409);

  // Client-supplied fake contentFingerprint does not suppress real server hash calculation
  const prepBSpoofFp = await request(
    bundleB.institute,
    "/api/document-issuances/prepare",
    {
      token: tokenB,
      method: "POST",
      body: {
        documentType: "studentIdCard",
        sourceRecordId: bundleB.admission._id,
        contentFingerprint: "f".repeat(64),
      },
    }
  );
  assert.equal(prepBSpoofFp.status, 201);
  assert.notEqual(prepBSpoofFp.data.data.issuance.contentFingerprint, "f".repeat(64));
});

test("6-10. Non-Issued states (Pending, Failed, Revoked, Superseded, Deleted/Missing artifact) are never reused and never permanently block new issuances", async () => {
  // 6 & 7. Pending is not reusable, returns inProgress=true; Failed releases lock cleanly
  const hallPrep1 = await request(
    bundleA.institute,
    "/api/document-issuances/prepare",
    {
      token: tokenA,
      method: "POST",
      body: {
        documentType: "hallTicket",
        sourceRecordId: bundleA.hallTicket._id,
        idempotencyKey: `ht-idem-${runId}`,
      },
    }
  );
  assert.equal(hallPrep1.status, 201);
  const pendingId = hallPrep1.data.data.issuance.id;

  // Concurrent request without same idempotencyKey sees active Pending reservation (202 inProgress, NOT reusedExisting!)
  const concurrentWhilePending = await request(
    bundleA.institute,
    "/api/document-issuances/prepare",
    {
      token: tokenA2,
      method: "POST",
      body: {
        documentType: "hallTicket",
        sourceRecordId: bundleA.hallTicket._id,
      },
    }
  );
  assert.equal(concurrentWhilePending.status, 202);
  assert.equal(concurrentWhilePending.data.data.inProgress, true);
  assert.equal(concurrentWhilePending.data.data.reusedExisting, false);
  assert.equal(concurrentWhilePending.data.data.verification, null);
  assert.equal(concurrentWhilePending.data.data.issuance.id, pendingId);

  // Direct reusable lookup rejects Pending
  const pendingReusable = await issuanceService.findReusableIssuedDocument({
    instituteId: bundleA.institute._id,
    documentType: "hallTicket",
    sourceRecordId: bundleA.hallTicket._id,
    fingerprintVersion: 1,
    contentFingerprint: hallPrep1.data.data.issuance.contentFingerprint,
  });
  assert.equal(pendingReusable.reusable, false);

  // 13. Same idempotencyKey replay still works while Pending
  const idemReplayPending = await request(
    bundleA.institute,
    "/api/document-issuances/prepare",
    {
      token: tokenA,
      method: "POST",
      body: {
        documentType: "hallTicket",
        sourceRecordId: bundleA.hallTicket._id,
        idempotencyKey: `ht-idem-${runId}`,
      },
    }
  );
  assert.equal(idemReplayPending.status, 200);
  assert.equal(idemReplayPending.data.data.idempotentReplay, true);
  assert.equal(idemReplayPending.data.data.inProgress, true);
  assert.equal(idemReplayPending.data.data.issuance.id, pendingId);

  // Mark Failed -> not reusable & releases lock so retry works immediately
  const failRes = await request(
    bundleA.institute,
    `/api/document-issuances/${pendingId}/fail`,
    {
      token: tokenA,
      method: "POST",
      body: { failureReason: "Simulated upload abort" },
    }
  );
  assert.equal(failRes.status, 200);

  const hallPrep2 = await request(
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
  assert.equal(hallPrep2.status, 201);
  assert.notEqual(hallPrep2.data.data.issuance.id, pendingId);
  await uploadPdf(
    bundleA.institute,
    tokenA,
    hallPrep2.data.data.issuance.id,
    buildValidPdf("HT-ISSUED-2")
  );

  // 9 & 14. Explicit supersedeIssuance & reissueOf work even with identical content!
  const hallPrep3 = await request(
    bundleA.institute,
    "/api/document-issuances/prepare",
    {
      token: tokenA,
      method: "POST",
      body: {
        documentType: "hallTicket",
        sourceRecordId: bundleA.hallTicket._id,
        reissueOf: hallPrep2.data.data.issuance.id,
        supersedesIssuanceId: hallPrep2.data.data.issuance.id,
      },
    }
  );
  assert.equal(hallPrep3.status, 201);
  assert.equal(hallPrep3.data.data.reusedExisting, false);
  await uploadPdf(
    bundleA.institute,
    tokenA,
    hallPrep3.data.data.issuance.id,
    buildValidPdf("HT-SUPERSEDING-3")
  );

  // hallPrep2 is now Superseded and cannot be reused; hallPrep3 IS reused
  const hall2Check = await issuanceService.getIssuanceById({
    instituteId: bundleA.institute._id,
    issuanceId: hallPrep2.data.data.issuance.id,
  });
  assert.equal(hall2Check.status, "Superseded");

  const reuseAfterSupersede = await request(
    bundleA.institute,
    "/api/document-issuances/prepare",
    {
      token: tokenA2,
      method: "POST",
      body: {
        documentType: "hallTicket",
        sourceRecordId: bundleA.hallTicket._id,
      },
    }
  );
  assert.equal(reuseAfterSupersede.status, 200);
  assert.equal(reuseAfterSupersede.data.data.reusedExisting, true);
  assert.equal(
    reuseAfterSupersede.data.data.issuance.id,
    hallPrep3.data.data.issuance.id
  );

  // 8. Revoked is not reusable and allows fresh replacement
  const revokeRes = await request(
    bundleA.institute,
    `/api/document-issuances/${hallPrep3.data.data.issuance.id}/revoke`,
    {
      token: tokenA,
      method: "POST",
      body: { reason: "Revoked due to print defect" },
    }
  );
  assert.equal(revokeRes.status, 200);

  const hallPrep4 = await request(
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
  assert.equal(hallPrep4.status, 201);
  assert.notEqual(hallPrep4.data.data.issuance.id, hallPrep3.data.data.issuance.id);
  await uploadPdf(
    bundleA.institute,
    tokenA,
    hallPrep4.data.data.issuance.id,
    buildValidPdf("HT-ISSUED-4")
  );

  // 10. Deleted / missing stored PDF binary is NOT reusable & recovers cleanly
  await DocumentIssuanceArtifact.deleteOne({
    instituteId: bundleA.institute._id,
    issuanceId: hallPrep4.data.data.issuance.id,
  });

  const missingArtifactLookup = await issuanceService.findReusableIssuedDocument({
    instituteId: bundleA.institute._id,
    documentType: "hallTicket",
    sourceRecordId: bundleA.hallTicket._id,
    fingerprintVersion: 1,
    contentFingerprint: hallPrep4.data.data.issuance.contentFingerprint,
  });
  assert.equal(missingArtifactLookup.reusable, false);

  // Next prepare creates a fresh issuance cleanly without permanent lock
  const hallPrep5 = await request(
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
  assert.equal(hallPrep5.status, 201);
  assert.notEqual(hallPrep5.data.data.issuance.id, hallPrep4.data.data.issuance.id);
});

test("11 & 12. Concurrent requests create at most one Pending reservation and E11000 race resolves to the winning record", async () => {
  // 11. Simultaneous HTTP prepare burst across 5 calls from two different admins
  const concurrentCalls = [1, 2, 3, 4, 5].map(() =>
    request(bundleB.institute, "/api/document-issuances/prepare", {
      token: tokenB,
      method: "POST",
      body: {
        documentType: "admissionForm",
        sourceRecordId: bundleB.admission._id,
      },
    })
  );

  const results = await Promise.all(concurrentCalls);
  const createdResponses = results.filter((r) => r.status === 201);
  const inProgressResponses = results.filter((r) => r.status === 202);

  assert.equal(createdResponses.length, 1);
  assert.equal(inProgressResponses.length, 4);

  const winnerId = createdResponses[0].data.data.issuance.id;
  for (const r of inProgressResponses) {
    assert.equal(r.data.data.inProgress, true);
    assert.equal(r.data.data.reusedExisting, false);
    assert.equal(r.data.data.issuance.id, winnerId);
  }

  const dbCount = await DocumentIssuance.countDocuments({
    instituteId: bundleB.institute._id,
    documentType: "admissionForm",
    sourceRecordId: bundleB.admission._id,
  });
  assert.equal(dbCount, 1);

  // Once winner uploads PDF, concurrent prepares all resolve to reusable 200 OK
  await uploadPdf(
    bundleB.institute,
    tokenB,
    winnerId,
    buildValidPdf("ADM-CONCURRENT-WIN")
  );

  const concurrentReuse = await Promise.all(
    [1, 2, 3].map(() =>
      request(bundleB.institute, "/api/document-issuances/prepare", {
        token: tokenB,
        method: "POST",
        body: {
          documentType: "admissionForm",
          sourceRecordId: bundleB.admission._id,
        },
      })
    )
  );
  for (const r of concurrentReuse) {
    assert.equal(r.status, 200);
    assert.equal(r.data.data.reusedExisting, true);
    assert.equal(r.data.data.issuance.id, winnerId);
  }

  // 12. Direct service E11000 race simulation resolves to winning Pending record cleanly
  const raceService = issuanceService.createDocumentIssuanceService({
    DocumentIssuanceModel: {
      findOne(query) {
        if (query.contentReservationKey) {
          return {
            select() {
              return {
                async lean() {
                  // Pretend pre-check saw nothing first, post-E11000 sees the winner!
                  raceService._calls = (raceService._calls || 0) + 1;
                  if (raceService._calls === 1) return null;
                  return {
                    _id: new mongoose.Types.ObjectId("65f1a2b3c4d5e6f7a8b99999"),
                    instituteId: bundleA.institute._id,
                    documentType: "paymentReceipt",
                    sourceModel: "Payment",
                    sourceRecordId: bundleA.payment._id,
                    issuanceNumber: "ISS-RCPT-2026-999999",
                    issuanceSequence: 1,
                    status: "Pending",
                    fingerprintVersion: 1,
                    contentFingerprint: "a".repeat(64),
                  };
                },
              };
            },
          };
        }
        return { async lean() { return null; } };
      },
      find() {
        return {
          select() {
            return {
              sort() {
                return {
                  limit() {
                    return { async lean() { return []; } };
                  },
                };
              },
            };
          },
        };
      },
      async create() {
        const dup = new Error("E11000 duplicate key error");
        dup.code = 11000;
        throw dup;
      },
    },
    prepareFingerprintFn: async () => ({
      fingerprintVersion: 1,
      contentFingerprint: "a".repeat(64),
      sourceDataHash: "b".repeat(64),
      designContentHash: "c".repeat(64),
      sourceDocumentNumber: "RCPT-TEST",
      sourceSnapshot: { recipientName: "Race Test" },
      designSnapshot: { designNameSnapshot: "Design" },
    }),
    nextCounterFn: async () => 1,
  });

  const raceWinner = await raceService.prepareReusableOrPendingIssuance({
    instituteId: bundleA.institute._id,
    documentType: "paymentReceipt",
    sourceRecordId: bundleA.payment._id,
  });
  assert.equal(raceWinner.created, false);
  assert.equal(raceWinner.inProgress, true);
  assert.equal(raceWinner.reusedExisting, false);
  assert.equal(raceWinner.issuance.issuanceNumber, "ISS-RCPT-2026-999999");
  // 12b. Expired stale Pending reservation transitions to Failed and allows recovery
  const stalePendingRes = await issuanceService.prepareReusableOrPendingIssuance({
    instituteId: bundleB.institute._id,
    documentType: "hallTicket",
    sourceRecordId: bundleB.hallTicket._id,
  });
  assert.equal(stalePendingRes.created, true);

  await DocumentIssuance.collection.updateOne(
    {
      _id: new mongoose.Types.ObjectId(stalePendingRes.issuance.id),
      instituteId: bundleB.institute._id,
    },
    { $set: { createdAt: new Date(Date.now() - 10 * 60 * 1000) } }
  );

  const recoveryAfterStale = await issuanceService.prepareReusableOrPendingIssuance({
    instituteId: bundleB.institute._id,
    documentType: "hallTicket",
    sourceRecordId: bundleB.hallTicket._id,
    pendingReservationTtlMs: 1000,
  });
  assert.equal(recoveryAfterStale.created, true);
  assert.notEqual(recoveryAfterStale.issuance.id, stalePendingRes.issuance.id);

  const staleAfter = await issuanceService.getIssuanceById({
    instituteId: bundleB.institute._id,
    issuanceId: stalePendingRes.issuance.id,
  });
  assert.equal(staleAfter.status, "Failed");
});

test("15. Certificate shared issuance reuses matching fingerprint, supersedes on CertificateDesign change, preserves certificate identity, and blocks revoked certificates", async () => {
  const validHexCode = "A".repeat(40);
  await Certificate.updateOne(
    { _id: bundleA.certificate._id, instituteId: bundleA.institute._id },
    {
      $set: {
        verificationCode: validHexCode,
        certificateUrl: "/uploads/certificates/initial-cert.pdf",
      },
    }
  );

  const certDesign = await CertificateDesign.create({
    instituteId: bundleA.institute._id,
    name: `Official Certificate ${runId}`,
    orientation: "landscape",
    canvas: { width: 1123, height: 794 },
    status: "Active",
    isDefault: true,
    version: 1,
    designConfiguration: {
      editor: "fabric",
      schemaVersion: 1,
      backgroundColor: "#ffffff",
      fabric: {
        version: "6.7.1",
        objects: [
          {
            type: "i-text",
            left: 80,
            top: 80,
            text: "{{student.name}}",
            dynamicFieldToken: "{{student.name}}",
          },
          {
            type: "ImagePlaceholder",
            left: 900,
            top: 560,
            width: 140,
            height: 140,
            dynamicFieldToken: "{{certificate.qr}}",
            dynamicFieldKind: "image",
          },
        ],
      },
    },
  });

  const certCountBefore = await Certificate.countDocuments({
    instituteId: bundleA.institute._id,
  });

  // Context endpoint returns latest active default CertificateDesign and original identity
  const ctxRes1 = await request(
    bundleA.institute,
    `/api/certificates/${bundleA.certificate._id}/document-studio-context`,
    { token: tokenA }
  );
  assert.equal(ctxRes1.status, 200);
  assert.equal(ctxRes1.data.data.certificateNo, bundleA.certificate.certificateNo);
  assert.equal(ctxRes1.data.data.design.id, String(certDesign._id));

  // 1. First prepare + upload creates Issued+Stored issuance with fingerprint
  const certPrep1 = await request(
    bundleA.institute,
    "/api/document-issuances/prepare",
    {
      token: tokenA,
      method: "POST",
      body: {
        documentType: "certificate",
        sourceRecordId: bundleA.certificate._id,
        designSnapshot: ctxRes1.data.data.designSnapshot,
        sourceSnapshot: ctxRes1.data.data.sourceSnapshot,
      },
    }
  );
  assert.equal(certPrep1.status, 201);
  assert.equal(certPrep1.data.data.reusedExisting, false);
  assert.equal(certPrep1.data.data.issuance.sourceModel, "Certificate");
  assert.equal(certPrep1.data.data.issuance.fingerprintVersion, 1);
  assert.match(certPrep1.data.data.issuance.contentFingerprint, /^[a-f0-9]{64}$/);
  assert.ok(certPrep1.data.data.verification.qrDataUrl.startsWith("data:image/"));

  const certIssId1 = certPrep1.data.data.issuance.id;
  const certToken1 = extractTokenFromUrl(
    certPrep1.data.data.verification.verificationUrl
  );

  const uploadCert1 = await uploadPdf(
    bundleA.institute,
    tokenA,
    certIssId1,
    buildValidPdf("CERT-ISSUED-V1")
  );
  assert.equal(uploadCert1.status, 200);
  assert.equal(uploadCert1.data.data.status, "Issued");

  // 2. Second download without changes reuses stored PDF
  const certReuse = await request(
    bundleA.institute,
    "/api/document-issuances/prepare",
    {
      token: tokenA2,
      method: "POST",
      body: {
        documentType: "certificate",
        sourceRecordId: bundleA.certificate._id,
        designSnapshot: ctxRes1.data.data.designSnapshot,
      },
    }
  );
  assert.equal(certReuse.status, 200);
  assert.equal(certReuse.data.data.reusedExisting, true);
  assert.equal(certReuse.data.data.reuseReason, "content_fingerprint_match");
  assert.equal(certReuse.data.data.issuance.id, certIssId1);

  // 3. Edit and save the active default CertificateDesign
  await CertificateDesign.updateOne(
    { _id: certDesign._id, instituteId: bundleA.institute._id },
    {
      $set: {
        "designConfiguration.fabric.objects.0.left": 140,
      },
      $inc: { version: 1 },
    }
  );

  const ctxRes2 = await request(
    bundleA.institute,
    `/api/certificates/${bundleA.certificate._id}/document-studio-context`,
    { token: tokenA }
  );
  assert.equal(ctxRes2.status, 200);
  assert.equal(ctxRes2.data.data.design.version, 2);

  // 4. Next download creates replacement issuance with changed fingerprint & latest design
  const certPrep2 = await request(
    bundleA.institute,
    "/api/document-issuances/prepare",
    {
      token: tokenA,
      method: "POST",
      body: {
        documentType: "certificate",
        sourceRecordId: bundleA.certificate._id,
        designSnapshot: ctxRes2.data.data.designSnapshot,
        sourceSnapshot: ctxRes2.data.data.sourceSnapshot,
      },
    }
  );
  assert.equal(certPrep2.status, 201);
  assert.equal(certPrep2.data.data.reusedExisting, false);
  assert.notEqual(certPrep2.data.data.issuance.id, certIssId1);
  assert.notEqual(
    certPrep2.data.data.issuance.designContentHash,
    certPrep1.data.data.issuance.designContentHash
  );
  assert.equal(certPrep2.data.data.issuance.designSnapshot.designVersion, 2);

  const certIssId2 = certPrep2.data.data.issuance.id;
  const certToken2 = extractTokenFromUrl(
    certPrep2.data.data.verification.verificationUrl
  );

  const uploadCert2 = await uploadPdf(
    bundleA.institute,
    tokenA,
    certIssId2,
    buildValidPdf("CERT-ISSUED-V2")
  );
  assert.equal(uploadCert2.status, 200);
  assert.equal(uploadCert2.data.data.status, "Issued");

  // Previous issuance is now Superseded
  const iss1After = await issuanceService.getIssuanceById({
    instituteId: bundleA.institute._id,
    issuanceId: certIssId1,
  });
  assert.equal(iss1After.status, "Superseded");
  assert.equal(iss1After.supersededByIssuanceId, certIssId2);

  // Shared QR verification: old is SUPERSEDED, replacement is VERIFIED, legacy verification remains VERIFIED
  const [verifyOld, verifyNew, verifyLegacy] = await Promise.all([
    request(
      null,
      `/api/public/document-verification/verify/${encodeURIComponent(certToken1)}`,
      { includeOrigin: false }
    ),
    request(
      null,
      `/api/public/document-verification/verify/${encodeURIComponent(certToken2)}`,
      { includeOrigin: false }
    ),
    request(
      null,
      `/api/public/certificates/verify/${encodeURIComponent(validHexCode)}`,
      { includeOrigin: false }
    ),
  ]);
  assert.equal(verifyOld.data.data.valid, false);
  assert.equal(verifyOld.data.data.state, "SUPERSEDED");
  assert.equal(verifyNew.data.data.valid, true);
  assert.equal(verifyNew.data.data.state, "VERIFIED");
  assert.equal(
    verifyNew.data.data.documentNumber,
    bundleA.certificate.certificateNo
  );
  assert.equal(verifyLegacy.data.data.valid, true);
  assert.equal(
    verifyLegacy.data.data.certificateNo,
    bundleA.certificate.certificateNo
  );

  // Original Certificate record preserved without duplicates
  const certCountAfter = await Certificate.countDocuments({
    instituteId: bundleA.institute._id,
  });
  assert.equal(certCountAfter, certCountBefore);
  const reloadedCert = await Certificate.findById(bundleA.certificate._id).lean();
  assert.equal(reloadedCert.certificateNo, bundleA.certificate.certificateNo);
  assert.equal(
    new Date(reloadedCert.issueDate).toISOString(),
    new Date(bundleA.certificate.issueDate).toISOString()
  );

  // Unauthenticated & cross-tenant certificate requests are rejected
  const unauthCtx = await request(
    bundleA.institute,
    `/api/certificates/${bundleA.certificate._id}/document-studio-context`
  );
  assert.equal(unauthCtx.status, 401);

  const unauthPrep = await request(
    bundleA.institute,
    "/api/document-issuances/prepare",
    {
      method: "POST",
      body: {
        documentType: "certificate",
        sourceRecordId: bundleA.certificate._id,
      },
    }
  );
  assert.equal(unauthPrep.status, 401);

  const unauthPdf = await request(
    bundleA.institute,
    `/api/document-issuances/${certIssId2}/pdf`
  );
  assert.equal(unauthPdf.status, 401);

  const crossCertCtx = await request(
    bundleB.institute,
    `/api/certificates/${bundleA.certificate._id}/document-studio-context?instituteId=${bundleA.institute._id}`,
    {
      token: tokenB,
      headers: { "x-institute-id": String(bundleA.institute._id) },
    }
  );
  assert.equal(crossCertCtx.status, 404);

  const crossCertPrep = await request(
    bundleB.institute,
    `/api/document-issuances/prepare?instituteId=${bundleA.institute._id}`,
    {
      token: tokenB,
      method: "POST",
      headers: { "x-institute-id": String(bundleA.institute._id) },
      body: {
        documentType: "certificate",
        sourceRecordId: bundleA.certificate._id,
        instituteId: bundleA.institute._id,
      },
    }
  );
  assert.equal(crossCertPrep.status, 404);

  const crossCertPdf = await request(
    bundleB.institute,
    `/api/document-issuances/${certIssId2}/pdf`,
    { token: tokenB }
  );
  assert.equal(crossCertPdf.status, 404);

  // Revoked certificate cannot be prepared or downloaded
  await Certificate.updateOne(
    { _id: bundleA.certificate._id, instituteId: bundleA.institute._id },
    { $set: { status: "Revoked" } }
  );
  const revokedPrep = await request(
    bundleA.institute,
    "/api/document-issuances/prepare",
    {
      token: tokenA,
      method: "POST",
      body: {
        documentType: "certificate",
        sourceRecordId: bundleA.certificate._id,
      },
    }
  );
  assert.equal(revokedPrep.status, 409);

  const revokedCtx = await request(
    bundleA.institute,
    `/api/certificates/${bundleA.certificate._id}/document-studio-context`,
    { token: tokenA }
  );
  assert.equal(revokedCtx.status, 409);
});
