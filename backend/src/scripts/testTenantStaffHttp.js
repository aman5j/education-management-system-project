
import dotenv from "dotenv";
import dns from "node:dns";
import http from "node:http";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import cookieParser from "cookie-parser";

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
const INITIAL_PASSWORD = "HttpStaff!Initial123";
const RESET_PASSWORD = "HttpStaff!Reset123";
const tag = crypto.randomBytes(8).toString("hex");

const REQUIRED = ["User", "Role"];

let mongoose;
let server;
let port;
let records = [];
let beforeCollections = new Set();
let cleanupFailed = false;
let runFailed = false;

const pass = (message) => console.log(`PASS: ${message}`);

const request = ({
  hostname,
  path,
  method = "GET",
  body,
  token,
  cookie,
}) =>
  new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);

    const headers = { host: hostname };

    if (payload !== null) {
      headers["content-type"] = "application/json";
      headers["content-length"] = Buffer.byteLength(payload);
    }

    if (token) {
      headers.authorization = `Bearer ${token}`;
    }

    if (cookie) {
      headers.cookie = cookie;
    }

    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path,
        method,
        headers,
      },
      (res) => {
        let raw = "";

        res.setEncoding("utf8");

        res.on("data", (chunk) => {
          raw += chunk;
        });

        res.on("end", () => {
          let parsed = null;

          try {
            parsed = raw ? JSON.parse(raw) : null;
          } catch {
            return reject(
              new Error(
                `Invalid JSON response: ${method} ${path}: ${raw.slice(0, 300)}`
              )
            );
          }

          const setCookie = res.headers["set-cookie"] || [];

          resolve({
            status: res.statusCode,
            body: parsed,
            cookies: setCookie,
          });
        });
      }
    );

    req.on("error", reject);

    if (payload !== null) {
      req.write(payload);
    }

    req.end();
  });

const status = (response, expected, label) => {
  assert.equal(
    response.status,
    expected,
    `${label}: expected ${expected}, received ${response.status}; response=${JSON.stringify(response.body)}`
  );
};

const track = async (Model, data) => {
  const doc = await Model.create(data);

  records.push({
    Model,
    id: doc._id,
  });

  return doc;
};

const account = (User, name, role, assignedRole = null) =>
  track(User, {
    name,
    email: `${name.toLowerCase().replace(/[^a-z0-9]/g, "-")}-${tag}@example.test`,
    password: INITIAL_PASSWORD,
    role,
    status: "active",
    assignedRole,
  });

const getCookiePair = (cookies, cookieName) => {
  const entry = cookies.find((value) =>
    value.startsWith(`${cookieName}=`)
  );

  if (!entry) {
    throw new Error(`Expected ${cookieName} cookie was not returned.`);
  }

  return entry.split(";")[0];
};

const cleanup = async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
    server = null;
    console.log("CLEANUP: HTTP server closed");
  }

  if (mongoose?.connection?.readyState === 1) {
    for (const item of [...records].reverse()) {
      try {
        const result = await item.Model.deleteOne({
          _id: item.id,
        });

        if (result.deletedCount !== 1) {
          throw new Error(
            `Expected one deletion, got ${result.deletedCount}`
          );
        }
      } catch (error) {
        cleanupFailed = true;

        console.error(
          `CLEANUP FAILED: ${item.Model.modelName} ${item.id}: ${error.message}`
        );
      }
    }

    try {
      const afterRows = await mongoose.connection.db
        .listCollections({}, { nameOnly: true })
        .toArray();

      const afterCollections = new Set(
        afterRows.map((item) => item.name)
      );

      const created = [...afterCollections].filter(
        (name) => !beforeCollections.has(name)
      );

      const dropped = [...beforeCollections].filter(
        (name) => !afterCollections.has(name)
      );

      assert.deepEqual(
        { created, dropped },
        { created: [], dropped: [] },
        `Collection changes detected. Created: ${created.join(", ")}. Dropped: ${dropped.join(", ")}`
      );

      console.log(
        "CLEANUP: Collection names unchanged; no collections created or dropped"
      );
    } catch (error) {
      cleanupFailed = true;

      console.error(
        `CLEANUP FAILED: collection comparison: ${error.message}`
      );
    }
  }

  if (mongoose) {
    try {
      await mongoose.disconnect();
      console.log("CLEANUP: MongoDB disconnected");
    } catch (error) {
      cleanupFailed = true;
      console.error(`CLEANUP FAILED: ${error.message}`);
    }
  }

  console.log(
    "CLEANUP: No central Institute records were modified"
  );
};

const run = async () => {
  if (!process.env.MONGO_URI) {
    throw new Error(
      "MONGO_URI is missing from backend/.env"
    );
  }

  const [
    { default: express },
    { default: getInstituteModel },
    { TENANT_MODEL_REGISTRY: registry },
    loader,
    factory,
    resolver,
    context,
    auth,
    authorization,
    { default: tenantAuthRoutes },
    staffRouteModule,
  ] = await Promise.all([
    import("express"),
    import("../models/Institute.js"),
    import("../config/tenantCollectionRegistry.js"),
    import("../services/tenantSchemaLoader.js"),
    import("../services/tenantModelFactory.js"),
    import("../middleware/tenantResolver.middleware.js"),
    import("../middleware/tenantModelContext.middleware.js"),
    import("../middleware/tenantAuth.middleware.js"),
    import("../middleware/tenantAuthorization.middleware.js"),
    import("../routes/tenantAuth.routes.js"),
    import("../routes/tenantStaff.routes.js"),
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
    `SAFE STOP: connected to ${mongoose.connection.name}; expected ${DB}`
  );

  const collectionRows = await mongoose.connection.db
    .listCollections({}, { nameOnly: true })
    .toArray();

  beforeCollections = new Set(
    collectionRows.map((item) => item.name)
  );

  // Register the central model only. Do not read or modify Institute records.
  getInstituteModel(mongoose.connection);

  const namespaces = new Map();

  for (const collectionName of beforeCollections) {
    const match = collectionName.match(
      /^(inst_[a-f0-9]{24})_(.+)$/i
    );

    if (!match) continue;

    const prefix = match[1].toLowerCase();

    if (!namespaces.has(prefix)) {
      namespaces.set(prefix, new Set());
    }

    namespaces.get(prefix).add(match[2].toLowerCase());
  }

  const tenants = [...namespaces]
    .filter(([, collections]) =>
      REQUIRED.every((modelName) =>
        collections.has(registry[modelName])
      )
    )
    .slice(0, 2)
    .map(([prefix]) => {
      const id = prefix.slice(5);

      return {
        _id: id,
        name: `HTTP Staff ${id.slice(-6)}`,
        slug: `http-staff-${id.slice(-6)}`,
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
      "SAFE STOP: Need two existing tenant namespaces with User and Role collections. No test records were inserted."
    );

    return;
  }

  const [tenantA, tenantB] = tenants;

  console.log(
    `Tenant A: ${tenantA._id} ${tenantA.collectionPrefix}`
  );

  console.log(
    `Tenant B: ${tenantB._id} ${tenantB.collectionPrefix}`
  );

  // Verify that every required tenant collection already exists.
  for (const tenant of tenants) {
    for (const modelName of REQUIRED) {
      const collectionName =
        `${tenant.collectionPrefix}_${registry[modelName]}`;

      assert.ok(
        beforeCollections.has(collectionName),
        `SAFE STOP: Required collection does not exist: ${collectionName}`
      );
    }
  }

  const definitions =
    await loader.loadTenantModelDefinitions();

  const modelsA = factory.registerTenantModelSet(
    mongoose.connection,
    tenantA,
    definitions
  );

  const modelsB = factory.registerTenantModelSet(
    mongoose.connection,
    tenantB,
    definitions
  );

  pass(
    "Both tenants use pre-existing User and Role collections"
  );

  // Test-only resolver. It does not read or modify central Institute records.
  const testTenants = [tenantA, tenantB];

  const resolve = resolver.createTenantResolver({
    baseDomain: "localhost",
    reservedHosts: [],
    cacheTtlMs: 0,

    findInstitutes: async (filter) =>
      testTenants.filter((tenant) =>
        filter.slug
          ? tenant.slug === filter.slug
          : filter.domain
            ? tenant.domain === filter.domain
            : false
      ),
  });

  const app = express();

  app.use(express.json());
  app.use(cookieParser());

  app.use(
    "/api/tenant/auth",
    resolve,
    context.attachTenantModels,
    tenantAuthRoutes
  );

  app.use(
    "/api/tenant/staff",
    staffRouteModule.createTenantStaffRouter({
      resolveTenantMiddleware: resolve,
      attachTenantModelsMiddleware: context.attachTenantModels,
      authenticateTenantMiddleware: auth.authenticateTenant,
      requirePermissionMiddleware:
        authorization.requireTenantPermission,
    })
  );

  app.use((error, req, res, next) => {
    console.error(
      "HTTP integration error:",
      error.message
    );

    res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || "HTTP integration error",
    });
  });

  await new Promise((resolveListen, reject) => {
    server = app.listen(0, "127.0.0.1", (error) =>
      error
        ? reject(error)
        : resolveListen()
    );
  });

  port = server.address().port;

  const hostA = `${tenantA.slug}.localhost`;
  const hostB = `${tenantB.slug}.localhost`;

  const createRole = (Model, name, permissions) =>
    track(Model, {
      name: `${name}-${tag}`,
      label: name,
      description: "Temporary HTTP integration test role",
      roleType: "staff",
      permissions,
      isSystem: false,
      isActive: true,
    });

  const fullPermissions = [
    "users.view",
    "users.create",
    "users.suspend",
    "users.reset_password",
  ];

  const fullRoleA = await createRole(
    modelsA.Role,
    "http-staff-full",
    fullPermissions
  );

  const noPermissionsRoleA = await createRole(
    modelsA.Role,
    "http-staff-none",
    []
  );

  const roleB = await createRole(
    modelsB.Role,
    "http-staff-tenant-b",
    fullPermissions
  );

  const adminA = await account(
    modelsA.User,
    "HTTP Staff Admin A",
    "admin"
  );

  const fullStaffA = await account(
    modelsA.User,
    "HTTP Staff Full A",
    "staff",
    fullRoleA._id
  );

  const noPermissionStaffA = await account(
    modelsA.User,
    "HTTP Staff None A",
    "staff",
    noPermissionsRoleA._id
  );

  const studentA = await account(
    modelsA.User,
    "HTTP Staff Student A",
    "student"
  );

  const staffB = await account(
    modelsB.User,
    "HTTP Staff Tenant B",
    "staff",
    roleB._id
  );

  const login = async (hostname, user, roleName = user.role) => {
    const response = await request({
      hostname,
      path: "/api/tenant/auth/login",
      method: "POST",
      body: {
        email: user.email,
        password: INITIAL_PASSWORD,
        role: roleName,
      },
    });

    status(response, 200, `${roleName} login`);

    assert.ok(
      response.body?.data?.accessToken,
      `${roleName} login did not return an access token`
    );

    return {
      token: response.body.data.accessToken,
      cookie: getCookiePair(
        response.cookies,
        "ems_tenant_refresh_token"
      ),
    };
  };

  const [
    adminSession,
    fullStaffSession,
    noPermissionSession,
    studentSession,
    tenantBSession,
  ] = await Promise.all([
    login(hostA, adminA),
    login(hostA, fullStaffA),
    login(hostA, noPermissionStaffA),
    login(hostA, studentA),
    login(hostB, staffB),
  ]);

  pass(
    "Tenant Admin, Staff and Student login work over HTTP"
  );

  // Authentication failures.
  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/staff",
    }),
    401,
    "missing token"
  );

  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/staff",
      token: "invalid-token",
    }),
    401,
    "invalid token"
  );

  const expiredToken = jwt.sign(
    {
      sub: String(adminA._id),
      instituteId: String(tenantA._id),
      tenantKey: tenantA.collectionPrefix,
      role: "admin",
      type: "access",
    },
    process.env.TENANT_JWT_ACCESS_SECRET,
    {
      issuer: "ems-tenant",
      audience: "ems-tenant-user",
      expiresIn: -1,
    }
  );

  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/staff",
      token: expiredToken,
    }),
    401,
    "expired token"
  );

  status(
    await request({
      hostname: hostB,
      path: "/api/tenant/staff",
      token: adminSession.token,
    }),
    401,
    "Tenant A token on Tenant B hostname"
  );

  pass(
    "Missing, invalid, expired and cross-tenant tokens are rejected"
  );

  // Admin list.
  const listResponse = await request({
    hostname: hostA,
    path: "/api/tenant/staff",
    token: adminSession.token,
  });

  status(listResponse, 200, "Admin Staff list");

  assert.ok(
    Array.isArray(listResponse.body?.data?.staff),
    "Staff list response is missing data.staff"
  );

  assert.ok(
    listResponse.body.data.staff.some(
      (item) => item.email === fullStaffA.email
    ),
    "Tenant A Staff account was not listed"
  );

  const listedStaff = listResponse.body.data.staff.find(
    (item) => item.email === fullStaffA.email
  );

  assert.equal(listedStaff.password, undefined);
  assert.equal(listedStaff.refreshTokenHash, undefined);

  pass(
    "Admin can list Tenant A Staff; sensitive fields are not exposed"
  );

  // Admin creates a Staff account.
  const createdEmail = `created-${tag}@example.test`;

  const createResponse = await request({
    hostname: hostA,
    path: "/api/tenant/staff",
    method: "POST",
    token: adminSession.token,
    body: {
      name: "HTTP Created Staff",
      email: createdEmail,
      password: INITIAL_PASSWORD,
      phone: "9876543210",
      assignedRoleId: String(fullRoleA._id),
    },
  });

  status(createResponse, 201, "Admin create Staff");

  const createdStaffId = createResponse.body?.data?.id;

  assert.ok(createdStaffId, "Created Staff ID is missing");

  records.push({
    Model: modelsA.User,
    id: createdStaffId,
  });

  const createdStaff = await modelsA.User.findById(
    createdStaffId
  )
    .select("+password")
    .lean();

  assert.ok(createdStaff);
  assert.equal(createdStaff.role, "staff");
  assert.equal(createdStaff.status, "active");
  assert.equal(
    String(createdStaff.assignedRole),
    String(fullRoleA._id)
  );
  assert.notEqual(
    createdStaff.password,
    INITIAL_PASSWORD,
    "Password was stored as plain text"
  );

  assert.equal(
    await modelsB.User.countDocuments({
      email: createdEmail,
    }),
    0,
    "Created Staff leaked into Tenant B"
  );

  pass(
    "Admin can create Staff; password is hashed and record stays in Tenant A"
  );

  // Duplicate email must be rejected.
  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/staff",
      method: "POST",
      token: adminSession.token,
      body: {
        name: "HTTP Duplicate Staff",
        email: createdEmail,
        password: INITIAL_PASSWORD,
        assignedRoleId: String(fullRoleA._id),
      },
    }),
    409,
    "duplicate Staff email"
  );

  pass("Duplicate Staff email is rejected");

  // Permission allow: Staff with all required permissions.
  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/staff",
      token: fullStaffSession.token,
    }),
    200,
    "Staff with users.view"
  );

  const staffCreatedByStaff = await request({
    hostname: hostA,
    path: "/api/tenant/staff",
    method: "POST",
    token: fullStaffSession.token,
    body: {
      name: "HTTP Staff Created By Staff",
      email: `staff-created-${tag}@example.test`,
      password: INITIAL_PASSWORD,
      assignedRoleId: String(fullRoleA._id),
    },
  });

  status(
    staffCreatedByStaff,
    201,
    "Staff with users.create"
  );

  records.push({
    Model: modelsA.User,
    id: staffCreatedByStaff.body.data.id,
  });

  pass(
    "Staff permissions users.view and users.create are accepted"
  );

  // Permission deny: Staff without permissions.
  for (const [method, path, body, label] of [
    ["GET", "/api/tenant/staff", undefined, "users.view"],
    [
      "POST",
      "/api/tenant/staff",
      {
        name: "HTTP Denied Staff",
        email: `denied-${tag}@example.test`,
        password: INITIAL_PASSWORD,
        assignedRoleId: String(fullRoleA._id),
      },
      "users.create",
    ],
    [
      "PATCH",
      `/api/tenant/staff/${createdStaffId}/status`,
      { status: "suspended" },
      "users.suspend",
    ],
    [
      "PATCH",
      `/api/tenant/staff/${createdStaffId}/password`,
      { newPassword: RESET_PASSWORD },
      "users.reset_password",
    ],
  ]) {
    status(
      await request({
        hostname: hostA,
        path,
        method,
        body,
        token: noPermissionSession.token,
      }),
      403,
      `Staff without ${label}`
    );
  }

  pass(
    "Staff without permissions is denied list, create, suspend and reset password"
  );

  // Student must not access Staff management.
  for (const [method, path, body] of [
    ["GET", "/api/tenant/staff", undefined],
    [
      "POST",
      "/api/tenant/staff",
      {
        name: "HTTP Student Attempt",
        email: `student-attempt-${tag}@example.test`,
        password: INITIAL_PASSWORD,
        assignedRoleId: String(fullRoleA._id),
      },
    ],
    [
      "PATCH",
      `/api/tenant/staff/${createdStaffId}/status`,
      { status: "suspended" },
    ],
    [
      "PATCH",
      `/api/tenant/staff/${createdStaffId}/password`,
      { newPassword: RESET_PASSWORD },
    ],
  ]) {
    status(
      await request({
        hostname: hostA,
        path,
        method,
        body,
        token: studentSession.token,
      }),
      403,
      `Student denied ${method} ${path}`
    );
  }

  pass("Student is denied all Tenant Staff management endpoints");

  // Tenant selector spoofing must not change the resolved tenant.
  const spoofedList = await request({
    hostname: hostA,
    path:
      `/api/tenant/staff?instituteId=${tenantB._id}` +
      `&collectionPrefix=${tenantB.collectionPrefix}`,
    token: adminSession.token,
  });

  status(spoofedList, 200, "spoofed tenant selectors");

  assert.ok(
    spoofedList.body.data.staff.some(
      (item) => item.email === fullStaffA.email
    )
  );

  assert.equal(
    spoofedList.body.data.staff.some(
      (item) => item.email === staffB.email
    ),
    false,
    "Tenant B Staff appeared in Tenant A list"
  );

  // A Tenant A admin cannot update Tenant B staff by ID.
  status(
    await request({
      hostname: hostA,
      path: `/api/tenant/staff/${staffB._id}/status`,
      method: "PATCH",
      token: adminSession.token,
      body: { status: "suspended" },
    }),
    404,
    "cross-tenant Staff update"
  );

  pass(
    "Tenant selector spoofing is ignored and cross-tenant Staff update is blocked"
  );

  // Password reset: revoke refresh session, verify old password fails.
  const resetTarget = await modelsA.User.findById(
    createdStaffId
  );

  assert.ok(resetTarget);

  const resetTargetSession = await login(
    hostA,
    resetTarget
  );

  status(
    await request({
      hostname: hostA,
      path: `/api/tenant/staff/${createdStaffId}/password`,
      method: "PATCH",
      token: adminSession.token,
      body: {
        newPassword: RESET_PASSWORD,
      },
    }),
    200,
    "Admin reset Staff password"
  );

  // The previous refresh cookie must no longer work.
  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/auth/refresh",
      method: "POST",
      cookie: resetTargetSession.cookie,
    }),
    401,
    "old refresh token after password reset"
  );

  const oldPasswordLogin = await request({
    hostname: hostA,
    path: "/api/tenant/auth/login",
    method: "POST",
    body: {
      email: createdEmail,
      password: INITIAL_PASSWORD,
      role: "staff",
    },
  });

  status(
    oldPasswordLogin,
    401,
    "old password after reset"
  );

  const newPasswordLogin = await request({
    hostname: hostA,
    path: "/api/tenant/auth/login",
    method: "POST",
    body: {
      email: createdEmail,
      password: RESET_PASSWORD,
      role: "staff",
    },
  });

  status(
    newPasswordLogin,
    200,
    "new password after reset"
  );

  // Access tokens are stateless and remain valid until expiry.
  // The existing middleware checks account status and tenant on each request,
  // but does not compare access tokens against the refresh-token hash.
  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/staff",
      token: resetTargetSession.token,
    }),
    200,
    "existing access token after password reset"
  );

  pass(
    "Password reset revokes refresh session; old password fails and new password works"
  );

  // Suspension: the middleware must reject an already-issued access token.
  const suspendSession = await login(
    hostA,
    fullStaffA
  );

  status(
    await request({
      hostname: hostA,
      path: `/api/tenant/staff/${fullStaffA._id}/status`,
      method: "PATCH",
      token: adminSession.token,
      body: {
        status: "suspended",
      },
    }),
    200,
    "Admin suspend Staff"
  );

  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/staff",
      token: suspendSession.token,
    }),
    403,
    "existing access token after suspension"
  );

  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/auth/refresh",
      method: "POST",
      cookie: suspendSession.cookie,
    }),
    401,
    "refresh token after suspension"
  );

  // Reactivate to verify the status endpoint supports both valid states.
  status(
    await request({
      hostname: hostA,
      path: `/api/tenant/staff/${fullStaffA._id}/status`,
      method: "PATCH",
      token: adminSession.token,
      body: {
        status: "active",
      },
    }),
    200,
    "Admin reactivate Staff"
  );

  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/staff",
      token: suspendSession.token,
    }),
    200,
    "reactivated Staff access"
  );

  pass(
    "Suspension blocks existing access and refresh tokens; reactivation restores access"
  );

  // Invalid status and invalid target IDs.
  status(
    await request({
      hostname: hostA,
      path: `/api/tenant/staff/${fullStaffA._id}/status`,
      method: "PATCH",
      token: adminSession.token,
      body: {
        status: "deleted",
      },
    }),
    400,
    "invalid Staff status"
  );

  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/staff/not-an-object-id/status",
      method: "PATCH",
      token: adminSession.token,
      body: {
        status: "suspended",
      },
    }),
    400,
    "invalid Staff ID"
  );

  pass("Invalid status and invalid Staff ID are rejected");

  // Verify no test users or roles were written into the wrong tenant.
  assert.equal(
    await modelsB.User.countDocuments({
      email: {
        $in: [
          adminA.email,
          fullStaffA.email,
          noPermissionStaffA.email,
          studentA.email,
          createdEmail,
        ],
      },
    }),
    0,
    "Tenant A users were found in Tenant B"
  );

  assert.equal(
    await modelsB.Role.countDocuments({
      name: {
        $in: [
          fullRoleA.name,
          noPermissionsRoleA.name,
        ],
      },
    }),
    0,
    "Tenant A roles were found in Tenant B"
  );

  pass("Tenant A and Tenant B Staff/Role data remain isolated");
};

try {
  await run();
} catch (error) {
  runFailed = true;
  console.error("FAIL:", error.stack || error.message);
} finally {
  await cleanup();
}

if (runFailed || cleanupFailed) {
  process.exitCode = 1;
} else {
  console.log("RESULT: Tenant Staff HTTP integration completed successfully");
}
