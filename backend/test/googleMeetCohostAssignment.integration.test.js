import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_gmeet_cohost_test_${runId}`;
const mongodbUri =
  process.env.EMS_GMEET_COHOST_TEST_URI ||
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
    /^ems_gmeet_cohost_test_[a-z0-9_]+$/i.test(dbName),
    "Tests require a dedicated ems_gmeet_cohost_test_* database."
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
process.env.LIVE_CLASS_START_EARLY_MINUTES = "60";
process.env.LIVE_CLASS_START_LATE_GRACE_MINUTES = "60";
delete process.env.EMS_DEV_INSTITUTE_ID;

const originalFetch = globalThis.fetch;
let mockGoogleHandler = null;
const SECRET_ACCESS_TOKEN = "ya29.cohost-integration-secret-token";
const SECRET_REFRESH_A = "1//refresh-cohost-a-secret";

let mongoose;
let server;
let baseUrl;
let Institute;
let Role;
let User;
let Subject;
let Course;
let Batch;
let LiveClass;
let GoogleMeetIntegration;
let encryptToken;
let PERMISSIONS;
let ALL_PERMISSION_KEYS;
let STUDENT_PERMISSIONS;

let bundleA;
let bundleB;

const apiRequest = async (
  institute,
  route,
  { token, method = "GET", body, headers = {} } = {}
) => {
  const requestHeaders = { ...headers, origin: `https://${institute.domain}` };
  if (token) requestHeaders.authorization = `Bearer ${token}`;

  let payload;
  if (body !== undefined) {
    requestHeaders["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }

  const response = await originalFetch(`${baseUrl}${route}`, {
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
  const response = await apiRequest(institute, "/api/auth/login", {
    method: "POST",
    body: { email, password, role },
  });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  return response.data.data.accessToken;
};

const assertNoSensitiveLeak = (payload) => {
  const raw = JSON.stringify(payload);
  assert.ok(!raw.includes(SECRET_ACCESS_TOKEN), "Must not leak accessToken");
  assert.ok(!raw.includes(SECRET_REFRESH_A), "Must not leak refreshToken");
  assert.ok(!raw.includes("Bearer "), "Must not leak Authorization header");
  assert.ok(!raw.includes("meet.google.com"), "Must not leak meetingUri");
  assert.ok(!/spaces\/[a-zA-Z0-9_-]+/.test(raw), "Must not leak Google spaceName/memberName");
};

const makeBundle = async (key) => {
  const institute = await Institute.create({
    name: `CoHost Inst ${key} ${runId}`,
    slug: `gmeet-cohost-${key}-${domainRunId}`,
    contactEmail: `gmeet-cohost-${key}-${runId}@test.invalid`,
    databaseName: `gmeet-cohost-db-${key}-${runId}`,
    domain: `gmeet-cohost-${key}-${domainRunId}.test.invalid`,
    status: "active",
    provisioningStatus: "ready",
  });
  const instituteId = institute._id;
  const password = "StrongTestPassword!234";

  const [
    roleCreateOnly,
    roleManageNoCohost,
    roleCreateWithCohost,
    roleConductOnly,
    roleJoinOnly,
  ] = await Promise.all([
    Role.create({
      instituteId,
      name: `ch_create_${key}_${runId}`.toLowerCase(),
      label: "Create Only",
      roleType: "staff",
      isSystem: false,
      isActive: true,
      permissions: [
        PERMISSIONS.LIVE_CLASSES_VIEW,
        PERMISSIONS.LIVE_CLASSES_CREATE,
        PERMISSIONS.LIVE_CLASSES_CONDUCT,
      ],
    }),
    Role.create({
      instituteId,
      name: `ch_manage_nocohost_${key}_${runId}`.toLowerCase(),
      label: "Manage Without Cohosts",
      roleType: "staff",
      isSystem: false,
      isActive: true,
      permissions: [
        PERMISSIONS.LIVE_CLASSES_VIEW,
        PERMISSIONS.LIVE_CLASSES_CREATE,
        PERMISSIONS.LIVE_CLASSES_MANAGE,
        PERMISSIONS.LIVE_CLASSES_CONDUCT,
      ],
    }),
    Role.create({
      instituteId,
      name: `ch_create_cohost_${key}_${runId}`.toLowerCase(),
      label: "Create With Cohosts",
      roleType: "staff",
      isSystem: false,
      isActive: true,
      permissions: [
        PERMISSIONS.LIVE_CLASSES_VIEW,
        PERMISSIONS.LIVE_CLASSES_CREATE,
        PERMISSIONS.LIVE_CLASSES_ASSIGN_COHOSTS,
        PERMISSIONS.LIVE_CLASSES_CONDUCT,
      ],
    }),
    Role.create({
      instituteId,
      name: `ch_conduct_${key}_${runId}`.toLowerCase(),
      label: "Teacher Conductor",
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
      name: `ch_join_${key}_${runId}`.toLowerCase(),
      label: "Faculty Attendee",
      roleType: "staff",
      isSystem: false,
      isActive: true,
      permissions: [
        PERMISSIONS.LIVE_CLASSES_VIEW,
        PERMISSIONS.LIVE_CLASSES_JOIN,
      ],
    }),
  ]);

  const [
    adminUser,
    staffCreateOnly,
    staffManagerNoCohost,
    staffCreateWithCohost,
    teacherOne,
    teacherTwo,
    teacherThree,
    attendeeStaff,
    inactiveTeacher,
    invalidEmailTeacher,
    studentUser,
  ] = await Promise.all([
    User.create({
      instituteId,
      name: `Admin ${key}`,
      email: `ch-admin-${key}-${runId}@test.invalid`,
      password,
      role: "admin",
      status: "active",
    }),
    User.create({
      instituteId,
      name: `CreateOnly ${key}`,
      email: `ch-createonly-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleCreateOnly._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `ManagerNoCohost ${key}`,
      email: `ch-mgr-nocohost-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleManageNoCohost._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `CreatorWithCohost ${key}`,
      email: `ch-creator-cohost-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleCreateWithCohost._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Teacher One ${key}`,
      email: `Teacher.One.${key}.${runId}@School.EDU`,
      password,
      role: "staff",
      assignedRole: roleConductOnly._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Teacher Two ${key}`,
      email: `teacher.two.${key}.${runId}@school.edu`,
      password,
      role: "staff",
      assignedRole: roleConductOnly._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Teacher Three ${key}`,
      email: `teacher.three.${key}.${runId}@school.edu`,
      password,
      role: "staff",
      assignedRole: roleConductOnly._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Attendee Staff ${key}`,
      email: `attendee.${key}.${runId}@school.edu`,
      password,
      role: "staff",
      assignedRole: roleJoinOnly._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Inactive Teacher ${key}`,
      email: `inactive.${key}.${runId}@school.edu`,
      password,
      role: "staff",
      assignedRole: roleConductOnly._id,
      status: "suspended",
    }),
    User.create({
      instituteId,
      name: `Bad Email Teacher ${key}`,
      email: `not-a-valid-email-${key}`,
      password,
      role: "staff",
      assignedRole: roleConductOnly._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Student ${key}`,
      email: `ch-student-${key}-${runId}@test.invalid`,
      password,
      role: "student",
      status: "active",
    }),
  ]);

  const encrypted = encryptToken(
    key === "a" ? SECRET_REFRESH_A : `1//refresh-${key}`,
    { instituteId }
  );
  await GoogleMeetIntegration.create({
    instituteId,
    status: "connected",
    connectedGoogleEmail: `institute-organizer-${key}@workspace.edu`,
    connectedGoogleSub: `sub-${key}`,
    grantedScopes: ["https://www.googleapis.com/auth/meetings.space.created"],
    ...encrypted,
    connectedBy: adminUser._id,
    connectedAt: new Date(),
  });

  const subject = await Subject.create({
    instituteId,
    subjectName: `Subject ${key}`,
    subjectCode: `CHSUB${key.toUpperCase()}${runId.slice(-4)}`,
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

  const batch = await Batch.create({
    instituteId,
    course_id: course._id,
    batch_name: `Batch ${key} ${runId}`,
    max_seats: 30,
    available_seats: 30,
    status: "Ongoing",
  });

  const tokens = {
    admin: await login(institute, adminUser.email, password, "admin"),
    staffCreateOnly: await login(institute, staffCreateOnly.email, password, "staff"),
    staffManagerNoCohost: await login(
      institute,
      staffManagerNoCohost.email,
      password,
      "staff"
    ),
    staffCreateWithCohost: await login(
      institute,
      staffCreateWithCohost.email,
      password,
      "staff"
    ),
    teacherOne: await login(institute, teacherOne.email, password, "staff"),
    attendeeStaff: await login(institute, attendeeStaff.email, password, "staff"),
    student: await login(institute, studentUser.email, password, "student"),
  };

  return {
    institute,
    adminUser,
    staffCreateOnly,
    staffManagerNoCohost,
    staffCreateWithCohost,
    teacherOne,
    teacherTwo,
    teacherThree,
    attendeeStaff,
    inactiveTeacher,
    invalidEmailTeacher,
    studentUser,
    course,
    subject,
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
  LiveClass = (await import("../src/models/LiveClass.js")).default;
  GoogleMeetIntegration = (await import("../src/models/GoogleMeetIntegration.js"))
    .default;
  ({ encryptToken } = await import("../src/services/liveClass/tokenCrypto.service.js"));
  ({ PERMISSIONS, ALL_PERMISSION_KEYS, STUDENT_PERMISSIONS } = await import(
    "../src/constants/permissions.js"
  ));

  await Promise.all([
    LiveClass.syncIndexes(),
    GoogleMeetIntegration.syncIndexes(),
    Role.syncIndexes(),
    Subject.syncIndexes(),
    Batch.syncIndexes(),
  ]);

  globalThis.fetch = async (url, options) => {
    const target = String(url);
    if (
      target.startsWith("https://oauth2.googleapis.com") ||
      target.startsWith("https://meet.googleapis.com")
    ) {
      if (!mockGoogleHandler) {
        throw new Error(`Unhandled Google API call in test: ${target}`);
      }
      return mockGoogleHandler(target, options);
    }
    return originalFetch(url, options);
  };

  const app = (await import("../src/app.js")).default;
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;

  bundleA = await makeBundle("a");
  bundleB = await makeBundle("b");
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

test("Permissions: live_classes.assign_cohosts is separate in Role registry/API, not in student permissions, and not auto-granted", async () => {
  assert.equal(PERMISSIONS.LIVE_CLASSES_ASSIGN_COHOSTS, "live_classes.assign_cohosts");
  assert.ok(ALL_PERMISSION_KEYS.includes("live_classes.assign_cohosts"));
  assert.ok(!STUDENT_PERMISSIONS.includes("live_classes.assign_cohosts"));

  const permsRes = await apiRequest(bundleA.institute, "/api/roles/permissions", {
    token: bundleA.tokens.admin,
  });
  assert.equal(permsRes.status, 200);
  assert.ok(permsRes.data.data.includes("live_classes.assign_cohosts"));

  const roleRes = await apiRequest(bundleA.institute, "/api/roles", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      name: `custom_cohost_${runId}`.toLowerCase(),
      label: "Custom Co-Host Delegator",
      permissions: ["live_classes.create", "live_classes.assign_cohosts"],
    },
  });
  assert.equal(roleRes.status, 201);
  assert.deepEqual(roleRes.data.data.permissions, [
    "live_classes.create",
    "live_classes.assign_cohosts",
  ]);
});

test("1-4, 14, 16. Single & multiple selected conductors receive COHOST; duplicates deduplicated; faculty attendees excluded; DB emails used; start/join/end regression preserved", async () => {
  const memberCreateRequests = [];
  let spaceCounter = 0;

  mockGoogleHandler = async (target, opts = {}) => {
    if (target.startsWith("https://oauth2.googleapis.com/token")) {
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({ access_token: SECRET_ACCESS_TOKEN });
        },
      };
    }
    if (target === "https://meet.googleapis.com/v2/spaces" && opts.method === "POST") {
      spaceCounter += 1;
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            name: `spaces/chSpace${spaceCounter}`,
            meetingUri: `https://meet.google.com/cho-st00-00${spaceCounter}`,
            meetingCode: `cho-st00-00${spaceCounter}`,
            config: { accessType: "TRUSTED" },
          });
        },
      };
    }
    if (
      /^https:\/\/meet\.googleapis\.com\/v2\/spaces\/[^/]+\/members$/.test(target) &&
      opts.method === "POST"
    ) {
      const payload = JSON.parse(opts.body);
      memberCreateRequests.push({ target, payload });
      const spaceId = target.split("/")[5];
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            name: `spaces/${spaceId}/members/mem_${memberCreateRequests.length}`,
            email: payload.email,
            role: payload.role,
          });
        },
      };
    }
    throw new Error(`Unexpected fetch call: ${opts.method} ${target}`);
  };

  // 1. Single selected conductor (legacy facultyId) receives COHOST
  const singleRes = await apiRequest(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Single Conductor Meet",
      courseIds: [String(bundleA.course._id)],
      batch_id: String(bundleA.batch._id),
      facultyId: String(bundleA.teacherOne._id),
      scheduledStartAt: "2027-04-01T09:00:00.000Z",
      scheduledEndAt: "2027-04-01T10:00:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(singleRes.status, 201);
  assertNoSensitiveLeak(singleRes.data);
  const singleClass = singleRes.data.data.liveClass;
  assert.equal(singleClass.meetingProvisioning.status, "ready");
  assert.equal(singleClass.meetingProvisioning.cohostSync.status, "synced");
  assert.equal(singleClass.meetingProvisioning.cohostSync.ready, true);
  assert.equal(singleClass.meetingProvisioning.cohostSync.totalCount, 1);
  assert.equal(singleClass.meetingProvisioning.cohostSync.assignedCount, 1);
  assert.equal(
    singleClass.meetingProvisioning.cohostSync.cohosts[0].email,
    bundleA.teacherOne.email.toLowerCase()
  );
  assert.equal(singleClass.meetingProvisioning.cohostSync.cohosts[0].hasMemberResource, true);
  assert.equal(memberCreateRequests.length, 1);
  assert.deepEqual(memberCreateRequests[0].payload, {
    email: bundleA.teacherOne.email.toLowerCase(),
    role: "COHOST",
  });

  // 2, 3, 4. Multiple conductors + duplicate IDs + spoofed frontend emails + faculty attendees NOT added
  memberCreateRequests.length = 0;
  const multiRes = await apiRequest(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Multi Co-Host Class",
      courseIds: [String(bundleA.course._id)],
      facultyId: String(bundleA.teacherOne._id),
      conductorIds: [
        String(bundleA.teacherOne._id),
        String(bundleA.teacherTwo._id),
        String(bundleA.teacherOne._id),
        String(bundleA.teacherThree._id),
      ],
      cohostEmails: ["attacker@evil.invalid", "spoofed@evil.invalid"],
      audience: {
        studentMode: "all",
        facultyMode: "selected",
        facultyIds: [String(bundleA.attendeeStaff._id)],
      },
      scheduledStartAt: "2027-04-01T11:00:00.000Z",
      scheduledEndAt: "2027-04-01T12:00:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(multiRes.status, 201);
  assertNoSensitiveLeak(multiRes.data);
  const multiClass = multiRes.data.data.liveClass;
  assert.equal(multiClass.meetingProvisioning.cohostSync.status, "synced");
  assert.equal(multiClass.meetingProvisioning.cohostSync.totalCount, 3);
  assert.equal(multiClass.meetingProvisioning.cohostSync.assignedCount, 3);
  assert.equal(memberCreateRequests.length, 3);

  const createdEmails = memberCreateRequests.map((r) => r.payload.email);
  assert.deepEqual(createdEmails, [
    bundleA.teacherOne.email.toLowerCase(),
    bundleA.teacherTwo.email.toLowerCase(),
    bundleA.teacherThree.email.toLowerCase(),
  ]);
  assert.ok(!createdEmails.includes(bundleA.attendeeStaff.email.toLowerCase()));
  assert.ok(!createdEmails.includes("attacker@evil.invalid"));
  assert.ok(!createdEmails.includes("institute-organizer-a@workspace.edu"));

  // Confirm DB stores memberName, and institute organizer remains unchanged
  const dbMulti = await LiveClass.findById(multiClass.id).lean();
  assert.equal(dbMulti.googleMeet.cohosts.length, 3);
  assert.ok(
    dbMulti.googleMeet.cohosts.every(
      (c) =>
        c.status === "assigned" &&
        c.role === "COHOST" &&
        /^spaces\/chSpace2\/members\/mem_\d+$/.test(c.memberName)
    )
  );
  const integrationDoc = await GoogleMeetIntegration.findOne({
    instituteId: bundleA.institute._id,
  }).lean();
  assert.equal(
    integrationDoc.connectedGoogleEmail,
    "institute-organizer-a@workspace.edu"
  );
  assert.deepEqual(integrationDoc.grantedScopes, [
    "https://www.googleapis.com/auth/meetings.space.created",
  ]);

  // 16. Existing start/join/end regression behavior unchanged
  const startNow = new Date(Date.now() + 10 * 60 * 1000);
  const endNow = new Date(Date.now() + 70 * 60 * 1000);
  const liveWindowRes = await apiRequest(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Live Flow Regression",
      facultyId: String(bundleA.teacherOne._id),
      audience: {
        studentMode: "all",
        facultyMode: "selected",
        facultyIds: [String(bundleA.attendeeStaff._id)],
      },
      scheduledStartAt: startNow.toISOString(),
      scheduledEndAt: endNow.toISOString(),
      status: "Scheduled",
    },
  });
  assert.equal(liveWindowRes.status, 201);
  const liveId = liveWindowRes.data.data.liveClass.id;

  const startRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${liveId}/start`,
    { method: "POST", token: bundleA.tokens.teacherOne }
  );
  assert.equal(startRes.status, 200);
  assert.match(startRes.data.data.meetingSession.meetingUri, /^https:\/\/meet\.google\.com\//);

  const joinRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${liveId}/join`,
    { method: "POST", token: bundleA.tokens.attendeeStaff }
  );
  assert.equal(joinRes.status, 200);
  assert.equal(joinRes.data.data.meetingSession.joinedAs, "faculty_attendee");

  const endRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${liveId}/end`,
    { method: "POST", token: bundleA.tokens.teacherOne }
  );
  assert.equal(endRes.status, 200);
  assert.equal(endRes.data.data.liveClass.status, "Completed");
});

test("5-8. Permission enforcement (assign_cohosts vs manage vs create) and invalid/inactive/cross-institute/bad-email rejection", async () => {
  let googleCalls = 0;
  mockGoogleHandler = async (target, opts = {}) => {
    if (target.startsWith("https://oauth2.googleapis.com/token")) {
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({ access_token: SECRET_ACCESS_TOKEN });
        },
      };
    }
    googleCalls += 1;
    if (target === "https://meet.googleapis.com/v2/spaces" && opts.method === "POST") {
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            name: `spaces/permSpace${googleCalls}`,
            meetingUri: `https://meet.google.com/prm-spc0-00${googleCalls}`,
            meetingCode: `prm-spc0-00${googleCalls}`,
          });
        },
      };
    }
    if (/\/members$/.test(target) && opts.method === "POST") {
      const payload = JSON.parse(opts.body);
      const spaceId = target.split("/")[5];
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            name: `spaces/${spaceId}/members/mem_${googleCalls}`,
            email: payload.email,
            role: payload.role,
          });
        },
      };
    }
    throw new Error(`Unexpected call: ${target}`);
  };

  // 7. Staff WITH live_classes.manage (without assign_cohosts) CANNOT delegate other co-hosts
  const mgrFacultyOpts = await apiRequest(
    bundleA.institute,
    "/api/live-classes/faculty-options",
    { token: bundleA.tokens.staffManagerNoCohost }
  );
  assert.equal(mgrFacultyOpts.status, 200);
  assert.equal(mgrFacultyOpts.data.data.canAssignCohosts, false);

  const mgrDelegateRes = await apiRequest(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.staffManagerNoCohost,
    body: {
      title: "Unauthorized Manage Delegation",
      conductorIds: [
        String(bundleA.staffManagerNoCohost._id),
        String(bundleA.teacherOne._id),
      ],
      scheduledStartAt: "2027-04-02T09:00:00.000Z",
      scheduledEndAt: "2027-04-02T10:00:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(mgrDelegateRes.status, 403);
  assert.equal(mgrDelegateRes.data.code, "COHOST_ASSIGNMENT_FORBIDDEN");
  assert.equal(googleCalls, 0);

  // 8a. Staff with live_classes.create (without assign_cohosts) cannot delegate others, CAN create for self
  const createDelegateRes = await apiRequest(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.staffCreateOnly,
    body: {
      title: "CreateOnly Delegation Blocked",
      conductorIds: [String(bundleA.teacherOne._id)],
      scheduledStartAt: "2027-04-02T09:00:00.000Z",
      scheduledEndAt: "2027-04-02T10:00:00.000Z",
    },
  });
  assert.equal(createDelegateRes.status, 403);

  const createSelfRes = await apiRequest(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.staffCreateOnly,
    body: {
      title: "CreateOnly Self Allowed",
      scheduledStartAt: "2027-04-02T09:00:00.000Z",
      scheduledEndAt: "2027-04-02T10:00:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(createSelfRes.status, 201);
  assert.equal(createSelfRes.data.data.liveClass.faculty.id, String(bundleA.staffCreateOnly._id));
  assert.equal(createSelfRes.data.data.liveClass.meetingProvisioning.cohostSync.status, "synced");

  // 8b. Staff with live_classes.create + live_classes.assign_cohosts (NO manage) CAN select & assign multiple co-hosts
  const delegatorOpts = await apiRequest(
    bundleA.institute,
    "/api/live-classes/faculty-options",
    { token: bundleA.tokens.staffCreateWithCohost }
  );
  assert.equal(delegatorOpts.status, 200);
  assert.equal(delegatorOpts.data.data.canAssignCohosts, true);

  const delegatorCreateRes = await apiRequest(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.staffCreateWithCohost,
    body: {
      title: "Delegator Multi-Cohost Class",
      conductorIds: [
        String(bundleA.staffCreateWithCohost._id),
        String(bundleA.teacherOne._id),
      ],
      scheduledStartAt: "2027-04-02T11:00:00.000Z",
      scheduledEndAt: "2027-04-02T12:00:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(delegatorCreateRes.status, 201);
  assert.equal(
    delegatorCreateRes.data.data.liveClass.meetingProvisioning.cohostSync.assignedCount,
    2
  );

  // 5 & 6. Inactive, cross-institute, student, and invalid-email conductors rejected before Google API call
  const callsBeforeRejects = googleCalls;
  const badEmailRes = await apiRequest(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Invalid Conductor Email",
      conductorIds: [String(bundleA.invalidEmailTeacher._id)],
      scheduledStartAt: "2027-04-03T09:00:00.000Z",
      scheduledEndAt: "2027-04-03T10:00:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(badEmailRes.status, 400);
  assert.equal(badEmailRes.data.code, "INVALID_CONDUCTOR_EMAIL");

  const inactiveRes = await apiRequest(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Inactive Conductor",
      conductorIds: [String(bundleA.inactiveTeacher._id)],
      scheduledStartAt: "2027-04-03T09:00:00.000Z",
      scheduledEndAt: "2027-04-03T10:00:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(inactiveRes.status, 400);
  assert.equal(inactiveRes.data.code, "INACTIVE_FACULTY");

  const crossInstRes = await apiRequest(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Cross Institute Conductor",
      conductorIds: [String(bundleB.teacherOne._id)],
      scheduledStartAt: "2027-04-03T09:00:00.000Z",
      scheduledEndAt: "2027-04-03T10:00:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(crossInstRes.status, 404);
  assert.equal(crossInstRes.data.code, "FACULTY_NOT_FOUND");
  assert.equal(googleCalls, callsBeforeRejects);
});

test("9-13. Partial failure, uncertain timeout + list-before-create retry, 409 verification, wrong role rejection, and space preservation", async () => {
  let spaceCreateCalls = 0;
  let listCalls = 0;
  const createAttempts = [];
  let mode = "partial_then_timeout";

  mockGoogleHandler = async (target, opts = {}) => {
    if (target.startsWith("https://oauth2.googleapis.com/token")) {
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({ access_token: SECRET_ACCESS_TOKEN });
        },
      };
    }
    if (target === "https://meet.googleapis.com/v2/spaces" && opts.method === "POST") {
      spaceCreateCalls += 1;
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            name: `spaces/partialSpace${spaceCreateCalls}`,
            meetingUri: `https://meet.google.com/par-tial-00${spaceCreateCalls}`,
            meetingCode: `par-tial-00${spaceCreateCalls}`,
          });
        },
      };
    }
    if (
      /^https:\/\/meet\.googleapis\.com\/v2\/spaces\/[^/]+\/members/.test(target) &&
      opts.method === "GET"
    ) {
      listCalls += 1;
      const spaceId = target.split("/")[5].split("?")[0];
      if (mode === "retry_verify_unknown") {
        return {
          ok: true,
          status: 200,
          async text() {
            return JSON.stringify({
              members: [
                {
                  name: `spaces/${spaceId}/members/mem_1`,
                  email: bundleA.teacherOne.email.toLowerCase(),
                  role: "COHOST",
                },
                {
                  name: `spaces/${spaceId}/members/mem_2_from_timeout`,
                  email: bundleA.teacherTwo.email.toLowerCase(),
                  role: "COHOST",
                },
              ],
            });
          },
        };
      }
      if (mode === "wrong_role_409") {
        return {
          ok: true,
          status: 200,
          async text() {
            return JSON.stringify({
              members: [
                {
                  name: `spaces/${spaceId}/members/mem_wrong`,
                  email: bundleA.teacherThree.email.toLowerCase(),
                  role: "ROLE_UNSPECIFIED",
                },
              ],
            });
          },
        };
      }
      if (mode === "conflict_verified_cohost") {
        return {
          ok: true,
          status: 200,
          async text() {
            return JSON.stringify({
              members: [
                {
                  name: `spaces/${spaceId}/members/mem_existing_cohost`,
                  email: bundleA.teacherTwo.email.toLowerCase(),
                  role: "COHOST",
                },
              ],
            });
          },
        };
      }
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({ members: [] });
        },
      };
    }
    if (
      /^https:\/\/meet\.googleapis\.com\/v2\/spaces\/[^/]+\/members$/.test(target) &&
      opts.method === "POST"
    ) {
      const body = JSON.parse(opts.body);
      createAttempts.push(body.email);
      const spaceId = target.split("/")[5];

      if (mode === "partial_then_timeout") {
        if (body.email === bundleA.teacherOne.email.toLowerCase()) {
          return {
            ok: true,
            status: 200,
            async text() {
              return JSON.stringify({
                name: `spaces/${spaceId}/members/mem_1`,
                email: body.email,
                role: "COHOST",
              });
            },
          };
        }
        if (body.email === bundleA.teacherTwo.email.toLowerCase()) {
          const err = new Error("Aborted");
          err.name = "AbortError";
          throw err;
        }
        return {
          ok: false,
          status: 403,
          async text() {
            return JSON.stringify({ error: { status: "PERMISSION_DENIED" } });
          },
        };
      }

      if (mode === "retry_verify_unknown") {
        if (body.email === bundleA.teacherThree.email.toLowerCase()) {
          return {
            ok: true,
            status: 200,
            async text() {
              return JSON.stringify({
                name: `spaces/${spaceId}/members/mem_3`,
                email: body.email,
                role: "COHOST",
              });
            },
          };
        }
        throw new Error(`Should not recreate already-verified ${body.email}`);
      }

      if (mode === "wrong_role_409") {
        return {
          ok: false,
          status: 409,
          async text() {
            return JSON.stringify({ error: { status: "ALREADY_EXISTS" } });
          },
        };
      }

      if (mode === "conflict_verified_cohost") {
        if (body.email === bundleA.teacherOne.email.toLowerCase()) {
          return {
            ok: true,
            status: 200,
            async text() {
              return JSON.stringify({
                name: `spaces/${spaceId}/members/mem_c1`,
                email: body.email,
                role: "COHOST",
              });
            },
          };
        }
        return {
          ok: false,
          status: 409,
          async text() {
            return JSON.stringify({ error: { status: "ALREADY_EXISTS" } });
          },
        };
      }
    }
    throw new Error(`Unexpected call: ${opts.method} ${target}`);
  };

  // 9. Partial failure: teacherOne succeeds, teacherTwo times out (unknown), teacherThree gets 403 (failed)
  const partialRes = await apiRequest(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Partial Co-Host Failure Class",
      conductorIds: [
        String(bundleA.teacherOne._id),
        String(bundleA.teacherTwo._id),
        String(bundleA.teacherThree._id),
      ],
      scheduledStartAt: "2027-04-04T09:00:00.000Z",
      scheduledEndAt: "2027-04-04T10:00:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(partialRes.status, 201);
  assertNoSensitiveLeak(partialRes.data);
  const partialClass = partialRes.data.data.liveClass;
  assert.equal(spaceCreateCalls, 1);
  assert.equal(partialClass.meetingProvisioning.status, "ready");
  assert.equal(partialClass.meetingProvisioning.hasSpace, true);
  assert.equal(partialClass.meetingProvisioning.cohostSync.status, "partial");
  assert.equal(partialClass.meetingProvisioning.cohostSync.ready, false);
  assert.equal(partialClass.meetingProvisioning.cohostSync.assignedCount, 1);
  assert.equal(partialClass.meetingProvisioning.cohostSync.unknownCount, 1);
  assert.equal(partialClass.meetingProvisioning.cohostSync.failedCount, 1);

  const dbAfterPartial = await LiveClass.findById(partialClass.id)
    .select("+googleMeet.meetingUri")
    .lean();
  assert.equal(dbAfterPartial.googleMeet.spaceName, "spaces/partialSpace1");
  assert.equal(
    dbAfterPartial.googleMeet.meetingUri,
    "https://meet.google.com/par-tial-001"
  );
  assert.equal(dbAfterPartial.googleMeet.cohosts[0].status, "assigned");
  assert.equal(dbAfterPartial.googleMeet.cohosts[1].status, "unknown");
  assert.equal(dbAfterPartial.googleMeet.cohosts[2].status, "failed");

  // 10 & 13. Retry checks list members FIRST, verifies teacherTwo's timed-out creation succeeded,
  // skips recreating teacherOne & teacherTwo, creates only teacherThree, and NEVER recreates the space!
  mode = "retry_verify_unknown";
  createAttempts.length = 0;
  const retryRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${partialClass.id}/provision-meeting`,
    { method: "POST", token: bundleA.tokens.admin }
  );
  assert.equal(retryRes.status, 200);
  assertNoSensitiveLeak(retryRes.data);
  assert.equal(spaceCreateCalls, 1, "Space must NOT be recreated on retry");
  assert.equal(listCalls, 1, "Must list existing space members before retry");
  assert.deepEqual(createAttempts, [bundleA.teacherThree.email.toLowerCase()]);
  assert.equal(retryRes.data.data.liveClass.meetingProvisioning.cohostSync.status, "synced");
  assert.equal(retryRes.data.data.liveClass.meetingProvisioning.cohostSync.ready, true);
  assert.equal(retryRes.data.data.liveClass.meetingProvisioning.cohostSync.assignedCount, 3);

  // 11. 409 Conflict with verified COHOST role in list succeeds safely
  mode = "conflict_verified_cohost";
  const conflictVerifiedRes = await apiRequest(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Conflict Verified COHOST",
      conductorIds: [
        String(bundleA.teacherOne._id),
        String(bundleA.teacherTwo._id),
      ],
      scheduledStartAt: "2027-04-04T11:00:00.000Z",
      scheduledEndAt: "2027-04-04T12:00:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(conflictVerifiedRes.status, 201);
  assert.equal(
    conflictVerifiedRes.data.data.liveClass.meetingProvisioning.cohostSync.status,
    "synced"
  );

  // 12. 409 Conflict where listed member has wrong role (ROLE_UNSPECIFIED) is NOT treated as success
  mode = "wrong_role_409";
  const wrongRoleRes = await apiRequest(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Wrong Role Rejected",
      conductorIds: [String(bundleA.teacherThree._id)],
      scheduledStartAt: "2027-04-04T13:00:00.000Z",
      scheduledEndAt: "2027-04-04T14:00:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(wrongRoleRes.status, 201);
  const wrongRoleSync = wrongRoleRes.data.data.liveClass.meetingProvisioning.cohostSync;
  assert.equal(wrongRoleSync.status, "failed");
  assert.equal(wrongRoleSync.ready, false);
  assert.equal(wrongRoleSync.cohosts[0].status, "failed");
  assert.equal(
    wrongRoleSync.cohosts[0].lastErrorCode,
    "GOOGLE_MEET_MEMBER_ROLE_MISMATCH"
  );
});

test("15. Legacy Jitsi records remain unchanged", async () => {
  const jitsiDraft = await LiveClass.create({
    instituteId: bundleA.institute._id,
    title: "Legacy Jitsi Class",
    course_id: bundleA.course._id,
    batch_id: bundleA.batch._id,
    facultyId: bundleA.teacherOne._id,
    scheduledStartAt: new Date("2027-04-05T09:00:00.000Z"),
    scheduledEndAt: new Date("2027-04-05T10:00:00.000Z"),
    status: "Draft",
    provider: "jitsi",
    createdBy: bundleA.adminUser._id,
  });

  mockGoogleHandler = async () => {
    throw new Error("Legacy Jitsi scheduling must not call Google APIs");
  };

  const scheduleJitsi = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${jitsiDraft._id}/schedule`,
    { method: "PATCH", token: bundleA.tokens.admin }
  );
  assert.equal(scheduleJitsi.status, 200);
  assert.equal(scheduleJitsi.data.data.liveClass.provider, "jitsi");
  assert.equal(scheduleJitsi.data.data.liveClass.meetingProvisioning.cohostSync, null);
});
