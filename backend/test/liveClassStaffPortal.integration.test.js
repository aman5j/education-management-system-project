import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_live_classes_staff_test_${runId}`;
const mongodbUri =
  process.env.EMS_LIVE_CLASSES_STAFF_TEST_URI ||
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
    /^ems_live_classes_staff_test_[a-z0-9_]+$/i.test(dbName),
    "Integration tests require a dedicated ems_live_classes_staff_test_* database."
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
      meetingUrl: "https://meet.google.com/stf-test-001",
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
    name: `LiveClass Staff Test Institute ${key} ${runId}`,
    slug: `lc-staff-${key}-${domainRunId}`,
    contactEmail: `lc-staff-${key}-${runId}@test.invalid`,
    databaseName: `lc-staff-db-${key}-${runId}`,
    domain: `lc-staff-${key}-${domainRunId}.test.invalid`,
    status: "active",
    provisioningStatus: "ready",
  });
  const instituteId = institute._id;
  const password = "StrongTestPassword!234";

  const [roleNotesOnly, roleViewOnly, roleCreateSelf, roleManage] =
    await Promise.all([
      Role.create({
        instituteId,
        name: `notes_only_${key}_${runId}`.toLowerCase(),
        label: "Notes Only",
        roleType: "staff",
        isSystem: false,
        isActive: true,
        permissions: [PERMISSIONS.NOTES_VIEW],
      }),
      Role.create({
        instituteId,
        name: `lc_staff_view_${key}_${runId}`.toLowerCase(),
        label: "Live View Staff",
        roleType: "staff",
        isSystem: false,
        isActive: true,
        permissions: [PERMISSIONS.LIVE_CLASSES_VIEW],
      }),
      Role.create({
        instituteId,
        name: `lc_staff_create_${key}_${runId}`.toLowerCase(),
        label: "Live Create Staff",
        roleType: "staff",
        isSystem: false,
        isActive: true,
        permissions: [
          PERMISSIONS.LIVE_CLASSES_VIEW,
          PERMISSIONS.LIVE_CLASSES_CREATE,
        ],
      }),
      Role.create({
        instituteId,
        name: `lc_staff_manage_${key}_${runId}`.toLowerCase(),
        label: "Live Manage Staff",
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

  const [adminUser, staffNotesOnly, staffViewOnly, staffCreateSelf, staffManager] =
    await Promise.all([
      User.create({
        instituteId,
        name: `Admin ${key}`,
        email: `lc-s-admin-${key}-${runId}@test.invalid`,
        password,
        role: "admin",
        status: "active",
      }),
      User.create({
        instituteId,
        name: `Notes Staff ${key}`,
        email: `lc-s-notes-${key}-${runId}@test.invalid`,
        password,
        role: "staff",
        assignedRole: roleNotesOnly._id,
        status: "active",
      }),
      User.create({
        instituteId,
        name: `View Staff ${key}`,
        email: `lc-s-view-${key}-${runId}@test.invalid`,
        password,
        role: "staff",
        assignedRole: roleViewOnly._id,
        status: "active",
      }),
      User.create({
        instituteId,
        name: `Creator Staff ${key}`,
        email: `lc-s-create-${key}-${runId}@test.invalid`,
        password,
        role: "staff",
        assignedRole: roleCreateSelf._id,
        status: "active",
      }),
      User.create({
        instituteId,
        name: `Manager Staff ${key}`,
        email: `lc-s-manage-${key}-${runId}@test.invalid`,
        password,
        role: "staff",
        assignedRole: roleManage._id,
        status: "active",
      }),
    ]);

  const studentRecord = await Student.create({
    instituteId,
    rollNo: `LCS-ROLL-${key}-${runId}`,
    firstName: `Student${key}`,
    surname: "StaffTest",
    mobile: key === "a" ? "9000020001" : "9000020002",
    email: `lc-s-student-${key}-${runId}@test.invalid`,
    status: "active",
  });

  const studentUser = await User.create({
    instituteId,
    name: `Student ${key}`,
    email: `lc-s-student-login-${key}-${runId}@test.invalid`,
    password,
    role: "student",
    studentRecord: studentRecord._id,
    status: "active",
  });

  const subject = await Subject.create({
    instituteId,
    subjectName: `Staff Subject ${key}`,
    subjectCode: `SSUB${key.toUpperCase()}${runId.slice(-4)}`,
    status: "Active",
  });

  const course = await Course.create({
    instituteId,
    courseTitle: `Staff Course ${key}`,
    courseType: "Online",
    subjects: [subject._id],
    mrp: 5000,
    price: 4000,
    status: "Published",
  });

  const batch = await Batch.create({
    instituteId,
    course_id: course._id,
    batch_name: `Staff Batch ${key} ${runId}`,
    max_seats: 30,
    available_seats: 30,
    status: "Ongoing",
  });

  const tokens = {
    admin: await login(institute, adminUser.email, password, "admin"),
    staffNotesOnly: await login(institute, staffNotesOnly.email, password, "staff"),
    staffViewOnly: await login(institute, staffViewOnly.email, password, "staff"),
    staffCreateSelf: await login(institute, staffCreateSelf.email, password, "staff"),
    staffManager: await login(institute, staffManager.email, password, "staff"),
    student: await login(institute, studentUser.email, password, "student"),
  };

  const encrypted = encryptToken(`1//refresh-staff-${key}`, { instituteId });
  await GoogleMeetIntegration.create({
    instituteId,
    status: "connected",
    connectedGoogleEmail: `host-staff-${key}@test.invalid`,
    connectedGoogleSub: `sub-staff-${key}`,
    grantedScopes: ["https://www.googleapis.com/auth/meetings.space.created"],
    ...encrypted,
    connectedBy: adminUser._id,
    connectedAt: new Date(),
  });

  return {
    institute,
    adminUser,
    staffNotesOnly,
    staffViewOnly,
    staffCreateSelf,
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
          return JSON.stringify({ access_token: "ya29.staff-test-token" });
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
            name: `spaces/staffSpace${spaceSeq}`,
            meetingUri: `https://meet.google.com/xyz-uvwx-00${spaceSeq}`,
            meetingCode: `xyz-uvwx-00${spaceSeq}`,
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

test("academic-options works for Live Classes staff without courses.view/batches.view and stays tenant-scoped", async () => {
  // Staff without Live Classes permission is denied
  const notesOnlyRes = await request(
    bundleA.institute,
    "/api/live-classes/academic-options",
    { token: bundleA.tokens.staffNotesOnly }
  );
  assert.equal(notesOnlyRes.status, 403);

  // Student is denied
  const studentRes = await request(
    bundleA.institute,
    "/api/live-classes/academic-options",
    { token: bundleA.tokens.student }
  );
  assert.equal(studentRes.status, 403);

  // Staff with live_classes.view (no courses.view or batches.view) still gets 403 on /api/courses
  const rawCoursesRes = await request(bundleA.institute, "/api/courses", {
    token: bundleA.tokens.staffViewOnly,
  });
  assert.equal(rawCoursesRes.status, 403);

  // But academic-options succeeds and leaks zero Institute B records or pricing fields
  const academicRes = await request(
    bundleA.institute,
    "/api/live-classes/academic-options",
    { token: bundleA.tokens.staffViewOnly }
  );
  assert.equal(academicRes.status, 200);
  const { courses, batches } = academicRes.data.data;
  assert.equal(courses.length, 1);
  assert.equal(courses[0].id, String(bundleA.course._id));
  assert.equal(courses[0].mrp, undefined);
  assert.equal(courses[0].price, undefined);
  assert.equal(courses[0].subjects.length, 1);
  assert.equal(courses[0].subjects[0].id, String(bundleA.subject._id));
  assert.equal(batches.length, 1);
  assert.equal(batches[0].id, String(bundleA.batch._id));
});

test("Staff Portal authorization, own-class vs other-faculty scoping, manage permissions, and cross-institute isolation", async () => {
  // Legacy Google Meet class assigned to staffViewOnly preserves legacy facultyId scoping
  const classForViewStaffDoc = await LiveClass.create({
    instituteId: bundleA.institute._id,
    title: "Assigned to View Staff",
    course_id: bundleA.course._id,
    subject_id: bundleA.subject._id,
    batch_id: bundleA.batch._id,
    facultyId: bundleA.staffViewOnly._id,
    scheduledStartAt: new Date("2026-12-30T09:00:00.000Z"),
    scheduledEndAt: new Date("2026-12-30T10:00:00.000Z"),
    status: "Scheduled",
    provider: "google_meet",
    googleMeet: {
      spaceName: "spaces/staffPortalViewLegacy1",
      meetingUri: "https://meet.google.com/stf-view-001",
      provisioningStatus: "ready",
    },
    createdBy: bundleA.adminUser._id,
  });
  const classForViewStaff = { id: String(classForViewStaffDoc._id) };

  const classForManagerRes = await request(
    bundleA.institute,
    "/api/live-classes",
    {
      method: "POST",
      token: bundleA.tokens.admin,
      body: {
        title: "Assigned to Manager Staff",
        course_id: String(bundleA.course._id),
        batch_id: String(bundleA.batch._id),
        facultyId: String(bundleA.staffManager._id),
        scheduledStartAt: "2026-12-30T10:00:00.000Z",
        scheduledEndAt: "2026-12-30T11:00:00.000Z",
        status: "Scheduled",
      },
    }
  );
  assert.equal(classForManagerRes.status, 201);
  const classForManager = classForManagerRes.data.data.liveClass;

  // Staff without create permission cannot create
  const viewOnlyCreate = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.staffViewOnly,
    body: {
      title: "Denied Create",
      course_id: String(bundleA.course._id),
      batch_id: String(bundleA.batch._id),
      facultyId: String(bundleA.staffViewOnly._id),
      scheduledStartAt: "2026-12-30T11:00:00.000Z",
      scheduledEndAt: "2026-12-30T12:00:00.000Z",
    },
  });
  assert.equal(viewOnlyCreate.status, 403);

  // Staff with create (no manage) gets faculty-options with canAssignOthers: false (only self)
  const selfFacultyOpts = await request(
    bundleA.institute,
    "/api/live-classes/faculty-options",
    { token: bundleA.tokens.staffCreateSelf }
  );
  assert.equal(selfFacultyOpts.status, 200);
  assert.equal(selfFacultyOpts.data.data.canAssignOthers, false);
  assert.equal(selfFacultyOpts.data.data.faculty.length, 1);
  assert.equal(
    selfFacultyOpts.data.data.faculty[0].id,
    String(bundleA.staffCreateSelf._id)
  );

  // Staff with create (no manage) cannot assign another faculty
  const assignOtherDenied = await request(
    bundleA.institute,
    "/api/live-classes",
    {
      method: "POST",
      token: bundleA.tokens.staffCreateSelf,
      body: {
        title: "Assign Other Denied",
        course_id: String(bundleA.course._id),
        batch_id: String(bundleA.batch._id),
        facultyId: String(bundleA.staffManager._id),
        scheduledStartAt: "2026-12-30T11:00:00.000Z",
        scheduledEndAt: "2026-12-30T12:00:00.000Z",
      },
    }
  );
  assert.equal(assignOtherDenied.status, 403);

  // Staff with create (no manage) can create class assigned to themselves (ignoring spoofed instituteId)
  const selfDraftRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.staffCreateSelf,
    body: {
      instituteId: String(bundleB.institute._id),
      title: "Self-Created Draft",
      course_id: String(bundleA.course._id),
      batch_id: String(bundleA.batch._id),
      scheduledStartAt: "2026-12-30T11:00:00.000Z",
      scheduledEndAt: "2026-12-30T12:00:00.000Z",
      status: "Draft",
    },
  });
  assert.equal(selfDraftRes.status, 201);
  const selfDraft = selfDraftRes.data.data.liveClass;
  assert.equal(selfDraft.host.id, String(bundleA.staffCreateSelf._id));
  assert.equal(selfDraft.faculty, null);

  // Staff without manage only sees their own classes and cannot read/update/cancel another faculty's class
  const viewStaffList = await request(bundleA.institute, "/api/live-classes", {
    token: bundleA.tokens.staffViewOnly,
  });
  assert.equal(viewStaffList.status, 200);
  assert.equal(viewStaffList.data.data.liveClasses.length, 1);
  assert.equal(viewStaffList.data.data.liveClasses[0].id, classForViewStaff.id);
  assert.equal(viewStaffList.data.data.summary.total, 1);

  const viewOtherClass = await request(
    bundleA.institute,
    `/api/live-classes/${classForManager.id}`,
    { token: bundleA.tokens.staffViewOnly }
  );
  assert.equal(viewOtherClass.status, 403);

  const updateOtherClass = await request(
    bundleA.institute,
    `/api/live-classes/${classForManager.id}`,
    {
      method: "PUT",
      token: bundleA.tokens.staffCreateSelf,
      body: { title: "Blocked Update" },
    }
  );
  assert.equal(updateOtherClass.status, 403);

  const cancelWithoutManage = await request(
    bundleA.institute,
    `/api/live-classes/${selfDraft.id}/cancel`,
    {
      method: "PATCH",
      token: bundleA.tokens.staffCreateSelf,
      body: { cancellationReason: "Not permitted without manage" },
    }
  );
  assert.equal(cancelWithoutManage.status, 403);

  // Staff WITH manage sees all institute classes (3), can schedule draft & edit/cancel
  const managerList = await request(bundleA.institute, "/api/live-classes", {
    token: bundleA.tokens.staffManager,
  });
  assert.equal(managerList.status, 200);
  assert.equal(managerList.data.data.liveClasses.length, 3);
  assert.equal(managerList.data.data.summary.total, 3);

  const scheduleSelfDraft = await request(
    bundleA.institute,
    `/api/live-classes/${selfDraft.id}/schedule`,
    {
      method: "PATCH",
      token: bundleA.tokens.staffManager,
    }
  );
  assert.equal(scheduleSelfDraft.status, 200);
  assert.equal(scheduleSelfDraft.data.data.liveClass.status, "Scheduled");

  // Cross-institute isolation: Institute B manager gets 404 on Institute A's classes
  const crossList = await request(bundleB.institute, "/api/live-classes", {
    token: bundleB.tokens.staffManager,
  });
  assert.equal(crossList.status, 200);
  assert.equal(crossList.data.data.liveClasses.length, 0);

  const crossDetail = await request(
    bundleB.institute,
    `/api/live-classes/${selfDraft.id}`,
    { token: bundleB.tokens.staffManager }
  );
  assert.equal(crossDetail.status, 404);
});
