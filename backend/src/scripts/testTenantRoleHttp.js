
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
const PASSWORD = "HttpRole!Initial123";
const tag = crypto.randomBytes(8).toString("hex");

const REQUIRED = ["User", "Role"];

let mongoose;
let server;
let port;
let records = [];
let beforeCollections = new Set();
let cleanupFailed = false;
let runFailed = false;

const pass = (message) =>
  console.log(`PASS: ${message}`);

const request = ({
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

          resolve({
            status: res.statusCode,
            body: parsed,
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

const createAccount = (
  User,
  name,
  role,
  assignedRole = null
) =>
  track(User, {
    name,
    email:
      `${name.toLowerCase().replace(/[^a-z0-9]/g, "-")}` +
      `-${tag}@example.test`,
    password: PASSWORD,
    role,
    status: "active",
    assignedRole,
  });

const cleanup = async () => {
  if (server) {
    await new Promise((resolve) =>
      server.close(resolve)
    );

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
            `Expected one deletion, received ${result.deletedCount}`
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
      const rows = await mongoose.connection.db
        .listCollections({}, { nameOnly: true })
        .toArray();

      const afterCollections = new Set(
        rows.map((item) => item.name)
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
      console.error(
        `CLEANUP FAILED: MongoDB disconnect: ${error.message}`
      );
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
    roleRouteModule,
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
    import("../routes/tenantRole.routes.js"),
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

  // Register the central model only.
  // Do not read or modify central Institute records.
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

    namespaces.get(prefix).add(
      match[2].toLowerCase()
    );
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
        name: `HTTP Role ${id.slice(-6)}`,
        slug: `http-role-${id.slice(-6)}`,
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

  // Verify required collections already exist.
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

  // Test-only resolver. No central Institute lookup or mutation.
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

  app.use(
    "/api/tenant/auth",
    resolve,
    context.attachTenantModels,
    tenantAuthRoutes
  );

  app.use(
    "/api/tenant/roles",
    roleRouteModule.createTenantRoleRouter({
      resolveTenantMiddleware: resolve,
      attachTenantModelsMiddleware:
        context.attachTenantModels,
      authenticateTenantMiddleware:
        auth.authenticateTenant,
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
      message:
        error.message || "HTTP integration error",
    });
  });

  await new Promise((resolveListen, reject) => {
    server = app.listen(
      0,
      "127.0.0.1",
      (error) =>
        error
          ? reject(error)
          : resolveListen()
    );
  });

  port = server.address().port;

  const hostA = `${tenantA.slug}.localhost`;
  const hostB = `${tenantB.slug}.localhost`;

  const createRole = (
    Model,
    name,
    permissions
  ) =>
    track(Model, {
      name: `${name}-${tag}`,
      label: name,
      description: "Temporary HTTP Role integration role",
      roleType: "staff",
      permissions,
      isSystem: false,
      isActive: true,
    });

  const staffPermissions = [
    "roles.view",
    "roles.create",
    "roles.update",
    "roles.delete",
  ];

  const managePermissions = [
    ...staffPermissions,
    "roles.manage_permissions",
  ];

  // Tenant A fixtures.
  const staffRoleA = await createRole(
    modelsA.Role,
    "http-role-staff",
    staffPermissions
  );

  const managerRoleA = await createRole(
    modelsA.Role,
    "http-role-manager",
    managePermissions
  );

  const noPermissionRoleA = await createRole(
    modelsA.Role,
    "http-role-no-permission",
    []
  );

  // Tenant B fixture.
  const roleB = await createRole(
    modelsB.Role,
    "http-role-tenant-b",
    staffPermissions
  );

  const adminA = await createAccount(
    modelsA.User,
    "HTTP Role Admin A",
    "admin"
  );

  const staffA = await createAccount(
    modelsA.User,
    "HTTP Role Staff A",
    "staff",
    staffRoleA._id
  );

  const managerA = await createAccount(
    modelsA.User,
    "HTTP Role Manager A",
    "staff",
    managerRoleA._id
  );

  const noPermissionStaffA = await createAccount(
    modelsA.User,
    "HTTP Role No Permission A",
    "staff",
    noPermissionRoleA._id
  );

  const studentA = await createAccount(
    modelsA.User,
    "HTTP Role Student A",
    "student"
  );

  const staffB = await createAccount(
    modelsB.User,
    "HTTP Role Staff B",
    "staff",
    roleB._id
  );

  const login = async (hostname, user) => {
    const response = await request({
      hostname,
      path: "/api/tenant/auth/login",
      method: "POST",
      body: {
        email: user.email,
        password: PASSWORD,
        role: user.role,
      },
    });

    status(response, 200, `${user.role} login`);

    assert.ok(
      response.body?.data?.accessToken,
      `${user.role} login did not return an access token`
    );

    return response.body.data.accessToken;
  };

  const [
    adminToken,
    staffToken,
    managerToken,
    noPermissionToken,
    studentToken,
    tenantBToken,
  ] = await Promise.all([
    login(hostA, adminA),
    login(hostA, staffA),
    login(hostA, managerA),
    login(hostA, noPermissionStaffA),
    login(hostA, studentA),
    login(hostB, staffB),
  ]);

  pass(
    "Tenant Admin, Staff and Student login work over HTTP"
  );

  // Authentication rejection checks.
  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/roles",
    }),
    401,
    "missing token"
  );

  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/roles",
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
      path: "/api/tenant/roles",
      token: expiredToken,
    }),
    401,
    "expired token"
  );

  status(
    await request({
      hostname: hostB,
      path: "/api/tenant/roles",
      token: adminToken,
    }),
    401,
    "Tenant A token on Tenant B hostname"
  );

  pass(
    "Missing, invalid, expired and cross-tenant tokens are rejected"
  );

  // Admin reads available permissions.
  const permissionResponse = await request({
    hostname: hostA,
    path: "/api/tenant/roles/permissions",
    token: adminToken,
  });

  status(
    permissionResponse,
    200,
    "Admin available permissions"
  );

  assert.ok(
    permissionResponse.body.data.includes("roles.view")
  );

  assert.ok(
    permissionResponse.body.data.includes(
      "roles.manage_permissions"
    )
  );

  assert.equal(
    permissionResponse.body.data.includes(
      "student.profile.view"
    ),
    false
  );

  pass(
    "Admin can load the registered permission list"
  );

  // Admin lists only Tenant A custom Staff roles.
  const listResponse = await request({
    hostname: hostA,
    path: "/api/tenant/roles",
    token: adminToken,
  });

  status(listResponse, 200, "Admin Role list");

  assert.ok(Array.isArray(listResponse.body.data));

  assert.ok(
    listResponse.body.data.some(
      (role) => role.name === staffRoleA.name
    )
  );

  assert.equal(
    listResponse.body.data.some(
      (role) => role.name === roleB.name
    ),
    false,
    "Tenant B role appeared in Tenant A list"
  );

  pass(
    "Admin can list custom Staff roles; Tenant B roles remain isolated"
  );

  // Admin creates a new custom Staff role through HTTP.
  const createdName = `http-created-${tag}`;

  const createResponse = await request({
    hostname: hostA,
    path: "/api/tenant/roles",
    method: "POST",
    token: adminToken,
    body: {
      name: createdName.toUpperCase(),
      label: "HTTP Created Role",
      description: "Created through Role API",
      permissions: ["students.view", "courses.view"],
    },
  });

  status(createResponse, 201, "Admin create Role");

  const createdRoleId = createResponse.body?.data?.id;

  assert.ok(createdRoleId, "Created Role ID is missing");

  records.push({
    Model: modelsA.Role,
    id: createdRoleId,
  });

  const createdRole = await modelsA.Role.findById(
    createdRoleId
  ).lean();

  assert.ok(createdRole);
  assert.equal(createdRole.name, createdName);
  assert.equal(createdRole.roleType, "staff");
  assert.equal(createdRole.isSystem, false);
  assert.equal(createdRole.isActive, true);
  assert.deepEqual(
    createdRole.permissions,
    ["students.view", "courses.view"]
  );

  assert.equal(
    await modelsB.Role.countDocuments({
      name: createdName,
    }),
    0,
    "Created role leaked into Tenant B"
  );

  pass(
    "Admin can create a normalized custom Staff role in Tenant A only"
  );

  // Duplicate role name must be rejected.
  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/roles",
      method: "POST",
      token: adminToken,
      body: {
        name: createdName,
        label: "Duplicate Role",
        permissions: [],
      },
    }),
    409,
    "duplicate Role name"
  );

  pass("Duplicate Role names are rejected");

  // Staff with roles.view can list roles and permissions.
  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/roles",
      token: staffToken,
    }),
    200,
    "Staff roles.view"
  );

  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/roles/permissions",
      token: staffToken,
    }),
    200,
    "Staff permission list"
  );

  // Staff with roles.create can create a custom role.
  const staffCreatedName = `http-staff-created-${tag}`;

  const staffCreateResponse = await request({
    hostname: hostA,
    path: "/api/tenant/roles",
    method: "POST",
    token: staffToken,
    body: {
      name: staffCreatedName,
      label: "Staff Created Role",
      permissions: [],
    },
  });

  status(
    staffCreateResponse,
    201,
    "Staff with roles.create"
  );

  records.push({
    Model: modelsA.Role,
    id: staffCreateResponse.body.data.id,
  });

  pass(
    "Staff with roles.view and roles.create permissions is allowed"
  );

  // Staff with roles.update can update descriptive details.
  status(
    await request({
      hostname: hostA,
      path: `/api/tenant/roles/${createdRoleId}`,
      method: "PUT",
      token: staffToken,
      body: {
        label: "Updated By Staff",
        description: "Updated without permission changes",
      },
    }),
    200,
    "Staff update role details"
  );

  // But changing permissions additionally requires roles.manage_permissions.
  status(
    await request({
      hostname: hostA,
      path: `/api/tenant/roles/${createdRoleId}`,
      method: "PUT",
      token: staffToken,
      body: {
        permissions: ["students.view"],
      },
    }),
    403,
    "Staff without roles.manage_permissions"
  );

  // Staff with roles.manage_permissions may change permissions.
  status(
    await request({
      hostname: hostA,
      path: `/api/tenant/roles/${createdRoleId}`,
      method: "PUT",
      token: managerToken,
      body: {
        permissions: ["students.view", "courses.view"],
      },
    }),
    200,
    "Staff with roles.manage_permissions"
  );

  pass(
    "Role update requires roles.update; permission changes additionally require roles.manage_permissions"
  );

  // Staff without Role permissions must be denied.
  for (const [method, path, body, label] of [
    [
      "GET",
      "/api/tenant/roles",
      undefined,
      "roles.view",
    ],
    [
      "GET",
      "/api/tenant/roles/permissions",
      undefined,
      "roles.view",
    ],
    [
      "POST",
      "/api/tenant/roles",
      {
        name: `denied-${tag}`,
        label: "Denied Role",
        permissions: [],
      },
      "roles.create",
    ],
    [
      "PUT",
      `/api/tenant/roles/${createdRoleId}`,
      { label: "Denied Update" },
      "roles.update",
    ],
    [
      "DELETE",
      `/api/tenant/roles/${createdRoleId}`,
      undefined,
      "roles.delete",
    ],
  ]) {
    status(
      await request({
        hostname: hostA,
        path,
        method,
        body,
        token: noPermissionToken,
      }),
      403,
      `Staff without ${label}`
    );
  }

  pass(
    "Staff without Role permissions is denied all Role management operations"
  );

  // Student cannot access Role management.
  for (const [method, path, body] of [
    ["GET", "/api/tenant/roles", undefined],
    [
      "GET",
      "/api/tenant/roles/permissions",
      undefined,
    ],
    [
      "POST",
      "/api/tenant/roles",
      {
        name: `student-denied-${tag}`,
        label: "Student Attempt",
        permissions: [],
      },
    ],
    [
      "PUT",
      `/api/tenant/roles/${createdRoleId}`,
      { label: "Student Update" },
    ],
    [
      "DELETE",
      `/api/tenant/roles/${createdRoleId}`,
      undefined,
    ],
  ]) {
    status(
      await request({
        hostname: hostA,
        path,
        method,
        body,
        token: studentToken,
      }),
      403,
      `Student denied ${method} ${path}`
    );
  }

  pass(
    "Student is denied all Tenant Role management operations"
  );

  // Role deletion and deactivation must be blocked while Staff are assigned.
  status(
    await request({
      hostname: hostA,
      path: `/api/tenant/roles/${staffRoleA._id}`,
      method: "PUT",
      token: adminToken,
      body: {
        isActive: false,
      },
    }),
    409,
    "deactivate assigned Staff role"
  );

  status(
    await request({
      hostname: hostA,
      path: `/api/tenant/roles/${staffRoleA._id}`,
      method: "DELETE",
      token: adminToken,
    }),
    409,
    "delete assigned Staff role"
  );

  pass(
    "Assigned Staff roles cannot be deactivated or deleted"
  );

  // Tenant selector spoofing must not switch the tenant.
  const spoofedList = await request({
    hostname: hostA,
    path:
      `/api/tenant/roles?instituteId=${tenantB._id}` +
      `&collectionPrefix=${tenantB.collectionPrefix}`,
    token: adminToken,
  });

  status(
    spoofedList,
    200,
    "spoofed tenant selectors"
  );

  assert.ok(
    spoofedList.body.data.some(
      (role) => role.name === staffRoleA.name
    )
  );

  assert.equal(
    spoofedList.body.data.some(
      (role) => role.name === roleB.name
    ),
    false,
    "Tenant B role appeared after selector spoofing"
  );

  // Tenant A cannot update or delete Tenant B role by its ID.
  status(
    await request({
      hostname: hostA,
      path: `/api/tenant/roles/${roleB._id}`,
      method: "PUT",
      token: adminToken,
      body: {
        label: "Cross Tenant Update",
      },
    }),
    404,
    "cross-tenant Role update"
  );

  status(
    await request({
      hostname: hostA,
      path: `/api/tenant/roles/${roleB._id}`,
      method: "DELETE",
      token: adminToken,
    }),
    404,
    "cross-tenant Role delete"
  );

  pass(
    "Tenant selector spoofing is ignored; cross-tenant Role update and delete are blocked"
  );

  // Invalid Role IDs and invalid permission names.
  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/roles/not-an-object-id",
      method: "PUT",
      token: adminToken,
      body: {
        label: "Invalid ID",
      },
    }),
    400,
    "invalid Role ID"
  );

  status(
    await request({
      hostname: hostA,
      path: "/api/tenant/roles",
      method: "POST",
      token: adminToken,
      body: {
        name: `invalid-permission-${tag}`,
        label: "Invalid Permission Role",
        permissions: ["not.a.real.permission"],
      },
    }),
    400,
    "invalid permission"
  );

  pass(
    "Invalid Role IDs and unknown permission names are rejected"
  );

  // Delete the unassigned role created through the API.
  status(
    await request({
      hostname: hostA,
      path: `/api/tenant/roles/${createdRoleId}`,
      method: "DELETE",
      token: adminToken,
    }),
    200,
    "delete unassigned custom Role"
  );

  const deletedRole = await modelsA.Role.findById(
    createdRoleId
  );

  assert.equal(deletedRole, null);

  // Remove it from cleanup tracking because it has already been deleted.
  records = records.filter(
    (item) =>
      !(
        item.Model === modelsA.Role &&
        String(item.id) === String(createdRoleId)
      )
  );

  pass(
    "Admin can delete an unassigned custom Staff role"
  );

  // Verify tenant isolation directly in both databases' tenant collections.
  assert.equal(
    await modelsA.Role.countDocuments({
      name: roleB.name,
    }),
    0
  );

  assert.equal(
    await modelsB.Role.countDocuments({
      name: createdName,
    }),
    0
  );

  pass(
    "Tenant A and Tenant B Role collections remain isolated"
  );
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
}
