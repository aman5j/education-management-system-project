import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_student_live_classes_test_${runId}`;
const mongodbUri =
  process.env.EMS_STUDENT_LIVE_CLASSES_TEST_URI ||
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
    /^ems_student_live_classes_test_[a-z0-9_]+$/i.test(dbName),
    "Tests require a dedicated ems_student_live_classes_test_* database."
  );
};

assertIsolatedTestUri(mongodbUri);
process.env.MONGO_URI = mongodbUri;
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = `access-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.JWT_REFRESH_SECRET = `refresh-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.JWT_ACCESS_EXPIRES_IN = "15m";
process.env.JWT_REFRESH_EXPIRES_IN = "1h";
process.env.GOOGLE_OAUTH_CLIENT_ID =
  "test-google-client-id.apps.googleusercontent.com";
process.env.GOOGLE_OAUTH_CLIENT_SECRET = "test-google-client-secret";
process.env.GOOGLE_OAUTH_REDIRECT_URI =
  "http://127.0.0.1:5000/api/integrations/google-meet/oauth/callback";
process.env.GOOGLE_OAUTH_TOKEN_ENCRYPTION_KEY = crypto
  .randomBytes(32)
  .toString("hex");
delete process.env.EMS_DEV_INSTITUTE_ID;

const originalFetch = globalThis.fetch;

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

let instA;
let instB;

const apiRequest = async (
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
  const res = await apiRequest(institute, "/api/auth/login", {
    method: "POST",
    body: { email, password, role },
  });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  return res.data.data.accessToken;
};

const createStudentWithLogin = async ({
  instituteId,
  key,
  password,
  studentStatus = "active",
  userStatus = "active",
}) => {
  const studentRecord = await Student.create({
    instituteId,
    rollNo: `SLC-${key}-${runId}`,
    firstName: `Student${key}`,
    surname: "LiveTest",
    mobile: String(9100000000 + Math.floor(Math.random() * 90000000)).slice(
      0,
      10
    ),
    email: `slc-${key}-${runId}@test.invalid`,
    status: studentStatus,
  });

  const user = await User.create({
    instituteId,
    name: `Student ${key}`,
    email: `slc-login-${key}-${runId}@test.invalid`,
    password,
    role: "student",
    studentRecord: studentRecord._id,
    status: userStatus,
  });

  return { studentRecord, user };
};

const setupInstitute = async (key) => {
  const institute = await Institute.create({
    name: `Student Live Institute ${key} ${runId}`,
    slug: `slc-${key}-${domainRunId}`,
    contactEmail: `slc-${key}-${runId}@test.invalid`,
    databaseName: `slc-db-${key}-${runId}`,
    domain: `slc-${key}-${domainRunId}.test.invalid`,
    status: "active",
    provisioningStatus: "ready",
  });
  const instituteId = institute._id;
  const password = "StrongTestPassword!234";

  const facultyRole = await Role.create({
    instituteId,
    name: `slc_fac_${key}_${runId}`.toLowerCase(),
    label: "Faculty",
    roleType: "staff",
    isSystem: false,
    isActive: true,
    permissions: [
      PERMISSIONS.LIVE_CLASSES_VIEW,
      PERMISSIONS.LIVE_CLASSES_CONDUCT,
    ],
  });

  const [adminUser, facultyUser] = await Promise.all([
    User.create({
      instituteId,
      name: `Admin ${key}`,
      email: `slc-admin-${key}-${runId}@test.invalid`,
      password,
      role: "admin",
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Prof ${key}`,
      email: `slc-fac-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: facultyRole._id,
      status: "active",
    }),
  ]);

  const encrypted = encryptToken(`1//refresh-slc-${key}`, { instituteId });
  await GoogleMeetIntegration.create({
    instituteId,
    status: "connected",
    connectedGoogleEmail: `host-slc-${key}@test.invalid`,
    connectedGoogleSub: `sub-slc-${key}`,
    grantedScopes: ["https://www.googleapis.com/auth/meetings.space.created"],
    ...encrypted,
    connectedBy: adminUser._id,
    connectedAt: new Date(),
  });

  const subject = await Subject.create({
    instituteId,
    subjectName: `Algorithms ${key}`,
    subjectCode: `ALG${key.toUpperCase()}${runId.slice(-4)}`,
    status: "Active",
  });

  const [course1, course2] = await Promise.all([
    Course.create({
      instituteId,
      courseTitle: `CS Core ${key}`,
      courseType: "Online",
      subjects: [subject._id],
      mrp: 5000,
      price: 4000,
      status: "Published",
    }),
    Course.create({
      instituteId,
      courseTitle: `Data Track ${key}`,
      courseType: "Online",
      subjects: [subject._id],
      mrp: 6000,
      price: 4500,
      status: "Published",
    }),
  ]);

  const [batch1, batch2, batchOther] = await Promise.all([
    Batch.create({
      instituteId,
      course_id: course1._id,
      batch_name: `Batch One ${key}`,
      max_seats: 30,
      available_seats: 28,
      status: "Ongoing",
    }),
    Batch.create({
      instituteId,
      course_id: course2._id,
      batch_name: `Batch Two ${key}`,
      max_seats: 30,
      available_seats: 29,
      status: "Ongoing",
    }),
    Batch.create({
      instituteId,
      course_id: course1._id,
      batch_name: `Other Batch ${key}`,
      max_seats: 30,
      available_seats: 30,
      status: "Ongoing",
    }),
  ]);

  // Eligible student (will get 2 Active admissions: course1/batch1 and course2/batch2)
  const multiStudent = await createStudentWithLogin({
    instituteId,
    key: `multi-${key}`,
    password,
  });

  await Promise.all([
    StudentAdmission.create({
      instituteId,
      student_id: multiStudent.studentRecord._id,
      course_id: course1._id,
      batch_id: batch1._id,
      course_fee: 4000,
      final_amount: 4000,
      admission_date: new Date("2026-01-10T00:00:00.000Z"),
      status: "Active",
    }),
    StudentAdmission.create({
      instituteId,
      student_id: multiStudent.studentRecord._id,
      course_id: course2._id,
      batch_id: batch2._id,
      course_fee: 4500,
      final_amount: 4500,
      admission_date: new Date("2026-02-10T00:00:00.000Z"),
      status: "Active",
    }),
    // Dropped admission for batchOther must NOT grant access
    StudentAdmission.create({
      instituteId,
      student_id: multiStudent.studentRecord._id,
      course_id: course1._id,
      batch_id: batchOther._id,
      course_fee: 4000,
      final_amount: 4000,
      admission_date: new Date("2026-01-05T00:00:00.000Z"),
      status: "Dropped",
    }),
  ]);

  // Student with NO Active admission (only Dropped)
  const droppedOnlyStudent = await createStudentWithLogin({
    instituteId,
    key: `dropped-${key}`,
    password,
  });
  await StudentAdmission.create({
    instituteId,
    student_id: droppedOnlyStudent.studentRecord._id,
    course_id: course1._id,
    batch_id: batch1._id,
    course_fee: 4000,
    final_amount: 4000,
    admission_date: new Date("2026-01-05T00:00:00.000Z"),
    status: "Dropped",
  });

  // Inactive Student record with active login & Active admission
  const inactiveStudent = await createStudentWithLogin({
    instituteId,
    key: `inact-${key}`,
    password,
    studentStatus: "inactive",
  });
  await StudentAdmission.create({
    instituteId,
    student_id: inactiveStudent.studentRecord._id,
    course_id: course1._id,
    batch_id: batch1._id,
    course_fee: 4000,
    final_amount: 4000,
    admission_date: new Date("2026-01-10T00:00:00.000Z"),
    status: "Active",
  });

  // Active Student record with active User at login, suspended afterward
  const suspendedStudent = await createStudentWithLogin({
    instituteId,
    key: `susp-${key}`,
    password,
  });
  await StudentAdmission.create({
    instituteId,
    student_id: suspendedStudent.studentRecord._id,
    course_id: course1._id,
    batch_id: batch1._id,
    course_fee: 4000,
    final_amount: 4000,
    admission_date: new Date("2026-01-10T00:00:00.000Z"),
    status: "Active",
  });

  const tokens = {
    admin: await login(institute, adminUser.email, password, "admin"),
    faculty: await login(institute, facultyUser.email, password, "staff"),
    multiStudent: await login(
      institute,
      multiStudent.user.email,
      password,
      "student"
    ),
    droppedOnlyStudent: await login(
      institute,
      droppedOnlyStudent.user.email,
      password,
      "student"
    ),
    inactiveStudent: await login(
      institute,
      inactiveStudent.user.email,
      password,
      "student"
    ),
    suspendedStudent: await login(
      institute,
      suspendedStudent.user.email,
      password,
      "student"
    ),
  };

  // Suspend user after obtaining JWT to prove per-request enforcement
  await User.updateOne(
    { _id: suspendedStudent.user._id },
    { $set: { status: "suspended" } }
  );

  return {
    institute,
    adminUser,
    facultyUser,
    subject,
    course1,
    course2,
    batch1,
    batch2,
    batchOther,
    multiStudent,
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
  StudentAdmission = (await import("../src/models/StudentAdmission.js"))
    .default;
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
    if (
      target.startsWith("https://oauth2.googleapis.com") ||
      target.startsWith("https://meet.googleapis.com")
    ) {
      throw new Error(
        `Student portal read endpoints must never call Google APIs: ${target}`
      );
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

  instA = await setupInstitute("a");
  instB = await setupInstitute("b");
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

test("1-14. Student eligibility, multi-admission visibility, hidden drafts/cancelled, status guards, isolation, and zero URL exposure", async () => {
  const now = Date.now();
  const makeGoogleMeetFields = (suffix) => ({
    spaceName: `spaces/studentTestSpace${suffix}`,
    meetingUri: `https://meet.google.com/stu-${suffix}-xyz`,
    meetingCode: `stu-${suffix}-xyz`,
    accessType: "TRUSTED",
    provisioningStatus: "ready",
    provisionRequestId: `gm_req_secret_${suffix}`,
    provisionedAt: new Date(),
  });

  const [
    upcomingClass,
    liveClass,
    completedClass,
    secondBatchClass,
    draftClass,
    cancelledClass,
    otherBatchClass,
    instBClass,
  ] = await Promise.all([
    LiveClass.create({
      instituteId: instA.institute._id,
      title: "Batch 1 Upcoming Live Class",
      course_id: instA.course1._id,
      subject_id: instA.subject._id,
      batch_id: instA.batch1._id,
      facultyId: instA.facultyUser._id,
      scheduledStartAt: new Date(now + 2 * 60 * 60 * 1000),
      scheduledEndAt: new Date(now + 3 * 60 * 60 * 1000),
      status: "Scheduled",
      provider: "google_meet",
      googleMeet: makeGoogleMeetFields("up1"),
      createdBy: instA.adminUser._id,
    }),
    LiveClass.create({
      instituteId: instA.institute._id,
      title: "Batch 1 Ongoing Live Class",
      course_id: instA.course1._id,
      batch_id: instA.batch1._id,
      facultyId: instA.facultyUser._id,
      scheduledStartAt: new Date(now - 10 * 60 * 1000),
      scheduledEndAt: new Date(now + 50 * 60 * 1000),
      actualStartedAt: new Date(now - 9 * 60 * 1000),
      status: "Live",
      provider: "google_meet",
      googleMeet: makeGoogleMeetFields("lv1"),
      createdBy: instA.adminUser._id,
    }),
    LiveClass.create({
      instituteId: instA.institute._id,
      title: "Batch 1 Completed Live Class",
      course_id: instA.course1._id,
      batch_id: instA.batch1._id,
      facultyId: instA.facultyUser._id,
      scheduledStartAt: new Date(now - 4 * 60 * 60 * 1000),
      scheduledEndAt: new Date(now - 3 * 60 * 60 * 1000),
      actualStartedAt: new Date(now - 4 * 60 * 60 * 1000),
      actualEndedAt: new Date(now - 3 * 60 * 60 * 1000),
      status: "Completed",
      provider: "google_meet",
      googleMeet: makeGoogleMeetFields("cp1"),
      createdBy: instA.adminUser._id,
    }),
    LiveClass.create({
      instituteId: instA.institute._id,
      title: "Batch 2 Upcoming Second Admission Class",
      course_id: instA.course2._id,
      batch_id: instA.batch2._id,
      facultyId: instA.facultyUser._id,
      scheduledStartAt: new Date(now + 5 * 60 * 60 * 1000),
      scheduledEndAt: new Date(now + 6 * 60 * 60 * 1000),
      status: "Scheduled",
      provider: "google_meet",
      googleMeet: makeGoogleMeetFields("up2"),
      createdBy: instA.adminUser._id,
    }),
    LiveClass.create({
      instituteId: instA.institute._id,
      title: "Hidden Draft Class",
      course_id: instA.course1._id,
      batch_id: instA.batch1._id,
      facultyId: instA.facultyUser._id,
      scheduledStartAt: new Date(now + 8 * 60 * 60 * 1000),
      scheduledEndAt: new Date(now + 9 * 60 * 60 * 1000),
      status: "Draft",
      provider: "google_meet",
      createdBy: instA.adminUser._id,
    }),
    LiveClass.create({
      instituteId: instA.institute._id,
      title: "Hidden Cancelled Class",
      course_id: instA.course1._id,
      batch_id: instA.batch1._id,
      facultyId: instA.facultyUser._id,
      scheduledStartAt: new Date(now + 10 * 60 * 60 * 1000),
      scheduledEndAt: new Date(now + 11 * 60 * 60 * 1000),
      status: "Cancelled",
      cancellationReason: "Instructor unavailable",
      cancelledAt: new Date(),
      provider: "google_meet",
      createdBy: instA.adminUser._id,
    }),
    LiveClass.create({
      instituteId: instA.institute._id,
      title: "Other Batch Private Class",
      course_id: instA.course1._id,
      batch_id: instA.batchOther._id,
      facultyId: instA.facultyUser._id,
      scheduledStartAt: new Date(now + 12 * 60 * 60 * 1000),
      scheduledEndAt: new Date(now + 13 * 60 * 60 * 1000),
      status: "Scheduled",
      provider: "google_meet",
      googleMeet: makeGoogleMeetFields("oth"),
      createdBy: instA.adminUser._id,
    }),
    LiveClass.create({
      instituteId: instB.institute._id,
      title: "Institute B Class",
      course_id: instB.course1._id,
      batch_id: instB.batch1._id,
      facultyId: instB.facultyUser._id,
      scheduledStartAt: new Date(now + 2 * 60 * 60 * 1000),
      scheduledEndAt: new Date(now + 3 * 60 * 60 * 1000),
      status: "Scheduled",
      provider: "google_meet",
      googleMeet: makeGoogleMeetFields("instb"),
      createdBy: instB.adminUser._id,
    }),
  ]);

  // 1-5 & 11-13: Multi-admission student sees Upcoming (x2), Live (x1), Completed (x1) — zero Draft/Cancelled/OtherBatch/InstB
  // Client-supplied instituteId/course_id/batch_id cannot override server scope!
  const listRes = await apiRequest(
    instA.institute,
    `/api/live-classes/student?instituteId=${instB.institute._id}&batch_id=${instA.batchOther._id}&limit=10`,
    {
      token: instA.tokens.multiStudent,
      headers: { "x-institute-id": String(instB.institute._id) },
    }
  );
  assert.equal(listRes.status, 200);
  const { liveClasses, summary, pagination } = listRes.data.data;

  assert.equal(pagination.total, 4);
  assert.deepEqual(summary, {
    live: 1,
    upcoming: 2,
    completed: 1,
    total: 4,
  });

  const returnedIds = new Set(liveClasses.map((item) => item.id));
  assert.ok(returnedIds.has(String(upcomingClass._id)));
  assert.ok(returnedIds.has(String(liveClass._id)));
  assert.ok(returnedIds.has(String(completedClass._id)));
  assert.ok(returnedIds.has(String(secondBatchClass._id)));
  assert.ok(!returnedIds.has(String(draftClass._id)));
  assert.ok(!returnedIds.has(String(cancelledClass._id)));
  assert.ok(!returnedIds.has(String(otherBatchClass._id)));
  assert.ok(!returnedIds.has(String(instBClass._id)));

  // Zero Google Meet URLs, space names, request IDs, or OAuth tokens exposed
  const listJson = JSON.stringify(listRes.data);
  assert.ok(!listJson.includes("meet.google.com"));
  assert.ok(!listJson.includes("spaces/"));
  assert.ok(!listJson.includes("gm_req_"));
  assert.ok(!listJson.includes("meetingUri"));
  assert.ok(!listJson.includes("spaceName"));
  assert.ok(!listJson.includes("meetingCode"));
  assert.ok(!listJson.includes("1//refresh"));

  // Summary endpoint matches strictly eligible classes
  const summaryRes = await apiRequest(
    instA.institute,
    "/api/live-classes/student/summary",
    { token: instA.tokens.multiStudent }
  );
  assert.equal(summaryRes.status, 200);
  assert.deepEqual(summaryRes.data.data.summary, {
    live: 1,
    upcoming: 2,
    completed: 1,
    total: 4,
  });

  // Filtering by Draft/Cancelled rejected
  const draftFilterRes = await apiRequest(
    instA.institute,
    "/api/live-classes/student?status=Draft",
    { token: instA.tokens.multiStudent }
  );
  assert.equal(draftFilterRes.status, 400);

  // Eligible class details work without exposing Meet URL or secrets
  const detailRes = await apiRequest(
    instA.institute,
    `/api/live-classes/student/${liveClass._id}`,
    { token: instA.tokens.multiStudent }
  );
  assert.equal(detailRes.status, 200);
  assert.equal(detailRes.data.data.liveClass.id, String(liveClass._id));
  assert.ok(detailRes.data.data.liveClass.actualStartedAt);
  const detailJson = JSON.stringify(detailRes.data);
  assert.ok(!detailJson.includes("meet.google.com"));
  assert.ok(!detailJson.includes("spaces/"));
  assert.ok(!detailJson.includes("meetingUri"));

  // Draft & Cancelled detail denied
  for (const hiddenId of [draftClass._id, cancelledClass._id]) {
    const res = await apiRequest(
      instA.institute,
      `/api/live-classes/student/${hiddenId}`,
      { token: instA.tokens.multiStudent }
    );
    assert.equal(res.status, 403);
    assert.equal(res.data.code, "LIVE_CLASS_NOT_ACCESSIBLE");
  }

  // 9. Another batch's class denied
  const otherBatchDetail = await apiRequest(
    instA.institute,
    `/api/live-classes/student/${otherBatchClass._id}?batch_id=${instA.batch1._id}`,
    { token: instA.tokens.multiStudent }
  );
  assert.equal(otherBatchDetail.status, 403);
  assert.equal(otherBatchDetail.data.code, "ACTIVE_BATCH_ADMISSION_REQUIRED");

  // 10 & 12. Cross-institute class denied
  const crossInstDetail = await apiRequest(
    instA.institute,
    `/api/live-classes/student/${instBClass._id}?instituteId=${instB.institute._id}`,
    {
      token: instA.tokens.multiStudent,
      headers: { "x-institute-id": String(instB.institute._id) },
    }
  );
  assert.equal(crossInstDetail.status, 404);

  // Cross-institute token against Institute B origin rejected
  const crossOriginList = await apiRequest(
    instB.institute,
    "/api/live-classes/student",
    { token: instA.tokens.multiStudent }
  );
  assert.equal(crossOriginList.status, 401);

  // 6. Student without active admission is denied
  const droppedListRes = await apiRequest(
    instA.institute,
    "/api/live-classes/student",
    { token: instA.tokens.droppedOnlyStudent }
  );
  assert.equal(droppedListRes.status, 403);
  assert.equal(droppedListRes.data.code, "ACTIVE_ADMISSION_REQUIRED");

  // 7. Inactive student record denied
  const inactiveStudentRes = await apiRequest(
    instA.institute,
    "/api/live-classes/student",
    { token: instA.tokens.inactiveStudent }
  );
  assert.equal(inactiveStudentRes.status, 403);
  assert.equal(inactiveStudentRes.data.code, "INACTIVE_STUDENT");

  // 8. Suspended student login denied
  const suspendedStudentRes = await apiRequest(
    instA.institute,
    "/api/live-classes/student",
    { token: instA.tokens.suspendedStudent }
  );
  assert.equal(suspendedStudentRes.status, 403);

  // 14. Existing staff/admin workflow separation preserved
  const adminOnStudentRoute = await apiRequest(
    instA.institute,
    "/api/live-classes/student",
    { token: instA.tokens.admin }
  );
  assert.equal(adminOnStudentRoute.status, 403);

  const facultyOnStudentRoute = await apiRequest(
    instA.institute,
    "/api/live-classes/student",
    { token: instA.tokens.faculty }
  );
  assert.equal(facultyOnStudentRoute.status, 403);

  const studentOnFacultyRoute = await apiRequest(
    instA.institute,
    "/api/live-classes",
    { token: instA.tokens.multiStudent }
  );
  assert.equal(studentOnFacultyRoute.status, 403);
});

test("Phase 6: Student Google Meet join authorization, status/provider guards, URI validation, and isolation", async () => {
  const now = Date.now();
  const makeGoogleMeetFields = (suffix, overrides = {}) => ({
    spaceName: `spaces/studentJoinSpace${suffix}`,
    meetingUri: `https://meet.google.com/joi-nstu-00${suffix}`,
    meetingCode: `joi-nstu-00${suffix}`,
    accessType: "TRUSTED",
    provisioningStatus: "ready",
    provisionRequestId: `gm_req_join_secret_${suffix}`,
    provisionedAt: new Date(),
    ...overrides,
  });

  const [
    liveMeetClass,
    scheduledMeetClass,
    completedMeetClass,
    cancelledMeetClass,
    draftMeetClass,
    otherBatchLiveClass,
    liveJitsiClass,
    unprovisionedLiveClass,
    invalidUriLiveClass,
    emptyUriLiveClass,
    instBLiveClass,
  ] = await Promise.all([
    LiveClass.create({
      instituteId: instA.institute._id,
      title: "Phase 6 Live Joinable Class",
      course_id: instA.course1._id,
      subject_id: instA.subject._id,
      batch_id: instA.batch1._id,
      facultyId: instA.facultyUser._id,
      scheduledStartAt: new Date(now - 5 * 60 * 1000),
      scheduledEndAt: new Date(now + 55 * 60 * 1000),
      actualStartedAt: new Date(now - 4 * 60 * 1000),
      status: "Live",
      provider: "google_meet",
      googleMeet: makeGoogleMeetFields("1"),
      createdBy: instA.adminUser._id,
    }),
    LiveClass.create({
      instituteId: instA.institute._id,
      title: "Phase 6 Scheduled Class",
      course_id: instA.course1._id,
      batch_id: instA.batch1._id,
      facultyId: instA.facultyUser._id,
      scheduledStartAt: new Date(now + 2 * 60 * 60 * 1000),
      scheduledEndAt: new Date(now + 3 * 60 * 60 * 1000),
      status: "Scheduled",
      provider: "google_meet",
      googleMeet: makeGoogleMeetFields("2"),
      createdBy: instA.adminUser._id,
    }),
    LiveClass.create({
      instituteId: instA.institute._id,
      title: "Phase 6 Completed Class",
      course_id: instA.course1._id,
      batch_id: instA.batch1._id,
      facultyId: instA.facultyUser._id,
      scheduledStartAt: new Date(now - 3 * 60 * 60 * 1000),
      scheduledEndAt: new Date(now - 2 * 60 * 60 * 1000),
      actualStartedAt: new Date(now - 3 * 60 * 60 * 1000),
      actualEndedAt: new Date(now - 2 * 60 * 60 * 1000),
      status: "Completed",
      provider: "google_meet",
      googleMeet: makeGoogleMeetFields("3"),
      createdBy: instA.adminUser._id,
    }),
    LiveClass.create({
      instituteId: instA.institute._id,
      title: "Phase 6 Cancelled Class",
      course_id: instA.course1._id,
      batch_id: instA.batch1._id,
      facultyId: instA.facultyUser._id,
      scheduledStartAt: new Date(now + 4 * 60 * 60 * 1000),
      scheduledEndAt: new Date(now + 5 * 60 * 60 * 1000),
      status: "Cancelled",
      cancellationReason: "Weather closure",
      cancelledAt: new Date(),
      provider: "google_meet",
      createdBy: instA.adminUser._id,
    }),
    LiveClass.create({
      instituteId: instA.institute._id,
      title: "Phase 6 Draft Class",
      course_id: instA.course1._id,
      batch_id: instA.batch1._id,
      facultyId: instA.facultyUser._id,
      scheduledStartAt: new Date(now + 6 * 60 * 60 * 1000),
      scheduledEndAt: new Date(now + 7 * 60 * 60 * 1000),
      status: "Draft",
      provider: "google_meet",
      createdBy: instA.adminUser._id,
    }),
    LiveClass.create({
      instituteId: instA.institute._id,
      title: "Phase 6 Other Batch Live Class",
      course_id: instA.course1._id,
      batch_id: instA.batchOther._id,
      facultyId: instA.facultyUser._id,
      scheduledStartAt: new Date(now - 5 * 60 * 1000),
      scheduledEndAt: new Date(now + 55 * 60 * 1000),
      actualStartedAt: new Date(now - 4 * 60 * 1000),
      status: "Live",
      provider: "google_meet",
      googleMeet: makeGoogleMeetFields("4"),
      createdBy: instA.adminUser._id,
    }),
    LiveClass.create({
      instituteId: instA.institute._id,
      title: "Phase 6 Legacy Jitsi Live Class",
      course_id: instA.course1._id,
      batch_id: instA.batch1._id,
      facultyId: instA.facultyUser._id,
      scheduledStartAt: new Date(now - 5 * 60 * 1000),
      scheduledEndAt: new Date(now + 55 * 60 * 1000),
      status: "Live",
      provider: "jitsi",
      providerRoomId: `ems_lc_${crypto.randomBytes(16).toString("hex")}`,
      createdBy: instA.adminUser._id,
    }),
    LiveClass.create({
      instituteId: instA.institute._id,
      title: "Phase 6 Unprovisioned Live Class",
      course_id: instA.course1._id,
      batch_id: instA.batch1._id,
      facultyId: instA.facultyUser._id,
      scheduledStartAt: new Date(now - 5 * 60 * 1000),
      scheduledEndAt: new Date(now + 55 * 60 * 1000),
      status: "Live",
      provider: "google_meet",
      googleMeet: { provisioningStatus: "not_started" },
      createdBy: instA.adminUser._id,
    }),
    LiveClass.create({
      instituteId: instA.institute._id,
      title: "Phase 6 Invalid URI Live Class",
      course_id: instA.course1._id,
      batch_id: instA.batch1._id,
      facultyId: instA.facultyUser._id,
      scheduledStartAt: new Date(now - 5 * 60 * 1000),
      scheduledEndAt: new Date(now + 55 * 60 * 1000),
      status: "Live",
      provider: "google_meet",
      googleMeet: makeGoogleMeetFields("5", {
        meetingUri: "https://evil.example.com/meet.google.com/abc-defg-hij",
      }),
      createdBy: instA.adminUser._id,
    }),
    LiveClass.create({
      instituteId: instA.institute._id,
      title: "Phase 6 Empty URI Live Class",
      course_id: instA.course1._id,
      batch_id: instA.batch1._id,
      facultyId: instA.facultyUser._id,
      scheduledStartAt: new Date(now - 5 * 60 * 1000),
      scheduledEndAt: new Date(now + 55 * 60 * 1000),
      status: "Live",
      provider: "google_meet",
      googleMeet: makeGoogleMeetFields("6", { meetingUri: "" }),
      createdBy: instA.adminUser._id,
    }),
    LiveClass.create({
      instituteId: instB.institute._id,
      title: "Phase 6 Institute B Live Class",
      course_id: instB.course1._id,
      batch_id: instB.batch1._id,
      facultyId: instB.facultyUser._id,
      scheduledStartAt: new Date(now - 5 * 60 * 1000),
      scheduledEndAt: new Date(now + 55 * 60 * 1000),
      status: "Live",
      provider: "google_meet",
      googleMeet: makeGoogleMeetFields("7"),
      createdBy: instB.adminUser._id,
    }),
  ]);

  // 1. Eligible student can join Live Google Meet class; returns only authorized meetingUri & zero secrets
  const joinRes = await apiRequest(
    instA.institute,
    `/api/live-classes/student/${liveMeetClass._id}/join`,
    {
      method: "POST",
      token: instA.tokens.multiStudent,
      body: { meetingUri: "https://meet.google.com/spoof-attempt" },
    }
  );
  assert.equal(joinRes.status, 200);
  assert.equal(
    joinRes.data.data.meetingSession.meetingUri,
    "https://meet.google.com/joi-nstu-001"
  );
  assert.equal(joinRes.data.data.meetingSession.provider, "google_meet");
  assert.equal(joinRes.data.data.meetingSession.launchMode, "external_tab");
  assert.equal(joinRes.data.data.meetingSession.joinedAs, "student");
  const joinJson = JSON.stringify(joinRes.data);
  assert.ok(!joinJson.includes("spaces/"));
  assert.ok(!joinJson.includes("gm_req_"));
  assert.ok(!joinJson.includes("1//refresh"));
  assert.ok(!joinJson.includes("spoof-attempt"));

  // 14. Student list/summary/detail APIs still NEVER expose meetingUri
  const [listCheck, summaryCheck, detailCheck] = await Promise.all([
    apiRequest(instA.institute, "/api/live-classes/student", {
      token: instA.tokens.multiStudent,
    }),
    apiRequest(instA.institute, "/api/live-classes/student/summary", {
      token: instA.tokens.multiStudent,
    }),
    apiRequest(
      instA.institute,
      `/api/live-classes/student/${liveMeetClass._id}`,
      { token: instA.tokens.multiStudent }
    ),
  ]);
  assert.equal(listCheck.status, 200);
  assert.equal(summaryCheck.status, 200);
  assert.equal(detailCheck.status, 200);
  for (const res of [listCheck, summaryCheck, detailCheck]) {
    const serialized = JSON.stringify(res.data);
    assert.ok(!serialized.includes("meet.google.com"));
    assert.ok(!serialized.includes("meetingUri"));
    assert.ok(!serialized.includes("spaceName"));
    assert.ok(!serialized.includes("meetingCode"));
  }

  // 2. Student without active admission is denied
  const noAdmissionJoin = await apiRequest(
    instA.institute,
    `/api/live-classes/student/${liveMeetClass._id}/join`,
    { method: "POST", token: instA.tokens.droppedOnlyStudent }
  );
  assert.equal(noAdmissionJoin.status, 403);
  assert.equal(noAdmissionJoin.data.code, "ACTIVE_BATCH_ADMISSION_REQUIRED");
  assert.ok(!JSON.stringify(noAdmissionJoin.data).includes("meet.google.com"));

  // 3. Inactive student record is denied
  const inactiveJoin = await apiRequest(
    instA.institute,
    `/api/live-classes/student/${liveMeetClass._id}/join`,
    { method: "POST", token: instA.tokens.inactiveStudent }
  );
  assert.equal(inactiveJoin.status, 403);
  assert.equal(inactiveJoin.data.code, "INACTIVE_STUDENT");

  // 4. Suspended student account is denied
  const suspendedJoin = await apiRequest(
    instA.institute,
    `/api/live-classes/student/${liveMeetClass._id}/join`,
    { method: "POST", token: instA.tokens.suspendedStudent }
  );
  assert.equal(suspendedJoin.status, 403);

  // 5. Cross-institute access is denied
  const crossInstJoin = await apiRequest(
    instA.institute,
    `/api/live-classes/student/${instBLiveClass._id}/join?instituteId=${instB.institute._id}`,
    {
      method: "POST",
      token: instA.tokens.multiStudent,
      headers: { "x-institute-id": String(instB.institute._id) },
    }
  );
  assert.equal(crossInstJoin.status, 404);

  const crossOriginJoin = await apiRequest(
    instB.institute,
    `/api/live-classes/student/${instBLiveClass._id}/join`,
    { method: "POST", token: instA.tokens.multiStudent }
  );
  assert.equal(crossOriginJoin.status, 401);

  // 6. Another student's batch Live class is denied
  const otherBatchJoin = await apiRequest(
    instA.institute,
    `/api/live-classes/student/${otherBatchLiveClass._id}/join`,
    {
      method: "POST",
      token: instA.tokens.multiStudent,
      body: { course_id: String(instA.course1._id), batch_id: String(instA.batch1._id) },
    }
  );
  assert.equal(otherBatchJoin.status, 403);
  assert.equal(otherBatchJoin.data.code, "ACTIVE_BATCH_ADMISSION_REQUIRED");

  // 7-10. Scheduled, Completed, Cancelled, Draft classes cannot be joined
  const scheduledJoin = await apiRequest(
    instA.institute,
    `/api/live-classes/student/${scheduledMeetClass._id}/join`,
    { method: "POST", token: instA.tokens.multiStudent }
  );
  assert.equal(scheduledJoin.status, 409);
  assert.equal(scheduledJoin.data.code, "LIVE_CLASS_NOT_LIVE");

  const completedJoin = await apiRequest(
    instA.institute,
    `/api/live-classes/student/${completedMeetClass._id}/join`,
    { method: "POST", token: instA.tokens.multiStudent }
  );
  assert.equal(completedJoin.status, 400);
  assert.equal(completedJoin.data.code, "LIVE_CLASS_ALREADY_COMPLETED");

  for (const blocked of [cancelledMeetClass, draftMeetClass]) {
    const res = await apiRequest(
      instA.institute,
      `/api/live-classes/student/${blocked._id}/join`,
      { method: "POST", token: instA.tokens.multiStudent }
    );
    assert.equal(res.status, 403);
    assert.equal(res.data.code, "LIVE_CLASS_NOT_ACCESSIBLE");
  }

  // 11. Jitsi class cannot use Google Meet join
  const jitsiJoin = await apiRequest(
    instA.institute,
    `/api/live-classes/student/${liveJitsiClass._id}/join`,
    { method: "POST", token: instA.tokens.multiStudent }
  );
  assert.equal(jitsiJoin.status, 400);
  assert.equal(
    jitsiJoin.data.code,
    "UNSUPPORTED_PROVIDER_FOR_GOOGLE_MEET_SESSION"
  );

  // 12. Unprovisioned Google Meet class is denied
  const unprovisionedJoin = await apiRequest(
    instA.institute,
    `/api/live-classes/student/${unprovisionedLiveClass._id}/join`,
    { method: "POST", token: instA.tokens.multiStudent }
  );
  assert.equal(unprovisionedJoin.status, 409);
  assert.equal(unprovisionedJoin.data.code, "GOOGLE_MEET_NOT_PROVISIONED");

  // 13. Missing or invalid meeting URI is denied
  for (const brokenClass of [invalidUriLiveClass, emptyUriLiveClass]) {
    const res = await apiRequest(
      instA.institute,
      `/api/live-classes/student/${brokenClass._id}/join`,
      { method: "POST", token: instA.tokens.multiStudent }
    );
    assert.equal(res.status, 409);
    assert.equal(res.data.code, "INVALID_GOOGLE_MEET_URI");
    assert.ok(!JSON.stringify(res.data).includes("evil.example.com"));
  }

  // 15. Admin & staff cannot call student join endpoint
  for (const nonStudentToken of [instA.tokens.admin, instA.tokens.faculty]) {
    const res = await apiRequest(
      instA.institute,
      `/api/live-classes/student/${liveMeetClass._id}/join`,
      { method: "POST", token: nonStudentToken }
    );
    assert.equal(res.status, 403);
  }
});
