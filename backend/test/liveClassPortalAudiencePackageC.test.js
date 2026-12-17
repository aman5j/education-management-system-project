import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_live_classes_pkg_c_test_${runId}`;
const mongodbUri =
  process.env.EMS_LIVE_CLASSES_PKGC_TEST_URI ||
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
    /^ems_live_classes_pkg_c_test_[a-z0-9_]+$/i.test(dbName),
    "Tests require a dedicated ems_live_classes_pkg_c_test_* database."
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
let LiveClassAttendance;
let GoogleMeetIntegration;
let encryptToken;
let PERMISSIONS;

let bundleA;
let bundleB;

const FORBIDDEN_SECRET_PATTERNS = [
  "meet.google.com",
  "spaces/",
  "gm_req_",
  "meetingUri",
  "spaceName",
  "meetingCode",
  "1//refresh",
];

const assertNoSecretsExposed = (payload, context) => {
  const serialized = JSON.stringify(payload);
  for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
    assert.equal(
      serialized.includes(pattern),
      false,
      `${context} must not leak "${pattern}"`
    );
  }
};

const request = async (
  institute,
  route,
  { token, method = "GET", body, headers = {}, origin = true } = {}
) => {
  const requestHeaders = { ...headers };
  if (origin) requestHeaders.origin = `http://${institute.domain}`;
  if (token) requestHeaders.authorization = `Bearer ${token}`;

  let payload;
  if (body !== undefined) {
    requestHeaders["content-type"] = "application/json";
    payload = JSON.stringify(body);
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
  const res = await request(institute, "/api/auth/login", {
    method: "POST",
    body: { email, password, role },
  });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  return res.data.data.accessToken;
};

const createStudentWithLogin = async ({
  instituteId,
  key,
  firstName,
  surname = "Tester",
  rollNo,
  password,
  studentStatus = "active",
  userStatus = "active",
  mobileSeed = "9300",
}) => {
  const studentRecord = await Student.create({
    instituteId,
    rollNo: rollNo || `PKGC-${key}-${runId}`,
    firstName,
    surname,
    mobile: `${mobileSeed}${String(Math.floor(100000 + Math.random() * 899999))}`.slice(
      0,
      10
    ),
    email: `pkgc-stu-${key}-${runId}@test.invalid`,
    status: studentStatus,
  });

  const user = await User.create({
    instituteId,
    name: `${firstName} ${surname}`.trim(),
    email: `pkgc-stu-login-${key}-${runId}@test.invalid`,
    password,
    role: "student",
    studentRecord: studentRecord._id,
    status: userStatus,
  });

  return { studentRecord, user };
};

const buildInstituteBundle = async (key) => {
  const institute = await Institute.create({
    name: `Pkg C Institute ${key} ${runId}`,
    slug: `lc-pkgc-${key}-${domainRunId}`,
    contactEmail: `lc-pkgc-${key}-${runId}@test.invalid`,
    databaseName: `lc-pkgc-db-${key}-${runId}`,
    domain: `lc-pkgc-${key}-${domainRunId}.test.invalid`,
    status: "active",
    provisioningStatus: "ready",
  });
  const instituteId = institute._id;
  const password = "StrongTestPassword!234";

  const [
    roleConduct,
    roleJoinOnly,
    roleCreateOnly,
    roleViewOnly,
    roleManage,
    roleInactive,
  ] = await Promise.all([
    Role.create({
      instituteId,
      name: `pkgc_conduct_${key}_${runId}`.toLowerCase(),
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
      name: `pkgc_join_${key}_${runId}`.toLowerCase(),
      label: "Attendee Staff",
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
      name: `pkgc_create_${key}_${runId}`.toLowerCase(),
      label: "Creator Only",
      roleType: "staff",
      isSystem: false,
      isActive: true,
      permissions: [PERMISSIONS.LIVE_CLASSES_CREATE],
    }),
    Role.create({
      instituteId,
      name: `pkgc_view_${key}_${runId}`.toLowerCase(),
      label: "Viewer Only",
      roleType: "staff",
      isSystem: false,
      isActive: true,
      permissions: [PERMISSIONS.LIVE_CLASSES_VIEW],
    }),
    Role.create({
      instituteId,
      name: `pkgc_manage_${key}_${runId}`.toLowerCase(),
      label: "Class Manager",
      roleType: "staff",
      isSystem: false,
      isActive: true,
      permissions: [
        PERMISSIONS.LIVE_CLASSES_VIEW,
        PERMISSIONS.LIVE_CLASSES_CREATE,
        PERMISSIONS.LIVE_CLASSES_MANAGE,
      ],
    }),
    Role.create({
      instituteId,
      name: `pkgc_inactive_${key}_${runId}`.toLowerCase(),
      label: "Inactive Role",
      roleType: "staff",
      isSystem: false,
      isActive: false,
      permissions: [PERMISSIONS.LIVE_CLASSES_JOIN],
    }),
  ]);

  const [
    adminUser,
    primaryConductor,
    secondaryConductor,
    attendeeInvited,
    attendeeOther,
    createOnlyStaff,
    viewOnlyStaff,
    manageStaff,
    inactiveRoleStaff,
    suspendedStaff,
  ] = await Promise.all([
    User.create({
      instituteId,
      name: `Admin ${key}`,
      email: `pkgc-admin-${key}-${runId}@test.invalid`,
      password,
      role: "admin",
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Primary Cond ${key}`,
      email: `pkgc-pcond-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleConduct._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Secondary Cond ${key}`,
      email: `pkgc-scond-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleConduct._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Attendee Invited ${key}`,
      email: `pkgc-atti-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleJoinOnly._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Attendee Other ${key}`,
      email: `pkgc-atto-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleJoinOnly._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `CreateOnly ${key}`,
      email: `pkgc-create-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleCreateOnly._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `ViewOnly ${key}`,
      email: `pkgc-view-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleViewOnly._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Manager Staff ${key}`,
      email: `pkgc-mgr-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleManage._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `InactiveRole Staff ${key}`,
      email: `pkgc-inar-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleInactive._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Suspended Staff ${key}`,
      email: `pkgc-susp-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleJoinOnly._id,
      status: "suspended",
    }),
  ]);

  const subject1 = await Subject.create({
    instituteId,
    subjectName: `Physics ${key}`,
    subjectCode: `PHY${key.toUpperCase()}${runId.slice(-4)}`,
    status: "Active",
  });

  const [course1, course2, course3] = await Promise.all([
    Course.create({
      instituteId,
      courseTitle: `Course Alpha ${key}`,
      courseType: "Online",
      subjects: [subject1._id],
      mrp: 5000,
      price: 4500,
      status: "Published",
    }),
    Course.create({
      instituteId,
      courseTitle: `Course Beta ${key}`,
      courseType: "Online",
      subjects: [subject1._id],
      mrp: 6000,
      price: 5500,
      status: "Published",
    }),
    Course.create({
      instituteId,
      courseTitle: `Course Gamma ${key}`,
      courseType: "Online",
      subjects: [],
      mrp: 4000,
      price: 3500,
      status: "Published",
    }),
  ]);

  const [batch1, batch1b, batch2, batch3] = await Promise.all([
    Batch.create({
      instituteId,
      course_id: course1._id,
      batch_name: `Batch 1A ${key}`,
      max_seats: 30,
      available_seats: 25,
      status: "Ongoing",
    }),
    Batch.create({
      instituteId,
      course_id: course1._id,
      batch_name: `Batch 1B ${key}`,
      max_seats: 30,
      available_seats: 25,
      status: "Ongoing",
    }),
    Batch.create({
      instituteId,
      course_id: course2._id,
      batch_name: `Batch 2A ${key}`,
      max_seats: 30,
      available_seats: 25,
      status: "Ongoing",
    }),
    Batch.create({
      instituteId,
      course_id: course3._id,
      batch_name: `Batch 3A ${key}`,
      max_seats: 30,
      available_seats: 25,
      status: "Ongoing",
    }),
  ]);

  // Students:
  // 1. stuC1B1: active student with Active admission (course1, batch1)
  // 2. stuC1B1b: active student with Active admission (course1, batch1b) + Active admission (course2, batch2)
  //    (tests unrelated admission combinations when class targets course1 + batch1)
  // 3. stuC3: active student with Active admission (course3, batch3)
  // 4. stuDropped: active student with ONLY Dropped admission (course1, batch1)
  // 5. stuInactive: inactive student with Active admission row (status: "inactive" on Student)
  const [stuC1B1, stuC1B1b, stuC3, stuDropped, stuInactive] =
    await Promise.all([
      createStudentWithLogin({
        instituteId,
        key: `${key}-c1b1`,
        firstName: "Aarav",
        surname: `Alpha${key.toUpperCase()}`,
        rollNo: `C1B1-${key.toUpperCase()}`,
        password,
      }),
      createStudentWithLogin({
        instituteId,
        key: `${key}-c1b1b`,
        firstName: "Bhavna",
        surname: `Split${key.toUpperCase()}`,
        rollNo: `SPLIT-${key.toUpperCase()}`,
        password,
      }),
      createStudentWithLogin({
        instituteId,
        key: `${key}-c3`,
        firstName: "Chirag",
        surname: `Gamma${key.toUpperCase()}`,
        rollNo: `GAMMA-${key.toUpperCase()}`,
        password,
      }),
      createStudentWithLogin({
        instituteId,
        key: `${key}-drop`,
        firstName: "Deepak",
        surname: `Dropped${key.toUpperCase()}`,
        rollNo: `DROP-${key.toUpperCase()}`,
        password,
      }),
      createStudentWithLogin({
        instituteId,
        key: `${key}-inact`,
        firstName: "Esha",
        surname: `Inactive${key.toUpperCase()}`,
        rollNo: `INACT-${key.toUpperCase()}`,
        password,
        studentStatus: "inactive",
      }),
    ]);

  await Promise.all([
    StudentAdmission.create({
      instituteId,
      student_id: stuC1B1.studentRecord._id,
      course_id: course1._id,
      batch_id: batch1._id,
      course_fee: 4500,
      final_amount: 4500,
      admission_date: new Date("2026-01-10T00:00:00.000Z"),
      status: "Active",
    }),
    StudentAdmission.create({
      instituteId,
      student_id: stuC1B1b.studentRecord._id,
      course_id: course1._id,
      batch_id: batch1b._id,
      course_fee: 4500,
      final_amount: 4500,
      admission_date: new Date("2026-01-10T00:00:00.000Z"),
      status: "Active",
    }),
    StudentAdmission.create({
      instituteId,
      student_id: stuC1B1b.studentRecord._id,
      course_id: course2._id,
      batch_id: batch2._id,
      course_fee: 5500,
      final_amount: 5500,
      admission_date: new Date("2026-01-11T00:00:00.000Z"),
      status: "Active",
    }),
    StudentAdmission.create({
      instituteId,
      student_id: stuC3.studentRecord._id,
      course_id: course3._id,
      batch_id: batch3._id,
      course_fee: 3500,
      final_amount: 3500,
      admission_date: new Date("2026-01-12T00:00:00.000Z"),
      status: "Active",
    }),
    StudentAdmission.create({
      instituteId,
      student_id: stuDropped.studentRecord._id,
      course_id: course1._id,
      batch_id: batch1._id,
      course_fee: 4500,
      final_amount: 4500,
      admission_date: new Date("2026-01-13T00:00:00.000Z"),
      status: "Dropped",
    }),
    StudentAdmission.create({
      instituteId,
      student_id: stuInactive.studentRecord._id,
      course_id: course1._id,
      batch_id: batch1._id,
      course_fee: 4500,
      final_amount: 4500,
      admission_date: new Date("2026-01-14T00:00:00.000Z"),
      status: "Active",
    }),
  ]);

  const tokens = {
    admin: await login(institute, adminUser.email, password, "admin"),
    primaryConductor: await login(institute, primaryConductor.email, password, "staff"),
    secondaryConductor: await login(institute, secondaryConductor.email, password, "staff"),
    attendeeInvited: await login(institute, attendeeInvited.email, password, "staff"),
    attendeeOther: await login(institute, attendeeOther.email, password, "staff"),
    createOnlyStaff: await login(institute, createOnlyStaff.email, password, "staff"),
    viewOnlyStaff: await login(institute, viewOnlyStaff.email, password, "staff"),
    manageStaff: await login(institute, manageStaff.email, password, "staff"),
    stuC1B1: await login(institute, stuC1B1.user.email, password, "student"),
    stuC1B1b: await login(institute, stuC1B1b.user.email, password, "student"),
    stuC3: await login(institute, stuC3.user.email, password, "student"),
    stuDropped: await login(institute, stuDropped.user.email, password, "student"),
  };

  const encrypted = encryptToken(`1//refresh-pkgc-${key}`, { instituteId });
  await GoogleMeetIntegration.create({
    instituteId,
    status: "connected",
    connectedGoogleEmail: `host-pkgc-${key}@test.invalid`,
    connectedGoogleSub: `sub-pkgc-${key}`,
    grantedScopes: ["https://www.googleapis.com/auth/meetings.space.created"],
    ...encrypted,
    connectedBy: adminUser._id,
    connectedAt: new Date(),
  });

  return {
    institute,
    adminUser,
    primaryConductor,
    secondaryConductor,
    attendeeInvited,
    attendeeOther,
    createOnlyStaff,
    viewOnlyStaff,
    manageStaff,
    inactiveRoleStaff,
    suspendedStaff,
    stuC1B1,
    stuC1B1b,
    stuC3,
    stuDropped,
    stuInactive,
    subject1,
    course1,
    course2,
    course3,
    batch1,
    batch1b,
    batch2,
    batch3,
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
          return JSON.stringify({ access_token: "ya29.pkgc-test-token" });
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
            name: `spaces/pkgcSpace${spaceSeq}`,
            meetingUri: `https://meet.google.com/pkg-c000-00${spaceSeq}`,
            meetingCode: `pkg-c000-00${spaceSeq}`,
            config: { accessType: "TRUSTED" },
          });
        },
      };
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
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;

  bundleA = await buildInstituteBundle("a");
  bundleB = await buildInstituteBundle("b");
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

const makeLiveMeetDoc = async (instituteId, createdBy, fields) => {
  spaceSeq += 1;
  return LiveClass.create({
    instituteId,
    title: fields.title,
    description: fields.description || "Package C test class",
    course_id: fields.course_id ?? null,
    courseIds: fields.courseIds ?? [],
    subject_id: fields.subject_id ?? null,
    batch_id: fields.batch_id ?? null,
    facultyId: fields.facultyId,
    conductorIds: fields.conductorIds ?? [fields.facultyId],
    ...(fields.audience !== undefined ? { audience: fields.audience } : {}),
    scheduledStartAt:
      fields.scheduledStartAt || new Date(Date.now() - 5 * 60 * 1000),
    scheduledEndAt:
      fields.scheduledEndAt || new Date(Date.now() + 55 * 60 * 1000),
    actualStartedAt:
      fields.status === "Live" || fields.status === "Completed"
        ? new Date(Date.now() - 4 * 60 * 1000)
        : null,
    actualEndedAt:
      fields.status === "Completed" ? new Date(Date.now() - 60 * 1000) : null,
    status: fields.status || "Live",
    provider: fields.provider || "google_meet",
    googleMeet:
      (fields.provider || "google_meet") === "google_meet"
        ? {
            spaceName: `spaces/pkgcPreset${spaceSeq}`,
            meetingUri: `https://meet.google.com/pkg-c111-00${spaceSeq}`,
            meetingCode: `pkg-c111-00${spaceSeq}`,
            accessType: "TRUSTED",
            provisioningStatus: "ready",
            provisionedAt: new Date(),
          }
        : undefined,
    createdBy,
    updatedBy: createdBy,
  });
};

test("Student audience matrix: all, selected, academic (multi-course / batch / exact match), legacy, invalid mode, inactive admission, cross-institute, and secret protection", async () => {
  const { institute: instA, adminUser, primaryConductor, secondaryConductor } = bundleA;

  // Seed diverse classes in Institute A:
  const [
    clsAllLive,
    clsSelectedLive,
    clsMultiCourseScheduled,
    clsBatchOnlyLive,
    clsExactAcademicLive,
    clsLegacyCompleted,
    clsInvalidModeLive,
    clsDraftHidden,
    clsJitsiLive,
    clsInstituteB,
  ] = await Promise.all([
    makeLiveMeetDoc(instA._id, adminUser._id, {
      title: "PkgC All Students Live",
      facultyId: primaryConductor._id,
      status: "Live",
      audience: {
        studentMode: "all",
        studentIds: [],
        facultyMode: "none",
        facultyIds: [],
      },
    }),
    makeLiveMeetDoc(instA._id, adminUser._id, {
      title: "PkgC Selected Student Only Live",
      facultyId: primaryConductor._id,
      status: "Live",
      audience: {
        studentMode: "selected",
        studentIds: [bundleA.stuC1B1.studentRecord._id],
        facultyMode: "none",
        facultyIds: [],
      },
    }),
    makeLiveMeetDoc(instA._id, adminUser._id, {
      title: "PkgC MultiCourse C1+C2 Scheduled",
      course_id: bundleA.course1._id,
      courseIds: [bundleA.course1._id, bundleA.course2._id],
      subject_id: bundleA.subject1._id,
      facultyId: primaryConductor._id,
      conductorIds: [primaryConductor._id, secondaryConductor._id],
      scheduledStartAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
      scheduledEndAt: new Date(Date.now() + 3 * 60 * 60 * 1000),
      status: "Scheduled",
      audience: {
        studentMode: "academic",
        studentIds: [],
        facultyMode: "none",
        facultyIds: [],
      },
    }),
    makeLiveMeetDoc(instA._id, adminUser._id, {
      title: "PkgC Batch1 Only Live",
      batch_id: bundleA.batch1._id,
      facultyId: primaryConductor._id,
      status: "Live",
      audience: {
        studentMode: "academic",
        studentIds: [],
        facultyMode: "none",
        facultyIds: [],
      },
    }),
    makeLiveMeetDoc(instA._id, adminUser._id, {
      title: "PkgC Exact C1+Batch1 Live",
      course_id: bundleA.course1._id,
      courseIds: [bundleA.course1._id],
      batch_id: bundleA.batch1._id,
      facultyId: primaryConductor._id,
      status: "Live",
      audience: {
        studentMode: "academic",
        studentIds: [],
        facultyMode: "none",
        facultyIds: [],
      },
    }),
    makeLiveMeetDoc(instA._id, adminUser._id, {
      title: "PkgC Legacy C1+Batch1 Completed",
      course_id: bundleA.course1._id,
      batch_id: bundleA.batch1._id,
      facultyId: primaryConductor._id,
      status: "Completed",
      // No audience property -> legacy
    }),
    makeLiveMeetDoc(instA._id, adminUser._id, {
      title: "PkgC Invalid Mode Live",
      facultyId: primaryConductor._id,
      status: "Live",
      audience: {
        studentMode: "all",
        studentIds: [],
        facultyMode: "none",
        facultyIds: [],
      },
    }),
    makeLiveMeetDoc(instA._id, adminUser._id, {
      title: "PkgC Draft All Students Hidden",
      facultyId: primaryConductor._id,
      status: "Draft",
      audience: {
        studentMode: "all",
        studentIds: [],
        facultyMode: "none",
        facultyIds: [],
      },
    }),
    LiveClass.create({
      instituteId: instA._id,
      title: "PkgC Legacy Jitsi All Live",
      facultyId: primaryConductor._id,
      conductorIds: [primaryConductor._id],
      audience: {
        studentMode: "all",
        studentIds: [],
        facultyMode: "none",
        facultyIds: [],
      },
      scheduledStartAt: new Date(Date.now() - 5 * 60 * 1000),
      scheduledEndAt: new Date(Date.now() + 50 * 60 * 1000),
      status: "Live",
      provider: "jitsi",
      providerRoomId: `legacy-jitsi-pkgc-${runId}`,
      createdBy: adminUser._id,
      updatedBy: adminUser._id,
    }),
    makeLiveMeetDoc(bundleB.institute._id, bundleB.adminUser._id, {
      title: "PkgC Institute B All Live",
      facultyId: bundleB.primaryConductor._id,
      status: "Live",
      audience: {
        studentMode: "all",
        studentIds: [],
        facultyMode: "none",
        facultyIds: [],
      },
    }),
  ]);

  // Simulate corrupted/invalid audience.studentMode directly in MongoDB bypassing Mongoose enum
  await LiveClass.collection.updateOne(
    { _id: clsInvalidModeLive._id },
    { $set: { "audience.studentMode": "corrupted_mode" } }
  );

  // 1. stuC1B1 should see:
  //    clsAllLive (Live, canJoin:true)
  //    clsSelectedLive (Live, canJoin:true)
  //    clsMultiCourseScheduled (Scheduled, canJoin:false)
  //    clsBatchOnlyLive (Live, canJoin:true)
  //    clsExactAcademicLive (Live, canJoin:true)
  //    clsLegacyCompleted (Completed, canJoin:false)
  //    clsJitsiLive (Live, canJoin:false)
  //    Total = 7 (live: 5, upcoming: 1, completed: 1)
  const [listC1B1, summaryC1B1] = await Promise.all([
    request(instA, "/api/live-classes/student?limit=50", {
      token: bundleA.tokens.stuC1B1,
    }),
    request(instA, "/api/live-classes/student/summary", {
      token: bundleA.tokens.stuC1B1,
    }),
  ]);
  assert.equal(listC1B1.status, 200, JSON.stringify(listC1B1.data));
  assert.equal(summaryC1B1.status, 200);
  assertNoSecretsExposed(listC1B1.data, "stuC1B1 list");
  assertNoSecretsExposed(summaryC1B1.data, "stuC1B1 summary");

  const titlesC1B1 = listC1B1.data.data.liveClasses.map((c) => c.title);
  assert.ok(titlesC1B1.includes(clsAllLive.title));
  assert.ok(titlesC1B1.includes(clsSelectedLive.title));
  assert.ok(titlesC1B1.includes(clsMultiCourseScheduled.title));
  assert.ok(titlesC1B1.includes(clsBatchOnlyLive.title));
  assert.ok(titlesC1B1.includes(clsExactAcademicLive.title));
  assert.ok(titlesC1B1.includes(clsLegacyCompleted.title));
  assert.ok(titlesC1B1.includes(clsJitsiLive.title));
  assert.equal(titlesC1B1.includes(clsInvalidModeLive.title), false);
  assert.equal(titlesC1B1.includes(clsDraftHidden.title), false);
  assert.equal(titlesC1B1.includes(clsInstituteB.title), false);

  assert.deepEqual(summaryC1B1.data.data.summary, {
    live: 5,
    upcoming: 1,
    completed: 1,
    total: 7,
  });
  assert.deepEqual(listC1B1.data.data.summary, summaryC1B1.data.data.summary);

  const multiCourseItem = listC1B1.data.data.liveClasses.find(
    (c) => c.id === String(clsMultiCourseScheduled._id)
  );
  assert.equal(multiCourseItem.courses.length, 2);
  assert.equal(multiCourseItem.conductors.length, 2);
  assert.equal(multiCourseItem.canJoin, false);

  const allLiveItem = listC1B1.data.data.liveClasses.find(
    (c) => c.id === String(clsAllLive._id)
  );
  assert.equal(allLiveItem.canJoin, true);

  const jitsiItem = listC1B1.data.data.liveClasses.find(
    (c) => c.id === String(clsJitsiLive._id)
  );
  assert.equal(jitsiItem.canJoin, false);

  // Selected student detail & join allowed
  const [selDetail, selJoin] = await Promise.all([
    request(instA, `/api/live-classes/student/${clsSelectedLive._id}`, {
      token: bundleA.tokens.stuC1B1,
    }),
    request(instA, `/api/live-classes/student/${clsSelectedLive._id}/join`, {
      method: "POST",
      token: bundleA.tokens.stuC1B1,
    }),
  ]);
  assert.equal(selDetail.status, 200);
  assertNoSecretsExposed(selDetail.data, "selected student detail");
  assert.equal(selJoin.status, 200);
  assert.ok(selJoin.data.data.meetingSession.meetingUri.startsWith("https://meet.google.com/"));

  // 2. stuC1B1b has (course1, batch1b) and (course2, batch2):
  //    Should see: clsAllLive, clsMultiCourseScheduled (matches C1 & C2), clsJitsiLive -> 3
  //    Should NOT see: clsSelectedLive, clsBatchOnlyLive (batch1), clsExactAcademicLive (C1+batch1), clsLegacyCompleted (C1+batch1)
  const [listC1B1b, summaryC1B1b] = await Promise.all([
    request(instA, "/api/live-classes/student?limit=50", {
      token: bundleA.tokens.stuC1B1b,
    }),
    request(instA, "/api/live-classes/student/summary", {
      token: bundleA.tokens.stuC1B1b,
    }),
  ]);
  assert.equal(listC1B1b.status, 200);
  const titlesC1B1b = listC1B1b.data.data.liveClasses.map((c) => c.title);
  assert.deepEqual(titlesC1B1b.sort(), [
    clsAllLive.title,
    clsJitsiLive.title,
    clsMultiCourseScheduled.title,
  ].sort());
  assert.deepEqual(summaryC1B1b.data.data.summary, {
    live: 2,
    upcoming: 1,
    completed: 0,
    total: 3,
  });

  // Unselected student denied on detail & join without URI leak
  for (const deniedClassId of [
    clsSelectedLive._id,
    clsExactAcademicLive._id,
    clsBatchOnlyLive._id,
    clsInvalidModeLive._id,
  ]) {
    const [dRes, jRes] = await Promise.all([
      request(instA, `/api/live-classes/student/${deniedClassId}`, {
        token: bundleA.tokens.stuC1B1b,
      }),
      request(instA, `/api/live-classes/student/${deniedClassId}/join`, {
        method: "POST",
        token: bundleA.tokens.stuC1B1b,
      }),
    ]);
    assert.equal(dRes.status, 403);
    assert.equal(jRes.status, 403);
    assertNoSecretsExposed(dRes.data, "denied detail");
    assertNoSecretsExposed(jRes.data, "denied join");
  }

  // 3. stuC3 (unrelated course3): only sees clsAllLive and clsJitsiLive
  const listC3 = await request(instA, "/api/live-classes/student?limit=50", {
    token: bundleA.tokens.stuC3,
  });
  assert.equal(listC3.status, 200);
  assert.deepEqual(
    listC3.data.data.liveClasses.map((c) => c.title).sort(),
    [clsAllLive.title, clsJitsiLive.title].sort()
  );

  // 4. Dropped admission student is denied everywhere even on studentMode:"all"
  const [dropList, dropSum, dropDetail, dropJoin] = await Promise.all([
    request(instA, "/api/live-classes/student", { token: bundleA.tokens.stuDropped }),
    request(instA, "/api/live-classes/student/summary", { token: bundleA.tokens.stuDropped }),
    request(instA, `/api/live-classes/student/${clsAllLive._id}`, { token: bundleA.tokens.stuDropped }),
    request(instA, `/api/live-classes/student/${clsAllLive._id}/join`, {
      method: "POST",
      token: bundleA.tokens.stuDropped,
    }),
  ]);
  assert.equal(dropList.status, 403);
  assert.equal(dropSum.status, 403);
  assert.equal(dropDetail.status, 403);
  assert.equal(dropJoin.status, 403);
  assertNoSecretsExposed([dropList.data, dropDetail.data, dropJoin.data], "dropped");

  // 5. Cross-institute student cannot view/join Institute A classes
  const [crossList, crossDetail, crossJoin] = await Promise.all([
    request(bundleB.institute, "/api/live-classes/student?limit=50", {
      token: bundleB.tokens.stuC1B1,
    }),
    request(bundleB.institute, `/api/live-classes/student/${clsAllLive._id}`, {
      token: bundleB.tokens.stuC1B1,
    }),
    request(bundleB.institute, `/api/live-classes/student/${clsAllLive._id}/join`, {
      method: "POST",
      token: bundleB.tokens.stuC1B1,
    }),
  ]);
  assert.equal(crossList.status, 200);
  assert.equal(
    crossList.data.data.liveClasses.some((c) => c.id === String(clsAllLive._id)),
    false
  );
  assert.equal(crossDetail.status, 404);
  assert.equal(crossJoin.status, 404);
  assertNoSecretsExposed([crossDetail.data, crossJoin.data], "cross institute student");
});

test("Faculty audience & conductor matrix: primary, secondary conductor, facultyMode all/selected/none, role badges, and join-without-conduct", async () => {
  const { institute: instA, adminUser, primaryConductor, secondaryConductor, attendeeInvited } =
    bundleA;

  const [clsAllFaculty, clsSelectedFaculty, clsNoneFaculty, clsSecondaryConductor] =
    await Promise.all([
      makeLiveMeetDoc(instA._id, adminUser._id, {
        title: "PkgC Faculty All Live",
        facultyId: primaryConductor._id,
        status: "Live",
        audience: {
          studentMode: "all",
          studentIds: [],
          facultyMode: "all",
          facultyIds: [],
        },
      }),
      makeLiveMeetDoc(instA._id, adminUser._id, {
        title: "PkgC Faculty Selected Live",
        facultyId: primaryConductor._id,
        status: "Live",
        audience: {
          studentMode: "all",
          studentIds: [],
          facultyMode: "selected",
          facultyIds: [attendeeInvited._id],
        },
      }),
      makeLiveMeetDoc(instA._id, adminUser._id, {
        title: "PkgC Faculty None Live",
        facultyId: primaryConductor._id,
        status: "Live",
        audience: {
          studentMode: "all",
          studentIds: [],
          facultyMode: "none",
          facultyIds: [],
        },
      }),
      makeLiveMeetDoc(instA._id, adminUser._id, {
        title: "PkgC Secondary Conductor Only",
        facultyId: primaryConductor._id,
        conductorIds: [primaryConductor._id, secondaryConductor._id],
        status: "Live",
        audience: {
          studentMode: "all",
          studentIds: [],
          facultyMode: "none",
          facultyIds: [],
        },
      }),
    ]);

  // Invited attendee sees facultyMode:"all" and "selected", marked as faculty_attendee, without meetingUri in list
  const attInvitedList = await request(instA, "/api/live-classes?limit=50", {
    token: bundleA.tokens.attendeeInvited,
  });
  assert.equal(attInvitedList.status, 200);
  assertNoSecretsExposed(attInvitedList.data, "attendee invited list");

  const attInvitedItems = attInvitedList.data.data.liveClasses;
  const invAll = attInvitedItems.find((c) => c.id === String(clsAllFaculty._id));
  const invSel = attInvitedItems.find((c) => c.id === String(clsSelectedFaculty._id));
  const invNone = attInvitedItems.find((c) => c.id === String(clsNoneFaculty._id));
  assert.ok(invAll);
  assert.ok(invSel);
  assert.equal(invNone, undefined);
  assert.equal(invAll.viewerRole, "faculty_attendee");
  assert.equal(invAll.viewerCanJoin, true);
  assert.equal(invAll.viewerCanConduct, false);

  // Secondary conductor sees clsSecondaryConductor as conductor with conduct=true
  const secList = await request(instA, "/api/live-classes?limit=50", {
    token: bundleA.tokens.secondaryConductor,
  });
  assert.equal(secList.status, 200);
  const secItem = secList.data.data.liveClasses.find(
    (c) => c.id === String(clsSecondaryConductor._id)
  );
  assert.ok(secItem);
  assert.equal(secItem.viewerRole, "conductor");
  assert.equal(secItem.viewerCanConduct, true);
  assert.equal(secItem.viewerCanJoin, true);

  // Invited attendee can join clsSelectedFaculty, but CANNOT end it; uninvited attendee CANNOT join or see detail
  const [joinSelOk, endSelDenied, attOtherDetail, attOtherJoin] = await Promise.all([
    request(instA, `/api/live-classes/${clsSelectedFaculty._id}/join`, {
      method: "POST",
      token: bundleA.tokens.attendeeInvited,
    }),
    request(instA, `/api/live-classes/${clsSelectedFaculty._id}/end`, {
      method: "POST",
      token: bundleA.tokens.attendeeInvited,
    }),
    request(instA, `/api/live-classes/${clsSelectedFaculty._id}`, {
      token: bundleA.tokens.attendeeOther,
    }),
    request(instA, `/api/live-classes/${clsSelectedFaculty._id}/join`, {
      method: "POST",
      token: bundleA.tokens.attendeeOther,
    }),
  ]);
  assert.equal(joinSelOk.status, 200);
  assert.ok(joinSelOk.data.data.meetingSession.meetingUri.startsWith("https://meet.google.com/"));
  assert.equal(endSelDenied.status, 403);
  assert.equal(attOtherDetail.status, 403);
  assert.equal(attOtherJoin.status, 403);
  assertNoSecretsExposed([attOtherDetail.data, attOtherJoin.data], "uninvited faculty");

  // Cross-institute faculty denied
  const crossFacJoin = await request(
    bundleB.institute,
    `/api/live-classes/${clsAllFaculty._id}/join`,
    {
      method: "POST",
      token: bundleB.tokens.primaryConductor,
    }
  );
  assert.equal(crossFacJoin.status, 404);
  assertNoSecretsExposed(crossFacJoin.data, "cross institute faculty");
});

test("Options endpoints: student-options and faculty-audience-options enforce permissions, institute isolation, active status, minimal fields, and anti-enumeration", async () => {
  const { institute: instA, tokens } = bundleA;

  // 1. Create-only user (NO students.view) can search active admitted students without exposing inactive/dropped/cross-institute or sensitive fields
  const stuOptRes = await request(
    instA,
    `/api/live-classes/student-options?limit=20&instituteId=${bundleB.institute._id}`,
    { token: tokens.createOnlyStaff }
  );
  assert.equal(stuOptRes.status, 200, JSON.stringify(stuOptRes.data));
  const stuList = stuOptRes.data.data.students;
  const stuIds = stuList.map((s) => s.id);

  assert.ok(stuIds.includes(String(bundleA.stuC1B1.studentRecord._id)));
  assert.ok(stuIds.includes(String(bundleA.stuC1B1b.studentRecord._id)));
  assert.ok(stuIds.includes(String(bundleA.stuC3.studentRecord._id)));
  assert.equal(stuIds.includes(String(bundleA.stuDropped.studentRecord._id)), false);
  assert.equal(stuIds.includes(String(bundleA.stuInactive.studentRecord._id)), false);
  assert.equal(stuIds.includes(String(bundleB.stuC1B1.studentRecord._id)), false);

  for (const s of stuList) {
    assert.deepEqual(Object.keys(s).sort(), ["batches", "courses", "id", "name", "rollNo"]);
  }

  // Search filter + ids resolution
  const stuSearchRes = await request(
    instA,
    "/api/live-classes/student-options?search=Aarav",
    { token: tokens.manageStaff }
  );
  assert.equal(stuSearchRes.status, 200);
  assert.equal(stuSearchRes.data.data.students.length, 1);
  assert.equal(stuSearchRes.data.data.students[0].rollNo, "C1B1-A");

  // 2. Faculty audience options: admin/manage gets active institute users (excludes inactive role, suspended, and Inst B), with minimal fields (NO email)
  const facManageRes = await request(
    instA,
    `/api/live-classes/faculty-audience-options?limit=50&instituteId=${bundleB.institute._id}`,
    { token: tokens.manageStaff }
  );
  assert.equal(facManageRes.status, 200);
  assert.equal(facManageRes.data.data.canAssignOthers, true);
  const facIds = facManageRes.data.data.faculty.map((f) => f.id);
  assert.ok(facIds.includes(String(bundleA.adminUser._id)));
  assert.ok(facIds.includes(String(bundleA.primaryConductor._id)));
  assert.ok(facIds.includes(String(bundleA.attendeeInvited._id)));
  assert.equal(facIds.includes(String(bundleA.inactiveRoleStaff._id)), false);
  assert.equal(facIds.includes(String(bundleA.suspendedStaff._id)), false);
  assert.equal(facIds.includes(String(bundleB.adminUser._id)), false);

  for (const f of facManageRes.data.data.faculty) {
    assert.deepEqual(Object.keys(f).sort(), ["id", "name", "role", "roleLabel"]);
  }

  // 3. Create-only user CANNOT enumerate other staff via faculty-audience-options
  const facCreateOnlyRes = await request(
    instA,
    "/api/live-classes/faculty-audience-options?limit=50",
    { token: tokens.createOnlyStaff }
  );
  assert.equal(facCreateOnlyRes.status, 200);
  assert.equal(facCreateOnlyRes.data.data.canAssignOthers, false);
  assert.equal(facCreateOnlyRes.data.data.faculty.length, 1);
  assert.equal(
    facCreateOnlyRes.data.data.faculty[0].id,
    String(bundleA.createOnlyStaff._id)
  );

  // 4. Unauthorized users (view-only, join-only, student) get 403 on options endpoints
  for (const deniedToken of [
    tokens.viewOnlyStaff,
    tokens.attendeeInvited,
    tokens.stuC1B1,
  ]) {
    const [sRes, fRes] = await Promise.all([
      request(instA, "/api/live-classes/student-options", { token: deniedToken }),
      request(instA, "/api/live-classes/faculty-audience-options", { token: deniedToken }),
    ]);
    assert.equal(sRes.status, 403);
    assert.equal(fRes.status, 403);
  }
});
