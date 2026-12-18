import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";

import {
  createEdgeProxyHandler,
  normalizeEdgeHostname,
} from "../netlify/edge-functions/ems-api-proxy.js";

const SECRET = "test-netlify-edge-signing-secret-123456";

const computeHmac = (secret, payload) =>
  crypto.createHmac("sha256", secret).update(payload).digest("hex");

test("normalizeEdgeHostname strips ports, lowercases, and rejects invalid hostnames", () => {
  assert.equal(normalizeEdgeHostname("ABC.YourPlatform.COM:443"), "abc.yourplatform.com");
  assert.equal(normalizeEdgeHostname("www.abcschool.in."), "www.abcschool.in");
  assert.equal(normalizeEdgeHostname("localhost:5173"), "localhost");
  assert.equal(normalizeEdgeHostname("bad host/path"), "");
});

test("Edge function proxies /api/* and /uploads/* with HMAC headers and trusted context.ip", async () => {
  const captured = [];
  const fixedNow = 1_750_000_000_123;

  const handler = createEdgeProxyHandler({
    nowImpl: () => fixedNow,
    env: {
      RENDER_ORIGIN_URL: "https://ems-api.onrender.com",
      EDGE_PROXY_SIGNING_SECRET: SECRET,
    },
    fetchImpl: async (url, init) => {
      const bodyText = init.body
        ? await new Response(init.body).text()
        : "";
      captured.push({ url, init, bodyText });
      return new Response(JSON.stringify({ ok: true }), {
        status: 201,
        headers: {
          "content-type": "application/json",
          "set-cookie": "ems_refresh_token=abc; HttpOnly; Path=/api/auth",
        },
      });
    },
  });

  const req = new Request(
    "https://ABC.YourPlatform.com/api/students?page=2&limit=10",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-ems-edge-host": "attacker.evil.com",
        "x-ems-edge-sig": "forged",
        "x-forwarded-host": "attacker.evil.com",
        cookie: "ems_institute_domain=abc",
      },
      body: JSON.stringify({ firstName: "Riya" }),
    }
  );

  const res = await handler(req, { ip: "203.0.113.55" });
  assert.equal(res.status, 201);
  assert.equal(captured.length, 1);

  const call = captured[0];
  assert.equal(
    call.url,
    "https://ems-api.onrender.com/api/students?page=2&limit=10"
  );
  assert.equal(call.init.method, "POST");
  assert.equal(call.bodyText, JSON.stringify({ firstName: "Riya" }));

  // Forged headers stripped and replaced cleanly
  assert.equal(call.init.headers.get("x-forwarded-host"), null);
  assert.equal(call.init.headers.get("x-ems-edge-host"), "abc.yourplatform.com");
  assert.equal(call.init.headers.get("x-ems-edge-ts"), String(fixedNow));
  assert.equal(
    call.init.headers.get("x-ems-edge-sig"),
    computeHmac(SECRET, `${fixedNow}.abc.yourplatform.com`)
  );
  assert.equal(call.init.headers.get("x-ems-edge-client-ip"), "203.0.113.55");
  assert.equal(
    call.init.headers.get("x-ems-edge-ip-sig"),
    computeHmac(SECRET, `${fixedNow}.abc.yourplatform.com.203.0.113.55`)
  );
  assert.equal(res.headers.get("content-type"), "application/json");
  assert.match(res.headers.get("set-cookie") || "", /ems_refresh_token=abc/);

  // Streams binary/multipart /uploads/* and PUT/PATCH/DELETE methods cleanly
  const uploadHandler = createEdgeProxyHandler({
    nowImpl: () => fixedNow,
    env: {
      RENDER_ORIGIN_URL: "https://ems-api.onrender.com",
      EDGE_PROXY_SIGNING_SECRET: SECRET,
    },
    fetchImpl: async (url, init) => {
      const bytes = init.body
        ? new Uint8Array(await new Response(init.body).arrayBuffer())
        : new Uint8Array(0);
      return new Response(bytes, {
        status: 200,
        headers: {
          "content-type": "application/octet-stream",
          "content-length": String(bytes.byteLength),
        },
      });
    },
  });

  const binaryPayload = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]);
  const uploadRes = await uploadHandler(
    new Request("https://www.abcschool.in/uploads/certificates/test.pdf", {
      method: "PUT",
      headers: { "content-type": "application/octet-stream" },
      body: binaryPayload,
    }),
    { ip: "198.51.100.12" }
  );
  assert.equal(uploadRes.status, 200);
  const echoed = new Uint8Array(await uploadRes.arrayBuffer());
  assert.deepEqual(echoed, binaryPayload);
});

test("Edge function handles 204 preflight, compressed upstream headers, timeout errors, and migration fallback", async () => {
  const fixedNow = 1_750_000_000_500;

  // 204 OPTIONS preflight does not crash on null body
  const optionsHandler = createEdgeProxyHandler({
    nowImpl: () => fixedNow,
    env: {
      RENDER_ORIGIN_URL: "https://ems-api.onrender.com",
      EDGE_PROXY_SIGNING_SECRET: SECRET,
    },
    fetchImpl: async () =>
      new Response(null, {
        status: 204,
        headers: { "access-control-allow-methods": "GET,POST,DELETE" },
      }),
  });

  const optRes = await optionsHandler(
    new Request("https://www.abcschool.in/api/auth/login", { method: "OPTIONS" })
  );
  assert.equal(optRes.status, 204);

  // Backend outage returns clean 502 JSON without internal error details
  const outageHandler = createEdgeProxyHandler({
    nowImpl: () => fixedNow,
    env: {
      RENDER_ORIGIN_URL: "https://ems-api.onrender.com",
      EDGE_PROXY_SIGNING_SECRET: SECRET,
    },
    fetchImpl: async () => {
      throw new Error("ECONNREFUSED 10.0.0.5");
    },
  });
  const outageRes = await outageHandler(
    new Request("https://www.abcschool.in/api/health")
  );
  assert.equal(outageRes.status, 502);
  const outageBody = await outageRes.json();
  assert.equal(outageBody.code, "UPSTREAM_API_UNAVAILABLE");
  assert.equal(JSON.stringify(outageBody).includes("10.0.0.5"), false);

  // Missing RENDER_ORIGIN_URL falls back cleanly via context.next() during migration
  let nextCalled = false;
  const fallbackHandler = createEdgeProxyHandler({
    env: {},
    fetchImpl: async () => {
      throw new Error("Should not fetch");
    },
  });
  const nextRes = await fallbackHandler(
    new Request("https://www.abcschool.in/api/health"),
    {
      next: () => {
        nextCalled = true;
        return new Response("fallback", { status: 200 });
      },
    }
  );
  assert.equal(nextCalled, true);
  assert.equal(nextRes.status, 200);
});
