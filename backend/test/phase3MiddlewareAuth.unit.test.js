import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

import User from "../src/models/User.js";
import Role from "../src/models/Role.js";
import { authenticate, authorizeRoles } from "../src/middleware/auth.middleware.js";
import {
  resolveHostInstitute,
  resolveInstitute,
} from "../src/middleware/resolveInstitute.middleware.js";
import { isCorsOriginAllowed } from "../src/app.js";
import connectDB, { getMongoConnectionOptions } from "../src/config/db.js";
import getInstituteModel from "../src/models/Institute.js";

const INSTITUTE_A = new mongoose.Types.ObjectId("660000000000000000000101");
const INSTITUTE_B = new mongoose.Types.ObjectId("660000000000000000000102");
const USER_1 = new mongoose.Types.ObjectId("660000000000000000000201");
const ROLE_1 = new mongoose.Types.ObjectId("660000000000000000000301");

const createMockRes = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(payload) {
    this.body = payload;
    return this;
  },
});

const createSelectLeanChain = (result, onSelect) => ({
  select(fields) {
    if (onSelect) onSelect(fields);
    return this;
  },
  lean() {
    return Promise.resolve(result);
  },
});

const patch = (obj, key, fn) => {
  const orig = obj[key];
  obj[key] = fn;
  return () => {
    obj[key] = orig;
  };
};

// ==================================================
// AUTHENTICATION MIDDLEWARE TESTS
// ==================================================

test("authenticate validates bearer token, type, expiry, institute mismatch, and institute status", async () => {
  const prevSecret = process.env.JWT_ACCESS_SECRET;
  process.env.JWT_ACCESS_SECRET = "test-secret-for-phase-3-unit-tests-123456";

  try {
    // Missing bearer token
    const resNoToken = createMockRes();
    await authenticate({ headers: {}, institute: { instituteId: INSTITUTE_A } }, resNoToken, () => {});
    assert.equal(resNoToken.statusCode, 401);

    // Invalid token
    const resBad = createMockRes();
    await authenticate(
      { headers: { authorization: "Bearer bad.token.here" }, institute: { instituteId: INSTITUTE_A } },
      resBad,
      () => {}
    );
    assert.equal(resBad.statusCode, 401);

    // Expired token
    const expired = jwt.sign(
      { sub: String(USER_1), type: "access", instituteId: String(INSTITUTE_A) },
      process.env.JWT_ACCESS_SECRET,
      { expiresIn: -10 }
    );
    const resExp = createMockRes();
    await authenticate(
      { headers: { authorization: `Bearer ${expired}` }, institute: { instituteId: INSTITUTE_A } },
      resExp,
      () => {}
    );
    assert.equal(resExp.statusCode, 401);
    assert.equal(resExp.body.code, "ACCESS_TOKEN_EXPIRED");

    // Wrong token type
    const refresh = jwt.sign(
      { sub: String(USER_1), type: "refresh", instituteId: String(INSTITUTE_A) },
      process.env.JWT_ACCESS_SECRET
    );
    const resType = createMockRes();
    await authenticate(
      { headers: { authorization: `Bearer ${refresh}` }, institute: { instituteId: INSTITUTE_A } },
      resType,
      () => {}
    );
    assert.equal(resType.statusCode, 401);

    // Institute mismatch
    const tokenB = jwt.sign(
      { sub: String(USER_1), type: "access", instituteId: String(INSTITUTE_B) },
      process.env.JWT_ACCESS_SECRET
    );
    const resMismatch = createMockRes();
    await authenticate(
      {
        headers: { authorization: `Bearer ${tokenB}` },
        institute: { instituteId: INSTITUTE_A, status: "active", provisioningStatus: "ready" },
      },
      resMismatch,
      () => {}
    );
    assert.equal(resMismatch.statusCode, 401);
    assert.equal(resMismatch.body.code, "INSTITUTE_SESSION_MISMATCH");

    // Inactive institute
    const tokenA = jwt.sign(
      { sub: String(USER_1), type: "access", instituteId: String(INSTITUTE_A) },
      process.env.JWT_ACCESS_SECRET
    );
    const resInactive = createMockRes();
    await authenticate(
      {
        headers: { authorization: `Bearer ${tokenA}` },
        institute: { instituteId: INSTITUTE_A, status: "suspended", provisioningStatus: "ready" },
      },
      resInactive,
      () => {}
    );
    assert.equal(resInactive.statusCode, 403);
    assert.equal(resInactive.body.code, "INSTITUTE_NOT_AVAILABLE");
  } finally {
    process.env.JWT_ACCESS_SECRET = prevSecret;
  }
});

test("authenticate skips Role query for admin and queries scoped Role for staff using .lean()", async () => {
  const prevSecret = process.env.JWT_ACCESS_SECRET;
  process.env.JWT_ACCESS_SECRET = "test-secret-for-phase-3-unit-tests-123456";
  const token = jwt.sign(
    { sub: String(USER_1), type: "access", instituteId: String(INSTITUTE_A) },
    process.env.JWT_ACCESS_SECRET
  );
  const inst = {
    instituteId: INSTITUTE_A,
    status: "active",
    provisioningStatus: "ready",
  };

  let roleCalls = 0;
  let userSelect = "";
  const restoresAdmin = [
    patch(User, "findOne", (q) => {
      assert.equal(String(q.instituteId), String(INSTITUTE_A));
      return createSelectLeanChain(
        { _id: USER_1, instituteId: INSTITUTE_A, role: "admin", status: "active" },
        (s) => {
          userSelect = s;
        }
      );
    }),
    patch(Role, "findOne", () => {
      roleCalls += 1;
      return createSelectLeanChain(null);
    }),
  ];

  try {
    let nextCalled = false;
    const req = { headers: { authorization: `Bearer ${token}` }, institute: inst };
    await authenticate(req, createMockRes(), () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, true);
    assert.equal(roleCalls, 0, "Admin should NOT trigger a Role query");
    assert.ok(userSelect.includes("role") && userSelect.includes("status"));
  } finally {
    restoresAdmin.forEach((fn) => fn());
  }

  let capturedRoleQuery = null;
  const restoresStaff = [
    patch(User, "findOne", () =>
      createSelectLeanChain({
        _id: USER_1,
        instituteId: INSTITUTE_A,
        role: "staff",
        assignedRole: ROLE_1,
        status: "active",
      })
    ),
    patch(Role, "findOne", (q) => {
      capturedRoleQuery = q;
      return createSelectLeanChain({
        _id: ROLE_1,
        name: "accountant",
        permissions: ["fees.view"],
        isActive: true,
      });
    }),
  ];

  try {
    let nextCalled = false;
    const req = { headers: { authorization: `Bearer ${token}` }, institute: inst };
    await authenticate(req, createMockRes(), () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, true);
    assert.equal(String(capturedRoleQuery._id), String(ROLE_1));
    assert.equal(String(capturedRoleQuery.instituteId), String(INSTITUTE_A));
    assert.equal(req.user.assignedRole.name, "accountant");

    // authorizeRoles check
    let roleNext = false;
    authorizeRoles("staff")(req, createMockRes(), () => {
      roleNext = true;
    });
    assert.equal(roleNext, true);
  } finally {
    restoresStaff.forEach((fn) => fn());
  }

  // Suspended user rejected with 403
  const restoreSuspended = patch(User, "findOne", () =>
    createSelectLeanChain({ _id: USER_1, role: "student", status: "suspended" })
  );
  try {
    const res = createMockRes();
    await authenticate(
      { headers: { authorization: `Bearer ${token}` }, institute: inst },
      res,
      () => {}
    );
    assert.equal(res.statusCode, 403);
  } finally {
    restoreSuspended();
    process.env.JWT_ACCESS_SECRET = prevSecret;
  }
});

// ==================================================
// INSTITUTE RESOLUTION TESTS
// ==================================================

test("resolveHostInstitute rejects forged edge proxy headers and enforces custom domain statuses", async () => {
  const prevSecret = process.env.EDGE_PROXY_SECRET;
  process.env.EDGE_PROXY_SECRET = "edge-secret-for-testing-123456789012345";

  try {
    const forgedReq = {
      headers: {
        host: "api.example.com",
        "x-ems-edge-host": "evil.example.com",
        "x-ems-edge-timestamp": String(Date.now()),
        "x-ems-edge-signature": "invalid-signature",
      },
      get(name) {
        return this.headers[name.toLowerCase()];
      },
    };
    const forgedRes = await resolveHostInstitute(forgedReq);
    assert.equal(forgedRes.mode, "edge_rejected");
    assert.equal(forgedRes.error.status, 403);
  } finally {
    process.env.EDGE_PROXY_SECRET = prevSecret;
  }

  // Custom domain with unverified SSL / routing / disabled institute
  const origReadyState = mongoose.connection.readyState;
  const origModels = mongoose.connection.models;
  const origInstituteModel = origModels.Institute;
  Object.defineProperty(mongoose.connection, "readyState", {
    value: 1,
    configurable: true,
  });
  let selectedFields = "";
  const mockInstitute = {
    findOne(q) {
      if (q.domain === "unverified.example.edu") {
        return createSelectLeanChain(
          {
            _id: INSTITUTE_A,
            name: "Test Inst",
            slug: "test-inst",
            domain: "unverified.example.edu",
            domainVerificationStatus: "pending",
            domainRoutingStatus: "not_configured",
            domainSslStatus: "not_configured",
            status: "active",
            provisioningStatus: "ready",
          },
          (s) => {
            selectedFields = s;
          }
        );
      }
      if (q.domain === "nossl.example.edu") {
        return createSelectLeanChain({
          _id: INSTITUTE_A,
          name: "Test Inst",
          slug: "test-inst",
          domain: "nossl.example.edu",
          domainVerificationStatus: "verified",
          domainRoutingStatus: "verified",
          domainSslStatus: "pending",
          status: "active",
          provisioningStatus: "ready",
        });
      }
      if (q.domain === "disabled.example.edu") {
        return createSelectLeanChain({
          _id: INSTITUTE_A,
          name: "Test Inst",
          slug: "test-inst",
          domain: "disabled.example.edu",
          domainVerificationStatus: "verified",
          domainRoutingStatus: "verified",
          domainSslStatus: "active",
          status: "suspended",
          provisioningStatus: "ready",
        });
      }
      return createSelectLeanChain({
        _id: INSTITUTE_A,
        name: "Test Inst",
        slug: "test-inst",
        domain: "ok.example.edu",
        domainVerificationStatus: "verified",
        domainRoutingStatus: "verified",
        domainSslStatus: "active",
        status: "active",
        provisioningStatus: "ready",
      });
    },
  };
  origModels.Institute = mockInstitute;

  try {
    const makeReq = (host) => ({
      headers: { host },
      cookies: {},
      get(name) {
        return this.headers[name.toLowerCase()];
      },
    });

    const unverified = await resolveHostInstitute(makeReq("unverified.example.edu"));
    assert.equal(unverified.error.status, 404);
    assert.ok(selectedFields.includes("domainSslStatus"));

    const nossl = await resolveHostInstitute(makeReq("nossl.example.edu"));
    assert.equal(nossl.error.status, 403);
    assert.equal(nossl.error.code, "DOMAIN_SSL_NOT_ACTIVE");

    const disabled = await resolveHostInstitute(makeReq("disabled.example.edu"));
    assert.equal(disabled.error.status, 403);
    assert.equal(disabled.error.code, "INSTITUTE_NOT_AVAILABLE");

    const okReq = makeReq("ok.example.edu");
    let nextCalled = false;
    await resolveInstitute(okReq, createMockRes(), () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, true);
    assert.equal(String(okReq.institute.instituteId), String(INSTITUTE_A));
  } finally {
    if (origInstituteModel === undefined) delete origModels.Institute;
    else origModels.Institute = origInstituteModel;
    Object.defineProperty(mongoose.connection, "readyState", {
      value: origReadyState,
      configurable: true,
    });
  }
});

// ==================================================
// CORS TESTS
// ==================================================

test("CORS allows missing and allowlisted origins and fails closed on DB errors", async () => {
  assert.equal(await isCorsOriginAllowed(undefined), true);
  assert.equal(await isCorsOriginAllowed("http://localhost:5173"), true);

  // When mongoose connection is not ready, dynamic lookup must fail closed.
  const origReadyState = mongoose.connection.readyState;
  Object.defineProperty(mongoose.connection, "readyState", {
    value: 0,
    configurable: true,
  });
  try {
    assert.equal(await isCorsOriginAllowed("https://unknown-tenant.example.edu"), false);
  } finally {
    Object.defineProperty(mongoose.connection, "readyState", {
      value: origReadyState,
      configurable: true,
    });
  }
});

// ==================================================
// DATABASE CONNECTION OPTIONS & REUSE TESTS
// ==================================================

test("getMongoConnectionOptions returns safe defaults and clamps minPoolSize <= maxPoolSize", async () => {
  const prevMax = process.env.MONGO_MAX_POOL_SIZE;
  const prevMin = process.env.MONGO_MIN_POOL_SIZE;
  delete process.env.MONGO_MAX_POOL_SIZE;
  delete process.env.MONGO_MIN_POOL_SIZE;

  try {
    const defaults = getMongoConnectionOptions();
    assert.equal(defaults.maxPoolSize, 10);
    assert.equal(defaults.minPoolSize, 2);
    assert.equal(defaults.serverSelectionTimeoutMS, 10000);
    assert.equal(defaults.connectTimeoutMS, 10000);
    assert.equal(defaults.socketTimeoutMS, 45000);
    assert.equal(defaults.maxIdleTimeMS, 60000);

    process.env.MONGO_MAX_POOL_SIZE = "4";
    process.env.MONGO_MIN_POOL_SIZE = "9";
    const clamped = getMongoConnectionOptions();
    assert.equal(clamped.maxPoolSize, 4);
    assert.equal(clamped.minPoolSize, 4);
  } finally {
    if (prevMax !== undefined) process.env.MONGO_MAX_POOL_SIZE = prevMax;
    else delete process.env.MONGO_MAX_POOL_SIZE;
    if (prevMin !== undefined) process.env.MONGO_MIN_POOL_SIZE = prevMin;
    else delete process.env.MONGO_MIN_POOL_SIZE;
  }

  // Verify connectDB does not call mongoose.connect when already connected
  const origReadyState = mongoose.connection.readyState;
  let connectCalls = 0;
  const restoreConnect = patch(mongoose, "connect", () => {
    connectCalls += 1;
    return Promise.resolve(mongoose);
  });
  Object.defineProperty(mongoose.connection, "readyState", {
    value: 1,
    configurable: true,
  });

  try {
    await connectDB();
    assert.equal(connectCalls, 0);
  } finally {
    restoreConnect();
    Object.defineProperty(mongoose.connection, "readyState", {
      value: origReadyState,
      configurable: true,
    });
  }
});
