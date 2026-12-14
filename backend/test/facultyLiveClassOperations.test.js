import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_faculty_live_ops_test_${runId}`;
const mongodbUri =
  process.env.EMS_FACULTY_LIVE_OPS_TEST_URI ||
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
    /^ems_faculty_live_ops_test_[a-z0-9_]+$/i.test(dbName),
    "Tests require a dedicated ems_faculty_live_ops_test_* database."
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
process.env.GOOGLE_OAUTH_REDIRECT_URI =
  "http://127.0.0.1:5000/api/integrations/google-meet/oauth/callback";
process.env.GOOGLE_OAUTH_TOKEN_ENCRYPTION_KEY = crypto
  .randomBytes(32)
  .toString("hex");
process.env.LIVE_CLASS_START_EARLY_MINUTES = "15";
process.env.LIVE_CLASS_START_LATE_GRACE_MINUTES = "0";
delete process.env.EMS_DEV_INSTITUTE_ID;

const originalFetch = globalThis.fetch;
let spaceSeq = 0;
let googleCreateCalls = 0;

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

const apiRequest = async (
  institute,
  route,
  { token, method = "GET", body, origin = true } = {}
) => {
  const headers = {};
  if (origin) headers.origin = `http://${institute.domain}`;
  if (token) headers.authorization = `Bearer ${token}`;

  let payload;
  if (body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }

  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: payload,
  });

  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await response.json()
    : await response.text();

  return { status: response.status, data };
};

const login = async (institute, email, password, role) => {
  const res = await apiRequest(institute, "/api/auth/login", {
    method: "POST",
    body: { email, password, role },
  });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  return res.data.data.accessToken;
};

const makeInstituteBundle = async (key) => {
  const institute = await Institute.create({
    name: `Faculty Ops Institute ${key} ${runId}`,
    slug: `fac-ops-${key}-${domainRunId}`,
    contactEmail: `fac-ops-${key}-${runId}@test.invalid`,
    databaseName: `fac-ops-db-${key}-${runId}`,
    domain: `fac-ops-${key}-${domainRunId}.test.invalid`,
    status: "active",
    provisioningStatus: "ready",
  });

  const instituteId = institute._id;
  const password = "StrongTestPassword!234";

  const [roleViewOnly, roleFacultyConduct, roleManager] = await Promise.all([
    Role.create({
      instituteId,
      name: `fac_view_${key}_${runId}`.toLowerCase(),
      label: "View Only Staff",
      roleType: "staff",
      isSystem: false,
      isActive: true,
      permissions: [PERMISSIONS.LIVE_CLASSES_VIEW],
    }),
    Role.create({
      instituteId,
      name: `fac_conduct_${key}_${runId}`.toLowerCase(),
      label: "Faculty Conduct",
      roleType: "staff",
      isSystem: false,
      isActive: true,
      permissions: [
        PERMISSIONS.LIVE_CLASSES_VIEW,
        PERMISSIONS.LIVE_CLASSES_CONDUCT,
      ],
    }),
    Role.create({
      instituteId,
      name: `fac_manage_${key}_${runId}`.toLowerCase(),
      label: "Live Classes Manager",
      roleType: "staff",
      isSystem: false,
      isActive: true,
      permissions: [
        PERMISSIONS.LIVE_CLASSES_VIEW,
        PERMISSIONS.LIVE_CLASSES_CREATE,
        PERMISSIONS.LIVE_CLASSES_MANAGE,
      ],
    }),
  ]);

  const [adminUser, staffViewOnly, facultyOne, facultyTwo, staffManager] =
    await Promise.all([
      User.create({
        instituteId,
        name: `Admin ${key}`,
        email: `fo-admin-${key}-${runId}@test.invalid`,
        password,
        role: "admin",
        status: "active",
      }),
      User.create({
        instituteId,
        name: `View Staff ${key}`,
        email: `fo-view-${key}-${runId}@test.invalid`,
        password,
        role: "staff",
        assignedRole: roleViewOnly._id,
        status: "active",
      }),
      User.create({
        instituteId,
        name: `Faculty One ${key}`,
        email: `fo-fac1-${key}-${runId}@test.invalid`,
        password,
        role: "staff",
        assignedRole: roleFacultyConduct._id,
        status: "active",
      }),
      User.create({
        instituteId,
        name: `Faculty Two ${key}`,
        email: `fo-fac2-${key}-${runId}@test.invalid`,
        password,
        role: "staff",
        assignedRole: roleFacultyConduct._id,
        status: "active",
      }),
      User.create({
        instituteId,
        name: `Manager ${key}`,
        email: `fo-mgr-${key}-${runId}@test.invalid`,
        password,
        role: "staff",
        assignedRole: roleManager._id,
        status: "active",
      }),
    ]);

  const studentRecord = await Student.create({
    instituteId,
    rollNo: `FO-ROLL-${key}-${runId}`,
    firstName: `Student${key}`,
    surname: "FacultyOpsTest",
    mobile: key === "a" ? "9000030001" : "9000030002",
    email: `fo-student-${key}-${runId}@test.invalid`,
    status: "active",
  });

  const studentUser = await User.create({
    instituteId,
    name: `Student ${key}`,
    email: `fo-student-login-${key}-${runId}@test.invalid`,
    password,
    role: "student",
    studentRecord: studentRecord._id,
    status: "active",
  });

  const subject = await Subject.create({
    instituteId,
    subjectName: `Ops Subject ${key}`,
    subjectCode: `OSUB${key.toUpperCase()}${runId.slice(-4)}`,
    status: "Active",
  });

  const course = await Course.create({
    instituteId,
    courseTitle: `Ops Course ${key}`,
    courseType: "Online",
    subjects: [subject._id],
    mrp: 5000,
    price: 4000,
    status: "Published",
  });

  const batch = await Batch.create({
    instituteId,
    course_id: course._id,
    batch_name: `Ops Batch ${key} ${runId}`,
    max_seats: 30,
    available_seats: 30,
    status: "Ongoing",
  });

  const encrypted = encryptToken(`1//refresh-fac-${key}`, { instituteId });
  await GoogleMeetIntegration.create({
    instituteId,
    status: "connected",
    connectedGoogleEmail: `host-fac-${key}@test.invalid`,
    connectedGoogleSub: `sub-fac-${key}`,
    grantedScopes: ["https://www.googleapis.com/auth/meetings.space.created"],
    ...encrypted,
    connectedBy: adminUser._id,
    connectedAt: new Date(),
  });

  const tokens = {
    admin: await login(institute, adminUser.email, password, "admin"),
    staffViewOnly: await login(institute, staffViewOnly.email, password, "staff"),
    facultyOne: await login(institute, facultyOne.email, password, "staff"),
    facultyTwo: await login(institute, facultyTwo.email, password, "staff"),
    staffManager: await login(institute, staffManager.email, password, "staff"),
    student: await login(institute, studentUser.email, password, "student"),
  };

  return {
    institute,
    adminUser,
    staffViewOnly,
    facultyOne,
    facultyTwo,
    staffManager,
    studentUser,
    subject,
    course,
    batch,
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
  GoogleMeetIntegration = (
    await import("../src/models/GoogleMeetIntegration.js")
  ).default;
  ({ encryptToken } = await import(
    "../src/services/liveClass/tokenCrypto.service.js"
  ));
  ({ PERMISSIONS } = await import("../src/constants/permissions.js"));

  globalThis.fetch = async (url, options) => {
    const target = String(url);
    if (target.startsWith("https://oauth2.googleapis.com/token")) {
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({ access_token: "ya29.faculty-ops-token" });
        },
      };
    }
    if (target.startsWith("https://meet.googleapis.com/v2/spaces")) {
      googleCreateCalls += 1;
      spaceSeq += 1;
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            name: `spaces/facOpsSpace${spaceSeq}`,
            meetingUri: `https://meet.google.com/fac-ops0-00${spaceSeq}`,
            meetingCode: `fac-ops0-00${spaceSeq}`,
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
    GoogleMeetIntegration.syncIndexes(),
  ]);

  const app = (await import("../src/app.js")).default;
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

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

test("1-5 & 11-12. Faculty visibility, ownership scoping, student/cross-institute isolation, and meetingUri protection", async () => {
  const nowMs = Date.now();
  const classForFac1 = await LiveClass.create({
    instituteId: bundleA.institute._id,
    title: "Faculty One Class",
    course_id: bundleA.course._id,
    subject_id: bundleA.subject._id,
    batch_id: bundleA.batch._id,
    facultyId: bundleA.facultyOne._id,
    scheduledStartAt: new Date(nowMs + 5 * 60 * 1000),
    scheduledEndAt: new Date(nowMs + 65 * 60 * 1000),
    status: "Scheduled",
    provider: "google_meet",
    googleMeet: {
      spaceName: "spaces/fac1ReadySpace",
      meetingUri: "https://meet.google.com/aaa-fac1-001",
      meetingCode: "aaa-fac1-001",
      accessType: "TRUSTED",
      provisioningStatus: "ready",
      provisionedAt: new Date(),
    },
    createdBy: bundleA.adminUser._id,
  });

  const classForFac2 = await LiveClass.create({
    instituteId: bundleA.institute._id,
    title: "Faculty Two Class",
    course_id: bundleA.course._id,
    batch_id: bundleA.batch._id,
    facultyId: bundleA.facultyTwo._id,
    scheduledStartAt: new Date(nowMs + 5 * 60 * 1000),
    scheduledEndAt: new Date(nowMs + 65 * 60 * 1000),
    status: "Scheduled",
    provider: "google_meet",
    googleMeet: {
      spaceName: "spaces/fac2ReadySpace",
      meetingUri: "https://meet.google.com/bbb-fac2-002",
      meetingCode: "bbb-fac2-002",
      accessType: "TRUSTED",
      provisioningStatus: "ready",
      provisionedAt: new Date(),
    },
    createdBy: bundleA.adminUser._id,
  });

  // 1. Assigned faculty views own class; never receives meetingUri in list/detail
  const fac1ListRes = await apiRequest(bundleA.institute, "/api/live-classes", {
    token: bundleA.tokens.facultyOne,
  });
  assert.equal(fac1ListRes.status, 200);
  assert.equal(fac1ListRes.data.data.liveClasses.length, 1);
  assert.equal(fac1ListRes.data.data.liveClasses[0].id, String(classForFac1._id));
  assert.ok(!JSON.stringify(fac1ListRes.data).includes("meet.google.com"));

  const fac1DetailRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${classForFac1._id}`,
    { token: bundleA.tokens.facultyOne }
  );
  assert.equal(fac1DetailRes.status, 200);
  assert.ok(!JSON.stringify(fac1DetailRes.data).includes("meet.google.com"));

  // 2 & 11. Unassigned faculty cannot view or conduct another faculty's class
  const fac2DetailOther = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${classForFac1._id}`,
    { token: bundleA.tokens.facultyTwo }
  );
  assert.equal(fac2DetailOther.status, 403);

  const fac2StartOther = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${classForFac1._id}/start`,
    { method: "POST", token: bundleA.tokens.facultyTwo }
  );
  assert.equal(fac2StartOther.status, 403);
  assert.ok(!JSON.stringify(fac2StartOther.data).includes("meet.google.com"));

  // View-only staff (assigned to them? test even if assigned!) cannot start/join/end
  const classForViewStaff = await LiveClass.create({
    instituteId: bundleA.institute._id,
    title: "View Only Staff Class",
    course_id: bundleA.course._id,
    batch_id: bundleA.batch._id,
    facultyId: bundleA.staffViewOnly._id,
    scheduledStartAt: new Date(nowMs + 5 * 60 * 1000),
    scheduledEndAt: new Date(nowMs + 65 * 60 * 1000),
    status: "Scheduled",
    provider: "google_meet",
    googleMeet: {
      spaceName: "spaces/viewOnlyReadySpace",
      meetingUri: "https://meet.google.com/ccc-view-003",
      provisioningStatus: "ready",
    },
    createdBy: bundleA.adminUser._id,
  });

  const viewStaffStartRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${classForViewStaff._id}/start`,
    { method: "POST", token: bundleA.tokens.staffViewOnly }
  );
  assert.equal(viewStaffStartRes.status, 403);

  // 3. Admin and manager can see all institute classes (without meetingUri)
  const adminListRes = await apiRequest(bundleA.institute, "/api/live-classes", {
    token: bundleA.tokens.admin,
  });
  assert.equal(adminListRes.status, 200);
  assert.ok(adminListRes.data.data.liveClasses.length >= 3);
  assert.ok(!JSON.stringify(adminListRes.data).includes("meet.google.com"));

  const mgrListRes = await apiRequest(bundleA.institute, "/api/live-classes", {
    token: bundleA.tokens.staffManager,
  });
  assert.equal(mgrListRes.status, 200);
  assert.ok(mgrListRes.data.data.liveClasses.length >= 3);
  assert.ok(!JSON.stringify(mgrListRes.data).includes("meet.google.com"));

  // 4. Student cannot use any faculty endpoint
  for (const route of [
    { path: "/api/live-classes", method: "GET" },
    { path: `/api/live-classes/${classForFac1._id}/start`, method: "POST" },
    { path: `/api/live-classes/${classForFac1._id}/join`, method: "POST" },
    { path: `/api/live-classes/${classForFac1._id}/end`, method: "POST" },
  ]) {
    const res = await apiRequest(bundleA.institute, route.path, {
      method: route.method,
      token: bundleA.tokens.student,
    });
    assert.equal(res.status, 403);
    assert.ok(!JSON.stringify(res.data).includes("meet.google.com"));
  }

  // 5. Cross-institute access rejected
  for (const route of [
    { path: `/api/live-classes/${classForFac2._id}`, method: "GET" },
    { path: `/api/live-classes/${classForFac2._id}/start`, method: "POST" },
    { path: `/api/live-classes/${classForFac2._id}/join`, method: "POST" },
    { path: `/api/live-classes/${classForFac2._id}/end`, method: "POST" },
  ]) {
    const res = await apiRequest(bundleB.institute, route.path, {
      method: route.method,
      token: bundleB.tokens.admin,
    });
    assert.equal(res.status, 404);
    assert.ok(!JSON.stringify(res.data).includes("meet.google.com"));
  }
});

test("6-10 & 13-15. Start window, unprovisioned guard, actualStartedAt, concurrent Start, Join/Rejoin, End, and Completed restart block", async () => {
  const nowMs = Date.now();
  const baseCreatesBefore = googleCreateCalls;

  // 6. Unprovisioned class cannot start
  const unprovisioned = await LiveClass.create({
    instituteId: bundleA.institute._id,
    title: "Unprovisioned Class",
    course_id: bundleA.course._id,
    batch_id: bundleA.batch._id,
    facultyId: bundleA.facultyOne._id,
    scheduledStartAt: new Date(nowMs + 5 * 60 * 1000),
    scheduledEndAt: new Date(nowMs + 65 * 60 * 1000),
    status: "Scheduled",
    provider: "google_meet",
    googleMeet: { provisioningStatus: "not_started" },
    createdBy: bundleA.adminUser._id,
  });

  const unprovStartRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${unprovisioned._id}/start`,
    { method: "POST", token: bundleA.tokens.facultyOne }
  );
  assert.equal(unprovStartRes.status, 409);
  assert.equal(unprovStartRes.data.code, "GOOGLE_MEET_NOT_PROVISIONED");

  // 7. Outside allowed time window (too early + expired)
  const tooEarlyClass = await LiveClass.create({
    instituteId: bundleA.institute._id,
    title: "Too Early Class",
    course_id: bundleA.course._id,
    batch_id: bundleA.batch._id,
    facultyId: bundleA.facultyOne._id,
    scheduledStartAt: new Date(nowMs + 3 * 60 * 60 * 1000),
    scheduledEndAt: new Date(nowMs + 4 * 60 * 60 * 1000),
    status: "Scheduled",
    provider: "google_meet",
    googleMeet: {
      spaceName: "spaces/tooEarlySpace",
      meetingUri: "https://meet.google.com/ear-ly00-001",
      provisioningStatus: "ready",
    },
    createdBy: bundleA.adminUser._id,
  });

  const tooEarlyRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${tooEarlyClass._id}/start`,
    { method: "POST", token: bundleA.tokens.facultyOne }
  );
  assert.equal(tooEarlyRes.status, 400);
  assert.equal(tooEarlyRes.data.code, "LIVE_CLASS_START_TOO_EARLY");
  assert.ok(!JSON.stringify(tooEarlyRes.data).includes("meet.google.com"));

  const expiredClass = await LiveClass.create({
    instituteId: bundleA.institute._id,
    title: "Expired Window Class",
    course_id: bundleA.course._id,
    batch_id: bundleA.batch._id,
    facultyId: bundleA.facultyOne._id,
    scheduledStartAt: new Date(nowMs - 3 * 60 * 60 * 1000),
    scheduledEndAt: new Date(nowMs - 2 * 60 * 60 * 1000),
    status: "Scheduled",
    provider: "google_meet",
    googleMeet: {
      spaceName: "spaces/expiredSpace",
      meetingUri: "https://meet.google.com/exp-ired-001",
      provisioningStatus: "ready",
    },
    createdBy: bundleA.adminUser._id,
  });

  const expiredRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${expiredClass._id}/start`,
    { method: "POST", token: bundleA.tokens.facultyOne }
  );
  assert.equal(expiredRes.status, 400);
  assert.equal(expiredRes.data.code, "LIVE_CLASS_START_WINDOW_EXPIRED");

  // 8. Start within allowed window (10 min before scheduled start)
  const lifecycleClass = await LiveClass.create({
    instituteId: bundleA.institute._id,
    title: "Lifecycle Faculty Class",
    course_id: bundleA.course._id,
    batch_id: bundleA.batch._id,
    facultyId: bundleA.facultyOne._id,
    scheduledStartAt: new Date(nowMs + 10 * 60 * 1000),
    scheduledEndAt: new Date(nowMs + 70 * 60 * 1000),
    status: "Scheduled",
    provider: "google_meet",
    googleMeet: {
      spaceName: "spaces/lifecycleReadySpace",
      meetingUri: "https://meet.google.com/lif-ecyc-001",
      meetingCode: "lif-ecyc-001",
      accessType: "TRUSTED",
      provisioningStatus: "ready",
    },
    createdBy: bundleA.adminUser._id,
  });

  // Cannot join or end before starting
  const preStartJoin = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${lifecycleClass._id}/join`,
    { method: "POST", token: bundleA.tokens.facultyOne }
  );
  assert.equal(preStartJoin.status, 409);
  assert.equal(preStartJoin.data.code, "LIVE_CLASS_NOT_LIVE");

  const preStartEnd = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${lifecycleClass._id}/end`,
    { method: "POST", token: bundleA.tokens.facultyOne }
  );
  assert.equal(preStartEnd.status, 409);
  assert.equal(preStartEnd.data.code, "LIVE_CLASS_NOT_LIVE");

  // Concurrent Start: only first sets actualStartedAt; duplicate/concurrent Start does not reset it
  const [startA, startB] = await Promise.all([
    apiRequest(
      bundleA.institute,
      `/api/live-classes/${lifecycleClass._id}/start`,
      { method: "POST", token: bundleA.tokens.facultyOne }
    ),
    apiRequest(
      bundleA.institute,
      `/api/live-classes/${lifecycleClass._id}/start`,
      { method: "POST", token: bundleA.tokens.facultyOne }
    ),
  ]);

  assert.equal(startA.status, 200);
  assert.equal(startB.status, 200);
  assert.equal(startA.data.data.liveClass.status, "Live");
  assert.equal(startB.data.data.liveClass.status, "Live");
  assert.ok(startA.data.data.liveClass.actualStartedAt);
  assert.equal(
    startA.data.data.liveClass.actualStartedAt,
    startB.data.data.liveClass.actualStartedAt
  );
  assert.equal(
    startA.data.data.meetingSession.meetingUri,
    "https://meet.google.com/lif-ecyc-001"
  );
  assert.ok(!JSON.stringify(startA.data).includes("1//refresh-fac-a"));
  assert.ok(!JSON.stringify(startA.data).includes("ya29.faculty-ops-token"));

  const originalStartedAt = startA.data.data.liveClass.actualStartedAt;

  // 9. Subsequent sequential Start provides rejoin response without resetting actualStartedAt
  await new Promise((r) => setTimeout(r, 20));
  const duplicateStartRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${lifecycleClass._id}/start`,
    { method: "POST", token: bundleA.tokens.facultyOne }
  );
  assert.equal(duplicateStartRes.status, 200);
  assert.equal(duplicateStartRes.data.data.meetingSession.alreadyLive, true);
  assert.equal(
    duplicateStartRes.data.data.liveClass.actualStartedAt,
    originalStartedAt
  );

  // 10. Authorized faculty & manager can rejoin via POST /join without creating new Meet space
  const joinRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${lifecycleClass._id}/join`,
    { method: "POST", token: bundleA.tokens.facultyOne }
  );
  assert.equal(joinRes.status, 200);
  assert.equal(
    joinRes.data.data.meetingSession.meetingUri,
    "https://meet.google.com/lif-ecyc-001"
  );
  assert.equal(googleCreateCalls, baseCreatesBefore);

  // Admin can also join an active Live class
  const adminJoinRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${lifecycleClass._id}/join`,
    { method: "POST", token: bundleA.tokens.admin }
  );
  assert.equal(adminJoinRes.status, 200);

  // 13. End sets actualEndedAt, preserves actualStartedAt, never leaks meetingUri
  const endRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${lifecycleClass._id}/end`,
    { method: "POST", token: bundleA.tokens.facultyOne }
  );
  assert.equal(endRes.status, 200);
  assert.equal(endRes.data.data.liveClass.status, "Completed");
  assert.equal(
    endRes.data.data.liveClass.actualStartedAt,
    originalStartedAt
  );
  assert.ok(endRes.data.data.liveClass.actualEndedAt);
  assert.ok(!JSON.stringify(endRes.data).includes("meet.google.com"));

  // 14. Duplicate End rejected safely
  const duplicateEndRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${lifecycleClass._id}/end`,
    { method: "POST", token: bundleA.tokens.facultyOne }
  );
  assert.equal(duplicateEndRes.status, 409);
  assert.equal(duplicateEndRes.data.code, "LIVE_CLASS_ALREADY_COMPLETED");

  // 15. Completed class cannot restart or join
  const restartCompletedRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${lifecycleClass._id}/start`,
    { method: "POST", token: bundleA.tokens.facultyOne }
  );
  assert.equal(restartCompletedRes.status, 400);
  assert.equal(restartCompletedRes.data.code, "LIVE_CLASS_ALREADY_COMPLETED");

  const joinCompletedRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${lifecycleClass._id}/join`,
    { method: "POST", token: bundleA.tokens.facultyOne }
  );
  assert.equal(joinCompletedRes.status, 400);
  assert.equal(joinCompletedRes.data.code, "LIVE_CLASS_ALREADY_COMPLETED");
});

test("16. Existing Jitsi compatibility preserved while rejecting Google Meet faculty start/join", async () => {
  const nowMs = Date.now();
  const legacyJitsi = await LiveClass.create({
    instituteId: bundleA.institute._id,
    title: "Legacy Jitsi Class",
    course_id: bundleA.course._id,
    batch_id: bundleA.batch._id,
    facultyId: bundleA.facultyOne._id,
    scheduledStartAt: new Date(nowMs + 5 * 60 * 1000),
    scheduledEndAt: new Date(nowMs + 65 * 60 * 1000),
    status: "Scheduled",
    provider: "jitsi",
    providerRoomId: `ems_lc_${crypto.randomBytes(16).toString("hex")}`,
    createdBy: bundleA.adminUser._id,
  });

  // Read works cleanly
  const detailRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${legacyJitsi._id}`,
    { token: bundleA.tokens.facultyOne }
  );
  assert.equal(detailRes.status, 200);
  assert.equal(detailRes.data.data.liveClass.provider, "jitsi");

  // Starting Jitsi via Google Meet endpoint rejects safely
  const startJitsiRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${legacyJitsi._id}/start`,
    { method: "POST", token: bundleA.tokens.facultyOne }
  );
  assert.equal(startJitsiRes.status, 400);
  assert.equal(
    startJitsiRes.data.code,
    "UNSUPPORTED_PROVIDER_FOR_GOOGLE_MEET_SESSION"
  );
});
