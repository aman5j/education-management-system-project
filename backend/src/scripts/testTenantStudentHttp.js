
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
const TEST_PASSWORD = "HttpStudent!Pass123";
const tag = crypto.randomBytes(6).toString("hex");

const REQUIRED_MODELS = [
  "User",
  "Role",
  "Student",
  "StudentAdmission",
  "Batch",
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
    studentRecord: data.studentRecord || null,
  });

const createStudent = (Student, data) =>
  createTrackedRecord(Student, {
    rollNo: data.rollNo,
    firstName: data.firstName,
    surname: data.surname || "HTTP Test",
    fatherName: "Test Father",
    motherName: "Test Mother",
    relationship: "Father",
    gender: "Other",
    mobile: "9876500000",
    alternateMobile: "",
    email: data.email,
    address: "HTTP Student Test",
    pincode: "000000",
    profileImage: "",
    signature: "",
    showFatherName: true,
    showSurname: true,
    status: "active",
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
      name: `HTTP Student Test ${id.slice(-6)}`,
      slug: `http-student-${id.slice(-6)}`,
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
    "SAFE STOP: Two existing tenant namespaces with User, Role, Student, StudentAdmission and Batch collections are required. No records were created."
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
  console.log("PHASE 4E — BATCH 4B-2");
  console.log("REAL HTTP TENANT STUDENT SECURITY AND ISOLATION");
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
    tenantAuthRoutesModule,
    studentRoutesModule,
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
    import("../routes/tenantAuth.routes.js"),
    import("../routes/tenantStudent.routes.js"),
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
  const tenantAuthRoutes = tenantAuthRoutesModule.default;
  const { createTenantStudentRouter } = studentRoutesModule;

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

  // Read-only central Institute model registration.
  getInstituteModel(connection);

  const [instituteA, instituteB] =
    await discoverExistingTenants(
      connection,
      TENANT_MODEL_REGISTRY
    );

  console.log("Tenant A:", instituteA.collectionPrefix);
  console.log("Tenant B:", instituteB.collectionPrefix);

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
  const StudentA = modelsA.Student;
  const StudentB = modelsB.Student;

  console.log("\nCreating temporary test records...");

  const viewRole = await createTrackedRecord(RoleA, {
    name: `http-student-view-${tag}`,
    label: "HTTP Student View",
    description: "Temporary Student HTTP test role",
    roleType: "staff",
    permissions: ["students.view"],
    isSystem: false,
    isActive: true,
  });

  const noPermissionRole = await createTrackedRecord(RoleA, {
    name: `http-student-none-${tag}`,
    label: "HTTP Student No Permission",
    description: "Temporary Student HTTP test role",
    roleType: "staff",
    permissions: [],
    isSystem: false,
    isActive: true,
  });

  const linkedStudent = await createStudent(StudentA, {
    rollNo: `LINK-${tag}`,
    firstName: "Linked",
    email: `linked-${tag}@example.test`,
  });

  const adminA = await createAccount(UserA, {
    name: "HTTP Student Admin",
    email: `http-student-admin-${tag}@example.test`,
    role: "admin",
  });

  const staffView = await createAccount(UserA, {
    name: "HTTP Student Staff View",
    email: `http-student-view-${tag}@example.test`,
    role: "staff",
    assignedRole: viewRole._id,
  });

  const staffNone = await createAccount(UserA, {
    name: "HTTP Student Staff No Permission",
    email: `http-student-none-${tag}@example.test`,
    role: "staff",
    assignedRole: noPermissionRole._id,
  });

  const studentAccount = await createAccount(UserA, {
    name: "HTTP Student Portal User",
    email: `http-student-portal-${tag}@example.test`,
    role: "student",
    studentRecord: linkedStudent._id,
  });

  const studentB = await createStudent(StudentB, {
    rollNo: `TENANT-B-${tag}`,
    firstName: "TenantB",
    email: `tenant-b-${tag}@example.test`,
  });

  pass("Temporary roles, accounts and tenant Student created");

  const testApp = express();
  testApp.use(express.json());

  testApp.use(
    "/api/tenant/auth",
    testResolveTenant,
    attachTenantModels,
    tenantAuthRoutes
  );

  testApp.use(
    "/api/tenant/students",
    createTenantStudentRouter({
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
    studentAccount.email
  );

  pass("Admin, Staff and Student login work through HTTP");

  // Admin can list tenant Students.
  const adminList = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/students",
    token: adminToken,
  });

  assertStatus(adminList, 200, "Admin Student list");
  assert.equal(adminList.body.success, true);
  assert.ok(Array.isArray(adminList.body.data.students));

  pass("Admin can list tenant Students");

  // Admin creates a Student through the real HTTP endpoint.
  const createResponse = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/students",
    method: "POST",
    token: adminToken,
    body: {
      rollNo: `HTTP-${tag}`,
      firstName: "HTTP Created",
      surname: "Student",
      fatherName: "Test Father",
      motherName: "Test Mother",
      relationship: "Father",
      gender: "Other",
      mobile: "9876500001",
      email: `http-created-${tag}@example.test`,
      address: "Created through HTTP test",
      pincode: "000000",
      status: "active",
      showFatherName: true,
      showSurname: true,
    },
  });

  assertStatus(createResponse, 201, "Admin Student create");

  const createdStudentId = createResponse.body?.data?._id;
  assert.ok(createdStudentId, "Created Student ID missing");

  temporaryRecords.push({
    Model: StudentA,
    id: createdStudentId,
  });

  assert.equal(
    createResponse.body.data.rollNo,
    `HTTP-${tag}`
  );

  assert.equal(
    createResponse.body.data.email,
    `http-created-${tag}@example.test`
  );

  pass("Admin can create a tenant Student");

  // Admin can read Student detail.
  const detailResponse = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/students/${createdStudentId}`,
    token: adminToken,
  });

  assertStatus(detailResponse, 200, "Admin Student detail");
  assert.equal(
    String(detailResponse.body.data._id),
    String(createdStudentId)
  );

  pass("Admin can read a tenant Student detail");

  // Duplicate roll number must be rejected.
  const duplicateRoll = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/students",
    method: "POST",
    token: adminToken,
    body: {
      rollNo: `HTTP-${tag}`,
      firstName: "Duplicate Roll",
      mobile: "9876500002",
      email: `duplicate-roll-${tag}@example.test`,
    },
  });

  assertStatus(duplicateRoll, 409, "Duplicate Student roll number");
  assert.equal(
    duplicateRoll.body.errorCode,
    "DUPLICATE_ROLL_NUMBER"
  );

  pass("Duplicate Student roll number is rejected");

  // Duplicate email must be rejected.
  const duplicateEmail = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/students",
    method: "POST",
    token: adminToken,
    body: {
      rollNo: `DUP-${tag}`,
      firstName: "Duplicate Email",
      mobile: "9876500003",
      email: `http-created-${tag}@example.test`,
    },
  });

  assertStatus(duplicateEmail, 409, "Duplicate Student email");
  assert.equal(
    duplicateEmail.body.errorCode,
    "DUPLICATE_STUDENT_EMAIL"
  );

  pass("Duplicate Student email is rejected");

  // Admin can update Student details.
  const updateResponse = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/students/${createdStudentId}`,
    method: "PUT",
    token: adminToken,
    body: {
      firstName: "HTTP Updated",
      surname: "Updated Student",
      mobile: "9876500099",
    },
  });

  assertStatus(updateResponse, 200, "Admin Student update");
  assert.equal(
    updateResponse.body.data.firstName,
    "HTTP Updated"
  );

  // Existing Student behavior: rollNo remains unchanged on update.
  assert.equal(
    updateResponse.body.data.rollNo,
    `HTTP-${tag}`
  );

  pass("Admin can update a tenant Student without changing roll number");

  // Admin can update Student status.
  const statusResponse = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/students/${createdStudentId}/status`,
    method: "PATCH",
    token: adminToken,
    body: { status: "inactive" },
  });

  assertStatus(statusResponse, 200, "Admin Student status update");
  assert.equal(statusResponse.body.data.status, "inactive");

  pass("Admin can update Student status");

  // Staff with students.view can list and read.
  const staffList = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/students",
    token: staffViewToken,
  });

  assertStatus(staffList, 200, "Staff Student list with permission");

  pass("Staff with students.view can list tenant Students");

  const staffDetail = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/students/${createdStudentId}`,
    token: staffViewToken,
  });

  assertStatus(staffDetail, 200, "Staff Student detail with permission");

  pass("Staff with students.view can read Student detail");

  // Staff with view-only permission cannot create.
  const staffCreateDenied = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/students",
    method: "POST",
    token: staffViewToken,
    body: {
      rollNo: `STAFF-${tag}`,
      firstName: "Forbidden Staff",
      mobile: "9876500004",
      email: `staff-forbidden-${tag}@example.test`,
    },
  });

  assertStatus(
    staffCreateDenied,
    403,
    "Staff Student create without permission"
  );

  assert.equal(
    staffCreateDenied.body.code,
    "TENANT_PERMISSION_FORBIDDEN"
  );

  pass("Staff without students.create is denied Student creation");

  // Staff without any Student permission cannot list.
  const staffNoPermission = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/students",
    token: staffNoneToken,
  });

  assertStatus(
    staffNoPermission,
    403,
    "Staff Student list without permission"
  );

  pass("Staff without students.view is denied Student listing");

  // Student account cannot access management endpoints.
  const studentList = await requestHttp({
    hostname: hostA,
    path: "/api/tenant/students",
    token: studentToken,
  });

  assertStatus(
    studentList,
    403,
    "Student management API access"
  );

  pass("Student account is denied Student management APIs");

  // A token from Institute A cannot be used on Institute B hostname.
  const crossTenantResponse = await requestHttp({
    hostname: hostB,
    path: "/api/tenant/students",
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

  // Institute A cannot read a Student record belonging to B.
  const crossRead = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/students/${studentB._id}`,
    token: adminToken,
  });

  assertStatus(crossRead, 404, "Cross-tenant Student read");

  pass("Institute A cannot read Institute B Student");

  // Institute A cannot update a Student record belonging to B.
  const crossUpdate = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/students/${studentB._id}`,
    method: "PUT",
    token: adminToken,
    body: { firstName: "Cross Tenant Update" },
  });

  assertStatus(crossUpdate, 404, "Cross-tenant Student update");

  pass("Institute A cannot update Institute B Student");

  // Institute A cannot delete a Student record belonging to B.
  const crossDelete = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/students/${studentB._id}`,
    method: "DELETE",
    token: adminToken,
  });

  assertStatus(crossDelete, 404, "Cross-tenant Student delete");

  pass("Institute A cannot delete Institute B Student");

  // Browser-supplied tenant selectors must not switch the tenant.
  const spoofedTenant = await requestHttp({
    hostname: hostA,
    path:
      `/api/tenant/students?instituteId=${instituteB._id}` +
      `&collectionPrefix=${encodeURIComponent(instituteB.collectionPrefix)}`,
    token: adminToken,
  });

  assertStatus(
    spoofedTenant,
    200,
    "Student list with spoofed tenant query parameters"
  );

  const spoofedRows = spoofedTenant.body.data.students || [];

  assert.equal(
    spoofedRows.some(
      (item) => String(item._id) === String(studentB._id)
    ),
    false,
    "Browser-supplied tenant selectors exposed Institute B Student data"
  );

  pass("Browser-supplied tenant selectors cannot switch institutes");

  // Student deletion must be blocked when a tenant User links to it.
  const protectedDelete = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/students/${linkedStudent._id}`,
    method: "DELETE",
    token: adminToken,
  });

  assertStatus(
    protectedDelete,
    409,
    "Delete Student with linked User record"
  );

  assert.equal(
    protectedDelete.body.errorCode,
    "STUDENT_HAS_LINKED_RECORDS"
  );

  pass("Student deletion is blocked when linked records exist");

  // Student with no linked records can be deleted.
  const deleteResponse = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/students/${createdStudentId}`,
    method: "DELETE",
    token: adminToken,
  });

  assertStatus(deleteResponse, 200, "Admin Student delete");
  assert.equal(deleteResponse.body.success, true);

  temporaryRecords = temporaryRecords.filter(
    (item) =>
      !(
        item.Model === StudentA &&
        String(item.id) === String(createdStudentId)
      )
  );

  pass("Admin can delete a Student without linked records");

  console.log("\n==============================================");
  console.log("BATCH 4B-2 — HTTP TEST SUMMARY");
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
    console.error("\nBATCH 4B-2 HTTP TEST FAILED");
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
