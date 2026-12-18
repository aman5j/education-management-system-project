import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_auth_session_test_${runId}`;
const mongodbUri = `mongodb://127.0.0.1:27017/${databaseName}`;
const sharedOrigin = "https://education-management-frontend.netlify.app";

process.env.MONGO_URI = mongodbUri;
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = `access-${crypto.randomBytes(32).toString("hex")}`;
process.env.JWT_REFRESH_SECRET = `refresh-${crypto.randomBytes(32).toString("hex")}`;
process.env.PLATFORM_JWT_ACCESS_SECRET = `platform-access-${crypto.randomBytes(32).toString("hex")}`;
process.env.PLATFORM_JWT_REFRESH_SECRET = `platform-refresh-${crypto.randomBytes(32).toString("hex")}`;
delete process.env.EMS_DEV_INSTITUTE_ID;

let mongoose;
let server;
let baseUrl;
let Institute;
let User;
let Student;
let PlatformUser;
let institutes;

const cookiePair = (setCookie, name) => {
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie || ""];
  const cookie = cookies.find((value) => value.startsWith(`${name}=`));
  return cookie?.split(";")[0] || "";
};

const request = (
  route,
  { method = "GET", body, cookie = "", token, origin = sharedOrigin, host, headers = {} } = {}
) =>
  new Promise((resolve, reject) => {
    const requestHeaders = { ...headers };
    if (host) requestHeaders.host = host;
    if (origin) requestHeaders.origin = origin;
    if (cookie) requestHeaders.cookie = cookie;
    if (token) requestHeaders.authorization = `Bearer ${token}`;

    let payload;
    if (body !== undefined) {
      payload = JSON.stringify(body);
      requestHeaders["content-type"] = "application/json";
      requestHeaders["content-length"] = Buffer.byteLength(payload);
    }

    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: server.address().port,
        path: route,
        method,
        headers: requestHeaders,
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let data = text;
          try {
            data = JSON.parse(text);
          } catch {
            data = text;
          }
          const setCookies = Array.isArray(res.headers["set-cookie"])
            ? res.headers["set-cookie"]
            : res.headers["set-cookie"]
              ? [res.headers["set-cookie"]]
              : [];
          resolve({
            status: res.statusCode,
            data,
            response: {
              headers: {
                get: (name) => {
                  const val = res.headers[String(name).toLowerCase()];
                  return Array.isArray(val) ? val.join("; ") : val || null;
                },
                getSetCookie: () => setCookies,
              },
            },
          });
        });
      }
    );

    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });

const createInstitute = async (key) => {
  const institute = await Institute.create({
    name: `Session Test ${key} ${runId}`,
    slug: `session-test-${key}-${domainRunId}`,
    contactEmail: `${key}-${runId}@test.invalid`,
    databaseName: `session-test-${key}-${runId}`,
    domain: `${key}-${domainRunId}.test.invalid`,
    domainVerificationStatus: "verified",
    domainRoutingStatus: "verified",
    domainSslStatus: "active",
    domainVerifiedAt: new Date(),
    status: "active",
    provisioningStatus: "ready",
  });
  const users = {};
  for (const role of ["admin", "staff", "student"]) {
    const student = role === "student"
      ? await Student.create({
        rollNo: `ROLL-${key}-${runId}`,
        firstName: `Student${key}`,
        mobile: "9000000001",
        email: `record-${key}-${runId}@test.invalid`,
        instituteId: institute._id,
      })
      : null;
    users[role] = await User.create({
      name: `${role} ${key}`,
      email: `${role}-${key}-${runId}@test.invalid`,
      password: "SessionTestPassword!234",
      role,
      status: "active",
      instituteId: institute._id,
      ...(student ? { studentRecord: student._id } : {}),
    });
  }
  return { institute, users };
};

before(async () => {
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(mongodbUri, { serverSelectionTimeoutMS: 5000 });
  Institute = (await import("../src/models/Institute.js")).default(mongoose.connection);
  User = (await import("../src/models/User.js")).default;
  Student = (await import("../src/models/Student.js")).default;
  PlatformUser = (await import("../src/models/PlatformUser.js")).default(mongoose.connection);
  await User.init();
  const app = (await import("../src/app.js")).default;
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  institutes = { a: await createInstitute("a"), b: await createInstitute("b") };
  await PlatformUser.create({ name: "Test Platform Admin", email: `platform-${runId}@test.invalid`, password: "SessionTestPassword!234" });
});

after(async () => {
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  if (mongoose?.connection?.readyState) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

test("institute sessions resolve securely behind the shared Netlify host", { timeout: 120000 }, async (t) => {
  await t.test("refresh without a selector asks for sign-in without exposing tenant details", async () => {
    const response = await request("/api/auth/refresh", { method: "POST" });
    assert.equal(response.status, 401);
    assert.equal(response.data.code, "INSTITUTE_SESSION_REQUIRED");
  });

  await t.test("email maps login to its institute; browser tenant fields are ignored", async () => {
    const missing = await request("/api/auth/login", { method: "POST", body: { email: "x@test.invalid", password: "x", role: "admin" } });
    assert.equal(missing.status, 401);
    const b = institutes.b;
    const login = await request("/api/auth/login", {
      method: "POST",
      body: {
        email: ` ${b.users.admin.email.toUpperCase()} `,
        password: "SessionTestPassword!234",
        role: "admin",
        instituteId: institutes.a.institute._id,
        instituteDomain: institutes.a.institute.domain,
      },
      headers: { "x-institute-domain": institutes.a.institute.domain },
    });
    assert.equal(login.status, 200, JSON.stringify(login.data));
    assert.equal(login.data.data.user.instituteId, String(b.institute._id));
  });

  await t.test("admin, staff and student login, restart-style refresh and access work per institute", async () => {
    for (const key of ["a", "b"]) {
      const { institute, users } = institutes[key];
      for (const role of ["admin", "staff", "student"]) {
        const login = await request("/api/auth/login", {
          method: "POST",
          body: { email: users[role].email, password: "SessionTestPassword!234", role },
        });
        assert.equal(login.status, 200, JSON.stringify(login.data));
        assert.equal(login.data.data.user.instituteId, String(institute._id));
        const setCookie = login.response.headers.getSetCookie?.() || login.response.headers.get("set-cookie") || "";
        const refreshCookie = cookiePair(setCookie, "ems_refresh_token");
        const selectorCookie = cookiePair(setCookie, "ems_institute_domain");
        assert.ok(refreshCookie);
        assert.ok(selectorCookie);
        assert.match(setCookie.join("; "), /HttpOnly/i);
        assert.match(setCookie.join("; "), /Path=\/api/i);
        const cookies = `${refreshCookie}; ${selectorCookie}`;
        const refresh = await request("/api/auth/refresh", { method: "POST", cookie: cookies });
        assert.equal(refresh.status, 200, JSON.stringify(refresh.data));
        assert.equal(refresh.data.data.user.instituteId, String(institute._id));
        const token = refresh.data.data.accessToken;
        const me = await request("/api/auth/me", { token, cookie: `${refreshCookie}; ${selectorCookie}` });
        assert.equal(me.status, 200);
        assert.equal(me.data.user.instituteId, String(institute._id));
        const jwt = (await import("jsonwebtoken")).default;
        const expiredAccess = jwt.sign({
          sub: String(users[role]._id),
          instituteId: String(institute._id),
          role,
          type: "access",
        }, process.env.JWT_ACCESS_SECRET, { expiresIn: "-1s" });
        const expiredResponse = await request("/api/auth/me", { token: expiredAccess, cookie: cookies });
        assert.equal(expiredResponse.status, 401);
        assert.equal(expiredResponse.data.code, "ACCESS_TOKEN_EXPIRED");
        const recovered = await request("/api/auth/refresh", { method: "POST", cookie: cookies });
        assert.equal(recovered.status, 200);
        assert.equal((await request("/api/auth/me", { token: recovered.data.data.accessToken, cookie: cookies })).status, 200);
        if (role === "student") {
          const profile = await request("/api/student-portal/profile", { token, cookie: cookies });
          assert.equal(profile.status, 200, JSON.stringify(profile.data));
        }
        if (role === "admin") {
          const logout = await request("/api/auth/logout", { method: "POST", cookie: cookies, token });
          assert.equal(logout.status, 200);
          const cleared = logout.response.headers.getSetCookie?.().join("; ") || logout.response.headers.get("set-cookie") || "";
          assert.match(cleared, /ems_refresh_token=.*Expires=Thu, 01 Jan 1970/i);
          assert.match(cleared, /ems_institute_domain=.*Expires=Thu, 01 Jan 1970/i);
        }
      }
    }
  });

  await t.test("wrong password, wrong role, suspended user and unmapped account fail safely", async () => {
    const { institute, users } = institutes.a;
    const wrongPassword = await request("/api/auth/login", { method: "POST", body: { email: users.admin.email, password: "WrongPassword!234", role: "admin" } });
    assert.equal(wrongPassword.status, 401);
    const wrongRole = await request("/api/auth/login", { method: "POST", body: { email: users.admin.email, password: "SessionTestPassword!234", role: "staff" } });
    assert.equal(wrongRole.status, 401);

    users.staff.status = "suspended";
    await users.staff.save();
    try {
      const suspended = await request("/api/auth/login", { method: "POST", body: { email: users.staff.email, password: "SessionTestPassword!234", role: "staff" } });
      assert.equal(suspended.status, 403);
    } finally {
      users.staff.status = "active";
      await users.staff.save();
    }

    const unmapped = await User.create({ name: "Unmapped User", email: `unmapped-${runId}@test.invalid`, password: "SessionTestPassword!234", role: "admin", instituteId: null });
    const missingMap = await request("/api/auth/login", { method: "POST", body: { email: unmapped.email, password: "SessionTestPassword!234", role: "admin" } });
    assert.equal(missingMap.status, 401);

    institute.status = "suspended";
    await institute.save();
    try {
      const inactive = await request("/api/auth/login", { method: "POST", body: { email: users.admin.email, password: "SessionTestPassword!234", role: "admin" } });
      assert.equal(inactive.status, 403);
      assert.equal(inactive.data.code, "INSTITUTE_NOT_AVAILABLE");
    } finally {
      institute.status = "active";
      await institute.save();
    }
  });

  await t.test("global email index prevents duplicate account ownership across institutes", async () => {
    const indexes = await User.collection.indexes();
    assert.ok(indexes.some((index) => index.unique && index.key?.email === 1));
    await assert.rejects(
      User.create({
        name: "Duplicate Identity",
        email: institutes.a.users.admin.email.toUpperCase(),
        password: "SessionTestPassword!234",
        role: "admin",
        instituteId: institutes.b.institute._id,
      }),
      (error) => error.code === 11000
    );

    const newUser = await User.create({
      name: "Newly Created Staff",
      email: `new-staff-${runId}@test.invalid`,
      password: "SessionTestPassword!234",
      role: "staff",
      instituteId: institutes.b.institute._id,
    });
    const newUserLogin = await request("/api/auth/login", {
      method: "POST",
      body: { email: newUser.email, password: "SessionTestPassword!234", role: "staff" },
    });
    assert.equal(newUserLogin.status, 200);
    assert.equal(newUserLogin.data.data.user.instituteId, String(institutes.b.institute._id));
  });

  await t.test("custom Host remains supported and refresh ownership is enforced", async () => {
    const { institute, users } = institutes.a;
    const login = await request("/api/auth/login", { method: "POST", host: institute.domain, origin: `https://${institute.domain}`, body: { email: users.admin.email, password: "SessionTestPassword!234", role: "admin" } });
    assert.equal(login.status, 200);
    const setCookie = login.response.headers.getSetCookie?.() || login.response.headers.get("set-cookie") || "";
    const refresh = cookiePair(setCookie, "ems_refresh_token");
    const selector = cookiePair(setCookie, "ems_institute_domain");
    const wrongRefresh = await request("/api/auth/refresh", { method: "POST", cookie: `${refresh}; ems_institute_domain=${encodeURIComponent(institutes.b.institute.domain)}` });
    assert.equal(wrongRefresh.status, 401);
    assert.equal(wrongRefresh.data.code, "INSTITUTE_SESSION_MISMATCH");
    assert.ok(selector);
    const protectedWrongTenant = await request("/api/auth/me", { host: institutes.b.institute.domain, origin: `https://${institutes.b.institute.domain}`, token: login.data.data.accessToken });
    assert.equal(protectedWrongTenant.status, 401);
    const expired = await request("/api/auth/refresh", { method: "POST", cookie: "ems_refresh_token=expired.invalid.token; ems_institute_domain=" + encodeURIComponent(institute.domain) });
    assert.equal(expired.status, 401);
  });

  await t.test("database failure preserves a valid refresh cookie", async () => {
    const { institute, users } = institutes.a;
    const login = await request("/api/auth/login", { method: "POST", body: { email: users.admin.email, password: "SessionTestPassword!234", role: "admin" } });
    assert.equal(login.status, 200);
    const loginCookies = login.response.headers.getSetCookie?.() || login.response.headers.get("set-cookie") || "";
    const cookies = `${cookiePair(loginCookies, "ems_refresh_token")}; ${cookiePair(loginCookies, "ems_institute_domain")}`;
    const originalFindOne = User.findOne;
    try {
      User.findOne = () => { throw new Error("isolated test database unavailable"); };
      const failedRefresh = await request("/api/auth/refresh", { method: "POST", cookie: cookies });
      assert.equal(failedRefresh.status, 500);
      assert.equal(failedRefresh.response.headers.getSetCookie?.().length || 0, 0);
    } finally {
      User.findOne = originalFindOne;
    }

  });

  await t.test("email update remains the global identity mapping", async () => {
    const { users } = institutes.a;
    const login = await request("/api/auth/login", { method: "POST", body: { email: users.admin.email, password: "SessionTestPassword!234", role: "admin" } });
    assert.equal(login.status, 200);
    const setCookies = login.response.headers.getSetCookie?.() || login.response.headers.get("set-cookie") || [];
    const cookie = `${cookiePair(setCookies, "ems_refresh_token")}; ${cookiePair(setCookies, "ems_institute_domain")}`;
    const updatedEmail = `updated-${runId}@test.invalid`;
    const updated = await request("/api/auth/profile", {
      method: "PUT",
      token: login.data.data.accessToken,
      cookie,
      body: { name: users.admin.name, email: updatedEmail, phone: "" },
    });
    assert.equal(updated.status, 200, JSON.stringify(updated.data));
    assert.equal((await request("/api/auth/login", { method: "POST", body: { email: updatedEmail, password: "SessionTestPassword!234", role: "admin" } })).status, 200);
    assert.equal((await request("/api/auth/login", { method: "POST", body: { email: users.admin.email, password: "SessionTestPassword!234", role: "admin" } })).status, 401);
  });

  await t.test("platform session stays separate from institute resolver", async () => {
    const login = await request("/api/platform/auth/login", { method: "POST", body: { email: `platform-${runId}@test.invalid`, password: "SessionTestPassword!234" } });
    assert.equal(login.status, 200, JSON.stringify(login.data));
    const cookies = login.response.headers.getSetCookie?.() || login.response.headers.get("set-cookie") || "";
    const platformCookie = cookiePair(cookies, "ems_platform_refresh_token");
    assert.ok(platformCookie);
    const refresh = await request("/api/platform/auth/refresh", { method: "POST", cookie: platformCookie });
    assert.equal(refresh.status, 200, JSON.stringify(refresh.data));
  });
});
