import dotenv from "dotenv";
import dns from "node:dns";
import http from "node:http";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";

dotenv.config();
dns.setServers(["1.1.1.1", "8.8.8.8"]);
process.env.NODE_ENV = "test";
process.env.PLATFORM_BASE_DOMAIN = "localhost";
process.env.PLATFORM_RESERVED_HOSTS = "";
process.env.TENANT_JWT_ACCESS_SECRET =
  "test-tenant-access-secret-0123456789-abcdef";
process.env.TENANT_JWT_REFRESH_SECRET =
  "test-tenant-refresh-secret-0123456789-abcdef";

const DB = "education_management_system";
const PASSWORD = "HttpAdmission!Pass123";
const tag = crypto.randomBytes(8).toString("hex");
const REQUIRED = [
  "User",
  "Role",
  "Student",
  "Course",
  "Batch",
  "StudentAdmission",
];
let mongoose, server, port;
let records = [];
let beforeCollections = new Set();
let cleanupFailed = false;
let runFailed = false;
const pass = (s) => console.log(`PASS: ${s}`);

const request = ({ hostname, path, method = "GET", body, token }) =>
  new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const headers = { host: hostname };
    if (payload !== null) {
      headers["content-type"] = "application/json";
      headers["content-length"] = Buffer.byteLength(payload);
    }
    if (token) headers.authorization = `Bearer ${token}`;
    const req = http.request(
      { hostname: "127.0.0.1", port, path, method, headers },
      (res) => {
        let raw = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          raw += chunk;
        });
        res.on("end", () => {
          try {
            resolve({
              status: res.statusCode,
              body: raw ? JSON.parse(raw) : null,
            });
          } catch {
            reject(new Error(`Invalid JSON response for ${method} ${path}`));
          }
        });
      }
    );
    req.on("error", reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
const status = (r, n, label) =>
  assert.equal(
    r.status,
    n,
    `${label}: expected ${n}, got ${r.status}; response=${JSON.stringify(r.body)}`
  );
const track = async (Model, data) => {
  const doc = await Model.create(data);
  records.push({ Model, id: doc._id });
  return doc;
};
const account = (User, name, role, assignedRole = null) =>
  track(User, {
    name,
    email: `${name.toLowerCase().replace(/[^a-z0-9]/g, "-")}-${tag}@example.test`,
    password: PASSWORD,
    role,
    status: "active",
    assignedRole,
  });
const addAdmission = (Model, refs, data = {}) =>
  track(Model, {
    student_id: refs.student,
    course_id: refs.course,
    batch_id: refs.batch,
    course_fee: 1000,
    final_amount: 1000,
    admission_date: new Date(),
    status: "Active",
    ...data,
  });

const cleanup = async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
    server = null;
    console.log("CLEANUP: HTTP server closed");
  }
  if (mongoose?.connection?.readyState === 1) {
    for (const item of [...records].reverse()) {
      try {
        const result = await item.Model.deleteOne({ _id: item.id });
        assert.equal(result.deletedCount, 1);
      } catch (error) {
        cleanupFailed = true;
        console.error(
          `CLEANUP FAILED: ${item.Model.modelName} ${item.id}: ${error.message}`
        );
      }
    }
    try {
      const after = new Set(
        (
          await mongoose.connection.db
            .listCollections({}, { nameOnly: true })
            .toArray()
        ).map((x) => x.name)
      );
      const created = [...after].filter((name) => !beforeCollections.has(name));
      const dropped = [...beforeCollections].filter((name) => !after.has(name));
      assert.deepEqual(
        { created, dropped },
        { created: [], dropped: [] },
        `Collection changes detected; created=${created.join(", ")}; dropped=${dropped.join(", ")}`
      );
      console.log(
        "CLEANUP: Collection names unchanged; no collections created or dropped"
      );
    } catch (error) {
      cleanupFailed = true;
      console.error(`CLEANUP FAILED: collection comparison: ${error.message}`);
    }
  }
  if (mongoose) {
    try {
      await mongoose.disconnect();
      console.log("CLEANUP: MongoDB disconnected");
    } catch (error) {
      cleanupFailed = true;
      console.error(`CLEANUP FAILED: MongoDB disconnect: ${error.message}`);
    }
  }
  console.log("CLEANUP: No central Institute records were modified");
};

const run = async () => {
  if (!process.env.MONGO_URI)
    throw new Error("MONGO_URI is missing from backend/.env");
  const [
    { default: express },
    { TENANT_MODEL_REGISTRY: registry },
    { default: getInstituteModel },
    loader,
    factory,
    resolver,
    context,
    auth,
    authorization,
    tenantAuth,
    { default: tenantAuthRoutes },
    admissionRoutes,
  ] = await Promise.all([
    import("express"),
    import("../config/tenantCollectionRegistry.js"),
    import("../models/Institute.js"),
    import("../services/tenantSchemaLoader.js"),
    import("../services/tenantModelFactory.js"),
    import("../middleware/tenantResolver.middleware.js"),
    import("../middleware/tenantModelContext.middleware.js"),
    import("../middleware/tenantAuth.middleware.js"),
    import("../middleware/tenantAuthorization.middleware.js"),
    import("../utils/tenantAuth.js"),
    import("../routes/tenantAuth.routes.js"),
    import("../routes/tenantAdmission.routes.js"),
  ]);
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(process.env.MONGO_URI, {
    autoIndex: false,
    serverSelectionTimeoutMS: 15000,
    connectTimeoutMS: 10000,
  });
  assert.equal(
    mongoose.connection.name,
    DB,
    `Refusing database ${mongoose.connection.name}; expected ${DB}`
  );
  const rows = await mongoose.connection.db
    .listCollections({}, { nameOnly: true })
    .toArray();
  beforeCollections = new Set(rows.map((x) => x.name));
  getInstituteModel(mongoose.connection); // Register only; central data remains read-only.
  const namespaces = new Map();
  for (const name of beforeCollections) {
    const match = name.match(/^(inst_[a-f0-9]{24})_(.+)$/i);
    if (!match) continue;
    if (!namespaces.has(match[1].toLowerCase()))
      namespaces.set(match[1].toLowerCase(), new Set());
    namespaces.get(match[1].toLowerCase()).add(match[2].toLowerCase());
  }
  const tenants = [...namespaces]
    .filter(([, cols]) => REQUIRED.every((m) => cols.has(registry[m])))
    .slice(0, 2)
    .map(([prefix]) => {
      const id = prefix.slice(5);
      return {
        _id: id,
        name: `HTTP Admission ${id.slice(-6)}`,
        slug: `http-adm-${id.slice(-6)}`,
        status: "active",
        provisioningStatus: "ready",
        tenantSchemaVersion: 1,
        collectionPrefix: prefix,
        domain: "",
        domainVerified: false,
      };
    });
  if (tenants.length < 2) {
    console.log(
      "SAFE STOP: Need two existing namespaces with all required collections; inserted nothing"
    );
    return;
  }
  const [a, b] = tenants;
  console.log(`Tenant A: ${a._id} ${a.collectionPrefix}`);
  console.log(`Tenant B: ${b._id} ${b.collectionPrefix}`);
  const definitions = await loader.loadTenantModelDefinitions();
  const A = factory.registerTenantModelSet(mongoose.connection, a, definitions);
  const B = factory.registerTenantModelSet(mongoose.connection, b, definitions);
  for (const tenant of [a, b])
    for (const model of REQUIRED)
      assert.ok(
        beforeCollections.has(`${tenant.collectionPrefix}_${registry[model]}`),
        `SAFE STOP: missing existing collection ${tenant.collectionPrefix}_${registry[model]}`
      );
  pass(
    "Required tenant collections pre-existed; registered tenant models verified"
  );
  const testTenants = [a, b];
  const resolve = resolver.createTenantResolver({
    baseDomain: "localhost",
    reservedHosts: [],
    cacheTtlMs: 0,
    findInstitutes: async (f) =>
      testTenants.filter((t) =>
        f.slug ? t.slug === f.slug : f.domain ? t.domain === f.domain : false
      ),
  });
  const app = express();
  app.use(express.json());
  app.use(
    "/api/tenant/auth",
    resolve,
    context.attachTenantModels,
    tenantAuthRoutes
  );
  app.use(
    "/api/tenant/admissions",
    admissionRoutes.createTenantAdmissionRouter({
      resolveTenantMiddleware: resolve,
      attachTenantModelsMiddleware: context.attachTenantModels,
      authenticateTenantMiddleware: auth.authenticateTenant,
      requirePermissionMiddleware: authorization.requireTenantPermission,
    })
  );
  app.use((err, req, res, next) => {
    console.error("HTTP test app error:", err.message);
    res
      .status(err.statusCode || 500)
      .json({ success: false, message: err.message || "Test server error" });
  });
  await new Promise((resolveListen, reject) => {
    server = app.listen(0, "127.0.0.1", (err) =>
      err ? reject(err) : resolveListen()
    );
  });
  port = server.address().port;
  const hostA = `${a.slug}.localhost`,
    hostB = `${b.slug}.localhost`;
  const role = async (name, permissions) =>
    track(A.Role, {
      name: `${name}-${tag}`,
      label: name,
      roleType: "staff",
      permissions,
      isSystem: false,
      isActive: true,
    });
  const roles = {};
  for (const perm of ["view", "create", "update", "delete", "none"])
    roles[perm] = await role(
      `http-adm-${perm}`,
      perm === "none" ? [] : [`admissions.${perm}`]
    );
  const admin = await account(A.User, "HTTP Admission Admin", "admin");
  const students = await Promise.all([
    account(A.User, "HTTP Admission Staff View", "staff", roles.view._id),
    account(A.User, "HTTP Admission Staff Create", "staff", roles.create._id),
    account(A.User, "HTTP Admission Staff Update", "staff", roles.update._id),
    account(A.User, "HTTP Admission Staff Delete", "staff", roles.delete._id),
    account(A.User, "HTTP Admission Staff None", "staff", roles.none._id),
    account(A.User, "HTTP Admission Student", "student"),
  ]);
  const makeStudent = (M, suffix) =>
    track(M, {
      rollNo: `HTTP-${tag}-${suffix}`,
      firstName: "Http",
      surname: "Admission",
      mobile: `9${tag.slice(0, 9)}`,
      email: `http-${tag}-${suffix}@example.test`,
    });
  const [studentA, studentB] = await Promise.all([
    makeStudent(A.Student, "a"),
    makeStudent(B.Student, "b"),
  ]);
  const course = (M, suffix) =>
    track(M, {
      courseTitle: `HTTP Admission ${suffix} ${tag}`,
      courseType: "Offline",
      courseCategory: "HTTP Test",
      mrp: 1200,
      price: 1000,
      status: "Published",
    });
  const [courseA, courseOtherA, courseB] = await Promise.all([
    course(A.Course, "A"),
    course(A.Course, "A-other"),
    course(B.Course, "B"),
  ]);
  const batch = (M, courseId, suffix) =>
    track(M, {
      course_id: courseId,
      batch_name: `HTTP ${suffix} ${tag}`,
      max_seats: 20,
      available_seats: 20,
      status: "Upcoming",
    });
  const [batchA, wrongBatchA, batchB] = await Promise.all([
    batch(A.Batch, courseA._id, "A"),
    batch(A.Batch, courseOtherA._id, "A-other"),
    batch(B.Batch, courseB._id, "B"),
  ]);
  const refA = {
    student: studentA._id,
    course: courseA._id,
    batch: batchA._id,
  };
  const admissionB = await addAdmission(B.StudentAdmission, {
    student: studentB._id,
    course: courseB._id,
    batch: batchB._id,
  });
  const login = async (t, u, roleName) => {
    const r = await request({
      hostname: `${t.slug}.localhost`,
      path: "/api/tenant/auth/login",
      method: "POST",
      body: { email: u.email, password: PASSWORD, role: roleName },
    });
    status(r, 200, `${roleName} login`);
    assert.ok(r.body?.data?.accessToken);
    return r.body.data.accessToken;
  };
  const [adminToken, ...staffTokens] = await Promise.all([
    login(a, admin, "admin"),
    ...students.map((u, i) => login(a, u, i === 5 ? "student" : "staff")),
  ]);
  const [
    viewToken,
    createToken,
    updateToken,
    deleteToken,
    noneToken,
    studentToken,
  ] = staffTokens;
  pass("Tenant Admin, Staff and Student logins work over HTTP");
  status(
    await request({ hostname: hostA, path: "/api/tenant/admissions" }),
    401,
    "missing token"
  );
  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/admissions",
      token: "invalid-token",
    }),
    401,
    "invalid token"
  );
  const expired = jwt.sign(
    {
      sub: String(admin._id),
      instituteId: String(a._id),
      tenantKey: a.collectionPrefix,
      role: "admin",
      type: "access",
    },
    process.env.TENANT_JWT_ACCESS_SECRET,
    { issuer: "ems-tenant", audience: "ems-tenant-user", expiresIn: -1 }
  );
  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/admissions",
      token: expired,
    }),
    401,
    "expired token"
  );
  status(
    await request({
      hostname: hostB,
      path: "/api/tenant/admissions",
      token: adminToken,
    }),
    401,
    "cross-host token"
  );
  pass("Missing, invalid, expired and cross-tenant tokens are rejected");

  const list = await request({
    hostname: hostA,
    path: "/api/tenant/admissions",
    token: adminToken,
  });
  status(list, 200, "admin list");
  const admissionPayload = (refs, extra = {}) => ({
    student_id: refs.student,
    course_id: refs.course,
    batch_id: refs.batch,
    ...extra,
  });
  const createPayload = {
    ...admissionPayload(refA),
    course_fee: 1000,
    discount_type: "Percentage",
    discount_value: 10,
    is_gst_taken: true,
    gst_amount: 50,
    admission_fee: 25,
    paid_amount: 500,
    admission_date: new Date().toISOString(),
    remark: `http-${tag}`,
  };
  const created = await request({
    hostname: hostA,
    path: "/api/tenant/admissions",
    method: "POST",
    token: adminToken,
    body: createPayload,
  });
  status(created, 201, "admin create");
  const id = created.body.data._id;
  records.push({ Model: A.StudentAdmission, id });
  const stored = await A.StudentAdmission.findById(id).lean();
  assert.ok(stored);
  assert.equal(stored.final_amount, 975);
  assert.equal(await B.StudentAdmission.countDocuments({ _id: id }), 0);
  const detail = await request({
    hostname: hostA,
    path: `/api/tenant/admissions/${id}`,
    token: adminToken,
  });
  status(detail, 200, "admin detail");
  const updated = await request({
    hostname: hostA,
    path: `/api/tenant/admissions/${id}`,
    method: "PUT",
    token: adminToken,
    body: {
      remark: `updated-${tag}`,
      course_fee: 1000,
      discount_type: "Amount",
      discount_value: 100,
      is_gst_taken: false,
      gst_amount: 0,
      admission_fee: 0,
    },
  });
  status(updated, 200, "admin update");
  assert.equal(updated.body.data.final_amount, 900);
  const updatePaidBeyondTotal = await request({
    hostname: hostA,
    path: `/api/tenant/admissions/${id}`,
    method: "PUT",
    token: adminToken,
    body: { course_fee: 100, paid_amount: 501 },
  });
  status(updatePaidBeyondTotal, 400, "changed paid amount over total");
  const deleteTarget = await addAdmission(A.StudentAdmission, refA);
  status(
    await request({
      hostname: hostA,
      path: `/api/tenant/admissions/${deleteTarget._id}`,
      method: "DELETE",
      token: adminToken,
    }),
    200,
    "admin delete"
  );
  records = records.filter(
    (r) =>
      !(
        r.Model === A.StudentAdmission &&
        String(r.id) === String(deleteTarget._id)
      )
  );
  assert.equal(
    await A.StudentAdmission.countDocuments({ _id: deleteTarget._id }),
    0
  );
  pass(
    "Admin list/detail/create/update/delete work; create is stored only in Tenant A; fee totals preserved"
  );

  // Permission matrix uses one staff identity per actual route permission.
  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/admissions",
      token: viewToken,
    }),
    200,
    "staff view list"
  );
  status(
    await request({
      hostname: hostA,
      path: `/api/tenant/admissions/${id}`,
      token: viewToken,
    }),
    200,
    "staff view detail"
  );
  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/admissions",
      token: noneToken,
    }),
    403,
    "staff no-view"
  );
  const staffCreate = await request({
    hostname: hostA,
    path: "/api/tenant/admissions",
    method: "POST",
    token: createToken,
    body: {
      ...admissionPayload(refA),
      course_fee: 1000,
      admission_date: new Date().toISOString(),
    },
  });
  status(staffCreate, 201, "staff create");
  records.push({ Model: A.StudentAdmission, id: staffCreate.body.data._id });
  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/admissions",
      method: "POST",
      token: noneToken,
      body: {
        ...admissionPayload(refA),
        course_fee: 1000,
        admission_date: new Date().toISOString(),
      },
    }),
    403,
    "staff no-create"
  );
  status(
    await request({
      hostname: hostA,
      path: `/api/tenant/admissions/${id}`,
      method: "PUT",
      token: updateToken,
      body: { remark: `staff-${tag}` },
    }),
    200,
    "staff update"
  );
  status(
    await request({
      hostname: hostA,
      path: `/api/tenant/admissions/${id}`,
      method: "PUT",
      token: noneToken,
      body: { remark: "denied" },
    }),
    403,
    "staff no-update"
  );
  const staffDeleteRecord = await addAdmission(A.StudentAdmission, refA);
  status(
    await request({
      hostname: hostA,
      path: `/api/tenant/admissions/${staffDeleteRecord._id}`,
      method: "DELETE",
      token: deleteToken,
    }),
    200,
    "staff delete"
  );
  records = records.filter(
    (r) =>
      !(
        r.Model === A.StudentAdmission &&
        String(r.id) === String(staffDeleteRecord._id)
      )
  );
  status(
    await request({
      hostname: hostA,
      path: `/api/tenant/admissions/${id}`,
      method: "DELETE",
      token: noneToken,
    }),
    403,
    "staff no-delete"
  );
  pass(
    "Staff permission allow and deny cases passed for view, create, update and delete"
  );

  for (const [method, suffix, body] of [
    ["GET", "", undefined],
    ["GET", `/${id}`, undefined],
    [
      "POST",
      "",
      admissionPayload(refA, {
        course_fee: 1000,
        admission_date: new Date().toISOString(),
      }),
    ],
    ["PUT", `/${id}`, { remark: "denied" }],
    ["DELETE", `/${id}`, undefined],
  ])
    status(
      await request({
        hostname: hostA,
        path: `/api/tenant/admissions${suffix}`,
        method,
        token: studentToken,
        body,
      }),
      403,
      `student ${method} ${suffix || "list"}`
    );
  pass("Student is denied all Admission management operations");

  for (const method of ["GET", "PUT", "DELETE"])
    status(
      await request({
        hostname: hostA,
        path: `/api/tenant/admissions/${admissionB._id}`,
        method,
        token: adminToken,
        body: method === "PUT" ? { remark: "cross-tenant" } : undefined,
      }),
      404,
      `cross-tenant ${method}`
    );
  for (const field of ["student", "course", "batch"]) {
    const body = {
      ...admissionPayload(refA),
      [`${field}_id`]: {
        student: studentB._id,
        course: courseB._id,
        batch: batchB._id,
      }[field],
      course_fee: 1000,
      admission_date: new Date().toISOString(),
    };
    status(
      await request({
        hostname: hostA,
        path: "/api/tenant/admissions",
        method: "POST",
        token: adminToken,
        body,
      }),
      404,
      `cross-tenant ${field} reference`
    );
  }
  assert.equal(
    list.body.data.admissions.some(
      (r) => String(r._id) === String(admissionB._id)
    ),
    false
  );
  status(
    await request({
      hostname: hostA,
      path: `/api/tenant/admissions/${id}?instituteId=${b._id}&tenantId=${b._id}&collectionPrefix=${b.collectionPrefix}`,
      token: adminToken,
    }),
    200,
    "query selector spoof"
  );
  const spoofBody = {
    ...admissionPayload(refA),
    course_fee: 1000,
    admission_date: new Date().toISOString(),
    instituteId: String(b._id),
    tenantId: String(b._id),
    collectionPrefix: b.collectionPrefix,
  };
  const spoof = await request({
    hostname: hostA,
    path: "/api/tenant/admissions",
    method: "POST",
    token: adminToken,
    body: spoofBody,
  });
  status(spoof, 201, "body selector spoof");
  records.push({ Model: A.StudentAdmission, id: spoof.body.data._id });
  assert.ok(await A.StudentAdmission.exists({ _id: spoof.body.data._id }));
  assert.equal(
    await B.StudentAdmission.exists({ _id: spoof.body.data._id }),
    null
  );
  pass("Tenant isolation and browser-supplied selector spoofing checks passed");

  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/admissions",
      method: "POST",
      token: adminToken,
      body: {
        ...admissionPayload(refA),
        batch_id: String(wrongBatchA._id),
        course_fee: 1000,
        admission_date: new Date().toISOString(),
      },
    }),
    400,
    "batch/course mismatch"
  );
  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/admissions",
      method: "POST",
      token: adminToken,
      body: {
        ...admissionPayload(refA),
        course_fee: 1000,
        discount_type: "Amount",
        discount_value: 250,
        paid_amount: 751,
        admission_date: new Date().toISOString(),
      },
    }),
    400,
    "paid exceeds final"
  );
  // Legacy update behavior: unchanged existing paid amount may remain over newly reduced final amount.
  const legacyPaid = await addAdmission(A.StudentAdmission, refA, {
    paid_amount: 900,
    final_amount: 1000,
  });
  const legacyUpdate = await request({
    hostname: hostA,
    path: `/api/tenant/admissions/${legacyPaid._id}`,
    method: "PUT",
    token: adminToken,
    body: { course_fee: 500 },
  });
  status(legacyUpdate, 200, "preserve unchanged paid amount update behavior");
  assert.equal(legacyUpdate.body.data.paid_amount, 900);
  assert.equal(legacyUpdate.body.data.final_amount, 500);
  pass(
    "Batch/course and paid amount rules plus discount/GST/final amount behavior passed"
  );
};

try {
  await run();
} catch (error) {
  runFailed = true;
  console.error(
    error.message.startsWith("SAFE STOP:")
      ? error.message
      : `FAIL: ${error.stack || error.message}`
  );
} finally {
  await cleanup();
}
if (cleanupFailed) {
  runFailed = true;
  console.error("FAIL: cleanup did not fully complete");
}
if (runFailed) process.exitCode = 1;
