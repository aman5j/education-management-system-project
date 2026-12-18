import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_lc_teacher_lifecycle_${runId}`;
const mongodbUri =
  process.env.EMS_LC_TEACHER_LIFECYCLE_URI ||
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
    /^ems_lc_teacher_lifecycle_[a-z0-9_]+$/i.test(dbName),
    "Integration tests require a dedicated ems_lc_teacher_lifecycle_* database."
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
process.env.LIVE_CLASS_START_EARLY_MINUTES = "15";
process.env.LIVE_CLASS_START_LATE_GRACE_MINUTES = "0";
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

const extractCookies = (response) => {
  const setCookies =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : [];
  const pairs = [];
  for (const raw of setCookies) {
    const first = String(raw).split(";")[0]?.trim();
    if (first && !first.endsWith("=")) {
      pairs.push(first);
    }
  }
  return pairs.join("; ");
};

const request = async (
  institute,
  route,
  { token, method = "GET", body, headers = {}, cookie = "", origin = true } = {}
) => {
  const requestHeaders = { ...headers };
  if (origin) requestHeaders.origin = `http://${institute.domain}`;
  if (token) requestHeaders.authorization = `Bearer ${token}`;
  if (cookie) requestHeaders.cookie = cookie;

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
      meetingUrl: "https://meet.google.com/tlf-test-001",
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

  return {
    status: response.status,
    data,
    cookie: extractCookies(response),
  };
};

const login = async (institute, email, password, role) => {
  const res = await request(institute, "/api/auth/login", {
    method: "POST",
    body: { email, password, role },
  });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  return {
    token: res.data.data.accessToken,
    user: res.data.data.user,
    cookie: res.cookie,
  };
};

const makeInstituteBundle = async (key) => {
  const institute = await Institute.create({
    name: `Teacher Lifecycle Inst ${key} ${runId}`,
    slug: `lc-teacher-${key}-${domainRunId}`,
    contactEmail: `lc-teacher-${key}-${runId}@test.invalid`,
    databaseName: `lc-teacher-db-${key}-${runId}`,
    domain: `lc-teacher-${key}-${domainRunId}.test.invalid`,
    status: "active",
    provisioningStatus: "ready",
  });

  const instituteId = institute._id;
  const password = "StrongTestPassword!234";

  const [
    roleTeacherDynamic,
    roleViewOnly,
    roleCreateOnly,
    roleConductOnly,
    roleJoinOnly,
    roleAttendanceOnly,
    roleInactive,
  ] = await Promise.all([
    Role.create({
      instituteId,
      name: `teacher_${key}_${runId}`.toLowerCase(),
      label: "Teacher",
      roleType: "staff",
      isSystem: false,
      isActive: true,
      permissions: [PERMISSIONS.DASHBOARD_VIEW],
    }),
    Role.create({
      instituteId,
      name: `lc_view_${key}_${runId}`.toLowerCase(),
      label: "Live View Only",
      roleType: "staff",
      isSystem: false,
      isActive: true,
      permissions: [PERMISSIONS.LIVE_CLASSES_VIEW],
    }),
    Role.create({
      instituteId,
      name: `lc_create_${key}_${runId}`.toLowerCase(),
      label: "Live Create Only",
      roleType: "staff",
      isSystem: false,
      isActive: true,
      permissions: [PERMISSIONS.LIVE_CLASSES_CREATE],
    }),
    Role.create({
      instituteId,
      name: `lc_conduct_${key}_${runId}`.toLowerCase(),
      label: "Live Conduct Only",
      roleType: "staff",
      isSystem: false,
      isActive: true,
      permissions: [PERMISSIONS.LIVE_CLASSES_CONDUCT],
    }),
    Role.create({
      instituteId,
      name: `lc_join_${key}_${runId}`.toLowerCase(),
      label: "Live Join Only",
      roleType: "staff",
      isSystem: false,
      isActive: true,
      permissions: [PERMISSIONS.LIVE_CLASSES_JOIN],
    }),
    Role.create({
      instituteId,
      name: `lc_att_only_${key}_${runId}`.toLowerCase(),
      label: "Attendance Only",
      roleType: "staff",
      isSystem: false,
      isActive: true,
      permissions: [PERMISSIONS.ATTENDANCE_VIEW],
    }),
    Role.create({
      instituteId,
      name: `lc_inactive_${key}_${runId}`.toLowerCase(),
      label: "Inactive Teacher Role",
      roleType: "staff",
      isSystem: false,
      isActive: false,
      permissions: [
        PERMISSIONS.LIVE_CLASSES_VIEW,
        PERMISSIONS.LIVE_CLASSES_CREATE,
        PERMISSIONS.LIVE_CLASSES_CONDUCT,
        PERMISSIONS.LIVE_CLASSES_JOIN,
      ],
    }),
  ]);

  const [
    adminUser,
    teacherDynamic,
    teacherViewOnly,
    teacherCreateOnly,
    teacherConductOnly,
    teacherJoinOnly,
    teacherAttendanceOnly,
    teacherInactiveRole,
    teacherNoRole,
  ] = await Promise.all([
    User.create({
      instituteId,
      name: `Admin ${key}`,
      email: `tl-admin-${key}-${runId}@test.invalid`,
      password,
      role: "admin",
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Teacher Dynamic ${key}`,
      email: `tl-dyn-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleTeacherDynamic._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Teacher View ${key}`,
      email: `tl-view-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleViewOnly._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Teacher Create ${key}`,
      email: `tl-create-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleCreateOnly._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Teacher Conduct ${key}`,
      email: `tl-conduct-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleConductOnly._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Teacher Join ${key}`,
      email: `tl-join-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleJoinOnly._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Teacher Attendance ${key}`,
      email: `tl-att-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleAttendanceOnly._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Teacher Inactive ${key}`,
      email: `tl-inactive-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleInactive._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Teacher NoRole ${key}`,
      email: `tl-norole-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: null,
      status: "active",
    }),
  ]);

  const subject = await Subject.create({
    instituteId,
    subjectName: `Physics ${key}`,
    subjectCode: `PHY${key.toUpperCase()}${runId.slice(-4)}`,
    status: "Active",
  });

  const course = await Course.create({
    instituteId,
    courseTitle: `Science Course ${key}`,
    courseType: "Online",
    subjects: [subject._id],
    mrp: 1000,
    price: 800,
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

  const studentRecord = await Student.create({
    instituteId,
    rollNo: `TL-ROLL-${key}-${runId}`,
    firstName: `Stu${key}`,
    surname: "Tester",
    mobile: key === "a" ? "9000030001" : "9000030002",
    email: `tl-stu-${key}-${runId}@test.invalid`,
    status: "active",
  });

  await StudentAdmission.create({
    instituteId,
    student_id: studentRecord._id,
    course_id: course._id,
    batch_id: batch._id,
    course_fee: 800,
    final_amount: 800,
    admission_date: new Date(),
    status: "Active",
  });

  const studentUser = await User.create({
    instituteId,
    name: `Student ${key}`,
    email: `tl-stu-login-${key}-${runId}@test.invalid`,
    password,
    role: "student",
    studentRecord: studentRecord._id,
    status: "active",
  });

  const encrypted = encryptToken(`1//refresh-tl-${key}`, { instituteId });
  await GoogleMeetIntegration.create({
    instituteId,
    status: "connected",
    connectedGoogleEmail: `host-tl-${key}@test.invalid`,
    connectedGoogleSub: `sub-tl-${key}`,
    grantedScopes: ["https://www.googleapis.com/auth/meetings.space.created"],
    ...encrypted,
    connectedBy: adminUser._id,
    connectedAt: new Date(),
  });

  const sessions = {
    admin: await login(institute, adminUser.email, password, "admin"),
    teacherDynamic: await login(institute, teacherDynamic.email, password, "staff"),
    teacherViewOnly: await login(institute, teacherViewOnly.email, password, "staff"),
    teacherCreateOnly: await login(institute, teacherCreateOnly.email, password, "staff"),
    teacherConductOnly: await login(institute, teacherConductOnly.email, password, "staff"),
    teacherJoinOnly: await login(institute, teacherJoinOnly.email, password, "staff"),
    teacherAttendanceOnly: await login(institute, teacherAttendanceOnly.email, password, "staff"),
    teacherInactiveRole: await login(institute, teacherInactiveRole.email, password, "staff"),
    teacherNoRole: await login(institute, teacherNoRole.email, password, "staff"),
    student: await login(institute, studentUser.email, password, "student"),
  };

  return {
    institute,
    password,
    roleTeacherDynamic,
    adminUser,
    teacherDynamic,
    teacherViewOnly,
    teacherCreateOnly,
    teacherConductOnly,
    teacherJoinOnly,
    teacherAttendanceOnly,
    teacherInactiveRole,
    teacherNoRole,
    studentUser,
    subject,
    course,
    batch,
    sessions,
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
          return JSON.stringify({ access_token: "ya29.teacher-lifecycle-token" });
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
            name: `spaces/teacherSpace${spaceSeq}`,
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

test("Role permission updates reflect on refresh and re-login, and enforce Teacher vs Admin vs Student boundaries", async () => {
  // Before role update, teacherDynamic only has dashboard.view -> 403 on Live Classes
  const initialListRes = await request(bundleA.institute, "/api/live-classes", {
    token: bundleA.sessions.teacherDynamic.token,
  });
  assert.equal(initialListRes.status, 403);

  // Admin updates Teacher role to grant view, create, conduct, join (without manage)
  const updateRoleRes = await request(
    bundleA.institute,
    `/api/roles/${bundleA.roleTeacherDynamic._id}`,
    {
      method: "PUT",
      token: bundleA.sessions.admin.token,
      body: {
        label: "Teacher",
        description: "Teacher with Live Classes access",
        permissions: [
          PERMISSIONS.DASHBOARD_VIEW,
          PERMISSIONS.LIVE_CLASSES_VIEW,
          PERMISSIONS.LIVE_CLASSES_CREATE,
          PERMISSIONS.LIVE_CLASSES_CONDUCT,
          PERMISSIONS.LIVE_CLASSES_JOIN,
        ],
      },
    }
  );
  assert.equal(updateRoleRes.status, 200);
  assert.deepEqual(updateRoleRes.data.data.permissions.sort(), [
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.LIVE_CLASSES_CONDUCT,
    PERMISSIONS.LIVE_CLASSES_CREATE,
    PERMISSIONS.LIVE_CLASSES_JOIN,
    PERMISSIONS.LIVE_CLASSES_VIEW,
  ]);

  // 9: Session refresh reflects updated permissions
  const refreshRes = await request(bundleA.institute, "/api/auth/refresh", {
    method: "POST",
    cookie: bundleA.sessions.teacherDynamic.cookie,
  });
  assert.equal(refreshRes.status, 200);
  const refreshedUser = refreshRes.data.data.user;
  assert.equal(refreshedUser.assignedRole.isActive, true);
  assert.ok(refreshedUser.assignedRole.permissions.includes(PERMISSIONS.LIVE_CLASSES_VIEW));
  assert.ok(refreshedUser.assignedRole.permissions.includes(PERMISSIONS.LIVE_CLASSES_CREATE));
  assert.ok(refreshedUser.assignedRole.permissions.includes(PERMISSIONS.LIVE_CLASSES_CONDUCT));
  assert.ok(refreshedUser.assignedRole.permissions.includes(PERMISSIONS.LIVE_CLASSES_JOIN));
  assert.equal(
    refreshedUser.assignedRole.permissions.includes(PERMISSIONS.LIVE_CLASSES_MANAGE),
    false
  );

  // Re-login also reflects updated permissions
  const relogin = await login(
    bundleA.institute,
    bundleA.teacherDynamic.email,
    bundleA.password,
    "staff"
  );
  assert.ok(relogin.user.assignedRole.permissions.includes(PERMISSIONS.LIVE_CLASSES_VIEW));

  const teacherToken = refreshRes.data.data.accessToken;

  // 1 & 2: Teacher can load options and create a Scheduled class assigned to themselves
  const [academicRes, facultyRes] = await Promise.all([
    request(bundleA.institute, "/api/live-classes/academic-options", {
      token: teacherToken,
    }),
    request(bundleA.institute, "/api/live-classes/faculty-options", {
      token: teacherToken,
    }),
  ]);
  assert.equal(academicRes.status, 200);
  assert.equal(facultyRes.status, 200);
  assert.equal(facultyRes.data.data.canAssignOthers, false);

  const now = Date.now();
  const createRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: teacherToken,
    body: {
      instituteId: String(bundleB.institute._id), // spoofed instituteId must be ignored
      title: "Teacher Physics Live",
      courseIds: [String(bundleA.course._id)],
      course_id: String(bundleA.course._id),
      subject_id: String(bundleA.subject._id),
      batch_id: String(bundleA.batch._id),
      conductorIds: [String(bundleA.teacherDynamic._id)],
      facultyId: String(bundleA.teacherDynamic._id),
      audience: { studentMode: "academic", facultyMode: "all" },
      scheduledStartAt: new Date(now + 2 * 60 * 1000).toISOString(),
      scheduledEndAt: new Date(now + 60 * 60 * 1000).toISOString(),
      status: "Scheduled",
    },
  });
  assert.equal(createRes.status, 201);
  const teacherClass = createRes.data.data.liveClass;

  // 3: Teacher can start, rejoin, and end their own class, but CANNOT manage/cancel it
  const startRes = await request(
    bundleA.institute,
    `/api/live-classes/${teacherClass.id}/start`,
    { method: "POST", token: teacherToken }
  );
  assert.equal(startRes.status, 200);
  assert.match(startRes.data.data.meetingSession.meetingUri, /^https:\/\/meet\.google\.com\//);

  const rejoinRes = await request(
    bundleA.institute,
    `/api/live-classes/${teacherClass.id}/start`,
    { method: "POST", token: teacherToken }
  );
  assert.equal(rejoinRes.status, 200);
  assert.equal(rejoinRes.data.data.meetingSession.alreadyLive, true);

  // 4 & 5: Teacher with ONLY live_classes.join can list and join faculty-attendee class,
  // but CANNOT create or conduct (start/end)
  const joinOnlyList = await request(bundleA.institute, "/api/live-classes", {
    token: bundleA.sessions.teacherJoinOnly.token,
  });
  assert.equal(joinOnlyList.status, 200);
  assert.equal(joinOnlyList.data.data.liveClasses.length, 1);

  const joinRes = await request(
    bundleA.institute,
    `/api/live-classes/${teacherClass.id}/join`,
    { method: "POST", token: bundleA.sessions.teacherJoinOnly.token }
  );
  assert.equal(joinRes.status, 200);
  assert.equal(joinRes.data.data.meetingSession.joinedAs, "faculty_attendee");

  assert.equal(
    (
      await request(bundleA.institute, "/api/live-classes", {
        method: "POST",
        token: bundleA.sessions.teacherJoinOnly.token,
        body: {
          title: "Join Only Cannot Create",
          scheduledStartAt: new Date(now + 120 * 60 * 1000).toISOString(),
          scheduledEndAt: new Date(now + 180 * 60 * 1000).toISOString(),
        },
      })
    ).status,
    403
  );
  assert.equal(
    (
      await request(bundleA.institute, `/api/live-classes/${teacherClass.id}/start`, {
        method: "POST",
        token: bundleA.sessions.teacherJoinOnly.token,
      })
    ).status,
    403
  );
  assert.equal(
    (
      await request(bundleA.institute, `/api/live-classes/${teacherClass.id}/end`, {
        method: "POST",
        token: bundleA.sessions.teacherJoinOnly.token,
      })
    ).status,
    403
  );

  // End the live class as conductor
  const endRes = await request(
    bundleA.institute,
    `/api/live-classes/${teacherClass.id}/end`,
    { method: "POST", token: teacherToken }
  );
  assert.equal(endRes.status, 200);
  assert.equal(endRes.data.data.liveClass.status, "Completed");

  // 6: Teacher with ONLY live_classes.create can create, but CANNOT manage, cancel, start, or end
  const createOnlyRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.sessions.teacherCreateOnly.token,
    body: {
      title: "Create Only Draft",
      scheduledStartAt: new Date(now + 120 * 60 * 1000).toISOString(),
      scheduledEndAt: new Date(now + 180 * 60 * 1000).toISOString(),
      status: "Draft",
    },
  });
  assert.equal(createOnlyRes.status, 201);
  const createOnlyDraftId = createOnlyRes.data.data.liveClass.id;

  assert.equal(
    (
      await request(bundleA.institute, `/api/live-classes/${createOnlyDraftId}`, {
        method: "PUT",
        token: bundleA.sessions.teacherCreateOnly.token,
        body: { title: "Update Denied" },
      })
    ).status,
    403
  );
  assert.equal(
    (
      await request(bundleA.institute, `/api/live-classes/${createOnlyDraftId}/cancel`, {
        method: "PATCH",
        token: bundleA.sessions.teacherCreateOnly.token,
        body: { cancellationReason: "Denied without manage" },
      })
    ).status,
    403
  );
  assert.equal(
    (
      await request(bundleA.institute, `/api/live-classes/${createOnlyDraftId}/end`, {
        method: "POST",
        token: bundleA.sessions.teacherCreateOnly.token,
      })
    ).status,
    403
  );

  // 3: Teacher with ONLY live_classes.conduct can conduct assigned legacy class, cannot create or manage
  const adminAssignedForConductDoc = await LiveClass.create({
    instituteId: bundleA.institute._id,
    title: "Conduct Only Session",
    facultyId: bundleA.teacherConductOnly._id,
    conductorIds: [bundleA.teacherConductOnly._id],
    audience: { studentMode: "all", facultyMode: "none" },
    scheduledStartAt: new Date(now + 3 * 60 * 1000),
    scheduledEndAt: new Date(now + 90 * 60 * 1000),
    status: "Scheduled",
    provider: "google_meet",
    googleMeet: {
      spaceName: "spaces/tlConductLegacy1",
      meetingUri: "https://meet.google.com/tlc-ond0-001",
      provisioningStatus: "ready",
    },
    createdBy: bundleA.adminUser._id,
  });
  const conductClassId = String(adminAssignedForConductDoc._id);

  assert.equal(
    (
      await request(bundleA.institute, `/api/live-classes/${conductClassId}/start`, {
        method: "POST",
        token: bundleA.sessions.teacherConductOnly.token,
      })
    ).status,
    200
  );
  assert.equal(
    (
      await request(bundleA.institute, `/api/live-classes/${conductClassId}/end`, {
        method: "POST",
        token: bundleA.sessions.teacherConductOnly.token,
      })
    ).status,
    200
  );
  assert.equal(
    (
      await request(bundleA.institute, "/api/live-classes", {
        method: "POST",
        token: bundleA.sessions.teacherConductOnly.token,
        body: {
          title: "Conduct Only Cannot Create",
          scheduledStartAt: new Date(now + 240 * 60 * 1000).toISOString(),
          scheduledEndAt: new Date(now + 300 * 60 * 1000).toISOString(),
        },
      })
    ).status,
    403
  );

  // 7 & 8: Staff without Live Classes permission, inactive role, or missing role receive 403
  for (const deniedToken of [
    bundleA.sessions.teacherAttendanceOnly.token,
    bundleA.sessions.teacherInactiveRole.token,
    bundleA.sessions.teacherNoRole.token,
  ]) {
    assert.equal(
      (await request(bundleA.institute, "/api/live-classes", { token: deniedToken })).status,
      403
    );
    assert.equal(
      (
        await request(bundleA.institute, "/api/live-classes/academic-options", {
          token: deniedToken,
        })
      ).status,
      403
    );
  }

  // 10: Student and Admin authorization behavior remains intact and tenant-isolated
  assert.equal(
    (
      await request(bundleA.institute, "/api/live-classes/student", {
        token: bundleA.sessions.student.token,
      })
    ).status,
    200
  );
  assert.equal(
    (
      await request(bundleA.institute, "/api/live-classes", {
        token: bundleA.sessions.student.token,
      })
    ).status,
    403
  );
  assert.equal(
    (
      await request(bundleA.institute, `/api/live-classes/${createOnlyDraftId}/cancel`, {
        method: "PATCH",
        token: bundleA.sessions.admin.token,
        body: { cancellationReason: "Admin cancelled draft" },
      })
    ).status,
    200
  );
  assert.equal(
    (
      await request(bundleB.institute, `/api/live-classes/${createOnlyDraftId}`, {
        token: bundleB.sessions.admin.token,
      })
    ).status,
    404
  );
});
