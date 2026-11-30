
import test from "node:test";
import assert from "node:assert/strict";

import {
  getTenantRoles,
  getTenantAvailablePermissions,
  createTenantRole,
  updateTenantRole,
  deleteTenantRole,
} from "../controllers/tenantRole.controller.js";

const ROLE_ID = "6b098f3ecfef527d1a4a93b5";
const ADMIN_ID = "6b098f3ecfef527d1a4a93b6";

const createResponse = () => ({
  statusCode: 200,
  body: null,

  status(code) {
    this.statusCode = code;
    return this;
  },

  json(body) {
    this.body = body;
    return this;
  },
});

const makeSelectQuery = (value) => ({
  select() {
    return this;
  },

  then(resolve, reject) {
    return Promise.resolve(value).then(resolve, reject);
  },

  catch(reject) {
    return Promise.resolve(value).catch(reject);
  },
});

const makeListQuery = (value) => ({
  sort() {
    return this;
  },

  lean() {
    return this;
  },

  then(resolve, reject) {
    return Promise.resolve(value).then(resolve, reject);
  },

  catch(reject) {
    return Promise.resolve(value).catch(reject);
  },
});

const createRoleDocument = (overrides = {}) => ({
  _id: ROLE_ID,
  name: "teacher",
  label: "Teacher",
  description: "Teaching staff",
  roleType: "staff",
  isSystem: false,
  isActive: true,
  permissions: ["students.view"],
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-02T00:00:00Z"),
  saved: false,

  async save() {
    this.saved = true;
    return this;
  },

  ...overrides,
});

const createRequest = ({
  params = { id: ROLE_ID },
  body = {},
  roles = [createRoleDocument()],
  role = createRoleDocument(),
  duplicateRole = null,
  assignedUsers = null,
  userRole = "admin",
  assignedRolePermissions = [],
} = {}) => {
  const calls = {
    roleFind: [],
    roleFindOne: [],
    roleFindById: [],
    roleCreate: [],
    roleDelete: [],
    userExists: [],
  };

  const Role = {
    find(filter) {
      calls.roleFind.push(filter);
      return makeListQuery(roles);
    },

    findOne(filter) {
      calls.roleFindOne.push(filter);
      return makeSelectQuery(duplicateRole);
    },

    async findById(id) {
      calls.roleFindById.push(id);
      return role;
    },

    async create(data) {
      calls.roleCreate.push(data);
      return createRoleDocument(data);
    },

    async deleteOne(filter) {
      calls.roleDelete.push(filter);
      return { deletedCount: 1 };
    },
  };

  const User = {
    async exists(filter) {
      calls.userExists.push(filter);
      return assignedUsers;
    },
  };

  return {
    params,
    body,
    calls,
    tenantUser: {
      _id: ADMIN_ID,
      role: userRole,
      assignedRole: {
        isActive: true,
        permissions: assignedRolePermissions,
      },
    },

    getTenantModel(name) {
      if (name === "Role") return Role;
      if (name === "User") return User;

      throw new Error(`Unexpected tenant model: ${name}`);
    },
  };
};

const failNext = (error) => {
  if (error) throw error;
};

test("lists only custom Staff roles from the tenant model", async () => {
  const req = createRequest({
    roles: [createRoleDocument()],
  });

  const res = createResponse();

  await getTenantRoles(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.length, 1);

  assert.deepEqual(req.calls.roleFind[0], {
    roleType: "staff",
    isSystem: false,
  });

  assert.equal(res.body.data[0].name, "teacher");
});

test("returns the existing permission registry", async () => {
  const req = createRequest();
  const res = createResponse();

  await getTenantAvailablePermissions(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.ok(res.body.data.includes("roles.view"));
  assert.ok(res.body.data.includes("students.view"));
  assert.equal(
    res.body.data.includes("student.profile.view"),
    false
  );
});

test("creates a custom Staff role with normalized values", async () => {
  const req = createRequest({
    body: {
      name: "  TEACHER  ",
      label: "  Teacher  ",
      description: " Teaching staff ",
      permissions: ["students.view", "courses.view"],
    },
  });

  const res = createResponse();

  await createTenantRole(req, res, failNext);

  assert.equal(res.statusCode, 201);
  assert.equal(req.calls.roleCreate.length, 1);

  const payload = req.calls.roleCreate[0];

  assert.equal(payload.name, "teacher");
  assert.equal(payload.label, "Teacher");
  assert.equal(payload.description, "Teaching staff");
  assert.deepEqual(
    payload.permissions,
    ["students.view", "courses.view"]
  );
  assert.equal(payload.roleType, "staff");
  assert.equal(payload.isSystem, false);
  assert.equal(payload.isActive, true);
});

test("rejects invalid role name, label and description", async () => {
  const cases = [
    {
      body: {
        name: "Invalid Role!",
        label: "Invalid",
      },
      code: "INVALID_ROLE_NAME",
    },
    {
      body: {
        name: "teacher",
        label: " ",
      },
      code: "INVALID_ROLE_DETAILS",
    },
    {
      body: {
        name: "teacher",
        label: "T".repeat(81),
      },
      code: "INVALID_ROLE_LABEL",
    },
    {
      body: {
        name: "teacher",
        label: "Teacher",
        description: "D".repeat(301),
      },
      code: "INVALID_ROLE_DESCRIPTION",
    },
  ];

  for (const item of cases) {
    const req = createRequest({ body: item.body });
    const res = createResponse();

    await createTenantRole(req, res, failNext);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.errorCode, item.code);
  }
});

test("rejects invalid permissions during role creation", async () => {
  const req = createRequest({
    body: {
      name: "teacher",
      label: "Teacher",
      permissions: ["not.a.real.permission"],
    },
  });

  const res = createResponse();

  await createTenantRole(req, res, failNext);

  assert.equal(res.statusCode, 400);
  assert.equal(
    res.body.errorCode,
    "INVALID_ROLE_PERMISSIONS"
  );
  assert.equal(req.calls.roleCreate.length, 0);
});

test("rejects duplicate role names", async () => {
  const req = createRequest({
    body: {
      name: "teacher",
      label: "Teacher",
    },
    duplicateRole: { _id: ROLE_ID },
  });

  const res = createResponse();

  await createTenantRole(req, res, failNext);

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.errorCode, "DUPLICATE_ROLE_NAME");
});

test("updates role details without requiring permission-management access", async () => {
  const role = createRoleDocument();

  const req = createRequest({
    role,
    userRole: "staff",
    assignedRolePermissions: ["roles.update"],
    body: {
      label: "Senior Teacher",
      description: "Senior teaching staff",
    },
  });

  const res = createResponse();

  await updateTenantRole(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(role.label, "Senior Teacher");
  assert.equal(role.description, "Senior teaching staff");
  assert.equal(role.saved, true);
});

test("requires roles.manage_permissions when a Staff member changes permissions", async () => {
  const req = createRequest({
    userRole: "staff",
    assignedRolePermissions: ["roles.update"],
    body: {
      permissions: ["students.view", "courses.view"],
    },
  });

  const res = createResponse();

  await updateTenantRole(req, res, failNext);

  assert.equal(res.statusCode, 403);
  assert.equal(
    res.body.errorCode,
    "ROLE_PERMISSION_MANAGEMENT_FORBIDDEN"
  );
});

test("blocks deactivation when Staff accounts are assigned", async () => {
  const req = createRequest({
    assignedUsers: { _id: ADMIN_ID },
    body: {
      isActive: false,
    },
  });

  const res = createResponse();

  await updateTenantRole(req, res, failNext);

  assert.equal(res.statusCode, 409);
  assert.equal(
    res.body.errorCode,
    "ROLE_HAS_ASSIGNED_STAFF"
  );
});

test("allows Admin to update role permissions", async () => {
  const role = createRoleDocument();

  const req = createRequest({
    role,
    body: {
      permissions: ["students.view", "courses.view"],
    },
  });

  const res = createResponse();

  await updateTenantRole(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(
    role.permissions,
    ["students.view", "courses.view"]
  );
  assert.equal(role.saved, true);
});

test("rejects invalid role IDs", async () => {
  const req = createRequest({
    params: { id: "invalid-id" },
  });

  const res = createResponse();

  await updateTenantRole(req, res, failNext);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.errorCode, "INVALID_ROLE_ID");
});

test("does not update system or non-Staff roles", async () => {
  const protectedRoles = [
    createRoleDocument({
      roleType: "system",
      isSystem: true,
    }),
    createRoleDocument({
      roleType: "legacy",
      isSystem: false,
    }),
  ];

  for (const role of protectedRoles) {
    const req = createRequest({
      role,
      body: { label: "Changed" },
    });

    const res = createResponse();

    await updateTenantRole(req, res, failNext);

    assert.equal(res.statusCode, 404);
    assert.equal(res.body.errorCode, "ROLE_NOT_FOUND");
    assert.equal(role.saved, false);
  }
});

test("blocks deletion when Staff accounts are assigned", async () => {
  const req = createRequest({
    assignedUsers: { _id: ADMIN_ID },
  });

  const res = createResponse();

  await deleteTenantRole(req, res, failNext);

  assert.equal(res.statusCode, 409);
  assert.equal(
    res.body.errorCode,
    "ROLE_HAS_ASSIGNED_STAFF"
  );
  assert.equal(req.calls.roleDelete.length, 0);
});

test("deletes an unassigned custom Staff role", async () => {
  const role = createRoleDocument();

  const req = createRequest({
    role,
    assignedUsers: null,
  });

  const res = createResponse();

  await deleteTenantRole(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(req.calls.roleDelete.length, 1);
  assert.deepEqual(req.calls.roleDelete[0], {
    _id: role._id,
  });
});

test("tenant Role controller uses only tenant model accessors", async () => {
  const fs = await import("node:fs/promises");

  const code = await fs.readFile(
    new URL(
      "../controllers/tenantRole.controller.js",
      import.meta.url
    ),
    "utf8"
  );

  assert.match(code, /req\.getTenantModel/);

  assert.doesNotMatch(
    code,
    /from\s+["']\.\.\/models\/(User|Role)\.js["']/
  );
});
