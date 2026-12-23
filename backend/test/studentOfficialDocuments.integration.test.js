import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_student_official_docs_test_${runId}`;
const mongodbUri =
  process.env.EMS_STUDENT_OFFICIAL_DOCS_TEST_URI ||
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
    /^ems_student_official_docs_test_[a-z0-9_]+$/i.test(dbName),
    "Integration tests require a dedicated ems_student_official_docs_test_* database."
  );
};

assertIsolatedTestUri(mongodbUri);
process.env.MONGO_URI = mongodbUri;
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = `access-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.JWT_REFRESH_SECRET = `refresh-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.DOCUMENT_VERIFICATION_SECRET = `verify-${runId}-${crypto.randomBytes(20).toString("hex")}`;
delete process.env.EMS_DEV_INSTITUTE_ID;

const buildValidPdf = (label = "EMS-OFFICIAL-TEST") =>
  Buffer.from(
    `%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj\n% ${label}\nstartxref\n0\n%%EOF\n`,
    "latin1"
  );

const sha256 = (buffer) =>
  crypto.createHash("sha256").update(buffer).digest("hex");

const FORBIDDEN_DTO_KEYS = [
  "storageKey",
  "storageProvider",
  "storagePath",
  "pdfData",
  "contentReservationKey",
  "tokenHash",
  "sha256Checksum",
  "checksum",
  "pdfChecksum",
  "artifactId",
  "artifact",
  "issuedBy",
  "revokedBy",
  "supersededBy",
  "idempotencyKey",
  "contentFingerprint",
  "sourceDataHash",
  "designContentHash",
  "fingerprintVersion",
  "failureReason",
  "failedAt",
  "sourceRecordId",
  "sourceModel",
  "instituteId",
  "designSnapshot",
  "reissueOf",
  "supersedesIssuanceId",
];

const assertNoForbiddenKeys = (obj, context = "DTO") => {
  assert.ok(obj && typeof obj === "object", `${context} must be an object`);
  for (const key of FORBIDDEN_DTO_KEYS) {
    assert.equal(
      Object.prototype.hasOwnProperty.call(obj, key),
      false,
      `${context} must not expose forbidden key "${key}"`
    );
  }
  for (const [k, v] of Object.entries(obj)) {
    assert.equal(
      Buffer.isBuffer(v),
      false,
      `${context}.${k} must not contain binary Buffer data`
    );
    if (v && typeof v === "object" && !Array.isArray(v)) {
      assertNoForbiddenKeys(v, `${context}.${k}`);
    }
  }
};

const toFetchHeaders = (nodeHeaders = {}) => {
  const result = new Headers();
  for (const [key, value] of Object.entries(nodeHeaders)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) result.append(key, String(item));
    } else {
      result.set(key, String(value));
    }
  }
  return result;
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
let issuanceService;
let storageService;
let officialDocService;

let instA;
let instB;
let adminTokenA;
let staffTokenA;
let studentA1;
let studentA1Token;
let studentA2;
let studentA2Token;
let unlinkedStudentTokenA;
let studentB;
let studentBToken;

let a1Docs = {};
let a1Issuances = {};
let a2Issuances = {};
let bIssuances = {};
let uploadedFilesToCleanup = [];

const request = async (
  institute,
  route,
  { token, method = "GET", body, headers = {} } = {}
) => {
  const reqHeaders = {
    ...(institute?.domain
      ? {
          host: institute.domain,
          origin: `http://${institute.domain}`,
        }
      : {}),
    ...headers,
  };
  if (token) reqHeaders.authorization = `Bearer ${token}`;

  let payload;
  if (body !== undefined) {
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
          if (contentType.includes("application/pdf")) {
            data = buffer;
          } else if (contentType.includes("application/json")) {
            try {
              data = JSON.parse(buffer.toString("utf8"));
            } catch {
              data = buffer.toString("utf8");
            }
          } else {
            data = buffer;
          }

          resolve({
            status: res.statusCode,
            headers: toFetchHeaders(res.headers),
            data,
            rawBuffer: buffer,
          });
        });
      }
    );

    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
};

const loginUser = async (institute, email, password, role) => {
  const res = await request(institute, "/api/auth/login", {
    method: "POST",
    body: { email, password, role },
  });
  assert.equal(res.status, 200, `Login failed: ${JSON.stringify(res.data)}`);
  return res.data.data.accessToken;
};

const createStudentAcademicBundle = async ({
  institute,
  key,
  adminUser,
  uploadFileName,
}) => {
  const docsDir = path.resolve(
    process.cwd(),
    "private_uploads",
    "students",
    "documents"
  );
  await fs.mkdir(docsDir, { recursive: true });
  const uploadPath = path.join(docsDir, uploadFileName);
  const uploadContent = buildValidPdf(`UPLOAD-${key}`);
  await fs.writeFile(uploadPath, uploadContent);
  uploadedFilesToCleanup.push(uploadPath);

  const student = await Student.create({
    rollNo: `OD-${key.toUpperCase()}-${runId.slice(-4)}`,
    firstName: `First${key.toUpperCase()}`,
    surname: `Last${key.toUpperCase()}`,
    fatherName: `Father${key.toUpperCase()}`,
    mobile: key === "a1" ? "9811111111" : key === "a2" ? "9822222222" : "9833333333",
    email: `student-${key}-${runId}@test.invalid`,
    status: "active",
    instituteId: institute._id,
    uploadDocument: [
      {
        originalName: `id-proof-${key}.pdf`,
        fileName: uploadFileName,
        filePath: `private_uploads/students/documents/${uploadFileName}`,
        mimeType: "application/pdf",
        fileSize: uploadContent.length,
        uploadedAt: new Date(),
      },
    ],
  });

  const user = await User.create({
    name: `User ${key.toUpperCase()}`,
    email: `student-user-${key}-${runId}@test.invalid`,
    password: "OfficialStudentPass!234",
    role: "student",
    status: "active",
    studentRecord: student._id,
    instituteId: institute._id,
  });

  const course = await Course.create({
    courseTitle: `Course ${key.toUpperCase()}`,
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
    paid_amount: 8000,
    admission_date: new Date("2026-04-01T00:00:00.000Z"),
    status: "Active",
    instituteId: institute._id,
  });

  const payment = await Payment.create({
    student_id: student._id,
    admission_id: admission._id,
    amount: 8000,
    payment_date: new Date("2026-04-02T00:00:00.000Z"),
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
    examDate: new Date("2026-08-25T00:00:00.000Z"),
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
    verificationCode: `VRF-${key.toUpperCase()}-${runId}`,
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
    status: "Shared",
    instituteId: institute._id,
  });

  return {
    student,
    user,
    course,
    batch,
    admission,
    payment,
    subject,
    exam,
    hallTicket,
    examResult,
    certificate,
    uploadContent,
    adminUser,
  };
};

const issueStoredDoc = async ({
  instituteId,
  documentType,
  sourceRecordId,
  issuedBy,
  label,
  supersedesIssuanceId = null,
}) => {
  const pending = await issuanceService.createPendingIssuance({
    instituteId,
    documentType,
    sourceRecordId,
    issuedBy,
    supersedesIssuanceId,
    storageProvider: "mongodb_binary",
  });

  const pdfBuffer = buildValidPdf(label);
  const issued = await storageService.storeDocumentIssuancePdf({
    instituteId,
    issuanceId: pending.issuance.id,
    buffer: pdfBuffer,
    uploadedBy: issuedBy,
    originalFileName: `${pending.issuance.issuanceNumber}.pdf`,
  });

  return {
    issuance: issued,
    pdfBuffer,
  };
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
  DocumentIssuanceArtifact = (
    await import("../src/models/DocumentIssuanceArtifact.js")
  ).default;

  issuanceService = await import("../src/services/documentIssuance.service.js");
  storageService = await import(
    "../src/services/documentIssuanceArtifactStorage.service.js"
  );
  officialDocService = await import(
    "../src/services/studentOfficialDocument.service.js"
  );

  const app = (await import("../src/app.js")).default;
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

  instA = await Institute.create({
    name: `Official Docs Institute A ${runId}`,
    slug: `official-a-${domainRunId}`,
    contactEmail: `inst-a-${runId}@test.invalid`,
    databaseName: `official-a-${runId}`,
    domain: `official-a-${domainRunId}.test.invalid`,
    domainVerificationStatus: "verified",
    domainRoutingStatus: "verified",
    domainSslStatus: "active",
    domainVerifiedAt: new Date(),
    status: "active",
    provisioningStatus: "ready",
  });

  instB = await Institute.create({
    name: `Official Docs Institute B ${runId}`,
    slug: `official-b-${domainRunId}`,
    contactEmail: `inst-b-${runId}@test.invalid`,
    databaseName: `official-b-${runId}`,
    domain: `official-b-${domainRunId}.test.invalid`,
    domainVerificationStatus: "verified",
    domainRoutingStatus: "verified",
    domainSslStatus: "active",
    domainVerifiedAt: new Date(),
    status: "active",
    provisioningStatus: "ready",
  });

  await Promise.all([
    InstituteSettings.create({
      key: "default",
      instituteId: instA._id,
      instituteName: "Institute A",
    }),
    InstituteSettings.create({
      key: "default",
      instituteId: instB._id,
      instituteName: "Institute B",
    }),
  ]);

  const adminA = await User.create({
    name: "Admin A",
    email: `admin-a-${runId}@test.invalid`,
    password: "OfficialAdminPass!234",
    role: "admin",
    status: "active",
    instituteId: instA._id,
  });

  const staffA = await User.create({
    name: "Staff A",
    email: `staff-a-${runId}@test.invalid`,
    password: "OfficialStaffPass!234",
    role: "staff",
    status: "active",
    instituteId: instA._id,
  });

  const unlinkedA = await User.create({
    name: "Unlinked A",
    email: `unlinked-a-${runId}@test.invalid`,
    password: "OfficialStudentPass!234",
    role: "student",
    status: "active",
    studentRecord: null,
    instituteId: instA._id,
  });

  const adminB = await User.create({
    name: "Admin B",
    email: `admin-b-${runId}@test.invalid`,
    password: "OfficialAdminPass!234",
    role: "admin",
    status: "active",
    instituteId: instB._id,
  });

  studentA1 = await createStudentAcademicBundle({
    institute: instA,
    key: "a1",
    adminUser: adminA,
    uploadFileName: `upload_a1_${runId}.pdf`,
  });

  studentA2 = await createStudentAcademicBundle({
    institute: instA,
    key: "a2",
    adminUser: adminA,
    uploadFileName: `upload_a2_${runId}.pdf`,
  });

  studentB = await createStudentAcademicBundle({
    institute: instB,
    key: "b1",
    adminUser: adminB,
    uploadFileName: `upload_b1_${runId}.pdf`,
  });

  a1Docs = studentA1;

  // Issue all 5 document types for Student A1
  a1Issuances.certificate = await issueStoredDoc({
    instituteId: instA._id,
    documentType: "certificate",
    sourceRecordId: studentA1.certificate._id,
    issuedBy: adminA._id,
    label: "A1-CERT",
  });
  a1Issuances.paymentReceiptV1 = await issueStoredDoc({
    instituteId: instA._id,
    documentType: "paymentReceipt",
    sourceRecordId: studentA1.payment._id,
    issuedBy: adminA._id,
    label: "A1-RCPT-V1",
  });
  // Reissue paymentReceipt so v1 becomes Superseded and v2 is current Issued
  a1Issuances.paymentReceiptV2 = await issueStoredDoc({
    instituteId: instA._id,
    documentType: "paymentReceipt",
    sourceRecordId: studentA1.payment._id,
    issuedBy: adminA._id,
    label: "A1-RCPT-V2",
    supersedesIssuanceId: a1Issuances.paymentReceiptV1.issuance.id,
  });
  a1Issuances.admissionForm = await issueStoredDoc({
    instituteId: instA._id,
    documentType: "admissionForm",
    sourceRecordId: studentA1.admission._id,
    issuedBy: adminA._id,
    label: "A1-ADM",
  });
  a1Issuances.studentIdCard = await issueStoredDoc({
    instituteId: instA._id,
    documentType: "studentIdCard",
    sourceRecordId: studentA1.admission._id,
    issuedBy: adminA._id,
    label: "A1-IDC",
  });
  a1Issuances.hallTicket = await issueStoredDoc({
    instituteId: instA._id,
    documentType: "hallTicket",
    sourceRecordId: studentA1.hallTicket._id,
    issuedBy: adminA._id,
    label: "A1-HT",
  });

  // Revoked hallTicket history entry for A1 (new hall ticket record)
  const revokedHtRecord = await HallTicket.create({
    exam_id: studentA1.exam._id,
    course_id: studentA1.course._id,
    student_id: studentA1.student._id,
    hallTicketNo: `HT-REV-A1-${runId.slice(-4)}`,
    examDate: new Date("2026-09-01T00:00:00.000Z"),
    startTime: "14:00",
    endTime: "16:00",
    reportingTime: "13:30",
    status: "Completed",
    instituteId: instA._id,
  });
  a1Issuances.revokedHallTicket = await issueStoredDoc({
    instituteId: instA._id,
    documentType: "hallTicket",
    sourceRecordId: revokedHtRecord._id,
    issuedBy: adminA._id,
    label: "A1-HT-REVOKED",
  });
  await issuanceService.revokeIssuance({
    instituteId: instA._id,
    issuanceId: a1Issuances.revokedHallTicket.issuance.id,
    revokedBy: adminA._id,
    reason: "Schedule revised by examination cell",
  });

  // Pending and Failed issuances for A1 (must NEVER be exposed)
  const pendingRes = await issuanceService.createPendingIssuance({
    instituteId: instA._id,
    documentType: "admissionForm",
    sourceRecordId: studentA1.admission._id,
    issuedBy: adminA._id,
    storageProvider: "mongodb_binary",
  });
  a1Issuances.pendingAdmission = pendingRes.issuance;

  const failedPendingRes = await issuanceService.createPendingIssuance({
    instituteId: instA._id,
    documentType: "admissionForm",
    sourceRecordId: studentA1.admission._id,
    issuedBy: adminA._id,
    storageProvider: "mongodb_binary",
  });
  a1Issuances.failedAdmission = await issuanceService.markIssuanceFailed({
    instituteId: instA._id,
    issuanceId: failedPendingRes.issuance.id,
    failureReason: "Internal renderer crash details",
  });

  // Issuance for Student A1 with artifact removed (missing binary)
  a1Issuances.missingArtifact = await issueStoredDoc({
    instituteId: instA._id,
    documentType: "admissionForm",
    sourceRecordId: studentA1.admission._id,
    issuedBy: adminA._id,
    label: "A1-MISSING-ARTIFACT",
  });
  await DocumentIssuanceArtifact.deleteOne({
    instituteId: instA._id,
    issuanceId: a1Issuances.missingArtifact.issuance.id,
  });

  // Issuance for Student A1 with corrupted PDF checksum mismatch
  a1Issuances.corruptedArtifact = await issueStoredDoc({
    instituteId: instA._id,
    documentType: "admissionForm",
    sourceRecordId: studentA1.admission._id,
    issuedBy: adminA._id,
    label: "A1-CORRUPTED-ORIGINAL",
  });
  const tamperedPdf = buildValidPdf("A1-CORRUPTED-TAMPERED");
  await DocumentIssuanceArtifact.updateOne(
    {
      instituteId: instA._id,
      issuanceId: a1Issuances.corruptedArtifact.issuance.id,
    },
    {
      $set: {
        pdfData: tamperedPdf,
        fileSizeBytes: tamperedPdf.length,
        sha256Checksum: sha256(tamperedPdf),
      },
    }
  );

  // Issuance for Student A1 with invalid PDF header/tail (same byte length as expected)
  a1Issuances.invalidHeaderArtifact = await issueStoredDoc({
    instituteId: instA._id,
    documentType: "admissionForm",
    sourceRecordId: studentA1.admission._id,
    issuedBy: adminA._id,
    label: "A1-INVALID-HEADER",
  });
  const badPdf = Buffer.alloc(
    a1Issuances.invalidHeaderArtifact.pdfBuffer.length,
    "X"
  );
  await DocumentIssuanceArtifact.updateOne(
    {
      instituteId: instA._id,
      issuanceId: a1Issuances.invalidHeaderArtifact.issuance.id,
    },
    {
      $set: {
        pdfData: badPdf,
      },
    }
  );

  // Non-Shared certificate issuance for Student A1
  const exam2 = await Exam.create({
    course_id: studentA1.course._id,
    totalQuestions: 1,
    totalMarks: 100,
    marksPerQuestion: 100,
    selectedQuestions: [
      {
        subject_id: studentA1.subject._id,
        question_id: new mongoose.Types.ObjectId(),
      },
    ],
    instituteId: instA._id,
  });
  const examResult2 = await ExamResult.create({
    exam_id: exam2._id,
    course_id: studentA1.course._id,
    student_id: studentA1.student._id,
    totalQuestions: 1,
    totalMarks: 100,
    marksPerQuestion: 100,
    obtainedMarks: 82,
    percentage: 82,
    grade: "A",
    passStatus: "Pass",
    attemptStatus: "Submitted",
    resultStatus: "Published",
    instituteId: instA._id,
  });
  studentA1.unsharedCertificate = await Certificate.create({
    student_id: studentA1.student._id,
    course_id: studentA1.course._id,
    exam_id: exam2._id,
    exam_result_id: examResult2._id,
    certificateNo: `CERT-UNSH-A1-${runId.slice(-4)}`,
    verificationCode: `VRF-UNSH-A1-${runId}`,
    certificateType: "COURSE_COMPLETION",
    studentNameSnapshot: `${studentA1.student.firstName} ${studentA1.student.surname}`,
    rollNoSnapshot: studentA1.student.rollNo,
    courseNameSnapshot: studentA1.course.courseTitle,
    totalMarksSnapshot: 100,
    obtainedMarksSnapshot: 82,
    percentageSnapshot: 82,
    gradeSnapshot: "A",
    passStatusSnapshot: "Pass",
    generationState: "Generated",
    status: "Generated",
    instituteId: instA._id,
  });
  a1Issuances.unsharedCertificate = await issueStoredDoc({
    instituteId: instA._id,
    documentType: "certificate",
    sourceRecordId: studentA1.unsharedCertificate._id,
    issuedBy: adminA._id,
    label: "A1-CERT-UNSHARED",
  });

  // Decoy studentIdCard whose sourceRecordId is Student._id (NOT StudentAdmission._id).
  // Must NEVER be returned or accessible!
  const decoyPdf = buildValidPdf("DECOY-STUDENT-ID");
  const decoyIssuance = await DocumentIssuance.create({
    instituteId: instA._id,
    documentType: "studentIdCard",
    sourceModel: "StudentAdmission",
    sourceRecordId: studentA1.student._id,
    sourceDocumentNumber: studentA1.student.rollNo,
    issuanceNumber: `ISS-IDC-DECOY-${runId.slice(-6).toUpperCase()}`,
    issuanceSequence: 99,
    status: "Issued",
    issuedAt: new Date(),
    issuedBy: adminA._id,
    sourceSnapshot: {
      recipientName: "Decoy Student",
      recipientCode: studentA1.student.rollNo,
    },
    artifact: {
      storageProvider: "mongodb_binary",
      storageKey: "mongodb_binary:documentissuanceartifacts:decoy",
      mimeType: "application/pdf",
      fileSizeBytes: decoyPdf.length,
      sha256Checksum: sha256(decoyPdf),
      originalFileName: "decoy.pdf",
      generatedAt: new Date(),
      storageStatus: "Stored",
    },
  });
  await DocumentIssuanceArtifact.create({
    instituteId: instA._id,
    issuanceId: decoyIssuance._id,
    storageProvider: "mongodb_binary",
    pdfData: decoyPdf,
    mimeType: "application/pdf",
    fileSizeBytes: decoyPdf.length,
    sha256Checksum: sha256(decoyPdf),
    originalFileName: "decoy.pdf",
    uploadedBy: adminA._id,
  });
  a1Issuances.decoyStudentIdCard = decoyIssuance;

  // Student A2 and Student B issuances
  a2Issuances.paymentReceipt = await issueStoredDoc({
    instituteId: instA._id,
    documentType: "paymentReceipt",
    sourceRecordId: studentA2.payment._id,
    issuedBy: adminA._id,
    label: "A2-RCPT",
  });
  bIssuances.paymentReceipt = await issueStoredDoc({
    instituteId: instB._id,
    documentType: "paymentReceipt",
    sourceRecordId: studentB.payment._id,
    issuedBy: adminB._id,
    label: "B1-RCPT",
  });

  // Authenticate all test users
  adminTokenA = await loginUser(
    instA,
    adminA.email,
    "OfficialAdminPass!234",
    "admin"
  );
  staffTokenA = await loginUser(
    instA,
    staffA.email,
    "OfficialStaffPass!234",
    "staff"
  );
  studentA1Token = await loginUser(
    instA,
    studentA1.user.email,
    "OfficialStudentPass!234",
    "student"
  );
  studentA2Token = await loginUser(
    instA,
    studentA2.user.email,
    "OfficialStudentPass!234",
    "student"
  );
  unlinkedStudentTokenA = await loginUser(
    instA,
    unlinkedA.email,
    "OfficialStudentPass!234",
    "student"
  );
  studentBToken = await loginUser(
    instB,
    studentB.user.email,
    "OfficialStudentPass!234",
    "student"
  );
});

after(async () => {
  await Promise.all(
    uploadedFilesToCleanup.map((filePath) =>
      fs.unlink(filePath).catch(() => {})
    )
  );
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (mongoose?.connection?.readyState) {
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  }
});

// =========================================================================
// A. Authentication & Authorization
// =========================================================================

test("A1: unauthenticated requests to official document endpoints return 401", async () => {
  const id = a1Issuances.paymentReceiptV2.issuance.id;
  for (const route of [
    "/api/student-portal/documents/official",
    `/api/student-portal/documents/official/${id}`,
    `/api/student-portal/documents/official/${id}/view`,
    `/api/student-portal/documents/official/${id}/download`,
  ]) {
    const res = await request(instA, route);
    assert.equal(res.status, 401, `Expected 401 for ${route}`);
  }
});

test("A2: admin and staff roles cannot access student official document endpoints", async () => {
  const id = a1Issuances.paymentReceiptV2.issuance.id;
  for (const token of [adminTokenA, staffTokenA]) {
    for (const route of [
      "/api/student-portal/documents/official",
      `/api/student-portal/documents/official/${id}`,
      `/api/student-portal/documents/official/${id}/view`,
      `/api/student-portal/documents/official/${id}/download`,
    ]) {
      const res = await request(instA, route, { token });
      assert.equal(res.status, 403, `Expected 403 for ${route}`);
    }
  }
});

test("A3: student cannot access admin document-issuances endpoints", async () => {
  const id = a1Issuances.paymentReceiptV2.issuance.id;
  const checks = [
    { method: "GET", route: "/api/document-issuances" },
    { method: "GET", route: `/api/document-issuances/${id}` },
    { method: "GET", route: `/api/document-issuances/${id}/pdf` },
    {
      method: "POST",
      route: "/api/document-issuances/prepare",
      body: {
        documentType: "paymentReceipt",
        sourceRecordId: String(a1Docs.payment._id),
      },
    },
    { method: "POST", route: `/api/document-issuances/${id}/revoke`, body: { reason: "hack" } },
    { method: "POST", route: `/api/document-issuances/${id}/fail`, body: { failureReason: "hack" } },
  ];

  for (const check of checks) {
    const res = await request(instA, check.route, {
      token: studentA1Token,
      method: check.method,
      body: check.body,
    });
    assert.equal(res.status, 403, `Expected 403 for ${check.method} ${check.route}`);
  }
});

// =========================================================================
// B. Trusted Ownership & Isolation
// =========================================================================

test("B1: Student A1 cannot view, detail, or download Student A2 or Institute B issuances", async () => {
  for (const foreignId of [
    a2Issuances.paymentReceipt.issuance.id,
    bIssuances.paymentReceipt.issuance.id,
  ]) {
    for (const suffix of ["", "/view", "/download"]) {
      const res = await request(
        instA,
        `/api/student-portal/documents/official/${foreignId}${suffix}`,
        { token: studentA1Token }
      );
      assert.equal(res.status, 404, `Expected 404 for foreign ${foreignId}${suffix}`);
    }
  }
});

test("B2: forged studentId or instituteId in query/headers does not override ownership", async () => {
  const res = await request(
    instA,
    `/api/student-portal/documents/official?studentId=${studentA2.student._id}&instituteId=${instB._id}`,
    {
      token: studentA1Token,
      headers: {
        "x-student-id": String(studentA2.student._id),
        "x-institute-id": String(instB._id),
      },
    }
  );
  assert.equal(res.status, 200);
  const ids = res.data.data.documents.map((doc) => doc.id);
  assert.equal(ids.includes(a2Issuances.paymentReceipt.issuance.id), false);
  assert.equal(ids.includes(bIssuances.paymentReceipt.issuance.id), false);
});

test("B3: unlinked student account receives 409 safely", async () => {
  const res = await request(instA, "/api/student-portal/documents/official", {
    token: unlinkedStudentTokenA,
  });
  assert.equal(res.status, 409);
  assert.equal(res.data.success, false);
});

test("B4: malformed instituteId or studentRecord fails safely in service resolver", async () => {
  await assert.rejects(
    () =>
      officialDocService.resolveAuthenticatedStudentContext({
        user: { role: "student", studentRecord: "not-an-object-id" },
        institute: { instituteId: instA._id },
      }),
    (err) => err.statusCode === 409
  );
  await assert.rejects(
    () =>
      officialDocService.resolveAuthenticatedStudentContext({
        user: { role: "student", studentRecord: studentA1.student._id },
        institute: { instituteId: "not-an-object-id" },
      }),
    (err) => err.statusCode === 403
  );
});

test("B5: malformed issuanceId returns 404 without leaking details", async () => {
  for (const suffix of ["", "/view", "/download"]) {
    const res = await request(
      instA,
      `/api/student-portal/documents/official/not-a-valid-id${suffix}`,
      { token: studentA1Token }
    );
    assert.equal(res.status, 404);
    assert.equal(res.data.success, false);
  }
});

// =========================================================================
// C. All Five Official Document Types & Student ID Card Source Model
// =========================================================================

test("C1: all five document types support list, detail, view, and download for owner", async () => {
  const listRes = await request(
    instA,
    "/api/student-portal/documents/official",
    { token: studentA1Token }
  );
  assert.equal(listRes.status, 200);
  assert.equal(listRes.data.success, true);

  const expectedTypes = [
    ["certificate", a1Issuances.certificate],
    ["paymentReceipt", a1Issuances.paymentReceiptV2],
    ["admissionForm", a1Issuances.admissionForm],
    ["studentIdCard", a1Issuances.studentIdCard],
    ["hallTicket", a1Issuances.hallTicket],
  ];

  const byId = new Map(listRes.data.data.documents.map((d) => [d.id, d]));

  for (const [docType, bundle] of expectedTypes) {
    const id = bundle.issuance.id;
    const item = byId.get(id);
    assert.ok(item, `Expected ${docType} (${id}) to appear in default list`);
    assert.equal(item.documentType, docType);
    assert.equal(item.status, "Issued");
    assert.equal(item.hasPdf, true);
    assert.equal(item.canPreview, true);
    assert.equal(item.canDownload, true);
    assertNoForbiddenKeys(item, `list[${docType}]`);

    const detailRes = await request(
      instA,
      `/api/student-portal/documents/official/${id}`,
      { token: studentA1Token }
    );
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.data.data.document.id, id);
    assertNoForbiddenKeys(detailRes.data.data.document, `detail[${docType}]`);

    const viewRes = await request(
      instA,
      `/api/student-portal/documents/official/${id}/view`,
      { token: studentA1Token }
    );
    assert.equal(viewRes.status, 200);
    assert.equal(viewRes.headers.get("content-type"), "application/pdf");
    assert.match(viewRes.headers.get("content-disposition") || "", /^inline;/i);
    assert.equal(
      viewRes.headers.get("cache-control"),
      "private, no-store"
    );
    assert.equal(viewRes.headers.get("x-content-type-options"), "nosniff");
    assert.deepEqual(viewRes.data, bundle.pdfBuffer);

    const downloadRes = await request(
      instA,
      `/api/student-portal/documents/official/${id}/download`,
      { token: studentA1Token }
    );
    assert.equal(downloadRes.status, 200);
    assert.equal(downloadRes.headers.get("content-type"), "application/pdf");
    assert.match(
      downloadRes.headers.get("content-disposition") || "",
      /^attachment;/i
    );
    assert.equal(
      downloadRes.headers.get("content-length"),
      String(bundle.pdfBuffer.length)
    );
    assert.equal(
      downloadRes.headers.get("cache-control"),
      "private, no-store"
    );
    assert.equal(downloadRes.headers.get("x-content-type-options"), "nosniff");
    assert.deepEqual(downloadRes.data, bundle.pdfBuffer);
  }
});

test("C2: studentIdCard resolves strictly via StudentAdmission, never Student._id", async () => {
  const decoyId = String(a1Issuances.decoyStudentIdCard._id);
  const listRes = await request(
    instA,
    "/api/student-portal/documents/official?documentType=studentIdCard&includeHistory=true",
    { token: studentA1Token }
  );
  assert.equal(listRes.status, 200);
  const ids = listRes.data.data.documents.map((d) => d.id);
  assert.equal(ids.includes(a1Issuances.studentIdCard.issuance.id), true);
  assert.equal(ids.includes(decoyId), false);

  for (const suffix of ["", "/view", "/download"]) {
    const res = await request(
      instA,
      `/api/student-portal/documents/official/${decoyId}${suffix}`,
      { token: studentA1Token }
    );
    assert.equal(res.status, 404);
  }
});

// =========================================================================
// D. Certificate Sharing Policy
// =========================================================================

test("D1: non-Shared certificate is hidden from list, detail, view, and download", async () => {
  const unsharedId = a1Issuances.unsharedCertificate.issuance.id;
  const listRes = await request(
    instA,
    "/api/student-portal/documents/official?documentType=certificate&includeHistory=true",
    { token: studentA1Token }
  );
  assert.equal(listRes.status, 200);
  const ids = listRes.data.data.documents.map((d) => d.id);
  assert.equal(ids.includes(a1Issuances.certificate.issuance.id), true);
  assert.equal(ids.includes(unsharedId), false);

  for (const suffix of ["", "/view", "/download"]) {
    const res = await request(
      instA,
      `/api/student-portal/documents/official/${unsharedId}${suffix}`,
      { token: studentA1Token }
    );
    assert.equal(res.status, 404);
  }
});

test("D2: changing a Shared certificate to Generated/Revoked removes student access immediately", async () => {
  const sharedCertIssuanceId = a1Issuances.certificate.issuance.id;

  try {
    await Certificate.updateOne(
      { _id: studentA1.certificate._id, instituteId: instA._id },
      { $set: { status: "Revoked" } }
    );
    for (const suffix of ["", "/view", "/download"]) {
      const res = await request(
        instA,
        `/api/student-portal/documents/official/${sharedCertIssuanceId}${suffix}`,
        { token: studentA1Token }
      );
      assert.equal(res.status, 404);
    }

    const listRes = await request(
      instA,
      "/api/student-portal/documents/official?documentType=certificate&includeHistory=true",
      { token: studentA1Token }
    );
    assert.equal(
      listRes.data.data.documents.some((d) => d.id === sharedCertIssuanceId),
      false
    );
  } finally {
    await Certificate.updateOne(
      { _id: studentA1.certificate._id, instituteId: instA._id },
      { $set: { status: "Shared" } }
    );
  }
});

// =========================================================================
// E. Issuance Lifecycle, Filters & History
// =========================================================================

test("E1: default list excludes Superseded, Revoked, Pending, Failed, and missing-artifact records", async () => {
  const listRes = await request(
    instA,
    "/api/student-portal/documents/official",
    { token: studentA1Token }
  );
  assert.equal(listRes.status, 200);
  const ids = listRes.data.data.documents.map((d) => d.id);

  assert.equal(ids.includes(a1Issuances.paymentReceiptV2.issuance.id), true);
  assert.equal(ids.includes(a1Issuances.paymentReceiptV1.issuance.id), false);
  assert.equal(ids.includes(a1Issuances.revokedHallTicket.issuance.id), false);
  assert.equal(ids.includes(a1Issuances.pendingAdmission.id), false);
  assert.equal(ids.includes(a1Issuances.failedAdmission.id), false);
  assert.equal(ids.includes(a1Issuances.missingArtifact.issuance.id), false);
});

test("E2: includeHistory=true returns Superseded and Revoked history while excluding Pending and Failed", async () => {
  const listRes = await request(
    instA,
    "/api/student-portal/documents/official?includeHistory=true",
    { token: studentA1Token }
  );
  assert.equal(listRes.status, 200);
  const byId = new Map(listRes.data.data.documents.map((d) => [d.id, d]));

  assert.equal(byId.has(a1Issuances.paymentReceiptV2.issuance.id), true);
  const sup = byId.get(a1Issuances.paymentReceiptV1.issuance.id);
  assert.ok(sup, "Expected superseded receipt v1 in history");
  assert.equal(sup.status, "Superseded");
  assert.equal(
    sup.supersededByIssuanceId,
    a1Issuances.paymentReceiptV2.issuance.id
  );

  const rev = byId.get(a1Issuances.revokedHallTicket.issuance.id);
  assert.ok(rev, "Expected revoked hall ticket in history");
  assert.equal(rev.status, "Revoked");
  assert.ok(rev.revocationReason.includes("Schedule revised"));

  assert.equal(byId.has(a1Issuances.pendingAdmission.id), false);
  assert.equal(byId.has(a1Issuances.failedAdmission.id), false);
  assert.equal(byId.has(a1Issuances.missingArtifact.issuance.id), false);
});

test("E3: status and documentType filters work and reject invalid values with 400", async () => {
  const supRes = await request(
    instA,
    "/api/student-portal/documents/official?status=Superseded",
    { token: studentA1Token }
  );
  assert.equal(supRes.status, 200);
  assert.ok(supRes.data.data.documents.length >= 1);
  assert.ok(
    supRes.data.data.documents.every((d) => d.status === "Superseded")
  );

  const invalidQueries = [
    "documentType=unknownType",
    "status=Pending",
    "status=Failed",
    "status=Bogus",
    "includeHistory=maybe",
  ];
  for (const qs of invalidQueries) {
    const res = await request(
      instA,
      `/api/student-portal/documents/official?${qs}`,
      { token: studentA1Token }
    );
    assert.equal(res.status, 400, `Expected 400 for query ?${qs}`);
  }

  // Direct access to Pending / Failed returns 404
  for (const blockedId of [
    a1Issuances.pendingAdmission.id,
    a1Issuances.failedAdmission.id,
  ]) {
    for (const suffix of ["", "/view", "/download"]) {
      const res = await request(
        instA,
        `/api/student-portal/documents/official/${blockedId}${suffix}`,
        { token: studentA1Token }
      );
      assert.equal(res.status, 404);
    }
  }
});

// =========================================================================
// F. PDF Integrity Verification
// =========================================================================

test("F1: missing artifact, checksum mismatch, and invalid PDF header/tail all fail closed", async () => {
  // Missing artifact
  for (const suffix of ["", "/view", "/download"]) {
    const res = await request(
      instA,
      `/api/student-portal/documents/official/${a1Issuances.missingArtifact.issuance.id}${suffix}`,
      { token: studentA1Token }
    );
    assert.equal(res.status, 404);
  }

  // Checksum mismatch
  for (const suffix of ["/view", "/download"]) {
    const res = await request(
      instA,
      `/api/student-portal/documents/official/${a1Issuances.corruptedArtifact.issuance.id}${suffix}`,
      { token: studentA1Token }
    );
    assert.equal(res.status, 500);
    assert.equal(res.data.success, false);
    assert.equal(
      res.headers.get("content-type")?.includes("application/pdf"),
      false
    );
  }

  // Invalid PDF header/tail
  for (const suffix of ["/view", "/download"]) {
    const res = await request(
      instA,
      `/api/student-portal/documents/official/${a1Issuances.invalidHeaderArtifact.issuance.id}${suffix}`,
      { token: studentA1Token }
    );
    assert.equal(res.status, 500);
    assert.equal(res.data.success, false);
    assert.equal(
      res.headers.get("content-type")?.includes("application/pdf"),
      false
    );
  }
});

// =========================================================================
// G. DTO Data Leakage Protection
// =========================================================================

test("G1: list and detail responses expose no private or internal fields", async () => {
  const listRes = await request(
    instA,
    "/api/student-portal/documents/official?includeHistory=true",
    { token: studentA1Token }
  );
  assert.equal(listRes.status, 200);
  for (const doc of listRes.data.data.documents) {
    assertNoForbiddenKeys(doc, "officialListItem");
  }

  const rawListText = JSON.stringify(listRes.data);
  assert.equal(rawListText.includes("mongodb_binary"), false);
  assert.equal(rawListText.includes("Internal renderer crash"), false);
  assert.equal(rawListText.includes("documentissuanceartifacts"), false);
});

// =========================================================================
// H. Existing Uploaded-Document Regression
// =========================================================================

test("H1: existing uploaded-document list, view, download, and isolation still work unchanged", async () => {
  const listRes = await request(instA, "/api/student-portal/documents", {
    token: studentA1Token,
  });
  assert.equal(listRes.status, 200);
  assert.equal(listRes.data.success, true);
  assert.equal(listRes.data.data.totalDocuments, 1);

  const ownDocId = String(studentA1.student.uploadDocument[0]._id);
  const a2DocId = String(studentA2.student.uploadDocument[0]._id);
  const bDocId = String(studentB.student.uploadDocument[0]._id);

  const viewRes = await request(
    instA,
    `/api/student-portal/documents/${ownDocId}/view`,
    { token: studentA1Token }
  );
  assert.equal(viewRes.status, 200);
  assert.equal(viewRes.headers.get("content-type"), "application/pdf");
  assert.deepEqual(viewRes.data, studentA1.uploadContent);

  const downloadRes = await request(
    instA,
    `/api/student-portal/documents/${ownDocId}/download`,
    { token: studentA1Token }
  );
  assert.equal(downloadRes.status, 200);
  assert.match(
    downloadRes.headers.get("content-disposition") || "",
    /^attachment;/i
  );
  assert.deepEqual(downloadRes.data, studentA1.uploadContent);

  for (const foreignId of [a2DocId, bDocId]) {
    for (const suffix of ["view", "download"]) {
      const res = await request(
        instA,
        `/api/student-portal/documents/${foreignId}/${suffix}`,
        { token: studentA1Token }
      );
      assert.equal(res.status, 404);
    }
  }
});
