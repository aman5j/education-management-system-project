import assert from "node:assert/strict";
import crypto from "node:crypto";
import dnsPromises from "node:dns/promises";
import http from "node:http";
import test from "node:test";

import mongoose from "mongoose";

process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET ||= "phase4-test-access-secret";
process.env.JWT_REFRESH_SECRET ||= "phase4-test-refresh-secret";
process.env.PLATFORM_JWT_ACCESS_SECRET ||= "phase4-test-platform-access-secret";
process.env.PLATFORM_JWT_REFRESH_SECRET ||= "phase4-test-platform-refresh-secret";
process.env.PLATFORM_BASE_DOMAIN = "emsplatform.test";
process.env.EDGE_PROXY_SIGNING_SECRET =
  "0123456789abcdef0123456789abcdef0123456789abcdef";
process.env.EDGE_PROXY_STRICT = "false";
process.env.LEGACY_SHARED_HOST_ENABLED = "true";
process.env.NETLIFY_API_TOKEN = "test-netlify-token";
process.env.NETLIFY_WILDCARD_SITE_ID = "site-a-wildcard";
process.env.NETLIFY_CUSTOM_DOMAIN_SITE_IDS = "site-b-primary,site-b-secondary";
process.env.NETLIFY_CUSTOM_DOMAIN_ALIAS_CAPACITY = "2";
process.env.DOMAIN_ROUTING_EXPECTED_CNAME = "site-b-primary.netlify.app";
process.env.DOMAIN_ROUTING_EXPECTED_IPS = "75.2.60.5";

const runId = `${Date.now()}_${Math.floor(Math.random() * 100000)}`;
const domainRunId = runId.replaceAll("_", "-");
const dbName = `ems_phase4_domain_test_${runId}`;
const baseUri =
  process.env.MONGO_URI || "mongodb://127.0.0.1:27017/education_management_system";
const testMongoUri = `${baseUri.replace(/\/[^/?]+(\?|$)/, `/${dbName}$1`)}`;

process.env.MONGO_URI = testMongoUri;
process.env.PLATFORM_MONGO_URI = testMongoUri;

const { default: app } = await import("../src/app.js");
const { default: connectDB } = await import("../src/config/db.js");
const { default: connectPlatformDB, getPlatformConnection } = await import(
  "../src/config/platformDb.js"
);
const { default: getInstituteModel } = await import("../src/models/Institute.js");
const { default: getPlatformUserModel } = await import(
  "../src/models/PlatformUser.js"
);
const { default: getPlatformAuditLogModel } = await import(
  "../src/models/PlatformAuditLog.js"
);
const { default: InstituteSettings } = await import(
  "../src/models/InstituteSettings.js"
);
const { default: User } = await import("../src/models/User.js");
const { default: Student } = await import("../src/models/Student.js");
const {
  computeEdgeHmacHex,
  getTrustedClientIp,
  verifyEdgeProxyHeaders,
} = await import("../src/utils/edgeProxy.js");

let server;
let port;
let platformToken;
let abcInst;
let dpsInst;
let unverifiedCustomInst;
let unreadySslInst;
let routingPendingInst;
let suspendedSubInst;
let provisioningPendingInst;

const signEdgeHeaders = (hostname, clientIp = "") => {
  const ts = String(Date.now());
  const secret = process.env.EDGE_PROXY_SIGNING_SECRET;
  const normalized = hostname.toLowerCase();
  const headers = {
    "x-ems-edge-host": normalized,
    "x-ems-edge-ts": ts,
    "x-ems-edge-sig": computeEdgeHmacHex(secret, `${ts}.${normalized}`),
  };

  if (clientIp) {
    headers["x-ems-edge-client-ip"] = clientIp;
    headers["x-ems-edge-ip-sig"] = computeEdgeHmacHex(
      secret,
      `${ts}.${normalized}.${clientIp}`
    );
  }

  return headers;
};

const httpRequest = (
  path,
  { method = "GET", host, token, body, headers = {} } = {}
) =>
  new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : undefined;
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path,
        method,
        agent: false,
        headers: {
          ...(host ? { Host: host } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(payload
            ? {
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(payload),
              }
            : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let data = null;
          try {
            data = text ? JSON.parse(text) : null;
          } catch {
            data = text;
          }
          resolve({ status: res.statusCode, headers: res.headers, data });
        });
      }
    );

    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });

const jsonResponse = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const createMockNetlifyFetch = ({
  sites = {},
  certs = {},
  provisionResponses = {},
  onPatchAliases = null,
  failOn = null,
} = {}) => {
  return async (url, init = {}) => {
    const method = String(init.method || "GET").toUpperCase();
    const pathname = new URL(url).pathname;

    if (failOn && failOn(method, pathname)) {
      return failOn(method, pathname);
    }

    const sslMatch = pathname.match(/^\/api\/v1\/sites\/([^/]+)\/ssl$/);
    if (sslMatch) {
      const siteId = decodeURIComponent(sslMatch[1]);
      if (method === "POST") {
        if (provisionResponses[siteId]) {
          return provisionResponses[siteId](siteId);
        }
        const cert = certs[siteId] || {
          state: "pending",
          domains: [],
          expires_at: null,
        };
        return jsonResponse(200, cert);
      }
      if (method === "GET") {
        if (!certs[siteId]) {
          return jsonResponse(404, { message: "Certificate not found" });
        }
        return jsonResponse(200, certs[siteId]);
      }
    }

    const siteMatch = pathname.match(/^\/api\/v1\/sites\/([^/]+)$/);
    if (siteMatch) {
      const siteId = decodeURIComponent(siteMatch[1]);
      const site = sites[siteId];
      if (!site) {
        return jsonResponse(404, { message: "Site not found" });
      }
      if (method === "GET") {
        return jsonResponse(200, site);
      }
      if (method === "PATCH") {
        const parsedBody = JSON.parse(init.body || "{}");
        if (onPatchAliases) {
          onPatchAliases(siteId, parsedBody.domain_aliases);
        }
        site.domain_aliases = parsedBody.domain_aliases || [];
        return jsonResponse(200, site);
      }
    }

    return jsonResponse(404, { message: `Unhandled mock path ${method} ${pathname}` });
  };
};

test.before(async () => {
  await connectDB();
  await connectPlatformDB();

  const conn = getPlatformConnection();
  const Institute = getInstituteModel(conn);
  const PlatformUser = getPlatformUserModel(conn);

  await PlatformUser.create({
    name: "Phase4 Super Admin",
    email: `superadmin-${runId}@test.invalid`,
    password: "SuperAdminPassword!234",
    role: "super_admin",
    status: "active",
  });

  abcInst = await Institute.create({
    name: `ABC School ${runId}`,
    slug: `abc-${domainRunId}`,
    contactEmail: `abc-${runId}@test.invalid`,
    databaseName: `ems_abc_${runId}`,
    domain: `www.abc-${domainRunId}.test.invalid`,
    domainVerificationStatus: "verified",
    domainRoutingStatus: "verified",
    domainSslStatus: "active",
    netlifySiteId: "site-b-primary",
    netlifySiteDefaultDomain: "site-b-primary.netlify.app",
    netlifyDomainAttachStatus: "attached",
    domainVerifiedAt: new Date(),
    status: "active",
    provisioningStatus: "ready",
  });

  dpsInst = await Institute.create({
    name: `DPS College ${runId}`,
    slug: `dps-${domainRunId}`,
    contactEmail: `dps-${runId}@test.invalid`,
    databaseName: `ems_dps_${runId}`,
    domain: "",
    status: "active",
    provisioningStatus: "ready",
  });

  unverifiedCustomInst = await Institute.create({
    name: `Unverified Custom ${runId}`,
    slug: `unv-${domainRunId}`,
    contactEmail: `unv-${runId}@test.invalid`,
    databaseName: `ems_unv_${runId}`,
    domain: `www.unv-${domainRunId}.test.invalid`,
    domainVerificationStatus: "pending",
    domainRoutingStatus: "verified",
    domainSslStatus: "active",
    status: "active",
    provisioningStatus: "ready",
  });

  routingPendingInst = await Institute.create({
    name: `Routing Pending ${runId}`,
    slug: `routep-${domainRunId}`,
    contactEmail: `routep-${runId}@test.invalid`,
    databaseName: `ems_routep_${runId}`,
    domain: `www.routep-${domainRunId}.test.invalid`,
    domainVerificationStatus: "verified",
    domainRoutingStatus: "pending",
    domainSslStatus: "active",
    status: "active",
    provisioningStatus: "ready",
  });

  unreadySslInst = await Institute.create({
    name: `SSL Pending ${runId}`,
    slug: `sslp-${domainRunId}`,
    contactEmail: `sslp-${runId}@test.invalid`,
    databaseName: `ems_sslp_${runId}`,
    domain: `www.sslp-${domainRunId}.test.invalid`,
    domainVerificationStatus: "verified",
    domainRoutingStatus: "verified",
    domainSslStatus: "pending",
    status: "active",
    provisioningStatus: "ready",
  });

  suspendedSubInst = await Institute.create({
    name: `Suspended Sub ${runId}`,
    slug: `suspsub-${domainRunId}`,
    contactEmail: `suspsub-${runId}@test.invalid`,
    databaseName: `ems_suspsub_${runId}`,
    status: "suspended",
    provisioningStatus: "ready",
  });

  provisioningPendingInst = await Institute.create({
    name: `Provision Pending ${runId}`,
    slug: `provp-${domainRunId}`,
    contactEmail: `provp-${runId}@test.invalid`,
    databaseName: `ems_provp_${runId}`,
    status: "active",
    provisioningStatus: "pending",
  });

  await InstituteSettings.create({
    key: "default",
    instituteId: abcInst._id,
    instituteName: "ABC International Academy",
    logoUrl: "/uploads/logos/abc-logo.png",
  });
  await InstituteSettings.create({
    key: "default",
    instituteId: dpsInst._id,
    instituteName: "DPS Sunrise Campus",
    logoUrl: "/uploads/logos/dps-logo.png",
  });

  await User.create({
    name: "ABC Admin",
    email: `abc-admin-${runId}@test.invalid`,
    password: "TenantAdminPassword!234",
    role: "admin",
    status: "active",
    instituteId: abcInst._id,
  });

  await Student.create({
    rollNo: `DPS-100-${domainRunId}`,
    firstName: "DpsOnlyStudent",
    mobile: "9111111111",
    email: `dps-student-${runId}@test.invalid`,
    instituteId: dpsInst._id,
  });

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = server.address().port;

  const loginRes = await httpRequest("/api/platform/auth/login", {
    method: "POST",
    body: {
      email: `superadmin-${runId}@test.invalid`,
      password: "SuperAdminPassword!234",
    },
  });
  assert.equal(loginRes.status, 200);
  platformToken = loginRes.data.data.accessToken;
});

test.after(async () => {
  try {
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase().catch(() => {});
    }
  } finally {
    await mongoose.disconnect().catch(() => {});
    if (server) {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
  }
});

test("Edge proxy HMAC signature verification & trusted client IP rules", () => {
  const now = 1_750_000_000_000;
  const ts = String(now);
  const host = "www.abc-school.in";
  const secret = process.env.EDGE_PROXY_SIGNING_SECRET;
  const sig = computeEdgeHmacHex(secret, `${ts}.${host}`);
  const clientIp = "203.0.113.42";
  const ipSig = computeEdgeHmacHex(secret, `${ts}.${host}.${clientIp}`);

  const validReq = {
    ip: "10.0.0.5",
    headers: {
      "x-ems-edge-host": host,
      "x-ems-edge-ts": ts,
      "x-ems-edge-sig": sig,
      "x-ems-edge-client-ip": clientIp,
      "x-ems-edge-ip-sig": ipSig,
    },
    get(name) {
      return this.headers[name.toLowerCase()];
    },
  };

  const ok = verifyEdgeProxyHeaders(validReq, { nowMs: now + 10_000 });
  assert.equal(ok.verified, true);
  assert.equal(ok.hostname, host);
  assert.equal(ok.clientIp, clientIp);

  // Tampered client IP without matching ip-sig is never trusted
  const tamperedIpReq = {
    ...validReq,
    headers: {
      ...validReq.headers,
      "x-ems-edge-client-ip": "198.51.100.99",
    },
  };
  const okHostUntrustedIp = verifyEdgeProxyHeaders(tamperedIpReq, {
    nowMs: now + 10_000,
  });
  assert.equal(okHostUntrustedIp.verified, true);
  assert.equal(okHostUntrustedIp.clientIp, "");

  // Forged signature rejected even when strict mode is false
  const invalidSig = verifyEdgeProxyHeaders(
    {
      headers: {
        "x-ems-edge-host": host,
        "x-ems-edge-ts": ts,
        "x-ems-edge-sig": "a".repeat(64),
      },
      get(name) {
        return this.headers[name.toLowerCase()];
      },
    },
    { nowMs: now }
  );
  assert.equal(invalidSig.verified, false);
  assert.equal(invalidSig.code, "EDGE_PROXY_SIGNATURE_INVALID");

  // Missing signature headers rejected cleanly
  const missingSig = verifyEdgeProxyHeaders(
    {
      headers: { "x-ems-edge-host": host },
      get(name) {
        return this.headers[name.toLowerCase()];
      },
    },
    { nowMs: now }
  );
  assert.equal(missingSig.verified, false);
  assert.equal(missingSig.code, "EDGE_PROXY_SIGNATURE_MISSING");

  // Expired timestamp rejected beyond 60s window
  const expired = verifyEdgeProxyHeaders(validReq, { nowMs: now + 120_000 });
  assert.equal(expired.verified, false);
  assert.equal(expired.code, "EDGE_PROXY_SIGNATURE_EXPIRED");

  // Malformed host rejected
  const malformedHost = verifyEdgeProxyHeaders(
    {
      headers: {
        "x-ems-edge-host": "bad host/path",
        "x-ems-edge-ts": ts,
        "x-ems-edge-sig": computeEdgeHmacHex(secret, `${ts}.bad host/path`),
      },
      get(name) {
        return this.headers[name.toLowerCase()];
      },
    },
    { nowMs: now }
  );
  assert.equal(malformedHost.verified, false);
  assert.equal(malformedHost.code, "EDGE_PROXY_MALFORMED_HOST");

  // Signed getTrustedClientIp falls back cleanly when invalid
  assert.equal(
    getTrustedClientIp({
      ip: "127.0.0.9",
      headers: { "cf-connecting-ip": "1.2.3.4", "x-forwarded-for": "5.6.7.8" },
      get(name) {
        return this.headers[name.toLowerCase()];
      },
    }),
    "127.0.0.9"
  );
});

test("Strict mode, legacy mode, platform regression & unsigned forwarded-host protection", async () => {
  const prevStrict = process.env.EDGE_PROXY_STRICT;
  const prevLegacy = process.env.LEGACY_SHARED_HOST_ENABLED;

  try {
    // Unsigned X-Forwarded-Host must never override tenant resolution
    const forgedForwardedHost = await httpRequest(
      "/api/institute-settings/public-branding",
      {
        host: `${abcInst.slug}.emsplatform.test`,
        headers: {
          "x-forwarded-host": `${dpsInst.slug}.emsplatform.test`,
        },
      }
    );
    assert.equal(forgedForwardedHost.status, 200);
    assert.equal(forgedForwardedHost.data.data.branding.slug, abcInst.slug);
    assert.equal(
      forgedForwardedHost.data.data.branding.instituteName,
      "ABC International Academy"
    );

    // Enable strict mode: direct un-signed tenant host fails, signed Edge host succeeds, platform API still works
    process.env.EDGE_PROXY_STRICT = "true";

    const directUnsigned = await httpRequest(
      "/api/institute-settings/public-branding",
      {
        host: `${abcInst.slug}.emsplatform.test`,
      }
    );
    assert.equal(directUnsigned.status, 403);
    assert.equal(directUnsigned.data.code, "EDGE_PROXY_SIGNATURE_REQUIRED");

    const signedDps = await httpRequest(
      "/api/institute-settings/public-branding",
      {
        host: "education-management-backend-79g1.onrender.com",
        headers: signEdgeHeaders(
          `${dpsInst.slug}.emsplatform.test`,
          "203.0.113.77"
        ),
      }
    );
    assert.equal(signedDps.status, 200);
    assert.equal(signedDps.data.data.branding.slug, dpsInst.slug);
    assert.equal(
      signedDps.data.data.branding.instituteName,
      "DPS Sunrise Campus"
    );

    // Platform API stays accessible under strict mode
    const platformMe = await httpRequest("/api/platform/auth/me", {
      token: platformToken,
    });
    assert.equal(platformMe.status, 200);

    // Legacy shared host can be disabled cleanly
    process.env.EDGE_PROXY_STRICT = "false";
    process.env.LEGACY_SHARED_HOST_ENABLED = "false";
    const legacyDisabled = await httpRequest(
      "/api/institute-settings/public-branding",
      {
        host: "education-management-backend-79g1.onrender.com",
      }
    );
    assert.equal(legacyDisabled.status, 403);
    assert.equal(legacyDisabled.data.code, "LEGACY_SHARED_HOST_DISABLED");
  } finally {
    process.env.EDGE_PROXY_STRICT = prevStrict;
    process.env.LEGACY_SHARED_HOST_ENABLED = prevLegacy;
  }
});

test("Free subdomains, custom domain multi-gate enforcement, and tenant data isolation", async () => {
  // Unknown / reserved / suspended / unprovisioned subdomains
  const unknownSub = await httpRequest("/api/institute-settings/public-branding", {
    headers: signEdgeHeaders(`nonexistent-${domainRunId}.emsplatform.test`),
  });
  assert.equal(unknownSub.status, 404);

  const reservedSub = await httpRequest("/api/institute-settings/public-branding", {
    headers: signEdgeHeaders("admin.emsplatform.test"),
  });
  assert.equal(reservedSub.status, 404);

  const suspendedSub = await httpRequest("/api/institute-settings/public-branding", {
    headers: signEdgeHeaders(`${suspendedSubInst.slug}.emsplatform.test`),
  });
  assert.equal(suspendedSub.status, 403);
  assert.equal(suspendedSub.data.code, "INSTITUTE_NOT_AVAILABLE");

  const provSub = await httpRequest("/api/institute-settings/public-branding", {
    headers: signEdgeHeaders(`${provisioningPendingInst.slug}.emsplatform.test`),
  });
  assert.equal(provSub.status, 403);
  assert.equal(provSub.data.code, "INSTITUTE_NOT_AVAILABLE");

  // Custom domain gates: unverified ownership, unverified routing, inactive SSL rejected
  const unverifiedCustom = await httpRequest(
    "/api/institute-settings/public-branding",
    { headers: signEdgeHeaders(unverifiedCustomInst.domain) }
  );
  assert.equal(unverifiedCustom.status, 404);

  const unroutedCustom = await httpRequest(
    "/api/institute-settings/public-branding",
    { headers: signEdgeHeaders(routingPendingInst.domain) }
  );
  assert.equal(unroutedCustom.status, 403);
  assert.equal(unroutedCustom.data.code, "DOMAIN_ROUTING_NOT_VERIFIED");

  const unreadySslCustom = await httpRequest(
    "/api/institute-settings/public-branding",
    { headers: signEdgeHeaders(unreadySslInst.domain) }
  );
  assert.equal(unreadySslCustom.status, 403);
  assert.equal(unreadySslCustom.data.code, "DOMAIN_SSL_NOT_ACTIVE");

  // Operational custom domain resolves & cross-institute data isolation holds
  const abcLogin = await httpRequest("/api/auth/login", {
    method: "POST",
    headers: signEdgeHeaders(abcInst.domain),
    body: {
      email: `abc-admin-${runId}@test.invalid`,
      password: "TenantAdminPassword!234",
      role: "admin",
    },
  });
  assert.equal(abcLogin.status, 200);
  const abcToken = abcLogin.data.data.accessToken;

  // ABC login blocked on DPS subdomain
  const crossLogin = await httpRequest("/api/auth/login", {
    method: "POST",
    headers: signEdgeHeaders(`${dpsInst.slug}.emsplatform.test`),
    body: {
      email: `abc-admin-${runId}@test.invalid`,
      password: "TenantAdminPassword!234",
      role: "admin",
    },
  });
  assert.equal(crossLogin.status, 401);

  // ABC token cannot read DPS students
  const studentsRes = await httpRequest("/api/students", {
    headers: signEdgeHeaders(abcInst.domain),
    token: abcToken,
  });
  assert.equal(studentsRes.status, 200);
  const leaked = JSON.stringify(studentsRes.data).includes("DpsOnlyStudent");
  assert.equal(leaked, false);

  // CORS rejects unready SSL custom domain origin and allows ready custom domain origin
  const corsOk = await httpRequest("/api/institute-settings/public-branding", {
    headers: {
      origin: `https://${abcInst.domain}`,
      ...signEdgeHeaders(abcInst.domain),
    },
  });
  assert.equal(
    corsOk.headers["access-control-allow-origin"],
    `https://${abcInst.domain}`
  );

  const corsBlocked = await httpRequest("/api/health", {
    headers: { origin: `https://${unreadySslInst.domain}` },
  });
  assert.equal(corsBlocked.headers["access-control-allow-origin"], undefined);
});

test("Netlify API lifecycle: TXT -> attach -> capacity -> conflict DNS -> SSL states -> safe replace & removal", async () => {
  const originalFetch = globalThis.fetch;
  const originalResolveTxt = dnsPromises.resolveTxt;
  const originalResolveCname = dnsPromises.resolveCname;
  const originalResolve4 = dnsPromises.resolve4;
  const originalResolve6 = dnsPromises.resolve6;

  try {
    const customDomain = `www.dps-custom-${domainRunId}.test.invalid`;
    const replacementDomain = `portal.dps-custom-${domainRunId}.test.invalid`;

    // 1. Add custom domain to DPS
    const addRes = await httpRequest(
      `/api/platform/institutes/${dpsInst._id}/domain`,
      {
        method: "PUT",
        token: platformToken,
        body: { domain: customDomain },
      }
    );
    assert.equal(addRes.status, 200);

    // 2. Request TXT and verify TXT ownership
    const reqTxt = await httpRequest(
      `/api/platform/institutes/${dpsInst._id}/domain/request-verification`,
      { method: "POST", token: platformToken }
    );
    assert.equal(reqTxt.status, 200);
    const txtValue = reqTxt.data.data.dnsRecord.value;

    dnsPromises.resolveTxt = async () => [[txtValue]];
    const verifyTxt = await httpRequest(
      `/api/platform/institutes/${dpsInst._id}/domain/verify`,
      { method: "POST", token: platformToken }
    );
    assert.equal(verifyTxt.status, 200);
    assert.equal(verifyTxt.data.data.verificationStatus, "verified");

    // 3. Capacity check across Site B pool -> primary at cap (2), spills over cleanly to secondary!
    const sitesState = {
      "site-b-primary": {
        id: "site-b-primary",
        default_domain: "site-b-primary.netlify.app",
        domain_aliases: ["other1.test.invalid", "other2.test.invalid"],
      },
      "site-b-secondary": {
        id: "site-b-secondary",
        default_domain: "site-b-secondary.netlify.app",
        domain_aliases: [],
      },
    };
    const certsState = {};

    globalThis.fetch = createMockNetlifyFetch({ sites: sitesState, certs: certsState });

    const attachPoolRes = await httpRequest(
      `/api/platform/institutes/${dpsInst._id}/domain/attach-netlify`,
      { method: "POST", token: platformToken }
    );
    assert.equal(attachPoolRes.status, 200);
    assert.equal(attachPoolRes.data.data.netlifySiteId, "site-b-secondary");
    assert.equal(
      attachPoolRes.data.data.netlifySiteDefaultDomain,
      "site-b-secondary.netlify.app"
    );
    assert.equal(attachPoolRes.data.data.netlifyAttachStatus, "attached");
    assert.ok(
      sitesState["site-b-secondary"].domain_aliases.includes(customDomain)
    );

    // 4. All sites full for a brand new attach fails clearly with NETLIFY_SITE_CAPACITY_REACHED
    sitesState["site-b-secondary"].domain_aliases = [
      customDomain,
      "third.test.invalid",
    ];
    // Detaching first or testing idempotency when alias already present
    const reSyncExisting = await httpRequest(
      `/api/platform/institutes/${dpsInst._id}/domain/attach-netlify`,
      { method: "POST", token: platformToken }
    );
    assert.equal(reSyncExisting.status, 200);
    assert.equal(reSyncExisting.data.data.netlifySiteId, "site-b-secondary");

    // Test capacity reached when attempting to attach unreadySslInst
    const capacityFail = await httpRequest(
      `/api/platform/institutes/${unreadySslInst._id}/domain/attach-netlify`,
      { method: "POST", token: platformToken }
    );
    assert.equal(capacityFail.status, 409);
    assert.equal(capacityFail.data.code, "NETLIFY_SITE_CAPACITY_REACHED");

    // 5. Conflicting DNS check (A record includes both 75.2.60.5 and stale IP) rejected cleanly
    dnsPromises.resolveCname = async () => {
      const err = new Error("ENODATA");
      err.code = "ENODATA";
      throw err;
    };
    dnsPromises.resolve4 = async () => ["75.2.60.5", "198.51.100.25"];
    dnsPromises.resolve6 = async () => {
      const err = new Error("ENODATA");
      err.code = "ENODATA";
      throw err;
    };
    const conflictRoute = await httpRequest(
      `/api/platform/institutes/${dpsInst._id}/domain/check-routing`,
      { method: "POST", token: platformToken }
    );
    assert.equal(conflictRoute.status, 409);
    assert.equal(conflictRoute.data.code, "ROUTING_DNS_CONFLICT");

    // Valid CNAME to assigned Netlify Site B2 default domain succeeds
    dnsPromises.resolveCname = async () => ["site-b-secondary.netlify.app"];
    dnsPromises.resolve4 = async () => ["75.2.60.5"];
    const validRoute = await httpRequest(
      `/api/platform/institutes/${dpsInst._id}/domain/check-routing`,
      { method: "POST", token: platformToken }
    );
    assert.equal(validRoute.status, 200);
    assert.equal(validRoute.data.data.routingStatus, "verified");

    // 6. SSL pending / active without hostname covered -> NOT marked active!
    certsState["site-b-secondary"] = {
      state: "active",
      domains: ["unrelated-tenant.test.invalid"],
      expires_at: new Date(Date.now() + 60 * 86400 * 1000).toISOString(),
    };
    const notCoveredSync = await httpRequest(
      `/api/platform/institutes/${dpsInst._id}/domain/sync-ssl`,
      { method: "POST", token: platformToken }
    );
    assert.equal(notCoveredSync.status, 200);
    assert.equal(notCoveredSync.data.data.sslStatus, "pending");
    assert.equal(
      notCoveredSync.data.data.netlifyLastErrorCode,
      "NETLIFY_SSL_HOSTNAME_NOT_COVERED"
    );
    assert.equal(notCoveredSync.data.data.domainOperational, false);

    // SSL failure state
    certsState["site-b-secondary"] = {
      state: "error",
      domains: [],
      expires_at: null,
    };
    const failedSync = await httpRequest(
      `/api/platform/institutes/${dpsInst._id}/domain/sync-ssl`,
      { method: "POST", token: platformToken }
    );
    assert.equal(failedSync.status, 200);
    assert.equal(failedSync.data.data.sslStatus, "failed");

    // SSL timeout / sync failure preserves failed/pending without activating
    globalThis.fetch = async () => {
      const timeoutErr = new Error("Request timed out");
      timeoutErr.name = "TimeoutError";
      throw timeoutErr;
    };
    const timeoutSync = await httpRequest(
      `/api/platform/institutes/${dpsInst._id}/domain/sync-ssl`,
      { method: "POST", token: platformToken }
    );
    assert.equal(timeoutSync.status, 504);
    assert.equal(timeoutSync.data.code, "NETLIFY_API_TIMEOUT");

    // Provision + active SSL with hostname included -> domainOperational: true!
    certsState["site-b-secondary"] = {
      state: "active",
      domains: [customDomain, "third.test.invalid"],
      expires_at: new Date(Date.now() + 80 * 86400 * 1000).toISOString(),
    };
    globalThis.fetch = createMockNetlifyFetch({ sites: sitesState, certs: certsState });

    const provisionSsl = await httpRequest(
      `/api/platform/institutes/${dpsInst._id}/domain/provision-ssl`,
      { method: "POST", token: platformToken }
    );
    assert.equal(provisionSsl.status, 200);
    assert.equal(provisionSsl.data.data.sslStatus, "active");
    assert.equal(provisionSsl.data.data.domainOperational, true);

    // Domain now resolves cleanly!
    const customResolved = await httpRequest(
      "/api/institute-settings/public-branding",
      { headers: signEdgeHeaders(customDomain) }
    );
    assert.equal(customResolved.status, 200);
    assert.equal(customResolved.data.data.branding.slug, dpsInst.slug);

    // 7. Safe removal failure preserves netlifySiteId + domain and marks detach_pending
    globalThis.fetch = createMockNetlifyFetch({
      sites: sitesState,
      certs: certsState,
      failOn: (method) =>
        method === "PATCH"
          ? jsonResponse(500, { message: "Netlify maintenance" })
          : null,
    });
    const detachFailRes = await httpRequest(
      `/api/platform/institutes/${dpsInst._id}/domain`,
      { method: "DELETE", token: platformToken }
    );
    assert.equal(detachFailRes.status, 502);
    assert.equal(detachFailRes.data.data.domain, customDomain);
    assert.equal(detachFailRes.data.data.netlifySiteId, "site-b-secondary");
    assert.equal(
      detachFailRes.data.data.netlifyAttachStatus,
      "detach_pending"
    );

    // 8. Domain replacement after Netlify recovers detaches old alias without removing third.test.invalid
    globalThis.fetch = createMockNetlifyFetch({ sites: sitesState, certs: certsState });
    const replaceRes = await httpRequest(
      `/api/platform/institutes/${dpsInst._id}/domain`,
      {
        method: "PUT",
        token: platformToken,
        body: { domain: replacementDomain },
      }
    );
    assert.equal(replaceRes.status, 200);
    assert.equal(replaceRes.data.data.domain, replacementDomain);
    assert.equal(replaceRes.data.data.netlifySiteId, "");
    assert.deepEqual(sitesState["site-b-secondary"].domain_aliases, [
      "third.test.invalid",
    ]);

    // 9. Safe removal completes and preserves audit history & free subdomain
    const deleteRes = await httpRequest(
      `/api/platform/institutes/${dpsInst._id}/domain`,
      { method: "DELETE", token: platformToken }
    );
    assert.equal(deleteRes.status, 200);
    assert.equal(deleteRes.data.data.domain, "");

    const AuditLog = getPlatformAuditLogModel(getPlatformConnection());
    const logs = await AuditLog.find({ instituteId: dpsInst._id })
      .select("action")
      .lean();
    const actions = new Set(logs.map((entry) => entry.action));
    assert.ok(actions.has("netlify_attach_succeeded"));
    assert.ok(actions.has("ssl_provision_requested"));
    assert.ok(actions.has("netlify_detach_failed"));
    assert.ok(actions.has("netlify_detach_succeeded"));
    assert.ok(actions.has("domain_removed"));
  } finally {
    globalThis.fetch = originalFetch;
    dnsPromises.resolveTxt = originalResolveTxt;
    dnsPromises.resolveCname = originalResolveCname;
    dnsPromises.resolve4 = originalResolve4;
    dnsPromises.resolve6 = originalResolve6;
  }
});
