import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_live_classes_phase722_test_${runId}`;
const mongodbUri =
  process.env.EMS_LIVE_CLASSES_PHASE722_TEST_URI ||
  `mongodb://127.0.0.1:27017/${databaseName}`;

const assertIsolatedTestUri = (uri) => {
  const parsed = new URL(uri);
  const host = parsed.hostname.toLowerCase();
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));

  assert.ok(
    ["127.0.0.1", "localhost", "::1"].includes(host),
    "Tests only accept a local MongoDB server."
  );
  assert.ok(
    /^ems_live_classes_phase722_test_[a-z0-9_]+$/i.test(dbName),
    "Tests require a dedicated ems_live_classes_phase722_test_* database."
  );
};

assertIsolatedTestUri(mongodbUri);
process.env.MONGO_URI = mongodbUri;
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = `access-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.JWT_REFRESH_SECRET = `refresh-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.JWT_ACCESS_EXPIRES_IN = "15m";
process.env.JWT_REFRESH_EXPIRES_IN = "1h";
process.env.GOOGLE_OAUTH_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com";
process.env.GOOGLE_OAUTH_CLIENT_SECRET = "test-google-client-secret";
process.env.GOOGLE_OAUTH_REDIRECT_URI = "http://127.0.0.1:5000/api/integrations/google-meet/oauth/callback";
process.env.GOOGLE_OAUTH_TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
delete process.env.EMS_DEV_INSTITUTE_ID;

const originalFetch = globalThis.fetch;
let spaceSeq = 0;

let mongoose;
let server;
let baseUrl;
let Institute;
let Role;
let User;
let Subject;
let Course;
let Batch;
let Student;
let StudentAdmission;
let LiveClass;
let GoogleMeetIntegration;
let encryptToken;
let PERMISSIONS;

let bundleA;
let bundleB;

const request = async (
  institute,
  route,
  { token, method = "GET", body, headers = {}, origin = true } = {}
) => {
  const requestHeaders = { ...headers };
  if (origin) requestHeaders.origin = `http://${institute.domain}`;
  if (token) requestHeaders.authorization = `Bearer ${token}`;

  let effectiveBody = body;
  if (
    method === "POST" &&
    route === "/api/live-classes" &&
    body &&
    typeof body === "object" &&
    !Object.prototype.hasOwnProperty.call(body, "meetingPlatform") &&
    !Object.prototype.hasOwnProperty.call(body, "meetingUrl")
  ) {
    effectiveBody = {
      meetingPlatform: "google_meet",
      meetingUrl: "https://meet.google.com/plv-test-001",
      ...body,
    };
  }

  let payload;
  if (effectiveBody !== undefined) {
    requestHeaders["content-type"] = "application/json";
    payload = JSON.stringify(effectiveBody);
  }

  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers: requestHeaders,
    body: payload,
  });

  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await response.json()
    : await response.text();

  return { status: response.status, data };
};

const login = async (institute, email, password, role) => {
  const response = await request(institute, "/api/auth/login", {
    method: "POST",
    body: { email, password, role },
  });
  assert.equal(
    response.status,
    200,
    `Login failed for ${email}: ${JSON.stringify(response.data)}`
  );
  return response.data.data.accessToken;
};

const makeInstituteBundle = async (key) => {
  const institute = await Institute.create({
    name: `Phase 7.2.2 Institute ${key} ${runId}`,
    slug: `lc-p722-${key}-${domainRunId}`,
    contactEmail: `lc-p722-${key}-${runId}@test.invalid`,
    databaseName: `lc-p722-db-${key}-${runId}`,
    domain: `lc-p722-${key}-${domainRunId}.test.invalid`,
    status: "active",
    provisioningStatus: "ready",
  });
  const instituteId = institute._id;
  const password = "StrongTestPassword!234";

  const roleSelfCreator = await Role.create({
    instituteId,
    name: `lc_creator_p722_${key}_${runId}`.toLowerCase(),
    label: "Live Self Creator",
    roleType: "staff",
    isSystem: false,
    isActive: true,
    permissions: [
      PERMISSIONS.LIVE_CLASSES_VIEW,
      PERMISSIONS.LIVE_CLASSES_CREATE,
    ],
  });

  const roleManager = await Role.create({
    instituteId,
    name: `lc_manager_p722_${key}_${runId}`.toLowerCase(),
    label: "Live Class Manager",
    roleType: "staff",
    isSystem: false,
    isActive: true,
    permissions: [
      PERMISSIONS.LIVE_CLASSES_VIEW,
      PERMISSIONS.LIVE_CLASSES_CREATE,
      PERMISSIONS.LIVE_CLASSES_MANAGE,
    ],
  });

  const adminUser = await User.create({
    instituteId,
    name: `Admin ${key}`,
    email: `p722-admin-${key}-${runId}@test.invalid`,
    password,
    role: "admin",
    status: "active",
  });

  const staffSelfCreator = await User.create({
    instituteId,
    name: `Staff Creator ${key}`,
    email: `p722-creator-${key}-${runId}@test.invalid`,
    password,
    role: "staff",
    assignedRole: roleSelfCreator._id,
    status: "active",
  });

  const staffManager = await User.create({
    instituteId,
    name: `Staff Manager ${key}`,
    email: `p722-manager-${key}-${runId}@test.invalid`,
    password,
    role: "staff",
    assignedRole: roleManager._id,
    status: "active",
  });

  const suspendedStaff = await User.create({
    instituteId,
    name: `Suspended Staff ${key}`,
    email: `p722-suspended-${key}-${runId}@test.invalid`,
    password,
    role: "staff",
    assignedRole: roleManager._id,
    status: "suspended",
  });

  const studentActive1 = await Student.create({
    instituteId,
    rollNo: `P722-${key}-01-${runId}`,
    firstName: `Student1${key}`,
    surname: "Active",
    mobile: key === "a" ? "9100010001" : "9100020001",
    email: `p722-stu1-${key}-${runId}@test.invalid`,
    status: "active",
  });

  const studentActive2 = await Student.create({
    instituteId,
    rollNo: `P722-${key}-02-${runId}`,
    firstName: `Student2${key}`,
    surname: "Active",
    mobile: key === "a" ? "9100010002" : "9100020002",
    email: `p722-stu2-${key}-${runId}@test.invalid`,
    status: "active",
  });

  const studentInactive = await Student.create({
    instituteId,
    rollNo: `P722-${key}-03-${runId}`,
    firstName: `Student3${key}`,
    surname: "Inactive",
    mobile: key === "a" ? "9100010003" : "9100020003",
    email: `p722-stu3-${key}-${runId}@test.invalid`,
    status: "inactive",
  });

  const studentUser = await User.create({
    instituteId,
    name: `Student Login ${key}`,
    email: `p722-stulogin-${key}-${runId}@test.invalid`,
    password,
    role: "student",
    studentRecord: studentActive1._id,
    status: "active",
  });

  const subjectLinked = await Subject.create({
    instituteId,
    subjectName: `Linked Subject ${key}`,
    subjectCode: `LNK${key.toUpperCase()}${runId.slice(-4)}`,
    status: "Active",
  });

  const subjectOther = await Subject.create({
    instituteId,
    subjectName: `Other Subject ${key}`,
    subjectCode: `OTH${key.toUpperCase()}${runId.slice(-4)}`,
    status: "Active",
  });

  const subjectInactive = await Subject.create({
    instituteId,
    subjectName: `Inactive Subject ${key}`,
    subjectCode: `INA${key.toUpperCase()}${runId.slice(-4)}`,
    status: "Inactive",
  });

  const course1 = await Course.create({
    instituteId,
    courseTitle: `Course One ${key}`,
    courseType: "Online",
    subjects: [subjectLinked._id],
    mrp: 5000,
    price: 4000,
    status: "Published",
  });

  const course2 = await Course.create({
    instituteId,
    courseTitle: `Course Two ${key}`,
    courseType: "Online",
    subjects: [subjectOther._id],
    mrp: 6000,
    price: 5000,
    status: "Published",
  });

  const course3 = await Course.create({
    instituteId,
    courseTitle: `Course Three ${key}`,
    courseType: "Online",
    subjects: [],
    mrp: 4000,
    price: 3500,
    status: "Published",
  });

  const batchCourse1 = await Batch.create({
    instituteId,
    course_id: course1._id,
    batch_name: `Batch C1 ${key} ${runId}`,
    max_seats: 30,
    available_seats: 30,
    status: "Ongoing",
  });

  const batchCourse3 = await Batch.create({
    instituteId,
    course_id: course3._id,
    batch_name: `Batch C3 ${key} ${runId}`,
    max_seats: 30,
    available_seats: 30,
    status: "Ongoing",
  });

  await Promise.all([
    StudentAdmission.create({
      instituteId,
      student_id: studentActive1._id,
      course_id: course1._id,
      batch_id: batchCourse1._id,
      course_fee: 4000,
      final_amount: 4000,
      admission_date: new Date("2026-01-10T00:00:00.000Z"),
      status: "Active",
    }),
    StudentAdmission.create({
      instituteId,
      student_id: studentActive2._id,
      course_id: course1._id,
      batch_id: batchCourse1._id,
      course_fee: 4000,
      final_amount: 4000,
      admission_date: new Date("2026-01-10T00:00:00.000Z"),
      status: "Active",
    }),
  ]);

  const tokens = {
    admin: await login(institute, adminUser.email, password, "admin"),
    staffSelfCreator: await login(institute, staffSelfCreator.email, password, "staff"),
    staffManager: await login(institute, staffManager.email, password, "staff"),
  };

  const encrypted = encryptToken(`1//refresh-p722-${key}`, { instituteId });
  await GoogleMeetIntegration.create({
    instituteId,
    status: "connected",
    connectedGoogleEmail: `host-p722-${key}@test.invalid`,
    connectedGoogleSub: `sub-p722-${key}`,
    grantedScopes: ["https://www.googleapis.com/auth/meetings.space.created"],
    ...encrypted,
    connectedBy: adminUser._id,
    connectedAt: new Date(),
  });

  return {
    institute,
    adminUser,
    staffSelfCreator,
    staffManager,
    suspendedStaff,
    studentActive1,
    studentActive2,
    studentInactive,
    studentUser,
    subjectLinked,
    subjectOther,
    subjectInactive,
    course1,
    course2,
    course3,
    batchCourse1,
    batchCourse3,
    tokens,
  };
};

before(async () => {
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(mongodbUri, { serverSelectionTimeoutMS: 10000 });

  const getInstituteModel = (await import("../src/models/Institute.js")).default;
  Institute = getInstituteModel(mongoose.connection);
  Role = (await import("../src/models/Role.js")).default;
  User = (await import("../src/models/User.js")).default;
  Subject = (await import("../src/models/Subject.js")).default;
  Course = (await import("../src/models/Course.js")).default;
  Batch = (await import("../src/models/Batch.js")).default;
  Student = (await import("../src/models/Student.js")).default;
  StudentAdmission = (await import("../src/models/StudentAdmission.js")).default;
  LiveClass = (await import("../src/models/LiveClass.js")).default;
  GoogleMeetIntegration = (await import("../src/models/GoogleMeetIntegration.js")).default;
  ({ encryptToken } = await import("../src/services/liveClass/tokenCrypto.service.js"));
  ({ PERMISSIONS } = await import("../src/constants/permissions.js"));

  globalThis.fetch = async (url, options) => {
    const target = String(url);
    if (target.startsWith("https://oauth2.googleapis.com/token")) {
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({ access_token: "ya29.p722-test-token" });
        },
      };
    }
    if (target.startsWith("https://meet.googleapis.com/v2/spaces")) {
      spaceSeq += 1;
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            name: `spaces/p722Space${spaceSeq}`,
            meetingUri: `https://meet.google.com/p72-2abc-00${spaceSeq}`,
            meetingCode: `p72-2abc-00${spaceSeq}`,
            config: { accessType: "TRUSTED" },
          });
        },
      };
    }
    return originalFetch(url, options);
  };

  await Promise.all([
    LiveClass.syncIndexes(),
    Role.syncIndexes(),
    Subject.syncIndexes(),
    Batch.syncIndexes(),
    Student.syncIndexes(),
  ]);

  const app = (await import("../src/app.js")).default;
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;

  bundleA = await makeInstituteBundle("a");
  bundleB = await makeInstituteBundle("b");
});

after(async () => {
  globalThis.fetch = originalFetch;
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (mongoose?.connection?.readyState === 1) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

test("1. Legacy create payload with course_id, batch_id and facultyId preserves compatibility", async () => {
  const res = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      instituteId: String(bundleB.institute._id),
      title: "Legacy Payload Class",
      course_id: String(bundleA.course1._id),
      batch_id: String(bundleA.batchCourse1._id),
      facultyId: String(bundleA.staffManager._id),
      scheduledStartAt: "2027-01-05T09:00:00.000Z",
      scheduledEndAt: "2027-01-05T10:00:00.000Z",
      status: "Draft",
    },
  });

  assert.equal(res.status, 201);
  const lc = res.data.data.liveClass;
  assert.equal(lc.course.id, String(bundleA.course1._id));
  assert.equal(lc.batch.id, String(bundleA.batchCourse1._id));
  assert.equal(lc.faculty.id, String(bundleA.staffManager._id));
  assert.deepEqual(lc.courseIds, [String(bundleA.course1._id)]);
  assert.deepEqual(lc.conductorIds, [String(bundleA.staffManager._id)]);
  assert.equal(lc.audience, null);

  const dbDoc = await LiveClass.findById(lc.id).lean();
  assert.equal(String(dbDoc.instituteId), String(bundleA.institute._id));
  assert.equal("audience" in dbDoc, false);
});

test("2. New payload with multiple deduplicated courseIds validates and accepts matching subject", async () => {
  const res = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Multi Course Class",
      courseIds: [
        String(bundleA.course1._id),
        String(bundleA.course2._id),
        String(bundleA.course1._id),
      ],
      subject_id: String(bundleA.subjectOther._id),
      facultyId: String(bundleA.adminUser._id),
      scheduledStartAt: "2027-01-06T09:00:00.000Z",
      scheduledEndAt: "2027-01-06T10:00:00.000Z",
      status: "Draft",
    },
  });

  assert.equal(res.status, 201);
  const lc = res.data.data.liveClass;
  assert.equal(lc.course, null);
  assert.deepEqual(lc.courseIds, [
    String(bundleA.course1._id),
    String(bundleA.course2._id),
  ]);
  assert.equal(lc.subject.id, String(bundleA.subjectOther._id));
});

test("3 & 4. New payload without courses and without batch validates and does not trigger false batchless conflicts", async () => {
  const firstRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "General Orientation A",
      courseIds: [],
      facultyId: String(bundleA.adminUser._id),
      scheduledStartAt: "2027-01-07T09:00:00.000Z",
      scheduledEndAt: "2027-01-07T10:00:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(firstRes.status, 201);
  assert.equal(firstRes.data.data.liveClass.course, null);
  assert.deepEqual(firstRes.data.data.liveClass.courseIds, []);
  assert.equal(firstRes.data.data.liveClass.batch, null);

  // Overlapping slot with a different creator/conductor and also batch_id = null must NOT conflict on null batch_id
  const secondRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.staffManager,
    body: {
      title: "General Orientation B",
      facultyId: String(bundleA.staffManager._id),
      scheduledStartAt: "2027-01-07T09:00:00.000Z",
      scheduledEndAt: "2027-01-07T10:00:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(secondRes.status, 201);
  assert.equal(secondRes.data.data.liveClass.batch, null);
});

test("5 & 6. Single optional subject and invalid/cross-institute subject & course references", async () => {
  // Single optional subject without courses succeeds
  const okRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Subject Only Session",
      subject_id: String(bundleA.subjectLinked._id),
      facultyId: String(bundleA.adminUser._id),
      scheduledStartAt: "2027-01-08T09:00:00.000Z",
      scheduledEndAt: "2027-01-08T10:00:00.000Z",
    },
  });
  assert.equal(okRes.status, 201);
  assert.equal(okRes.data.data.liveClass.subject.id, String(bundleA.subjectLinked._id));

  // Multiple subjects rejected
  const multiSubjectRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Multi Subject Invalid",
      subject_id: [String(bundleA.subjectLinked._id), String(bundleA.subjectOther._id)],
      facultyId: String(bundleA.adminUser._id),
      scheduledStartAt: "2027-01-08T11:00:00.000Z",
      scheduledEndAt: "2027-01-08T12:00:00.000Z",
    },
  });
  assert.equal(multiSubjectRes.status, 400);

  // Subject not linked to selected courses rejected
  const unlinkedSubjectRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Mismatched Subject",
      courseIds: [String(bundleA.course1._id)],
      subject_id: String(bundleA.subjectOther._id),
      facultyId: String(bundleA.adminUser._id),
      scheduledStartAt: "2027-01-08T11:00:00.000Z",
      scheduledEndAt: "2027-01-08T12:00:00.000Z",
    },
  });
  assert.equal(unlinkedSubjectRes.status, 400);

  // Inactive subject rejected
  const inactiveSubjectRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Inactive Subject",
      subject_id: String(bundleA.subjectInactive._id),
      facultyId: String(bundleA.adminUser._id),
      scheduledStartAt: "2027-01-08T11:00:00.000Z",
      scheduledEndAt: "2027-01-08T12:00:00.000Z",
    },
  });
  assert.equal(inactiveSubjectRes.status, 400);

  // Cross-institute course in courseIds rejected
  const crossCourseRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Cross Institute CourseIds",
      courseIds: [String(bundleA.course1._id), String(bundleB.course1._id)],
      facultyId: String(bundleA.adminUser._id),
      scheduledStartAt: "2027-01-08T11:00:00.000Z",
      scheduledEndAt: "2027-01-08T12:00:00.000Z",
    },
  });
  assert.equal(crossCourseRes.status, 404);
});

test("7. Batch/course mismatch rejected, while batch matching one of multiple courseIds succeeds", async () => {
  const mismatchRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Batch Mismatch Multi Course",
      courseIds: [String(bundleA.course1._id), String(bundleA.course2._id)],
      batch_id: String(bundleA.batchCourse3._id),
      facultyId: String(bundleA.adminUser._id),
      scheduledStartAt: "2027-01-09T09:00:00.000Z",
      scheduledEndAt: "2027-01-09T10:00:00.000Z",
    },
  });
  assert.equal(mismatchRes.status, 400);

  const matchRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Batch Matches Second Course",
      courseIds: [String(bundleA.course2._id), String(bundleA.course3._id)],
      batch_id: String(bundleA.batchCourse3._id),
      facultyId: String(bundleA.adminUser._id),
      scheduledStartAt: "2027-01-09T09:00:00.000Z",
      scheduledEndAt: "2027-01-09T10:00:00.000Z",
    },
  });
  assert.equal(matchRes.status, 201);
  assert.equal(matchRes.data.data.liveClass.batch.id, String(bundleA.batchCourse3._id));
});

test("8 & 9. Multiple valid conductors synchronize primary facultyId, and invalid/cross-institute/unauthorized conductors are rejected", async () => {
  // Multiple conductors without explicit facultyId resolves primary facultyId to first conductor
  const multiRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Multi Conductor Class",
      conductorIds: [
        String(bundleA.staffManager._id),
        String(bundleA.adminUser._id),
        String(bundleA.staffManager._id),
      ],
      scheduledStartAt: "2027-01-10T09:00:00.000Z",
      scheduledEndAt: "2027-01-10T10:00:00.000Z",
    },
  });
  assert.equal(multiRes.status, 201);
  assert.equal(multiRes.data.data.liveClass.faculty.id, String(bundleA.staffManager._id));
  assert.deepEqual(multiRes.data.data.liveClass.conductorIds, [
    String(bundleA.staffManager._id),
    String(bundleA.adminUser._id),
  ]);

  // Empty conductors with no facultyId succeeds in manual mode without requiring separate teacher selection
  const emptyConductorRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Manual Host Only",
      conductorIds: [],
      scheduledStartAt: "2027-01-10T11:00:00.000Z",
      scheduledEndAt: "2027-01-10T12:00:00.000Z",
    },
  });
  assert.equal(emptyConductorRes.status, 201);
  assert.equal(emptyConductorRes.data.data.liveClass.faculty, null);
  assert.deepEqual(emptyConductorRes.data.data.liveClass.conductorIds, []);

  // Cross-institute conductor rejected
  const crossConductorRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Cross Institute Conductor",
      conductorIds: [String(bundleA.adminUser._id), String(bundleB.adminUser._id)],
      scheduledStartAt: "2027-01-10T11:00:00.000Z",
      scheduledEndAt: "2027-01-10T12:00:00.000Z",
    },
  });
  assert.equal(crossConductorRes.status, 404);

  // Suspended conductor rejected
  const suspendedConductorRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Suspended Conductor",
      conductorIds: [String(bundleA.suspendedStaff._id)],
      scheduledStartAt: "2027-01-10T11:00:00.000Z",
      scheduledEndAt: "2027-01-10T12:00:00.000Z",
    },
  });
  assert.equal(suspendedConductorRes.status, 400);

  // Student user as conductor rejected
  const studentConductorRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Student Conductor",
      conductorIds: [String(bundleA.studentUser._id)],
      scheduledStartAt: "2027-01-10T11:00:00.000Z",
      scheduledEndAt: "2027-01-10T12:00:00.000Z",
    },
  });
  assert.equal(studentConductorRes.status, 400);

  // Staff without manage permission cannot assign other conductors via conductorIds
  const forbiddenOtherRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.staffSelfCreator,
    body: {
      title: "Self Creator Assigning Other",
      conductorIds: [String(bundleA.staffSelfCreator._id), String(bundleA.staffManager._id)],
      scheduledStartAt: "2027-01-10T11:00:00.000Z",
      scheduledEndAt: "2027-01-10T12:00:00.000Z",
    },
  });
  assert.equal(forbiddenOtherRes.status, 403);
});

test("10, 11, 12, 13 & 14. Student & faculty audience validation and mode enforcement", async () => {
  // 10. Selected student audience with valid IDs
  const selectedStudentsRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Selected Students Class",
      facultyId: String(bundleA.adminUser._id),
      audience: {
        studentMode: "selected",
        studentIds: [
          String(bundleA.studentActive1._id),
          String(bundleA.studentActive2._id),
          String(bundleA.studentActive1._id),
        ],
        facultyMode: "none",
        facultyIds: [String(bundleA.staffManager._id)],
      },
      scheduledStartAt: "2027-01-11T09:00:00.000Z",
      scheduledEndAt: "2027-01-11T10:00:00.000Z",
    },
  });
  assert.equal(selectedStudentsRes.status, 201);
  assert.deepEqual(selectedStudentsRes.data.data.liveClass.audience, {
    studentMode: "selected",
    studentIds: [
      String(bundleA.studentActive1._id),
      String(bundleA.studentActive2._id),
    ],
    facultyMode: "none",
    facultyIds: [],
  });

  // Cross-institute or inactive student rejected
  const crossStudentRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Cross Institute Student Audience",
      facultyId: String(bundleA.adminUser._id),
      audience: {
        studentMode: "selected",
        studentIds: [String(bundleB.studentActive1._id)],
      },
      scheduledStartAt: "2027-01-11T11:00:00.000Z",
      scheduledEndAt: "2027-01-11T12:00:00.000Z",
    },
  });
  assert.equal(crossStudentRes.status, 404);

  const inactiveStudentRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Inactive Student Audience",
      facultyId: String(bundleA.adminUser._id),
      audience: {
        studentMode: "selected",
        studentIds: [String(bundleA.studentInactive._id)],
      },
      scheduledStartAt: "2027-01-11T11:00:00.000Z",
      scheduledEndAt: "2027-01-11T12:00:00.000Z",
    },
  });
  assert.equal(inactiveStudentRes.status, 400);

  // 11. Selected student audience without IDs rejected
  const missingStudentIdsRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Missing Selected Student IDs",
      facultyId: String(bundleA.adminUser._id),
      audience: {
        studentMode: "selected",
        studentIds: [],
      },
      scheduledStartAt: "2027-01-11T11:00:00.000Z",
      scheduledEndAt: "2027-01-11T12:00:00.000Z",
    },
  });
  assert.equal(missingStudentIdsRes.status, 400);

  // 12. All and academic student modes
  const allStudentsRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "All Students Class",
      facultyId: String(bundleA.adminUser._id),
      audience: {
        studentMode: "all",
        studentIds: [String(bundleA.studentActive1._id)],
        facultyMode: "all",
        facultyIds: [String(bundleA.staffManager._id)],
      },
      scheduledStartAt: "2027-01-12T09:00:00.000Z",
      scheduledEndAt: "2027-01-12T10:00:00.000Z",
    },
  });
  assert.equal(allStudentsRes.status, 201);
  assert.deepEqual(allStudentsRes.data.data.liveClass.audience, {
    studentMode: "all",
    studentIds: [],
    facultyMode: "all",
    facultyIds: [],
  });

  // Academic mode without course or batch rejected
  const invalidAcademicRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Invalid Academic Scope",
      facultyId: String(bundleA.adminUser._id),
      audience: {
        studentMode: "academic",
        facultyMode: "none",
      },
      scheduledStartAt: "2027-01-12T11:00:00.000Z",
      scheduledEndAt: "2027-01-12T12:00:00.000Z",
    },
  });
  assert.equal(invalidAcademicRes.status, 400);

  // Academic mode with courseIds succeeds
  const validAcademicRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Valid Academic Scope",
      courseIds: [String(bundleA.course1._id)],
      facultyId: String(bundleA.adminUser._id),
      audience: {
        studentMode: "academic",
        facultyMode: "selected",
        facultyIds: [String(bundleA.staffSelfCreator._id)],
      },
      scheduledStartAt: "2027-01-12T13:00:00.000Z",
      scheduledEndAt: "2027-01-12T14:00:00.000Z",
    },
  });
  assert.equal(validAcademicRes.status, 201);
  assert.deepEqual(validAcademicRes.data.data.liveClass.audience, {
    studentMode: "academic",
    studentIds: [],
    facultyMode: "selected",
    facultyIds: [String(bundleA.staffSelfCreator._id)],
  });
  // Faculty audience membership does NOT grant conductor membership
  assert.deepEqual(validAcademicRes.data.data.liveClass.conductorIds, [
    String(bundleA.adminUser._id),
  ]);

  // 13. Selected faculty without IDs or cross-institute/student faculty rejected
  const missingFacultyIdsRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Missing Faculty Audience IDs",
      facultyId: String(bundleA.adminUser._id),
      audience: {
        studentMode: "all",
        facultyMode: "selected",
      },
      scheduledStartAt: "2027-01-12T15:00:00.000Z",
      scheduledEndAt: "2027-01-12T16:00:00.000Z",
    },
  });
  assert.equal(missingFacultyIdsRes.status, 400);

  const studentAsFacultyAudienceRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Student In Faculty Audience",
      facultyId: String(bundleA.adminUser._id),
      audience: {
        studentMode: "all",
        facultyMode: "selected",
        facultyIds: [String(bundleA.studentUser._id)],
      },
      scheduledStartAt: "2027-01-12T15:00:00.000Z",
      scheduledEndAt: "2027-01-12T16:00:00.000Z",
    },
  });
  assert.equal(studentAsFacultyAudienceRes.status, 400);

  // 14. Invalid audience modes rejected
  const invalidStudentModeRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Invalid Student Mode",
      facultyId: String(bundleA.adminUser._id),
      audience: {
        studentMode: "everyone",
        facultyMode: "none",
      },
      scheduledStartAt: "2027-01-12T15:00:00.000Z",
      scheduledEndAt: "2027-01-12T16:00:00.000Z",
    },
  });
  assert.equal(invalidStudentModeRes.status, 400);

  const invalidFacultyModeRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Invalid Faculty Mode",
      facultyId: String(bundleA.adminUser._id),
      audience: {
        studentMode: "all",
        facultyMode: "department",
      },
      scheduledStartAt: "2027-01-12T15:00:00.000Z",
      scheduledEndAt: "2027-01-12T16:00:00.000Z",
    },
  });
  assert.equal(invalidFacultyModeRes.status, 400);
});

test("15. Partial update preserves omitted fields and legacy documents without audience", async () => {
  // New-style class with courseIds, subject, batch, multiple conductors, and audience
  const createdRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Partial Update Base",
      description: "Original description",
      courseIds: [String(bundleA.course1._id), String(bundleA.course2._id)],
      subject_id: String(bundleA.subjectLinked._id),
      batch_id: String(bundleA.batchCourse1._id),
      conductorIds: [String(bundleA.adminUser._id), String(bundleA.staffManager._id)],
      audience: {
        studentMode: "selected",
        studentIds: [String(bundleA.studentActive1._id)],
        facultyMode: "selected",
        facultyIds: [String(bundleA.staffSelfCreator._id)],
      },
      scheduledStartAt: "2027-01-13T09:00:00.000Z",
      scheduledEndAt: "2027-01-13T10:00:00.000Z",
    },
  });
  assert.equal(createdRes.status, 201);
  const classId = createdRes.data.data.liveClass.id;

  // Partial update changing only title must NOT erase any omitted fields
  const titleOnlyUpdate = await request(
    bundleA.institute,
    `/api/live-classes/${classId}`,
    {
      method: "PUT",
      token: bundleA.tokens.admin,
      body: { title: "Partial Update Renamed" },
    }
  );
  assert.equal(titleOnlyUpdate.status, 200);
  const updated = titleOnlyUpdate.data.data.liveClass;
  assert.equal(updated.title, "Partial Update Renamed");
  assert.equal(updated.description, "Original description");
  assert.deepEqual(updated.courseIds, [
    String(bundleA.course1._id),
    String(bundleA.course2._id),
  ]);
  assert.equal(updated.subject.id, String(bundleA.subjectLinked._id));
  assert.equal(updated.batch.id, String(bundleA.batchCourse1._id));
  assert.deepEqual(updated.conductorIds, [
    String(bundleA.adminUser._id),
    String(bundleA.staffManager._id),
  ]);
  assert.deepEqual(updated.audience, {
    studentMode: "selected",
    studentIds: [String(bundleA.studentActive1._id)],
    facultyMode: "selected",
    facultyIds: [String(bundleA.staffSelfCreator._id)],
  });

  // Partial audience update changing only studentMode preserves facultyMode & facultyIds
  const partialAudUpdate = await request(
    bundleA.institute,
    `/api/live-classes/${classId}`,
    {
      method: "PUT",
      token: bundleA.tokens.admin,
      body: { audience: { studentMode: "all" } },
    }
  );
  assert.equal(partialAudUpdate.status, 200);
  assert.deepEqual(partialAudUpdate.data.data.liveClass.audience, {
    studentMode: "all",
    studentIds: [],
    facultyMode: "selected",
    facultyIds: [String(bundleA.staffSelfCreator._id)],
  });

  // Explicit null clears optional subject_id and batch_id without affecting courseIds
  const explicitClearUpdate = await request(
    bundleA.institute,
    `/api/live-classes/${classId}`,
    {
      method: "PUT",
      token: bundleA.tokens.admin,
      body: { subject_id: null, batch_id: null },
    }
  );
  assert.equal(explicitClearUpdate.status, 200);
  assert.equal(explicitClearUpdate.data.data.liveClass.subject, null);
  assert.equal(explicitClearUpdate.data.data.liveClass.batch, null);
  assert.deepEqual(explicitClearUpdate.data.data.liveClass.courseIds, [
    String(bundleA.course1._id),
    String(bundleA.course2._id),
  ]);

  // Legacy stored document without courseIds/conductorIds/audience retains absence of audience on partial edit
  const legacyRawId = new mongoose.Types.ObjectId();
  await LiveClass.collection.insertOne({
    _id: legacyRawId,
    instituteId: bundleA.institute._id,
    title: "Pre-7.2 Legacy Stored",
    description: "",
    course_id: bundleA.course1._id,
    subject_id: bundleA.subjectLinked._id,
    batch_id: bundleA.batchCourse1._id,
    facultyId: bundleA.adminUser._id,
    scheduledStartAt: new Date("2027-01-14T09:00:00.000Z"),
    scheduledEndAt: new Date("2027-01-14T10:00:00.000Z"),
    status: "Draft",
    provider: "google_meet",
    providerRoomId: null,
    createdBy: bundleA.adminUser._id,
  });

  const legacyEditRes = await request(
    bundleA.institute,
    `/api/live-classes/${legacyRawId}`,
    {
      method: "PUT",
      token: bundleA.tokens.admin,
      body: { title: "Pre-7.2 Legacy Edited" },
    }
  );
  assert.equal(legacyEditRes.status, 200);
  assert.equal(legacyEditRes.data.data.liveClass.audience, null);
  assert.equal(
    legacyEditRes.data.data.liveClass.course.id,
    String(bundleA.course1._id)
  );
  const rawAfter = await LiveClass.collection.findOne({ _id: legacyRawId });
  assert.equal("audience" in rawAfter, false);
});
