import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, beforeEach, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_alert_notice_test_${runId}`;
const mongodbUri =
  process.env.EMS_ALERT_NOTICE_TEST_URI ||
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
    /^ems_alert_notice_test_[a-z0-9_]+$/i.test(dbName),
    "Integration tests require a dedicated ems_alert_notice_test_* database."
  );
  return dbName;
};

assertIsolatedTestUri(mongodbUri);
process.env.MONGO_URI = mongodbUri;
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = `access-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.JWT_REFRESH_SECRET = `refresh-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.JWT_ACCESS_EXPIRES_IN = "15m";
process.env.JWT_REFRESH_EXPIRES_IN = "1h";
delete process.env.EMS_DEV_INSTITUTE_ID;
delete process.env.CLOUDINARY_CLOUD_NAME;
delete process.env.CLOUDINARY_API_KEY;
delete process.env.CLOUDINARY_API_SECRET;
delete process.env.CLOUDINARY_URL;

const makePngBuffer = (extraBytes = 32) =>
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(extraBytes, 0x42),
  ]);

const makeWebpBuffer = (extraBytes = 32) =>
  Buffer.concat([
    Buffer.from("RIFF"),
    Buffer.from([0x2c, 0x00, 0x00, 0x00]),
    Buffer.from("WEBP"),
    Buffer.alloc(extraBytes, 0x55),
  ]);

let mongoose;
let server;
let baseUrl;
let Institute;
let User;
let Student;
let AlertNotice;
let AlertNoticeDismissal;
let storageService;
let bundles;
let tokens;

let cloudCalls;

const installMockCloudClient = () => {
  let seq = 0;
  cloudCalls = {
    uploads: [],
    destroys: [],
    events: [],
  };

  storageService.setAlertNoticeStorageClient({
    uploadBuffer: async ({ folder, publicId, mimetype }) => {
      seq += 1;
      const fullId = `${folder}/${publicId}-${seq}`;
      const ext = mimetype === "image/webp" ? "webp" : "png";
      const secureUrl = `https://res.cloudinary.com/test-cloud/image/upload/v${seq}/${fullId}.${ext}`;
      cloudCalls.uploads.push({ fullId, secureUrl, mimetype });
      cloudCalls.events.push(`upload:${fullId}`);
      return {
        secure_url: secureUrl,
        public_id: fullId,
      };
    },
    destroyPublicId: async (publicId) => {
      cloudCalls.destroys.push(publicId);
      cloudCalls.events.push(`destroy:${publicId}`);
      return { result: "ok" };
    },
  });
};

const request = async (
  institute,
  route,
  { token, method = "GET", body, form, headers = {}, origin = true } = {}
) => {
  const requestHeaders = { ...headers };
  if (origin) requestHeaders.origin = `http://${institute.domain}`;
  if (token) requestHeaders.authorization = `Bearer ${token}`;

  let payload;
  if (form) {
    payload = form;
  } else if (body !== undefined) {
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

  return { status: response.status, data, response };
};

const login = async (bundle, role, user) => {
  const password =
    role === "admin" ? "TestAdminPassword!234" : "TestStudentPassword!234";
  const response = await request(bundle.institute, "/api/auth/login", {
    method: "POST",
    body: { email: user.email, password, role },
  });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  return response.data.data.accessToken;
};

const makeBundle = async (key) => {
  const institute = await Institute.create({
    name: `Alert Notice Institute ${key} ${runId}`,
    slug: `alert-test-${key}-${domainRunId}`,
    contactEmail: `${key}-${runId}@test.invalid`,
    databaseName: `shared-db-alert-${key}-${runId}`,
    domain: `${key}-${domainRunId}.test.invalid`,
    status: "active",
    provisioningStatus: "ready",
  });

  const adminUser = await User.create({
    name: `Admin ${key}`,
    email: `admin-${key}-${runId}@test.invalid`,
    password: "TestAdminPassword!234",
    role: "admin",
    status: "active",
    instituteId: institute._id,
  });

  const student = await Student.create({
    rollNo: `AN-${key}-${runId}`,
    firstName: `Student${key}`,
    surname: "Notice",
    mobile: `900001${key === "a" ? "0001" : "0002"}`,
    email: `student-${key}-${runId}@test.invalid`,
    status: "active",
    instituteId: institute._id,
  });

  const studentUser = await User.create({
    name: `Student ${key}`,
    email: `student-login-${key}-${runId}@test.invalid`,
    password: "TestStudentPassword!234",
    role: "student",
    status: "active",
    studentRecord: student._id,
    instituteId: institute._id,
  });

  return { institute, adminUser, student, studentUser };
};

before(async () => {
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(mongodbUri, { serverSelectionTimeoutMS: 5000 });

  const getInstituteModel = (await import("../src/models/Institute.js")).default;
  Institute = getInstituteModel(mongoose.connection);
  User = (await import("../src/models/User.js")).default;
  Student = (await import("../src/models/Student.js")).default;
  AlertNotice = (await import("../src/models/AlertNotice.js")).default;
  AlertNoticeDismissal = (await import("../src/models/AlertNoticeDismissal.js")).default;
  storageService = await import("../src/services/alertNoticeStorage.service.js");

  const app = (await import("../src/app.js")).default;
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  bundles = {
    a: await makeBundle("a"),
    b: await makeBundle("b"),
  };

  tokens = {
    aAdmin: await login(bundles.a, "admin", bundles.a.adminUser),
    aStudent: await login(bundles.a, "student", bundles.a.studentUser),
    bAdmin: await login(bundles.b, "admin", bundles.b.adminUser),
    bStudent: await login(bundles.b, "student", bundles.b.studentUser),
  };
});

beforeEach(async () => {
  await AlertNotice.deleteMany({});
  await AlertNoticeDismissal.deleteMany({});
  installMockCloudClient();
});

after(async () => {
  storageService?.resetAlertNoticeStorageClient();
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (mongoose?.connection?.readyState === 1) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

test("enforces role restrictions and authentication on alert notice endpoints", async () => {
  const unauthAdmin = await request(bundles.a.institute, "/api/alert-notices/admin");
  assert.equal(unauthAdmin.status, 401);

  const studentAsAdmin = await request(bundles.a.institute, "/api/alert-notices/admin", {
    token: tokens.aStudent,
  });
  assert.equal(studentAsAdmin.status, 403);

  const adminAsStudent = await request(
    bundles.a.institute,
    "/api/alert-notices/student/active",
    { token: tokens.aAdmin }
  );
  assert.equal(adminAsStudent.status, 403);
});

test("returns 503 and creates no record when Cloudinary credentials are missing", async () => {
  storageService.resetAlertNoticeStorageClient();

  const form = new FormData();
  form.append("title", "Unconfigured Cloud Upload");
  form.append("startAt", new Date(Date.now() - 60_000).toISOString());
  form.append("status", "Active");
  form.append(
    "noticeImage",
    new Blob([makePngBuffer()], { type: "image/png" }),
    "notice.png"
  );

  const res = await request(bundles.a.institute, "/api/alert-notices/admin", {
    token: tokens.aAdmin,
    method: "POST",
    form,
  });

  assert.equal(res.status, 503);
  assert.equal(await AlertNotice.countDocuments({}), 0);
});

test("admin creates notice with HTTPS cloud image, ignores spoofed instituteId, and student sees identical URL", async () => {
  const form = new FormData();
  form.append("title", "Semester Schedule Notice");
  form.append("startAt", new Date(Date.now() - 60_000).toISOString());
  form.append("endAt", new Date(Date.now() + 3600_000).toISOString());
  form.append("status", "Active");
  // Spoofed instituteId must be ignored in favor of req.institute.instituteId.
  form.append("instituteId", String(bundles.b.institute._id));
  form.append(
    "noticeImage",
    new Blob([makePngBuffer()], { type: "image/png" }),
    "schedule.png"
  );

  const createRes = await request(bundles.a.institute, "/api/alert-notices/admin", {
    token: tokens.aAdmin,
    method: "POST",
    form,
  });

  assert.equal(createRes.status, 201, JSON.stringify(createRes.data));
  const created = createRes.data.data;
  assert.ok(created.image.startsWith("https://res.cloudinary.com/"));
  assert.ok(created.imagePublicId);
  assert.equal(created.imageStorageProvider, "cloudinary");
  assert.equal(String(created.instituteId), String(bundles.a.institute._id));

  const adminList = await request(bundles.a.institute, "/api/alert-notices/admin", {
    token: tokens.aAdmin,
  });
  assert.equal(adminList.status, 200);
  assert.equal(adminList.data.data.length, 1);
  assert.equal(adminList.data.data[0].image, created.image);

  const studentActive = await request(
    bundles.a.institute,
    "/api/alert-notices/student/active",
    { token: tokens.aStudent }
  );
  assert.equal(studentActive.status, 200);
  assert.equal(studentActive.data.data.length, 1);
  assert.equal(studentActive.data.data[0].title, "Semester Schedule Notice");
  assert.equal(studentActive.data.data[0].image, created.image);

  // Institute B cannot see Institute A's notice.
  const otherAdminList = await request(bundles.b.institute, "/api/alert-notices/admin", {
    token: tokens.bAdmin,
  });
  assert.equal(otherAdminList.status, 200);
  assert.equal(otherAdminList.data.data.length, 0);

  const otherStudentActive = await request(
    bundles.b.institute,
    "/api/alert-notices/student/active",
    { token: tokens.bStudent }
  );
  assert.equal(otherStudentActive.status, 200);
  assert.equal(otherStudentActive.data.data.length, 0);
});

test("rejects invalid MIME types, spoofed buffers, and oversized images without uploading", async () => {
  const badMimeForm = new FormData();
  badMimeForm.append("title", "Bad Mime");
  badMimeForm.append("startAt", new Date().toISOString());
  badMimeForm.append(
    "noticeImage",
    new Blob([Buffer.from("hello")], { type: "text/plain" }),
    "bad.txt"
  );
  const badMimeRes = await request(bundles.a.institute, "/api/alert-notices/admin", {
    token: tokens.aAdmin,
    method: "POST",
    form: badMimeForm,
  });
  assert.equal(badMimeRes.status, 400);

  const spoofedForm = new FormData();
  spoofedForm.append("title", "Spoofed PNG");
  spoofedForm.append("startAt", new Date().toISOString());
  spoofedForm.append(
    "noticeImage",
    new Blob([Buffer.from("not actually a png")], { type: "image/png" }),
    "fake.png"
  );
  const spoofedRes = await request(bundles.a.institute, "/api/alert-notices/admin", {
    token: tokens.aAdmin,
    method: "POST",
    form: spoofedForm,
  });
  assert.equal(spoofedRes.status, 400);

  const oversizedForm = new FormData();
  oversizedForm.append("title", "Too Big");
  oversizedForm.append("startAt", new Date().toISOString());
  oversizedForm.append(
    "noticeImage",
    new Blob([makePngBuffer(8 * 1024 * 1024 + 100)], { type: "image/png" }),
    "big.png"
  );
  const oversizedRes = await request(bundles.a.institute, "/api/alert-notices/admin", {
    token: tokens.aAdmin,
    method: "POST",
    form: oversizedForm,
  });
  assert.equal(oversizedRes.status, 413);

  assert.equal(cloudCalls.uploads.length, 0);
});

test("cleans up uploaded cloud image if database insert fails during create", async () => {
  const originalCreate = AlertNotice.create.bind(AlertNotice);
  AlertNotice.create = async () => {
    throw new Error("Simulated DB insert failure");
  };

  try {
    const form = new FormData();
    form.append("title", "Rollback Create");
    form.append("startAt", new Date().toISOString());
    form.append(
      "noticeImage",
      new Blob([makePngBuffer()], { type: "image/png" }),
      "rollback.png"
    );

    const res = await request(bundles.a.institute, "/api/alert-notices/admin", {
      token: tokens.aAdmin,
      method: "POST",
      form,
    });

    assert.equal(res.status, 500);
    assert.equal(cloudCalls.uploads.length, 1);
    assert.deepEqual(cloudCalls.destroys, [cloudCalls.uploads[0].fullId]);
  } finally {
    AlertNotice.create = originalCreate;
  }
});

test("update replaces cloud image only after DB save succeeds and preserves old image on DB save failure", async () => {
  const createForm = new FormData();
  createForm.append("title", "Initial Notice");
  createForm.append("startAt", new Date(Date.now() - 60_000).toISOString());
  createForm.append("status", "Active");
  createForm.append(
    "noticeImage",
    new Blob([makePngBuffer()], { type: "image/png" }),
    "initial.png"
  );

  const createdRes = await request(bundles.a.institute, "/api/alert-notices/admin", {
    token: tokens.aAdmin,
    method: "POST",
    form: createForm,
  });
  assert.equal(createdRes.status, 201);
  const noticeId = createdRes.data.data._id;
  const originalPublicId = createdRes.data.data.imagePublicId;
  const originalImage = createdRes.data.data.image;

  // 1. Simulate DB save failure during replacement update -> new image destroyed, old image preserved.
  const originalSave = AlertNotice.prototype.save;
  AlertNotice.prototype.save = async function failingSave() {
    throw new Error("Simulated save failure");
  };

  try {
    const failedUpdateForm = new FormData();
    failedUpdateForm.append("title", "Should Rollback");
    failedUpdateForm.append("startAt", new Date(Date.now() - 60_000).toISOString());
    failedUpdateForm.append("status", "Active");
    failedUpdateForm.append(
      "noticeImage",
      new Blob([makeWebpBuffer()], { type: "image/webp" }),
      "replacement-fail.webp"
    );

    const failedUpdate = await request(
      bundles.a.institute,
      `/api/alert-notices/admin/${noticeId}`,
      { token: tokens.aAdmin, method: "PUT", form: failedUpdateForm }
    );
    assert.equal(failedUpdate.status, 500);
    assert.equal(cloudCalls.uploads.length, 2);
    assert.deepEqual(cloudCalls.destroys, [cloudCalls.uploads[1].fullId]);

    const afterFailedUpdate = await AlertNotice.findById(noticeId).lean();
    assert.equal(afterFailedUpdate.image, originalImage);
    assert.equal(afterFailedUpdate.imagePublicId, originalPublicId);
  } finally {
    AlertNotice.prototype.save = originalSave;
  }

  // 2. Successful replacement update -> uploads new image, saves DB, then destroys original image.
  const successUpdateForm = new FormData();
  successUpdateForm.append("title", "Updated Notice");
  successUpdateForm.append("startAt", new Date(Date.now() - 60_000).toISOString());
  successUpdateForm.append("status", "Active");
  successUpdateForm.append(
    "noticeImage",
    new Blob([makeWebpBuffer()], { type: "image/webp" }),
    "replacement-ok.webp"
  );

  const updateRes = await request(
    bundles.a.institute,
    `/api/alert-notices/admin/${noticeId}`,
    { token: tokens.aAdmin, method: "PUT", form: successUpdateForm }
  );
  assert.equal(updateRes.status, 200, JSON.stringify(updateRes.data));
  const newPublicId = updateRes.data.data.imagePublicId;
  assert.notEqual(newPublicId, originalPublicId);
  assert.ok(updateRes.data.data.image.startsWith("https://res.cloudinary.com/"));
  assert.equal(cloudCalls.destroys.at(-1), originalPublicId);

  // 3. Cross-institute admin cannot update or delete Institute A's notice.
  const crossUpdateForm = new FormData();
  crossUpdateForm.append("title", "Hijack");
  const crossUpdate = await request(
    bundles.b.institute,
    `/api/alert-notices/admin/${noticeId}`,
    { token: tokens.bAdmin, method: "PUT", form: crossUpdateForm }
  );
  assert.equal(crossUpdate.status, 404);

  const crossDelete = await request(
    bundles.b.institute,
    `/api/alert-notices/admin/${noticeId}`,
    { token: tokens.bAdmin, method: "DELETE" }
  );
  assert.equal(crossDelete.status, 404);

  // 4. Owner admin deletes notice -> DB record and new cloud image both removed.
  const deleteRes = await request(
    bundles.a.institute,
    `/api/alert-notices/admin/${noticeId}`,
    { token: tokens.aAdmin, method: "DELETE" }
  );
  assert.equal(deleteRes.status, 200);
  assert.equal(cloudCalls.destroys.at(-1), newPublicId);
  assert.equal(await AlertNotice.findById(noticeId), null);
});

test("preserves backward compatibility for legacy relative and existing HTTPS notice records and student date filtering", async () => {
  const now = Date.now();
  await AlertNotice.create([
    {
      instituteId: bundles.a.institute._id,
      title: "Legacy Relative Notice",
      image: "/uploads/alert-notices/legacy-notice.png",
      startAt: new Date(now - 60_000),
      endAt: null,
      status: "Active",
      audience: "all",
      createdBy: bundles.a.adminUser._id,
    },
    {
      instituteId: bundles.a.institute._id,
      title: "Future Scheduled Notice",
      image: "https://res.cloudinary.com/test-cloud/image/upload/v1/future.png",
      startAt: new Date(now + 3600_000),
      endAt: null,
      status: "Active",
      audience: "all",
      createdBy: bundles.a.adminUser._id,
    },
    {
      instituteId: bundles.a.institute._id,
      title: "Expired Notice",
      image: "https://res.cloudinary.com/test-cloud/image/upload/v1/expired.png",
      startAt: new Date(now - 7200_000),
      endAt: new Date(now - 60_000),
      status: "Active",
      audience: "all",
      createdBy: bundles.a.adminUser._id,
    },
    {
      instituteId: bundles.a.institute._id,
      title: "Inactive Notice",
      image: "https://res.cloudinary.com/test-cloud/image/upload/v1/inactive.png",
      startAt: new Date(now - 60_000),
      endAt: null,
      status: "Inactive",
      audience: "all",
      createdBy: bundles.a.adminUser._id,
    },
  ]);

  const studentRes = await request(
    bundles.a.institute,
    "/api/alert-notices/student/active",
    { token: tokens.aStudent }
  );
  assert.equal(studentRes.status, 200);
  assert.equal(studentRes.data.data.length, 1);
  assert.equal(studentRes.data.data[0].title, "Legacy Relative Notice");
  assert.equal(
    studentRes.data.data[0].image,
    "/uploads/alert-notices/legacy-notice.png"
  );

  // Deleting a legacy notice with a missing local file still succeeds cleanly.
  const deleteLegacy = await request(
    bundles.a.institute,
    `/api/alert-notices/admin/${studentRes.data.data[0]._id}`,
    { token: tokens.aAdmin, method: "DELETE" }
  );
  assert.equal(deleteLegacy.status, 200);
});
