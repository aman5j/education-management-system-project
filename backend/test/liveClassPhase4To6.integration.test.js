import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_lc_phase4to6_${runId}`;
const mongodbUri =
  process.env.EMS_LC_PHASE4TO6_URI ||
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
    /^ems_lc_phase4to6_[a-z0-9_]+$/i.test(dbName),
    "Tests require a dedicated ems_lc_phase4to6_* database."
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
const SECRET_ACCESS_TOKEN = "ya29.phase4to6-secret-access-token";
const SECRET_REFRESH_A = "1//refresh-phase4to6-a-secret";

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
  assert.ok(!/spaces\/[a-zA-Z0-9_-]+/.test(raw), "Must not leak spaceName/memberName");
};

const makeBundle = async (key) => {
  const institute = await Institute.create({
    name: `Phase4-6 Inst ${key} ${runId}`,
    slug: `lc-p46-${key}-${domainRunId}`,
    contactEmail: `lc-p46-${key}-${runId}@test.invalid`,
    databaseName: `lc-p46-db-${key}-${runId}`,
    domain: `lc-p46-${key}-${domainRunId}.test.invalid`,
    status: "active",
    provisioningStatus: "ready",
  });
  const instituteId = institute._id;
  const password = "StrongTestPassword!234";

  const [
    roleCreateConductOnly,
    roleFullTeacher,
    roleDelegatorNoManage,
    roleConductOnly,
    roleJoinOnly,
  ] = await Promise.all([
    Role.create({
      instituteId,
      name: `p46_create_cond_${key}_${runId}`.toLowerCase(),
      label: "Teacher Self Create+Conduct",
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
      name: `p46_full_teacher_${key}_${runId}`.toLowerCase(),
      label: "Lead Teacher Manager+Cohost",
      roleType: "staff",
      isSystem: false,
      isActive: true,
      permissions: [
        PERMISSIONS.LIVE_CLASSES_VIEW,
        PERMISSIONS.LIVE_CLASSES_CREATE,
        PERMISSIONS.LIVE_CLASSES_MANAGE,
        PERMISSIONS.LIVE_CLASSES_CONDUCT,
        PERMISSIONS.LIVE_CLASSES_ASSIGN_COHOSTS,
      ],
    }),
    Role.create({
      instituteId,
      name: `p46_delegator_${key}_${runId}`.toLowerCase(),
      label: "Teacher Create+Cohost",
      roleType: "staff",
      isSystem: false,
      isActive: true,
      permissions: [
        PERMISSIONS.LIVE_CLASSES_VIEW,
        PERMISSIONS.LIVE_CLASSES_CREATE,
        PERMISSIONS.LIVE_CLASSES_CONDUCT,
        PERMISSIONS.LIVE_CLASSES_ASSIGN_COHOSTS,
      ],
    }),
    Role.create({
      instituteId,
      name: `p46_conduct_${key}_${runId}`.toLowerCase(),
      label: "Conductor",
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
      name: `p46_join_${key}_${runId}`.toLowerCase(),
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

  const studentRecord = await Student.create({
    instituteId,
    rollNo: `P46-${key}-${runId}`,
    firstName: `Student${key}`,
    surname: "Learner",
    mobile: key === "a" ? "9800010001" : "9800020001",
    email: `p46-sturec-${key}-${runId}@test.invalid`,
    status: "active",
  });

  const [
    adminUser,
    teacherSelf,
    leadTeacher,
    delegatorTeacher,
    teacherA,
    teacherB,
    teacherC,
    attendeeStaff,
    studentUser,
  ] = await Promise.all([
    User.create({
      instituteId,
      name: `Admin ${key}`,
      email: `p46-admin-${key}-${runId}@test.invalid`,
      password,
      role: "admin",
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Teacher Self ${key}`,
      email: `p46-self-${key}-${runId}@school.edu`,
      password,
      role: "staff",
      assignedRole: roleCreateConductOnly._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Lead Teacher ${key}`,
      email: `p46-lead-${key}-${runId}@school.edu`,
      password,
      role: "staff",
      assignedRole: roleFullTeacher._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Delegator Teacher ${key}`,
      email: `p46-delegator-${key}-${runId}@school.edu`,
      password,
      role: "staff",
      assignedRole: roleDelegatorNoManage._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Teacher A ${key}`,
      email: `teacher.a.${key}.${runId}@school.edu`,
      password,
      role: "staff",
      assignedRole: roleConductOnly._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Teacher B ${key}`,
      email: `teacher.b.${key}.${runId}@school.edu`,
      password,
      role: "staff",
      assignedRole: roleConductOnly._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Teacher C ${key}`,
      email: `teacher.c.${key}.${runId}@school.edu`,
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
      name: `Student ${key}`,
      email: `p46-stu-${key}-${runId}@test.invalid`,
      password,
      role: "student",
      studentRecord: studentRecord._id,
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
    subjectCode: `P46S${key.toUpperCase()}${runId.slice(-4)}`,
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

  await StudentAdmission.create({
    instituteId,
    student_id: studentRecord._id,
    course_id: course._id,
    batch_id: batch._id,
    course_fee: 4000,
    final_amount: 4000,
    admission_date: new Date("2026-01-10T00:00:00.000Z"),
    status: "Active",
  });

  const tokens = {
    admin: await login(institute, adminUser.email, password, "admin"),
    teacherSelf: await login(institute, teacherSelf.email, password, "staff"),
    leadTeacher: await login(institute, leadTeacher.email, password, "staff"),
    delegatorTeacher: await login(institute, delegatorTeacher.email, password, "staff"),
    teacherA: await login(institute, teacherA.email, password, "staff"),
    teacherB: await login(institute, teacherB.email, password, "staff"),
    teacherC: await login(institute, teacherC.email, password, "staff"),
    attendeeStaff: await login(institute, attendeeStaff.email, password, "staff"),
    student: await login(institute, studentUser.email, password, "student"),
  };

  return {
    institute,
    adminUser,
    teacherSelf,
    leadTeacher,
    delegatorTeacher,
    teacherA,
    teacherB,
    teacherC,
    attendeeStaff,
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
  Student = (await import("../src/models/Student.js")).default;
  StudentAdmission = (await import("../src/models/StudentAdmission.js")).default;
  LiveClass = (await import("../src/models/LiveClass.js")).default;
  GoogleMeetIntegration = (await import("../src/models/GoogleMeetIntegration.js"))
    .default;
  ({ encryptToken } = await import("../src/services/liveClass/tokenCrypto.service.js"));
  ({ PERMISSIONS } = await import("../src/constants/permissions.js"));

  await Promise.all([
    LiveClass.syncIndexes(),
    GoogleMeetIntegration.syncIndexes(),
    Role.syncIndexes(),
    Subject.syncIndexes(),
    Batch.syncIndexes(),
    Student.syncIndexes(),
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

test("1-8, 21-25. Teacher-independent lifecycle, ownership boundaries, student join, and Jitsi/Admin regression without admin participation", async () => {
  const spaceMembersBySpace = new Map();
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
      const spaceName = `spaces/tLife${spaceCounter}`;
      spaceMembersBySpace.set(spaceName, []);
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            name: spaceName,
            meetingUri: `https://meet.google.com/tli-fe00-00${spaceCounter}`,
            meetingCode: `tli-fe00-00${spaceCounter}`,
          });
        },
      };
    }
    if (
      /^https:\/\/meet\.googleapis\.com\/v2\/spaces\/[^/]+\/members$/.test(target) &&
      opts.method === "POST"
    ) {
      const payload = JSON.parse(opts.body);
      const spaceId = target.split("/")[5];
      const spaceName = `spaces/${spaceId}`;
      const members = spaceMembersBySpace.get(spaceName) || [];
      const member = {
        name: `${spaceName}/members/m_${members.length + 1}`,
        email: payload.email,
        role: payload.role,
      };
      members.push(member);
      spaceMembersBySpace.set(spaceName, members);
      return { ok: true, status: 200, async text() { return JSON.stringify(member); } };
    }
    throw new Error(`Unexpected call: ${opts.method} ${target}`);
  };

  const now = Date.now();
  const startIso = new Date(now + 10 * 60 * 1000).toISOString();
  const endIso = new Date(now + 70 * 60 * 1000).toISOString();

  // 1-4. Teacher with create+conduct creates, starts, rejoins, and ends own class WITHOUT admin joining
  const selfCreate = await apiRequest(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.teacherSelf,
    body: {
      title: "Independent Teacher Session",
      courseIds: [String(bundleA.course._id)],
      subject_id: String(bundleA.subject._id),
      batch_id: String(bundleA.batch._id),
      audience: { studentMode: "academic", facultyMode: "none" },
      scheduledStartAt: startIso,
      scheduledEndAt: endIso,
      status: "Scheduled",
    },
  });
  assert.equal(selfCreate.status, 201);
  assertNoSensitiveLeak(selfCreate.data);
  const selfClass = selfCreate.data.data.liveClass;
  assert.equal(selfClass.meetingProvisioning.status, "ready");
  assert.equal(selfClass.meetingProvisioning.cohostSync.status, "synced");

  // 5. Teacher with create (no assign_cohosts) CANNOT delegate other conductors
  const blockedDelegate = await apiRequest(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.teacherSelf,
    body: {
      title: "Blocked Self Delegation",
      conductorIds: [String(bundleA.teacherSelf._id), String(bundleA.teacherA._id)],
      scheduledStartAt: new Date(now + 120 * 60 * 1000).toISOString(),
      scheduledEndAt: new Date(now + 180 * 60 * 1000).toISOString(),
    },
  });
  assert.equal(blockedDelegate.status, 403);

  // 7 & 8. Unauthorized teacher cannot edit or replace conductors on another teacher's class
  const unauthEdit = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${selfClass.id}`,
    {
      method: "PUT",
      token: bundleA.tokens.delegatorTeacher,
      body: { title: "Hijacked Title" },
    }
  );
  assert.equal(unauthEdit.status, 403);

  const unauthConductorReplace = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${selfClass.id}`,
    {
      method: "PUT",
      token: bundleA.tokens.delegatorTeacher,
      body: { conductorIds: [String(bundleA.delegatorTeacher._id)] },
    }
  );
  assert.equal(unauthConductorReplace.status, 403);

  // 3 & 4. Teacher starts, rejoins, student joins, then teacher ends
  const startRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${selfClass.id}/start`,
    { method: "POST", token: bundleA.tokens.teacherSelf }
  );
  assert.equal(startRes.status, 200);
  assert.equal(startRes.data.data.meetingSession.alreadyLive, false);

  const rejoinRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${selfClass.id}/start`,
    { method: "POST", token: bundleA.tokens.teacherSelf }
  );
  assert.equal(rejoinRes.status, 200);
  assert.equal(rejoinRes.data.data.meetingSession.alreadyLive, true);

  // 23. Student join authorization unchanged
  const stuList = await apiRequest(bundleA.institute, "/api/live-classes/student", {
    token: bundleA.tokens.student,
  });
  assert.equal(stuList.status, 200);
  assertNoSensitiveLeak(stuList.data);
  assert.ok(stuList.data.data.liveClasses.some((c) => c.id === selfClass.id));

  const stuJoin = await apiRequest(
    bundleA.institute,
    `/api/live-classes/student/${selfClass.id}/join`,
    { method: "POST", token: bundleA.tokens.student }
  );
  assert.equal(stuJoin.status, 200);
  assert.match(stuJoin.data.data.meetingSession.meetingUri, /^https:\/\/meet\.google\.com\//);

  const endRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${selfClass.id}/end`,
    { method: "POST", token: bundleA.tokens.teacherSelf }
  );
  assert.equal(endRes.status, 200);
  assert.equal(endRes.data.data.liveClass.status, "Completed");

  // 1, 2, 6. Lead teacher (with create+manage+conduct+assign_cohosts) saves Draft, schedules, assigns multiple co-hosts
  const leadDraft = await apiRequest(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.leadTeacher,
    body: {
      title: "Lead Teacher Draft",
      courseIds: [String(bundleA.course._id)],
      conductorIds: [String(bundleA.teacherA._id), String(bundleA.teacherB._id)],
      audience: {
        studentMode: "academic",
        facultyMode: "selected",
        facultyIds: [String(bundleA.attendeeStaff._id)],
      },
      scheduledStartAt: new Date(now + 240 * 60 * 1000).toISOString(),
      scheduledEndAt: new Date(now + 300 * 60 * 1000).toISOString(),
      status: "Draft",
    },
  });
  assert.equal(leadDraft.status, 201);
  assert.equal(leadDraft.data.data.liveClass.status, "Draft");

  const leadSchedule = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${leadDraft.data.data.liveClass.id}/schedule`,
    { method: "PATCH", token: bundleA.tokens.leadTeacher }
  );
  assert.equal(leadSchedule.status, 200);
  assert.equal(leadSchedule.data.data.liveClass.status, "Scheduled");
  assert.equal(leadSchedule.data.data.liveClass.meetingProvisioning.cohostSync.assignedCount, 2);

  // 21. Cross-institute rejection
  const crossEdit = await apiRequest(
    bundleB.institute,
    `/api/live-classes/${leadDraft.data.data.liveClass.id}`,
    {
      method: "PUT",
      token: bundleB.tokens.admin,
      body: { title: "Cross Edit" },
    }
  );
  assert.equal(crossEdit.status, 404);

  // 22. Admin behavior unchanged
  const adminCreate = await apiRequest(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Admin Class",
      facultyId: String(bundleA.teacherC._id),
      scheduledStartAt: new Date(now + 360 * 60 * 1000).toISOString(),
      scheduledEndAt: new Date(now + 420 * 60 * 1000).toISOString(),
      status: "Scheduled",
    },
  });
  assert.equal(adminCreate.status, 201);
  assert.equal(adminCreate.data.data.liveClass.meetingProvisioning.cohostSync.status, "synced");

  // 24. Legacy Jitsi record unchanged
  const legacyJitsi = await LiveClass.create({
    instituteId: bundleA.institute._id,
    title: "Legacy Jitsi",
    course_id: bundleA.course._id,
    batch_id: bundleA.batch._id,
    facultyId: bundleA.teacherA._id,
    scheduledStartAt: new Date(now + 480 * 60 * 1000),
    scheduledEndAt: new Date(now + 540 * 60 * 1000),
    status: "Draft",
    provider: "jitsi",
    createdBy: bundleA.adminUser._id,
  });
  const jitsiSched = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${legacyJitsi._id}/schedule`,
    { method: "PATCH", token: bundleA.tokens.admin }
  );
  assert.equal(jitsiSched.status, 200);
  assert.equal(jitsiSched.data.data.liveClass.provider, "jitsi");
});

test("9-20. Conductor A/B -> B/C sync, idempotency, unrelated member safety, partial add/remove & unknown delete recovery", async () => {
  let spaceCreateCalls = 0;
  let memberSeq = 0;
  const createdCalls = [];
  const deletedCalls = [];
  const listCalls = [];

  // Simulated Google Meet space state including an unrelated external guest
  const unrelatedMember = {
    name: "spaces/syncSpace1/members/unrelated_guest",
    email: "external.guest@gmail.com",
    role: "COHOST",
  };
  let googleMembers = [];
  let behavior = "normal";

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
      googleMembers = [unrelatedMember];
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            name: `spaces/syncSpace${spaceCreateCalls}`,
            meetingUri: `https://meet.google.com/syn-c000-00${spaceCreateCalls}`,
            meetingCode: `syn-c000-00${spaceCreateCalls}`,
          });
        },
      };
    }
    if (
      /^https:\/\/meet\.googleapis\.com\/v2\/spaces\/[^/]+\/members/.test(target) &&
      opts.method === "GET"
    ) {
      listCalls.push(target);
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({ members: googleMembers });
        },
      };
    }
    if (
      /^https:\/\/meet\.googleapis\.com\/v2\/spaces\/[^/]+\/members$/.test(target) &&
      opts.method === "POST"
    ) {
      const payload = JSON.parse(opts.body);
      createdCalls.push(payload.email);
      if (behavior === "fail_c_add" && payload.email === bundleA.teacherC.email.toLowerCase()) {
        return {
          ok: false,
          status: 503,
          async text() {
            return JSON.stringify({ error: { message: "Transient unavailable" } });
          },
        };
      }
      memberSeq += 1;
      const spaceId = target.split("/")[5];
      const member = {
        name: `spaces/${spaceId}/members/ems_mem_${memberSeq}`,
        email: payload.email,
        role: payload.role,
      };
      googleMembers.push(member);
      return { ok: true, status: 200, async text() { return JSON.stringify(member); } };
    }
    if (
      /^https:\/\/meet\.googleapis\.com\/v2\/spaces\/[^/]+\/members\/[^/]+$/.test(target) &&
      opts.method === "DELETE"
    ) {
      const memberName = target.replace("https://meet.googleapis.com/v2/", "");
      deletedCalls.push(memberName);
      assert.notEqual(
        memberName,
        unrelatedMember.name,
        "Unrelated Google Meet member must NEVER be deleted"
      );

      if (behavior === "timeout_delete_a") {
        // Simulate server-side deletion that timed out on the wire!
        googleMembers = googleMembers.filter((m) => m.name !== memberName);
        const err = new Error("Aborted");
        err.name = "AbortError";
        throw err;
      }

      if (behavior === "fail_delete_b") {
        return {
          ok: false,
          status: 403,
          async text() {
            return JSON.stringify({ error: { status: "PERMISSION_DENIED" } });
          },
        };
      }

      googleMembers = googleMembers.filter((m) => m.name !== memberName);
      return { ok: true, status: 200, async text() { return "{}"; } };
    }
    throw new Error(`Unexpected fetch: ${opts.method} ${target}`);
  };

  const now = Date.now();
  // Provision initial class with Teacher A + Teacher B (and attendeeStaff who must NOT become COHOST)
  const initialRes = await apiRequest(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.leadTeacher,
    body: {
      title: "Conductor Sync Class",
      conductorIds: [
        String(bundleA.teacherA._id),
        String(bundleA.teacherB._id),
        String(bundleA.teacherA._id),
      ],
      audience: {
        studentMode: "all",
        facultyMode: "selected",
        facultyIds: [String(bundleA.attendeeStaff._id)],
      },
      scheduledStartAt: new Date(now + 600 * 60 * 1000).toISOString(),
      scheduledEndAt: new Date(now + 660 * 60 * 1000).toISOString(),
      status: "Scheduled",
    },
  });
  assert.equal(initialRes.status, 201);
  assertNoSensitiveLeak(initialRes.data);
  const classId = initialRes.data.data.liveClass.id;
  assert.equal(spaceCreateCalls, 1);
  assert.deepEqual(createdCalls, [
    bundleA.teacherA.email.toLowerCase(),
    bundleA.teacherB.email.toLowerCase(),
  ]);
  assert.ok(!createdCalls.includes(bundleA.attendeeStaff.email.toLowerCase()));

  // 9-15, 20. Update conductors from [A, B] to [B, C]:
  // B kept, C added, A removed, unrelatedMember untouched, spaceCreateCalls remains 1!
  createdCalls.length = 0;
  deletedCalls.length = 0;
  listCalls.length = 0;
  const syncRes = await apiRequest(bundleA.institute, `/api/live-classes/${classId}`, {
    method: "PUT",
    token: bundleA.tokens.leadTeacher,
    body: {
      conductorIds: [
        String(bundleA.teacherB._id),
        String(bundleA.teacherC._id),
        String(bundleA.teacherB._id),
      ],
    },
  });
  assert.equal(syncRes.status, 200);
  assertNoSensitiveLeak(syncRes.data);
  assert.equal(spaceCreateCalls, 1, "Existing space must NEVER be recreated");
  assert.equal(listCalls.length, 1);
  assert.deepEqual(createdCalls, [bundleA.teacherC.email.toLowerCase()]);
  assert.deepEqual(deletedCalls, ["spaces/syncSpace1/members/ems_mem_1"]);
  assert.ok(googleMembers.some((m) => m.name === unrelatedMember.name));
  assert.ok(googleMembers.some((m) => m.email === bundleA.teacherB.email.toLowerCase()));
  assert.ok(googleMembers.some((m) => m.email === bundleA.teacherC.email.toLowerCase()));
  assert.ok(!googleMembers.some((m) => m.email === bundleA.teacherA.email.toLowerCase()));
  assert.equal(syncRes.data.data.liveClass.meetingProvisioning.cohostSync.status, "synced");
  assert.equal(syncRes.data.data.liveClass.meetingProvisioning.cohostSync.pendingRemovalCount, 0);

  // Idempotency: repeated PUT with [B, C] makes zero duplicate creates/deletes
  createdCalls.length = 0;
  deletedCalls.length = 0;
  const idempotentRes = await apiRequest(bundleA.institute, `/api/live-classes/${classId}`, {
    method: "PUT",
    token: bundleA.tokens.leadTeacher,
    body: {
      conductorIds: [String(bundleA.teacherB._id), String(bundleA.teacherC._id)],
    },
  });
  assert.equal(idempotentRes.status, 200);
  assert.equal(createdCalls.length, 0);
  assert.equal(deletedCalls.length, 0);
  assert.equal(spaceCreateCalls, 1);

  // 16 & 19. Switch [B, C] -> [C, A] where DELETE for B succeeds? Wait: let's test timeout on DELETE for B!
  // Switch [B, C] -> [C] with timeout on DELETE for B -> cohostRemovals records B as unknown!
  behavior = "timeout_delete_a";
  deletedCalls.length = 0;
  const unknownDeleteRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${classId}`,
    {
      method: "PUT",
      token: bundleA.tokens.leadTeacher,
      body: {
        conductorIds: [String(bundleA.teacherC._id)],
      },
    }
  );
  assert.equal(unknownDeleteRes.status, 200);
  assert.equal(deletedCalls.length, 1);
  const syncAfterUnknownDelete =
    unknownDeleteRes.data.data.liveClass.meetingProvisioning.cohostSync;
  assert.equal(syncAfterUnknownDelete.status, "partial");
  assert.equal(syncAfterUnknownDelete.ready, false);
  assert.equal(syncAfterUnknownDelete.pendingRemovalCount, 1);
  assert.equal(syncAfterUnknownDelete.removals[0].status, "unknown");

  // Retry co-hosts as delegator/lead teacher: checks listSpaceMembers FIRST, sees B is already gone on Google,
  // clears B from cohostRemovals WITHOUT calling DELETE again, and marks synced!
  behavior = "normal";
  deletedCalls.length = 0;
  listCalls.length = 0;
  const retryClearedRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${classId}/provision-meeting`,
    { method: "POST", token: bundleA.tokens.leadTeacher }
  );
  assert.equal(retryClearedRes.status, 200);
  assert.equal(listCalls.length, 1);
  assert.equal(deletedCalls.length, 0, "Must not blindly re-delete verified-absent member");
  assert.equal(retryClearedRes.data.data.liveClass.meetingProvisioning.cohostSync.status, "synced");
  assert.equal(retryClearedRes.data.data.liveClass.meetingProvisioning.cohostSync.pendingRemovalCount, 0);

  // 17. Partial remove failure (403 on DELETE for C when switching [C] -> [A]) preserves recoverable state
  behavior = "fail_delete_b";
  const partialRemoveRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${classId}`,
    {
      method: "PUT",
      token: bundleA.tokens.leadTeacher,
      body: { conductorIds: [String(bundleA.teacherA._id)] },
    }
  );
  assert.equal(partialRemoveRes.status, 200);
  const syncPartialRemove =
    partialRemoveRes.data.data.liveClass.meetingProvisioning.cohostSync;
  assert.equal(syncPartialRemove.status, "partial");
  assert.equal(syncPartialRemove.assignedCount, 1);
  assert.equal(syncPartialRemove.pendingRemovalCount, 1);
  assert.equal(syncPartialRemove.removals[0].status, "failed");

  // Retry after Google permission restored -> removes C cleanly & reaches synced!
  behavior = "normal";
  const retryRemoveOk = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${classId}/provision-meeting`,
    { method: "POST", token: bundleA.tokens.leadTeacher }
  );
  assert.equal(retryRemoveOk.status, 200);
  assert.equal(retryRemoveOk.data.data.liveClass.meetingProvisioning.cohostSync.status, "synced");
  assert.equal(retryRemoveOk.data.data.liveClass.meetingProvisioning.cohostSync.pendingRemovalCount, 0);

  // 6 & 18. Teacher with create+assign_cohosts (NO manage) creates class where C times out/503s,
  // then retries co-hosts on their OWN provisioned class via /provision-meeting!
  behavior = "fail_c_add";
  const delegatorCreate = await apiRequest(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.delegatorTeacher,
    body: {
      title: "Delegator Partial Then Retry",
      conductorIds: [
        String(bundleA.delegatorTeacher._id),
        String(bundleA.teacherC._id),
      ],
      scheduledStartAt: new Date(now + 720 * 60 * 1000).toISOString(),
      scheduledEndAt: new Date(now + 780 * 60 * 1000).toISOString(),
      status: "Scheduled",
    },
  });
  assert.equal(delegatorCreate.status, 201);
  const delegatorClass = delegatorCreate.data.data.liveClass;
  assert.equal(delegatorClass.meetingProvisioning.cohostSync.status, "partial");
  assert.equal(delegatorClass.meetingProvisioning.cohostSync.unknownCount, 1);

  behavior = "normal";
  const delegatorRetry = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${delegatorClass.id}/provision-meeting`,
    { method: "POST", token: bundleA.tokens.delegatorTeacher }
  );
  assert.equal(delegatorRetry.status, 200);
  assert.equal(delegatorRetry.data.data.liveClass.meetingProvisioning.cohostSync.status, "synced");

  // Unrelated teacher with assign_cohosts CANNOT retry another teacher's class without manage
  const otherRetryDenied = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${classId}/provision-meeting`,
    { method: "POST", token: bundleA.tokens.delegatorTeacher }
  );
  assert.equal(otherRetryDenied.status, 403);
});

test("Ownership safety: never remove Google Meet member when persisted EMS memberName ownership cannot be established", async () => {
  let deleteCalls = 0;
  const externalMember = {
    name: "spaces/ownershipSpace1/members/external_resource_id",
    email: bundleA.teacherA.email.toLowerCase(),
    role: "COHOST",
  };
  let googleMembers = [externalMember];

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
    if (
      /^https:\/\/meet\.googleapis\.com\/v2\/spaces\/[^/]+\/members/.test(target) &&
      opts.method === "GET"
    ) {
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({ members: googleMembers });
        },
      };
    }
    if (
      /^https:\/\/meet\.googleapis\.com\/v2\/spaces\/[^/]+\/members$/.test(target) &&
      opts.method === "POST"
    ) {
      const payload = JSON.parse(opts.body);
      const added = {
        name: "spaces/ownershipSpace1/members/new_ems_b",
        email: payload.email,
        role: payload.role,
      };
      googleMembers.push(added);
      return { ok: true, status: 200, async text() { return JSON.stringify(added); } };
    }
    if (opts.method === "DELETE") {
      deleteCalls += 1;
      throw new Error("Should not delete member with unverified/mismatched ownership");
    }
    throw new Error(`Unexpected call: ${opts.method} ${target}`);
  };

  // Seed a provisioned class where Teacher A has a mismatched/stale local memberName
  const now = Date.now();
  const seeded = await LiveClass.create({
    instituteId: bundleA.institute._id,
    title: "Ownership Safety Class",
    facultyId: bundleA.teacherA._id,
    conductorIds: [bundleA.teacherA._id],
    scheduledStartAt: new Date(now + 900 * 60 * 1000),
    scheduledEndAt: new Date(now + 960 * 60 * 1000),
    status: "Scheduled",
    provider: "google_meet",
    googleMeet: {
      spaceName: "spaces/ownershipSpace1",
      meetingUri: "https://meet.google.com/own-ersh-ip1",
      meetingCode: "own-ersh-ip1",
      accessType: "TRUSTED",
      provisioningStatus: "ready",
      cohostSyncStatus: "synced",
      cohosts: [
        {
          userId: bundleA.teacherA._id,
          email: bundleA.teacherA.email.toLowerCase(),
          memberName: "spaces/ownershipSpace1/members/stale_ems_id",
          role: "COHOST",
          status: "assigned",
        },
      ],
    },
    createdBy: bundleA.leadTeacher._id,
  });

  const updateRes = await apiRequest(bundleA.institute, `/api/live-classes/${seeded._id}`, {
    method: "PUT",
    token: bundleA.tokens.leadTeacher,
    body: { conductorIds: [String(bundleA.teacherB._id)] },
  });
  assert.equal(updateRes.status, 200);
  assert.equal(deleteCalls, 0);
  const cohostSync = updateRes.data.data.liveClass.meetingProvisioning.cohostSync;
  assert.equal(cohostSync.status, "partial");
  assert.equal(cohostSync.removals.length, 1);
  assert.equal(
    cohostSync.removals[0].lastErrorCode,
    "GOOGLE_MEET_MEMBER_OWNERSHIP_MISMATCH"
  );
});
