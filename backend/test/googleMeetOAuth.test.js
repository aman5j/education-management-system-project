import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_gmeet_oauth_test_${runId}`;
const mongodbUri =
  process.env.EMS_GMEET_TEST_URI || `mongodb://127.0.0.1:27017/${databaseName}`;

const assertIsolatedTestUri = (uri) => {
  const parsed = new URL(uri);
  const host = parsed.hostname.toLowerCase();
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));

  assert.ok(
    ["127.0.0.1", "localhost", "::1"].includes(host),
    "Tests only accept a local MongoDB server."
  );
  assert.ok(
    /^ems_gmeet_oauth_test_[a-z0-9_]+$/i.test(dbName),
    "Tests require a dedicated ems_gmeet_oauth_test_* database."
  );
};

assertIsolatedTestUri(mongodbUri);
const testEncryptionKey = crypto.randomBytes(32).toString("hex");
process.env.MONGO_URI = mongodbUri;
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = `access-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.JWT_REFRESH_SECRET = `refresh-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.JWT_ACCESS_EXPIRES_IN = "15m";
process.env.JWT_REFRESH_EXPIRES_IN = "1h";
process.env.GOOGLE_OAUTH_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com";
process.env.GOOGLE_OAUTH_CLIENT_SECRET = "test-super-secret-client-secret";
process.env.GOOGLE_OAUTH_TOKEN_ENCRYPTION_KEY = testEncryptionKey;
delete process.env.EMS_DEV_INSTITUTE_ID;

let mongoose;
let server;
let baseUrl;
let Institute;
let Role;
let User;
let GoogleMeetIntegration;
let GoogleOAuthState;
let TokenCrypto;
let GoogleOAuth;

let bundleA;
let bundleB;

const apiRequest = async (
  institute,
  route,
  { token, method = "GET", body, headers = {}, origin = true, redirect = "manual" } = {}
) => {
  const requestHeaders = { ...headers };
  if (origin && institute) requestHeaders.origin = `https://${institute.domain}`;
  if (token) requestHeaders.authorization = `Bearer ${token}`;

  let payload;
  if (body !== undefined) {
    requestHeaders["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }

  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers: requestHeaders,
    body: payload,
    redirect,
  });

  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await response.json()
    : await response.text();

  return { status: response.status, data, headers: response.headers };
};

const login = async (institute, email, password, role) => {
  const response = await apiRequest(institute, "/api/auth/login", {
    method: "POST",
    body: { email, password, role },
  });
  assert.equal(response.status, 200);
  return response.data.data.accessToken;
};

const makeInstituteBundle = async (key) => {
  const institute = await Institute.create({
    name: `OAuth Test Institute ${key} ${runId}`,
    slug: `oauth-${key}-${domainRunId}`,
    contactEmail: `oauth-${key}-${runId}@test.invalid`,
    databaseName: `oauth-db-${key}-${runId}`,
    domain: `oauth-${key}-${domainRunId}.test.invalid`,
    status: "active",
    provisioningStatus: "ready",
  });
  const instituteId = institute._id;
  const password = "StrongTestPassword!234";

  const staffRole = await Role.create({
    instituteId,
    name: `staff_role_${key}_${runId}`.toLowerCase(),
    label: "Staff Role",
    roleType: "staff",
    isSystem: false,
    isActive: true,
    permissions: ["settings.manage", "live_classes.view", "live_classes.manage"],
  });

  const [adminUser, staffUser, studentUser] = await Promise.all([
    User.create({
      instituteId,
      name: `Admin ${key}`,
      email: `gmeet-admin-${key}-${runId}@test.invalid`,
      password,
      role: "admin",
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Staff ${key}`,
      email: `gmeet-staff-${key}-${runId}@test.invalid`,
      password,
      role: "staff",
      assignedRole: staffRole._id,
      status: "active",
    }),
    User.create({
      instituteId,
      name: `Student ${key}`,
      email: `gmeet-student-${key}-${runId}@test.invalid`,
      password,
      role: "student",
      status: "active",
    }),
  ]);

  const tokens = {
    admin: await login(institute, adminUser.email, password, "admin"),
    staff: await login(institute, staffUser.email, password, "staff"),
    student: await login(institute, studentUser.email, password, "student"),
  };

  return { institute, adminUser, staffUser, studentUser, tokens };
};

before(async () => {
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(mongodbUri, { serverSelectionTimeoutMS: 10000 });

  const getInstituteModel = (await import("../src/models/Institute.js")).default;
  Institute = getInstituteModel(mongoose.connection);
  Role = (await import("../src/models/Role.js")).default;
  User = (await import("../src/models/User.js")).default;
  GoogleMeetIntegration = (await import("../src/models/GoogleMeetIntegration.js"))
    .default;
  GoogleOAuthState = (await import("../src/models/GoogleOAuthState.js")).default;
  TokenCrypto = await import("../src/services/liveClass/tokenCrypto.service.js");
  GoogleOAuth = await import("../src/services/liveClass/googleOAuth.service.js");

  await Promise.all([
    GoogleMeetIntegration.init(),
    GoogleOAuthState.init(),
  ]);

  const app = (await import("../src/app.js")).default;
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
  process.env.GOOGLE_OAUTH_REDIRECT_URI = `${baseUrl}/api/integrations/google-meet/oauth/callback`;
  process.env.FRONTEND_URL = `https://oauth-a-${domainRunId}.test.invalid`;

  bundleA = await makeInstituteBundle("a");
  bundleB = await makeInstituteBundle("b");
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (mongoose?.connection?.readyState === 1) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

test("1-3. tokenCrypto encrypts/decrypts with AAD, rejects tampering and missing/invalid keys", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();

  const encrypted = TokenCrypto.encryptToken("1//refresh-token-value", {
    instituteId: instA,
  });

  assert.ok(encrypted.encryptedRefreshToken);
  assert.ok(encrypted.tokenIv);
  assert.ok(encrypted.tokenAuthTag);
  assert.notEqual(encrypted.encryptedRefreshToken, "1//refresh-token-value");

  const decrypted = TokenCrypto.decryptToken(encrypted, { instituteId: instA });
  assert.equal(decrypted, "1//refresh-token-value");

  // Cross-institute AAD mismatch rejected
  assert.throws(
    () => TokenCrypto.decryptToken(encrypted, { instituteId: instB }),
    /Unable to decrypt/
  );

  // Tampering rejected
  const tamperedBuf = Buffer.from(encrypted.encryptedRefreshToken, "base64");
  tamperedBuf[0] ^= 0xff;
  assert.throws(
    () =>
      TokenCrypto.decryptToken(
        { ...encrypted, encryptedRefreshToken: tamperedBuf.toString("base64") },
        { instituteId: instA }
      ),
    /Unable to decrypt/
  );

  const tamperedTag = Buffer.from(encrypted.tokenAuthTag, "base64");
  tamperedTag[0] ^= 0xff;
  assert.throws(
    () =>
      TokenCrypto.decryptToken(
        { ...encrypted, tokenAuthTag: tamperedTag.toString("base64") },
        { instituteId: instA }
      ),
    /Unable to decrypt/
  );

  // Missing or invalid key rejected
  const prevKey = process.env.GOOGLE_OAUTH_TOKEN_ENCRYPTION_KEY;
  try {
    delete process.env.GOOGLE_OAUTH_TOKEN_ENCRYPTION_KEY;
    assert.throws(
      () => TokenCrypto.encryptToken("secret", { instituteId: instA }),
      /GOOGLE_OAUTH_TOKEN_ENCRYPTION_KEY is not configured/
    );

    process.env.GOOGLE_OAUTH_TOKEN_ENCRYPTION_KEY = "too-short";
    assert.throws(
      () => TokenCrypto.encryptToken("secret", { instituteId: instA }),
      /must be a 32-byte key/
    );
  } finally {
    process.env.GOOGLE_OAUTH_TOKEN_ENCRYPTION_KEY = prevKey;
  }
});

test("4-8. HTTP admin-only auth, launch ticket, browser-binding preservation, expiry, replay, and cross-institute isolation", async () => {
  // Unauthenticated rejected
  const unauthRes = await apiRequest(
    bundleA.institute,
    "/api/integrations/google-meet/status"
  );
  assert.equal(unauthRes.status, 401);

  // Staff (even with settings.manage!) and Student rejected
  const staffRes = await apiRequest(
    bundleA.institute,
    "/api/integrations/google-meet/status",
    { token: bundleA.tokens.staff }
  );
  assert.equal(staffRes.status, 403);

  const staffInitRes = await apiRequest(
    bundleA.institute,
    "/api/integrations/google-meet/oauth/initiate",
    { method: "POST", token: bundleA.tokens.staff }
  );
  assert.equal(staffInitRes.status, 403);

  const studentRes = await apiRequest(
    bundleA.institute,
    "/api/integrations/google-meet/status",
    { token: bundleA.tokens.student }
  );
  assert.equal(studentRes.status, 403);

  // Initiate OAuth as Admin A
  const initRes = await apiRequest(
    bundleA.institute,
    "/api/integrations/google-meet/oauth/initiate",
    { method: "POST", token: bundleA.tokens.admin }
  );
  assert.equal(initRes.status, 200);
  const { launchUrl } = initRes.data.data;
  assert.ok(launchUrl.startsWith(`${baseUrl}/api/integrations/google-meet/oauth/launch?ticket=`));

  // Verify raw secrets/verifiers are not exposed
  const initJson = JSON.stringify(initRes.data);
  assert.ok(!initJson.includes(process.env.GOOGLE_OAUTH_CLIENT_SECRET));
  assert.ok(!initJson.includes(testEncryptionKey));

  // Top-level browser launch consumes launch ticket and sets HttpOnly binding cookie
  const launchPath = new URL(launchUrl).pathname + new URL(launchUrl).search;
  const launchRes = await apiRequest(null, launchPath, { origin: false });
  assert.equal(launchRes.status, 302);
  const googleLocation = launchRes.headers.get("location");
  assert.ok(googleLocation.startsWith("https://accounts.google.com/o/oauth2/v2/auth"));
  const authParams = new URL(googleLocation).searchParams;
  assert.equal(authParams.get("access_type"), "offline");
  assert.equal(authParams.get("prompt"), "consent");
  assert.equal(authParams.get("code_challenge_method"), "S256");
  assert.ok(
    authParams.get("scope").includes("https://www.googleapis.com/auth/meetings.space.created")
  );
  assert.ok(!authParams.get("scope").includes("calendar"));

  const rawState = authParams.get("state");
  assert.ok(rawState);

  const setCookieHeader = launchRes.headers.get("set-cookie") || "";
  const cookieMatch = setCookieHeader.match(/ems_gmeet_oauth_binding=([^;]+)/);
  assert.ok(cookieMatch);
  const bindingNonce = decodeURIComponent(cookieMatch[1]);
  assert.ok(setCookieHeader.toLowerCase().includes("httponly"));
  assert.ok(setCookieHeader.toLowerCase().includes("samesite=lax"));

  // Replaying launch ticket fails
  const replayLaunchRes = await apiRequest(null, launchPath, { origin: false });
  assert.equal(replayLaunchRes.status, 400);

  // Invalid or missing browser-binding cookie on callback is rejected WITHOUT consuming state
  const missingCookieCallback = await apiRequest(
    null,
    `/api/integrations/google-meet/oauth/callback?state=${encodeURIComponent(rawState)}&code=fake-code`,
    { origin: false }
  );
  assert.equal(missingCookieCallback.status, 403);

  const wrongCookieCallback = await apiRequest(
    null,
    `/api/integrations/google-meet/oauth/callback?state=${encodeURIComponent(rawState)}&code=fake-code`,
    {
      origin: false,
      headers: { cookie: "ems_gmeet_oauth_binding=wrong-nonce-value" },
    }
  );
  assert.equal(wrongCookieCallback.status, 403);

  // Confirm valid state was NOT consumed by the forged cookie attempts!
  const stateHash = crypto.createHash("sha256").update(rawState).digest("hex");
  const unconsumedState = await GoogleOAuthState.findOne({ stateHash }).lean();
  assert.equal(unconsumedState.consumedAt, null);

  // Valid cookie + valid state succeeds through service layer (with mocked fetchImpl)
  const mockFetch = async (url) => {
    if (String(url).includes("oauth2.googleapis.com/token")) {
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            access_token: "ya29.mock-access-token",
            refresh_token: "1//mock-refresh-token-inst-a",
            scope:
              "https://www.googleapis.com/auth/meetings.space.created openid email",
          });
        },
      };
    }
    if (String(url).includes("openidconnect.googleapis.com/v1/userinfo")) {
      return {
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            sub: "google-sub-inst-a-001",
            email: "meet-host-a@institute-a.edu",
          });
        },
      };
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  const callbackOutcome = await GoogleOAuth.handleGoogleMeetOAuthCallbackService(
    { state: rawState, code: "auth-code-123", bindingNonce },
    { fetchImpl: mockFetch }
  );
  assert.equal(
    callbackOutcome.redirectUrl,
    `https://${bundleA.institute.domain}/admin/system-settings?integration=google-meet&status=connected`
  );

  // Replay of already-consumed state is rejected
  await assert.rejects(
    GoogleOAuth.handleGoogleMeetOAuthCallbackService(
      { state: rawState, code: "auth-code-123", bindingNonce },
      { fetchImpl: mockFetch }
    ),
    (err) => err.code === "OAUTH_STATE_REPLAYED"
  );

  // Expired state is rejected
  const expiredRawState = "expired-raw-state-token";
  const expiredBinding = "expired-binding-nonce";
  await GoogleOAuthState.create({
    instituteId: bundleA.institute._id,
    initiatedByUserId: bundleA.adminUser._id,
    launchTicketHash: crypto.randomBytes(16).toString("hex"),
    launchConsumedAt: new Date(Date.now() - 20 * 60 * 1000),
    stateHash: crypto.createHash("sha256").update(expiredRawState).digest("hex"),
    clientBindingHash: crypto.createHash("sha256").update(expiredBinding).digest("hex"),
    codeVerifier: "verifier",
    returnOrigin: `https://${bundleA.institute.domain}`,
    expiresAt: new Date(Date.now() - 1000),
  });
  await assert.rejects(
    GoogleOAuth.handleGoogleMeetOAuthCallbackService(
      { state: expiredRawState, code: "code", bindingNonce: expiredBinding },
      { fetchImpl: mockFetch }
    ),
    (err) => err.code === "OAUTH_STATE_EXPIRED"
  );

  // Cross-institute isolation: Institute B remains disconnected and cannot see Institute A's connection
  const statusB = await apiRequest(
    bundleB.institute,
    "/api/integrations/google-meet/status",
    { token: bundleB.tokens.admin }
  );
  assert.equal(statusB.status, 200);
  assert.equal(statusB.data.data.integration.status, "disconnected");
  assert.equal(statusB.data.data.integration.connectedGoogleEmail, "");

  // Cross-institute callback check: if initiating user belongs to a different institute or is suspended, reject
  const crossState = "cross-institute-state";
  const crossBinding = "cross-institute-binding";
  await GoogleOAuthState.create({
    instituteId: bundleB.institute._id,
    initiatedByUserId: bundleA.adminUser._id, // Admin A does not belong to Institute B!
    launchTicketHash: crypto.randomBytes(16).toString("hex"),
    launchConsumedAt: new Date(),
    stateHash: crypto.createHash("sha256").update(crossState).digest("hex"),
    clientBindingHash: crypto.createHash("sha256").update(crossBinding).digest("hex"),
    codeVerifier: "verifier",
    returnOrigin: `https://${bundleB.institute.domain}`,
    expiresAt: new Date(Date.now() + 60000),
  });
  await assert.rejects(
    GoogleOAuth.handleGoogleMeetOAuthCallbackService(
      { state: crossState, code: "code", bindingNonce: crossBinding },
      { fetchImpl: mockFetch }
    ),
    (err) => err.code === "ADMIN_AUTHORIZATION_REQUIRED"
  );
});

test("9-12. Refresh-token persistence, reconnect without new token, refresh failure, disconnect, and zero token leaks", async () => {
  // Verify status endpoint exposes only sanitized metadata (never tokens/secrets)
  const statusRes = await apiRequest(
    bundleA.institute,
    "/api/integrations/google-meet/status",
    { token: bundleA.tokens.admin }
  );
  assert.equal(statusRes.status, 200);
  const integrationDto = statusRes.data.data.integration;
  assert.equal(integrationDto.status, "connected");
  assert.equal(integrationDto.connectedGoogleEmail, "meet-host-a@institute-a.edu");
  assert.equal(integrationDto.encryptedRefreshToken, undefined);
  assert.equal(integrationDto.tokenIv, undefined);
  assert.equal(integrationDto.tokenAuthTag, undefined);
  assert.equal(integrationDto.connectedGoogleSub, undefined);

  // Verify default query also omits select: false encrypted fields
  const defaultDoc = await GoogleMeetIntegration.findOne({
    instituteId: bundleA.institute._id,
  }).lean();
  assert.equal(defaultDoc.encryptedRefreshToken, undefined);

  // Reconnect same Google account when Google omits refresh_token -> preserves existing encrypted refresh token
  const reconnectState = "reconnect-same-sub-state";
  const reconnectBinding = "reconnect-same-sub-binding";
  await GoogleOAuthState.create({
    instituteId: bundleA.institute._id,
    initiatedByUserId: bundleA.adminUser._id,
    launchTicketHash: crypto.randomBytes(16).toString("hex"),
    launchConsumedAt: new Date(),
    stateHash: crypto.createHash("sha256").update(reconnectState).digest("hex"),
    clientBindingHash: crypto.createHash("sha256").update(reconnectBinding).digest("hex"),
    codeVerifier: "verifier",
    returnOrigin: `https://${bundleA.institute.domain}`,
    expiresAt: new Date(Date.now() + 60000),
  });

  const reconnectOutcome = await GoogleOAuth.handleGoogleMeetOAuthCallbackService(
    { state: reconnectState, code: "reauth-code", bindingNonce: reconnectBinding },
    {
      fetchImpl: async (url) => {
        if (String(url).includes("token")) {
          return {
            ok: true,
            status: 200,
            async text() {
              return JSON.stringify({
                access_token: "ya29.reauth-access",
                // refresh_token omitted intentionally!
                scope:
                  "https://www.googleapis.com/auth/meetings.space.created openid email",
              });
            },
          };
        }
        return {
          ok: true,
          status: 200,
          async text() {
            return JSON.stringify({
              sub: "google-sub-inst-a-001",
              email: "meet-host-a@institute-a.edu",
            });
          },
        };
      },
    }
  );
  assert.ok(reconnectOutcome.redirectUrl.includes("status=connected"));

  // Backend access token refresh works using preserved refresh token
  const refreshed = await GoogleOAuth.getValidGoogleMeetAccessToken(
    { instituteId: bundleA.institute._id },
    {
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({ access_token: "ya29.fresh-access-token" });
        },
      }),
    }
  );
  assert.equal(refreshed.accessToken, "ya29.fresh-access-token");

  // Reconnect with DIFFERENT Google account without refresh_token must NOT wipe valid stored token
  const mismatchState = "mismatch-sub-state";
  const mismatchBinding = "mismatch-sub-binding";
  await GoogleOAuthState.create({
    instituteId: bundleA.institute._id,
    initiatedByUserId: bundleA.adminUser._id,
    launchTicketHash: crypto.randomBytes(16).toString("hex"),
    launchConsumedAt: new Date(),
    stateHash: crypto.createHash("sha256").update(mismatchState).digest("hex"),
    clientBindingHash: crypto.createHash("sha256").update(mismatchBinding).digest("hex"),
    codeVerifier: "verifier",
    returnOrigin: `https://${bundleA.institute.domain}`,
    expiresAt: new Date(Date.now() + 60000),
  });
  const mismatchOutcome = await GoogleOAuth.handleGoogleMeetOAuthCallbackService(
    { state: mismatchState, code: "mismatch-code", bindingNonce: mismatchBinding },
    {
      fetchImpl: async (url) => {
        if (String(url).includes("token")) {
          return {
            ok: true,
            status: 200,
            async text() {
              return JSON.stringify({
                access_token: "ya29.other-account",
                scope:
                  "https://www.googleapis.com/auth/meetings.space.created openid email",
              });
            },
          };
        }
        return {
          ok: true,
          status: 200,
          async text() {
            return JSON.stringify({
              sub: "different-google-sub-999",
              email: "other@gmail.com",
            });
          },
        };
      },
    }
  );
  assert.ok(
    mismatchOutcome.redirectUrl.includes("reason=account_mismatch_reconnect_required")
  );

  // Google token refresh failure (invalid_grant) transitions to reconnect_required
  await assert.rejects(
    GoogleOAuth.getValidGoogleMeetAccessToken(
      { instituteId: bundleA.institute._id },
      {
        fetchImpl: async () => ({
          ok: false,
          status: 400,
          async text() {
            return JSON.stringify({ error: "invalid_grant" });
          },
        }),
      }
    ),
    (err) => err.code === "GOOGLE_MEET_RECONNECT_REQUIRED"
  );

  const afterRevokeStatus = await apiRequest(
    bundleA.institute,
    "/api/integrations/google-meet/status",
    { token: bundleA.tokens.admin }
  );
  assert.equal(
    afterRevokeStatus.data.data.integration.status,
    "reconnect_required"
  );

  // Disconnect clears credentials and resets status to disconnected
  const disconnectRes = await apiRequest(
    bundleA.institute,
    "/api/integrations/google-meet/disconnect",
    { method: "POST", token: bundleA.tokens.admin }
  );
  assert.equal(disconnectRes.status, 200);
  assert.equal(disconnectRes.data.data.integration.status, "disconnected");
  assert.equal(disconnectRes.data.data.integration.connectedGoogleEmail, "");

  const clearedDoc = await GoogleMeetIntegration.findOne({
    instituteId: bundleA.institute._id,
  })
    .select("+encryptedRefreshToken +tokenIv +tokenAuthTag +connectedGoogleSub")
    .lean();
  assert.equal(clearedDoc.encryptedRefreshToken, "");
  assert.equal(clearedDoc.tokenIv, "");
  assert.equal(clearedDoc.tokenAuthTag, "");
  assert.equal(clearedDoc.connectedGoogleSub, "");
});

test("13. Stage A hardening: localhost 127.0.0.1 origin, abandoned connect state isolation, id_token fallback, and HTML error redirect", async () => {
  // 127.0.0.1 dev origin is permitted in non-production without leaving "connecting" stuck
  const prevDevInstitute = process.env.EMS_DEV_INSTITUTE_ID;
  process.env.EMS_DEV_INSTITUTE_ID = String(bundleB.institute._id);
  let localInit;
  try {
    localInit = await apiRequest(
      null,
      "/api/integrations/google-meet/oauth/initiate",
      {
        method: "POST",
        token: bundleB.tokens.admin,
        headers: { origin: "http://127.0.0.1:5173" },
        origin: false,
      }
    );
  } finally {
    if (prevDevInstitute === undefined) delete process.env.EMS_DEV_INSTITUTE_ID;
    else process.env.EMS_DEV_INSTITUTE_ID = prevDevInstitute;
  }
  assert.equal(localInit.status, 200);

  // Even after initiation before consent completes, status stays disconnected and getValidGoogleMeetAccessToken returns NOT_CONNECTED
  const statusAfterInit = await apiRequest(
    bundleB.institute,
    "/api/integrations/google-meet/status",
    { token: bundleB.tokens.admin }
  );
  assert.equal(statusAfterInit.status, 200);
  assert.equal(statusAfterInit.data.data.integration.status, "disconnected");

  await assert.rejects(
    GoogleOAuth.getValidGoogleMeetAccessToken({
      instituteId: bundleB.institute._id,
    }),
    (err) => err.code === "GOOGLE_MEET_NOT_CONNECTED"
  );

  // Browser navigation (Accept: text/html) with missing binding cookie redirects back cleanly instead of stranding on JSON
  const launchPath =
    new URL(localInit.data.data.launchUrl).pathname +
    new URL(localInit.data.data.launchUrl).search;
  const launchRes = await apiRequest(null, launchPath, { origin: false });
  assert.equal(launchRes.status, 302);
  const rawState = new URL(launchRes.headers.get("location")).searchParams.get(
    "state"
  );
  const cookieHeader = launchRes.headers.get("set-cookie") || "";
  const bindingNonce = decodeURIComponent(
    cookieHeader.match(/ems_gmeet_oauth_binding=([^;]+)/)[1]
  );

  const htmlFailCallback = await apiRequest(
    null,
    `/api/integrations/google-meet/oauth/callback?state=${encodeURIComponent(rawState)}&code=x`,
    {
      origin: false,
      headers: { accept: "text/html,application/xhtml+xml" },
    }
  );
  assert.equal(htmlFailCallback.status, 302);
  assert.ok(
    htmlFailCallback.headers
      .get("location")
      .startsWith(
        "http://127.0.0.1:5173/admin/system-settings?integration=google-meet&status=error&reason=invalid_browser_binding"
      )
  );

  // Google id_token fallback succeeds if userinfo endpoint transiently fails
  const idTokenPayload = Buffer.from(
    JSON.stringify({
      sub: "google-sub-inst-b-idtoken",
      email: "host-b@institute-b.edu",
    })
  ).toString("base64url");
  const fakeIdToken = `header.${idTokenPayload}.sig`;

  const fallbackRes = await GoogleOAuth.handleGoogleMeetOAuthCallbackService(
    { state: rawState, code: "auth-code-b", bindingNonce },
    {
      fetchImpl: async (url) => {
        if (String(url).includes("oauth2.googleapis.com/token")) {
          return {
            ok: true,
            status: 200,
            async text() {
              return JSON.stringify({
                access_token: "ya29.b-access",
                refresh_token: "1//refresh-inst-b",
                id_token: fakeIdToken,
                scope:
                  "https://www.googleapis.com/auth/meetings.space.created openid email",
              });
            },
          };
        }
        return {
          ok: false,
          status: 503,
          async text() {
            return JSON.stringify({ error: "temporarily_unavailable" });
          },
        };
      },
    }
  );
  assert.equal(
    fallbackRes.redirectUrl,
    "http://127.0.0.1:5173/admin/system-settings?integration=google-meet&status=connected"
  );
});
