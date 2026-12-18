import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_manual_live_classes_test_${runId}`;
const mongodbUri =
  process.env.EMS_MANUAL_LIVE_CLASSES_TEST_URI ||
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
    /^ems_manual_live_classes_test_[a-z0-9_]+$/i.test(dbName),
    "Tests require a dedicated ems_manual_live_classes_test_* database."
  );
};

assertIsolatedTestUri(mongodbUri);
process.env.MONGO_URI = mongodbUri;
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = `access-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.JWT_REFRESH_SECRET = `refresh-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.JWT_ACCESS_EXPIRES_IN = "15m";
process.env.JWT_REFRESH_EXPIRES_IN = "1h";
process.env.LIVE_CLASS_START_EARLY_MINUTES = "15";
process.env.LIVE_CLASS_START_LATE_GRACE_MINUTES = "0";
delete process.env.EMS_DEV_INSTITUTE_ID;

const originalFetch = globalThis.fetch;
let googleApiCalls = 0;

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
let LiveClassAttendance;
let PERMISSIONS;
let ALL_PERMISSION_KEYS;
let STUDENT_PERMISSIONS;
let validateManualMeetingInput;
let validateAndNormalizeMeetingUrl;

let instA;
let instB;

const apiRequest = (
  institute,
  route,
  { token, method = "GET", body, headers = {}, origin = true } = {}
) =>
  new Promise((resolve, reject) => {
    const requestHeaders = { ...headers };
    if (origin && institute?.domain) {
      requestHeaders.host = institute.domain;
      requestHeaders.origin = `http://${institute.domain}`;
    }
    if (token) requestHeaders.authorization = `Bearer ${token}`;

    let payload;
    if (body !== undefined) {
      payload = JSON.stringify(body);
      requestHeaders["content-type"] = "application/json";
      requestHeaders["content-length"] = Buffer.byteLength(payload);
    }

    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: server.address().port,
        path: route,
        method,
        headers: requestHeaders,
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

const login = async (institute, email, password, role) => {
  const res = await apiRequest(institute, "/api/auth/login", {
    method: "POST",
    body: { email, password, role },
  });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  return res.data.data.accessToken;
};

const createBundle = async (key) => {
  const institute = await Institute.create({
    name: `Manual Live Inst ${key} ${runId}`,
    slug: `manual-lc-${key}-${domainRunId}`,
    contactEmail: `manual-lc-${key}-${runId}@test.invalid`,
    databaseName: `manual-lc-db-${key}-${runId}`,
    domain: `manual-lc-${key}-${domainRunId}.test.invalid`,
    domainVerificationStatus: "verified",
    domainRoutingStatus: "verified",
    domainSslStatus: "active",
    domainVerifiedAt: new Date(),
    status: "active",
    provisioningStatus: "ready",
  });
  const instituteId = institute._id;
  const password = "StrongTestPassword!234";

  // Intentionally NO GoogleMeetIntegration created for either institute!
  const [
    roleCreateOnly,
    roleCreateManageOwnNoConduct,
    roleTeacherFullOwn,
    roleJoinOnly,
    roleInstituteManager,
  ] = await Promise.all([
    Role.create({
      instituteId,
      name: `mlc_create_only_${key}_${runId}`.toLowerCase(),
      label: "Create Only",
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
      name: `mlc_manage_own_noconduct_${key}_${runId}`.toLowerCase(),
      label: "Manage Own Without Conduct",
      roleType: "staff",
      isSystem: false,
      isActive: true,
      permissions: [
        PERMISSIONS.LIVE_CLASSES_VIEW,
        PERMISSIONS.LIVE_CLASSES_CREATE,
        PERMISSIONS.LIVE_CLASSES_MANAGE_OWN,
      ],
    }),
    Role.create({
      instituteId,
      name: `mlc_teacher_own_${key}_${runId}`.toLowerCase(),
      label: "Teacher Own Full",
      roleType: "staff",
      isSystem: false,
      isActive: true,
      permissions: [
        PERMISSIONS.LIVE_CLASSES_VIEW,
        PERMISSIONS.LIVE_CLASSES_CREATE,
        PERMISSIONS.LIVE_CLASSES_MANAGE_OWN,
        PERMISSIONS.LIVE_CLASSES_CONDUCT,
      ],
    }),
    Role.create({
      instituteId,
      name: `mlc_join_only_${key}_${runId}`.toLowerCase(),
      label: "Faculty Join Only",
      roleType: "staff",
      isSystem: false,
      isActive: true,
      permissions: [
        PERMISSIONS.LIVE_CLASSES_VIEW,
        PERMISSIONS.LIVE_CLASSES_JOIN,
      ],
    }),
    Role.create({
      instituteId,
      name: `mlc_inst_mgr_${key}_${runId}`.toLowerCase(),
      label: "Institute Manager",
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
  ]);

  const [
    adminUser,
    teacherCreateOnly,
    teacherManageOwnNoConduct,
    teacherOne,
    teacherTwo,
    facultyAttendee,
    instituteManager,
  ] = await Promise.all([
    User.create({
      instituteId,
      name: `Admin ${key}`,
      email: `mlc-admin-${key}-${runId}@test.invalid`,
      password,
      role: "admin",
      status: "active",
    }),
    User.create({
      instituteId,
      name: `CreateOnly ${key}`,
      email: `mlc-create-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleCreateOnly._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `ManageOwnNoConduct ${key}`,
      email: `mlc-mown-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleCreateManageOwnNoConduct._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Teacher One ${key}`,
      email: `mlc-t1-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleTeacherFullOwn._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Teacher Two ${key}`,
      email: `mlc-t2-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleTeacherFullOwn._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Attendee ${key}`,
      email: `mlc-att-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleJoinOnly._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Manager ${key}`,
      email: `mlc-mgr-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleInstituteManager._id,
      status: "active",
    }),
  ]);

  const subject = await Subject.create({
    instituteId,
    subjectName: `Math ${key}`,
    subjectCode: `MATH${key.toUpperCase()}${runId.slice(-4)}`,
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

  const [studentAdmitted, studentDropped] = await Promise.all([
    Student.create({
      instituteId,
      rollNo: `MLC-${key}-01-${runId}`,
      firstName: `Admitted${key}`,
      surname: "Stu",
      mobile: key === "a" ? "9400010001" : "9400020001",
      email: `mlc-stu1-${key}-${runId}@test.invalid`,
      status: "active",
    }),
    Student.create({
      instituteId,
      rollNo: `MLC-${key}-02-${runId}`,
      firstName: `Dropped${key}`,
      surname: "Stu",
      mobile: key === "a" ? "9400010002" : "9400020002",
      email: `mlc-stu2-${key}-${runId}@test.invalid`,
      status: "active",
    }),
  ]);

  const [studentUser, droppedStudentUser] = await Promise.all([
    User.create({
      instituteId,
      name: `Admitted Student ${key}`,
      email: `mlc-stu-login1-${key}-${runId}@test.invalid`,
      password,
      role: "student",
      studentRecord: studentAdmitted._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Dropped Student ${key}`,
      email: `mlc-stu-login2-${key}-${runId}@test.invalid`,
      password,
      role: "student",
      studentRecord: studentDropped._id,
      status: "active",
    }),
  ]);

  await Promise.all([
    StudentAdmission.create({
      instituteId,
      student_id: studentAdmitted._id,
      course_id: course._id,
      batch_id: batch._id,
      course_fee: 4000,
      final_amount: 4000,
      admission_date: new Date("2026-01-10T00:00:00.000Z"),
      status: "Active",
    }),
    StudentAdmission.create({
      instituteId,
      student_id: studentDropped._id,
      course_id: course._id,
      batch_id: batch._id,
      course_fee: 4000,
      final_amount: 4000,
      admission_date: new Date("2026-01-10T00:00:00.000Z"),
      status: "Dropped",
    }),
  ]);

  const tokens = {
    admin: await login(institute, adminUser.email, password, "admin"),
    teacherCreateOnly: await login(institute, teacherCreateOnly.email, password, "staff"),
    teacherManageOwnNoConduct: await login(
      institute,
      teacherManageOwnNoConduct.email,
      password,
      "staff"
    ),
    teacherOne: await login(institute, teacherOne.email, password, "staff"),
    teacherTwo: await login(institute, teacherTwo.email, password, "staff"),
    facultyAttendee: await login(institute, facultyAttendee.email, password, "staff"),
    instituteManager: await login(institute, instituteManager.email, password, "staff"),
    student: await login(institute, studentUser.email, password, "student"),
    droppedStudent: await login(institute, droppedStudentUser.email, password, "student"),
  };

  return {
    institute,
    adminUser,
    teacherCreateOnly,
    teacherManageOwnNoConduct,
    teacherOne,
    teacherTwo,
    facultyAttendee,
    instituteManager,
    studentAdmitted,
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
  StudentAdmission = (await import("../src/models/StudentAdmission.js")).default;
  LiveClass = (await import("../src/models/LiveClass.js")).default;
  LiveClassAttendance = (await import("../src/models/LiveClassAttendance.js")).default;
  ({ PERMISSIONS, ALL_PERMISSION_KEYS, STUDENT_PERMISSIONS } = await import(
    "../src/constants/permissions.js"
  ));
  ({ validateManualMeetingInput, validateAndNormalizeMeetingUrl } = await import(
    "../src/services/liveClass/meetingUrlValidator.js"
  ));

  globalThis.fetch = async (url, options) => {
    const target = String(url);
    if (
      target.startsWith("https://oauth2.googleapis.com") ||
      target.startsWith("https://meet.googleapis.com")
    ) {
      googleApiCalls += 1;
      throw new Error(`Google API must not be invoked in manual workflow: ${target}`);
    }
    return originalFetch(url, options);
  };

  await Promise.all([
    LiveClass.syncIndexes(),
    LiveClassAttendance.syncIndexes(),
    Role.syncIndexes(),
    Subject.syncIndexes(),
    Batch.syncIndexes(),
    Student.syncIndexes(),
  ]);

  const app = (await import("../src/app.js")).default;
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  instA = await createBundle("a");
  instB = await createBundle("b");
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

test("Permissions and platform options expose manual platform list and live_classes.manage_own safely", async () => {
  assert.equal(PERMISSIONS.LIVE_CLASSES_MANAGE_OWN, "live_classes.manage_own");
  assert.ok(ALL_PERMISSION_KEYS.includes("live_classes.manage_own"));
  assert.ok(!STUDENT_PERMISSIONS.includes("live_classes.manage_own"));

  const optRes = await apiRequest(instA.institute, "/api/live-classes/platform-options", {
    token: instA.tokens.teacherCreateOnly,
  });
  assert.equal(optRes.status, 200);
  assert.deepEqual(optRes.data.data.platforms, [
    { value: "google_meet", label: "Google Meet" },
    { value: "zoom", label: "Zoom" },
    { value: "microsoft_teams", label: "Microsoft Teams" },
    { value: "other", label: "Other" },
  ]);

  const stuOptRes = await apiRequest(instA.institute, "/api/live-classes/platform-options", {
    token: instA.tokens.student,
  });
  assert.equal(stuOptRes.status, 403);
});

test("Meeting URL validator accepts valid platform URLs, normalizes safely, and rejects unsafe/mismatched URLs", () => {
  // Valid URLs across all 4 platforms + safe normalization preserving query strings
  const gmeet = validateManualMeetingInput({
    meetingPlatform: "google_meet",
    meetingUrl: "  HTTPS://Meet.Google.Com/abc-defg-hij  ",
  });
  assert.equal(gmeet.meetingPlatform, "google_meet");
  assert.equal(gmeet.meetingPlatformLabel, "Google Meet");
  assert.equal(gmeet.meetingUrl, "https://meet.google.com/abc-defg-hij");

  const zoom = validateManualMeetingInput({
    meetingPlatform: "zoom",
    meetingUrl: "https://us02web.zoom.us/j/123456789?pwd=AbCd+123==",
  });
  assert.equal(zoom.meetingUrl, "https://us02web.zoom.us/j/123456789?pwd=AbCd+123==");

  const zoomRoot = validateManualMeetingInput({
    meetingPlatform: "zoom",
    meetingUrl: "https://zoom.us/j/987654321",
  });
  assert.equal(zoomRoot.meetingUrl, "https://zoom.us/j/987654321");

  const teams = validateManualMeetingInput({
    meetingPlatform: "microsoft_teams",
    meetingUrl:
      "https://teams.microsoft.com/l/meetup-join/19%3ameeting_123/0?context=%7b%22Tid%22%3a%22abc%22%7d",
  });
  assert.equal(
    teams.meetingUrl,
    "https://teams.microsoft.com/l/meetup-join/19%3ameeting_123/0?context=%7b%22Tid%22%3a%22abc%22%7d"
  );

  const teamsLive = validateManualMeetingInput({
    meetingPlatform: "microsoft_teams",
    meetingUrl: "https://teams.live.com/meet/9384729384",
  });
  assert.equal(teamsLive.meetingUrl, "https://teams.live.com/meet/9384729384");

  const other = validateManualMeetingInput({
    meetingPlatform: "other",
    meetingUrl: "https://meet.jit.si/EMS-Manual-Room-01",
  });
  assert.equal(other.meetingPlatformLabel, "Other");
  assert.equal(other.meetingUrl, "https://meet.jit.si/EMS-Manual-Room-01");

  // Missing URL
  for (const missing of [undefined, null, "", "   "]) {
    assert.throws(
      () =>
        validateManualMeetingInput({
          meetingPlatform: "other",
          meetingUrl: missing,
        }),
      (err) => err.code === "MEETING_URL_REQUIRED"
    );
  }

  // Malformed URLs
  for (const malformed of ["not-a-url", "https://", "https://meet.google.com/abc def", 12345]) {
    assert.throws(
      () => validateAndNormalizeMeetingUrl(malformed, "other"),
      (err) => err.code === "INVALID_MEETING_URL"
    );
  }

  // HTTP & unsupported protocols
  for (const badProto of [
    "http://meet.google.com/abc-defg-hij",
    "http://example.com/room",
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "file:///etc/passwd",
    "ftp://example.com/room",
  ]) {
    assert.throws(
      () => validateAndNormalizeMeetingUrl(badProto, "other"),
      (err) => err.code === "UNSUPPORTED_MEETING_URL_PROTOCOL"
    );
  }

  // Embedded credentials
  for (const credUrl of [
    "https://user:secret@zoom.us/j/123",
    "https://user@zoom.us/j/123",
    "https://@zoom.us/j/123",
  ]) {
    assert.throws(
      () => validateAndNormalizeMeetingUrl(credUrl, "zoom"),
      (err) => err.code === "MEETING_URL_CREDENTIALS_FORBIDDEN"
    );
  }

  // Platform/domain mismatch & invalid platform
  for (const [platform, url] of [
    ["google_meet", "https://zoom.us/j/123456"],
    ["google_meet", "https://evil.com/meet.google.com/abc-defg-hij"],
    ["google_meet", "https://meet.google.com.evil.com/abc-defg-hij"],
    ["google_meet", "https://meet.google.com/"],
    ["zoom", "https://meet.google.com/abc-defg-hij"],
    ["zoom", "https://zoom.us.evil.com/j/123"],
    ["microsoft_teams", "https://zoom.us/j/123456"],
    ["microsoft_teams", "https://teams.microsoft.com/"],
  ]) {
    assert.throws(
      () => validateManualMeetingInput({ meetingPlatform: platform, meetingUrl: url }),
      (err) => err.code === "MEETING_URL_PLATFORM_MISMATCH"
    );
  }

  assert.throws(
    () =>
      validateManualMeetingInput({
        meetingPlatform: "skype",
        meetingUrl: "https://example.com/room",
      }),
    (err) => err.code === "INVALID_MEETING_PLATFORM"
  );
});

test("Host ownership, anti-spoofing, permission boundaries, and manual scheduling without Google OAuth", async () => {
  const nowMs = Date.now();

  // 1. Missing/invalid URL or platform rejected on POST /api/live-classes
  const missingUrlRes = await apiRequest(instA.institute, "/api/live-classes", {
    method: "POST",
    token: instA.tokens.teacherOne,
    body: {
      title: "Missing Link Class",
      meetingPlatform: "zoom",
      scheduledStartAt: new Date(nowMs + 5 * 60 * 1000).toISOString(),
      scheduledEndAt: new Date(nowMs + 65 * 60 * 1000).toISOString(),
      status: "Scheduled",
    },
  });
  assert.equal(missingUrlRes.status, 400);
  assert.equal(missingUrlRes.data.code, "MEETING_URL_REQUIRED");

  const mismatchRes = await apiRequest(instA.institute, "/api/live-classes", {
    method: "POST",
    token: instA.tokens.teacherOne,
    body: {
      title: "Mismatched Platform",
      meetingPlatform: "google_meet",
      meetingUrl: "https://zoom.us/j/123456789",
      scheduledStartAt: new Date(nowMs + 5 * 60 * 1000).toISOString(),
      scheduledEndAt: new Date(nowMs + 65 * 60 * 1000).toISOString(),
    },
  });
  assert.equal(mismatchRes.status, 400);
  assert.equal(mismatchRes.data.code, "MEETING_URL_PLATFORM_MISMATCH");

  // 2. Teacher with create permission creates Scheduled manual class WITHOUT Google OAuth or facultyId
  //    Spoofed createdBy, hostUserId, instituteId, meetingPlatformLabel must be ignored
  const createRes = await apiRequest(instA.institute, "/api/live-classes", {
    method: "POST",
    token: instA.tokens.teacherOne,
    body: {
      instituteId: String(instB.institute._id),
      createdBy: String(instA.adminUser._id),
      hostUserId: String(instA.teacherTwo._id),
      title: "Manual Zoom Algebra",
      description: "Live manual session",
      meetingPlatform: "zoom",
      meetingPlatformLabel: "Fake Spoofed Label",
      meetingUrl: "https://us02web.zoom.us/j/9988776655?pwd=SecretToken123",
      courseIds: [String(instA.course._id)],
      subject_id: String(instA.subject._id),
      batch_id: String(instA.batch._id),
      audience: {
        studentMode: "academic",
        facultyMode: "selected",
        facultyIds: [String(instA.facultyAttendee._id)],
      },
      scheduledStartAt: new Date(nowMs + 5 * 60 * 1000).toISOString(),
      scheduledEndAt: new Date(nowMs + 65 * 60 * 1000).toISOString(),
      status: "Scheduled",
    },
  });
  assert.equal(createRes.status, 201, JSON.stringify(createRes.data));
  assert.equal(googleApiCalls, 0);

  const created = createRes.data.data.liveClass;
  assert.equal(created.status, "Scheduled");
  assert.equal(created.meetingMode, "manual");
  assert.equal(created.meetingPlatform, "zoom");
  assert.equal(created.meetingPlatformLabel, "Zoom");
  assert.equal(created.host.id, String(instA.teacherOne._id));
  assert.equal(created.createdBy.id, String(instA.teacherOne._id));
  assert.equal(created.faculty, null);
  assert.deepEqual(created.conductorIds, []);
  assert.equal(created.viewerRole, "host");
  assert.ok(!JSON.stringify(createRes.data).includes("9988776655"));
  assert.ok(!JSON.stringify(createRes.data).includes("SecretToken123"));

  // Provisioning endpoint must be retired (404) and Google OAuth routes retired (404)
  const [provManualRes, oauthStatusRes] = await Promise.all([
    apiRequest(instA.institute, `/api/live-classes/${created.id}/provision-meeting`, {
      method: "POST",
      token: instA.tokens.admin,
    }),
    apiRequest(instA.institute, "/api/integrations/google-meet/status", {
      token: instA.tokens.admin,
    }),
  ]);
  assert.equal(provManualRes.status, 404);
  assert.equal(oauthStatusRes.status, 404);
  assert.equal(googleApiCalls, 0);

  // 3. Ordinary list/detail never expose meetingUrl
  const [listRes, detailRes] = await Promise.all([
    apiRequest(instA.institute, "/api/live-classes", { token: instA.tokens.teacherOne }),
    apiRequest(instA.institute, `/api/live-classes/${created.id}`, {
      token: instA.tokens.teacherOne,
    }),
  ]);
  assert.equal(listRes.status, 200);
  assert.equal(detailRes.status, 200);
  assert.ok(!JSON.stringify(listRes.data).includes("9988776655"));
  assert.ok(!JSON.stringify(detailRes.data).includes("9988776655"));

  // 4. Another teacher (teacherTwo, even with manage_own & conduct) CANNOT manage, view, or start teacherOne's class
  //    Even if teacherTwo submits their own IDs in the request body!
  const t2Edit = await apiRequest(instA.institute, `/api/live-classes/${created.id}`, {
    method: "PUT",
    token: instA.tokens.teacherTwo,
    body: {
      title: "Hijacked",
      createdBy: String(instA.teacherTwo._id),
      hostUserId: String(instA.teacherTwo._id),
      facultyId: String(instA.teacherTwo._id),
      conductorIds: [String(instA.teacherTwo._id)],
    },
  });
  assert.equal(t2Edit.status, 403);

  const t2Start = await apiRequest(
    instA.institute,
    `/api/live-classes/${created.id}/start`,
    {
      method: "POST",
      token: instA.tokens.teacherTwo,
      body: {
        createdBy: String(instA.teacherTwo._id),
        facultyId: String(instA.teacherTwo._id),
      },
    }
  );
  assert.equal(t2Start.status, 403);
  assert.ok(!JSON.stringify(t2Start.data).includes("9988776655"));

  // Even if Admin sets facultyId=teacherTwo on a manual class, facultyId is NOT proof of ownership/conduct
  const adminTagFaculty = await apiRequest(
    instA.institute,
    `/api/live-classes/${created.id}`,
    {
      method: "PUT",
      token: instA.tokens.admin,
      body: { facultyId: String(instA.teacherTwo._id) },
    }
  );
  assert.equal(adminTagFaculty.status, 200);
  assert.equal(adminTagFaculty.data.data.liveClass.host.id, String(instA.teacherOne._id));

  const t2ManageAfterFacultyTag = await apiRequest(
    instA.institute,
    `/api/live-classes/${created.id}`,
    {
      method: "PUT",
      token: instA.tokens.teacherTwo,
      body: { title: "FacultyId Bypass Attempt" },
    }
  );
  assert.equal(t2ManageAfterFacultyTag.status, 403);

  const t2StartAfterFacultyTag = await apiRequest(
    instA.institute,
    `/api/live-classes/${created.id}/start`,
    { method: "POST", token: instA.tokens.teacherTwo }
  );
  assert.equal(t2StartAfterFacultyTag.status, 403);

  // 5. Teacher with manage_own can edit/draft/schedule their own class, and partial updates preserve omitted fields
  const partialUpdateRes = await apiRequest(
    instA.institute,
    `/api/live-classes/${created.id}`,
    {
      method: "PUT",
      token: instA.tokens.teacherOne,
      body: { title: "Manual Zoom Algebra Updated" },
    }
  );
  assert.equal(partialUpdateRes.status, 200);
  assert.equal(partialUpdateRes.data.data.liveClass.title, "Manual Zoom Algebra Updated");
  assert.equal(partialUpdateRes.data.data.liveClass.description, "Live manual session");
  assert.equal(partialUpdateRes.data.data.liveClass.meetingPlatform, "zoom");

  // Explicitly clearing meetingUrl is rejected
  const clearUrlRes = await apiRequest(
    instA.institute,
    `/api/live-classes/${created.id}`,
    {
      method: "PUT",
      token: instA.tokens.teacherOne,
      body: { meetingUrl: "" },
    }
  );
  assert.equal(clearUrlRes.status, 400);
  assert.equal(clearUrlRes.data.code, "MEETING_URL_REQUIRED");

  // Changing only meetingPlatform without updating URL rejects domain mismatch
  const changePlatformMismatchRes = await apiRequest(
    instA.institute,
    `/api/live-classes/${created.id}`,
    {
      method: "PUT",
      token: instA.tokens.teacherOne,
      body: { meetingPlatform: "google_meet" },
    }
  );
  assert.equal(changePlatformMismatchRes.status, 400);
  assert.equal(changePlatformMismatchRes.data.code, "MEETING_URL_PLATFORM_MISMATCH");

  // 6. Teacher with create-only CANNOT manage own class; teacher with manage_own but NO conduct CANNOT start/end
  const createOnlyDraft = await apiRequest(instA.institute, "/api/live-classes", {
    method: "POST",
    token: instA.tokens.teacherCreateOnly,
    body: {
      title: "Create Only Manual Draft",
      meetingPlatform: "other",
      meetingUrl: "https://meet.jit.si/create-only-room",
      scheduledStartAt: new Date(nowMs + 180 * 60 * 1000).toISOString(),
      scheduledEndAt: new Date(nowMs + 240 * 60 * 1000).toISOString(),
      status: "Draft",
    },
  });
  assert.equal(createOnlyDraft.status, 201);
  const coId = createOnlyDraft.data.data.liveClass.id;

  assert.equal(
    (
      await apiRequest(instA.institute, `/api/live-classes/${coId}`, {
        method: "PUT",
        token: instA.tokens.teacherCreateOnly,
        body: { title: "Denied Self Edit" },
      })
    ).status,
    403
  );

  // Admin retains institute-wide management over teacherCreateOnly's class
  assert.equal(
    (
      await apiRequest(instA.institute, `/api/live-classes/${coId}/cancel`, {
        method: "PATCH",
        token: instA.tokens.admin,
        body: { cancellationReason: "Admin cancelled" },
      })
    ).status,
    200
  );

  const noConductScheduled = await apiRequest(instA.institute, "/api/live-classes", {
    method: "POST",
    token: instA.tokens.teacherManageOwnNoConduct,
    body: {
      title: "Manage Own Without Conduct",
      meetingPlatform: "microsoft_teams",
      meetingUrl: "https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc/0",
      scheduledStartAt: new Date(nowMs + 5 * 60 * 1000).toISOString(),
      scheduledEndAt: new Date(nowMs + 65 * 60 * 1000).toISOString(),
      status: "Draft",
    },
  });
  assert.equal(noConductScheduled.status, 201);
  const noCondId = noConductScheduled.data.data.liveClass.id;

  // Can schedule own Draft without Google OAuth
  const selfSched = await apiRequest(
    instA.institute,
    `/api/live-classes/${noCondId}/schedule`,
    { method: "PATCH", token: instA.tokens.teacherManageOwnNoConduct }
  );
  assert.equal(selfSched.status, 200);
  assert.equal(selfSched.data.data.liveClass.status, "Scheduled");
  assert.equal(googleApiCalls, 0);

  // Cannot start without live_classes.conduct
  const noCondStart = await apiRequest(
    instA.institute,
    `/api/live-classes/${noCondId}/start`,
    { method: "POST", token: instA.tokens.teacherManageOwnNoConduct }
  );
  assert.equal(noCondStart.status, 403);

  // Student cannot perform any management operation
  for (const reqSpec of [
    {
      path: "/api/live-classes",
      method: "POST",
      body: {
        title: "Stu",
        meetingPlatform: "other",
        meetingUrl: "https://example.com/room",
        scheduledStartAt: new Date(nowMs + 5 * 60 * 1000).toISOString(),
        scheduledEndAt: new Date(nowMs + 65 * 60 * 1000).toISOString(),
      },
    },
    { path: `/api/live-classes/${created.id}`, method: "PUT", body: { title: "Stu" } },
    { path: `/api/live-classes/${created.id}/schedule`, method: "PATCH" },
    { path: `/api/live-classes/${created.id}/draft`, method: "PATCH" },
    {
      path: `/api/live-classes/${created.id}/cancel`,
      method: "PATCH",
      body: { cancellationReason: "Stu" },
    },
    { path: `/api/live-classes/${created.id}/start`, method: "POST" },
    { path: `/api/live-classes/${created.id}/end`, method: "POST" },
  ]) {
    const res = await apiRequest(instA.institute, reqSpec.path, {
      method: reqSpec.method,
      token: instA.tokens.student,
      body: reqSpec.body,
    });
    assert.equal(res.status, 403);
  }

  // 7. Lifecycle: start, rejoin, staff join, student join, end
  const startRes = await apiRequest(
    instA.institute,
    `/api/live-classes/${created.id}/start`,
    { method: "POST", token: instA.tokens.teacherOne }
  );
  assert.equal(startRes.status, 200);
  assert.equal(startRes.data.data.liveClass.status, "Live");
  assert.equal(
    startRes.data.data.meetingSession.meetingUrl,
    "https://us02web.zoom.us/j/9988776655?pwd=SecretToken123"
  );
  assert.equal(
    startRes.data.data.meetingSession.meetingUri,
    "https://us02web.zoom.us/j/9988776655?pwd=SecretToken123"
  );
  assert.equal(startRes.data.data.meetingSession.meetingPlatform, "zoom");
  assert.equal(startRes.data.data.meetingSession.joinedAs, "host");

  // Faculty attendee join
  const facJoinRes = await apiRequest(
    instA.institute,
    `/api/live-classes/${created.id}/join`,
    { method: "POST", token: instA.tokens.facultyAttendee }
  );
  assert.equal(facJoinRes.status, 200);
  assert.equal(facJoinRes.data.data.meetingSession.joinedAs, "faculty_attendee");
  assert.equal(
    facJoinRes.data.data.meetingSession.meetingUrl,
    "https://us02web.zoom.us/j/9988776655?pwd=SecretToken123"
  );

  // Student list/detail never leak meetingUrl, student join returns it
  const stuList = await apiRequest(instA.institute, "/api/live-classes/student", {
    token: instA.tokens.student,
  });
  assert.equal(stuList.status, 200);
  assert.ok(!JSON.stringify(stuList.data).includes("9988776655"));
  const stuItem = stuList.data.data.liveClasses.find((c) => c.id === created.id);
  assert.equal(stuItem.canJoin, true);
  assert.equal(stuItem.meetingPlatform, "zoom");

  const stuJoin = await apiRequest(
    instA.institute,
    `/api/live-classes/student/${created.id}/join`,
    { method: "POST", token: instA.tokens.student }
  );
  assert.equal(stuJoin.status, 200);
  assert.equal(
    stuJoin.data.data.meetingSession.meetingUrl,
    "https://us02web.zoom.us/j/9988776655?pwd=SecretToken123"
  );

  // Dropped student denied without leaking URL
  const droppedJoin = await apiRequest(
    instA.institute,
    `/api/live-classes/student/${created.id}/join`,
    { method: "POST", token: instA.tokens.droppedStudent }
  );
  assert.equal(droppedJoin.status, 403);
  assert.ok(!JSON.stringify(droppedJoin.data).includes("9988776655"));

  // End preserves EMS status behavior & does not claim to terminate external meeting
  const endRes = await apiRequest(
    instA.institute,
    `/api/live-classes/${created.id}/end`,
    { method: "POST", token: instA.tokens.teacherOne }
  );
  assert.equal(endRes.status, 200);
  assert.equal(endRes.data.data.liveClass.status, "Completed");
  assert.ok(endRes.data.message.includes("does not terminate the external meeting"));
  assert.ok(!JSON.stringify(endRes.data).includes("9988776655"));

  // Invalid status transition Draft -> Completed via edit rejected
  const invalidTransition = await apiRequest(
    instA.institute,
    `/api/live-classes/${created.id}`,
    {
      method: "PUT",
      token: instA.tokens.admin,
      body: { status: "Live" },
    }
  );
  assert.equal(invalidTransition.status, 400);
});

test("Missing/invalid saved meetingUrl prevents start and join without marking class Live", async () => {
  const nowMs = Date.now();
  const brokenManual = await LiveClass.create({
    instituteId: instA.institute._id,
    title: "Broken Manual Class",
    meetingMode: "manual",
    meetingPlatform: "google_meet",
    meetingUrl: "https://meet.google.com/tmp-good-url",
    audience: { studentMode: "all", facultyMode: "none" },
    scheduledStartAt: new Date(nowMs + 5 * 60 * 1000),
    scheduledEndAt: new Date(nowMs + 65 * 60 * 1000),
    status: "Scheduled",
    createdBy: instA.teacherOne._id,
  });

  // Corrupt DB directly to simulate missing URL
  await LiveClass.collection.updateOne(
    { _id: brokenManual._id },
    { $unset: { meetingUrl: "" } }
  );

  const startRes = await apiRequest(
    instA.institute,
    `/api/live-classes/${brokenManual._id}/start`,
    { method: "POST", token: instA.tokens.teacherOne }
  );
  assert.equal(startRes.status, 409);
  assert.equal(startRes.data.code, "MEETING_URL_REQUIRED");

  const reloaded = await LiveClass.findById(brokenManual._id).lean();
  assert.equal(reloaded.status, "Scheduled");

  // Also test Live record with missing URL cannot be joined by student or staff
  await LiveClass.collection.updateOne(
    { _id: brokenManual._id },
    { $set: { status: "Live" } }
  );

  const stuJoinRes = await apiRequest(
    instA.institute,
    `/api/live-classes/student/${brokenManual._id}/join`,
    { method: "POST", token: instA.tokens.student }
  );
  assert.equal(stuJoinRes.status, 409);
  assert.equal(stuJoinRes.data.code, "MEETING_URL_REQUIRED");
});

test("All four manual platforms (Google Meet, Zoom, Microsoft Teams, Other) create, start, join, and isolate tenants", async () => {
  const nowMs = Date.now();
  const platforms = [
    { platform: "google_meet", url: "https://meet.google.com/all-plat-001", label: "Google Meet" },
    { platform: "zoom", url: "https://zoom.us/j/777888999", label: "Zoom" },
    { platform: "microsoft_teams", url: "https://teams.microsoft.com/l/meetup-join/19%3aplat/0", label: "Microsoft Teams" },
    { platform: "other", url: "https://live.example.org/classroom-1", label: "Other" },
  ];

  for (let i = 0; i < platforms.length; i += 1) {
    const spec = platforms[i];
    const startAt = new Date(nowMs + (i + 1) * 2 * 60 * 1000).toISOString();
    const endAt = new Date(nowMs + (i + 1) * 2 * 60 * 1000 + 45 * 60 * 1000).toISOString();
    const createRes = await apiRequest(instA.institute, "/api/live-classes", {
      method: "POST",
      token: instA.tokens.admin,
      body: {
        title: `Platform ${spec.label}`,
        meetingPlatform: spec.platform,
        meetingUrl: spec.url,
        scheduledStartAt: startAt,
        scheduledEndAt: endAt,
        status: "Scheduled",
      },
    });
    assert.equal(createRes.status, 201, JSON.stringify(createRes.data));
    const lc = createRes.data.data.liveClass;
    assert.equal(lc.meetingMode, "manual");
    assert.equal(lc.meetingPlatform, spec.platform);
    assert.equal(lc.meetingPlatformLabel, spec.label);
    assert.equal(lc.provider, undefined);
    assert.equal(lc.meetingProvisioning, undefined);

    const startRes = await apiRequest(instA.institute, `/api/live-classes/${lc.id}/start`, {
      method: "POST",
      token: instA.tokens.admin,
    });
    assert.equal(startRes.status, 200);
    assert.equal(startRes.data.data.meetingSession.meetingUrl, spec.url);
    assert.equal(startRes.data.data.meetingSession.meetingPlatform, spec.platform);

    const endRes = await apiRequest(instA.institute, `/api/live-classes/${lc.id}/end`, {
      method: "POST",
      token: instA.tokens.admin,
    });
    assert.equal(endRes.status, 200);

    const crossDetail = await apiRequest(instB.institute, `/api/live-classes/${lc.id}`, {
      token: instB.tokens.admin,
    });
    assert.equal(crossDetail.status, 404);
  }

  const crossRefCreate = await apiRequest(instA.institute, "/api/live-classes", {
    method: "POST",
    token: instA.tokens.admin,
    body: {
      title: "Cross Ref Manual",
      meetingPlatform: "other",
      meetingUrl: "https://example.com/room",
      audience: {
        studentMode: "all",
        facultyMode: "selected",
        facultyIds: [String(instB.teacherOne._id)],
      },
      scheduledStartAt: new Date(nowMs + 300 * 60 * 1000).toISOString(),
      scheduledEndAt: new Date(nowMs + 360 * 60 * 1000).toISOString(),
    },
  });
  assert.equal(crossRefCreate.status, 404);
});

test("Manual host schedule conflict detection covers creator regardless of assigned faculty while preserving faculty, batch, and tenant isolation", async () => {
  const slotStart = "2027-06-15T09:00:00.000Z";
  const slotEnd = "2027-06-15T10:00:00.000Z";
  const overlapStart = "2027-06-15T09:30:00.000Z";
  const overlapEnd = "2027-06-15T10:30:00.000Z";

  // 1. Same creator, overlapping manual classes, no assigned faculty -> conflict rejected
  const t1Anchor = await apiRequest(instA.institute, "/api/live-classes", {
    method: "POST",
    token: instA.tokens.teacherOne,
    body: {
      title: "Teacher One Host Anchor",
      meetingPlatform: "zoom",
      meetingUrl: "https://zoom.us/j/11112222",
      scheduledStartAt: slotStart,
      scheduledEndAt: slotEnd,
      status: "Scheduled",
    },
  });
  assert.equal(t1Anchor.status, 201);

  const t1OverlapNoFaculty = await apiRequest(instA.institute, "/api/live-classes", {
    method: "POST",
    token: instA.tokens.teacherOne,
    body: {
      title: "Teacher One Overlapping No Faculty",
      meetingPlatform: "zoom",
      meetingUrl: "https://zoom.us/j/11113333",
      scheduledStartAt: overlapStart,
      scheduledEndAt: overlapEnd,
      status: "Scheduled",
    },
  });
  assert.equal(t1OverlapNoFaculty.status, 409);
  assert.equal(t1OverlapNoFaculty.data.code, "SCHEDULE_CONFLICT");

  // 2. Same creator, overlapping manual classes, WITH different assigned faculty -> conflict still rejected!
  const mgrAnchor = await apiRequest(instA.institute, "/api/live-classes", {
    method: "POST",
    token: instA.tokens.instituteManager,
    body: {
      title: "Manager Host Anchor With Faculty",
      meetingPlatform: "google_meet",
      meetingUrl: "https://meet.google.com/mgr-host-001",
      facultyId: String(instA.teacherTwo._id),
      scheduledStartAt: "2027-06-16T09:00:00.000Z",
      scheduledEndAt: "2027-06-16T10:00:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(mgrAnchor.status, 201);

  const mgrOverlapOtherFaculty = await apiRequest(instA.institute, "/api/live-classes", {
    method: "POST",
    token: instA.tokens.instituteManager,
    body: {
      title: "Manager Overlapping With Different Faculty",
      meetingPlatform: "google_meet",
      meetingUrl: "https://meet.google.com/mgr-host-002",
      facultyId: String(instA.facultyAttendee._id),
      scheduledStartAt: "2027-06-16T09:30:00.000Z",
      scheduledEndAt: "2027-06-16T10:30:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(mgrOverlapOtherFaculty.status, 409);
  assert.equal(mgrOverlapOtherFaculty.data.code, "SCHEDULE_CONFLICT");
  assert.ok(mgrOverlapOtherFaculty.data.message.includes("host"));

  // Also check when scheduling a Draft created by the same creator with assigned faculty
  const mgrDraft = await apiRequest(instA.institute, "/api/live-classes", {
    method: "POST",
    token: instA.tokens.instituteManager,
    body: {
      title: "Manager Draft Overlap",
      meetingPlatform: "google_meet",
      meetingUrl: "https://meet.google.com/mgr-host-003",
      facultyId: String(instA.facultyAttendee._id),
      scheduledStartAt: "2027-06-16T09:15:00.000Z",
      scheduledEndAt: "2027-06-16T09:45:00.000Z",
      status: "Draft",
    },
  });
  assert.equal(mgrDraft.status, 201);
  const mgrDraftSched = await apiRequest(
    instA.institute,
    `/api/live-classes/${mgrDraft.data.data.liveClass.id}/schedule`,
    { method: "PATCH", token: instA.tokens.instituteManager }
  );
  assert.equal(mgrDraftSched.status, 409);
  assert.equal(mgrDraftSched.data.code, "SCHEDULE_CONFLICT");

  // 3. Different creators, no shared faculty/batch -> no false host conflict
  const t2SameSlot = await apiRequest(instA.institute, "/api/live-classes", {
    method: "POST",
    token: instA.tokens.teacherTwo,
    body: {
      title: "Teacher Two Same Slot Independent",
      meetingPlatform: "other",
      meetingUrl: "https://example.com/t2-room",
      scheduledStartAt: slotStart,
      scheduledEndAt: slotEnd,
      status: "Scheduled",
    },
  });
  assert.equal(t2SameSlot.status, 201);

  // 4. Shared assigned faculty (different creators: Admin creates overlapping with mgrAnchor's teacherTwo) -> conflict rejected
  const sharedFacultyConflict = await apiRequest(instA.institute, "/api/live-classes", {
    method: "POST",
    token: instA.tokens.admin,
    body: {
      title: "Admin Shared Faculty Overlap",
      meetingPlatform: "zoom",
      meetingUrl: "https://zoom.us/j/44445555",
      facultyId: String(instA.teacherTwo._id),
      scheduledStartAt: "2027-06-16T09:30:00.000Z",
      scheduledEndAt: "2027-06-16T10:30:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(sharedFacultyConflict.status, 409);
  assert.equal(sharedFacultyConflict.data.code, "SCHEDULE_CONFLICT");

  // 5. Shared batch (different creators, no shared faculty) -> conflict rejected
  const batchAnchor = await apiRequest(instA.institute, "/api/live-classes", {
    method: "POST",
    token: instA.tokens.teacherOne,
    body: {
      title: "Batch Anchor",
      meetingPlatform: "zoom",
      meetingUrl: "https://zoom.us/j/66667777",
      batch_id: String(instA.batch._id),
      scheduledStartAt: "2027-06-17T09:00:00.000Z",
      scheduledEndAt: "2027-06-17T10:00:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(batchAnchor.status, 201);

  const sharedBatchConflict = await apiRequest(instA.institute, "/api/live-classes", {
    method: "POST",
    token: instA.tokens.teacherTwo,
    body: {
      title: "Shared Batch Overlap",
      meetingPlatform: "zoom",
      meetingUrl: "https://zoom.us/j/66668888",
      batch_id: String(instA.batch._id),
      scheduledStartAt: "2027-06-17T09:30:00.000Z",
      scheduledEndAt: "2027-06-17T10:30:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(sharedBatchConflict.status, 409);
  assert.equal(sharedBatchConflict.data.code, "SCHEDULE_CONFLICT");

  // 6. Different institutes -> no cross-institute conflict
  const instBSameSlot = await apiRequest(instB.institute, "/api/live-classes", {
    method: "POST",
    token: instB.tokens.teacherOne,
    body: {
      title: "Institute B Same Window",
      meetingPlatform: "zoom",
      meetingUrl: "https://zoom.us/j/99990000",
      batch_id: String(instB.batch._id),
      scheduledStartAt: slotStart,
      scheduledEndAt: slotEnd,
      status: "Scheduled",
    },
  });
  assert.equal(instBSameSlot.status, 201);
});
