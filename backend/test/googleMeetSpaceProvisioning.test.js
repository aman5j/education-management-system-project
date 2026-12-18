import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_gmeet_space_test_${runId}`;
const mongodbUri =
  process.env.EMS_GMEET_SPACE_TEST_URI ||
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
    /^ems_gmeet_space_test_[a-z0-9_]+$/i.test(dbName),
    "Tests require a dedicated ems_gmeet_space_test_* database."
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
let mockGoogleHandler = null;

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
let GoogleMeetClient;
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
  assert.equal(response.status, 200);
  return response.data.data.accessToken;
};

const makeBundle = async (key, { connectGoogle = true } = {}) => {
  const institute = await Institute.create({
    name: `Space Test Institute ${key} ${runId}`,
    slug: `gmeet-space-${key}-${domainRunId}`,
    contactEmail: `gmeet-space-${key}-${runId}@test.invalid`,
    databaseName: `gmeet-space-db-${key}-${runId}`,
    domain: `gmeet-space-${key}-${domainRunId}.test.invalid`,
    status: "active",
    provisioningStatus: "ready",
  });
  const instituteId = institute._id;
  const password = "StrongTestPassword!234";

  const [roleView, roleManage] = await Promise.all([
    Role.create({
      instituteId,
      name: `gm_view_${key}_${runId}`.toLowerCase(),
      label: "View Only",
      roleType: "staff",
      isSystem: false,
      isActive: true,
      permissions: [PERMISSIONS.LIVE_CLASSES_VIEW],
    }),
    Role.create({
      instituteId,
      name: `gm_manage_${key}_${runId}`.toLowerCase(),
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

  const [adminUser, staffView, staffManager] = await Promise.all([
    User.create({
      instituteId,
      name: `Admin ${key}`,
      email: `gm-admin-${key}-${runId}@test.invalid`,
      password,
      role: "admin",
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Staff View ${key}`,
      email: `gm-view-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleView._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Staff Manage ${key}`,
      email: `gm-manage-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: roleManage._id,
      status: "active",
    }),
  ]);

  if (connectGoogle) {
    const encrypted = encryptToken(`1//refresh-${key}`, { instituteId });
    await GoogleMeetIntegration.create({
      instituteId,
      status: "connected",
      connectedGoogleEmail: `host-${key}@inst-${key}.edu`,
      connectedGoogleSub: `sub-${key}`,
      grantedScopes: ["https://www.googleapis.com/auth/meetings.space.created"],
      ...encrypted,
      connectedBy: adminUser._id,
      connectedAt: new Date(),
    });
  }

  const subject = await Subject.create({
    instituteId,
    subjectName: `Subject ${key}`,
    subjectCode: `GMSUB${key.toUpperCase()}${runId.slice(-4)}`,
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
    staffView: await login(institute, staffView.email, password, "staff"),
    staffManager: await login(institute, staffManager.email, password, "staff"),
  };

  return {
    institute,
    adminUser,
    staffView,
    staffManager,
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
  GoogleMeetClient = await import("../src/services/liveClass/googleMeetClient.service.js");
  ({ encryptToken } = await import("../src/services/liveClass/tokenCrypto.service.js"));
  ({ PERMISSIONS } = await import("../src/constants/permissions.js"));

  await Promise.all([
    LiveClass.init(),
    GoogleMeetIntegration.init(),
    Role.init(),
    Subject.init(),
    Batch.init(),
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

  bundleA = await makeBundle("a", { connectGoogle: true });
  bundleB = await makeBundle("b", { connectGoogle: false });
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

test("1-3. googleMeetClient handles success, API errors (401/403/429/5xx/malformed), and timeout uncertainty", async () => {
  // 1. Successful creation
  const created = await GoogleMeetClient.createMeetSpace(
    { accessToken: "ya29.test-access", accessType: "OPEN" },
    {
      fetchImpl: async (url, opts) => {
        assert.equal(url, GoogleMeetClient.GOOGLE_MEET_SPACES_ENDPOINT);
        assert.equal(opts.headers.Authorization, "Bearer ya29.test-access");
        assert.deepEqual(JSON.parse(opts.body), { config: { accessType: "OPEN" } });
        return {
          ok: true,
          status: 200,
          async text() {
            return JSON.stringify({
              name: "spaces/testSpace123",
              meetingUri: "https://meet.google.com/abc-mnop-xyz",
              meetingCode: "abc-mnop-xyz",
              config: { accessType: "OPEN" },
            });
          },
        };
      },
    }
  );
  assert.equal(created.spaceName, "spaces/testSpace123");
  assert.equal(created.meetingUri, "https://meet.google.com/abc-mnop-xyz");
  assert.equal(created.meetingCode, "abc-mnop-xyz");
  assert.equal(created.accessType, "OPEN");

  // 2. Definite errors: 401, 403, 429
  await assert.rejects(
    GoogleMeetClient.createMeetSpace(
      { accessToken: "ya29.bad" },
      {
        fetchImpl: async () => ({
          ok: false,
          status: 401,
          async text() {
            return JSON.stringify({ error: { message: "Invalid Credentials" } });
          },
        }),
      }
    ),
    (err) =>
      err.code === "GOOGLE_MEET_RECONNECT_REQUIRED" &&
      err.outcomeCertainty === "definite_failure"
  );

  await assert.rejects(
    GoogleMeetClient.createMeetSpace(
      { accessToken: "ya29.quota" },
      {
        fetchImpl: async () => ({
          ok: false,
          status: 429,
          async text() {
            return JSON.stringify({ error: { status: "RESOURCE_EXHAUSTED" } });
          },
        }),
      }
    ),
    (err) =>
      err.code === "GOOGLE_MEET_QUOTA_EXCEEDED" &&
      err.outcomeCertainty === "definite_failure"
  );

  await assert.rejects(
    GoogleMeetClient.createMeetSpace(
      { accessToken: "ya29.forbidden" },
      {
        fetchImpl: async () => ({
          ok: false,
          status: 403,
          async text() {
            return JSON.stringify({ error: { status: "PERMISSION_DENIED" } });
          },
        }),
      }
    ),
    (err) =>
      err.code === "GOOGLE_MEET_FORBIDDEN" &&
      err.outcomeCertainty === "definite_failure"
  );

  // Uncertain outcomes: 5xx, malformed 2xx, missing URI, timeout
  await assert.rejects(
    GoogleMeetClient.createMeetSpace(
      { accessToken: "ya29.500" },
      {
        fetchImpl: async () => ({
          ok: false,
          status: 503,
          async text() {
            return JSON.stringify({ error: { message: "Backend Error" } });
          },
        }),
      }
    ),
    (err) =>
      err.code === "GOOGLE_MEET_PROVISIONING_UNKNOWN" &&
      err.outcomeCertainty === "uncertain"
  );

  await assert.rejects(
    GoogleMeetClient.createMeetSpace(
      { accessToken: "ya29.malformed" },
      {
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          async text() {
            return JSON.stringify({ name: "spaces/missingUri" });
          },
        }),
      }
    ),
    (err) =>
      err.code === "GOOGLE_MEET_PROVISIONING_UNKNOWN" &&
      err.outcomeCertainty === "uncertain"
  );

  await assert.rejects(
    GoogleMeetClient.createMeetSpace(
      { accessToken: "ya29.timeout" },
      {
        timeoutMs: 25,
        fetchImpl: (_url, opts) =>
          new Promise((_, reject) => {
            opts.signal.addEventListener("abort", () => {
              const err = new Error("Aborted");
              err.name = "AbortError";
              reject(err);
            });
          }),
      }
    ),
    (err) =>
      err.code === "GOOGLE_MEET_PROVISIONING_UNKNOWN" &&
      err.outcomeCertainty === "uncertain"
  );
});

test("4-10, 15-16. Default provider, schema/index compatibility, draft vs schedule provisioning, reuse, isolation, and meetingUri protection", async () => {
  let googleCreateCalls = 0;
  let tokenRefreshCalls = 0;

  mockGoogleHandler = async (target, opts) => {
    if (target.startsWith("https://oauth2.googleapis.com/token")) {
      tokenRefreshCalls += 1;
      assert.ok(opts.body.includes("refresh_token=1%2F%2Frefresh-a"));
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({ access_token: "ya29.inst-a-token" });
        },
      };
    }
    if (target.startsWith("https://meet.googleapis.com/v2/spaces")) {
      googleCreateCalls += 1;
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            name: `spaces/space-${googleCreateCalls}`,
            meetingUri: `https://meet.google.com/aaa-bbbb-00${googleCreateCalls}`,
            meetingCode: `aaa-bbbb-00${googleCreateCalls}`,
            config: { accessType: "TRUSTED" },
          });
        },
      };
    }
    throw new Error(`Unexpected URL: ${target}`);
  };

  // 5 & 7. New POST /api/live-classes creates manual class without calling Google APIs
  const manualCreateRes = await apiRequest(bundleA.institute, "/api/live-classes", {
    method: "POST",
    token: bundleA.tokens.admin,
    body: {
      provider: "jitsi",
      providerRoomId: "spoofed_room_id_123456",
      googleMeet: {
        spaceName: "spaces/spoofed",
        meetingUri: "https://meet.google.com/spoofed",
        provisioningStatus: "ready",
      },
      title: "Manual Create Skips Google Provisioning",
      course_id: String(bundleA.course._id),
      subject_id: String(bundleA.subject._id),
      batch_id: String(bundleA.batch._id),
      meetingPlatform: "google_meet",
      meetingUrl: "https://meet.google.com/man-ual0-001",
      scheduledStartAt: "2026-12-30T07:00:00.000Z",
      scheduledEndAt: "2026-12-30T08:00:00.000Z",
      status: "Scheduled",
    },
  });
  assert.equal(manualCreateRes.status, 201);
  assert.equal(manualCreateRes.data.data.liveClass.meetingMode, "manual");
  assert.equal(googleCreateCalls, 0);

  // Legacy Google Meet draft record (pre-manual compatibility)
  const legacyDraftDoc = await LiveClass.create({
    instituteId: bundleA.institute._id,
    title: "Google Meet Legacy Draft",
    course_id: bundleA.course._id,
    subject_id: bundleA.subject._id,
    batch_id: bundleA.batch._id,
    facultyId: bundleA.adminUser._id,
    scheduledStartAt: new Date("2026-12-30T09:00:00.000Z"),
    scheduledEndAt: new Date("2026-12-30T10:00:00.000Z"),
    status: "Draft",
    provider: "google_meet",
    createdBy: bundleA.adminUser._id,
  });
  const draftClass = { id: String(legacyDraftDoc._id) };
  assert.equal(legacyDraftDoc.provider, "google_meet");
  assert.equal(legacyDraftDoc.googleMeet.provisioningStatus, "not_started");
  assert.equal(googleCreateCalls, 0);

  // 8. Scheduling Draft provisions Google Meet space and hides meetingUri from API response
  const scheduleRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${draftClass.id}/schedule`,
    {
      method: "PATCH",
      token: bundleA.tokens.admin,
    }
  );
  assert.equal(scheduleRes.status, 200);
  const scheduledClass = scheduleRes.data.data.liveClass;
  assert.equal(scheduledClass.status, "Scheduled");
  assert.equal(scheduledClass.meetingProvisioning.status, "ready");
  assert.equal(scheduledClass.meetingProvisioning.hasSpace, true);
  assert.equal(googleCreateCalls, 1);
  assert.equal(tokenRefreshCalls, 1);
  assert.ok(!JSON.stringify(scheduleRes.data).includes("meet.google.com"));
  assert.ok(!JSON.stringify(scheduleRes.data).includes("spaces/space-1"));

  // Confirm meetingUri & spaceName persisted in DB (`select: false` for meetingUri)
  const dbDefault = await LiveClass.findById(draftClass.id).lean();
  assert.equal(dbDefault.googleMeet.spaceName, "spaces/space-1");
  assert.equal(dbDefault.googleMeet.meetingUri, undefined);
  const dbWithUri = await LiveClass.findById(draftClass.id)
    .select("+googleMeet.meetingUri")
    .lean();
  assert.equal(
    dbWithUri.googleMeet.meetingUri,
    "https://meet.google.com/aaa-bbbb-001"
  );

  // 10. Repeated scheduling reuses existing space without calling Google again
  const repeatScheduleRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${draftClass.id}/schedule`,
    {
      method: "PATCH",
      token: bundleA.tokens.admin,
    }
  );
  assert.equal(repeatScheduleRes.status, 200);
  assert.equal(googleCreateCalls, 1);

  // 9. Second legacy Google Meet draft scheduled via PATCH /schedule provisions space
  const legacyDirectDoc = await LiveClass.create({
    instituteId: bundleA.institute._id,
    title: "Legacy Scheduled Meet",
    course_id: bundleA.course._id,
    batch_id: bundleA.batch._id,
    facultyId: bundleA.adminUser._id,
    scheduledStartAt: new Date("2026-12-30T11:00:00.000Z"),
    scheduledEndAt: new Date("2026-12-30T12:00:00.000Z"),
    status: "Draft",
    provider: "google_meet",
    createdBy: bundleA.adminUser._id,
  });
  const directRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${legacyDirectDoc._id}/schedule`,
    {
      method: "PATCH",
      token: bundleA.tokens.admin,
    }
  );
  assert.equal(directRes.status, 200);
  assert.equal(directRes.data.data.liveClass.meetingProvisioning.status, "ready");
  assert.equal(googleCreateCalls, 2);
  assert.ok(!JSON.stringify(directRes.data).includes("meet.google.com"));

  // 16. GET list and GET /:id never expose meetingUri
  const listRes = await apiRequest(bundleA.institute, "/api/live-classes", {
    token: bundleA.tokens.admin,
  });
  assert.equal(listRes.status, 200);
  assert.ok(!JSON.stringify(listRes.data).includes("meet.google.com"));

  const detailRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${draftClass.id}`,
    { token: bundleA.tokens.admin }
  );
  assert.equal(detailRes.status, 200);
  assert.ok(!JSON.stringify(detailRes.data).includes("meet.google.com"));

  // 6. Legacy Jitsi compatibility (read, edit, schedule, cancel)
  const legacyJitsi = await LiveClass.create({
    instituteId: bundleA.institute._id,
    title: "Legacy Jitsi Draft",
    course_id: bundleA.course._id,
    batch_id: bundleA.batch._id,
    facultyId: bundleA.adminUser._id,
    scheduledStartAt: new Date("2026-12-30T13:00:00.000Z"),
    scheduledEndAt: new Date("2026-12-30T14:00:00.000Z"),
    status: "Draft",
    provider: "jitsi",
    createdBy: bundleA.adminUser._id,
  });
  assert.match(legacyJitsi.providerRoomId, /^ems_lc_[a-f0-9]{32}$/);

  const legacyScheduleRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${legacyJitsi._id}/schedule`,
    { method: "PATCH", token: bundleA.tokens.admin }
  );
  assert.equal(legacyScheduleRes.status, 200);
  assert.equal(legacyScheduleRes.data.data.liveClass.provider, "jitsi");
  assert.equal(googleCreateCalls, 2);

  // 4. Schema unique partial index rejects duplicate googleMeet.spaceName in same institute
  await assert.rejects(
    LiveClass.create({
      instituteId: bundleA.institute._id,
      title: "Duplicate Space Name",
      course_id: bundleA.course._id,
      batch_id: bundleA.batch._id,
      facultyId: bundleA.adminUser._id,
      scheduledStartAt: new Date("2026-12-31T09:00:00.000Z"),
      scheduledEndAt: new Date("2026-12-31T10:00:00.000Z"),
      provider: "google_meet",
      googleMeet: {
        spaceName: "spaces/space-1",
        provisioningStatus: "ready",
      },
      createdBy: bundleA.adminUser._id,
    }),
    (err) => err?.code === 11000
  );

  // 15. Cross-institute isolation, disconnected manual create succeeds, & disconnected legacy schedule rejection
  const crossRetryRes = await apiRequest(
    bundleB.institute,
    `/api/live-classes/${draftClass.id}/provision-meeting`,
    { method: "POST", token: bundleB.tokens.admin }
  );
  assert.equal(crossRetryRes.status, 404);

  const disconnectedManualRes = await apiRequest(
    bundleB.institute,
    "/api/live-classes",
    {
      method: "POST",
      token: bundleB.tokens.admin,
      body: {
        title: "Disconnected Institute Manual Class",
        course_id: String(bundleB.course._id),
        batch_id: String(bundleB.batch._id),
        meetingPlatform: "google_meet",
        meetingUrl: "https://meet.google.com/dis-conn-001",
        scheduledStartAt: "2026-12-30T07:00:00.000Z",
        scheduledEndAt: "2026-12-30T08:00:00.000Z",
        status: "Scheduled",
      },
    }
  );
  assert.equal(disconnectedManualRes.status, 201);

  const disconnectedLegacyDoc = await LiveClass.create({
    instituteId: bundleB.institute._id,
    title: "Disconnected Legacy Google Meet Class",
    course_id: bundleB.course._id,
    batch_id: bundleB.batch._id,
    facultyId: bundleB.adminUser._id,
    scheduledStartAt: new Date("2026-12-30T09:00:00.000Z"),
    scheduledEndAt: new Date("2026-12-30T10:00:00.000Z"),
    status: "Draft",
    provider: "google_meet",
    createdBy: bundleB.adminUser._id,
  });

  const disconnectedScheduleRes = await apiRequest(
    bundleB.institute,
    `/api/live-classes/${disconnectedLegacyDoc._id}/schedule`,
    {
      method: "PATCH",
      token: bundleB.tokens.admin,
    }
  );
  assert.equal(disconnectedScheduleRes.status, 412);
  assert.equal(disconnectedScheduleRes.data.code, "GOOGLE_MEET_NOT_CONNECTED");
});

test("11-14. Concurrent duplicate prevention, timeout unknown state, expired-lock safety, and authorized recovery", async () => {
  // Create a legacy Google Meet Draft first, then simulate concurrent provisioning
  const legacyConcDoc = await LiveClass.create({
    instituteId: bundleA.institute._id,
    title: "Concurrency & Recovery Class",
    course_id: bundleA.course._id,
    batch_id: bundleA.batch._id,
    facultyId: bundleA.adminUser._id,
    scheduledStartAt: new Date("2027-01-02T09:00:00.000Z"),
    scheduledEndAt: new Date("2027-01-02T10:00:00.000Z"),
    status: "Scheduled",
    provider: "google_meet",
    createdBy: bundleA.adminUser._id,
  });
  const classId = String(legacyConcDoc._id);

  let spaceApiCalls = 0;
  mockGoogleHandler = async (target) => {
    if (target.startsWith("https://oauth2.googleapis.com/token")) {
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({ access_token: "ya29.concurrent-token" });
        },
      };
    }
    if (target.startsWith("https://meet.googleapis.com/v2/spaces")) {
      spaceApiCalls += 1;
      await new Promise((r) => setTimeout(r, 80));
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            name: "spaces/concurrentSpace1",
            meetingUri: "https://meet.google.com/con-curr-ent",
            meetingCode: "con-curr-ent",
          });
        },
      };
    }
    throw new Error(`Unexpected URL: ${target}`);
  };

  // 11. Two concurrent provisioning requests -> only 1 Google API call
  const [race1, race2] = await Promise.all([
    apiRequest(
      bundleA.institute,
      `/api/live-classes/${classId}/provision-meeting`,
      { method: "POST", token: bundleA.tokens.admin }
    ),
    apiRequest(
      bundleA.institute,
      `/api/live-classes/${classId}/provision-meeting`,
      { method: "POST", token: bundleA.tokens.admin }
    ),
  ]);

  assert.equal(spaceApiCalls, 1);
  const statuses = [race1.status, race2.status].sort();
  assert.deepEqual(statuses, [200, 409]);
  const conflictRes = race1.status === 409 ? race1 : race2;
  assert.equal(conflictRes.data.code, "MEETING_PROVISIONING_IN_PROGRESS");

  // 12-14. Timeout produces `unknown`, expired lock never blindly retries, unauthorized recovery rejected
  const timeoutDraftDoc = await LiveClass.create({
    instituteId: bundleA.institute._id,
    title: "Timeout Recovery Class",
    course_id: bundleA.course._id,
    batch_id: bundleA.batch._id,
    facultyId: bundleA.adminUser._id,
    scheduledStartAt: new Date("2027-01-03T09:00:00.000Z"),
    scheduledEndAt: new Date("2027-01-03T10:00:00.000Z"),
    status: "Draft",
    provider: "google_meet",
    createdBy: bundleA.adminUser._id,
  });
  const timeoutId = String(timeoutDraftDoc._id);

  mockGoogleHandler = async (target) => {
    if (target.startsWith("https://oauth2.googleapis.com/token")) {
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({ access_token: "ya29.timeout-token" });
        },
      };
    }
    if (target.startsWith("https://meet.googleapis.com/v2/spaces")) {
      const err = new Error("Request aborted due to timeout");
      err.name = "AbortError";
      throw err;
    }
    throw new Error(`Unexpected URL: ${target}`);
  };

  const scheduleTimeoutRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${timeoutId}/schedule`,
    { method: "PATCH", token: bundleA.tokens.admin }
  );
  assert.equal(scheduleTimeoutRes.status, 504);
  assert.equal(
    scheduleTimeoutRes.data.code,
    "GOOGLE_MEET_PROVISIONING_UNKNOWN"
  );

  const afterTimeout = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${timeoutId}`,
    { token: bundleA.tokens.admin }
  );
  assert.equal(
    afterTimeout.data.data.liveClass.meetingProvisioning.status,
    "unknown"
  );

  // Even when Google is healthy again, blind retry or expired-lock retry does NOT auto-create
  let recoveryCalls = 0;
  mockGoogleHandler = async (target) => {
    if (target.startsWith("https://oauth2.googleapis.com/token")) {
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({ access_token: "ya29.recovery-token" });
        },
      };
    }
    if (target.startsWith("https://meet.googleapis.com/v2/spaces")) {
      recoveryCalls += 1;
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            name: "spaces/recoveredSpace1",
            meetingUri: "https://meet.google.com/rec-over-ed1",
            meetingCode: "rec-over-ed1",
          });
        },
      };
    }
    throw new Error(`Unexpected URL: ${target}`);
  };

  // Staff without manage cannot retry -> 403
  const viewRetryRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${timeoutId}/provision-meeting`,
    { method: "POST", token: bundleA.tokens.staffView }
  );
  assert.equal(viewRetryRes.status, 403);

  // Staff manager (non-admin) cannot recover an uncertain (`unknown`) provisioning -> 403
  const staffManagerRecoverRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${timeoutId}/provision-meeting`,
    {
      method: "POST",
      token: bundleA.tokens.staffManager,
      body: { confirmOrphanRisk: true },
    }
  );
  assert.equal(staffManagerRecoverRes.status, 403);
  assert.equal(staffManagerRecoverRes.data.code, "ADMIN_RECOVERY_REQUIRED");

  // Admin without explicit confirmOrphanRisk: true -> 400
  const adminNoConfirmRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${timeoutId}/provision-meeting`,
    { method: "POST", token: bundleA.tokens.admin }
  );
  assert.equal(adminNoConfirmRes.status, 400);
  assert.equal(adminNoConfirmRes.data.code, "RECOVERY_CONFIRMATION_REQUIRED");
  assert.equal(recoveryCalls, 0);

  // Simulate expired pending lock (server restart mid-flight) -> normal schedule/retry moves to unknown WITHOUT calling Google!
  await LiveClass.findByIdAndUpdate(timeoutId, {
    $set: {
      "googleMeet.provisioningStatus": "pending",
      "googleMeet.provisionRequestId": "gm_req_crashed_restart",
      "googleMeet.lockExpiresAt": new Date(Date.now() - 5000),
    },
  });

  const expiredLockRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${timeoutId}/schedule`,
    { method: "PATCH", token: bundleA.tokens.admin }
  );
  assert.equal(expiredLockRes.status, 409);
  assert.equal(expiredLockRes.data.code, "GOOGLE_MEET_PROVISIONING_UNKNOWN");
  assert.equal(recoveryCalls, 0);

  // Admin with explicit confirmOrphanRisk: true recovers cleanly
  const adminRecoverRes = await apiRequest(
    bundleA.institute,
    `/api/live-classes/${timeoutId}/provision-meeting`,
    {
      method: "POST",
      token: bundleA.tokens.admin,
      body: { confirmOrphanRisk: true },
    }
  );
  assert.equal(adminRecoverRes.status, 200);
  assert.equal(
    adminRecoverRes.data.data.liveClass.meetingProvisioning.status,
    "ready"
  );
  assert.equal(recoveryCalls, 1);
});
