import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_hall_ticket_detail_test_${runId}`;
const mongodbUri =
  process.env.EMS_HALL_TICKET_DETAIL_TEST_URI ||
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
    /^ems_hall_ticket_detail_test_[a-z0-9_]+$/i.test(dbName),
    "Integration tests require a dedicated ems_hall_ticket_detail_test_* database."
  );
};

assertIsolatedTestUri(mongodbUri);
process.env.MONGO_URI = mongodbUri;
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = `access-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.JWT_REFRESH_SECRET = `refresh-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.DOCUMENT_VERIFICATION_SECRET = `verify-${runId}-${crypto.randomBytes(20).toString("hex")}`;
delete process.env.EMS_DEV_INSTITUTE_ID;

let mongoose;
let server;
let baseUrl;
let Institute;
let InstituteSettings;
let User;
let Student;
let Course;
let Subject;
let Exam;
let HallTicket;
let DocumentVerification;
let bundleA;
let bundleB;
let tokenA;
let tokenB;

const request = async (
  institute,
  route,
  { token, method = "GET", body, headers = {} } = {}
) => {
  const reqHeaders = {
    origin: `http://${institute.domain}`,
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
    name: `Hall Ticket Institute ${key.toUpperCase()} ${runId}`,
    slug: `ht-detail-${key}-${domainRunId}`,
    contactEmail: `${key}-${runId}@test.invalid`,
    databaseName: `ht-detail-${key}-${runId}`,
    domain: `${key}-${domainRunId}.test.invalid`,
    status: "active",
    provisioningStatus: "ready",
  });

  const settings = await InstituteSettings.create({
    key: "default",
    instituteId: institute._id,
    instituteName: `Exam Academy ${key.toUpperCase()}`,
    logoUrl: `/uploads/logos/ht-${key}.png`,
  });

  const admin = await User.create({
    name: `Admin ${key.toUpperCase()}`,
    email: `admin-${key}-${runId}@test.invalid`,
    password: "HallTicketDetailPass!234",
    role: "admin",
    status: "active",
    instituteId: institute._id,
  });

  const student = await Student.create({
    rollNo: `HT-${key.toUpperCase()}-101`,
    firstName: `Examinee${key.toUpperCase()}`,
    surname: "Scholar",
    fatherName: `Guardian${key.toUpperCase()}`,
    mobile: key === "a" ? "9811111111" : "9822222222",
    email: `examinee-${key}-${runId}@test.invalid`,
    profileImage: `/uploads/students/ht-${key}.png`,
    signature: `/uploads/students/ht-sig-${key}.png`,
    status: "active",
    instituteId: institute._id,
  });

  const course = await Course.create({
    courseTitle: `Certificate in Computing ${key.toUpperCase()}`,
    courseType: "Offline",
    duration: 6,
    durationUnit: "Months",
    mrp: 15000,
    price: 12000,
    status: "Published",
    instituteId: institute._id,
  });

  const subject = await Subject.create({
    subjectName: `Paper ${key.toUpperCase()}`,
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
    hallTicketNo: `HT-2026-${key.toUpperCase()}-${runId.slice(-4)}`,
    examDate: new Date("2026-08-20T00:00:00.000Z"),
    startTime: "10:00",
    endTime: "12:00",
    reportingTime: "09:30",
    status: "Active",
    instituteId: institute._id,
  });

  return {
    institute,
    settings,
    admin,
    student,
    course,
    exam,
    hallTicket,
  };
};

const loginAdmin = async (bundle) => {
  const res = await request(bundle.institute, "/api/auth/login", {
    method: "POST",
    body: {
      email: bundle.admin.email,
      password: "HallTicketDetailPass!234",
      role: "admin",
    },
  });
  assert.equal(
    res.status,
    200,
    `Admin login failed: ${JSON.stringify(res.data)}`
  );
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
  Subject = (await import("../src/models/Subject.js")).default;
  Exam = (await import("../src/models/Exam.js")).default;
  HallTicket = (await import("../src/models/HallTicket.js")).default;
  DocumentVerification = (await import("../src/models/DocumentVerification.js"))
    .default;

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

test("Same-institute admin retrieves single Hall Ticket with tenant-matched populated fields and zero verification records", async () => {
  const res = await request(
    bundleA.institute,
    `/api/hall-tickets/${bundleA.hallTicket._id}`,
    { token: tokenA }
  );

  assert.equal(res.status, 200);
  assert.equal(res.data.success, true);
  assert.equal(res.data.data.hallTicketNo, bundleA.hallTicket.hallTicketNo);
  assert.equal(res.data.data.status, "Active");
  assert.equal(res.data.data.student_id.firstName, bundleA.student.firstName);
  assert.equal(res.data.data.student_id.fatherName, bundleA.student.fatherName);
  assert.equal(res.data.data.student_id.rollNo, bundleA.student.rollNo);
  assert.equal(res.data.data.student_id.signature, bundleA.student.signature);
  assert.equal(res.data.data.course_id.courseTitle, bundleA.course.courseTitle);
  assert.equal(res.data.data.exam_id.totalQuestions, 1);
  assert.equal(res.data.data.exam_id.totalMarks, 100);
  assert.equal(res.data.data.exam_id.marksPerQuestion, 100);

  const verificationCount = await DocumentVerification.countDocuments({});
  assert.equal(verificationCount, 0);
});

test("Foreign-institute admin and spoofed instituteId headers/queries receive 404", async () => {
  const crossRes = await request(
    bundleB.institute,
    `/api/hall-tickets/${bundleA.hallTicket._id}`,
    {
      token: tokenB,
      headers: { "x-institute-id": String(bundleA.institute._id) },
    }
  );
  assert.equal(crossRes.status, 404);
  assert.equal(crossRes.data.success, false);

  const querySpoofRes = await request(
    bundleB.institute,
    `/api/hall-tickets/${bundleA.hallTicket._id}?instituteId=${bundleA.institute._id}`,
    { token: tokenB }
  );
  assert.equal(querySpoofRes.status, 404);
});

test("Invalid ObjectId returns 400 and missing ObjectId returns 404", async () => {
  const invalidRes = await request(
    bundleA.institute,
    "/api/hall-tickets/not-a-valid-id",
    { token: tokenA }
  );
  assert.equal(invalidRes.status, 400);

  const missingId = new mongoose.Types.ObjectId();
  const missingRes = await request(
    bundleA.institute,
    `/api/hall-tickets/${missingId}`,
    { token: tokenA }
  );
  assert.equal(missingRes.status, 404);
});

test("Unauthenticated request cannot access hall ticket detail endpoint", async () => {
  const res = await request(
    bundleA.institute,
    `/api/hall-tickets/${bundleA.hallTicket._id}`
  );
  assert.equal(res.status, 401);
});
