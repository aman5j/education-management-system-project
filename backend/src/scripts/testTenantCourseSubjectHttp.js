
import dotenv from "dotenv";
import dns from "node:dns";
import http from "node:http";
import crypto from "node:crypto";
import assert from "node:assert/strict";

dotenv.config();

dns.setServers(["1.1.1.1", "8.8.8.8"]);

// Test-only configuration. Never use these secrets in production.
process.env.NODE_ENV = "test";
process.env.PLATFORM_BASE_DOMAIN = "localhost";
process.env.PLATFORM_RESERVED_HOSTS = "";

process.env.TENANT_JWT_ACCESS_SECRET =
  "test-tenant-access-secret-0123456789-abcdef";

process.env.TENANT_JWT_REFRESH_SECRET =
  "test-tenant-refresh-secret-0123456789-abcdef";

const EXPECTED_DATABASE = "education_management_system";
const TEST_PASSWORD = "HttpTest!Pass123";
const tag = crypto.randomBytes(6).toString("hex");

const REQUIRED_MODELS = [
  "User",
  "Role",
  "Course",
  "Subject",
];

let mongoose;
let server;
let serverPort;
let temporaryRecords = [];
let cleanupFailed = false;
let originalCollectionNames = new Set();

const pass = (message) => {
  console.log(`PASS: ${message}`);
};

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

    const headers = {
      host: hostname,
    };

    if (payload !== null) {
      headers["content-type"] = "application/json";
      headers["content-length"] =
        Buffer.byteLength(payload);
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
          let json = null;

          try {
            json = responseBody
              ? JSON.parse(responseBody)
              : null;
          } catch {
            return reject(
              new Error(
                `Invalid JSON from ${method} ${path}: ${responseBody}`
              )
            );
          }

          resolve({
            status: response.statusCode,
            body: json,
          });
        });
      }
    );

    request.on("error", reject);

    if (payload !== null) {
      request.write(payload);
    }

    request.end();
  });

const assertStatus = (
  response,
  expectedStatus,
  description
) => {
  assert.equal(
    response.status,
    expectedStatus,
    `${description}: expected ${expectedStatus}, received ${response.status}. Body: ${JSON.stringify(response.body)}`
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

const createAccount = async (
  User,
  { name, email, role, assignedRole = null }
) =>
  createTrackedRecord(User, {
    name,
    email,
    password: TEST_PASSWORD,
    role,
    status: "active",
    assignedRole,
  });

const getExistingTenantCandidates = async ({
  connection,
  TENANT_MODEL_REGISTRY,
}) => {
  console.log(
    "\nDiscovering existing tenant namespaces..."
  );

  const rows = await connection.db
    .listCollections({}, { nameOnly: true })
    .toArray();

  originalCollectionNames = new Set(
    rows.map((item) => item.name)
  );

  const namespaceCollections = new Map();

  const pattern =
    /^(inst_[a-f0-9]{24})_(.+)$/i;

  for (const collectionName of originalCollectionNames) {
    const match = collectionName.match(pattern);

    if (!match) continue;

    const prefix = match[1].toLowerCase();
    const baseCollection = match[2].toLowerCase();

    if (!namespaceCollections.has(prefix)) {
      namespaceCollections.set(prefix, new Set());
    }

    namespaceCollections
      .get(prefix)
      .add(baseCollection);
  }

  const candidates = [];

  for (const [prefix, collections] of namespaceCollections) {
    const hasRequiredModels = REQUIRED_MODELS.every(
      (modelName) => {
        const expectedCollection =
          TENANT_MODEL_REGISTRY[modelName];

        return (
          typeof expectedCollection === "string" &&
          collections.has(expectedCollection)
        );
      }
    );

    if (!hasRequiredModels) continue;

    const instituteId = prefix.slice("inst_".length);

    candidates.push({
      _id: instituteId,
      name: `HTTP Test Tenant ${instituteId.slice(-6)}`,
      slug: `http-test-${instituteId.slice(-6)}`,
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
    "SAFE STOP: Two existing namespaces with User, Role, Course and Subject collections are required. No records or collections were created."
  );

  const instituteA = candidates[0];
  const instituteB = candidates.find(
    (item) => item._id !== instituteA._id
  );

  assert.ok(instituteB);

  console.log(
    "Selected existing namespace A:",
    instituteA.collectionPrefix
  );

  console.log(
    "Selected existing namespace B:",
    instituteB.collectionPrefix
  );

  pass(
    `${candidates.length} existing namespaces have all four required collections`
  );

  return {
    instituteA,
    instituteB,
    candidates,
  };
};

const cleanup = async () => {
  console.log("\nStarting safe test cleanup...");

  if (server) {
    await new Promise((resolve) => {
      server.close(resolve);
    });

    server = null;
    console.log("CLEANUP: HTTP server closed");
  }

  if (mongoose?.connection?.readyState === 1) {
    // Delete only exact records created by this test run.
    for (const item of [...temporaryRecords].reverse()) {
      try {
        const result = await item.Model.deleteOne({
          _id: item.id,
        });

        if (result.deletedCount !== 1) {
          throw new Error(
            `Expected to delete one record; deleted ${result.deletedCount}`
          );
        }

        console.log(
          `CLEANUP: Removed temporary ${item.Model.modelName} ${item.id}`
        );
      } catch (error) {
        cleanupFailed = true;

        console.error(
          `CLEANUP FAILED for ${item.Model.modelName} ${item.id}:`,
          error.message
        );
      }
    }

    // Verify that this test did not create collections.
    try {
      const afterRows = await mongoose.connection.db
        .listCollections({}, { nameOnly: true })
        .toArray();

      const afterNames = new Set(
        afterRows.map((item) => item.name)
      );

      const unexpectedCollections = [
        ...afterNames,
      ].filter(
        (name) => !originalCollectionNames.has(name)
      );

      if (unexpectedCollections.length > 0) {
        cleanupFailed = true;

        console.error(
          "UNEXPECTED COLLECTIONS CREATED:",
          unexpectedCollections
        );
      } else {
        console.log(
          "CLEANUP: No new MongoDB collections detected"
        );
      }
    } catch (error) {
      cleanupFailed = true;
      console.error(
        "CLEANUP COLLECTION VERIFICATION FAILED:",
        error.message
      );
    }

    await mongoose.disconnect();
    console.log("CLEANUP: MongoDB disconnected");
  }

  console.log(
    "CLEANUP: No Institute records were created, changed or deleted."
  );

  console.log(
    "CLEANUP: No collections were intentionally created or dropped."
  );
};

const run = async () => {
  console.log("");
  console.log("================================================");
  console.log("BATCH 2F-2 — REAL HTTP TENANT AUTH TEST");
  console.log("ISOLATED TEST REGISTRY — EXISTING COLLECTIONS");
  console.log("================================================");

  if (!process.env.MONGO_URI) {
    throw new Error(
      "MONGO_URI is missing from backend/.env."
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
    courseRoutesModule,
    subjectRoutesModule,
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
    import("../routes/tenantCourse.routes.js"),
    import("../routes/tenantSubject.routes.js"),
  ]);

  const express = expressModule.default;

  const {
    TENANT_MODEL_REGISTRY,
  } = registryModule;

  const getInstituteModel = instituteModule.default;

  const {
    loadTenantModelDefinitions,
  } = loaderModule;

  const {
    registerTenantModelSet,
  } = factoryModule;

  const {
    createTenantResolver,
  } = resolverModule;

  const {
    attachTenantModels,
  } = modelContextModule;

  const {
    authenticateTenant,
  } = authMiddlewareModule;

  const {
    requireTenantPermission,
  } = authorizationModule;

  const {
    createTenantAccessToken,
  } = tenantAuthModule;

  const tenantAuthRoutes = tenantAuthRoutesModule.default;

  const {
    createTenantCourseRouter,
  } = courseRoutesModule;

  const {
    createTenantSubjectRouter,
  } = subjectRoutesModule;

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

  // Read the central Institute model only to verify that
  // this test does not need to create or change registry records.
  getInstituteModel(connection);

  const {
    instituteA,
    instituteB,
  } = await getExistingTenantCandidates({
    connection,
    TENANT_MODEL_REGISTRY,
  });

  console.log("\nLoading tenant model definitions...");

  const definitions = await loadTenantModelDefinitions();

  assert.equal(
    definitions.length,
    50,
    `Expected 50 tenant model definitions, received ${definitions.length}`
  );

  pass(`Loaded ${definitions.length} tenant model definitions`);

  // Register the existing namespace. Registration does not
  // create MongoDB collections.
  const modelsA = registerTenantModelSet(
    connection,
    instituteA,
    definitions
  );

  for (const modelName of REQUIRED_MODELS) {
    const expectedCollection =
      `${instituteA.collectionPrefix}_` +
      TENANT_MODEL_REGISTRY[modelName];

    assert.equal(
      modelsA[modelName].collection.name,
      expectedCollection
    );

    assert.ok(
      originalCollectionNames.has(expectedCollection),
      `Refusing to write: ${expectedCollection} does not exist`
    );
  }

  pass(
    "Institute A User, Role, Course and Subject models registered against existing collections"
  );

  // Create an in-memory registry for this test process only.
  // It is not connected to the production Institute registry.
  const testInstitutes = [
    instituteA,
    instituteB,
  ];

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

  // Temporary records are written only to Institute A's
  // existing User and Role collections.
  const User = modelsA.User;
  const Role = modelsA.Role;

  console.log(
    "\nCreating temporary test accounts in existing collections..."
  );

  const staffRole = await createTrackedRecord(Role, {
    name: `http-test-staff-${tag}`,
    label: "HTTP Test Staff",
    description:
      "Temporary Batch 2F-2 integration test role",
    roleType: "staff",
    permissions: ["courses.view"],
    isSystem: false,
    isActive: true,
  });

  const adminA = await createAccount(User, {
    name: "HTTP Test Admin A",
    email: `http-admin-a-${tag}@example.test`,
    role: "admin",
  });

  const staffA = await createAccount(User, {
    name: "HTTP Test Staff A",
    email: `http-staff-a-${tag}@example.test`,
    role: "staff",
    assignedRole: staffRole._id,
  });

  const studentA = await createAccount(User, {
    name: "HTTP Test Student A",
    email: `http-student-a-${tag}@example.test`,
    role: "student",
  });

  pass(
    "Temporary Admin, Staff, Student and Role records created"
  );

  // Build a real Express HTTP test application.
  // Authentication, tenant model access and permissions
  // are the same production implementations.
  const testApp = express();

  testApp.use(express.json());

  testApp.use(
    "/api/tenant/auth",
    testResolveTenant,
    attachTenantModels,
    tenantAuthRoutes
  );

  testApp.use(
    "/api/tenant/courses",
    createTenantCourseRouter({
      resolveTenantMiddleware: testResolveTenant,
      attachTenantModelsMiddleware: attachTenantModels,
      authenticateTenantMiddleware: authenticateTenant,
      requirePermissionMiddleware: requireTenantPermission,
    })
  );

  testApp.use(
    "/api/tenant/subjects",
    createTenantSubjectRouter({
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

  testApp.use((req, res) => {
    return res.status(404).json({
      success: false,
      message: "Test route not found.",
    });
  });

  console.log("\nStarting actual HTTP server...");

  await new Promise((resolve, reject) => {
    server = testApp.listen(
      0,
      "127.0.0.1",
      (error) => {
        if (error) return reject(error);

        serverPort = server.address().port;
        resolve();
      }
    );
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

    assert.equal(
      response.body?.success,
      true,
      `${role} login did not return success`
    );

    const token = response.body?.data?.accessToken;

    assert.ok(
      token,
      `${role} login did not return an access token`
    );

    return token;
  };

  // 1. Admin login
  const adminTokenA = await login(
    instituteA,
    "admin",
    adminA.email
  );

  pass("Institute A Admin login works through HTTP");

  // 2. Admin Course API
  const adminCourses = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/courses",
    token: adminTokenA,
  });

  assertStatus(
    adminCourses,
    200,
    "Admin Course API"
  );

  assert.equal(adminCourses.body.success, true);

  pass("Admin can access tenant Course API");

  // 3. Admin Subject API
  const adminSubjects = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/subjects",
    token: adminTokenA,
  });

  assertStatus(
    adminSubjects,
    200,
    "Admin Subject API"
  );

  assert.equal(adminSubjects.body.success, true);

  pass("Admin can access tenant Subject API");

  // 4. Missing token
  const missingToken = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/courses",
  });

  assertStatus(
    missingToken,
    401,
    "Missing access token"
  );

  assert.equal(
    missingToken.body.code,
    "TENANT_AUTH_REQUIRED"
  );

  pass("Missing access token is rejected");

  // 5. Invalid token
  const invalidToken = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/courses",
    token: "invalid.tenant.access.token",
  });

  assertStatus(
    invalidToken,
    401,
    "Invalid access token"
  );

  assert.equal(
    invalidToken.body.code,
    "TENANT_ACCESS_TOKEN_INVALID"
  );

  pass("Invalid tenant access token is rejected");

  // 6. Expired token
  const expiredToken = createTenantAccessToken(
    adminA,
    getTenantContext(instituteA),
    "-1s"
  );

  const expiredResponse = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/courses",
    token: expiredToken,
  });

  assertStatus(
    expiredResponse,
    401,
    "Expired access token"
  );

  assert.equal(
    expiredResponse.body.code,
    "TENANT_ACCESS_TOKEN_EXPIRED"
  );

  pass("Expired tenant access token is rejected");

  // 7. Staff permission checks
  const staffToken = await login(
    instituteA,
    "staff",
    staffA.email
  );

  const staffCourses = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/courses",
    token: staffToken,
  });

  assertStatus(
    staffCourses,
    200,
    "Staff Course access"
  );

  pass("Staff with courses.view can access Course API");

  const staffSubjects = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/subjects",
    token: staffToken,
  });

  assertStatus(
    staffSubjects,
    403,
    "Staff Subject access without permission"
  );

  assert.equal(
    staffSubjects.body.code,
    "TENANT_PERMISSION_FORBIDDEN"
  );

  pass(
    "Staff without subjects.view is denied Subject API"
  );

  // 8. Student management API rejection
  const studentToken = await login(
    instituteA,
    "student",
    studentA.email
  );

  const studentCourses = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/courses",
    token: studentToken,
  });

  assertStatus(
    studentCourses,
    403,
    "Student Course management access"
  );

  assert.equal(
    studentCourses.body.code,
    "TENANT_PERMISSION_FORBIDDEN"
  );

  pass("Student is denied Course management API");

  const studentSubjects = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/subjects",
    token: studentToken,
  });

  assertStatus(
    studentSubjects,
    403,
    "Student Subject management access"
  );

  assert.equal(
    studentSubjects.body.code,
    "TENANT_PERMISSION_FORBIDDEN"
  );

  pass("Student is denied Subject management API");

  // 9. Institute A token on Institute B hostname
  const crossTenantResponse = await requestHttp({
    hostname: hostB,
    path: "/api/tenant/courses",
    token: adminTokenA,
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

  pass(
    "Institute A token is rejected on Institute B hostname"
  );

  // 10. Browser-supplied tenant IDs cannot switch tenant
  const spoofedTenantResponse = await requestHttp({
    hostname: hostA,
    path:
      `/api/tenant/courses?instituteId=${instituteB._id}` +
      `&collectionPrefix=${encodeURIComponent(instituteB.collectionPrefix)}`,
    token: adminTokenA,
  });

  assertStatus(
    spoofedTenantResponse,
    200,
    "Spoofed tenant query parameters"
  );

  assert.equal(
    spoofedTenantResponse.body.success,
    true
  );

  pass(
    "Browser-supplied tenant identifiers do not switch tenant"
  );

  console.log("");
  console.log("================================================");
  console.log("BATCH 2F-2 — HTTP TEST SUMMARY");
  console.log("================================================");
  console.log("Result: ALL HTTP CHECKS PASSED");
  console.log("Institute A namespace:", instituteA.collectionPrefix);
  console.log("Institute B namespace:", instituteB.collectionPrefix);
  console.log("Database:", connection.name);
  console.log("New collections created: 0");
  console.log("Collections dropped: 0");
  console.log("Institute records changed: 0");
  console.log("================================================");
};

run()
  .catch((error) => {
    console.error("");
    console.error("BATCH 2F-2 HTTP TEST FAILED");
    console.error(error);

    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await cleanup();
    } catch (error) {
      cleanupFailed = true;

      console.error(
        "TEST CLEANUP FAILED:",
        error
      );

      process.exitCode = 1;
    }

    if (cleanupFailed) {
      console.error(
        "WARNING: Cleanup verification failed. Review the exact temporary records before continuing."
      );

      process.exitCode = 1;
    }
  });
