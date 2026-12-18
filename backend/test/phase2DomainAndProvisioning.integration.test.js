import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_phase2_domain_test_${runId}`;
const mongodbUri =
  process.env.EMS_PHASE2_TEST_URI ||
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
    /^ems_phase2_domain_test_[a-z0-9_]+$/i.test(dbName),
    "Tests require a dedicated ems_phase2_domain_test_* database."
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
process.env.PLATFORM_RESERVED_HOSTS = "customreserved,special.emsplatform.test";
process.env.FRONTEND_URL = "https://education-management-frontend.netlify.app";
delete process.env.EMS_DEV_INSTITUTE_ID;

let mongoose;
let server;
let port;
let Institute;
let PlatformUser;
let User;
let LiveClass;
let PROVISIONING_MODEL_NAMES;
let isCorsOriginAllowed;
let platformToken;

let instA;
let instB;
let adminA;
let adminB;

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
  User = (await import("../src/models/User.js")).default;
  LiveClass = (await import("../src/models/LiveClass.js")).default;
  await Institute.init();
  await User.init();

  const platformCtrl = await import(
    "../src/controllers/platformInstitute.controller.js"
  );
  PROVISIONING_MODEL_NAMES = platformCtrl.PROVISIONING_MODEL_NAMES;

  const appModule = await import("../src/app.js");
  isCorsOriginAllowed = appModule.isCorsOriginAllowed;

  server = http.createServer(appModule.default);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = server.address().port;

  await PlatformUser.create({
    name: "Phase 2 Super Admin",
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

  instA = await Institute.create({
    name: `Alpha Academy ${runId}`,
    slug: `alpha-${domainRunId}`,
    contactEmail: `alpha-${runId}@test.invalid`,
    databaseName: `ems_alpha_${runId}`,
    domain: `www.alpha-${domainRunId}.test.invalid`,
    domainVerificationStatus: "verified",
    domainRoutingStatus: "verified",
    domainSslStatus: "active",
    domainVerifiedAt: new Date(),
    status: "active",
    provisioningStatus: "ready",
  });

  instB = await Institute.create({
    name: `Beta College ${runId}`,
    slug: `beta-${domainRunId}`,
    contactEmail: `beta-${runId}@test.invalid`,
    databaseName: `ems_beta_${runId}`,
    domain: "",
    status: "active",
    provisioningStatus: "ready",
  });

  adminA = await User.create({
    name: "Admin Alpha",
    email: `admin-a-${runId}@test.invalid`,
    password: "StrongPassword!234",
    role: "admin",
    status: "active",
    instituteId: instA._id,
  });

  adminB = await User.create({
    name: "Admin Beta",
    email: `admin-b-${runId}@test.invalid`,
    password: "StrongPassword!234",
    role: "admin",
    status: "active",
    instituteId: instB._id,
  });
});

after(async () => {
  if (server?.listening) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (mongoose?.connection?.readyState) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

test("A & B. Reserved slug and reserved/platform custom domain protection", async () => {
  for (const reservedSlug of [
    "www",
    "admin",
    "api",
    "platform",
    "app",
    "auth",
    "mail",
    "cdn",
    "static",
    "assets",
    "support",
    "status",
    "root",
    "localhost",
    "customreserved",
  ]) {
    const res = await httpRequest("/api/platform/institutes", {
      method: "POST",
      token: platformToken,
      body: {
        name: `Test ${reservedSlug}`,
        slug: reservedSlug,
        contactEmail: `${reservedSlug}-${runId}@test.invalid`,
      },
    });
    assert.equal(res.status, 400, `Expected 400 for reserved slug ${reservedSlug}`);
    assert.equal(res.data.code, "RESERVED_INSTITUTE_SLUG");
  }

  for (const badDomain of [
    "www.emsplatform.test",
    "admin.emsplatform.test",
    "api.emsplatform.test",
    "emsplatform.test",
    "abcschool.emsplatform.test",
    `beta-${domainRunId}.emsplatform.test`,
    "special.emsplatform.test",
    "education-management-frontend.netlify.app",
    "school.localhost",
  ]) {
    const res = await httpRequest("/api/platform/institutes", {
      method: "POST",
      token: platformToken,
      body: {
        name: `Bad Domain ${badDomain}`,
        slug: `valid-${crypto.randomBytes(4).toString("hex")}`,
        contactEmail: `bad-${crypto.randomBytes(4).toString("hex")}@test.invalid`,
        domain: badDomain,
      },
    });
    assert.equal(res.status, 400, `Expected 400 for disallowed domain ${badDomain}`);
  }
});

test("C. Duplicate domain and duplicate slug return HTTP 409", async () => {
  const dupDomain = await httpRequest("/api/platform/institutes", {
    method: "POST",
    token: platformToken,
    body: {
      name: "Dup Domain School",
      slug: `dup-dom-${domainRunId}`,
      contactEmail: `dup-dom-${runId}@test.invalid`,
      domain: `WWW.ALPHA-${domainRunId}.test.invalid`,
    },
  });
  assert.equal(dupDomain.status, 409);
  assert.equal(dupDomain.data.code, "INSTITUTE_DOMAIN_ALREADY_EXISTS");

  const dupSlug = await httpRequest("/api/platform/institutes", {
    method: "POST",
    token: platformToken,
    body: {
      name: "Dup Slug School",
      slug: instA.slug,
      contactEmail: `dup-slug-${runId}@test.invalid`,
    },
  });
  assert.equal(dupSlug.status, 409);
  assert.equal(dupSlug.data.code, "INSTITUTE_SLUG_ALREADY_EXISTS");

  const updateDup = await httpRequest(`/api/platform/institutes/${instB._id}`, {
    method: "PUT",
    token: platformToken,
    body: { domain: instA.domain },
  });
  assert.equal(updateDup.status, 409);
  assert.equal(updateDup.data.code, "INSTITUTE_DOMAIN_ALREADY_EXISTS");
});

test("D, E, F, J. Subdomain, verified custom domain, unknown/unverified/reserved host, and anti-spoofing", async () => {
  // Free subdomain (even with empty Institute.domain)
  const subRes = await httpRequest("/api/institute-settings/public-branding", {
    host: `${instB.slug}.emsplatform.test`,
  });
  assert.equal(subRes.status, 200);
  assert.equal(subRes.data.success, true);

  // Verified custom domain
  const customRes = await httpRequest("/api/institute-settings/public-branding", {
    host: instA.domain,
  });
  assert.equal(customRes.status, 200);

  // Unknown subdomain -> 404
  const unknownSub = await httpRequest("/api/institute-settings/public-branding", {
    host: "unknown-school.emsplatform.test",
  });
  assert.equal(unknownSub.status, 404);
  assert.equal(unknownSub.data.code, "INSTITUTE_NOT_FOUND");

  // Multi-level subdomain -> 404
  const nestedSub = await httpRequest("/api/institute-settings/public-branding", {
    host: `nested.${instB.slug}.emsplatform.test`,
  });
  assert.equal(nestedSub.status, 404);
  assert.equal(nestedSub.data.code, "INSTITUTE_NOT_FOUND");

  // Reserved platform hosts -> 404 even with selector cookie
  for (const reservedHost of [
    "admin.emsplatform.test",
    "www.emsplatform.test",
    "emsplatform.test",
  ]) {
    const res = await httpRequest("/api/institute-settings/public-branding", {
      host: reservedHost,
      cookie: `ems_institute_domain=${instA._id}`,
    });
    assert.equal(res.status, 404, `Reserved host ${reservedHost} must not resolve`);
  }

  // Unverified custom domain -> 404
  const unverifiedInst = await Institute.create({
    name: `Unverified ${runId}`,
    slug: `unverified-${domainRunId}`,
    contactEmail: `unverified-${runId}@test.invalid`,
    databaseName: `ems_unverified_${runId}`,
    domain: `www.unverified-${domainRunId}.test.invalid`,
    domainVerificationStatus: "pending",
    status: "active",
    provisioningStatus: "ready",
  });

  const unverifiedRes = await httpRequest(
    "/api/institute-settings/public-branding",
    { host: unverifiedInst.domain }
  );
  assert.equal(unverifiedRes.status, 404);
  assert.equal(unverifiedRes.data.code, "INSTITUTE_NOT_FOUND");

  // Spoofed Origin, Referer, and X-Forwarded-Host must NOT resolve an institute
  const spoofedRes = await httpRequest(
    "/api/institute-settings/public-branding",
    {
      host: `127.0.0.1:${port}`,
      headers: {
        origin: `https://${instA.domain}`,
        referer: `https://${instA.domain}/website`,
        "x-forwarded-host": instA.domain,
      },
    }
  );
  assert.equal(spoofedRes.status, 400);
  assert.equal(spoofedRes.data.code, "DEV_INSTITUTE_NOT_CONFIGURED");
});

test("G, H, I. Suspended, deactivated, and unprovisioned institutes blocked on public & auth APIs", async () => {
  const suspendedInst = await Institute.create({
    name: `Suspended ${runId}`,
    slug: `suspended-${domainRunId}`,
    contactEmail: `suspended-${runId}@test.invalid`,
    databaseName: `ems_suspended_${runId}`,
    domain: `www.suspended-${domainRunId}.test.invalid`,
    domainVerificationStatus: "verified",
    status: "suspended",
    provisioningStatus: "ready",
  });

  const deactivatedInst = await Institute.create({
    name: `Deactivated ${runId}`,
    slug: `deactivated-${domainRunId}`,
    contactEmail: `deactivated-${runId}@test.invalid`,
    databaseName: `ems_deactivated_${runId}`,
    status: "deactivated",
    provisioningStatus: "ready",
  });

  const pendingInst = await Institute.create({
    name: `Pending ${runId}`,
    slug: `pending-${domainRunId}`,
    contactEmail: `pending-${runId}@test.invalid`,
    databaseName: `ems_pending_${runId}`,
    status: "active",
    provisioningStatus: "pending",
  });

  for (const [label, host] of [
    ["suspended custom domain", suspendedInst.domain],
    ["suspended subdomain", `${suspendedInst.slug}.emsplatform.test`],
    ["deactivated subdomain", `${deactivatedInst.slug}.emsplatform.test`],
    ["unprovisioned subdomain", `${pendingInst.slug}.emsplatform.test`],
  ]) {
    const branding = await httpRequest("/api/institute-settings/public-branding", {
      host,
    });
    assert.equal(branding.status, 403, `${label} branding must return 403`);
    assert.equal(branding.data.code, "INSTITUTE_NOT_AVAILABLE");

    const website = await httpRequest("/api/website-editor/public/header", {
      host,
    });
    assert.equal(website.status, 403, `${label} website must return 403`);
    assert.equal(website.data.code, "INSTITUTE_NOT_AVAILABLE");
  }
});

test("K & L. Tenant-specific login succeeds and cross-institute login is blocked", async () => {
  const loginAOnA = await httpRequest("/api/auth/login", {
    method: "POST",
    host: instA.domain,
    body: {
      email: adminA.email,
      password: "StrongPassword!234",
      role: "admin",
    },
  });
  assert.equal(loginAOnA.status, 200);
  assert.equal(loginAOnA.data.data.user.instituteId, String(instA._id));

  const loginBOnBSub = await httpRequest("/api/auth/login", {
    method: "POST",
    host: `${instB.slug}.emsplatform.test`,
    body: {
      email: adminB.email,
      password: "StrongPassword!234",
      role: "admin",
    },
  });
  assert.equal(loginBOnBSub.status, 200);
  assert.equal(loginBOnBSub.data.data.user.instituteId, String(instB._id));

  // Cross-institute login attempts must fail with 401
  const bOnA = await httpRequest("/api/auth/login", {
    method: "POST",
    host: instA.domain,
    body: {
      email: adminB.email,
      password: "StrongPassword!234",
      role: "admin",
    },
  });
  assert.equal(bOnA.status, 401);

  const aOnB = await httpRequest("/api/auth/login", {
    method: "POST",
    host: `${instB.slug}.emsplatform.test`,
    body: {
      email: adminA.email,
      password: "StrongPassword!234",
      role: "admin",
    },
  });
  assert.equal(aOnB.status, 401);
});

test("M & N. Forgot-password and reset-password tenant isolation", async () => {
  // Requesting reset for Admin B on Institute A's domain must NOT affect Admin B
  const crossForgot = await httpRequest("/api/auth/forgot-password", {
    method: "POST",
    host: instA.domain,
    headers: {
      origin: "https://evil.example.com",
      referer: "https://evil.example.com/login",
    },
    body: { email: adminB.email },
  });
  assert.equal(crossForgot.status, 200);
  assert.equal(crossForgot.data.devResetUrl, undefined);

  const adminBCheck = await User.findById(adminB._id)
    .select("+passwordResetTokenHash")
    .lean();
  assert.equal(adminBCheck.passwordResetTokenHash, null);

  // Requesting reset for Admin A on Institute A's verified custom domain
  const validForgot = await httpRequest("/api/auth/forgot-password", {
    method: "POST",
    host: instA.domain,
    headers: {
      origin: "https://evil.example.com",
      referer: "https://evil.example.com/login",
    },
    body: { email: adminA.email },
  });
  assert.equal(validForgot.status, 200);
  assert.ok(validForgot.data.devResetUrl);
  assert.ok(
    validForgot.data.devResetUrl.startsWith(`http://${instA.domain}/reset-password?token=`),
    `Reset URL must use trusted institute host, got: ${validForgot.data.devResetUrl}`
  );

  const resetToken = new URL(validForgot.data.devResetUrl).searchParams.get("token");

  // Token cannot be redeemed on Institute B's subdomain
  const crossReset = await httpRequest("/api/auth/reset-password", {
    method: "POST",
    host: `${instB.slug}.emsplatform.test`,
    body: { token: resetToken, newPassword: "NewStrongPassword!234" },
  });
  assert.equal(crossReset.status, 400);

  // Token succeeds on Institute A's domain and is single-use
  const validReset = await httpRequest("/api/auth/reset-password", {
    method: "POST",
    host: instA.domain,
    body: { token: resetToken, newPassword: "NewStrongPassword!234" },
  });
  assert.equal(validReset.status, 200);

  const replayReset = await httpRequest("/api/auth/reset-password", {
    method: "POST",
    host: instA.domain,
    body: { token: resetToken, newPassword: "AnotherPassword!234" },
  });
  assert.equal(replayReset.status, 400);
});

test("O, P, Q. Provisioning covers all 57 models, sets failed state, and allows subdomain-only provisioning", async () => {
  assert.equal(PROVISIONING_MODEL_NAMES.length, 57);
  for (const requiredModel of [
    "CertificateDesign",
    "DocumentDesign",
    "DocumentIssuance",
    "DocumentIssuanceArtifact",
    "DocumentVerification",
    "LiveClass",
    "LiveClassAttendance",
  ]) {
    assert.ok(
      PROVISIONING_MODEL_NAMES.includes(requiredModel),
      `Expected ${requiredModel} in PROVISIONING_MODEL_NAMES`
    );
  }

  // Create new institute WITHOUT custom domain (free subdomain only)
  const createRes = await httpRequest("/api/platform/institutes", {
    method: "POST",
    token: platformToken,
    body: {
      name: `Subdomain Only ${runId}`,
      slug: `subonly-${domainRunId}`,
      contactEmail: `subonly-${runId}@test.invalid`,
    },
  });
  assert.equal(createRes.status, 201);
  const newInstId = createRes.data.data.institute._id;
  assert.equal(createRes.data.data.institute.status, "suspended");
  assert.equal(createRes.data.data.institute.provisioningStatus, "pending");

  // Provisioning without an Admin must fail and persist provisioningStatus = "failed"
  const failProv = await httpRequest(
    `/api/platform/institutes/${newInstId}/provision`,
    { method: "POST", token: platformToken }
  );
  assert.equal(failProv.status, 409);
  assert.equal(failProv.data.data.currentProvisioningStatus, "failed");

  const failedDoc = await Institute.findById(newInstId).lean();
  assert.equal(failedDoc.provisioningStatus, "failed");
  assert.match(failedDoc.provisioningFailureSummary, /Active institute administrator/i);

  // Create Admin, then verify missing instituteId in one of the 7 newly added models is detected
  const createAdminRes = await httpRequest(
    `/api/platform/institutes/${newInstId}/admin`,
    {
      method: "POST",
      token: platformToken,
      body: {
        name: "Subdomain Admin",
        email: `subadmin-${runId}@test.invalid`,
        password: "AdminPassword!234",
      },
    }
  );
  assert.equal(createAdminRes.status, 201);

  const orphanClass = await LiveClass.collection.insertOne({
    title: "Orphan LiveClass",
    scheduledStartAt: new Date(Date.now() + 3600000),
    scheduledEndAt: new Date(Date.now() + 7200000),
    status: "Draft",
    meetingMode: "manual",
    meetingPlatform: "google_meet",
    createdBy: adminA._id,
    instituteId: null,
  });

  try {
    const orphanProv = await httpRequest(
      `/api/platform/institutes/${newInstId}/provision`,
      { method: "POST", token: platformToken }
    );
    assert.equal(orphanProv.status, 409);
    const lcResult = orphanProv.data.data.modelResults.find(
      (item) => item.model === "LiveClass"
    );
    assert.equal(lcResult.passed, false);
    assert.equal(lcResult.missing, 1);
  } finally {
    await LiveClass.collection.deleteOne({ _id: orphanClass.insertedId });
  }

  // Provisioning now passes without any custom domain
  const passProv = await httpRequest(
    `/api/platform/institutes/${newInstId}/provision`,
    { method: "POST", token: platformToken }
  );
  assert.equal(passProv.status, 200);
  assert.equal(passProv.data.data.modelCount, 57);
  assert.equal(passProv.data.data.institute.provisioningStatus, "ready");
  assert.equal(passProv.data.data.institute.status, "suspended");

  // Activate and verify its free subdomain immediately resolves
  const activateRes = await httpRequest(
    `/api/platform/institutes/${newInstId}/status`,
    {
      method: "PATCH",
      token: platformToken,
      body: { status: "active" },
    }
  );
  assert.equal(activateRes.status, 200);

  const subCheck = await httpRequest("/api/institute-settings/public-branding", {
    host: `subonly-${domainRunId}.emsplatform.test`,
  });
  assert.equal(subCheck.status, 200);
});

test("R, S, T. CORS origin validation, legacy shared frontend, and platform auth isolation", async () => {
  assert.equal(await isCorsOriginAllowed("http://localhost:5173"), true);
  assert.equal(
    await isCorsOriginAllowed("https://education-management-frontend.netlify.app"),
    true
  );
  assert.equal(
    await isCorsOriginAllowed(`http://${instB.slug}.emsplatform.test`),
    true
  );
  assert.equal(await isCorsOriginAllowed(`http://${instA.domain}`), true);

  assert.equal(
    await isCorsOriginAllowed("http://admin.emsplatform.test"),
    false
  );
  assert.equal(
    await isCorsOriginAllowed("http://unknown-sub.emsplatform.test"),
    false
  );
  assert.equal(
    await isCorsOriginAllowed(`http://www.unverified-${domainRunId}.test.invalid`),
    false
  );
  assert.equal(
    await isCorsOriginAllowed(`http://suspended-${domainRunId}.emsplatform.test`),
    false
  );

  // Legacy shared frontend compatibility (no cookie -> 401 INSTITUTE_SESSION_REQUIRED)
  const sharedMissing = await httpRequest("/api/auth/refresh", {
    method: "POST",
    headers: { origin: "https://education-management-frontend.netlify.app" },
  });
  assert.equal(sharedMissing.status, 401);
  assert.equal(sharedMissing.data.code, "INSTITUTE_SESSION_REQUIRED");

  // Legacy shared frontend login -> sets selector cookie -> refresh succeeds
  const sharedLogin = await httpRequest("/api/auth/login", {
    method: "POST",
    headers: { origin: "https://education-management-frontend.netlify.app" },
    body: {
      email: adminB.email,
      password: "StrongPassword!234",
      role: "admin",
    },
  });
  assert.equal(sharedLogin.status, 200);
  const setCookie = sharedLogin.headers["set-cookie"] || [];
  const refreshCookie = cookiePair(setCookie, "ems_refresh_token");
  const selectorCookie = cookiePair(setCookie, "ems_institute_domain");
  assert.ok(refreshCookie);
  assert.ok(selectorCookie);

  const sharedRefresh = await httpRequest("/api/auth/refresh", {
    method: "POST",
    headers: { origin: "https://education-management-frontend.netlify.app" },
    cookie: `${refreshCookie}; ${selectorCookie}`,
  });
  assert.equal(sharedRefresh.status, 200);
  assert.equal(sharedRefresh.data.data.user.instituteId, String(instB._id));

  // Platform Super Admin remains separate even when called with unknown Host
  const platformMe = await httpRequest("/api/platform/auth/me", {
    host: "unknown-host.invalid",
    token: platformToken,
  });
  assert.equal(platformMe.status, 200);

  // Institute token cannot access Platform routes
  const tenantOnPlatform = await httpRequest("/api/platform/institutes", {
    token: sharedLogin.data.data.accessToken,
  });
  assert.equal(tenantOnPlatform.status, 401);
});
