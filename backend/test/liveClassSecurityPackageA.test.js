import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_live_classes_pkg_a_test_${runId}`;
const mongodbUri =
  process.env.EMS_LIVE_CLASSES_PKGA_TEST_URI ||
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
    /^ems_live_classes_pkg_a_test_[a-z0-9_]+$/i.test(dbName),
    "Tests require a dedicated ems_live_classes_pkg_a_test_* database."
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
let ALL_PERMISSION_KEYS;
let STUDENT_PERMISSIONS;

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
      meetingUrl: "https://meet.google.com/pkga-test-001",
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
  const res = await request(institute, "/api/auth/login", {
    method: "POST",
    body: { email, password, role },
  });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  return res.data.data.accessToken;
};

const makeInstituteBundle = async (key) => {
  const institute = await Institute.create({
    name: `Pkg A Institute ${key} ${runId}`,
    slug: `lc-pkga-${key}-${domainRunId}`,
    contactEmail: `lc-pkga-${key}-${runId}@test.invalid`,
    databaseName: `lc-pkga-db-${key}-${runId}`,
    domain: `lc-pkga-${key}-${domainRunId}.test.invalid`,
    status: "active",
    provisioningStatus: "ready",
  });
  const instituteId = institute._id;
  const password = "StrongTestPassword!234";

  const [roleConduct, roleJoinOnly, roleInactive, roleManager] = await Promise.all([
    Role.create({
      instituteId,
      name: `pkga_conduct_${key}_${runId}`.toLowerCase(),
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
      name: `pkga_join_${key}_${runId}`.toLowerCase(),
      label: "Faculty Attendee",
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
      name: `pkga_inactive_${key}_${runId}`.toLowerCase(),
      label: "Inactive Role",
      roleType: "staff",
      isSystem: false,
      isActive: false,
      permissions: [PERMISSIONS.LIVE_CLASSES_CONDUCT],
    }),
    Role.create({
      instituteId,
      name: `pkga_manage_${key}_${runId}`.toLowerCase(),
      label: "Manager",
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

  const [
    adminUser,
    primaryConductor,
    secondaryConductor,
    attendeeInvited,
    attendeeUninvited,
    staffInactiveRole,
    suspendedStaff,
    staffManager,
  ] = await Promise.all([
    User.create({
      instituteId,
      name: `Admin ${key}`,
      email: `pkga-admin-${key}-${runId}@test.invalid`,
      password,
      role: "admin",
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Primary Conductor ${key}`,
      email: `pkga-cond1-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleConduct._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Secondary Conductor ${key}`,
      email: `pkga-cond2-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleConduct._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Invited Attendee ${key}`,
      email: `pkga-att1-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleJoinOnly._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Uninvited Attendee ${key}`,
      email: `pkga-att2-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleJoinOnly._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Inactive Role Staff ${key}`,
      email: `pkga-inarole-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleInactive._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Suspended Staff ${key}`,
      email: `pkga-susp-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleConduct._id,
      status: "suspended",
    }),
    User.create({
      instituteId,
      name: `Manager ${key}`,
      email: `pkga-mgr-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleManager._id,
      status: "active",
    }),
  ]);

  const [
    studentActiveAdmitted,
    studentNoAdmission,
    studentDroppedOnly,
    studentOtherCourse,
    studentInactive,
  ] = await Promise.all([
    Student.create({
      instituteId,
      rollNo: `PKGA-${key}-01-${runId}`,
      firstName: `Admitted${key}`,
      surname: "One",
      mobile: key === "a" ? "9200010001" : "9200020001",
      email: `pkga-stu1-${key}-${runId}@test.invalid`,
      status: "active",
    }),
    Student.create({
      instituteId,
      rollNo: `PKGA-${key}-02-${runId}`,
      firstName: `NoAdm${key}`,
      surname: "Two",
      mobile: key === "a" ? "9200010002" : "9200020002",
      email: `pkga-stu2-${key}-${runId}@test.invalid`,
      status: "active",
    }),
    Student.create({
      instituteId,
      rollNo: `PKGA-${key}-03-${runId}`,
      firstName: `Dropped${key}`,
      surname: "Three",
      mobile: key === "a" ? "9200010003" : "9200020003",
      email: `pkga-stu3-${key}-${runId}@test.invalid`,
      status: "active",
    }),
    Student.create({
      instituteId,
      rollNo: `PKGA-${key}-04-${runId}`,
      firstName: `OtherCourse${key}`,
      surname: "Four",
      mobile: key === "a" ? "9200010004" : "9200020004",
      email: `pkga-stu4-${key}-${runId}@test.invalid`,
      status: "active",
    }),
    Student.create({
      instituteId,
      rollNo: `PKGA-${key}-05-${runId}`,
      firstName: `InactiveStu${key}`,
      surname: "Five",
      mobile: key === "a" ? "9200010005" : "9200020005",
      email: `pkga-stu5-${key}-${runId}@test.invalid`,
      status: "inactive",
    }),
  ]);

  const [subjectActive, subjectInactive] = await Promise.all([
    Subject.create({
      instituteId,
      subjectName: `Active Sub ${key}`,
      subjectCode: `ACT${key.toUpperCase()}${runId.slice(-4)}`,
      status: "Active",
    }),
    Subject.create({
      instituteId,
      subjectName: `Inactive Sub ${key}`,
      subjectCode: `INA${key.toUpperCase()}${runId.slice(-4)}`,
      status: "Inactive",
    }),
  ]);

  const [coursePublished, courseOther, courseArchived] = await Promise.all([
    Course.create({
      instituteId,
      courseTitle: `Published Course ${key}`,
      courseType: "Online",
      subjects: [subjectActive._id],
      mrp: 5000,
      price: 4000,
      status: "Published",
    }),
    Course.create({
      instituteId,
      courseTitle: `Other Course ${key}`,
      courseType: "Online",
      subjects: [],
      mrp: 5000,
      price: 4000,
      status: "Published",
    }),
    Course.create({
      instituteId,
      courseTitle: `Archived Course ${key}`,
      courseType: "Online",
      subjects: [subjectActive._id],
      mrp: 5000,
      price: 4000,
      status: "Archived",
    }),
  ]);

  const [batchOngoing, batchOther, batchClosed] = await Promise.all([
    Batch.create({
      instituteId,
      course_id: coursePublished._id,
      batch_name: `Ongoing Batch ${key} ${runId}`,
      max_seats: 30,
      available_seats: 30,
      status: "Ongoing",
    }),
    Batch.create({
      instituteId,
      course_id: courseOther._id,
      batch_name: `Other Batch ${key} ${runId}`,
      max_seats: 30,
      available_seats: 30,
      status: "Ongoing",
    }),
    Batch.create({
      instituteId,
      course_id: coursePublished._id,
      batch_name: `Closed Batch ${key} ${runId}`,
      max_seats: 30,
      available_seats: 30,
      status: "Closed",
    }),
  ]);

  await Promise.all([
    StudentAdmission.create({
      instituteId,
      student_id: studentActiveAdmitted._id,
      course_id: coursePublished._id,
      batch_id: batchOngoing._id,
      course_fee: 4000,
      final_amount: 4000,
      admission_date: new Date("2026-01-10T00:00:00.000Z"),
      status: "Active",
    }),
    StudentAdmission.create({
      instituteId,
      student_id: studentDroppedOnly._id,
      course_id: coursePublished._id,
      batch_id: batchOngoing._id,
      course_fee: 4000,
      final_amount: 4000,
      admission_date: new Date("2026-01-10T00:00:00.000Z"),
      status: "Dropped",
    }),
    StudentAdmission.create({
      instituteId,
      student_id: studentOtherCourse._id,
      course_id: courseOther._id,
      batch_id: batchOther._id,
      course_fee: 4000,
      final_amount: 4000,
      admission_date: new Date("2026-01-10T00:00:00.000Z"),
      status: "Active",
    }),
  ]);

  const tokens = {
    admin: await login(institute, adminUser.email, password, "admin"),
    primaryConductor: await login(institute, primaryConductor.email, password, "staff"),
    secondaryConductor: await login(institute, secondaryConductor.email, password, "staff"),
    attendeeInvited: await login(institute, attendeeInvited.email, password, "staff"),
    attendeeUninvited: await login(institute, attendeeUninvited.email, password, "staff"),
    staffManager: await login(institute, staffManager.email, password, "staff"),
  };

  const encrypted = encryptToken(`1//refresh-pkga-${key}`, { instituteId });
  await GoogleMeetIntegration.create({
    instituteId,
    status: "connected",
    connectedGoogleEmail: `host-pkga-${key}@test.invalid`,
    connectedGoogleSub: `sub-pkga-${key}`,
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
    attendeeUninvited,
    staffInactiveRole,
    suspendedStaff,
    staffManager,
    studentActiveAdmitted,
    studentNoAdmission,
    studentDroppedOnly,
    studentOtherCourse,
    studentInactive,
    subjectActive,
    subjectInactive,
    coursePublished,
    courseOther,
    courseArchived,
    batchOngoing,
    batchOther,
    batchClosed,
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
  ({ PERMISSIONS, ALL_PERMISSION_KEYS, STUDENT_PERMISSIONS } = await import(
    "../src/constants/permissions.js"
  ));

  globalThis.fetch = async (url, options) => {
    const target = String(url);
    if (target.startsWith("https://oauth2.googleapis.com/token")) {
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({ access_token: "ya29.pkga-test-token" });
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
            name: `spaces/pkgaSpace${spaceSeq}`,
            meetingUri: `https://meet.google.com/pkg-a000-00${spaceSeq}`,
            meetingCode: `pkg-a000-00${spaceSeq}`,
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

test("Permissions include live_classes.join in ALL_PERMISSION_KEYS and role APIs without leaking to students", async () => {
  assert.equal(PERMISSIONS.LIVE_CLASSES_JOIN, "live_classes.join");
  assert.ok(ALL_PERMISSION_KEYS.includes("live_classes.join"));
  assert.ok(!STUDENT_PERMISSIONS.includes("live_classes.join"));

  const permsRes = await request(bundleA.institute, "/api/roles/permissions", {
    token: bundleA.tokens.admin,
  });
  assert.equal(permsRes.status, 200);
  assert.ok(permsRes.data.data.includes("live_classes.join"));

  const createRoleRes = await request(bundleA.institute, "/api/roles", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      name: `join_role_api_${runId}`.toLowerCase(),
      label: "Join API Role",
      permissions: ["live_classes.view", "live_classes.join"],
    },
  });
  assert.equal(createRoleRes.status, 201);
  assert.deepEqual(createRoleRes.data.data.permissions, [
    "live_classes.view",
    "live_classes.join",
  ]);
});

test("1 & 2. Deep reference validation: cross-institute, inactive/archived/closed, and student admission eligibility", async () => {
  const baseTime = {
    scheduledStartAt: "2027-02-01T09:00:00.000Z",
    scheduledEndAt: "2027-02-01T10:00:00.000Z",
  };

  // Cross-institute course/subject/batch/conductor/attendee rejected
  for (const body of [
    {
      title: "Cross Course",
      courseIds: [String(bundleB.coursePublished._id)],
      facultyId: String(bundleA.adminUser._id),
      ...baseTime,
    },
    {
      title: "Cross Subject",
      subject_id: String(bundleB.subjectActive._id),
      facultyId: String(bundleA.adminUser._id),
      ...baseTime,
    },
    {
      title: "Cross Batch",
      batch_id: String(bundleB.batchOngoing._id),
      facultyId: String(bundleA.adminUser._id),
      ...baseTime,
    },
    {
      title: "Cross Conductor",
      conductorIds: [String(bundleB.primaryConductor._id)],
      ...baseTime,
    },
    {
      title: "Cross Student Audience",
      facultyId: String(bundleA.adminUser._id),
      audience: {
        studentMode: "selected",
        studentIds: [String(bundleB.studentActiveAdmitted._id)],
      },
      ...baseTime,
    },
    {
      title: "Cross Faculty Audience",
      facultyId: String(bundleA.adminUser._id),
      audience: {
        studentMode: "all",
        facultyMode: "selected",
        facultyIds: [String(bundleB.attendeeInvited._id)],
      },
      ...baseTime,
    },
  ]) {
    const res = await request(bundleA.institute, "/api/live-classes", {
      method: "POST",
      token: bundleA.tokens.admin,
      body,
    });
    assert.equal(res.status, 404, `${body.title} expected 404, got ${res.status}`);
  }

  // Archived course, Closed batch, Inactive subject, Inactive Role staff, Suspended staff rejected
  for (const [label, body] of [
    [
      "Archived Course",
      {
        title: "Archived Course",
        courseIds: [String(bundleA.courseArchived._id)],
        facultyId: String(bundleA.adminUser._id),
        ...baseTime,
      },
    ],
    [
      "Closed Batch",
      {
        title: "Closed Batch",
        courseIds: [String(bundleA.coursePublished._id)],
        batch_id: String(bundleA.batchClosed._id),
        facultyId: String(bundleA.adminUser._id),
        ...baseTime,
      },
    ],
    [
      "Inactive Subject",
      {
        title: "Inactive Subject",
        subject_id: String(bundleA.subjectInactive._id),
        facultyId: String(bundleA.adminUser._id),
        ...baseTime,
      },
    ],
    [
      "Inactive Role Conductor",
      {
        title: "Inactive Role Conductor",
        conductorIds: [String(bundleA.staffInactiveRole._id)],
        ...baseTime,
      },
    ],
    [
      "Suspended Conductor",
      {
        title: "Suspended Conductor",
        conductorIds: [String(bundleA.suspendedStaff._id)],
        ...baseTime,
      },
    ],
    [
      "Inactive Role Faculty Audience",
      {
        title: "Inactive Role Faculty Audience",
        facultyId: String(bundleA.adminUser._id),
        audience: {
          studentMode: "all",
          facultyMode: "selected",
          facultyIds: [String(bundleA.staffInactiveRole._id)],
        },
        ...baseTime,
      },
    ],
  ]) {
    const res = await request(bundleA.institute, "/api/live-classes", {
      method: "POST",
      token: bundleA.tokens.admin,
      body,
    });
    assert.equal(res.status, 400, `${label} expected 400, got ${res.status}: ${JSON.stringify(res.data)}`);
  }

  // Student record alone without Active admission (no admission, dropped admission, or wrong course/batch admission) rejected
  for (const [label, body] of [
    [
      "No Admission Student",
      {
        title: "No Admission",
        facultyId: String(bundleA.adminUser._id),
        audience: {
          studentMode: "selected",
          studentIds: [String(bundleA.studentNoAdmission._id)],
        },
        ...baseTime,
      },
    ],
    [
      "Dropped Admission Student",
      {
        title: "Dropped Admission",
        facultyId: String(bundleA.adminUser._id),
        audience: {
          studentMode: "selected",
          studentIds: [String(bundleA.studentDroppedOnly._id)],
        },
        ...baseTime,
      },
    ],
    [
      "Wrong Batch Student",
      {
        title: "Wrong Batch Student",
        courseIds: [String(bundleA.coursePublished._id)],
        batch_id: String(bundleA.batchOngoing._id),
        facultyId: String(bundleA.adminUser._id),
        audience: {
          studentMode: "selected",
          studentIds: [String(bundleA.studentOtherCourse._id)],
        },
        ...baseTime,
      },
    ],
    [
      "Inactive Student",
      {
        title: "Inactive Student",
        facultyId: String(bundleA.adminUser._id),
        audience: {
          studentMode: "selected",
          studentIds: [String(bundleA.studentInactive._id)],
        },
        ...baseTime,
      },
    ],
  ]) {
    const res = await request(bundleA.institute, "/api/live-classes", {
      method: "POST",
      token: bundleA.tokens.admin,
      body,
    });
    assert.equal(res.status, 400, `${label} expected 400, got ${res.status}`);
  }

  // Eligible admitted student succeeds
  const validRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Eligible Selected Student Class",
      courseIds: [String(bundleA.coursePublished._id)],
      batch_id: String(bundleA.batchOngoing._id),
      facultyId: String(bundleA.adminUser._id),
      audience: {
        studentMode: "selected",
        studentIds: [String(bundleA.studentActiveAdmitted._id)],
        facultyMode: "none",
      },
      ...baseTime,
    },
  });
  assert.equal(validRes.status, 201);
});

test("3-10 & 13. Primary/secondary/legacy conductor authorization, faculty attendee join, and live_classes.join isolation", async () => {
  const nowMs = Date.now();
  const startAt = new Date(nowMs + 5 * 60 * 1000);
  const endAt = new Date(nowMs + 65 * 60 * 1000);

  // Class with multiple conductors + selected faculty attendee
  const multiClass = await LiveClass.create({
    instituteId: bundleA.institute._id,
    title: "Multi Conductor Selected Faculty Class",
    course_id: bundleA.coursePublished._id,
    courseIds: [bundleA.coursePublished._id],
    batch_id: bundleA.batchOngoing._id,
    facultyId: bundleA.primaryConductor._id,
    conductorIds: [bundleA.primaryConductor._id, bundleA.secondaryConductor._id],
    audience: {
      studentMode: "academic",
      studentIds: [],
      facultyMode: "selected",
      facultyIds: [bundleA.attendeeInvited._id],
    },
    scheduledStartAt: startAt,
    scheduledEndAt: endAt,
    status: "Scheduled",
    provider: "google_meet",
    googleMeet: {
      spaceName: "spaces/pkgAMultiSpace1",
      meetingUri: "https://meet.google.com/pkg-mult-001",
      provisioningStatus: "ready",
    },
    createdBy: bundleA.adminUser._id,
  });

  // Secondary conductor can list, read detail, start, join, and end
  const secList = await request(bundleA.institute, "/api/live-classes", {
    token: bundleA.tokens.secondaryConductor,
  });
  assert.equal(secList.status, 200);
  assert.ok(secList.data.data.liveClasses.some((c) => c.id === String(multiClass._id)));

  const secDetail = await request(
    bundleA.institute,
    `/api/live-classes/${multiClass._id}`,
    { token: bundleA.tokens.secondaryConductor }
  );
  assert.equal(secDetail.status, 200);

  // Faculty attendee with live_classes.join CANNOT start even when invited
  const attStartDenied = await request(
    bundleA.institute,
    `/api/live-classes/${multiClass._id}/start`,
    { method: "POST", token: bundleA.tokens.attendeeInvited }
  );
  assert.equal(attStartDenied.status, 403);
  assert.ok(!JSON.stringify(attStartDenied.data).includes("meet.google.com"));

  // Secondary conductor starts the class
  const secStart = await request(
    bundleA.institute,
    `/api/live-classes/${multiClass._id}/start`,
    { method: "POST", token: bundleA.tokens.secondaryConductor }
  );
  assert.equal(secStart.status, 200);
  assert.equal(secStart.data.data.meetingSession.joinedAs, "faculty");
  assert.equal(
    secStart.data.data.meetingSession.meetingUri,
    "https://meet.google.com/pkg-mult-001"
  );

  // Primary conductor can also join
  const priJoin = await request(
    bundleA.institute,
    `/api/live-classes/${multiClass._id}/join`,
    { method: "POST", token: bundleA.tokens.primaryConductor }
  );
  assert.equal(priJoin.status, 200);
  assert.equal(priJoin.data.data.meetingSession.joinedAs, "faculty");

  // Invited faculty attendee can list, view detail, and join with joinedAs: faculty_attendee
  const attList = await request(bundleA.institute, "/api/live-classes", {
    token: bundleA.tokens.attendeeInvited,
  });
  assert.equal(attList.status, 200);
  assert.ok(attList.data.data.liveClasses.some((c) => c.id === String(multiClass._id)));

  const attJoin = await request(
    bundleA.institute,
    `/api/live-classes/${multiClass._id}/join`,
    { method: "POST", token: bundleA.tokens.attendeeInvited }
  );
  assert.equal(attJoin.status, 200);
  assert.equal(attJoin.data.data.meetingSession.joinedAs, "faculty_attendee");
  assert.equal(
    attJoin.data.data.meetingSession.meetingUri,
    "https://meet.google.com/pkg-mult-001"
  );

  // Invited faculty attendee CANNOT end the class
  const attEndDenied = await request(
    bundleA.institute,
    `/api/live-classes/${multiClass._id}/end`,
    { method: "POST", token: bundleA.tokens.attendeeInvited }
  );
  assert.equal(attEndDenied.status, 403);

  // Uninvited faculty attendee is rejected from detail and join (no URI leak)
  const uninvitedDetail = await request(
    bundleA.institute,
    `/api/live-classes/${multiClass._id}`,
    { token: bundleA.tokens.attendeeUninvited }
  );
  assert.equal(uninvitedDetail.status, 403);

  const uninvitedJoin = await request(
    bundleA.institute,
    `/api/live-classes/${multiClass._id}/join`,
    { method: "POST", token: bundleA.tokens.attendeeUninvited }
  );
  assert.equal(uninvitedJoin.status, 403);
  assert.ok(!JSON.stringify(uninvitedJoin.data).includes("meet.google.com"));

  // Secondary conductor can end the class
  const secEnd = await request(
    bundleA.institute,
    `/api/live-classes/${multiClass._id}/end`,
    { method: "POST", token: bundleA.tokens.secondaryConductor }
  );
  assert.equal(secEnd.status, 200);

  // Class with facultyMode: "all" allows any same-institute staff with live_classes.join
  const allFacultyClass = await LiveClass.create({
    instituteId: bundleA.institute._id,
    title: "All Faculty Audience Class",
    facultyId: bundleA.primaryConductor._id,
    conductorIds: [bundleA.primaryConductor._id],
    audience: {
      studentMode: "all",
      studentIds: [],
      facultyMode: "all",
      facultyIds: [],
    },
    scheduledStartAt: startAt,
    scheduledEndAt: endAt,
    status: "Live",
    provider: "google_meet",
    googleMeet: {
      spaceName: "spaces/pkgAAllFacSpace",
      meetingUri: "https://meet.google.com/pkg-allf-002",
      provisioningStatus: "ready",
    },
    createdBy: bundleA.adminUser._id,
  });

  const allFacJoin = await request(
    bundleA.institute,
    `/api/live-classes/${allFacultyClass._id}/join`,
    { method: "POST", token: bundleA.tokens.attendeeUninvited }
  );
  assert.equal(allFacJoin.status, 200);
  assert.equal(allFacJoin.data.data.meetingSession.joinedAs, "faculty_attendee");

  // Cross-institute faculty attendee rejected on facultyMode: "all"
  const crossAllFacJoin = await request(
    bundleB.institute,
    `/api/live-classes/${allFacultyClass._id}/join`,
    { method: "POST", token: bundleB.tokens.attendeeInvited }
  );
  assert.equal(crossAllFacJoin.status, 404);

  // Legacy record WITHOUT audience preserves previous authorization (conductor yes, attendee no)
  const legacyNoAudience = await LiveClass.create({
    instituteId: bundleA.institute._id,
    title: "Legacy No Audience Class",
    course_id: bundleA.coursePublished._id,
    batch_id: bundleA.batchOngoing._id,
    facultyId: bundleA.primaryConductor._id,
    scheduledStartAt: startAt,
    scheduledEndAt: endAt,
    status: "Live",
    provider: "google_meet",
    googleMeet: {
      spaceName: "spaces/pkgALegacySpace",
      meetingUri: "https://meet.google.com/pkg-lega-003",
      provisioningStatus: "ready",
    },
    createdBy: bundleA.adminUser._id,
  });

  const legacyCondJoin = await request(
    bundleA.institute,
    `/api/live-classes/${legacyNoAudience._id}/join`,
    { method: "POST", token: bundleA.tokens.primaryConductor }
  );
  assert.equal(legacyCondJoin.status, 200);
  assert.equal(legacyCondJoin.data.data.meetingSession.joinedAs, "faculty");

  const legacyAttJoin = await request(
    bundleA.institute,
    `/api/live-classes/${legacyNoAudience._id}/join`,
    { method: "POST", token: bundleA.tokens.attendeeInvited }
  );
  assert.equal(legacyAttJoin.status, 403);
  assert.ok(!JSON.stringify(legacyAttJoin.data).includes("meet.google.com"));
});

test("11 & 12. Multi-conductor schedule conflicts and optional batch handling", async () => {
  // Schedule class with primaryConductor + secondaryConductor and NO batch
  const firstRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Multi Conductor Anchor",
      conductorIds: [
        String(bundleA.primaryConductor._id),
        String(bundleA.secondaryConductor._id),
      ],
      scheduledStartAt: "2027-02-10T09:00:00.000Z",
      scheduledEndAt: "2027-02-10T10:30:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(firstRes.status, 201);
  const anchorId = firstRes.data.data.liveClass.id;

  // Overlapping class sharing ONLY the secondary conductor must conflict (409)
  const sharedSecondaryRes = await request(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      title: "Overlap Secondary Conductor",
      conductorIds: [
        String(bundleA.adminUser._id),
        String(bundleA.secondaryConductor._id),
      ],
      scheduledStartAt: "2027-02-10T10:00:00.000Z",
      scheduledEndAt: "2027-02-10T11:00:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(sharedSecondaryRes.status, 409);
  assert.equal(sharedSecondaryRes.data.code, "SCHEDULE_CONFLICT");

  // Overlapping class where secondaryConductor is primary facultyId must conflict (409)
  const secondaryAsPrimaryRes = await request(
    bundleA.institute,
    "/api/live-classes",
    {
      method: "POST",
      token: bundleA.tokens.admin,
      body: {
        title: "Overlap Secondary As Primary",
        facultyId: String(bundleA.secondaryConductor._id),
        scheduledStartAt: "2027-02-10T09:30:00.000Z",
        scheduledEndAt: "2027-02-10T10:00:00.000Z",
        status: "Scheduled",
      },
    }
  );
  assert.equal(secondaryAsPrimaryRes.status, 409);

  // Overlapping class with a different creator and conductor and ALSO no batch must succeed (no false null-batch conflict)
  const nonConflictingBatchless = await request(
    bundleA.institute,
    "/api/live-classes",
    {
      method: "POST",
      token: bundleA.tokens.staffManager,
      body: {
        title: "Non-Conflicting Batchless",
        facultyId: String(bundleA.staffManager._id),
        scheduledStartAt: "2027-02-10T09:30:00.000Z",
        scheduledEndAt: "2027-02-10T10:15:00.000Z",
        status: "Scheduled",
      },
    }
  );
  assert.equal(nonConflictingBatchless.status, 201);

  // Updating anchor class in its own time slot does not self-conflict
  const selfUpdate = await request(
    bundleA.institute,
    `/api/live-classes/${anchorId}`,
    {
      method: "PUT",
      token: bundleA.tokens.admin,
      body: {
        scheduledStartAt: "2027-02-10T09:00:00.000Z",
        scheduledEndAt: "2027-02-10T10:15:00.000Z",
      },
    }
  );
  assert.equal(selfUpdate.status, 200);
});

test("14 & 16. Provider descriptor unscoped safety (Google Meet + Jitsi) and LiveClassAttendance preservation", async () => {
  const { googleMeetProviderAdapter } = await import(
    "../src/services/liveClass/googleMeetProvider.adapter.js"
  );
  const { jitsiProviderAdapter } = await import(
    "../src/services/liveClass/jitsiProvider.adapter.js"
  );

  const meetDesc = googleMeetProviderAdapter.generateRoomDescriptor({
    instituteId: bundleA.institute._id,
    courseId: "unscoped",
    batchId: "unscoped",
  });
  assert.equal(meetDesc.provider, "google_meet");
  assert.equal(meetDesc.providerRoomId, null);
  assert.equal(meetDesc.googleMeet.provisioningStatus, "not_started");

  const jitsiDesc = jitsiProviderAdapter.generateRoomDescriptor({
    instituteId: bundleA.institute._id,
    courseId: "unscoped",
    batchId: "unscoped",
  });
  assert.equal(jitsiDesc.provider, "jitsi");
  assert.match(jitsiDesc.providerRoomId, /^ems_lc_[a-f0-9]{32}$/);

  // Attendance uniqueness index & records preserved
  const lc = await LiveClass.create({
    instituteId: bundleA.institute._id,
    title: "Attendance Preservation Class",
    facultyId: bundleA.primaryConductor._id,
    scheduledStartAt: new Date("2027-02-12T09:00:00.000Z"),
    scheduledEndAt: new Date("2027-02-12T10:00:00.000Z"),
    status: "Scheduled",
    createdBy: bundleA.adminUser._id,
  });

  const att = await LiveClassAttendance.create({
    instituteId: bundleA.institute._id,
    liveClassId: lc._id,
    student_id: bundleA.studentActiveAdmitted._id,
    attendanceStatus: "Present",
    totalDurationSeconds: 1200,
    manualOverride: true,
    overrideReason: "Verified manual attendance",
    updatedBy: bundleA.adminUser._id,
  });
  assert.equal(att.attendanceStatus, "Present");

  await assert.rejects(
    LiveClassAttendance.create({
      instituteId: bundleA.institute._id,
      liveClassId: lc._id,
      student_id: bundleA.studentActiveAdmitted._id,
    }),
    (err) => err?.code === 11000
  );
});
