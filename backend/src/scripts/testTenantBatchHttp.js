
import dotenv from "dotenv";
import dns from "node:dns";
import http from "node:http";
import crypto from "node:crypto";
import assert from "node:assert/strict";

dotenv.config();
dns.setServers(["1.1.1.1", "8.8.8.8"]);

process.env.NODE_ENV = "test";
process.env.PLATFORM_BASE_DOMAIN = "localhost";
process.env.PLATFORM_RESERVED_HOSTS = "";
process.env.TENANT_JWT_ACCESS_SECRET =
  "test-tenant-access-secret-0123456789-abcdef";
process.env.TENANT_JWT_REFRESH_SECRET =
  "test-tenant-refresh-secret-0123456789-abcdef";

const EXPECTED_DATABASE = "education_management_system";
const TEST_PASSWORD = "HttpBatch!Pass123";
const tag = crypto.randomBytes(6).toString("hex");

const REQUIRED_MODELS = [
  "User",
  "Role",
  "Course",
  "Batch",
  "StudentAdmission",
];

let mongoose;
let server;
let serverPort;
let temporaryRecords = [];
let originalCollectionNames = new Set();
let cleanupFailed = false;

const pass = (message) => console.log(`PASS: ${message}`);

const requestHttp = ({
  hostname,
  path,
  method = "GET",
  body,
  token,
}) =>
  new Promise((resolve, reject) => {
    const payload =
      body === undefined ? null : JSON.stringify(body);

    const headers = { host: hostname };

    if (payload !== null) {
      headers["content-type"] = "application/json";
      headers["content-length"] = Buffer.byteLength(payload);
    }

    if (token) {
      headers.authorization = `Bearer ${token}`;
    }

    const request = http.request(
      {
        hostname: "127.0.0.1",
        port: serverPort,
        path,
        method,
        headers,
      },
      (response) => {
        let responseBody = "";

        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          responseBody += chunk;
        });

        response.on("end", () => {
          try {
            resolve({
              status: response.statusCode,
              body: responseBody
                ? JSON.parse(responseBody)
                : null,
            });
          } catch {
            reject(
              new Error(
                `Invalid JSON from ${method} ${path}: ${responseBody}`
              )
            );
          }
        });
      }
    );

    request.on("error", reject);

    if (payload !== null) request.write(payload);
    request.end();
  });

const assertStatus = (response, expected, label) => {
  assert.equal(
    response.status,
    expected,
    `${label}: expected ${expected}, received ${response.status}. Body: ${JSON.stringify(response.body)}`
  );
};

const getTenantContext = (institute) => ({
  instituteId: String(institute._id).toLowerCase(),
  collectionPrefix: institute.collectionPrefix,
});

const createTrackedRecord = async (Model, data) => {
  const record = await Model.create(data);

  temporaryRecords.push({
    Model,
    id: record._id,
  });

  return record;
};

const createAccount = (User, data) =>
  createTrackedRecord(User, {
    name: data.name,
    email: data.email,
    password: TEST_PASSWORD,
    role: data.role,
    status: "active",
    assignedRole: data.assignedRole || null,
  });

const createCourse = (Course, title) =>
  createTrackedRecord(Course, {
    courseTitle: title,
    courseType: "Offline",
    courseCategory: "HTTP Test",
    mrp: 1000,
    price: 1000,
    status: "Published",
  });

const createAdmission = (
  StudentAdmission,
  { courseId, batchId, studentId }
) =>
  createTrackedRecord(StudentAdmission, {
    student_id: studentId,
    course_id: courseId,
    batch_id: batchId,
    course_fee: 1000,
    final_amount: 1000,
    admission_date: new Date(),
    status: "Active",
  });

const discoverExistingTenants = async (
  connection,
  registry
) => {
  const rows = await connection.db
    .listCollections({}, { nameOnly: true })
    .toArray();

  originalCollectionNames = new Set(
    rows.map((row) => row.name)
  );

  const namespaces = new Map();
  const pattern = /^(inst_[a-f0-9]{24})_(.+)$/i;

  for (const name of originalCollectionNames) {
    const match = name.match(pattern);
    if (!match) continue;

    const prefix = match[1].toLowerCase();
    const collection = match[2].toLowerCase();

    if (!namespaces.has(prefix)) {
      namespaces.set(prefix, new Set());
    }

    namespaces.get(prefix).add(collection);
  }

  const candidates = [];

  for (const [prefix, collections] of namespaces) {
    const complete = REQUIRED_MODELS.every((modelName) => {
      const collectionName = registry[modelName];

      return (
        typeof collectionName === "string" &&
        collections.has(collectionName)
      );
    });

    if (!complete) continue;

    const id = prefix.slice("inst_".length);

    candidates.push({
      _id: id,
      name: `HTTP Batch Test ${id.slice(-6)}`,
      slug: `http-batch-${id.slice(-6)}`,
      status: "active",
      provisioningStatus: "ready",
      tenantSchemaVersion: 1,
      collectionPrefix: prefix,
      domain: "",
      domainVerified: false,
    });
  }

  assert.ok(
    candidates.length >= 2,
    "SAFE STOP: Two existing tenant namespaces with User, Role, Course, Batch and StudentAdmission collections are required. No records were created."
  );

  return [candidates[0], candidates[1]];
};

const cleanup = async () => {
  console.log("\nStarting safe cleanup...");

  if (server) {
    await new Promise((resolve) => server.close(resolve));
    server = null;
    console.log("CLEANUP: HTTP server closed");
  }

  if (mongoose?.connection?.readyState === 1) {
    for (const item of [...temporaryRecords].reverse()) {
      try {
        const result = await item.Model.deleteOne({
          _id: item.id,
        });

        if (result.deletedCount !== 1) {
          throw new Error(
            `Expected one deletion, got ${result.deletedCount}`
          );
        }

        console.log(
          `CLEANUP: Removed ${item.Model.modelName} ${item.id}`
        );
      } catch (error) {
        cleanupFailed = true;
        console.error(
          `CLEANUP FAILED: ${item.Model.modelName} ${item.id}`,
          error.message
        );
      }
    }

    try {
      const rows = await mongoose.connection.db
        .listCollections({}, { nameOnly: true })
        .toArray();

      const afterNames = new Set(rows.map((row) => row.name));

      const unexpected = [...afterNames].filter(
        (name) => !originalCollectionNames.has(name)
      );

      if (unexpected.length) {
        cleanupFailed = true;
        console.error(
          "UNEXPECTED COLLECTIONS CREATED:",
          unexpected
        );
      } else {
        console.log("CLEANUP: No new MongoDB collections");
      }
    } catch (error) {
      cleanupFailed = true;
      console.error(
        "CLEANUP COLLECTION CHECK FAILED:",
        error.message
      );
    }

    await mongoose.disconnect();
    console.log("CLEANUP: MongoDB disconnected");
  }

  console.log(
    "CLEANUP: No central Institute records were created, changed or deleted."
  );
};

const run = async () => {
  console.log("\n==============================================");
  console.log("PHASE 4E — BATCH 3B");
  console.log("REAL HTTP TENANT BATCH SECURITY AND ISOLATION");
  console.log("==============================================");

  if (!process.env.MONGO_URI) {
    throw new Error(
      "MONGO_URI is missing from backend/.env"
    );
  }

  const mongooseModule = await import("mongoose");
  mongoose = mongooseModule.default;

  const [
    expressModule,
    registryModule,
    instituteModule,
    loaderModule,
    factoryModule,
    resolverModule,
    modelContextModule,
    authMiddlewareModule,
    authorizationModule,
    tenantAuthModule,
    tenantAuthRoutesModule,
    batchRoutesModule,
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
    import("../routes/tenantBatch.routes.js"),
  ]);

  const express = expressModule.default;
  const { TENANT_MODEL_REGISTRY } = registryModule;
  const getInstituteModel = instituteModule.default;
  const { loadTenantModelDefinitions } = loaderModule;
  const { registerTenantModelSet } = factoryModule;
  const { createTenantResolver } = resolverModule;
  const { attachTenantModels } = modelContextModule;
  const { authenticateTenant } = authMiddlewareModule;
  const { requireTenantPermission } = authorizationModule;
  const { createTenantAccessToken } = tenantAuthModule;
  const tenantAuthRoutes = tenantAuthRoutesModule.default;
  const { createTenantBatchRouter } = batchRoutesModule;

  console.log("\nConnecting to central database...");

  await mongoose.connect(process.env.MONGO_URI, {
    autoIndex: false,
    serverSelectionTimeoutMS: 15000,
  });

  const connection = mongoose.connection;

  assert.equal(
    connection.name,
    EXPECTED_DATABASE,
    `Expected ${EXPECTED_DATABASE}, received ${connection.name}`
  );

  pass(`Connected to ${EXPECTED_DATABASE}`);

  // Read-only registration check. Never mutate central Institute data.
  getInstituteModel(connection);

  const [instituteA, instituteB] =
    await discoverExistingTenants(
      connection,
      TENANT_MODEL_REGISTRY
    );

  console.log(
    "Tenant A:",
    instituteA.collectionPrefix
  );
  console.log(
    "Tenant B:",
    instituteB.collectionPrefix
  );

  pass("Two existing tenant namespaces selected");

  const definitions = await loadTenantModelDefinitions();

  assert.equal(
    definitions.length,
    50,
    `Expected 50 model definitions, got ${definitions.length}`
  );

  const modelsA = registerTenantModelSet(
    connection,
    instituteA,
    definitions
  );

  const modelsB = registerTenantModelSet(
    connection,
    instituteB,
    definitions
  );

  for (const modelName of REQUIRED_MODELS) {
    const expectedA =
      `${instituteA.collectionPrefix}_` +
      TENANT_MODEL_REGISTRY[modelName];

    const expectedB =
      `${instituteB.collectionPrefix}_` +
      TENANT_MODEL_REGISTRY[modelName];

    assert.equal(
      modelsA[modelName].collection.name,
      expectedA
    );
    assert.equal(
      modelsB[modelName].collection.name,
      expectedB
    );

    assert.ok(
      originalCollectionNames.has(expectedA),
      `SAFE STOP: Existing collection missing: ${expectedA}`
    );
    assert.ok(
      originalCollectionNames.has(expectedB),
      `SAFE STOP: Existing collection missing: ${expectedB}`
    );
  }

  pass(
    "All required models point to pre-existing tenant collections"
  );

  const testInstitutes = [instituteA, instituteB];

  const testResolveTenant = createTenantResolver({
    baseDomain: "localhost",
    reservedHosts: [],
    cacheTtlMs: 0,

    findInstitutes: async (filter) => {
      if (filter.slug) {
        return testInstitutes.filter(
          (item) => item.slug === filter.slug
        );
      }

      if (filter.domain) {
        return testInstitutes.filter(
          (item) => item.domain === filter.domain
        );
      }

      return [];
    },
  });

  const UserA = modelsA.User;
  const RoleA = modelsA.Role;
  const CourseA = modelsA.Course;
  const BatchA = modelsA.Batch;
  const AdmissionA = modelsA.StudentAdmission;

  const CourseB = modelsB.Course;
  const AdmissionB = modelsB.StudentAdmission;

  console.log("\nCreating temporary test records...");

  const viewRole = await createTrackedRecord(RoleA, {
    name: `http-batch-view-${tag}`,
    label: "HTTP Batch View",
    description: "Temporary Batch HTTP test role",
    roleType: "staff",
    permissions: ["batches.view"],
    isSystem: false,
    isActive: true,
  });

  const noPermissionRole = await createTrackedRecord(RoleA, {
    name: `http-batch-none-${tag}`,
    label: "HTTP Batch No Permission",
    description: "Temporary Batch HTTP test role",
    roleType: "staff",
    permissions: [],
    isSystem: false,
    isActive: true,
  });

  const adminA = await createAccount(UserA, {
    name: "HTTP Batch Admin",
    email: `http-batch-admin-${tag}@example.test`,
    role: "admin",
  });

  const staffView = await createAccount(UserA, {
    name: "HTTP Batch Staff View",
    email: `http-batch-view-${tag}@example.test`,
    role: "staff",
    assignedRole: viewRole._id,
  });

  const staffNone = await createAccount(UserA, {
    name: "HTTP Batch Staff No Permission",
    email: `http-batch-none-${tag}@example.test`,
    role: "staff",
    assignedRole: noPermissionRole._id,
  });

  const studentA = await createAccount(UserA, {
    name: "HTTP Batch Student",
    email: `http-batch-student-${tag}@example.test`,
    role: "student",
  });

  const courseA = await createCourse(
    CourseA,
    `HTTP Batch Course A ${tag}`
  );

  const courseB = await createCourse(
    CourseB,
    `HTTP Batch Course B ${tag}`
  );

  pass("Temporary accounts, roles and tenant Courses created");

  const testApp = express();
  testApp.use(express.json());

  testApp.use(
    "/api/tenant/auth",
    testResolveTenant,
    attachTenantModels,
    tenantAuthRoutes
  );

  testApp.use(
    "/api/tenant/batches",
    createTenantBatchRouter({
      resolveTenantMiddleware: testResolveTenant,
      attachTenantModelsMiddleware: attachTenantModels,
      authenticateTenantMiddleware: authenticateTenant,
      requirePermissionMiddleware: requireTenantPermission,
    })
  );

  testApp.use((error, req, res, next) => {
    console.error("HTTP TEST APP ERROR:", error);

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || "Test server error.",
    });
  });

  testApp.use((req, res) =>
    res.status(404).json({
      success: false,
      message: "Test route not found.",
    })
  );

  await new Promise((resolve, reject) => {
    server = testApp.listen(0, "127.0.0.1", (error) => {
      if (error) return reject(error);
      serverPort = server.address().port;
      resolve();
    });
  });

  pass(`HTTP server started on port ${serverPort}`);

  const hostA = `${instituteA.slug}.localhost`;
  const hostB = `${instituteB.slug}.localhost`;

  const login = async (institute, role, email) => {
    const response = await requestHttp({
      hostname: `${institute.slug}.localhost`,
      path: "/api/tenant/auth/login",
      method: "POST",
      body: {
        email,
        password: TEST_PASSWORD,
        role,
      },
    });

    assertStatus(response, 200, `${role} login`);
    assert.equal(response.body?.success, true);

    const token = response.body?.data?.accessToken;
    assert.ok(token, `${role} access token missing`);

    return token;
  };

  const adminToken = await login(
    instituteA,
    "admin",
    adminA.email
  );

  const staffViewToken = await login(
    instituteA,
    "staff",
    staffView.email
  );

  const staffNoneToken = await login(
    instituteA,
    "staff",
    staffNone.email
  );

  const studentToken = await login(
    instituteA,
    "student",
    studentA.email
  );

  pass("Admin, Staff and Student login work through HTTP");

  // 1. Admin can list tenant batches.
  const adminList = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/batches",
    token: adminToken,
  });

  assertStatus(adminList, 200, "Admin Batch list");
  assert.equal(adminList.body.success, true);
  pass("Admin can list tenant Batches");

  // 2. Cross-tenant Course reference must be rejected.
  const crossCourseCreate = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/batches",
    method: "POST",
    token: adminToken,
    body: {
      course_id: String(courseB._id),
      batch_name: `Cross Tenant Batch ${tag}`,
      max_seats: 10,
      status: "Upcoming",
    },
  });

  assertStatus(
    crossCourseCreate,
    404,
    "Batch create using Institute B Course"
  );

  assert.equal(
    crossCourseCreate.body.errorCode,
    "COURSE_NOT_FOUND"
  );

  pass("Institute A rejects a Course ID belonging to Institute B");

  // 3. Admin creates a Batch in Institute A.
  const createResponse = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/batches",
    method: "POST",
    token: adminToken,
    body: {
      course_id: String(courseA._id),
      batch_name: `HTTP Batch CRUD ${tag}`,
      max_seats: 20,
      status: "Upcoming",
    },
  });

  assertStatus(createResponse, 201, "Admin Batch create");

  const createdBatchId = createResponse.body?.data?._id;
  assert.ok(createdBatchId, "Created Batch ID missing");

  // Track the created Batch for exact cleanup.
  temporaryRecords.push({
    Model: BatchA,
    id: createdBatchId,
  });

  assert.equal(
    createResponse.body.data.batch_name,
    `HTTP Batch CRUD ${tag}`
  );

  pass("Admin can create a tenant Batch");

  // 4. Detail endpoint.
  const detailResponse = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/batches/${createdBatchId}`,
    token: adminToken,
  });

  assertStatus(detailResponse, 200, "Admin Batch detail");
  assert.equal(
    String(detailResponse.body.data._id),
    String(createdBatchId)
  );

  pass("Admin can read a tenant Batch detail");

  // 5. Update endpoint.
  const updateResponse = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/batches/${createdBatchId}`,
    method: "PUT",
    token: adminToken,
    body: {
      course_id: String(courseA._id),
      batch_name: `HTTP Batch Updated ${tag}`,
      max_seats: 25,
      status: "Ongoing",
    },
  });

  assertStatus(updateResponse, 200, "Admin Batch update");
  assert.equal(
    updateResponse.body.data.batch_name,
    `HTTP Batch Updated ${tag}`
  );
  assert.equal(updateResponse.body.data.max_seats, 25);

  pass("Admin can update a tenant Batch");

  // 6. Staff with batches.view can list and read.
  const staffList = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/batches",
    token: staffViewToken,
  });

  assertStatus(staffList, 200, "Staff Batch list with permission");
  pass("Staff with batches.view can list tenant Batches");

  const staffDetail = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/batches/${createdBatchId}`,
    token: staffViewToken,
  });

  assertStatus(staffDetail, 200, "Staff Batch detail with permission");
  pass("Staff with batches.view can read Batch detail");

  // Staff has view permission only; create must be forbidden.
  const staffCreateDenied = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/batches",
    method: "POST",
    token: staffViewToken,
    body: {
      course_id: String(courseA._id),
      batch_name: `Staff Forbidden Batch ${tag}`,
      max_seats: 10,
    },
  });

  assertStatus(staffCreateDenied, 403, "Staff Batch create without permission");
  assert.equal(
    staffCreateDenied.body.code,
    "TENANT_PERMISSION_FORBIDDEN"
  );

  pass("Staff without batches.create is denied Batch creation");

  // Staff with no permissions cannot list.
  const staffNoPermission = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/batches",
    token: staffNoneToken,
  });

  assertStatus(
    staffNoPermission,
    403,
    "Staff Batch list without permission"
  );

  pass("Staff without batches.view is denied Batch listing");

  // 7. Student cannot access management endpoints.
  const studentList = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/batches",
    token: studentToken,
  });

  assertStatus(studentList, 403, "Student Batch management access");
  pass("Student is denied Batch management APIs");

  // 8. Institute A token must not work on Institute B hostname.
  const crossTenantResponse = await requestHttp({
    hostname: hostB,
    path: "/api/tenant/batches",
    token: adminToken,
  });

  assertStatus(
    crossTenantResponse,
    401,
    "Institute A token on Institute B hostname"
  );

  assert.equal(
    crossTenantResponse.body.code,
    "TENANT_TOKEN_MISMATCH"
  );

  pass("Institute A token is rejected on Institute B hostname");

  // 9. Tenant A and B admission collections are isolated.
  const isolationBatch = await createTrackedRecord(BatchA, {
    course_id: courseA._id,
    batch_name: `HTTP Batch Isolation ${tag}`,
    max_seats: 20,
    available_seats: 20,
    status: "Upcoming",
  });

  const studentIdA = new mongoose.Types.ObjectId();
  const studentIdB = new mongoose.Types.ObjectId();

  await createAdmission(AdmissionA, {
    courseId: courseA._id,
    batchId: isolationBatch._id,
    studentId: studentIdA,
  });

  const beforeBAdmission = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/batches",
    token: adminToken,
  });

  assertStatus(
    beforeBAdmission,
    200,
    "Institute A Batch list before Institute B admission"
  );

  const findIsolationBatch = (response) =>
    response.body.data.batches.find(
      (item) =>
        String(item._id) === String(isolationBatch._id)
    );

  const beforeItem = findIsolationBatch(beforeBAdmission);
  assert.ok(beforeItem, "Isolation Batch missing from Institute A list");
  assert.equal(beforeItem.available_seats, 19);

  // Deliberately use the same batch ObjectId in B's separate
  // admission collection. It must not affect A's seat calculation.
  await createAdmission(AdmissionB, {
    courseId: courseB._id,
    batchId: isolationBatch._id,
    studentId: studentIdB,
  });

  const afterBAdmission = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/batches",
    token: adminToken,
  });

  assertStatus(
    afterBAdmission,
    200,
    "Institute A Batch list after Institute B admission"
  );

  const afterItem = findIsolationBatch(afterBAdmission);
  assert.ok(afterItem, "Isolation Batch missing after B admission");
  assert.equal(
    afterItem.available_seats,
    19,
    "Institute B admission incorrectly affected Institute A seat count"
  );

  pass(
    "Institute B admissions do not affect Institute A Batch seat counts"
  );

  // 10. Delete the first Batch after its CRUD checks.
  const deleteResponse = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/batches/${createdBatchId}`,
    method: "DELETE",
    token: adminToken,
  });

  assertStatus(deleteResponse, 200, "Admin Batch delete");
  assert.equal(deleteResponse.body.success, true);

  // It has already been deleted by the API; remove it from cleanup
  // tracking so cleanup does not expect a second deletion.
  temporaryRecords = temporaryRecords.filter(
    (item) =>
      !(
        item.Model === BatchA &&
        String(item.id) === String(createdBatchId)
      )
  );

  pass("Admin can delete a Batch with no admission references");

  // 11. A Batch referenced by an admission cannot be deleted.
  const protectedDelete = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/batches/${isolationBatch._id}`,
    method: "DELETE",
    token: adminToken,
  });

  assertStatus(
    protectedDelete,
    409,
    "Delete Batch referenced by admission"
  );

  assert.equal(
    protectedDelete.body.errorCode,
    "BATCH_IN_USE"
  );

  pass("Batch deletion is blocked when admissions reference it");

  console.log("\n==============================================");
  console.log("BATCH 3B — HTTP TEST SUMMARY");
  console.log("==============================================");
  console.log("Result: ALL HTTP CHECKS PASSED");
  console.log("Tenant A:", instituteA.collectionPrefix);
  console.log("Tenant B:", instituteB.collectionPrefix);
  console.log("Database:", connection.name);
  console.log("New collections created: 0 expected");
  console.log("Collections dropped: 0");
  console.log("Central Institute records changed: 0");
  console.log("==============================================");
};

run()
  .catch((error) => {
    console.error("\nBATCH 3B HTTP TEST FAILED");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await cleanup();
    } catch (error) {
      cleanupFailed = true;
      console.error("TEST CLEANUP FAILED:", error);
      process.exitCode = 1;
    }

    if (cleanupFailed) {
      console.error(
        "WARNING: Cleanup verification failed. Review temporary records before continuing."
      );
      process.exitCode = 1;
    }
  });
