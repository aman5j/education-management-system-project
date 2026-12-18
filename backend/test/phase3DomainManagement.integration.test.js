import assert from "node:assert/strict";
import crypto from "node:crypto";
import dnsPromises from "node:dns/promises";
import http from "node:http";
import { after, before, mock, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_phase3_domain_test_${runId}`;
const mongodbUri =
  process.env.EMS_PHASE3_TEST_URI ||
  `mongodb://127.0.0.1:27017/${databaseName}`;

const assertIsolatedTestUri = (uri) => {
  const parsed = new URL(uri);
  const host = parsed.hostname.toLowerCase();
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));

  assert.ok(
    ["127.0.0.1", "localhost", "::1"].includes(host),
    "Tests only accept a local MongoDB server."
  );
  assert.ok(
    /^ems_phase3_domain_test_[a-z0-9_]+$/i.test(dbName),
    "Tests require a dedicated ems_phase3_domain_test_* database."
  );
};

assertIsolatedTestUri(mongodbUri);
process.env.MONGO_URI = mongodbUri;
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = `access-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.JWT_REFRESH_SECRET = `refresh-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.PLATFORM_JWT_ACCESS_SECRET = `p-access-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.PLATFORM_JWT_REFRESH_SECRET = `p-refresh-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.PLATFORM_BASE_DOMAIN = "emsplatform.test";
process.env.PLATFORM_RESERVED_HOSTS = "reserved-edge.emsplatform.test";
process.env.DOMAIN_VERIFICATION_TOKEN_TTL_HOURS = "48";
delete process.env.DOMAIN_ROUTING_EXPECTED_CNAME;
delete process.env.DOMAIN_ROUTING_EXPECTED_IPS;
delete process.env.EMS_DEV_INSTITUTE_ID;

let mongoose;
let server;
let port;
let Institute;
let PlatformUser;
let PlatformAuditLog;
let User;
let platformToken;
let tenantAdminToken;
let inst1;
let inst2;

const httpRequest = (
  route,
  { method = "GET", host, headers = {}, body, token, cookie } = {}
) =>
  new Promise((resolve, reject) => {
    const reqHeaders = { ...headers };
    if (host) reqHeaders.host = host;
    if (token) reqHeaders.authorization = `Bearer ${token}`;
    if (cookie) reqHeaders.cookie = cookie;

    let payload;
    if (body !== undefined) {
      payload = JSON.stringify(body);
      reqHeaders["content-type"] = "application/json";
      reqHeaders["content-length"] = Buffer.byteLength(payload);
    }

    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: route,
        method,
        headers: reqHeaders,
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let data = text;
          if ((res.headers["content-type"] || "").includes("application/json")) {
            try {
              data = JSON.parse(text);
            } catch {
              data = text;
            }
          }
          resolve({
            status: res.statusCode,
            headers: res.headers,
            data,
          });
        });
      }
    );

    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });

const cookiePair = (setCookieHeader, name) => {
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : [setCookieHeader || ""];
  const found = list.find((item) => item.startsWith(`${name}=`));
  return found ? found.split(";")[0] : "";
};

before(async () => {
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(mongodbUri, { serverSelectionTimeoutMS: 5000 });

  Institute = (await import("../src/models/Institute.js")).default(
    mongoose.connection
  );
  PlatformUser = (await import("../src/models/PlatformUser.js")).default(
    mongoose.connection
  );
  PlatformAuditLog = (await import("../src/models/PlatformAuditLog.js")).default(
    mongoose.connection
  );
  User = (await import("../src/models/User.js")).default;
  await Institute.init();
  await User.init();

  const app = (await import("../src/app.js")).default;
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = server.address().port;

  await PlatformUser.create({
    name: "Phase 3 Super Admin",
    email: `superadmin-${runId}@test.invalid`,
    password: "SuperAdminPassword!234",
    role: "super_admin",
    status: "active",
  });

  const pLogin = await httpRequest("/api/platform/auth/login", {
    method: "POST",
    body: {
      email: `superadmin-${runId}@test.invalid`,
      password: "SuperAdminPassword!234",
    },
  });
  assert.equal(pLogin.status, 200);
  platformToken = pLogin.data.data.accessToken;

  inst1 = await Institute.create({
    name: `Phase3 Alpha ${runId}`,
    slug: `p3-alpha-${domainRunId}`,
    contactEmail: `p3-alpha-${runId}@test.invalid`,
    databaseName: `ems_p3_alpha_${runId}`,
    domain: "",
    status: "active",
    provisioningStatus: "ready",
  });

  inst2 = await Institute.create({
    name: `Phase3 Beta ${runId}`,
    slug: `p3-beta-${domainRunId}`,
    contactEmail: `p3-beta-${runId}@test.invalid`,
    databaseName: `ems_p3_beta_${runId}`,
    domain: `www.beta-${domainRunId}.test.invalid`,
    domainVerificationStatus: "verified",
    domainVerifiedAt: new Date(),
    status: "active",
    provisioningStatus: "ready",
  });

  await User.create({
    name: "Alpha Tenant Admin",
    email: `alpha-admin-${runId}@test.invalid`,
    password: "TenantAdminPassword!234",
    role: "admin",
    status: "active",
    instituteId: inst1._id,
  });

  const tLogin = await httpRequest("/api/auth/login", {
    method: "POST",
    host: `${inst1.slug}.emsplatform.test`,
    body: {
      email: `alpha-admin-${runId}@test.invalid`,
      password: "TenantAdminPassword!234",
      role: "admin",
    },
  });
  assert.equal(tLogin.status, 200);
  tenantAdminToken = tLogin.data.data.accessToken;
});

after(async () => {
  mock.restoreAll();
  if (server?.listening) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (mongoose?.connection?.readyState) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

test("A, B, C, D, S, T. Custom domain registration, validation, duplicates, and Super Admin auth isolation", async () => {
  // S & T: Unauthenticated and Tenant Admin must be rejected on all domain endpoints
  for (const [method, path] of [
    ["GET", `/api/platform/institutes/${inst1._id}/domain`],
    ["PUT", `/api/platform/institutes/${inst1._id}/domain`],
    ["DELETE", `/api/platform/institutes/${inst1._id}/domain`],
    ["POST", `/api/platform/institutes/${inst1._id}/domain/request-verification`],
    ["POST", `/api/platform/institutes/${inst1._id}/domain/verify`],
    ["POST", `/api/platform/institutes/${inst1._id}/domain/check-routing`],
    ["GET", `/api/platform/institutes/${inst1._id}/domain/history`],
  ]) {
    const unauth = await httpRequest(path, { method });
    assert.equal(unauth.status, 401);

    const tenantAttempt = await httpRequest(path, {
      method,
      token: tenantAdminToken,
      body: method === "PUT" ? { domain: "www.tenant-bypass.test.invalid" } : undefined,
    });
    assert.equal(tenantAttempt.status, 401);
  }

  // B: Invalid domain format rejected
  for (const invalid of [
    "https://www.abcschool.com",
    "www.abcschool.com/path",
    "www.abcschool.com:8080",
    "invalid host",
    "",
  ]) {
    const res = await httpRequest(`/api/platform/institutes/${inst1._id}/domain`, {
      method: "PUT",
      token: platformToken,
      body: { domain: invalid },
    });
    assert.equal(res.status, 400);
  }

  // C: Reserved platform hostname & platform-owned subdomain rejected
  for (const reserved of [
    "admin.emsplatform.test",
    "www.emsplatform.test",
    "emsplatform.test",
    `${inst1.slug}.emsplatform.test`,
    "reserved-edge.emsplatform.test",
  ]) {
    const res = await httpRequest(`/api/platform/institutes/${inst1._id}/domain`, {
      method: "PUT",
      token: platformToken,
      body: { domain: reserved },
    });
    assert.equal(res.status, 400);
  }

  // D: Duplicate domain rejected with 409
  const dupRes = await httpRequest(`/api/platform/institutes/${inst1._id}/domain`, {
    method: "PUT",
    token: platformToken,
    body: { domain: inst2.domain.toUpperCase() },
  });
  assert.equal(dupRes.status, 409);
  assert.equal(dupRes.data.code, "INSTITUTE_DOMAIN_ALREADY_EXISTS");

  // A: Valid custom domain registration succeeds and saves unverified
  const addRes = await httpRequest(`/api/platform/institutes/${inst1._id}/domain`, {
    method: "PUT",
    token: platformToken,
    body: { domain: `  WWW.ALPHA-${domainRunId}.test.invalid  ` },
  });
  assert.equal(addRes.status, 200);
  assert.equal(addRes.data.data.domain, `www.alpha-${domainRunId}.test.invalid`);
  assert.equal(addRes.data.data.verificationStatus, "not_started");
  assert.equal(addRes.data.data.routingStatus, "not_configured");
  assert.equal(addRes.data.data.sslStatus, "not_configured");
  assert.equal(addRes.data.data.freeSubdomain, `${inst1.slug}.emsplatform.test`);
});

test("G, H, I, J, K, L, M. Token generation, old token invalidation, expiry, TXT verification, DNS errors, and refresh persistence", async () => {
  // 1. Request first token
  const req1 = await httpRequest(
    `/api/platform/institutes/${inst1._id}/domain/request-verification`,
    { method: "POST", token: platformToken }
  );
  assert.equal(req1.status, 200);
  const oldTxtValue = req1.data.data.dnsRecord.value;
  assert.match(oldTxtValue, /^ems-domain-verification=[a-f0-9]{64}$/);
  assert.ok(req1.data.data.verificationExpiresAt);

  // M: Refresh persistence — GET /domain returns pending & recordName without exposing token/hash
  const statusAfterRefresh = await httpRequest(
    `/api/platform/institutes/${inst1._id}/domain`,
    { token: platformToken }
  );
  assert.equal(statusAfterRefresh.status, 200);
  assert.equal(statusAfterRefresh.data.data.verificationStatus, "pending");
  assert.equal(
    statusAfterRefresh.data.data.recordName,
    `_ems-verification.www.alpha-${domainRunId}.test.invalid`
  );
  assert.equal(statusAfterRefresh.data.data.dnsRecord, undefined);
  assert.equal(statusAfterRefresh.data.data.domainVerificationTokenHash, undefined);

  // G: Request second token -> invalidates old token
  const req2 = await httpRequest(
    `/api/platform/institutes/${inst1._id}/domain/request-verification`,
    { method: "POST", token: platformToken }
  );
  assert.equal(req2.status, 200);
  const activeTxtValue = req2.data.data.dnsRecord.value;
  assert.notEqual(activeTxtValue, oldTxtValue);

  // Old token fails verification
  let txtMock = mock.method(dnsPromises, "resolveTxt", async () => [[oldTxtValue]]);
  const oldFail = await httpRequest(
    `/api/platform/institutes/${inst1._id}/domain/verify`,
    { method: "POST", token: platformToken }
  );
  assert.equal(oldFail.status, 409);
  assert.equal(oldFail.data.code, "DOMAIN_VERIFICATION_VALUE_MISMATCH");
  txtMock.mock.restore();

  // K: Incorrect TXT token fails
  txtMock = mock.method(dnsPromises, "resolveTxt", async () => [
    ["ems-domain-verification=wrongtoken"],
  ]);
  const wrongFail = await httpRequest(
    `/api/platform/institutes/${inst1._id}/domain/verify`,
    { method: "POST", token: platformToken }
  );
  assert.equal(wrongFail.status, 409);
  assert.equal(wrongFail.data.code, "DOMAIN_VERIFICATION_VALUE_MISMATCH");
  txtMock.mock.restore();

  // L: DNS lookup errors handled cleanly without marking verified
  for (const [errCode, expectedStatus, expectedApiCode] of [
    ["ENODATA", 409, "DOMAIN_TXT_RECORD_NOT_FOUND"],
    ["ENOTFOUND", 409, "DOMAIN_TXT_RECORD_NOT_FOUND"],
    ["ESERVFAIL", 503, "DOMAIN_DNS_LOOKUP_FAILED"],
    ["ETIMEOUT", 503, "DOMAIN_DNS_LOOKUP_FAILED"],
    ["ECONNREFUSED", 503, "DOMAIN_DNS_LOOKUP_FAILED"],
  ]) {
    txtMock = mock.method(dnsPromises, "resolveTxt", async () => {
      const err = new Error(`DNS ${errCode}`);
      err.code = errCode;
      throw err;
    });
    const errRes = await httpRequest(
      `/api/platform/institutes/${inst1._id}/domain/verify`,
      { method: "POST", token: platformToken }
    );
    assert.equal(errRes.status, expectedStatus);
    assert.equal(errRes.data.code, expectedApiCode);
    txtMock.mock.restore();
  }

  // Malformed DNS response handled cleanly
  txtMock = mock.method(dnsPromises, "resolveTxt", async () => [12345]);
  const malformedRes = await httpRequest(
    `/api/platform/institutes/${inst1._id}/domain/verify`,
    { method: "POST", token: platformToken }
  );
  assert.equal(malformedRes.status, 409);
  assert.equal(malformedRes.data.code, "DOMAIN_DNS_MALFORMED_RESPONSE");
  txtMock.mock.restore();

  // H: Token expiry check (set expiry in the past and attempt verify)
  await Institute.updateOne(
    { _id: inst1._id },
    { $set: { domainVerificationExpiresAt: new Date(Date.now() - 60_000) } }
  );
  txtMock = mock.method(dnsPromises, "resolveTxt", async () => [[activeTxtValue]]);
  const expiredRes = await httpRequest(
    `/api/platform/institutes/${inst1._id}/domain/verify`,
    { method: "POST", token: platformToken }
  );
  assert.equal(expiredRes.status, 410);
  assert.equal(expiredRes.data.code, "DOMAIN_VERIFICATION_TOKEN_EXPIRED");
  assert.equal(expiredRes.data.data.verificationStatus, "not_started");
  txtMock.mock.restore();

  // Regenerate fresh token after expiry & verify with MULTIPLE TXT records (J & I & M)
  const req3 = await httpRequest(
    `/api/platform/institutes/${inst1._id}/domain/request-verification`,
    { method: "POST", token: platformToken }
  );
  assert.equal(req3.status, 200);
  const freshTxt = req3.data.data.dnsRecord.value;

  txtMock = mock.method(dnsPromises, "resolveTxt", async () => [
    ["v=spf1 -all"],
    [oldTxtValue],
    [freshTxt.slice(0, 30), freshTxt.slice(30)],
  ]);
  const verifyOk = await httpRequest(
    `/api/platform/institutes/${inst1._id}/domain/verify`,
    { method: "POST", token: platformToken }
  );
  assert.equal(verifyOk.status, 200);
  assert.equal(verifyOk.data.data.verificationStatus, "verified");
  // Routing & SSL must NOT be marked verified just because TXT succeeded
  assert.equal(verifyOk.data.data.routingStatus, "not_configured");
  assert.equal(verifyOk.data.data.sslStatus, "not_configured");
  assert.equal(verifyOk.data.data.domainOperational, false);
  txtMock.mock.restore();

  const stored = await Institute.findById(inst1._id)
    .select("+domainVerificationTokenHash")
    .lean();
  assert.equal(stored.domainVerificationTokenHash, null);
});

test("N, O, P, Q. DNS routing verification (unconfigured, CNAME match/mismatch, A/AAAA diagnostics)", async () => {
  // N: Routing target not configured
  const unconf = await httpRequest(
    `/api/platform/institutes/${inst1._id}/domain/check-routing`,
    { method: "POST", token: platformToken }
  );
  assert.equal(unconf.status, 409);
  assert.equal(unconf.data.code, "ROUTING_TARGET_NOT_CONFIGURED");
  assert.equal(unconf.data.data.verificationStatus, "verified");

  // Configure expected routing targets
  process.env.DOMAIN_ROUTING_EXPECTED_CNAME = "edge.emsplatform.test";
  process.env.DOMAIN_ROUTING_EXPECTED_IPS = "203.0.113.10";

  // P: Incorrect CNAME / IP -> routingStatus: "failed"
  let mCname = mock.method(dnsPromises, "resolveCname", async () => ["wrong.target.invalid"]);
  let m4 = mock.method(dnsPromises, "resolve4", async () => []);
  let m6 = mock.method(dnsPromises, "resolve6", async () => []);

  const mismatch = await httpRequest(
    `/api/platform/institutes/${inst1._id}/domain/check-routing`,
    { method: "POST", token: platformToken }
  );
  assert.equal(mismatch.status, 409);
  assert.equal(mismatch.data.code, "ROUTING_TARGET_MISMATCH");
  assert.equal(mismatch.data.data.routingStatus, "failed");
  mCname.mock.restore();
  m4.mock.restore();
  m6.mock.restore();

  // O: Correct CNAME routing -> routingStatus: "verified", SSL remains not_configured
  mCname = mock.method(dnsPromises, "resolveCname", async () => ["EDGE.emsplatform.test."]);
  m4 = mock.method(dnsPromises, "resolve4", async () => []);
  m6 = mock.method(dnsPromises, "resolve6", async () => []);

  const cnameOk = await httpRequest(
    `/api/platform/institutes/${inst1._id}/domain/check-routing`,
    { method: "POST", token: platformToken }
  );
  assert.equal(cnameOk.status, 200);
  assert.equal(cnameOk.data.data.routingStatus, "verified");
  assert.equal(cnameOk.data.data.routingTarget, "edge.emsplatform.test");
  assert.equal(cnameOk.data.data.sslStatus, "not_configured");
  assert.equal(cnameOk.data.data.verificationStatus, "verified");
  mCname.mock.restore();
  m4.mock.restore();
  m6.mock.restore();

  // Q: A/AAAA routing diagnostics for apex / IP-backed routing
  mCname = mock.method(dnsPromises, "resolveCname", async () => {
    const err = new Error("ENODATA");
    err.code = "ENODATA";
    throw err;
  });
  m4 = mock.method(dnsPromises, "resolve4", async () => ["203.0.113.10"]);
  m6 = mock.method(dnsPromises, "resolve6", async () => []);

  const ipOk = await httpRequest(
    `/api/platform/institutes/${inst1._id}/domain/check-routing`,
    { method: "POST", token: platformToken }
  );
  assert.equal(ipOk.status, 200);
  assert.equal(ipOk.data.data.routingStatus, "verified");
  assert.equal(ipOk.data.data.routingTarget, "203.0.113.10");
  assert.deepEqual(ipOk.data.data.diagnostics.a, ["203.0.113.10"]);
  mCname.mock.restore();
  m4.mock.restore();
  m6.mock.restore();
});

test("E, F, R, U, V, W. Domain edit reset, removal, audit history, free subdomain fallback, and compatibility", async () => {
  // E: Editing domain resets ownership, routing, and SSL
  const editRes = await httpRequest(
    `/api/platform/institutes/${inst1._id}/domain`,
    {
      method: "PUT",
      token: platformToken,
      body: { domain: `www.alpha-new-${domainRunId}.test.invalid` },
    }
  );
  assert.equal(editRes.status, 200);
  assert.equal(editRes.data.data.verificationStatus, "not_started");
  assert.equal(editRes.data.data.routingStatus, "not_configured");
  assert.equal(editRes.data.data.sslStatus, "not_configured");

  // V: Non-domain institute update preserves existing verified domain on inst2
  const updateBeta = await httpRequest(
    `/api/platform/institutes/${inst2._id}`,
    {
      method: "PUT",
      token: platformToken,
      body: { phone: "9876543210" },
    }
  );
  assert.equal(updateBeta.status, 200);
  assert.equal(updateBeta.data.data.institute.domain, inst2.domain);
  assert.equal(updateBeta.data.data.institute.domainVerificationStatus, "verified");

  // F & U: Removing custom domain clears domain & resets state while preserving free subdomain & institute
  const delRes = await httpRequest(
    `/api/platform/institutes/${inst1._id}/domain`,
    { method: "DELETE", token: platformToken }
  );
  assert.equal(delRes.status, 200);
  assert.equal(delRes.data.data.domain, "");
  assert.equal(delRes.data.data.verificationStatus, "not_started");
  assert.equal(delRes.data.data.routingStatus, "not_configured");
  assert.equal(delRes.data.data.sslStatus, "not_configured");
  assert.equal(delRes.data.data.freeSubdomain, `${inst1.slug}.emsplatform.test`);

  // Free subdomain still resolves and authenticates Tenant Admin!
  const subBranding = await httpRequest("/api/institute-settings/public-branding", {
    host: `${inst1.slug}.emsplatform.test`,
  });
  assert.equal(subBranding.status, 200);

  const subLogin = await httpRequest("/api/auth/login", {
    method: "POST",
    host: `${inst1.slug}.emsplatform.test`,
    body: {
      email: `alpha-admin-${runId}@test.invalid`,
      password: "TenantAdminPassword!234",
      role: "admin",
    },
  });
  assert.equal(subLogin.status, 200);

  // W: Legacy shared frontend compatibility preserved
  const sharedLogin = await httpRequest("/api/auth/login", {
    method: "POST",
    headers: { origin: "https://education-management-frontend.netlify.app" },
    body: {
      email: `alpha-admin-${runId}@test.invalid`,
      password: "TenantAdminPassword!234",
      role: "admin",
    },
  });
  assert.equal(sharedLogin.status, 200);
  const cookies = sharedLogin.headers["set-cookie"] || [];
  const refresh = cookiePair(cookies, "ems_refresh_token");
  const selector = cookiePair(cookies, "ems_institute_domain");
  assert.ok(refresh);
  assert.ok(selector);

  const sharedRefresh = await httpRequest("/api/auth/refresh", {
    method: "POST",
    headers: { origin: "https://education-management-frontend.netlify.app" },
    cookie: `${refresh}; ${selector}`,
  });
  assert.equal(sharedRefresh.status, 200);

  // R: Audit history records lifecycle actions without exposing tokens/hashes
  const historyRes = await httpRequest(
    `/api/platform/institutes/${inst1._id}/domain/history`,
    { token: platformToken }
  );
  assert.equal(historyRes.status, 200);
  const actions = historyRes.data.data.history.map((h) => h.action);
  for (const expectedAction of [
    "domain_added",
    "verification_requested",
    "verification_failed",
    "verification_expired",
    "verification_succeeded",
    "routing_check_performed",
    "routing_verified",
    "domain_edited",
    "domain_removed",
  ]) {
    assert.ok(
      actions.includes(expectedAction),
      `Expected audit action "${expectedAction}" in history: ${actions.join(", ")}`
    );
  }

  const serializedHistory = JSON.stringify(historyRes.data.data.history);
  assert.doesNotMatch(serializedHistory, /ems-domain-verification=/);
  assert.doesNotMatch(serializedHistory, /domainVerificationTokenHash/);

  const rawCount = await PlatformAuditLog.countDocuments({ instituteId: inst1._id });
  assert.ok(rawCount >= 9);
});
