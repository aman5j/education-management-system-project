
import test from "node:test";
import assert from "node:assert/strict";

import {
  getTenantStaff,
  createTenantStaff,
  updateTenantStaffStatus,
  resetTenantStaffPassword,
} from "../controllers/tenantStaff.controller.js";

const USER_ID = "6b098f3ecfef527d1a4a93b4";
const ROLE_ID = "6b098f3ecfef527d1a4a93b5";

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

const makeQuery = (value) => ({
  select() {
    return this;
  },

  populate() {
    return this;
  },

  sort() {
    return this;
  },

  skip() {
    return this;
  },

  limit() {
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

const createStaffDocument = (overrides = {}) => ({
  _id: USER_ID,
  name: "Test Staff",
  email: "staff@example.com",
  phone: "9876543210",
  role: "staff",
  status: "active",
  password: "old-hashed-password",
  refreshTokenHash: "old-refresh-hash",
  assignedRole: {
    _id: ROLE_ID,
    name: "teacher",
    label: "Teacher",
    permissions: ["students.view"],
    isActive: true,
  },
  createdAt: new Date("2026-01-01T00:00:00Z"),
  lastLoginAt: null,
  saved: false,

  async save() {
    this.saved = true;
    return this;
  },

  ...overrides,
});

const createRoleDocument = (overrides = {}) => ({
  _id: ROLE_ID,
  name: "teacher",
  label: "Teacher",
  roleType: "staff",
  isSystem: false,
  isActive: true,
  permissions: ["students.view"],
  ...overrides,
});

const createRequest = ({
  params = { id: USER_ID },
  query = {},
  body = {},
  user = createStaffDocument(),
  users = [],
  total = users.length,
  role = createRoleDocument(),
  duplicateUser = null,
  createdUser = null,
  admin = { _id: "6b098f3ecfef527d1a4a93b6" },
} = {}) => {
  const calls = {
    userFind: [],
    userFindOne: [],
    userFindById: [],
    userCreate: [],
    userCount: [],
    roleFindOne: [],
  };

  const User = {
    find(filter) {
      calls.userFind.push(filter);
      return makeQuery(users);
    },

    countDocuments: async (filter) => {
      calls.userCount.push(filter);
      return total;
    },

    findOne(filter) {
      calls.userFindOne.push(filter);

      if (filter.email) {
        return makeQuery(duplicateUser);
      }

      if (filter._id) {
        return makeQuery(
          user && String(user._id) === String(filter._id)
            ? user
            : null
        );
      }

      return makeQuery(null);
    },

    findById(id) {
      calls.userFindById.push(id);
      return makeQuery(createdUser || user);
    },

    async create(data) {
      calls.userCreate.push(data);
      return createdUser || createStaffDocument(data);
    },
  };


const Role = {
  findOne(filter) {
    calls.roleFindOne.push(filter);

    const matches =
      role &&
      String(role._id) === String(filter._id) &&
      role.roleType === filter.roleType &&
      role.isSystem === filter.isSystem &&
      role.isActive === filter.isActive;

    return makeQuery(matches ? role : null);
  },
};


  const models = { User, Role };

  return {
    params,
    query,
    body,
    calls,
    tenantUser: admin,

    getTenantModel(name) {
      if (!models[name]) {
        throw new Error(`Unexpected tenant model: ${name}`);
      }

      return models[name];
    },
  };
};

const failNext = (error) => {
  if (error) throw error;
};

test("lists tenant Staff with pagination and safe fields", async () => {
  const staff = createStaffDocument();

  const req = createRequest({
    query: {
      search: "Test",
      status: "active",
      page: "2",
      limit: "5",
    },
    users: [staff],
    total: 11,
  });

  const res = createResponse();

  await getTenantStaff(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.staff.length, 1);
  assert.equal(res.body.data.pagination.page, 2);
  assert.equal(res.body.data.pagination.limit, 5);
  assert.equal(res.body.data.pagination.total, 11);

  assert.equal(req.calls.userFind[0].role, "staff");
  assert.equal(req.calls.userFind[0].status, "active");
  assert.ok(req.calls.userFind[0].$or);

  assert.equal(
    Object.hasOwn(res.body.data.staff[0], "password"),
    false
  );
});

test("rejects invalid Staff status filter", async () => {
  const req = createRequest({
    query: { status: "pending" },
  });

  const res = createResponse();

  await getTenantStaff(req, res, failNext);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.errorCode, "INVALID_STAFF_STATUS");
});

test("lists Staff without status filter when omitted", async () => {
  const req = createRequest({
    users: [],
    total: 0,
  });

  const res = createResponse();

  await getTenantStaff(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(
    Object.hasOwn(req.calls.userFind[0], "status"),
    false
  );
});

test("creates Staff with normalized email and tenant Role", async () => {
  const req = createRequest({
    body: {
      name: " Test Staff ",
      email: " STAFF@EXAMPLE.COM ",
      password: "StrongPassword123",
      phone: "9876543210",
      assignedRoleId: ROLE_ID,
    },
  });

  const res = createResponse();

  await createTenantStaff(req, res, failNext);

  assert.equal(res.statusCode, 201);
  assert.equal(req.calls.roleFindOne.length, 1);
  assert.deepEqual(req.calls.roleFindOne[0], {
    _id: ROLE_ID,
    roleType: "staff",
    isSystem: false,
    isActive: true,
  });

  assert.equal(req.calls.userCreate.length, 1);

  const payload = req.calls.userCreate[0];

  assert.equal(payload.name, "Test Staff");
  assert.equal(payload.email, "staff@example.com");
  assert.equal(payload.role, "staff");
  assert.equal(payload.status, "active");
  assert.equal(payload.assignedRole, ROLE_ID);
  assert.equal(payload.password, "StrongPassword123");
  assert.equal(payload.createdBy, req.tenantUser._id);

  assert.equal(res.body.data.role, "staff");
});

test("rejects invalid Staff name, email, password and phone", async () => {
  const cases = [
    {
      body: {
        name: "A",
        email: "staff@example.com",
        password: "StrongPassword123",
        assignedRoleId: ROLE_ID,
      },
      code: "INVALID_STAFF_NAME",
    },
    {
      body: {
        name: "Test Staff",
        email: "invalid-email",
        password: "StrongPassword123",
        assignedRoleId: ROLE_ID,
      },
      code: "INVALID_STAFF_EMAIL",
    },
    {
      body: {
        name: "Test Staff",
        email: "staff@example.com",
        password: "short",
        assignedRoleId: ROLE_ID,
      },
      code: "INVALID_STAFF_PASSWORD",
    },
    {
      body: {
        name: "Test Staff",
        email: "staff@example.com",
        password: "StrongPassword123",
        phone: 12345,
        assignedRoleId: ROLE_ID,
      },
      code: "INVALID_STAFF_PHONE",
    },
  ];

  for (const item of cases) {
    const req = createRequest({ body: item.body });
    const res = createResponse();

    await createTenantStaff(req, res, failNext);

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.errorCode, item.code);
    assert.equal(req.calls.userCreate.length, 0);
  }
});

test("rejects invalid assigned Role ID", async () => {
  const req = createRequest({
    body: {
      name: "Test Staff",
      email: "staff@example.com",
      password: "StrongPassword123",
      assignedRoleId: "invalid",
    },
  });

  const res = createResponse();

  await createTenantStaff(req, res, failNext);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.errorCode, "INVALID_STAFF_ROLE_ID");
  assert.equal(req.calls.roleFindOne.length, 0);
});

test("rejects missing, inactive or system assigned Role", async () => {
  const cases = [
    null,
    createRoleDocument({ isActive: false }),
    createRoleDocument({ isSystem: true }),
  ];

  for (const role of cases) {
    const req = createRequest({
      role,
      body: {
        name: "Test Staff",
        email: "staff@example.com",
        password: "StrongPassword123",
        assignedRoleId: ROLE_ID,
      },
    });

    const res = createResponse();

    await createTenantStaff(req, res, failNext);

    assert.equal(res.statusCode, 400);
    assert.equal(
      res.body.errorCode,
      "STAFF_ROLE_NOT_AVAILABLE"
    );

    assert.equal(req.calls.userCreate.length, 0);
  }
});

test("rejects duplicate Staff email", async () => {
  const req = createRequest({
    duplicateUser: { _id: USER_ID },
    body: {
      name: "Test Staff",
      email: "staff@example.com",
      password: "StrongPassword123",
      assignedRoleId: ROLE_ID,
    },
  });

  const res = createResponse();

  await createTenantStaff(req, res, failNext);

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.errorCode, "DUPLICATE_STAFF_EMAIL");
  assert.equal(req.calls.userCreate.length, 0);
});

test("suspends Staff and revokes refresh token", async () => {
  const staff = createStaffDocument({
    refreshTokenHash: "refresh-hash",
  });

  const req = createRequest({
    user: staff,
    body: { status: "suspended" },
  });

  const res = createResponse();

  await updateTenantStaffStatus(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(staff.status, "suspended");
  assert.equal(staff.refreshTokenHash, null);
  assert.equal(staff.saved, true);
});

test("activates Staff without creating a refresh token", async () => {
  const staff = createStaffDocument({
    status: "suspended",
    refreshTokenHash: null,
  });

  const req = createRequest({
    user: staff,
    body: { status: "active" },
  });

  const res = createResponse();

  await updateTenantStaffStatus(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(staff.status, "active");
  assert.equal(staff.refreshTokenHash, null);
});

test("rejects invalid Staff status update", async () => {
  const req = createRequest({
    body: { status: "pending" },
  });

  const res = createResponse();

  await updateTenantStaffStatus(req, res, failNext);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.errorCode, "INVALID_STAFF_STATUS");
});

test("rejects invalid and missing Staff IDs on status update", async () => {
  const invalid = createRequest({
    params: { id: "invalid" },
    body: { status: "active" },
  });

  const invalidResponse = createResponse();

  await updateTenantStaffStatus(
    invalid,
    invalidResponse,
    failNext
  );

  assert.equal(invalidResponse.statusCode, 400);

  const missing = createRequest({
    user: null,
    body: { status: "active" },
  });

  const missingResponse = createResponse();

  await updateTenantStaffStatus(
    missing,
    missingResponse,
    failNext
  );

  assert.equal(missingResponse.statusCode, 404);
});

test("resets Staff password and revokes refresh token", async () => {
  const staff = createStaffDocument({
    refreshTokenHash: "old-refresh-hash",
  });

  const req = createRequest({
    user: staff,
    body: {
      newPassword: "NewStrongPassword123",
    },
  });

  const res = createResponse();

  await resetTenantStaffPassword(req, res, failNext);

  assert.equal(res.statusCode, 200);
  assert.equal(staff.password, "NewStrongPassword123");
  assert.equal(staff.refreshTokenHash, null);
  assert.equal(staff.saved, true);

  assert.equal(
    Object.hasOwn(res.body, "password"),
    false
  );
});

test("rejects invalid Staff password reset values", async () => {
  const cases = ["short", "x".repeat(129), null];

  for (const newPassword of cases) {
    const req = createRequest({
      body: { newPassword },
    });

    const res = createResponse();

    await resetTenantStaffPassword(req, res, failNext);

    assert.equal(res.statusCode, 400);
    assert.equal(
      res.body.errorCode,
      "INVALID_STAFF_PASSWORD"
    );
  }
});

test("rejects missing Staff on password reset", async () => {
  const req = createRequest({
    user: null,
    body: {
      newPassword: "NewStrongPassword123",
    },
  });

  const res = createResponse();

  await resetTenantStaffPassword(req, res, failNext);

  assert.equal(res.statusCode, 404);
  assert.equal(res.body.errorCode, "STAFF_NOT_FOUND");
});

test("tenant Staff controller uses only tenant model accessors", async () => {
  const fs = await import("node:fs/promises");

  const code = await fs.readFile(
    new URL(
      "../controllers/tenantStaff.controller.js",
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
