import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_admission_preview_test_${runId}`;
const mongodbUri =
  process.env.EMS_ADMISSION_PREVIEW_TEST_URI ||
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
    /^ems_admission_preview_test_[a-z0-9_]+$/i.test(dbName),
    "Integration tests require a dedicated ems_admission_preview_test_* database."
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
let Batch;
let StudentAdmission;
let DocumentDesign;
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
    name: `Admission Preview Institute ${key.toUpperCase()} ${runId}`,
    slug: `adm-preview-${key}-${domainRunId}`,
    contactEmail: `${key}-${runId}@test.invalid`,
    databaseName: `adm-preview-${key}-${runId}`,
    domain: `${key}-${domainRunId}.test.invalid`,
    status: "active",
    provisioningStatus: "ready",
  });

  const settings = await InstituteSettings.create({
    key: "default",
    instituteId: institute._id,
    instituteName: `Academy ${key.toUpperCase()}`,
    logoUrl: `/uploads/logos/academy-${key}.png`,
  });

  const admin = await User.create({
    name: `Admin ${key.toUpperCase()}`,
    email: `admin-${key}-${runId}@test.invalid`,
    password: "AdmissionPreviewPass!234",
    role: "admin",
    status: "active",
    instituteId: institute._id,
  });

  const student = await Student.create({
    rollNo: `ADM-${key.toUpperCase()}-001`,
    firstName: `Student${key.toUpperCase()}`,
    surname: "Tester",
    dob: new Date("2004-06-15T00:00:00.000Z"),
    mobile: key === "a" ? "9800000001" : "9800000002",
    email: `student-${key}-${runId}@test.invalid`,
    profileImage: `/uploads/students/student-${key}.png`,
    status: "active",
    instituteId: institute._id,
  });

  const course = await Course.create({
    courseTitle: `Course ${key.toUpperCase()}`,
    courseType: "Offline",
    duration: 6,
    durationUnit: "Months",
    mrp: 12000,
    price: 10000,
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
    course_fee: 10000,
    final_amount: 10000,
    paid_amount: 5000,
    admission_date: new Date("2026-04-01T00:00:00.000Z"),
    status: "Active",
    instituteId: institute._id,
  });

  return {
    institute,
    settings,
    admin,
    student,
    course,
    batch,
    admission,
  };
};

const loginAdmin = async (bundle) => {
  const res = await request(bundle.institute, "/api/auth/login", {
    method: "POST",
    body: {
      email: bundle.admin.email,
      password: "AdmissionPreviewPass!234",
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
  Batch = (await import("../src/models/Batch.js")).default;
  StudentAdmission = (await import("../src/models/StudentAdmission.js"))
    .default;
  DocumentDesign = (await import("../src/models/DocumentDesign.js")).default;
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

test("Institute A previews its own admission and institute settings without creating verification records", async () => {
  const listRes = await request(bundleA.institute, "/api/admissions?page=1&limit=10", {
    token: tokenA,
  });
  assert.equal(listRes.status, 200);
  assert.equal(listRes.data.data.admissions.length, 1);
  assert.equal(
    String(listRes.data.data.admissions[0]._id),
    String(bundleA.admission._id)
  );

  const detailRes = await request(
    bundleA.institute,
    `/api/admissions/${bundleA.admission._id}`,
    { token: tokenA }
  );
  assert.equal(detailRes.status, 200);
  assert.equal(detailRes.data.data.student_id.rollNo, bundleA.student.rollNo);
  assert.equal(detailRes.data.data.student_id.firstName, bundleA.student.firstName);
  assert.equal(detailRes.data.data.student_id.status, "active");
  assert.equal(detailRes.data.data.course_id.duration, 6);
  assert.equal(detailRes.data.data.course_id.durationUnit, "Months");
  assert.equal(detailRes.data.data.batch_id.max_seats, 30);
  assert.equal(detailRes.data.data.remaining_amount, 5000);

  const settingsRes = await request(bundleA.institute, "/api/institute-settings", {
    token: tokenA,
  });
  assert.equal(settingsRes.status, 200);
  assert.equal(settingsRes.data.data.settings.instituteName, "Academy A");

  const verificationCount = await DocumentVerification.countDocuments({});
  assert.equal(verificationCount, 0);
});

test("Institute B cannot preview Institute A admission even when supplying Institute A id in query or headers", async () => {
  const listRes = await request(
    bundleB.institute,
    `/api/admissions?instituteId=${bundleA.institute._id}`,
    {
      token: tokenB,
      headers: { "x-institute-id": String(bundleA.institute._id) },
    }
  );
  assert.equal(listRes.status, 200);
  assert.equal(listRes.data.data.admissions.length, 1);
  assert.equal(
    String(listRes.data.data.admissions[0]._id),
    String(bundleB.admission._id)
  );

  const crossTenantDetail = await request(
    bundleB.institute,
    `/api/admissions/${bundleA.admission._id}?instituteId=${bundleA.institute._id}`,
    {
      token: tokenB,
      headers: { "x-institute-id": String(bundleA.institute._id) },
    }
  );
  assert.equal(crossTenantDetail.status, 404);
  assert.equal(crossTenantDetail.data.success, false);
});

test("Missing admission ID returns 404 and unauthenticated requests are rejected", async () => {
  const nonexistentId = new mongoose.Types.ObjectId();
  const missingRes = await request(
    bundleA.institute,
    `/api/admissions/${nonexistentId}`,
    { token: tokenA }
  );
  assert.equal(missingRes.status, 404);
  assert.equal(missingRes.data.success, false);

  const unauthRes = await request(
    bundleA.institute,
    `/api/admissions/${bundleA.admission._id}`
  );
  assert.equal(unauthRes.status, 401);
});

test("Active Default Admission Form selection & switching is institute-isolated and creates no verification records", async () => {
  const sampleLayout = (heading) => ({
    backgroundColor: "#ffffff",
    fabric: {
      version: "6.7.1",
      objects: [
        {
          type: "i-text",
          left: 40,
          top: 40,
          text: heading,
        },
        {
          type: "i-text",
          left: 40,
          top: 90,
          text: "{{student.name}}",
          dynamicFieldToken: "{{student.name}}",
        },
      ],
    },
  });

  const createDesign = async (bundle, token, payload) =>
    request(bundle.institute, "/api/document-designs", {
      token,
      method: "POST",
      body: payload,
    });

  const draftA = await createDesign(bundleA, tokenA, {
    documentType: "admissionForm",
    name: "Draft Admission A",
    orientation: "portrait",
    canvas: { width: 794, height: 1123 },
    layout: sampleLayout("Draft A"),
  });
  assert.equal(draftA.status, 201);

  const activeA1 = await createDesign(bundleA, tokenA, {
    documentType: "admissionForm",
    name: "Active Admission A1",
    orientation: "portrait",
    canvas: { width: 794, height: 1123 },
    layout: sampleLayout("Active A1"),
  });
  assert.equal(activeA1.status, 201);

  const activeA2 = await createDesign(bundleA, tokenA, {
    documentType: "admissionForm",
    name: "Active Admission A2",
    orientation: "portrait",
    canvas: { width: 794, height: 1123 },
    layout: sampleLayout("Active A2"),
  });
  assert.equal(activeA2.status, 201);

  // Activate A1 and A2, leave Draft A as Draft, set A1 as Default.
  for (const id of [activeA1.data.data.id, activeA2.data.data.id]) {
    const activateRes = await request(
      bundleA.institute,
      `/api/document-designs/${id}/status`,
      { token: tokenA, method: "PATCH", body: { status: "Active" } }
    );
    assert.equal(activateRes.status, 200);
  }

  // PATCH /api/document-designs/:id/default uses MongoDB transactions requiring a replica set;
  // simulate setting the active default cleanly for local standalone mongod test DB.
  const setDefaultInStandaloneDb = async (instituteId, designId) => {
    await DocumentDesign.updateMany(
      { instituteId, documentType: "admissionForm", isDefault: true },
      { $set: { isDefault: false } }
    );
    await DocumentDesign.updateOne(
      { _id: designId, instituteId, status: "Active" },
      { $set: { isDefault: true }, $inc: { version: 1 } }
    );
  };

  await setDefaultInStandaloneDb(bundleA.institute._id, activeA1.data.data.id);

  // Also create an Active Default in Institute B so isolation is explicitly tested.
  const activeB = await createDesign(bundleB, tokenB, {
    documentType: "admissionForm",
    name: "Active Admission B",
    orientation: "portrait",
    canvas: { width: 794, height: 1123 },
    layout: sampleLayout("Active B"),
  });
  assert.equal(activeB.status, 201);
  const activateB = await request(
    bundleB.institute,
    `/api/document-designs/${activeB.data.data.id}/status`,
    { token: tokenB, method: "PATCH", body: { status: "Active" } }
  );
  assert.equal(activateB.status, 200);
  await setDefaultInStandaloneDb(bundleB.institute._id, activeB.data.data.id);

  // Institute A active query returns A1 (default) and A2 (non-default), never Draft A or Institute B.
  const listA = await request(
    bundleA.institute,
    "/api/document-designs?documentType=admissionForm&status=Active",
    { token: tokenA }
  );
  assert.equal(listA.status, 200);
  assert.equal(listA.data.data.length, 2);
  const defaultItemA = listA.data.data.find((item) => item.isDefault === true);
  assert.equal(defaultItemA?.id, activeA1.data.data.id);

  const detailA1 = await request(
    bundleA.institute,
    `/api/document-designs/${defaultItemA.id}`,
    { token: tokenA }
  );
  assert.equal(detailA1.status, 200);
  assert.equal(detailA1.data.data.layout.fabric.objects[0].text, "Active A1");

  // Switching default to A2 makes next lookup select A2.
  await setDefaultInStandaloneDb(bundleA.institute._id, activeA2.data.data.id);

  const listAAfterSwitch = await request(
    bundleA.institute,
    "/api/document-designs?documentType=admissionForm&status=Active",
    { token: tokenA }
  );
  const newDefaultA = listAAfterSwitch.data.data.find(
    (item) => item.isDefault === true
  );
  assert.equal(newDefaultA?.id, activeA2.data.data.id);

  // Institute B cannot read Institute A's default design by ID even with spoofed instituteId.
  const crossTenantDesign = await request(
    bundleB.institute,
    `/api/document-designs/${activeA2.data.data.id}?instituteId=${bundleA.institute._id}`,
    {
      token: tokenB,
      headers: { "x-institute-id": String(bundleA.institute._id) },
    }
  );
  assert.equal(crossTenantDesign.status, 404);

  const verificationCount = await DocumentVerification.countDocuments({});
  assert.equal(verificationCount, 0);
});
