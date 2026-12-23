import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_artifact_storage_test_${runId}`;
const mongodbUri =
  process.env.EMS_ARTIFACT_STORAGE_TEST_URI ||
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
    /^ems_artifact_storage_test_[a-z0-9_]+$/i.test(dbName),
    "Integration tests require a dedicated ems_artifact_storage_test_* database."
  );
};

assertIsolatedTestUri(mongodbUri);
process.env.MONGO_URI = mongodbUri;
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = `access-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.JWT_REFRESH_SECRET = `refresh-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.DOCUMENT_VERIFICATION_SECRET = `verify-${runId}-${crypto.randomBytes(20).toString("hex")}`;
delete process.env.EMS_DEV_INSTITUTE_ID;

const buildValidPdf = (label = "EMS-TEST-PDF") =>
  Buffer.from(
    `%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj\n% ${label}\nstartxref\n0\n%%EOF\n`,
    "latin1"
  );

const sha256 = (buffer) =>
  crypto.createHash("sha256").update(buffer).digest("hex");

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
let DocumentIssuance;
let DocumentIssuanceArtifact;
let DocumentVerification;
let issuanceService;
let storageService;
let bundleA;
let bundleB;
let tokenA;
let tokenB;
let studentTokenA;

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
          if (contentType.includes("application/pdf")) {
            data = buffer;
          } else if (contentType.includes("application/json")) {
            try {
              data = JSON.parse(buffer.toString("utf8"));
            } catch {
              data = buffer.toString("utf8");
            }
          } else {
            data = buffer.toString("utf8");
          }

          resolve({
            status: res.statusCode,
            headers: toFetchHeaders(res.headers),
            data,
          });
        });
      }
    );

    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
};

const createPdfFormData = ({
  buffer,
  filename = "issued-doc.pdf",
  mimeType = "application/pdf",
  extraFields = {},
} = {}) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(extraFields)) {
    form.append(key, String(value));
  }
  if (buffer !== undefined) {
    form.append("pdf", new Blob([buffer], { type: mimeType }), filename);
  }
  return form;
};

const createTenantBundle = async (key) => {
  const institute = await Institute.create({
    name: `Artifact Institute ${key.toUpperCase()} ${runId}`,
    slug: `artifact-${key}-${domainRunId}`,
    contactEmail: `${key}-${runId}@test.invalid`,
    databaseName: `artifact-${key}-${runId}`,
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
    instituteName: `Artifact Academy ${key.toUpperCase()}`,
  });

  const admin = await User.create({
    name: `Admin ${key.toUpperCase()}`,
    email: `admin-${key}-${runId}@test.invalid`,
    password: "ArtifactAdminPass!234",
    role: "admin",
    status: "active",
    instituteId: institute._id,
  });

  const student = await Student.create({
    rollNo: `ART-${key.toUpperCase()}-001`,
    firstName: `Student${key.toUpperCase()}`,
    surname: "Tester",
    fatherName: `Guardian${key.toUpperCase()}`,
    mobile: key === "a" ? "9830000001" : "9840000002",
    email: `student-${key}-${runId}@test.invalid`,
    status: "active",
    instituteId: institute._id,
  });

  const studentUser = await User.create({
    name: `Student User ${key.toUpperCase()}`,
    email: `student-user-${key}-${runId}@test.invalid`,
    password: "ArtifactStudentPass!234",
    role: "student",
    status: "active",
    studentRecord: student._id,
    instituteId: institute._id,
  });

  const course = await Course.create({
    courseTitle: `Cyber Security ${key.toUpperCase()}`,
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

  return { institute, admin, student, studentUser, admission };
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
  StudentAdmission = (await import("../src/models/StudentAdmission.js"))
    .default;
  DocumentIssuance = (await import("../src/models/DocumentIssuance.js"))
    .default;
  await DocumentIssuance.syncIndexes();
  DocumentIssuanceArtifact = (
    await import("../src/models/DocumentIssuanceArtifact.js")
  ).default;
  await DocumentIssuanceArtifact.syncIndexes();
  DocumentVerification = (await import("../src/models/DocumentVerification.js"))
    .default;
  issuanceService = await import("../src/services/documentIssuance.service.js");
  storageService = await import(
    "../src/services/documentIssuanceArtifactStorage.service.js"
  );

  const app = (await import("../src/app.js")).default;
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  bundleA = await createTenantBundle("a");
  bundleB = await createTenantBundle("b");
  tokenA = await loginUser(
    bundleA.institute,
    bundleA.admin.email,
    "ArtifactAdminPass!234",
    "admin"
  );
  tokenB = await loginUser(
    bundleB.institute,
    bundleB.admin.email,
    "ArtifactAdminPass!234",
    "admin"
  );
  studentTokenA = await loginUser(
    bundleA.institute,
    bundleA.studentUser.email,
    "ArtifactStudentPass!234",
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

test("Validates PDF signatures, size limits, and filename sanitization", async () => {
  assert.throws(
    () => storageService.validateDocumentIssuancePdfBuffer(Buffer.alloc(0)),
    (err) => err.statusCode === 400
  );
  assert.throws(
    () =>
      storageService.validateDocumentIssuancePdfBuffer(
        Buffer.from("not-a-pdf".repeat(20))
      ),
    (err) => err.statusCode === 400
  );
  assert.throws(
    () =>
      storageService.validateDocumentIssuancePdfBuffer(
        Buffer.from(`%PDF-1.4\n${"x".repeat(120)}`)
      ),
    (err) => err.statusCode === 400
  );
  assert.throws(
    () =>
      storageService.validateDocumentIssuancePdfBuffer(
        Buffer.alloc(storageService.MAX_DOCUMENT_ISSUANCE_PDF_SIZE + 1, 0x20)
      ),
    (err) => err.statusCode === 413
  );

  const sanitized = storageService.sanitizePdfFileName(
    '../../evil\\path"\r\n/My Card?.pdf',
    "ISS-SAFE"
  );
  assert.equal(sanitized.includes(".."), false);
  assert.equal(sanitized.includes("\r"), false);
  assert.equal(sanitized.endsWith(".pdf"), true);

  const pending = await issuanceService.createPendingIssuance({
    instituteId: bundleA.institute._id,
    documentType: "studentIdCard",
    sourceRecordId: bundleA.admission._id,
    issuedBy: bundleA.admin._id,
  });

  // HTTP multipart rejects non-PDF mime
  const nonPdfRes = await request(
    bundleA.institute,
    `/api/document-issuances/${pending.issuance.id}/artifact`,
    {
      token: tokenA,
      method: "POST",
      body: createPdfFormData({
        buffer: Buffer.from("plain text"),
        filename: "note.txt",
        mimeType: "text/plain",
      }),
    }
  );
  assert.equal(nonPdfRes.status, 400);

  // HTTP multipart rejects spoofed PDF content without %PDF- / %%EOF
  const badMagicRes = await request(
    bundleA.institute,
    `/api/document-issuances/${pending.issuance.id}/artifact`,
    {
      token: tokenA,
      method: "POST",
      body: createPdfFormData({
        buffer: Buffer.from("spoofed-content-not-pdf".repeat(10)),
        filename: "fake.pdf",
        mimeType: "application/pdf",
      }),
    }
  );
  assert.equal(badMagicRes.status, 400);

  // HTTP multipart rejects oversized PDF (> 10 MB) with 413
  const hugePdf = Buffer.alloc(
    storageService.MAX_DOCUMENT_ISSUANCE_PDF_SIZE + 1024,
    0x41
  );
  const oversizedRes = await request(
    bundleA.institute,
    `/api/document-issuances/${pending.issuance.id}/artifact`,
    {
      token: tokenA,
      method: "POST",
      body: createPdfFormData({
        buffer: hugePdf,
        filename: "huge.pdf",
        mimeType: "application/pdf",
      }),
    }
  );
  assert.equal(oversizedRes.status, 413);

  // Issuance remains Pending after all rejected uploads
  const stillPending = await issuanceService.getIssuanceById({
    instituteId: bundleA.institute._id,
    issuanceId: pending.issuance.id,
  });
  assert.equal(stillPending.status, "Pending");
});

test("Stores private PDF artifact atomically, transitions Pending->Issued, verifies SHA-256, streams with security headers, and hides storageKey/pdfData", async () => {
  const pending = await issuanceService.createPendingIssuance({
    instituteId: bundleA.institute._id,
    documentType: "admissionForm",
    sourceRecordId: bundleA.admission._id,
    issuedBy: bundleA.admin._id,
  });
  const pdfBuffer = buildValidPdf(`ADM-${runId}`);
  const expectedHash = sha256(pdfBuffer);

  // Streaming before upload fails with 409
  const preUploadStream = await request(
    bundleA.institute,
    `/api/document-issuances/${pending.issuance.id}/pdf`,
    { token: tokenA }
  );
  assert.equal(preUploadStream.status, 409);

  // Upload valid PDF with traversal filename attempt
  const uploadRes = await request(
    bundleA.institute,
    `/api/document-issuances/${pending.issuance.id}/artifact`,
    {
      token: tokenA,
      method: "POST",
      body: createPdfFormData({
        buffer: pdfBuffer,
        filename: "../../../Admission-Form-001.pdf",
      }),
    }
  );

  assert.equal(uploadRes.status, 200);
  assert.equal(uploadRes.data.success, true);
  assert.equal(uploadRes.data.data.status, "Issued");
  assert.equal(uploadRes.data.data.artifact.storageProvider, "mongodb_binary");
  assert.equal(uploadRes.data.data.artifact.storageStatus, "Stored");
  assert.equal(uploadRes.data.data.artifact.sha256Checksum, expectedHash);
  assert.equal(uploadRes.data.data.artifact.fileSizeBytes, pdfBuffer.length);
  assert.equal(uploadRes.data.data.artifact.originalFileName, "Admission-Form-001.pdf");
  assert.equal(uploadRes.data.data.artifact.hasPrivateArtifact, true);
  assert.equal("storageKey" in uploadRes.data.data.artifact, false);
  assert.equal("pdfData" in uploadRes.data.data.artifact, false);

  // Default DB queries omit pdfData binary & storageKey
  const defaultArtifactQuery = await DocumentIssuanceArtifact.findOne({
    instituteId: bundleA.institute._id,
    issuanceId: pending.issuance.id,
  }).lean();
  assert.equal(defaultArtifactQuery.pdfData, undefined);

  // Detail & list endpoints do not leak storageKey or pdfData
  const listRes = await request(bundleA.institute, "/api/document-issuances", {
    token: tokenA,
  });
  assert.equal(listRes.status, 200);
  const serializedList = JSON.stringify(listRes.data);
  assert.equal(serializedList.includes("mongodb_binary:"), false);
  assert.equal(serializedList.includes("pdfData"), false);

  const detailRes = await request(
    bundleA.institute,
    `/api/document-issuances/${pending.issuance.id}`,
    { token: tokenA }
  );
  assert.equal(detailRes.status, 200);
  assert.equal("storageKey" in detailRes.data.data.artifact, false);

  // Stream PDF and verify exact security headers & binary identity
  const streamRes = await request(
    bundleA.institute,
    `/api/document-issuances/${pending.issuance.id}/pdf`,
    { token: tokenA }
  );
  assert.equal(streamRes.status, 200);
  assert.equal(streamRes.headers.get("content-type"), "application/pdf");
  assert.equal(streamRes.headers.get("x-content-type-options"), "nosniff");
  assert.equal(streamRes.headers.get("cache-control"), "private, no-store");
  assert.equal(
    streamRes.headers.get("content-disposition"),
    'inline; filename="Admission-Form-001.pdf"'
  );
  assert.equal(Buffer.compare(streamRes.data, pdfBuffer), 0);

  // Duplicate upload rejected with 409 without mutating original checksum
  const duplicateRes = await request(
    bundleA.institute,
    `/api/document-issuances/${pending.issuance.id}/artifact`,
    {
      token: tokenA,
      method: "POST",
      body: createPdfFormData({ buffer: buildValidPdf("DIFFERENT-PDF") }),
    }
  );
  assert.equal(duplicateRes.status, 409);

  const afterDup = await issuanceService.getIssuanceById({
    instituteId: bundleA.institute._id,
    issuanceId: pending.issuance.id,
  });
  assert.equal(afterDup.artifact.sha256Checksum, expectedHash);
  assert.equal(await DocumentVerification.countDocuments({}), 0);
});

test("Rejects uploads to Issued, Revoked, Failed, Superseded, missing, or foreign-institute issuances and enforces auth/spoof protection", async () => {
  const pendingA = await issuanceService.createPendingIssuance({
    instituteId: bundleA.institute._id,
    documentType: "studentIdCard",
    sourceRecordId: bundleA.admission._id,
  });

  // Unauthenticated -> 401
  const noAuthUpload = await request(
    bundleA.institute,
    `/api/document-issuances/${pendingA.issuance.id}/artifact`,
    {
      method: "POST",
      body: createPdfFormData({ buffer: buildValidPdf("UNAUTH") }),
    }
  );
  assert.equal(noAuthUpload.status, 401);

  const noAuthStream = await request(
    bundleA.institute,
    `/api/document-issuances/${pendingA.issuance.id}/pdf`
  );
  assert.equal(noAuthStream.status, 401);

  // Student role -> 403
  const studentUpload = await request(
    bundleA.institute,
    `/api/document-issuances/${pendingA.issuance.id}/artifact`,
    {
      token: studentTokenA,
      method: "POST",
      body: createPdfFormData({ buffer: buildValidPdf("STUDENT") }),
    }
  );
  assert.equal(studentUpload.status, 403);

  const studentStream = await request(
    bundleA.institute,
    `/api/document-issuances/${pendingA.issuance.id}/pdf`,
    { token: studentTokenA }
  );
  assert.equal(studentStream.status, 403);

  // Foreign institute admin with spoofed instituteId in header, query & multipart body -> 404
  const crossUpload = await request(
    bundleB.institute,
    `/api/document-issuances/${pendingA.issuance.id}/artifact?instituteId=${bundleA.institute._id}`,
    {
      token: tokenB,
      method: "POST",
      headers: { "x-institute-id": String(bundleA.institute._id) },
      body: createPdfFormData({
        buffer: buildValidPdf("CROSS"),
        extraFields: { instituteId: String(bundleA.institute._id) },
      }),
    }
  );
  assert.equal(crossUpload.status, 404);

  // Finalize pendingA then test cross-institute stream -> 404
  await storageService.storeDocumentIssuancePdf({
    instituteId: bundleA.institute._id,
    issuanceId: pendingA.issuance.id,
    buffer: buildValidPdf("FINAL-A"),
    uploadedBy: bundleA.admin._id,
  });

  const crossStream = await request(
    bundleB.institute,
    `/api/document-issuances/${pendingA.issuance.id}/pdf?instituteId=${bundleA.institute._id}`,
    {
      token: tokenB,
      headers: { "x-institute-id": String(bundleA.institute._id) },
    }
  );
  assert.equal(crossStream.status, 404);

  // Missing issuance -> 404
  const missingId = new mongoose.Types.ObjectId();
  const missingUpload = await request(
    bundleA.institute,
    `/api/document-issuances/${missingId}/artifact`,
    {
      token: tokenA,
      method: "POST",
      body: createPdfFormData({ buffer: buildValidPdf("MISSING") }),
    }
  );
  assert.equal(missingUpload.status, 404);

  // Failed issuance rejects upload -> 409
  const pendingFailed = await issuanceService.createPendingIssuance({
    instituteId: bundleA.institute._id,
    documentType: "studentIdCard",
    sourceRecordId: bundleA.admission._id,
  });
  await issuanceService.markIssuanceFailed({
    instituteId: bundleA.institute._id,
    issuanceId: pendingFailed.issuance.id,
    failureReason: "Cancelled before render.",
  });
  const uploadFailed = await request(
    bundleA.institute,
    `/api/document-issuances/${pendingFailed.issuance.id}/artifact`,
    {
      token: tokenA,
      method: "POST",
      body: createPdfFormData({ buffer: buildValidPdf("FAILED") }),
    }
  );
  assert.equal(uploadFailed.status, 409);

  // Revoked issuance rejects upload -> 409
  await issuanceService.revokeIssuance({
    instituteId: bundleA.institute._id,
    issuanceId: pendingA.issuance.id,
    revokedBy: bundleA.admin._id,
    reason: "Data correction required.",
  });
  const uploadRevoked = await request(
    bundleA.institute,
    `/api/document-issuances/${pendingA.issuance.id}/artifact`,
    {
      token: tokenA,
      method: "POST",
      body: createPdfFormData({ buffer: buildValidPdf("REVOKED") }),
    }
  );
  assert.equal(uploadRevoked.status, 409);

  // Superseded issuance rejects upload -> 409
  const firstPending = await issuanceService.createPendingIssuance({
    instituteId: bundleB.institute._id,
    documentType: "studentIdCard",
    sourceRecordId: bundleB.admission._id,
  });
  const firstIssued = await storageService.storeDocumentIssuancePdf({
    instituteId: bundleB.institute._id,
    issuanceId: firstPending.issuance.id,
    buffer: buildValidPdf("SUP-1"),
  });
  const secondPending = await issuanceService.createPendingIssuance({
    instituteId: bundleB.institute._id,
    documentType: "studentIdCard",
    sourceRecordId: bundleB.admission._id,
    supersedesIssuanceId: firstIssued.id,
  });
  await storageService.storeDocumentIssuancePdf({
    instituteId: bundleB.institute._id,
    issuanceId: secondPending.issuance.id,
    buffer: buildValidPdf("SUP-2"),
  });

  const uploadSuperseded = await request(
    bundleB.institute,
    `/api/document-issuances/${firstIssued.id}/artifact`,
    {
      token: tokenB,
      method: "POST",
      body: createPdfFormData({ buffer: buildValidPdf("SUP-OVERWRITE") }),
    }
  );
  assert.equal(uploadSuperseded.status, 409);
});

test("Detects checksum tampering and missing binary artifacts during streaming, and cleans up interrupted uploads safely", async () => {
  const pending = await issuanceService.createPendingIssuance({
    instituteId: bundleA.institute._id,
    documentType: "admissionForm",
    sourceRecordId: bundleA.admission._id,
  });
  const originalPdf = buildValidPdf("TAMPER-TEST");
  await storageService.storeDocumentIssuancePdf({
    instituteId: bundleA.institute._id,
    issuanceId: pending.issuance.id,
    buffer: originalPdf,
  });

  // Historical Issued PDF artifact cannot be deleted without force
  await assert.rejects(
    storageService.deleteDocumentIssuancePdf({
      instituteId: bundleA.institute._id,
      issuanceId: pending.issuance.id,
    }),
    (err) => err.statusCode === 409
  );

  // Corrupt stored binary -> streaming rejects with 500
  const corruptedPdf = buildValidPdf("TAMPER-MOD!");
  await DocumentIssuanceArtifact.updateOne(
    { instituteId: bundleA.institute._id, issuanceId: pending.issuance.id },
    { $set: { pdfData: corruptedPdf } }
  );

  const tamperedStreamRes = await request(
    bundleA.institute,
    `/api/document-issuances/${pending.issuance.id}/pdf`,
    { token: tokenA }
  );
  assert.equal(tamperedStreamRes.status, 500);

  // Delete binary behind ledger's back -> streaming rejects with 404
  await DocumentIssuanceArtifact.deleteOne({
    instituteId: bundleA.institute._id,
    issuanceId: pending.issuance.id,
  });
  const missingBinaryStreamRes = await request(
    bundleA.institute,
    `/api/document-issuances/${pending.issuance.id}/pdf`,
    { token: tokenA }
  );
  assert.equal(missingBinaryStreamRes.status, 404);

  // Interrupted upload / lifecycle failure rolls back orphaned artifact and never marks Issued
  const interruptedPending = await issuanceService.createPendingIssuance({
    instituteId: bundleA.institute._id,
    documentType: "admissionForm",
    sourceRecordId: bundleA.admission._id,
  });

  const failingLifecycleStorage =
    storageService.createDocumentIssuanceArtifactStorageService({
      markIssuanceIssuedFn: async () => {
        throw new Error("Simulated lifecycle DB failure");
      },
    });

  await assert.rejects(
    failingLifecycleStorage.storeDocumentIssuancePdf({
      instituteId: bundleA.institute._id,
      issuanceId: interruptedPending.issuance.id,
      buffer: buildValidPdf("INTERRUPTED"),
    }),
    /Simulated lifecycle DB failure/
  );

  const orphanArtifact = await DocumentIssuanceArtifact.findOne({
    instituteId: bundleA.institute._id,
    issuanceId: interruptedPending.issuance.id,
  }).lean();
  assert.equal(orphanArtifact, null);

  const postFailureIssuance = await issuanceService.getIssuanceById({
    instituteId: bundleA.institute._id,
    issuanceId: interruptedPending.issuance.id,
  });
  assert.equal(postFailureIssuance.status, "Pending");
  assert.equal(postFailureIssuance.artifact.storageStatus, "Failed");

  // Retry succeeds cleanly once lifecycle recovers!
  const recovered = await storageService.storeDocumentIssuancePdf({
    instituteId: bundleA.institute._id,
    issuanceId: interruptedPending.issuance.id,
    buffer: buildValidPdf("RECOVERED"),
  });
  assert.equal(recovered.status, "Issued");
  assert.equal(recovered.artifact.storageStatus, "Stored");

  // Simulated artifact DB storage write failure marks storageStatus Failed and preserves Pending
  const storageFailPending = await issuanceService.createPendingIssuance({
    instituteId: bundleA.institute._id,
    documentType: "admissionForm",
    sourceRecordId: bundleA.admission._id,
  });
  const failingDbStorage =
    storageService.createDocumentIssuanceArtifactStorageService({
      DocumentIssuanceArtifactModel: {
        findOne: () => ({ select: () => ({ lean: async () => null }) }),
        findOneAndUpdate: () => ({
          select: () => ({
            lean: async () => {
              throw new Error("Simulated MongoDB binary write error");
            },
          }),
        }),
      },
    });
  await assert.rejects(
    failingDbStorage.storeDocumentIssuancePdf({
      instituteId: bundleA.institute._id,
      issuanceId: storageFailPending.issuance.id,
      buffer: buildValidPdf("STORAGE-FAIL"),
    }),
    /Simulated MongoDB binary write error/
  );
  const afterStorageFail = await issuanceService.getIssuanceById({
    instituteId: bundleA.institute._id,
    issuanceId: storageFailPending.issuance.id,
  });
  assert.equal(afterStorageFail.status, "Pending");
  assert.equal(afterStorageFail.artifact.storageStatus, "Failed");
});
