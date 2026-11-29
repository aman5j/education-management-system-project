
import dotenv from "dotenv";
import dns from "node:dns";
import http from "node:http";
import crypto from "node:crypto";
import path from "node:path";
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

const EXPECTED_DATABASE = "education_management_system";
const TEST_PASSWORD = "HttpStudentImage!Pass123";
const tag = crypto.randomBytes(6).toString("hex");

const REQUIRED_MODELS = [
  "User",
  "Role",
  "Student",
];

const PNG_HEADER = Buffer.from([
  137, 80, 78, 71, 13, 10, 26, 10,
]);

let mongoose;
let server;
let serverPort;
let temporaryRecords = [];
let temporaryImages = [];
let originalCollectionNames = new Set();
let cleanupFailed = false;
let imageService;
let imageContexts = [];

const pass = (message) =>
  console.log(`PASS: ${message}`);

const createPngBuffer = (suffix = "test") =>
  Buffer.concat([
    PNG_HEADER,
    Buffer.from(`-tenant-student-image-${suffix}`),
  ]);

const createMultipart = ({
  fieldName = "image",
  fileName = "test.png",
  mimeType = "image/png",
  buffer,
}) => {
  const boundary = `----EMSStudentImage${crypto.randomBytes(12).toString("hex")}`;

  const parts = [
    Buffer.from(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="${fieldName}"; filename="${fileName}"\r\n` +
      `Content-Type: ${mimeType}\r\n\r\n`
    ),
    buffer,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ];

  return {
    boundary,
    body: Buffer.concat(parts),
  };
};

const requestHttp = ({
  hostname,
  path: requestPath,
  method = "GET",
  body,
  token,
  contentType,
}) =>
  new Promise((resolve, reject) => {
    const headers = {
      host: hostname,
    };

    if (contentType) {
      headers["content-type"] = contentType;
    }

    if (body !== undefined) {
      headers["content-length"] = Buffer.byteLength(body);
    }

    if (token) {
      headers.authorization = `Bearer ${token}`;
    }

    const request = http.request(
      {
        hostname: "127.0.0.1",
        port: serverPort,
        path: requestPath,
        method,
        headers,
      },
      (response) => {
        const chunks = [];

        response.on("data", (chunk) => {
          chunks.push(Buffer.from(chunk));
        });

        response.on("end", () => {
          const responseBuffer = Buffer.concat(chunks);
          const responseContentType =
            response.headers["content-type"] || "";

          let responseBody = responseBuffer;

          if (responseContentType.includes("application/json")) {
            try {
              responseBody = responseBuffer.length
                ? JSON.parse(responseBuffer.toString("utf8"))
                : null;
            } catch {
              return reject(
                new Error(
                  `Invalid JSON from ${method} ${requestPath}: ${responseBuffer.toString("utf8")}`
                )
              );
            }
          }

          resolve({
            status: response.statusCode,
            headers: response.headers,
            body: responseBody,
            buffer: responseBuffer,
          });
        });
      }
    );

    request.on("error", reject);

    if (body !== undefined) {
      request.write(body);
    }

    request.end();
  });

const uploadImage = ({
  hostname,
  studentId,
  imageType = "profile-image",
  token,
  buffer = createPngBuffer(),
  mimeType = "image/png",
  fileName = "student.png",
}) => {
  const multipart = createMultipart({
    buffer,
    mimeType,
    fileName,
  });

  return requestHttp({
    hostname,
    path: `/api/tenant/students/${studentId}/${imageType}`,
    method: "POST",
    token,
    body: multipart.body,
    contentType: `multipart/form-data; boundary=${multipart.boundary}`,
  });
};

const assertStatus = (response, expected, label) => {
  assert.equal(
    response.status,
    expected,
    `${label}: expected ${expected}, received ${response.status}. Response: ${
      Buffer.isBuffer(response.body)
        ? response.body.toString("utf8")
        : JSON.stringify(response.body)
    }`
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
    surname: "Image HTTP Test",
    fatherName: "Test Father",
    motherName: "Test Mother",
    relationship: "Father",
    gender: "Other",
    mobile: "9876500000",
    alternateMobile: "",
    email: data.email,
    address: "Student Image HTTP Test",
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
      name: `HTTP Student Image Test ${id.slice(-6)}`,
      slug: `http-student-image-${id.slice(-6)}`,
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
    "SAFE STOP: Two existing tenant namespaces with User, Role and Student collections are required. No records were created."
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

  // Delete only image files created and tracked by this test.
  if (imageService) {
    for (const item of [...temporaryImages].reverse()) {
      try {
        await imageService.deleteImage(
          item.context,
          item.imageType,
          item.fileName
        );

        console.log(
          `CLEANUP: Removed test image ${item.imageType}/${item.fileName}`
        );
      } catch (error) {
        cleanupFailed = true;
        console.error(
          "CLEANUP FAILED: Test image",
          item.fileName,
          error.message
        );
      }
    }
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

      const afterNames = new Set(
        rows.map((row) => row.name)
      );

      const unexpected = [...afterNames].filter(
        (name) => !originalCollectionNames.has(name)
      );

      const missing = [...originalCollectionNames].filter(
        (name) => !afterNames.has(name)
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

      if (missing.length) {
        cleanupFailed = true;
        console.error(
          "UNEXPECTED COLLECTIONS MISSING:",
          missing
        );
      } else {
        console.log("CLEANUP: No MongoDB collections dropped");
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
  console.log("PHASE 4E — BATCH 4C-3");
  console.log("REAL HTTP STUDENT IMAGE SECURITY AND ISOLATION");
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
    imageServiceModule,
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
    import("../services/tenantStudentImage.service.js"),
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

  imageService = imageServiceModule.default;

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

  // Register central Institute model only for read-only architecture
  // consistency. This script never creates, updates or deletes Institute.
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
    `Expected 50 tenant model definitions, received ${definitions.length}`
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

  pass("Tenant models use existing collections only");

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

  const contextA = {
    instituteId: String(instituteA._id),
    collectionPrefix: instituteA.collectionPrefix,
  };

  const contextB = {
    instituteId: String(instituteB._id),
    collectionPrefix: instituteB.collectionPrefix,
  };

  imageContexts = [contextA, contextB];

  console.log("\nCreating temporary test records...");

  const viewUpdateRole = await createTrackedRecord(RoleA, {
    name: `http-student-image-view-update-${tag}`,
    label: "HTTP Student Image View Update",
    description: "Temporary image HTTP test role",
    roleType: "staff",
    permissions: ["students.view", "students.update"],
    isSystem: false,
    isActive: true,
  });

  const noPermissionRole = await createTrackedRecord(RoleA, {
    name: `http-student-image-none-${tag}`,
    label: "HTTP Student Image No Permission",
    description: "Temporary image HTTP test role",
    roleType: "staff",
    permissions: [],
    isSystem: false,
    isActive: true,
  });


  const studentA = await createStudent(StudentA, {
    rollNo: `IMG-A-${tag}`,
    firstName: "Image Tenant A",
    email: `img-a-${tag}@example.test`,
  });

  const studentB = await createStudent(StudentB, {
    rollNo: `IMG-B-${tag}`,
    firstName: "Image Tenant B",
    email: `img-b-${tag}@example.test`,
  });


  const adminA = await createAccount(UserA, {
    name: "HTTP Image Admin",
    email: `http-image-admin-${tag}@example.test`,
    role: "admin",
  });

  const staffA = await createAccount(UserA, {
    name: "HTTP Image Staff",
    email: `http-image-staff-${tag}@example.test`,
    role: "staff",
    assignedRole: viewUpdateRole._id,
  });

  const staffNoPermission = await createAccount(UserA, {
    name: "HTTP Image Staff No Permission",
    email: `http-image-none-${tag}@example.test`,
    role: "staff",
    assignedRole: noPermissionRole._id,
  });

  const studentAccount = await createAccount(UserA, {
    name: "HTTP Image Student User",
    email: `http-image-student-${tag}@example.test`,
    role: "student",
    studentRecord: studentA._id,
  });

  pass("Temporary tenant roles, accounts and Students created");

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
      code: error.code || "HTTP_TEST_ERROR",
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
      body: JSON.stringify({
        email,
        password: TEST_PASSWORD,
        role,
      }),
      contentType: "application/json",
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

  const staffToken = await login(
    instituteA,
    "staff",
    staffA.email
  );

  const noPermissionToken = await login(
    instituteA,
    "staff",
    staffNoPermission.email
  );

  const studentToken = await login(
    instituteA,
    "student",
    studentAccount.email
  );

  pass("Admin, Staff and Student tenant login works");

  // 1. Authentication is required.
  const noToken = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/students/${studentA._id}/profile-image`,
  });

  assertStatus(noToken, 401, "Missing access token");

  const invalidToken = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/students/${studentA._id}/profile-image`,
    token: "invalid.tenant.token",
  });

  assertStatus(invalidToken, 401, "Invalid access token");

    const expiredToken = jwt.sign(
    {
      sub: String(adminA._id),
      instituteId: String(instituteA._id),
      tenantKey: instituteA.collectionPrefix,
      role: "admin",
      type: "access",
    },
    process.env.TENANT_JWT_ACCESS_SECRET,
    {
      expiresIn: "-1s",
      issuer: "ems-tenant",
      audience: "ems-tenant-user",
    }
  );

  const expiredTokenResponse = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/students/${studentA._id}/profile-image`,
    token: expiredToken,
  });

  assertStatus(
    expiredTokenResponse,
    401,
    "Expired tenant access token"
  );

  assert.equal(
    expiredTokenResponse.body?.code,
    "TENANT_ACCESS_TOKEN_EXPIRED"
  );

  pass("Expired tenant access tokens are rejected");

  pass("Missing and invalid tenant tokens are rejected");

  // 2. Admin uploads a profile image.
  const firstUpload = await uploadImage({
    hostname: hostA,
    studentId: studentA._id,
    token: adminToken,
  });

  assertStatus(firstUpload, 200, "Admin profile image upload");
  assert.equal(firstUpload.body.success, true);

  const firstProfileFile =
    firstUpload.body?.data?.profileImage;

  assert.ok(firstProfileFile, "Profile image filename missing");

  temporaryImages.push({
    context: contextA,
    imageType: "profileImage",
    fileName: firstProfileFile,
  });

  pass("Admin can upload a private Student profile image");

  // 3. Admin reads the private image.
  const profileRead = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/students/${studentA._id}/profile-image`,
    token: adminToken,
  });

  assertStatus(profileRead, 200, "Admin profile image read");
  assert.ok(Buffer.isBuffer(profileRead.body));
  assert.ok(
    profileRead.buffer.subarray(0, 8).equals(PNG_HEADER),
    "Downloaded profile image does not contain expected PNG header"
  );

  assert.equal(
    profileRead.headers["cache-control"],
    "private, no-store"
  );

  assert.equal(
    profileRead.headers["x-content-type-options"],
    "nosniff"
  );

  pass("Admin can read/download the private profile image");

  // 4. Upload a replacement and verify old file removal.
  const replacementUpload = await uploadImage({
    hostname: hostA,
    studentId: studentA._id,
    token: adminToken,
    buffer: createPngBuffer("replacement"),
  });

  assertStatus(
    replacementUpload,
    200,
    "Profile image replacement"
  );

  const replacementFile =
    replacementUpload.body?.data?.profileImage;

  assert.ok(replacementFile);
  assert.notEqual(replacementFile, firstProfileFile);

  temporaryImages.push({
    context: contextA,
    imageType: "profileImage",
    fileName: replacementFile,
  });

  const oldImage = await imageService.readImage(
    contextA,
    "profileImage",
    firstProfileFile
  );

  assert.equal(
    oldImage,
    null,
    "Previous managed profile image was not removed"
  );

  pass("Replacing a profile image removes the previous managed file");

  // 5. Staff with view/update permissions can read and upload.
  const staffRead = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/students/${studentA._id}/profile-image`,
    token: staffToken,
  });

  assertStatus(
    staffRead,
    200,
    "Staff profile image read with permission"
  );

  const staffUpload = await uploadImage({
    hostname: hostA,
    studentId: studentA._id,
    token: staffToken,
    buffer: createPngBuffer("staff"),
  });

  assertStatus(
    staffUpload,
    200,
    "Staff profile image upload with permission"
  );

  const staffFile = staffUpload.body?.data?.profileImage;

  assert.ok(staffFile);

  temporaryImages.push({
    context: contextA,
    imageType: "profileImage",
    fileName: staffFile,
  });

  pass("Staff with students.view and students.update can access permitted image APIs");

  // 6. Staff without permissions is denied.
  const staffDenied = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/students/${studentA._id}/profile-image`,
    token: noPermissionToken,
  });

  assertStatus(
    staffDenied,
    403,
    "Staff without students.view permission"
  );

  pass("Staff without image permissions is denied");

  // 7. Student account cannot use management image endpoints.
  const studentDenied = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/students/${studentA._id}/profile-image`,
    token: studentToken,
  });

  assertStatus(
    studentDenied,
    403,
    "Student portal management image access"
  );

  pass("Student account is denied Student management image APIs");

  // 8. Tenant A token cannot access Tenant B hostname.
  const crossHost = await requestHttp({
    hostname: hostB,
    path: `/api/tenant/students/${studentB._id}/profile-image`,
    token: adminToken,
  });

  assertStatus(
    crossHost,
    401,
    "Tenant A token on Tenant B hostname"
  );

  assert.equal(
    crossHost.body?.code,
    "TENANT_TOKEN_MISMATCH"
  );

  pass("Tenant A token is rejected on Tenant B hostname");

  // 9. Tenant A cannot read Tenant B Student through Tenant A host.
  const crossStudent = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/students/${studentB._id}/profile-image`,
    token: adminToken,
  });

  assertStatus(
    crossStudent,
    404,
    "Tenant A access to Tenant B Student"
  );

  pass("Tenant A cannot read Tenant B Student image records");

  // 10. Browser-supplied tenant selectors cannot switch context.
  const spoofedTenant = await requestHttp({
    hostname: hostA,
    path:
      `/api/tenant/students/${studentB._id}/profile-image` +
      `?instituteId=${instituteB._id}` +
      `&collectionPrefix=${encodeURIComponent(instituteB.collectionPrefix)}`,
    token: adminToken,
  });

  assertStatus(
    spoofedTenant,
    404,
    "Spoofed tenant selector"
  );

  pass("Browser-supplied tenant selectors do not switch tenant context");

  // 11. Reject unsupported MIME types.
  const invalidMime = await uploadImage({
    hostname: hostA,
    studentId: studentA._id,
    token: adminToken,
    buffer: Buffer.from("not-an-image"),
    mimeType: "application/octet-stream",
    fileName: "bad.bin",
  });

  assertStatus(invalidMime, 400, "Unsupported MIME type");
  assert.equal(
    invalidMime.body?.code,
    "TENANT_STUDENT_IMAGE_MIME_INVALID"
  );

  pass("Unsupported image MIME types are rejected");

  // 12. Reject content that does not match its declared MIME type.
  const invalidSignature = await uploadImage({
    hostname: hostA,
    studentId: studentA._id,
    token: adminToken,
    buffer: Buffer.from("not-a-png-file"),
    mimeType: "image/png",
    fileName: "invalid.png",
  });

  assertStatus(
    invalidSignature,
    400,
    "Invalid image content signature"
  );

  assert.equal(
    invalidSignature.body?.code,
    "TENANT_STUDENT_IMAGE_CONTENT_INVALID"
  );

  pass("Invalid image signatures are rejected");

  // 13. Reject uploads larger than 5 MB.
  const oversized = await uploadImage({
    hostname: hostA,
    studentId: studentA._id,
    token: adminToken,
    buffer: Buffer.alloc(5 * 1024 * 1024 + 1, 1),
    mimeType: "image/png",
    fileName: "oversized.png",
  });

  assertStatus(oversized, 400, "Oversized image upload");
  assert.equal(
    oversized.body?.code,
    "TENANT_STUDENT_IMAGE_TOO_LARGE"
  );

  pass("Images larger than 5 MB are rejected");

  // 14. Admin uploads and reads Student signature.
  const signatureUpload = await uploadImage({
    hostname: hostA,
    studentId: studentA._id,
    imageType: "signature",
    token: adminToken,
    buffer: createPngBuffer("signature"),
  });

  assertStatus(
    signatureUpload,
    200,
    "Admin Student signature upload"
  );

  const signatureFile =
    signatureUpload.body?.data?.signature;

  assert.ok(signatureFile, "Signature filename missing");

  temporaryImages.push({
    context: contextA,
    imageType: "signature",
    fileName: signatureFile,
  });

  const signatureRead = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/students/${studentA._id}/signature`,
    token: adminToken,
  });

  assertStatus(
    signatureRead,
    200,
    "Admin Student signature read"
  );

  assert.ok(
    signatureRead.buffer.subarray(0, 8).equals(PNG_HEADER)
  );

  pass("Admin can upload and read a private Student signature");

  // 15. Delete signature and verify it is no longer available.
  const signatureDelete = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/students/${studentA._id}/signature`,
    method: "DELETE",
    token: adminToken,
  });

  assertStatus(
    signatureDelete,
    200,
    "Admin Student signature delete"
  );

  const signatureAfterDelete = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/students/${studentA._id}/signature`,
    token: adminToken,
  });

  assertStatus(
    signatureAfterDelete,
    404,
    "Signature read after deletion"
  );

  pass("Deleting a signature clears its reference and private endpoint returns 404");

  // 16. Delete the currently assigned profile image.
  const profileDelete = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/students/${studentA._id}/profile-image`,
    method: "DELETE",
    token: adminToken,
  });

  assertStatus(
    profileDelete,
    200,
    "Admin Student profile image delete"
  );

  const profileAfterDelete = await requestHttp({
    hostname: hostA,
    path: `/api/tenant/students/${studentA._id}/profile-image`,
    token: adminToken,
  });

  assertStatus(
    profileAfterDelete,
    404,
    "Profile image read after deletion"
  );

  pass("Deleting a profile image clears its reference and private endpoint returns 404");

  console.log("\n==============================================");
  console.log("BATCH 4C-3 — HTTP TEST SUMMARY");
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
    console.error("\nBATCH 4C-3 HTTP TEST FAILED");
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
        "WARNING: Cleanup verification failed. Review temporary records and files before continuing."
      );
      process.exitCode = 1;
    }
  });
