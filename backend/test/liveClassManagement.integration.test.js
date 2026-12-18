import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_live_classes_mgmt_test_${runId}`;
const mongodbUri =
  process.env.EMS_LIVE_CLASSES_MGMT_TEST_URI ||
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
    /^ems_live_classes_mgmt_test_[a-z0-9_]+$/i.test(dbName),
    "Integration tests require a dedicated ems_live_classes_mgmt_test_* database."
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
      meetingUrl: "https://meet.google.com/mgm-test-001",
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
    name: `LiveClass Test Institute ${key} ${runId}`,
    slug: `lc-mgmt-${key}-${domainRunId}`,
    contactEmail: `lc-${key}-${runId}@test.invalid`,
    databaseName: `lc-mgmt-db-${key}-${runId}`,
    domain: `lc-${key}-${domainRunId}.test.invalid`,
    status: "active",
    provisioningStatus: "ready",
  });
  const instituteId = institute._id;

  const password = "StrongTestPassword!234";

  const roleViewOnly = await Role.create({
    instituteId,
    name: `lc_view_${key}_${runId}`.toLowerCase(),
    label: "Live View Only",
    roleType: "staff",
    isSystem: false,
    isActive: true,
    permissions: [PERMISSIONS.LIVE_CLASSES_VIEW],
  });

  const roleSelfCreator = await Role.create({
    instituteId,
    name: `lc_creator_${key}_${runId}`.toLowerCase(),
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
    name: `lc_manager_${key}_${runId}`.toLowerCase(),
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
    email: `lc-admin-${key}-${runId}@test.invalid`,
    password,
    role: "admin",
    status: "active",
  });

  const staffViewOnly = await User.create({
    instituteId,
    name: `Staff View ${key}`,
    email: `lc-view-${key}-${runId}@test.invalid`,
    password,
    role: "staff",
    assignedRole: roleViewOnly._id,
    status: "active",
  });

  const staffSelfCreator = await User.create({
    instituteId,
    name: `Staff Creator ${key}`,
    email: `lc-creator-${key}-${runId}@test.invalid`,
    password,
    role: "staff",
    assignedRole: roleSelfCreator._id,
    status: "active",
  });

  const staffManager = await User.create({
    instituteId,
    name: `Staff Manager ${key}`,
    email: `lc-manager-${key}-${runId}@test.invalid`,
    password,
    role: "staff",
    assignedRole: roleManager._id,
    status: "active",
  });

  const studentRecord = await Student.create({
    instituteId,
    rollNo: `LC-ROLL-${key}-${runId}`,
    firstName: `Student${key}`,
    surname: "User",
    mobile: key === "a" ? "9000010001" : "9000010002",
    email: `lc-student-rec-${key}-${runId}@test.invalid`,
    status: "active",
  });

  const studentUser = await User.create({
    instituteId,
    name: `Student ${key}`,
    email: `lc-student-${key}-${runId}@test.invalid`,
    password,
    role: "student",
    studentRecord: studentRecord._id,
    status: "active",
  });

  const subject = await Subject.create({
    instituteId,
    subjectName: `Subject ${key}`,
    subjectCode: `SUB${key.toUpperCase()}${runId.slice(-4)}`,
    status: "Active",
  });

  const unlinkedSubject = await Subject.create({
    instituteId,
    subjectName: `Unlinked Subject ${key}`,
    subjectCode: `UNL${key.toUpperCase()}${runId.slice(-4)}`,
    status: "Active",
  });

  const course = await Course.create({
    instituteId,
    courseTitle: `Course ${key}`,
    courseType: "Online",
    subjects: [subject._id],
    mrp: 5000,
    price: 4000,
    status: "Published",
  });

  const otherCourse = await Course.create({
    instituteId,
    courseTitle: `Other Course ${key}`,
    courseType: "Online",
    subjects: [],
    mrp: 5000,
    price: 4000,
    status: "Published",
  });

  const batch1 = await Batch.create({
    instituteId,
    course_id: course._id,
    batch_name: `Batch 1 ${key} ${runId}`,
    max_seats: 30,
    available_seats: 30,
    status: "Ongoing",
  });

  const batch2 = await Batch.create({
    instituteId,
    course_id: course._id,
    batch_name: `Batch 2 ${key} ${runId}`,
    max_seats: 30,
    available_seats: 30,
    status: "Ongoing",
  });

  const otherCourseBatch = await Batch.create({
    instituteId,
    course_id: otherCourse._id,
    batch_name: `Other Batch ${key} ${runId}`,
    max_seats: 30,
    available_seats: 30,
    status: "Ongoing",
  });

  const tokens = {
    admin: await login(institute, adminUser.email, password, "admin"),
    staffViewOnly: await login(institute, staffViewOnly.email, password, "staff"),
    staffSelfCreator: await login(institute, staffSelfCreator.email, password, "staff"),
    staffManager: await login(institute, staffManager.email, password, "staff"),
    student: await login(institute, studentUser.email, password, "student"),
  };

  const encrypted = encryptToken(`1//refresh-mgmt-${key}`, { instituteId });
  await GoogleMeetIntegration.create({
    instituteId,
    status: "connected",
    connectedGoogleEmail: `host-${key}@test.invalid`,
    connectedGoogleSub: `sub-${key}`,
    grantedScopes: ["https://www.googleapis.com/auth/meetings.space.created"],
    ...encrypted,
    connectedBy: adminUser._id,
    connectedAt: new Date(),
  });

  return {
    institute,
    adminUser,
    staffViewOnly,
    staffSelfCreator,
    staffManager,
    studentUser,
    subject,
    unlinkedSubject,
    course,
    otherCourse,
    batch1,
    batch2,
    otherCourseBatch,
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
          return JSON.stringify({ access_token: "ya29.mgmt-test-token" });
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
            name: `spaces/mgmtSpace${spaceSeq}`,
            meetingUri: `https://meet.google.com/abc-defg-00${spaceSeq}`,
            meetingCode: `abc-defg-00${spaceSeq}`,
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

test("Admin CRUD, draft/schedule/reschedule/cancel, summary, filters, and pagination", async () => {
  // Unauthenticated and student access rejected
  const unauthRes = await request(bundleA.institute, "/api/live-classes");
  assert.equal(unauthRes.status, 401);

  const studentRes = await request(bundleA.institute, "/api/live-classes", {
    token: bundleA.tokens.student,
  });
  assert.equal(studentRes.status, 403);

  // Faculty options include active admin + staff for Admin
  const facultyRes = await request(
    bundleA.institute,
    "/api/live-classes/faculty-options",
    { token: bundleA.tokens.admin }
  );
  assert.equal(facultyRes.status, 200);
  assert.equal(facultyRes.data.data.canAssignOthers, true);
  assert.ok(facultyRes.data.data.faculty.some((f) => f.role === "admin"));
  assert.ok(facultyRes.data.data.faculty.some((f) => f.role === "staff"));

  // Create Draft class (untrusted instituteId/providerRoomId in body must be ignored)
  const draftRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      instituteId: String(bundleB.institute._id),
      providerRoomId: "spoofed_room_id_should_be_ignored",
      provider: "zoom",
      title: "Draft Architecture Session",
      description: "Initial draft",
      course_id: String(bundleA.course._id),
      subject_id: String(bundleA.subject._id),
      batch_id: String(bundleA.batch1._id),
      facultyId: String(bundleA.staffSelfCreator._id),
      scheduledStartAt: "2026-12-26T09:00:00.000Z",
      scheduledEndAt: "2026-12-26T10:00:00.000Z",
      status: "Draft",
    },
  });
  assert.equal(draftRes.status, 201);
  const draftClass = draftRes.data.data.liveClass;
  assert.equal(draftClass.status, "Draft");
  assert.equal(draftClass.meetingMode, "manual");
  assert.equal(draftClass.meetingPlatform, "google_meet");
  assert.equal(draftClass.provider, null);
  assert.equal(draftClass.providerRoomId, undefined);

  const storedDraft = await LiveClass.findById(draftClass.id).lean();
  assert.equal(String(storedDraft.instituteId), String(bundleA.institute._id));
  assert.notEqual(
    storedDraft.providerRoomId,
    "spoofed_room_id_should_be_ignored"
  );

  // Edit Draft and reschedule
  const editRes = await request(
    bundleA.institute,
    `/api/live-classes/${draftClass.id}`,
    {
      method: "PUT",
      token: bundleA.tokens.admin,
      body: {
        title: "Updated Architecture Session",
        scheduledStartAt: "2026-12-26T10:00:00.000Z",
        scheduledEndAt: "2026-12-26T11:30:00.000Z",
      },
    }
  );
  assert.equal(editRes.status, 200);
  assert.equal(editRes.data.data.liveClass.title, "Updated Architecture Session");

  // Publish / schedule Draft
  const scheduleRes = await request(
    bundleA.institute,
    `/api/live-classes/${draftClass.id}/schedule`,
    {
      method: "PATCH",
      token: bundleA.tokens.admin,
    }
  );
  assert.equal(scheduleRes.status, 200);
  assert.equal(scheduleRes.data.data.liveClass.status, "Scheduled");

  // Create second scheduled class for pagination/filtering (non-overlapping back-to-back)
  const secondRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Back-to-Back Session",
      course_id: String(bundleA.course._id),
      batch_id: String(bundleA.batch1._id),
      facultyId: String(bundleA.staffManager._id),
      scheduledStartAt: "2026-12-26T11:30:00.000Z",
      scheduledEndAt: "2026-12-26T12:30:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(secondRes.status, 201);
  const secondClass = secondRes.data.data.liveClass;

  // Move second class to Draft, then Cancel with mandatory reason check
  const toDraftRes = await request(
    bundleA.institute,
    `/api/live-classes/${secondClass.id}/draft`,
    {
      method: "PATCH",
      token: bundleA.tokens.admin,
    }
  );
  assert.equal(toDraftRes.status, 200);
  assert.equal(toDraftRes.data.data.liveClass.status, "Draft");

  const missingReasonRes = await request(
    bundleA.institute,
    `/api/live-classes/${secondClass.id}/cancel`,
    {
      method: "PATCH",
      token: bundleA.tokens.admin,
      body: { cancellationReason: "" },
    }
  );
  assert.equal(missingReasonRes.status, 400);

  const cancelRes = await request(
    bundleA.institute,
    `/api/live-classes/${secondClass.id}/cancel`,
    {
      method: "PATCH",
      token: bundleA.tokens.admin,
      body: { cancellationReason: "Faculty unavailable due to workshop." },
    }
  );
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.data.data.liveClass.status, "Cancelled");
  assert.equal(
    cancelRes.data.data.liveClass.cancellationReason,
    "Faculty unavailable due to workshop."
  );

  // Summary counts reflect real DB state
  const summaryRes = await request(
    bundleA.institute,
    "/api/live-classes/summary",
    { token: bundleA.tokens.admin }
  );
  assert.equal(summaryRes.status, 200);
  assert.deepEqual(summaryRes.data.data.summary, {
    total: 2,
    upcoming: 1,
    live: 0,
    completed: 0,
    cancelled: 1,
    draft: 0,
  });

  // Pagination & filters
  const page1Res = await request(
    bundleA.institute,
    "/api/live-classes?page=1&limit=1&status=Scheduled&date=2026-12-26",
    { token: bundleA.tokens.admin }
  );
  assert.equal(page1Res.status, 200);
  assert.equal(page1Res.data.data.liveClasses.length, 1);
  assert.equal(page1Res.data.data.pagination.total, 1);
  assert.equal(page1Res.data.data.liveClasses[0].id, draftClass.id);

  const searchRes = await request(
    bundleA.institute,
    "/api/live-classes?search=Updated%20Architecture",
    { token: bundleA.tokens.admin }
  );
  assert.equal(searchRes.status, 200);
  assert.equal(searchRes.data.data.liveClasses.length, 1);
});

test("Staff permissions, faculty-self assignment restriction, and assigned-class scoping", async () => {
  // Staff with view-only cannot create
  const viewOnlyCreate = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.staffViewOnly,
    body: {
      title: "Unauthorized Create",
      course_id: String(bundleA.course._id),
      batch_id: String(bundleA.batch2._id),
      facultyId: String(bundleA.staffViewOnly._id),
      scheduledStartAt: "2026-12-27T09:00:00.000Z",
      scheduledEndAt: "2026-12-27T10:00:00.000Z",
    },
  });
  assert.equal(viewOnlyCreate.status, 403);

  // Staff with create (no manage) cannot assign another faculty member
  const assignOtherRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.staffSelfCreator,
    body: {
      title: "Other Faculty Attempt",
      course_id: String(bundleA.course._id),
      batch_id: String(bundleA.batch2._id),
      facultyId: String(bundleA.staffManager._id),
      scheduledStartAt: "2026-12-27T09:00:00.000Z",
      scheduledEndAt: "2026-12-27T10:00:00.000Z",
    },
  });
  assert.equal(assignOtherRes.status, 403);

  // Staff with create (no manage) CAN create for themselves
  const selfCreateRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.staffSelfCreator,
    body: {
      title: "Staff Self-Assigned Class",
      course_id: String(bundleA.course._id),
      batch_id: String(bundleA.batch2._id),
      scheduledStartAt: "2026-12-27T09:00:00.000Z",
      scheduledEndAt: "2026-12-27T10:00:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(selfCreateRes.status, 201);
  const selfClass = selfCreateRes.data.data.liveClass;
  assert.equal(selfClass.host.id, String(bundleA.staffSelfCreator._id));
  assert.equal(selfClass.faculty, null);

  // Admin creates a class assigned to staffManager
  const managerClassRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Manager Assigned Class",
      course_id: String(bundleA.course._id),
      batch_id: String(bundleA.batch2._id),
      facultyId: String(bundleA.staffManager._id),
      scheduledStartAt: "2026-12-27T11:00:00.000Z",
      scheduledEndAt: "2026-12-27T12:00:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(managerClassRes.status, 201);
  const managerClass = managerClassRes.data.data.liveClass;

  // Staff without manage only sees their own assigned classes and gets 403 on other's class
  const scopedListRes = await request(bundleA.institute, "/api/live-classes", {
    token: bundleA.tokens.staffSelfCreator,
  });
  assert.equal(scopedListRes.status, 200);
  assert.ok(
    scopedListRes.data.data.liveClasses.every(
      (c) => c.host?.id === String(bundleA.staffSelfCreator._id)
    )
  );
  assert.ok(
    !scopedListRes.data.data.liveClasses.some((c) => c.id === managerClass.id)
  );

  const otherDetailRes = await request(
    bundleA.institute,
    `/api/live-classes/${managerClass.id}`,
    { token: bundleA.tokens.staffSelfCreator }
  );
  assert.equal(otherDetailRes.status, 403);

  // Staff without manage cannot edit/schedule/cancel
  const unauthorizedEditRes = await request(
    bundleA.institute,
    `/api/live-classes/${selfClass.id}`,
    {
      method: "PUT",
      token: bundleA.tokens.staffSelfCreator,
      body: { title: "Blocked Edit" },
    }
  );
  assert.equal(unauthorizedEditRes.status, 403);

  // Staff WITH manage can see all classes and edit/assign other faculty
  const managerEditRes = await request(
    bundleA.institute,
    `/api/live-classes/${selfClass.id}`,
    {
      method: "PUT",
      token: bundleA.tokens.staffManager,
      body: {
        title: "Manager Updated Class",
        facultyId: String(bundleA.adminUser._id),
      },
    }
  );
  assert.equal(managerEditRes.status, 200);
  assert.equal(managerEditRes.data.data.liveClass.faculty.id, String(bundleA.adminUser._id));
});

test("Cross-institute rejection, reference validation, lifecycle guards, and schedule conflicts", async () => {
  // Cross-institute course/batch/subject/faculty rejected
  const crossCourseRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Cross Institute Course",
      course_id: String(bundleB.course._id),
      batch_id: String(bundleA.batch1._id),
      facultyId: String(bundleA.adminUser._id),
      scheduledStartAt: "2026-12-28T09:00:00.000Z",
      scheduledEndAt: "2026-12-28T10:00:00.000Z",
    },
  });
  assert.equal(crossCourseRes.status, 404);

  const crossBatchRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Cross Institute Batch",
      course_id: String(bundleA.course._id),
      batch_id: String(bundleB.batch1._id),
      facultyId: String(bundleA.adminUser._id),
      scheduledStartAt: "2026-12-28T09:00:00.000Z",
      scheduledEndAt: "2026-12-28T10:00:00.000Z",
    },
  });
  assert.equal(crossBatchRes.status, 404);

  const crossSubjectRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Cross Institute Subject",
      course_id: String(bundleA.course._id),
      subject_id: String(bundleB.subject._id),
      batch_id: String(bundleA.batch1._id),
      facultyId: String(bundleA.adminUser._id),
      scheduledStartAt: "2026-12-28T09:00:00.000Z",
      scheduledEndAt: "2026-12-28T10:00:00.000Z",
    },
  });
  assert.equal(crossSubjectRes.status, 404);

  const crossFacultyRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Cross Institute Faculty",
      course_id: String(bundleA.course._id),
      batch_id: String(bundleA.batch1._id),
      facultyId: String(bundleB.adminUser._id),
      scheduledStartAt: "2026-12-28T09:00:00.000Z",
      scheduledEndAt: "2026-12-28T10:00:00.000Z",
    },
  });
  assert.equal(crossFacultyRes.status, 404);

  // Batch mismatch and unlinked subject mismatch rejected
  const batchMismatchRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Batch Course Mismatch",
      course_id: String(bundleA.course._id),
      batch_id: String(bundleA.otherCourseBatch._id),
      facultyId: String(bundleA.adminUser._id),
      scheduledStartAt: "2026-12-28T09:00:00.000Z",
      scheduledEndAt: "2026-12-28T10:00:00.000Z",
    },
  });
  assert.equal(batchMismatchRes.status, 400);

  const subjectMismatchRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Unlinked Subject",
      course_id: String(bundleA.course._id),
      subject_id: String(bundleA.unlinkedSubject._id),
      batch_id: String(bundleA.batch1._id),
      facultyId: String(bundleA.adminUser._id),
      scheduledStartAt: "2026-12-28T09:00:00.000Z",
      scheduledEndAt: "2026-12-28T10:00:00.000Z",
    },
  });
  assert.equal(subjectMismatchRes.status, 400);

  // Invalid schedule dates rejected
  const invalidDatesRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Invalid Dates",
      course_id: String(bundleA.course._id),
      batch_id: String(bundleA.batch1._id),
      facultyId: String(bundleA.adminUser._id),
      scheduledStartAt: "2026-12-28T12:00:00.000Z",
      scheduledEndAt: "2026-12-28T11:00:00.000Z",
    },
  });
  assert.equal(invalidDatesRes.status, 400);

  // Create base scheduled class in Institute A for conflict & cross-tenant isolation tests
  const baseClassRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Primary Conflict Anchor",
      course_id: String(bundleA.course._id),
      batch_id: String(bundleA.batch1._id),
      facultyId: String(bundleA.adminUser._id),
      scheduledStartAt: "2026-12-29T09:00:00.000Z",
      scheduledEndAt: "2026-12-29T10:30:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(baseClassRes.status, 201);
  const baseClass = baseClassRes.data.data.liveClass;

  // Cross-institute read/update/cancel on Institute A's class must return 404 to Institute B
  const crossReadRes = await request(
    bundleB.institute,
    `/api/live-classes/${baseClass.id}`,
    { token: bundleB.tokens.admin }
  );
  assert.equal(crossReadRes.status, 404);

  const crossEditRes = await request(
    bundleB.institute,
    `/api/live-classes/${baseClass.id}`,
    {
      method: "PUT",
      token: bundleB.tokens.admin,
      body: { title: "Cross Tenant Hijack" },
    }
  );
  assert.equal(crossEditRes.status, 404);

  // Overlapping faculty on different batch -> 409
  const facultyOverlapRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Faculty Overlap",
      course_id: String(bundleA.course._id),
      batch_id: String(bundleA.batch2._id),
      facultyId: String(bundleA.adminUser._id),
      scheduledStartAt: "2026-12-29T10:00:00.000Z",
      scheduledEndAt: "2026-12-29T11:00:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(facultyOverlapRes.status, 409);

  // Overlapping batch with different faculty -> 409
  const batchOverlapRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Batch Overlap",
      course_id: String(bundleA.course._id),
      batch_id: String(bundleA.batch1._id),
      facultyId: String(bundleA.staffManager._id),
      scheduledStartAt: "2026-12-29T08:30:00.000Z",
      scheduledEndAt: "2026-12-29T09:30:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(batchOverlapRes.status, 409);

  // Updating base class within its own time slot must NOT self-conflict
  const selfUpdateRes = await request(
    bundleA.institute,
    `/api/live-classes/${baseClass.id}`,
    {
      method: "PUT",
      token: bundleA.tokens.admin,
      body: {
        title: "Primary Conflict Anchor Updated",
        scheduledStartAt: "2026-12-29T09:00:00.000Z",
        scheduledEndAt: "2026-12-29T10:15:00.000Z",
      },
    }
  );
  assert.equal(selfUpdateRes.status, 200);

  // Draft in the same overlapping slot is allowed until scheduled, then scheduling rejects with 409
  const overlappingDraftRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Overlapping Draft",
      course_id: String(bundleA.course._id),
      batch_id: String(bundleA.batch1._id),
      facultyId: String(bundleA.staffManager._id),
      scheduledStartAt: "2026-12-29T09:15:00.000Z",
      scheduledEndAt: "2026-12-29T10:00:00.000Z",
      status: "Draft",
    },
  });
  assert.equal(overlappingDraftRes.status, 201);

  const publishOverlapRes = await request(
    bundleA.institute,
    `/api/live-classes/${overlappingDraftRes.data.data.liveClass.id}/schedule`,
    {
      method: "PATCH",
      token: bundleA.tokens.admin,
    }
  );
  assert.equal(publishOverlapRes.status, 409);

  // Phase 2 forbids transitioning to Live or Completed via edit
  const invalidLiveEditRes = await request(
    bundleA.institute,
    `/api/live-classes/${baseClass.id}`,
    {
      method: "PUT",
      token: bundleA.tokens.admin,
      body: { status: "Live" },
    }
  );
  assert.equal(invalidLiveEditRes.status, 400);
});
