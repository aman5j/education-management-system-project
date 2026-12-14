import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_admission_payment_test_${runId}`;

const MONGOD_CANDIDATES = [
  process.env.EMS_TEST_MONGOD_PATH,
  "C:\\Program Files\\MongoDB\\Server\\7.0\\bin\\mongod.exe",
  "mongod",
].filter(Boolean);

const findFreePort = () =>
  new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });

const resolveMongodBinary = () => {
  for (const candidate of MONGOD_CANDIDATES) {
    if (candidate === "mongod" || fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error("Could not locate mongod binary for isolated replica-set tests.");
};

const assertIsolatedTestUri = (uri) => {
  const parsed = new URL(uri);
  const host = parsed.hostname.toLowerCase();
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));

  assert.ok(
    ["127.0.0.1", "localhost", "::1"].includes(host),
    "Integration tests only accept a local MongoDB server."
  );
  assert.ok(
    /^ems_admission_payment_test_[a-z0-9_]+$/i.test(dbName),
    "Integration tests require a dedicated ems_admission_payment_test_* database."
  );
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let mongodProcess;
let tempDbDir;
let rsPort;
let mongodbUri;

let mongoose;
let server;
let baseUrl;
let Institute;
let InstituteSettings;
let Role;
let User;
let Student;
let Course;
let Batch;
let StudentAdmission;
let Payment;
let DocumentDesign;
let DocumentIssuance;
let createAccessToken;
let auditInstituteAdmissionLedgers;
let createAdmissionController;

let tenantA;
let tenantB;
let injectPaymentSaveError = null;

const startEphemeralReplicaSet = async (mongooseLib) => {
  rsPort = await findFreePort();
  tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), "ems-adm-pay-rs-"));
  const mongodBin = resolveMongodBinary();

  let logs = "";
  let exited = false;
  mongodProcess = spawn(
    mongodBin,
    [
      "--port",
      String(rsPort),
      "--dbpath",
      tempDbDir,
      "--replSet",
      "rsAdmPayTest",
      "--bind_ip",
      "127.0.0.1",
    ],
    { stdio: ["ignore", "pipe", "pipe"] }
  );

  mongodProcess.stdout.on("data", (chunk) => {
    logs += chunk.toString();
  });
  mongodProcess.stderr.on("data", (chunk) => {
    logs += chunk.toString();
  });
  mongodProcess.on("exit", () => {
    exited = true;
  });

  let adminConn = null;
  for (let i = 0; i < 50; i += 1) {
    if (exited) break;
    try {
      adminConn = await mongooseLib
        .createConnection(
          `mongodb://127.0.0.1:${rsPort}/admin?directConnection=true`,
          { serverSelectionTimeoutMS: 500 }
        )
        .asPromise();
      break;
    } catch {
      await wait(250);
    }
  }

  if (!adminConn) {
    throw new Error(
      `Failed to start ephemeral test replica set mongod: ${logs.slice(-600)}`
    );
  }

  try {
    await adminConn.db.admin().command({
      replSetInitiate: {
        _id: "rsAdmPayTest",
        members: [{ _id: 0, host: `127.0.0.1:${rsPort}` }],
      },
    });

    let primaryReady = false;
    for (let i = 0; i < 40; i += 1) {
      const hello = await adminConn.db.admin().command({ hello: 1 });
      if (hello.isWritablePrimary) {
        primaryReady = true;
        break;
      }
      await wait(250);
    }

    assert.ok(primaryReady, "Ephemeral test replica set did not elect primary.");
  } finally {
    await adminConn.close();
  }

  return `mongodb://127.0.0.1:${rsPort}/${databaseName}?replicaSet=rsAdmPayTest&directConnection=true`;
};

const request = async (
  institute,
  route,
  { token, method = "GET", body, headers = {} } = {}
) => {
  const reqHeaders = {
    ...(institute?.domain ? { origin: `http://${institute.domain}` } : {}),
    ...headers,
  };
  if (token) reqHeaders.authorization = `Bearer ${token}`;

  let payload;
  if (body !== undefined) {
    reqHeaders["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }

  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers: reqHeaders,
    body: payload,
  });

  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await response.json()
    : await response.text();

  return { status: response.status, data };
};

const createTenantBundle = async (key) => {
  const institute = await Institute.create({
    name: `Admission Ledger Institute ${key.toUpperCase()} ${runId}`,
    slug: `adm-ledger-${key}-${domainRunId}`,
    contactEmail: `${key}-${runId}@test.invalid`,
    databaseName: `adm-ledger-${key}-${runId}`,
    domain: `${key}-${domainRunId}.test.invalid`,
    status: "active",
    provisioningStatus: "ready",
  });

  await InstituteSettings.create({
    key: "default",
    instituteId: institute._id,
    instituteName: `Ledger Academy ${key.toUpperCase()}`,
    designation: `Reg-${key.toUpperCase()}`,
  });

  const adminUser = await User.create({
    name: `Admin ${key.toUpperCase()}`,
    email: `admin-${key}-${runId}@test.invalid`,
    password: "AdmissionLedgerPass!234",
    role: "admin",
    status: "active",
    instituteId: institute._id,
  });

  const staffAdmissionRole = await Role.create({
    name: `admissions_staff_${key}`,
    label: `Admissions Staff ${key.toUpperCase()}`,
    permissions: [
      "admissions.view",
      "admissions.create",
      "admissions.update",
      "payments.view",
      "payments.manage",
    ],
    isActive: true,
    instituteId: institute._id,
  });

  const staffReadOnlyRole = await Role.create({
    name: `read_only_staff_${key}`,
    label: `Read Only Staff ${key.toUpperCase()}`,
    permissions: ["admissions.view", "payments.view"],
    isActive: true,
    instituteId: institute._id,
  });

  const staffFullUser = await User.create({
    name: `Staff Full ${key.toUpperCase()}`,
    email: `staff-full-${key}-${runId}@test.invalid`,
    password: "AdmissionLedgerPass!234",
    role: "staff",
    assignedRole: staffAdmissionRole._id,
    status: "active",
    instituteId: institute._id,
  });

  const staffReadUser = await User.create({
    name: `Staff Read ${key.toUpperCase()}`,
    email: `staff-read-${key}-${runId}@test.invalid`,
    password: "AdmissionLedgerPass!234",
    role: "staff",
    assignedRole: staffReadOnlyRole._id,
    status: "active",
    instituteId: institute._id,
  });

  const student1 = await Student.create({
    rollNo: `LED-${key.toUpperCase()}-01`,
    firstName: `Aarav${key.toUpperCase()}`,
    surname: "Verma",
    mobile: key === "a" ? "9811111101" : "9822222201",
    email: `student1-${key}-${runId}@test.invalid`,
    status: "active",
    instituteId: institute._id,
  });

  const student2 = await Student.create({
    rollNo: `LED-${key.toUpperCase()}-02`,
    firstName: `Diya${key.toUpperCase()}`,
    surname: "Sharma",
    mobile: key === "a" ? "9811111102" : "9822222202",
    email: `student2-${key}-${runId}@test.invalid`,
    status: "active",
    instituteId: institute._id,
  });

  const student1User = await User.create({
    name: `Student1 ${key.toUpperCase()}`,
    email: `student1-${key}-${runId}@test.invalid`,
    password: "AdmissionLedgerPass!234",
    role: "student",
    status: "active",
    instituteId: institute._id,
    studentRecord: student1._id,
  });

  const course = await Course.create({
    courseTitle: `Full Stack ${key.toUpperCase()}`,
    courseType: "Offline",
    duration: 6,
    durationUnit: "Months",
    mrp: 15000,
    price: 10000,
    status: "Published",
    instituteId: institute._id,
  });

  const batch = await Batch.create({
    course_id: course._id,
    batch_name: `Morning ${key.toUpperCase()}`,
    max_seats: 30,
    available_seats: 29,
    status: "Ongoing",
    instituteId: institute._id,
  });

  const paymentReceiptDesign = await DocumentDesign.create({
    instituteId: institute._id,
    documentType: "paymentReceipt",
    name: `Receipt Design ${key.toUpperCase()}`,
    orientation: "portrait",
    canvas: { width: 794, height: 1123 },
    status: "Active",
    isDefault: true,
    version: 1,
    layout: {
      backgroundColor: "#ffffff",
      fabric: {
        version: "6.7.1",
        objects: [
          {
            type: "i-text",
            left: 40,
            top: 40,
            text: "{{payment.receiptNo}}",
            dynamicFieldToken: "{{payment.receiptNo}}",
          },
          {
            type: "rect",
            left: 600,
            top: 40,
            width: 120,
            height: 120,
            dynamicFieldToken: "{{verification.qr}}",
            isVerificationQr: true,
          },
        ],
      },
    },
  });

  return {
    institute,
    adminUser,
    adminToken: createAccessToken(adminUser),
    staffFullToken: createAccessToken(staffFullUser),
    staffReadToken: createAccessToken(staffReadUser),
    student1,
    student2,
    student1Token: createAccessToken(student1User),
    course,
    batch,
    paymentReceiptDesign,
  };
};

before(async () => {
  mongoose = (await import("mongoose")).default;
  mongodbUri = await startEphemeralReplicaSet(mongoose);
  assertIsolatedTestUri(mongodbUri);

  process.env.MONGO_URI = mongodbUri;
  process.env.NODE_ENV = "test";
  process.env.JWT_ACCESS_SECRET = `access-${runId}-${crypto.randomBytes(20).toString("hex")}`;
  process.env.JWT_REFRESH_SECRET = `refresh-${runId}-${crypto.randomBytes(20).toString("hex")}`;
  process.env.DOCUMENT_VERIFICATION_SECRET = `verify-${runId}-${crypto.randomBytes(20).toString("hex")}`;
  delete process.env.EMS_DEV_INSTITUTE_ID;

  await mongoose.connect(mongodbUri, { serverSelectionTimeoutMS: 5000 });

  Institute = (await import("../src/models/Institute.js")).default(
    mongoose.connection
  );
  InstituteSettings = (await import("../src/models/InstituteSettings.js"))
    .default;
  Role = (await import("../src/models/Role.js")).default;
  User = (await import("../src/models/User.js")).default;
  Student = (await import("../src/models/Student.js")).default;
  Course = (await import("../src/models/Course.js")).default;
  Batch = (await import("../src/models/Batch.js")).default;
  StudentAdmission = (await import("../src/models/StudentAdmission.js"))
    .default;
  Payment = (await import("../src/models/Payment.js")).default;
  DocumentDesign = (await import("../src/models/DocumentDesign.js")).default;
  DocumentIssuance = (await import("../src/models/DocumentIssuance.js"))
    .default;
  ({ createAccessToken } = await import("../src/utils/auth.js"));
  ({ auditInstituteAdmissionLedgers } = await import(
    "../src/services/admissionLedger.service.js"
  ));
  ({ createAdmission: createAdmissionController } = await import(
    "../src/controllers/admission.controller.js"
  ));

  // Wrap Payment.create in test runtime to simulate mid-transaction failure
  // when injectPaymentSaveError is explicitly armed by Test 10.
  const originalPaymentCreate = Payment.create.bind(Payment);
  Payment.create = async (...args) => {
    if (injectPaymentSaveError) {
      const msg = injectPaymentSaveError;
      injectPaymentSaveError = null;
      throw new Error(msg);
    }
    return originalPaymentCreate(...args);
  };

  await Promise.all([
    StudentAdmission.init(),
    Payment.init(),
    Student.init(),
    DocumentDesign.init(),
    DocumentIssuance.init(),
  ]);

  const app = (await import("../src/app.js")).default;
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  tenantA = await createTenantBundle("a");
  tenantB = await createTenantBundle("b");
});

after(async () => {
  if (server?.listening) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (mongoose?.connection?.readyState) {
    await mongoose.connection.dropDatabase().catch(() => {});
    await mongoose.connection.db
      ?.admin()
      .command({ shutdown: 1, force: true })
      .catch(() => {});
    await mongoose.disconnect().catch(() => {});
  }
  if (mongodProcess && !mongodProcess.killed) {
    await Promise.race([
      new Promise((resolve) => mongodProcess.once("exit", resolve)),
      wait(3000),
    ]);
    if (!mongodProcess.killed) {
      mongodProcess.kill();
      await wait(500);
    }
  }
  if (tempDbDir) {
    try {
      fs.rmSync(tempDbDir, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 250,
      });
    } catch {
      // Ignore transient Windows file lock after test DB drop
    }
  }
});

test("1. Admission with zero paid amount creates no Payment", async () => {
  const res = await request(tenantA.institute, "/api/admissions", {
    token: tenantA.adminToken,
    method: "POST",
    body: {
      student_id: String(tenantA.student1._id),
      course_id: String(tenantA.course._id),
      batch_id: String(tenantA.batch._id),
      course_fee: 10000,
      discount_type: "Amount",
      discount_value: 500,
      is_gst_taken: false,
      gst_amount: 0,
      admission_fee: 500,
      paid_amount: 0,
      admission_date: "2026-12-10",
      idempotency_key: `zero-paid-${runId}`,
    },
  });

  assert.equal(res.status, 201);
  assert.equal(res.data.success, true);
  assert.equal(res.data.data.final_amount, 10000);
  assert.equal(res.data.data.paid_amount, 0);
  assert.equal(res.data.data.remaining_amount, 10000);

  const payments = await Payment.find({
    instituteId: tenantA.institute._id,
    admission_id: res.data.data._id,
  });
  assert.equal(payments.length, 0);
});

test("2-5. Admission with initial payment creates one Verified Payment visible everywhere with server receipt, mode & date", async () => {
  const paymentDate = "2026-12-14";
  const res = await request(tenantA.institute, "/api/admissions", {
    token: tenantA.staffFullToken,
    method: "POST",
    body: {
      instituteId: String(tenantB.institute._id), // forged tenant
      student_id: String(tenantA.student1._id),
      course_id: String(tenantA.course._id),
      batch_id: String(tenantA.batch._id),
      course_fee: 10000,
      discount_type: "Percentage",
      discount_value: 10,
      is_gst_taken: true,
      gst_amount: 1620,
      admission_fee: 380,
      paid_amount: 4000,
      payment_mode: "UPI",
      payment_date: paymentDate,
      receipt_no: "FORGED-RCP-999", // must be ignored
      status: "Active",
      admission_date: "2026-12-14",
      idempotency_key: `initial-paid-${runId}`,
    },
  });

  assert.equal(res.status, 201);
  const admission = res.data.data;
  assert.equal(String(admission.instituteId), String(tenantA.institute._id));
  assert.equal(admission.final_amount, 11000);
  assert.equal(admission.paid_amount, 4000);
  assert.equal(admission.remaining_amount, 7000);

  const payments = await Payment.find({
    instituteId: tenantA.institute._id,
    admission_id: admission._id,
  });
  assert.equal(payments.length, 1);

  const initialPayment = payments[0];
  assert.equal(initialPayment.status, "Verified");
  assert.equal(initialPayment.amount, 4000);
  assert.equal(initialPayment.payment_mode, "UPI");
  assert.equal(
    new Date(initialPayment.payment_date).toISOString().slice(0, 10),
    paymentDate
  );
  assert.match(initialPayment.receipt_no, /^RCP-\d{8}-[A-F0-9]{8}$/);
  assert.notEqual(initialPayment.receipt_no, "FORGED-RCP-999");
  assert.equal(initialPayment.is_initial_payment, true);
  assert.match(initialPayment.notes, /Initial admission payment/i);

  // Appears in Manage Payments
  const listRes = await request(tenantA.institute, "/api/payments", {
    token: tenantA.adminToken,
  });
  assert.equal(listRes.status, 200);
  const foundInList = listRes.data.data.payments.find(
    (p) => String(p._id) === String(initialPayment._id)
  );
  assert.ok(foundInList, "Initial payment must appear in Manage Payments");

  // Appears in Student Payment History
  const historyRes = await request(
    tenantA.institute,
    `/api/payments/student/${tenantA.student1._id}`,
    { token: tenantA.student1Token }
  );
  assert.equal(historyRes.status, 200);
  assert.ok(
    historyRes.data.data.payments.some(
      (p) => String(p._id) === String(initialPayment._id)
    )
  );

  // Appears in View Payment
  const viewRes = await request(
    tenantA.institute,
    `/api/payments/${initialPayment._id}`,
    { token: tenantA.adminToken }
  );
  assert.equal(viewRes.status, 200);
  assert.equal(viewRes.data.data.receipt_no, initialPayment.receipt_no);
  assert.equal(viewRes.data.data.admission_id.paid_amount, 4000);

  // Appears in Admission summary
  const admDetailRes = await request(
    tenantA.institute,
    `/api/admissions/${admission._id}`,
    { token: tenantA.adminToken }
  );
  assert.equal(admDetailRes.status, 200);
  assert.equal(admDetailRes.data.data.paid_amount, 4000);
  assert.equal(admDetailRes.data.data.remaining_amount, 7000);
});

test("6. Repeated and concurrent submissions do not create duplicate initial payments", async () => {
  const key = `idem-double-click-${runId}`;
  const payload = {
    student_id: String(tenantA.student2._id),
    course_id: String(tenantA.course._id),
    batch_id: String(tenantA.batch._id),
    course_fee: 8000,
    paid_amount: 2500,
    payment_mode: "Card",
    payment_date: "2026-12-14",
    admission_date: "2026-12-14",
    idempotency_key: key,
  };

  // Concurrent double-submit
  const [r1, r2] = await Promise.all([
    request(tenantA.institute, "/api/admissions", {
      token: tenantA.adminToken,
      method: "POST",
      body: payload,
    }),
    request(tenantA.institute, "/api/admissions", {
      token: tenantA.adminToken,
      method: "POST",
      body: payload,
    }),
  ]);

  assert.ok([200, 201].includes(r1.status));
  assert.ok([200, 201].includes(r2.status));
  assert.equal(String(r1.data.data._id), String(r2.data.data._id));

  // Sequential retry
  const r3 = await request(tenantA.institute, "/api/admissions", {
    token: tenantA.adminToken,
    method: "POST",
    body: payload,
  });
  assert.equal(r3.status, 200);
  assert.equal(r3.data.idempotentReplay, true);
  assert.equal(String(r3.data.data._id), String(r1.data.data._id));

  const payments = await Payment.find({
    instituteId: tenantA.institute._id,
    admission_id: r1.data.data._id,
  });
  assert.equal(payments.length, 1);

  // DB-level unique partial index rejects a second initial payment for the same admission
  await assert.rejects(
    Payment.create({
      instituteId: tenantA.institute._id,
      student_id: tenantA.student2._id,
      admission_id: r1.data.data._id,
      amount: 500,
      payment_date: new Date("2026-12-14T00:00:00.000Z"),
      payment_mode: "Cash",
      receipt_no: `RCP-TEST-DUP-${runId.slice(-6)}`.toUpperCase(),
      status: "Verified",
      is_initial_payment: true,
    }),
    (err) => err?.code === 11000
  );

  // Reusing the same idempotency_key for a different admission payload is rejected
  const mismatchRetry = await request(tenantA.institute, "/api/admissions", {
    token: tenantA.adminToken,
    method: "POST",
    body: { ...payload, course_fee: 9500 },
  });
  assert.equal(mismatchRetry.status, 409);
});

test("7-9. Invalid payment mode, missing payment mode/date, and paid_amount > final_amount are rejected", async () => {
  const baseBody = {
    student_id: String(tenantA.student1._id),
    course_id: String(tenantA.course._id),
    batch_id: String(tenantA.batch._id),
    course_fee: 5000,
    admission_date: "2026-12-14",
  };

  const invalidMode = await request(tenantA.institute, "/api/admissions", {
    token: tenantA.adminToken,
    method: "POST",
    body: {
      ...baseBody,
      paid_amount: 1000,
      payment_mode: "Bitcoin",
      payment_date: "2026-12-14",
    },
  });
  assert.ok([400, 422].includes(invalidMode.status));

  const missingMode = await request(tenantA.institute, "/api/admissions", {
    token: tenantA.adminToken,
    method: "POST",
    body: {
      ...baseBody,
      paid_amount: 1000,
      payment_date: "2026-12-14",
    },
  });
  assert.ok([400, 422].includes(missingMode.status));

  const missingDate = await request(tenantA.institute, "/api/admissions", {
    token: tenantA.adminToken,
    method: "POST",
    body: {
      ...baseBody,
      paid_amount: 1000,
      payment_mode: "Cash",
    },
  });
  assert.ok([400, 422].includes(missingDate.status));

  const overpaid = await request(tenantA.institute, "/api/admissions", {
    token: tenantA.adminToken,
    method: "POST",
    body: {
      ...baseBody,
      final_amount: 999999, // forged client final_amount must be ignored
      paid_amount: 5001,
      payment_mode: "Bank Transfer",
      payment_date: "2026-12-14",
    },
  });
  assert.equal(overpaid.status, 400);
});

test("10. Failed transaction leaves no partial admission or payment, and standalone MongoDB fails closed", async () => {
  const key = `rollback-tx-${runId}`;
  const beforeAdmissions = await StudentAdmission.countDocuments({
    instituteId: tenantA.institute._id,
  });
  const beforePayments = await Payment.countDocuments({
    instituteId: tenantA.institute._id,
  });

  injectPaymentSaveError = "Simulated payment write failure inside transaction";

  const failedRes = await request(tenantA.institute, "/api/admissions", {
    token: tenantA.adminToken,
    method: "POST",
    body: {
      student_id: String(tenantA.student1._id),
      course_id: String(tenantA.course._id),
      batch_id: String(tenantA.batch._id),
      course_fee: 7000,
      paid_amount: 1500,
      payment_mode: "Cash",
      payment_date: "2026-12-14",
      admission_date: "2026-12-14",
      idempotency_key: key,
    },
  });

  assert.equal(failedRes.status, 500);

  const afterAdmissions = await StudentAdmission.countDocuments({
    instituteId: tenantA.institute._id,
  });
  const afterPayments = await Payment.countDocuments({
    instituteId: tenantA.institute._id,
  });
  assert.equal(afterAdmissions, beforeAdmissions);
  assert.equal(afterPayments, beforePayments);
  assert.equal(
    await StudentAdmission.findOne({
      instituteId: tenantA.institute._id,
      idempotency_key: key,
    }),
    null
  );

  // Verify standalone-MongoDB (error code 20) fails closed with 503 and never writes non-atomically
  const originalStartSession = mongoose.startSession;
  mongoose.startSession = async () => ({
    async withTransaction() {
      const err = new Error(
        "Transaction numbers are only allowed on a replica set member or mongos"
      );
      err.code = 20;
      err.codeName = "IllegalOperation";
      throw err;
    },
    async endSession() {},
  });

  try {
    let forwardedError = null;
    const mockRes = {
      statusCode: 200,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
    await createAdmissionController(
      {
        institute: { instituteId: tenantA.institute._id },
        body: {
          student_id: String(tenantA.student1._id),
          course_id: String(tenantA.course._id),
          batch_id: String(tenantA.batch._id),
          course_fee: 7000,
          paid_amount: 1000,
          payment_mode: "Cash",
          payment_date: "2026-12-14",
          admission_date: "2026-12-14",
        },
        get: () => "",
      },
      mockRes,
      (err) => {
        forwardedError = err;
      }
    );

    assert.equal(forwardedError?.statusCode, 503);
    assert.equal(
      await StudentAdmission.countDocuments({
        instituteId: tenantA.institute._id,
      }),
      beforeAdmissions
    );
    assert.equal(
      await Payment.countDocuments({ instituteId: tenantA.institute._id }),
      beforePayments
    );
  } finally {
    mongoose.startSession = originalStartSession;
  }
});

test("11-16. Edit Admission, Verified/Pending/Deleted payments, and final_amount reduction guard", async () => {
  const createRes = await request(tenantA.institute, "/api/admissions", {
    token: tenantA.adminToken,
    method: "POST",
    body: {
      student_id: String(tenantA.student1._id),
      course_id: String(tenantA.course._id),
      batch_id: String(tenantA.batch._id),
      course_fee: 10000,
      discount_type: "Amount",
      discount_value: 0,
      admission_fee: 0,
      paid_amount: 2000,
      payment_mode: "Cash",
      payment_date: "2026-12-14",
      admission_date: "2026-12-14",
    },
  });
  assert.equal(createRes.status, 201);
  const admissionId = createRes.data.data._id;

  // 11 & 12: Edit Admission ignores forged paid_amount and recalculates final_amount
  const editRes = await request(
    tenantA.institute,
    `/api/admissions/${admissionId}`,
    {
      token: tenantA.adminToken,
      method: "PUT",
      body: {
        course_fee: 12000,
        discount_type: "Amount",
        discount_value: 1000,
        is_gst_taken: false,
        gst_amount: 0,
        admission_fee: 500,
        paid_amount: 9999, // must be ignored
      },
    }
  );
  assert.equal(editRes.status, 200);
  assert.equal(editRes.data.data.final_amount, 11500);
  assert.equal(editRes.data.data.paid_amount, 2000);
  assert.equal(editRes.data.data.remaining_amount, 9500);

  // 14: Pending payment does NOT increase paid_amount
  const pendingPayRes = await request(tenantA.institute, "/api/payments", {
    token: tenantA.adminToken,
    method: "POST",
    body: {
      student_id: String(tenantA.student1._id),
      admission_id: admissionId,
      amount: 1500,
      payment_date: "2026-12-14",
      payment_mode: "UPI",
      status: "Pending",
    },
  });
  assert.equal(pendingPayRes.status, 201);
  assert.equal(pendingPayRes.data.data.admission_id.paid_amount, 2000);

  // 13: Verifying the Pending payment updates paid_amount to 3500
  const verifyPayRes = await request(
    tenantA.institute,
    `/api/payments/${pendingPayRes.data.data._id}`,
    {
      token: tenantA.adminToken,
      method: "PUT",
      body: { status: "Verified" },
    }
  );
  assert.equal(verifyPayRes.status, 200);
  assert.equal(verifyPayRes.data.data.admission_id.paid_amount, 3500);

  // Overpaying remaining amount is rejected
  const overpayRes = await request(tenantA.institute, "/api/payments", {
    token: tenantA.adminToken,
    method: "POST",
    body: {
      student_id: String(tenantA.student1._id),
      admission_id: admissionId,
      amount: 8001,
      payment_date: "2026-12-14",
      payment_mode: "Card",
      status: "Verified",
    },
  });
  assert.equal(overpayRes.status, 400);

  // 16: Reducing final_amount below verified payments (3500) is rejected
  const reduceBelowPaid = await request(
    tenantA.institute,
    `/api/admissions/${admissionId}`,
    {
      token: tenantA.adminToken,
      method: "PUT",
      body: {
        course_fee: 3000,
        discount_type: "Amount",
        discount_value: 0,
        admission_fee: 0,
      },
    }
  );
  assert.equal(reduceBelowPaid.status, 400);
  const admAfterReject = await StudentAdmission.findById(admissionId);
  assert.equal(admAfterReject.final_amount, 11500);
  assert.equal(admAfterReject.paid_amount, 3500);

  // 15: Deleting a payment recalculates paid_amount back to 2000
  const delRes = await request(
    tenantA.institute,
    `/api/payments/${pendingPayRes.data.data._id}`,
    {
      token: tenantA.adminToken,
      method: "DELETE",
    }
  );
  assert.equal(delRes.status, 200);

  const admAfterDel = await StudentAdmission.findById(admissionId);
  assert.equal(admAfterDel.paid_amount, 2000);
});

test("17. Legacy admissions without matching Payment records are preserved and reported", async () => {
  const legacyAdmission = await StudentAdmission.create({
    instituteId: tenantA.institute._id,
    student_id: tenantA.student2._id,
    course_id: tenantA.course._id,
    batch_id: tenantA.batch._id,
    course_fee: 10000,
    final_amount: 10000,
    paid_amount: 4500, // legacy un-ledgered balance (0 Payment docs)
    admission_date: new Date("2025-11-01T00:00:00.000Z"),
    status: "Active",
  });

  // Update admission fee fields above 4500 -> paid_amount must NOT reset to 0 and no synthetic payment is created
  const updateLegacyRes = await request(
    tenantA.institute,
    `/api/admissions/${legacyAdmission._id}`,
    {
      token: tenantA.adminToken,
      method: "PUT",
      body: {
        course_fee: 11000,
        remark: "Legacy preserved check",
        paid_amount: 0, // forged reset must be ignored
      },
    }
  );
  assert.equal(updateLegacyRes.status, 200);
  assert.equal(updateLegacyRes.data.data.final_amount, 11000);
  assert.equal(updateLegacyRes.data.data.paid_amount, 4500);
  assert.equal(updateLegacyRes.data.legacyLedgerWarning?.detected, true);
  assert.equal(updateLegacyRes.data.legacyLedgerWarning?.recordedPaidAmount, 4500);
  assert.equal(updateLegacyRes.data.legacyLedgerWarning?.verifiedPaidTotal, 0);

  assert.equal(
    await Payment.countDocuments({
      instituteId: tenantA.institute._id,
      admission_id: legacyAdmission._id,
    }),
    0
  );

  // Reducing final_amount below legacy paid_amount is rejected
  const reduceLegacyRes = await request(
    tenantA.institute,
    `/api/admissions/${legacyAdmission._id}`,
    {
      token: tenantA.adminToken,
      method: "PUT",
      body: { course_fee: 4000 },
    }
  );
  assert.equal(reduceLegacyRes.status, 400);

  // Manual payment creation refuses to destructively wipe un-ledgered legacy balance
  const payOnLegacyRes = await request(tenantA.institute, "/api/payments", {
    token: tenantA.adminToken,
    method: "POST",
    body: {
      student_id: String(tenantA.student2._id),
      admission_id: String(legacyAdmission._id),
      amount: 1000,
      payment_date: "2026-12-14",
      payment_mode: "Cash",
    },
  });
  assert.equal(payOnLegacyRes.status, 409);

  const preservedLegacy = await StudentAdmission.findById(legacyAdmission._id);
  assert.equal(preservedLegacy.paid_amount, 4500);

  // Audit endpoint & service report the mismatch without mutating records
  const auditRes = await request(
    tenantA.institute,
    "/api/admissions/ledger-audit",
    { token: tenantA.adminToken }
  );
  assert.equal(auditRes.status, 200);
  const foundMismatch = auditRes.data.data.mismatches.find(
    (m) => m.admissionId === String(legacyAdmission._id)
  );
  assert.ok(foundMismatch, "Legacy mismatch must be reported by ledger audit");
  assert.equal(foundMismatch.mismatchType, "UNLEDGERED_LEGACY_PAID_AMOUNT");
  assert.equal(foundMismatch.recordedPaidAmount, 4500);
  assert.equal(foundMismatch.verifiedPaidTotal, 0);

  const directAudit = await auditInstituteAdmissionLedgers(
    tenantA.institute._id
  );
  assert.ok(directAudit.unledgeredLegacyCount >= 1);
});

test("18-20. Tenant isolation, forged instituteId rejection, permissions, and official Payment Receipt issuance", async () => {
  // Create an admission with initial payment in Institute A
  const admResA = await request(tenantA.institute, "/api/admissions", {
    token: tenantA.adminToken,
    method: "POST",
    body: {
      student_id: String(tenantA.student1._id),
      course_id: String(tenantA.course._id),
      batch_id: String(tenantA.batch._id),
      course_fee: 6000,
      paid_amount: 3000,
      payment_mode: "Bank Transfer",
      payment_date: "2026-12-14",
      admission_date: "2026-12-14",
      instituteId: String(tenantB.institute._id),
    },
  });
  assert.equal(admResA.status, 201);
  const admA = admResA.data.data;

  const payA = await Payment.findOne({
    instituteId: tenantA.institute._id,
    admission_id: admA._id,
  });
  assert.ok(payA);

  // 18 & 19: Cross-institute access & forged instituteId in body/query/header rejected
  const crossAdmGet = await request(
    tenantB.institute,
    `/api/admissions/${admA._id}?instituteId=${tenantA.institute._id}`,
    {
      token: tenantB.adminToken,
      headers: { "x-institute-id": String(tenantA.institute._id) },
    }
  );
  assert.equal(crossAdmGet.status, 404);

  const crossAdmUpdate = await request(
    tenantB.institute,
    `/api/admissions/${admA._id}?instituteId=${tenantA.institute._id}`,
    {
      token: tenantB.adminToken,
      method: "PUT",
      headers: { "x-institute-id": String(tenantA.institute._id) },
      body: { remark: "Cross tenant hijack", instituteId: String(tenantA.institute._id) },
    }
  );
  assert.equal(crossAdmUpdate.status, 404);

  const crossPayGet = await request(
    tenantB.institute,
    `/api/payments/${payA._id}?instituteId=${tenantA.institute._id}`,
    {
      token: tenantB.adminToken,
      headers: { "x-institute-id": String(tenantA.institute._id) },
    }
  );
  assert.equal(crossPayGet.status, 404);

  const crossAdmCreate = await request(tenantB.institute, "/api/admissions", {
    token: tenantB.adminToken,
    method: "POST",
    body: {
      instituteId: String(tenantA.institute._id),
      student_id: String(tenantA.student1._id),
      course_id: String(tenantB.course._id),
      batch_id: String(tenantB.batch._id),
      course_fee: 5000,
      paid_amount: 1000,
      payment_mode: "Cash",
      payment_date: "2026-12-14",
      admission_date: "2026-12-14",
    },
  });
  assert.equal(crossAdmCreate.status, 404);

  const crossPayCreate = await request(tenantB.institute, "/api/payments", {
    token: tenantB.adminToken,
    method: "POST",
    body: {
      instituteId: String(tenantA.institute._id),
      student_id: String(tenantA.student1._id),
      admission_id: String(admA._id),
      amount: 500,
      payment_date: "2026-12-14",
      payment_mode: "Cash",
    },
  });
  assert.equal(crossPayCreate.status, 404);

  // Staff without admissions.create permission is rejected
  const unpermittedStaff = await request(tenantA.institute, "/api/admissions", {
    token: tenantA.staffReadToken,
    method: "POST",
    body: {
      student_id: String(tenantA.student1._id),
      course_id: String(tenantA.course._id),
      batch_id: String(tenantA.batch._id),
      course_fee: 5000,
      paid_amount: 0,
      admission_date: "2026-12-14",
    },
  });
  assert.equal(unpermittedStaff.status, 403);

  // 20: Existing public receipt verification & Document Studio official Payment Receipt issuance workflow
  const verifyRes = await request(
    tenantA.institute,
    `/api/public/receipts/verify/${payA.receipt_no}`
  );
  assert.equal(verifyRes.status, 200);
  assert.equal(verifyRes.data.success, true);
  assert.equal(verifyRes.data.data.receipt.receiptNo, payA.receipt_no);
  assert.equal(verifyRes.data.data.receipt.amount, 3000);

  const prepareRes = await request(
    tenantA.institute,
    "/api/document-issuances/prepare",
    {
      token: tenantA.adminToken,
      method: "POST",
      body: {
        documentType: "paymentReceipt",
        sourceRecordId: String(payA._id),
        idempotencyKey: `iss-adm-init-${runId}`,
        designSnapshot: {
          documentDesignId: String(tenantA.paymentReceiptDesign._id),
          name: tenantA.paymentReceiptDesign.name,
          orientation: "portrait",
          canvas: { width: 794, height: 1123 },
          designVersion: 1,
        },
        sourceSnapshot: {
          receiptNo: payA.receipt_no,
          amount: payA.amount,
        },
      },
    }
  );
  assert.equal(prepareRes.status, 201);
  assert.equal(prepareRes.data.data.issuance.status, "Pending");
  assert.ok(prepareRes.data.data.verification?.qrDataUrl);
});
