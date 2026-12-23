import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_document_issuance_ledger_test_${runId}`;
const mongodbUri =
  process.env.EMS_DOCUMENT_ISSUANCE_TEST_URI ||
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
    /^ems_document_issuance_ledger_test_[a-z0-9_]+$/i.test(dbName),
    "Integration tests require a dedicated ems_document_issuance_ledger_test_* database."
  );
};

assertIsolatedTestUri(mongodbUri);
process.env.MONGO_URI = mongodbUri;
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = `access-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.JWT_REFRESH_SECRET = `refresh-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.DOCUMENT_VERIFICATION_SECRET = `verify-${runId}-${crypto.randomBytes(20).toString("hex")}`;
delete process.env.EMS_DEV_INSTITUTE_ID;

const sha256 = (value) =>
  crypto.createHash("sha256").update(value).digest("hex");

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
let DocumentVerification;
let issuanceService;
let bundleA;
let bundleB;
let tokenA;
let tokenB;
let studentTokenA;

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

const createTenantBundle = async (key) => {
  const institute = await Institute.create({
    name: `Ledger Institute ${key.toUpperCase()} ${runId}`,
    slug: `ledger-${key}-${domainRunId}`,
    contactEmail: `${key}-${runId}@test.invalid`,
    databaseName: `ledger-${key}-${runId}`,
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
  });

  const admin = await User.create({
    name: `Admin ${key.toUpperCase()}`,
    email: `admin-${key}-${runId}@test.invalid`,
    password: "LedgerAdminPass!234",
    role: "admin",
    status: "active",
    instituteId: institute._id,
  });

  const student = await Student.create({
    rollNo: `LDG-${key.toUpperCase()}-001`,
    firstName: `Student${key.toUpperCase()}`,
    surname: "Scholar",
    fatherName: `Father${key.toUpperCase()}`,
    mobile: key === "a" ? "9810000001" : "9820000002",
    email: `student-${key}-${runId}@test.invalid`,
    status: "active",
    instituteId: institute._id,
  });

  const studentUser = await User.create({
    name: `Student User ${key.toUpperCase()}`,
    email: `student-user-${key}-${runId}@test.invalid`,
    password: "LedgerStudentPass!234",
    role: "student",
    status: "active",
    studentRecord: student._id,
    instituteId: institute._id,
  });

  const course = await Course.create({
    courseTitle: `Full Stack Engineering ${key.toUpperCase()}`,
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
    admission_date: new Date("2026-04-01T00:00:00.000Z"),
    status: "Active",
    instituteId: institute._id,
  });

  const payment = await Payment.create({
    student_id: student._id,
    admission_id: admission._id,
    amount: 12000,
    payment_date: new Date("2026-04-02T00:00:00.000Z"),
    payment_mode: "UPI",
    receipt_no: `RCPT-${key.toUpperCase()}-${runId.slice(-4)}`,
    status: "Verified",
    instituteId: institute._id,
  });

  const subject = await Subject.create({
    subjectName: `Core ${key.toUpperCase()}`,
    subjectCode: `CR-${key.toUpperCase()}-${runId.slice(-4)}`,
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
    obtainedMarks: 90,
    percentage: 90,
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
    verificationCode: `VRF-${key.toUpperCase()}-${runId}`,
    certificateType: "COURSE_COMPLETION",
    studentNameSnapshot: `${student.firstName} ${student.surname}`,
    rollNoSnapshot: student.rollNo,
    courseNameSnapshot: course.courseTitle,
    totalMarksSnapshot: 100,
    obtainedMarksSnapshot: 90,
    percentageSnapshot: 90,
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
    studentUser,
    course,
    admission,
    payment,
    hallTicket,
    certificate,
  };
};

const loginUser = async (institute, email, password, role) => {
  const res = await request(institute, "/api/auth/login", {
    method: "POST",
    body: { email, password, role },
  });
  assert.equal(res.status, 200, `Login failed: ${JSON.stringify(res.data)}`);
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
  DocumentVerification = (await import("../src/models/DocumentVerification.js"))
    .default;
  issuanceService = await import("../src/services/documentIssuance.service.js");

  const app = (await import("../src/app.js")).default;
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  bundleA = await createTenantBundle("a");
  bundleB = await createTenantBundle("b");
  tokenA = await loginUser(
    bundleA.institute,
    bundleA.admin.email,
    "LedgerAdminPass!234",
    "admin"
  );
  tokenB = await loginUser(
    bundleB.institute,
    bundleB.admin.email,
    "LedgerAdminPass!234",
    "admin"
  );
  studentTokenA = await loginUser(
    bundleA.institute,
    bundleA.studentUser.email,
    "LedgerStudentPass!234",
    "student"
  );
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

test("DocumentIssuance schema validates types, sourceModel pairing, required IDs, sequence, checksum, and unique issuanceNumber", async () => {
  await assert.rejects(
    DocumentIssuance.create({
      documentType: "certificate",
      sourceModel: "Certificate",
      sourceRecordId: bundleA.certificate._id,
      issuanceNumber: "ISS-SCHEMA-001",
      issuanceSequence: 1,
    }),
    /instituteId is required/
  );

  await assert.rejects(
    DocumentIssuance.create({
      instituteId: bundleA.institute._id,
      documentType: "certificate",
      sourceModel: "Certificate",
      issuanceNumber: "ISS-SCHEMA-002",
      issuanceSequence: 1,
    }),
    /sourceRecordId is required/
  );

  await assert.rejects(
    DocumentIssuance.create({
      instituteId: bundleA.institute._id,
      documentType: "marksheet",
      sourceModel: "Certificate",
      sourceRecordId: bundleA.certificate._id,
      issuanceNumber: "ISS-SCHEMA-003",
      issuanceSequence: 1,
    }),
    /not a valid enum value/
  );

  await assert.rejects(
    DocumentIssuance.create({
      instituteId: bundleA.institute._id,
      documentType: "studentIdCard",
      sourceModel: "Student",
      sourceRecordId: bundleA.student._id,
      issuanceNumber: "ISS-SCHEMA-004",
      issuanceSequence: 1,
    }),
    /not a valid enum value for path `sourceModel`/
  );

  await assert.rejects(
    DocumentIssuance.create({
      instituteId: bundleA.institute._id,
      documentType: "studentIdCard",
      sourceModel: "Certificate",
      sourceRecordId: bundleA.admission._id,
      issuanceNumber: "ISS-SCHEMA-004B",
      issuanceSequence: 1,
    }),
    /Invalid sourceModel "Certificate"/
  );

  await assert.rejects(
    DocumentIssuance.create({
      instituteId: bundleA.institute._id,
      documentType: "hallTicket",
      sourceModel: "HallTicket",
      sourceRecordId: bundleA.hallTicket._id,
      issuanceNumber: "ISS-SCHEMA-005",
      issuanceSequence: 1.5,
      artifact: { sha256Checksum: "not-a-hash" },
    })
  );

  const customUnique = `ISS-CUSTOM-${runId}`;
  await DocumentIssuance.create({
    instituteId: bundleA.institute._id,
    documentType: "certificate",
    sourceModel: "Certificate",
    sourceRecordId: bundleA.certificate._id,
    issuanceNumber: customUnique,
    issuanceSequence: 99,
  });

  await assert.rejects(
    DocumentIssuance.create({
      instituteId: bundleA.institute._id,
      documentType: "certificate",
      sourceModel: "Certificate",
      sourceRecordId: bundleA.certificate._id,
      issuanceNumber: customUnique,
      issuanceSequence: 100,
    }),
    (err) => err?.code === 11000
  );
});

test("Service supports all 5 source types (including admission-scoped studentIdCard), enforces idempotency, rejects foreign source records, and never creates DocumentVerification records", async () => {
  const idCardFirst = await issuanceService.createPendingIssuance({
    instituteId: bundleA.institute._id,
    documentType: "studentIdCard",
    sourceRecordId: bundleA.admission._id,
    issuedBy: bundleA.admin._id,
    idempotencyKey: `idc-${runId}-1`,
    designSnapshot: {
      documentDesignId: new mongoose.Types.ObjectId(),
      designSource: "documentDesign",
      designNameSnapshot: "Standard Portrait ID Card",
      designVersion: 3,
      orientation: "portrait",
      canvas: { width: 321, height: 510 },
      rendererVersion: "5.7.6",
    },
    sourceSnapshot: {
      extraSummary: {
        batchName: "Batch A",
        secretToken: "must-be-stripped",
        adminPassword: "must-be-stripped",
      },
    },
    originalFileName: "Student-ID-LDG-A-001.pdf",
  });

  assert.equal(idCardFirst.created, true);
  assert.equal(idCardFirst.idempotentReplay, false);
  assert.equal(idCardFirst.issuance.sourceModel, "StudentAdmission");
  assert.equal(idCardFirst.issuance.sourceDocumentNumber, "LDG-A-001");
  assert.equal(idCardFirst.issuance.issuanceSequence, 1);
  assert.match(idCardFirst.issuance.issuanceNumber, /^ISS-IDC-\d{4}-000001$/);
  assert.equal(
    idCardFirst.issuance.sourceSnapshot.extraSummary.secretToken,
    undefined
  );
  assert.equal(
    idCardFirst.issuance.sourceSnapshot.extraSummary.adminPassword,
    undefined
  );
  assert.equal(idCardFirst.issuance.sourceSnapshot.extraSummary.batchName, "Batch A");

  // Retry with same idempotencyKey replays without duplicate row
  const replay = await issuanceService.createPendingIssuance({
    instituteId: bundleA.institute._id,
    documentType: "studentIdCard",
    sourceRecordId: bundleA.admission._id,
    idempotencyKey: `idc-${runId}-1`,
  });
  assert.equal(replay.created, false);
  assert.equal(replay.idempotentReplay, true);
  assert.equal(replay.issuance.id, idCardFirst.issuance.id);

  // Reusing idempotencyKey for another source/type fails with 409
  await assert.rejects(
    issuanceService.createPendingIssuance({
      instituteId: bundleA.institute._id,
      documentType: "admissionForm",
      sourceRecordId: bundleA.admission._id,
      idempotencyKey: `idc-${runId}-1`,
    }),
    (err) => err.statusCode === 409
  );

  // Remaining 4 document types map accurately
  const receipt = await issuanceService.createPendingIssuance({
    instituteId: bundleA.institute._id,
    documentType: "paymentReceipt",
    sourceRecordId: bundleA.payment._id,
  });
  assert.equal(receipt.issuance.sourceModel, "Payment");
  assert.equal(receipt.issuance.sourceDocumentNumber, bundleA.payment.receipt_no);

  const admissionForm = await issuanceService.createPendingIssuance({
    instituteId: bundleA.institute._id,
    documentType: "admissionForm",
    sourceRecordId: bundleA.admission._id,
  });
  assert.equal(admissionForm.issuance.sourceModel, "StudentAdmission");

  const certIssuance = await issuanceService.createPendingIssuance({
    instituteId: bundleA.institute._id,
    documentType: "certificate",
    sourceRecordId: bundleA.certificate._id,
  });
  assert.equal(certIssuance.issuance.sourceModel, "Certificate");
  assert.equal(certIssuance.issuance.sourceDocumentNumber, bundleA.certificate.certificateNo);

  // Foreign institute source record rejected with 404
  await assert.rejects(
    issuanceService.createPendingIssuance({
      instituteId: bundleA.institute._id,
      documentType: "hallTicket",
      sourceRecordId: bundleB.hallTicket._id,
    }),
    (err) => err.statusCode === 404
  );

  assert.equal(await DocumentVerification.countDocuments({}), 0);
});

test("Supports multiple issuances, reissues, superseding, revocation, failed transitions, immutable snapshots, and private storageKey protection", async () => {
  // First Hall Ticket issuance
  const htFirstPending = await issuanceService.createPendingIssuance({
    instituteId: bundleA.institute._id,
    documentType: "hallTicket",
    sourceRecordId: bundleA.hallTicket._id,
    issuedBy: bundleA.admin._id,
    designSnapshot: {
      documentDesignId: new mongoose.Types.ObjectId(),
      designSource: "documentDesign",
      designNameSnapshot: "HT Design v1",
      designVersion: 1,
      orientation: "portrait",
      canvas: { width: 794, height: 1123 },
    },
  });

  const privateKey1 = `private/inst-a/hall-tickets/${runId}-1.pdf`;
  const checksum1 = sha256("hall-ticket-pdf-v1");
  const htFirstIssued = await issuanceService.markIssuanceIssued({
    instituteId: bundleA.institute._id,
    issuanceId: htFirstPending.issuance.id,
    artifact: {
      storageProvider: "r2_private",
      storageKey: privateKey1,
      storageStatus: "Stored",
      fileSizeBytes: 345120,
      sha256Checksum: checksum1,
      originalFileName: "Hall-Ticket-v1.pdf",
    },
  });

  assert.equal(htFirstIssued.status, "Issued");
  assert.equal(htFirstIssued.artifact.hasPrivateArtifact, true);
  assert.equal(htFirstIssued.artifact.sha256Checksum, checksum1);
  assert.equal("storageKey" in htFirstIssued.artifact, false);

  // Private storageKey is persisted privately and omitted from default DB queries
  const defaultDbDoc = await DocumentIssuance.findById(htFirstIssued.id).lean();
  assert.equal(defaultDbDoc.artifact.storageKey, undefined);
  const explicitKeyDoc = await DocumentIssuance.findById(htFirstIssued.id)
    .select("+artifact.storageKey")
    .lean();
  assert.equal(explicitKeyDoc.artifact.storageKey, privateKey1);

  // Second issuance as reissue superseding first on same HallTicket._id
  const htReissuePending = await issuanceService.createPendingIssuance({
    instituteId: bundleA.institute._id,
    documentType: "hallTicket",
    sourceRecordId: bundleA.hallTicket._id,
    reissueOf: htFirstIssued.id,
    supersedesIssuanceId: htFirstIssued.id,
    designSnapshot: {
      documentDesignId: new mongoose.Types.ObjectId(),
      designSource: "documentDesign",
      designNameSnapshot: "HT Design v2",
      designVersion: 2,
      orientation: "portrait",
      canvas: { width: 794, height: 1123 },
    },
  });

  assert.equal(htReissuePending.issuance.issuanceSequence, 2);
  assert.equal(htReissuePending.issuance.reissueOf, htFirstIssued.id);

  const htReissueIssued = await issuanceService.markIssuanceIssued({
    instituteId: bundleA.institute._id,
    issuanceId: htReissuePending.issuance.id,
    artifact: {
      storageProvider: "r2_private",
      storageKey: `private/inst-a/hall-tickets/${runId}-2.pdf`,
      storageStatus: "Stored",
      fileSizeBytes: 398210,
      sha256Checksum: sha256("hall-ticket-pdf-v2"),
      originalFileName: "Hall-Ticket-v2.pdf",
    },
  });
  assert.equal(htReissueIssued.status, "Issued");

  // Previous issuance is automatically Superseded while historical artifact & snapshots remain intact
  const oldAfterSupersede = await issuanceService.getIssuanceById({
    instituteId: bundleA.institute._id,
    issuanceId: htFirstIssued.id,
  });
  assert.equal(oldAfterSupersede.status, "Superseded");
  assert.equal(oldAfterSupersede.supersededByIssuanceId, htReissueIssued.id);
  assert.equal(oldAfterSupersede.designSnapshot.designNameSnapshot, "HT Design v1");
  assert.equal(oldAfterSupersede.artifact.sha256Checksum, checksum1);
  assert.equal(oldAfterSupersede.artifact.fileSizeBytes, 345120);

  // Revoke second issuance
  const revokedSecond = await issuanceService.revokeIssuance({
    instituteId: bundleA.institute._id,
    issuanceId: htReissueIssued.id,
    revokedBy: bundleA.admin._id,
    reason: "Schedule revised due to holiday.",
  });
  assert.equal(revokedSecond.status, "Revoked");
  assert.equal(revokedSecond.revocationReason, "Schedule revised due to holiday.");
  assert.equal(revokedSecond.artifact.sha256Checksum, sha256("hall-ticket-pdf-v2"));

  // Disallowed transitions fail with 409
  await assert.rejects(
    issuanceService.markIssuanceIssued({
      instituteId: bundleA.institute._id,
      issuanceId: revokedSecond.id,
      artifact: {
        storageProvider: "r2_private",
        storageKey: "k",
        storageStatus: "Stored",
        fileSizeBytes: 1000,
        sha256Checksum: sha256("x"),
      },
    }),
    (err) => err.statusCode === 409
  );

  // Failed issuance cannot become Issued
  const htFailedPending = await issuanceService.createPendingIssuance({
    instituteId: bundleA.institute._id,
    documentType: "hallTicket",
    sourceRecordId: bundleA.hallTicket._id,
  });
  assert.equal(htFailedPending.issuance.issuanceSequence, 3);

  const htFailed = await issuanceService.markIssuanceFailed({
    instituteId: bundleA.institute._id,
    issuanceId: htFailedPending.issuance.id,
    failureReason: "Storage upload timed out.",
  });
  assert.equal(htFailed.status, "Failed");
  assert.equal(htFailed.failureReason, "Storage upload timed out.");

  await assert.rejects(
    issuanceService.markIssuanceIssued({
      instituteId: bundleA.institute._id,
      issuanceId: htFailed.id,
      artifact: {
        storageProvider: "r2_private",
        storageKey: "k",
        storageStatus: "Stored",
        fileSizeBytes: 1000,
        sha256Checksum: sha256("y"),
      },
    }),
    (err) => err.statusCode === 409
  );
});

test("Concurrent issuances allocate monotonic sequences safely and concurrent idempotent retries yield single record", async () => {
  const parallelDifferent = await Promise.all(
    [1, 2, 3, 4, 5].map((idx) =>
      issuanceService.createPendingIssuance({
        instituteId: bundleA.institute._id,
        documentType: "admissionForm",
        sourceRecordId: bundleA.admission._id,
        idempotencyKey: `conc-adm-${runId}-${idx}`,
      })
    )
  );

  const sequences = parallelDifferent.map((r) => r.issuance.issuanceSequence);
  const numbers = parallelDifferent.map((r) => r.issuance.issuanceNumber);
  assert.equal(new Set(sequences).size, 5);
  assert.equal(new Set(numbers).size, 5);
  assert.ok(sequences.every((s) => Number.isInteger(s) && s >= 2));

  const sameKeyResults = await Promise.all(
    [1, 2, 3, 4].map(() =>
      issuanceService.createPendingIssuance({
        instituteId: bundleB.institute._id,
        documentType: "hallTicket",
        sourceRecordId: bundleB.hallTicket._id,
        idempotencyKey: `conc-same-${runId}`,
      })
    )
  );

  const uniqueIds = new Set(sameKeyResults.map((r) => r.issuance.id));
  assert.equal(uniqueIds.size, 1);
});

test("Admin history endpoints enforce auth, role authorization, tenant isolation, filtering, and zero storageKey leakage", async () => {
  const targetA = await issuanceService.createPendingIssuance({
    instituteId: bundleA.institute._id,
    documentType: "paymentReceipt",
    sourceRecordId: bundleA.payment._id,
    issuedBy: bundleA.admin._id,
  });
  const issuedA = await issuanceService.markIssuanceIssued({
    instituteId: bundleA.institute._id,
    issuanceId: targetA.issuance.id,
    artifact: {
      storageProvider: "r2_private",
      storageKey: `private/secret-receipt-key-${runId}.pdf`,
      storageStatus: "Stored",
      fileSizeBytes: 120000,
      sha256Checksum: sha256("receipt-pdf-bytes"),
      originalFileName: "Receipt-A.pdf",
    },
  });

  // Unauthenticated -> 401
  const noAuth = await request(bundleA.institute, "/api/document-issuances");
  assert.equal(noAuth.status, 401);

  // Student token -> 403
  const studentForbidden = await request(
    bundleA.institute,
    "/api/document-issuances",
    { token: studentTokenA }
  );
  assert.equal(studentForbidden.status, 403);

  // Institute A list filtered by documentType + status
  const listA = await request(
    bundleA.institute,
    "/api/document-issuances?documentType=paymentReceipt&status=Issued",
    { token: tokenA }
  );
  assert.equal(listA.status, 200);
  assert.equal(listA.data.success, true);
  assert.ok(listA.data.data.issuances.some((item) => item.id === issuedA.id));
  assert.equal(JSON.stringify(listA.data).includes("secret-receipt-key"), false);

  // Institute A detail lookup
  const detailA = await request(
    bundleA.institute,
    `/api/document-issuances/${issuedA.id}`,
    { token: tokenA }
  );
  assert.equal(detailA.status, 200);
  assert.equal(detailA.data.data.id, issuedA.id);
  assert.equal(detailA.data.data.artifact.hasPrivateArtifact, true);
  assert.equal("storageKey" in detailA.data.data.artifact, false);

  // Cross-institute access blocked even with spoofed query/headers -> 404
  const foreignDetail = await request(
    bundleB.institute,
    `/api/document-issuances/${issuedA.id}?instituteId=${bundleA.institute._id}`,
    {
      token: tokenB,
      headers: { "x-institute-id": String(bundleA.institute._id) },
    }
  );
  assert.equal(foreignDetail.status, 404);

  // Invalid ObjectId -> 400
  const invalidId = await request(
    bundleA.institute,
    "/api/document-issuances/not-an-id",
    { token: tokenA }
  );
  assert.equal(invalidId.status, 400);

  // Confirm zero DocumentVerification rows touched
  assert.equal(await DocumentVerification.countDocuments({}), 0);
});

test("Explicit supersedeIssuance and validateIssuanceTransition enforce strict graph and transition rules", async () => {
  assert.equal(
    issuanceService.validateIssuanceTransition("Pending", "Issued"),
    true
  );
  assert.equal(
    issuanceService.validateIssuanceTransition("Issued", "Revoked"),
    true
  );
  assert.throws(
    () => issuanceService.validateIssuanceTransition("Revoked", "Issued"),
    (err) => err.statusCode === 409
  );
  assert.throws(
    () => issuanceService.validateIssuanceTransition("Failed", "Issued"),
    (err) => err.statusCode === 409
  );

  const first = await issuanceService.createPendingIssuance({
    instituteId: bundleA.institute._id,
    documentType: "certificate",
    sourceRecordId: bundleA.certificate._id,
  });
  const firstIssued = await issuanceService.markIssuanceIssued({
    instituteId: bundleA.institute._id,
    issuanceId: first.issuance.id,
    artifact: {
      storageProvider: "mongodb_binary",
      storageKey: "cert-bin-1",
      storageStatus: "Stored",
      fileSizeBytes: 55000,
      sha256Checksum: sha256("cert-v1"),
    },
  });

  const replacementPending = await issuanceService.createPendingIssuance({
    instituteId: bundleA.institute._id,
    documentType: "certificate",
    sourceRecordId: bundleA.certificate._id,
  });

  // Pending replacement cannot supersede Issued record
  await assert.rejects(
    issuanceService.supersedeIssuance({
      instituteId: bundleA.institute._id,
      issuanceId: firstIssued.id,
      supersededByIssuanceId: replacementPending.issuance.id,
    }),
    (err) => err.statusCode === 409
  );

  const replacementIssued = await issuanceService.markIssuanceIssued({
    instituteId: bundleA.institute._id,
    issuanceId: replacementPending.issuance.id,
    artifact: {
      storageProvider: "mongodb_binary",
      storageKey: "cert-bin-2",
      storageStatus: "Stored",
      fileSizeBytes: 58000,
      sha256Checksum: sha256("cert-v2"),
    },
  });

  // Self-superseding rejected
  await assert.rejects(
    issuanceService.supersedeIssuance({
      instituteId: bundleA.institute._id,
      issuanceId: firstIssued.id,
      supersededByIssuanceId: firstIssued.id,
    }),
    (err) => err.statusCode === 400
  );

  // Explicit supersede succeeds once replacement is Issued
  const superseded = await issuanceService.supersedeIssuance({
    instituteId: bundleA.institute._id,
    issuanceId: firstIssued.id,
    supersededByIssuanceId: replacementIssued.id,
    supersededBy: bundleA.admin._id,
    reason: "Manual admin reissue approval.",
  });
  assert.equal(superseded.status, "Superseded");
  assert.equal(superseded.supersededByIssuanceId, replacementIssued.id);
  assert.equal(superseded.supersededReason, "Manual admin reissue approval.");
});
