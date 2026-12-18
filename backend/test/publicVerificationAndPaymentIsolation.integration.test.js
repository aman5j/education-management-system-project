import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_verify_payment_isolation_test_${runId}`;
const mongodbUri =
  process.env.EMS_VERIFY_PAYMENT_TEST_URI ||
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
    /^ems_verify_payment_isolation_test_[a-z0-9_]+$/i.test(dbName),
    "Integration tests require a dedicated ems_verify_payment_isolation_test_* database."
  );
  return dbName;
};

assertIsolatedTestUri(mongodbUri);
process.env.MONGO_URI = mongodbUri;
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = `access-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.JWT_REFRESH_SECRET = `refresh-${runId}-${crypto.randomBytes(20).toString("hex")}`;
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
let HallTicket;
let createAccessToken;
let verifyHallTicket;
let verifyReceipt;
let a;
let b;

const request = (
  institute,
  route,
  { token, method = "GET", body, origin = true } = {}
) =>
  new Promise((resolve, reject) => {
    const headers = {};
    if (origin && institute?.domain) {
      headers.host = institute.domain;
      headers.origin = `http://${institute.domain}`;
    }
    if (token) headers.authorization = `Bearer ${token}`;

    let payload;
    if (body !== undefined) {
      payload = JSON.stringify(body);
      headers["content-type"] = "application/json";
      headers["content-length"] = Buffer.byteLength(payload);
    }

    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: server.address().port,
        path: route,
        method,
        headers,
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

const createTenantBundle = async (key) => {
  const institute = await Institute.create({
    name: `Verification Test ${key} ${runId}`,
    slug: `verify-test-${key}-${domainRunId}`,
    contactEmail: `${key}-${runId}@test.invalid`,
    databaseName: `verify-test-${key}-${runId}`,
    domain: `${key}-${domainRunId}.test.invalid`,
    domainVerificationStatus: "verified",
    domainRoutingStatus: "verified",
    domainSslStatus: "active",
    domainVerifiedAt: new Date(),
    status: "active",
    provisioningStatus: "ready",
  });

  const settings = await InstituteSettings.create({
    key: "default",
    instituteId: institute._id,
    instituteName: `Institute ${key.toUpperCase()} Academy`,
    designation: `Reg-${key.toUpperCase()}`,
    logoUrl: `/uploads/logos/${key}-logo.png`,
  });

  const adminUser = await User.create({
    name: `Admin ${key}`,
    email: `admin-${key}-${runId}@test.invalid`,
    password: "VerifyTestPassword!234",
    role: "admin",
    status: "active",
    instituteId: institute._id,
  });

  const student1 = await Student.create({
    rollNo: `ROLL-${key.toUpperCase()}-1`,
    firstName: `Primary${key.toUpperCase()}`,
    surname: "Student",
    mobile: "9000000011",
    email: `student1-${key}-${runId}@test.invalid`,
    status: "active",
    instituteId: institute._id,
  });

  const student2 = await Student.create({
    rollNo: `ROLL-${key.toUpperCase()}-2`,
    firstName: `Secondary${key.toUpperCase()}`,
    surname: "Peer",
    mobile: "9000000012",
    email: `student2-${key}-${runId}@test.invalid`,
    status: "active",
    instituteId: institute._id,
  });

  const student1User = await User.create({
    name: `Student1 ${key}`,
    email: `student1-${key}-${runId}@test.invalid`,
    password: "VerifyTestPassword!234",
    role: "student",
    status: "active",
    instituteId: institute._id,
    studentRecord: student1._id,
  });

  const course = await Course.create({
    courseTitle: `Course ${key.toUpperCase()}`,
    courseType: "Offline",
    mrp: 5000,
    price: 5000,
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

  const admission1 = await StudentAdmission.create({
    student_id: student1._id,
    course_id: course._id,
    batch_id: batch._id,
    course_fee: 5000,
    final_amount: 5000,
    paid_amount: 1000,
    admission_date: new Date("2026-01-10T00:00:00.000Z"),
    status: "Active",
    instituteId: institute._id,
  });

  const admission2 = await StudentAdmission.create({
    student_id: student2._id,
    course_id: course._id,
    batch_id: batch._id,
    course_fee: 5000,
    final_amount: 5000,
    paid_amount: 2000,
    admission_date: new Date("2026-01-11T00:00:00.000Z"),
    status: "Active",
    instituteId: institute._id,
  });

  const sharedReceiptNo = `REC-DUP-${runId.slice(-6)}`.toUpperCase();

  const payment1 = await Payment.create({
    student_id: student1._id,
    admission_id: admission1._id,
    amount: key === "a" ? 1111 : 2222,
    payment_date: new Date("2026-02-01T00:00:00.000Z"),
    payment_mode: "UPI",
    receipt_no: sharedReceiptNo,
    status: "Verified",
    instituteId: institute._id,
  });

  const payment2 = await Payment.create({
    student_id: student2._id,
    admission_id: admission2._id,
    amount: 2000,
    payment_date: new Date("2026-02-02T00:00:00.000Z"),
    payment_mode: "Cash",
    receipt_no: `REC-PEER-${key.toUpperCase()}-${runId.slice(-6)}`.toUpperCase(),
    status: "Verified",
    instituteId: institute._id,
  });

  const exam = await Exam.create({
    course_id: course._id,
    totalQuestions: 1,
    totalMarks: 50,
    marksPerQuestion: 50,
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
    student_id: student1._id,
    hallTicketNo: `HT-${key.toUpperCase()}-${runId.slice(-6)}`,
    examDate: new Date("2026-03-01T00:00:00.000Z"),
    startTime: "10:00",
    endTime: "12:00",
    reportingTime: "09:30",
    status: "Active",
    instituteId: institute._id,
  });

  return {
    institute,
    settings,
    adminUser,
    adminToken: createAccessToken(adminUser),
    student1,
    student2,
    student1User,
    student1Token: createAccessToken(student1User),
    course,
    batch,
    admission1,
    payment1,
    payment2,
    sharedReceiptNo,
    hallTicket,
  };
};

const createMockRes = () => {
  const res = {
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
  return res;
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
  HallTicket = (await import("../src/models/HallTicket.js")).default;
  ({ createAccessToken } = await import("../src/utils/auth.js"));
  ({ verifyHallTicket } = await import("../src/controllers/publicHallTicket.controller.js"));
  ({ verifyReceipt } = await import("../src/controllers/receipt.controller.js"));

  await Promise.all([Payment.init(), Student.init()]);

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

test("Public Hall Ticket verification is strictly institute-scoped", async () => {
  const sameA = await request(
    a.institute,
    `/api/public/hall-tickets/${a.hallTicket._id}`
  );
  assert.equal(sameA.status, 200);
  assert.equal(sameA.data.data.hallTicketNo, a.hallTicket.hallTicketNo);
  assert.equal(sameA.data.data.institute.name, a.settings.instituteName);
  assert.equal(sameA.data.data.institute.logoUrl, a.settings.logoUrl);

  const sameB = await request(
    b.institute,
    `/api/public/hall-tickets/${b.hallTicket._id}`
  );
  assert.equal(sameB.status, 200);
  assert.equal(sameB.data.data.hallTicketNo, b.hallTicket.hallTicketNo);
  assert.equal(sameB.data.data.institute.name, b.settings.instituteName);

  // Foreign-institute hall ticket must fail closed with 404 and leak no branding.
  const crossAB = await request(
    a.institute,
    `/api/public/hall-tickets/${b.hallTicket._id}`
  );
  assert.equal(crossAB.status, 404);
  assert.equal(crossAB.data.data, undefined);

  const crossBA = await request(
    b.institute,
    `/api/public/hall-tickets/${a.hallTicket._id}`
  );
  assert.equal(crossBA.status, 404);

  // Missing/unrecognized institute context fails closed via HTTP and direct controller guard.
  const noOrigin = await request(
    null,
    `/api/public/hall-tickets/${a.hallTicket._id}`,
    { origin: false }
  );
  assert.equal(noOrigin.status, 400);
  assert.equal(noOrigin.data.code, "DEV_INSTITUTE_NOT_CONFIGURED");

  const unknownOrigin = await request(
    { domain: `unknown-${domainRunId}.test.invalid` },
    `/api/public/hall-tickets/${a.hallTicket._id}`
  );
  assert.equal(unknownOrigin.status, 404);
  assert.equal(unknownOrigin.data.code, "INSTITUTE_NOT_FOUND");

  const directRes = createMockRes();
  await verifyHallTicket(
    { params: { id: String(a.hallTicket._id) }, institute: null },
    directRes,
    (err) => {
      throw err;
    }
  );
  assert.equal(directRes.statusCode, 403);
  assert.equal(directRes.body.success, false);
});

test("Public Receipt verification is strictly institute-scoped", async () => {
  // Duplicate receipt numbers across two institutes resolve only within current institute.
  const sameA = await request(
    a.institute,
    `/api/public/receipts/verify/${a.sharedReceiptNo}`
  );
  assert.equal(sameA.status, 200);
  assert.equal(sameA.data.data.receipt.receiptNo, a.sharedReceiptNo);
  assert.equal(sameA.data.data.receipt.amount, 1111);
  assert.equal(sameA.data.data.student.rollNo, a.student1.rollNo);
  assert.equal(sameA.data.data.admission.courseTitle, a.course.courseTitle);

  const sameB = await request(
    b.institute,
    `/api/public/receipts/verify/${b.sharedReceiptNo}`
  );
  assert.equal(sameB.status, 200);
  assert.equal(sameB.data.data.receipt.receiptNo, b.sharedReceiptNo);
  assert.equal(sameB.data.data.receipt.amount, 2222);
  assert.equal(sameB.data.data.student.rollNo, b.student1.rollNo);
  assert.equal(sameB.data.data.admission.courseTitle, b.course.courseTitle);

  // Institute-unique receipt from B cannot be fetched under A's institute context.
  const crossAB = await request(
    a.institute,
    `/api/public/receipts/verify/${b.payment2.receipt_no}`
  );
  assert.equal(crossAB.status, 404);

  // Missing/unrecognized institute context fails closed via HTTP and direct controller guard.
  const noOrigin = await request(
    null,
    `/api/public/receipts/verify/${a.sharedReceiptNo}`,
    { origin: false }
  );
  assert.equal(noOrigin.status, 400);
  assert.equal(noOrigin.data.code, "DEV_INSTITUTE_NOT_CONFIGURED");

  const unknownOrigin = await request(
    { domain: `unknown-${domainRunId}.test.invalid` },
    `/api/public/receipts/verify/${a.sharedReceiptNo}`
  );
  assert.equal(unknownOrigin.status, 404);
  assert.equal(unknownOrigin.data.code, "INSTITUTE_NOT_FOUND");

  const directRes = createMockRes();
  await verifyReceipt(
    { params: { receiptNo: a.sharedReceiptNo }, institute: null },
    directRes,
    (err) => {
      throw err;
    }
  );
  assert.equal(directRes.statusCode, 403);
  assert.equal(directRes.body.success, false);
});

test("Payment controller enforces canonical studentRecord ownership and institute isolation", async () => {
  // Linked studentRecord can read own payments only.
  const listOwn = await request(a.institute, "/api/payments", {
    token: a.student1Token,
  });
  assert.equal(listOwn.status, 200);
  assert.equal(listOwn.data.data.payments.length, 1);
  assert.equal(String(listOwn.data.data.payments[0]._id), String(a.payment1._id));

  const singleOwn = await request(
    a.institute,
    `/api/payments/${a.payment1._id}`,
    { token: a.student1Token }
  );
  assert.equal(singleOwn.status, 200);

  const historyOwn = await request(
    a.institute,
    `/api/payments/student/${a.student1._id}`,
    { token: a.student1Token }
  );
  assert.equal(historyOwn.status, 200);
  assert.equal(historyOwn.data.data.payments.length, 1);

  // Cannot access another same-institute student's payment or history.
  const peerPayment = await request(
    a.institute,
    `/api/payments/${a.payment2._id}`,
    { token: a.student1Token }
  );
  assert.equal(peerPayment.status, 403);

  const peerHistory = await request(
    a.institute,
    `/api/payments/student/${a.student2._id}`,
    { token: a.student1Token }
  );
  assert.equal(peerHistory.status, 403);

  // Cannot access foreign-institute payment or student history.
  const foreignPayment = await request(
    a.institute,
    `/api/payments/${b.payment1._id}`,
    { token: a.student1Token }
  );
  assert.equal(foreignPayment.status, 404);

  const foreignHistory = await request(
    a.institute,
    `/api/payments/student/${b.student1._id}`,
    { token: a.student1Token }
  );
  assert.equal(foreignHistory.status, 404);

  // Student user WITHOUT studentRecord (even with email matching a same-institute Student!) must be rejected (no email fallback).
  const unlinkedMatchingEmailUser = await User.create({
    name: "Unlinked Matching Email",
    email: a.student2.email,
    password: "VerifyTestPassword!234",
    role: "student",
    status: "active",
    instituteId: a.institute._id,
    studentRecord: null,
  });
  const unlinkedToken = createAccessToken(unlinkedMatchingEmailUser);

  assert.equal(
    (await request(a.institute, "/api/payments", { token: unlinkedToken })).status,
    403
  );
  assert.equal(
    (
      await request(a.institute, `/api/payments/${a.payment2._id}`, {
        token: unlinkedToken,
      })
    ).status,
    403
  );
  assert.equal(
    (
      await request(a.institute, `/api/payments/student/${a.student2._id}`, {
        token: unlinkedToken,
      })
    ).status,
    403
  );

  // Student user whose studentRecord points to a FOREIGN-institute student (even with email matching same-institute Student) must be rejected.
  const foreignLinkedUser = await User.create({
    name: "Foreign Linked Student",
    email: `foreign-link-${runId}@test.invalid`,
    password: "VerifyTestPassword!234",
    role: "student",
    status: "active",
    instituteId: a.institute._id,
    studentRecord: b.student1._id,
  });
  const foreignLinkedToken = createAccessToken(foreignLinkedUser);

  assert.equal(
    (await request(a.institute, "/api/payments", { token: foreignLinkedToken })).status,
    403
  );
  assert.equal(
    (
      await request(a.institute, `/api/payments/${a.payment1._id}`, {
        token: foreignLinkedToken,
      })
    ).status,
    403
  );
  assert.equal(
    (
      await request(a.institute, `/api/payments/student/${a.student1._id}`, {
        token: foreignLinkedToken,
      })
    ).status,
    403
  );

  // Admin permission-based payment access remains functional and institute-scoped.
  const adminList = await request(a.institute, "/api/payments", {
    token: a.adminToken,
  });
  assert.equal(adminList.status, 200);
  assert.equal(adminList.data.data.payments.length, 2);

  const adminCross = await request(
    a.institute,
    `/api/payments/${b.payment1._id}`,
    { token: a.adminToken }
  );
  assert.equal(adminCross.status, 404);
});
