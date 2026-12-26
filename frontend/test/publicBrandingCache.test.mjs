import assert from "node:assert/strict";
import test from "node:test";

import {
  PUBLIC_BRANDING_CACHE_TTL_MS,
  buildScopeKey,
  createPublicBrandingCache,
} from "../src/services/publicBrandingCache.js";

test("caches public branding within TTL and refetches after expiry", async () => {
  let currentTime = 1000;
  let calls = 0;

  const cache = createPublicBrandingCache({
    ttlMs: PUBLIC_BRANDING_CACHE_TTL_MS,
    now: () => currentTime,
    getScopeKey: () => buildScopeKey({ origin: "https://a.example.com", authEpoch: 1 }),
  });

  const fetcher = async () => {
    calls += 1;
    return { logoUrl: `/logo-${calls}.png`, instituteName: "Alpha" };
  };

  const first = await cache.getOrFetch(fetcher);
  currentTime += PUBLIC_BRANDING_CACHE_TTL_MS - 1;
  const second = await cache.getOrFetch(fetcher);

  assert.equal(calls, 1);
  assert.deepEqual(first, second);

  currentTime += 2;
  const third = await cache.getOrFetch(fetcher);

  assert.equal(calls, 2);
  assert.equal(third.logoUrl, "/logo-2.png");
});

test("deduplicates concurrent in-flight public branding requests", async () => {
  let calls = 0;
  let resolveFetch;

  const cache = createPublicBrandingCache({
    getScopeKey: () => buildScopeKey({ origin: "https://a.example.com", authEpoch: 0 }),
  });

  const fetcher = () => {
    calls += 1;
    return new Promise((resolve) => {
      resolveFetch = resolve;
    });
  };

  const p1 = cache.getOrFetch(fetcher);
  const p2 = cache.getOrFetch(fetcher);
  const p3 = cache.getOrFetch(fetcher);

  assert.equal(calls, 1);
  assert.equal(cache.inFlightSize(), 1);

  resolveFetch({ logoUrl: "/shared.png" });
  const [r1, r2, r3] = await Promise.all([p1, p2, p3]);

  assert.equal(calls, 1);
  assert.equal(cache.inFlightSize(), 0);
  assert.deepEqual(r1, { logoUrl: "/shared.png" });
  assert.deepEqual(r2, { logoUrl: "/shared.png" });
  assert.deepEqual(r3, { logoUrl: "/shared.png" });
});

test("does not cache failed requests and clears in-flight state for retry", async () => {
  let calls = 0;

  const cache = createPublicBrandingCache({
    getScopeKey: () => buildScopeKey({ origin: "https://a.example.com", authEpoch: 0 }),
  });

  const failingFetcher = async () => {
    calls += 1;
    throw new Error("network failure");
  };

  await assert.rejects(() => cache.getOrFetch(failingFetcher), /network failure/);
  assert.equal(calls, 1);
  assert.equal(cache.size(), 0);
  assert.equal(cache.inFlightSize(), 0);

  const recovered = await cache.getOrFetch(async () => {
    calls += 1;
    return { logoUrl: "/recovered.png" };
  });

  assert.equal(calls, 2);
  assert.deepEqual(recovered, { logoUrl: "/recovered.png" });
});

test("isolates cache entries by institute origin and auth session epoch", async () => {
  let origin = "https://institute-one.example.com";
  let authEpoch = 1;
  let calls = 0;

  const cache = createPublicBrandingCache({
    getScopeKey: () => buildScopeKey({ origin, authEpoch }),
  });

  const one = await cache.getOrFetch(async () => {
    calls += 1;
    return { logoUrl: "/one.png", instituteName: "One" };
  });

  origin = "https://institute-two.example.com";
  const two = await cache.getOrFetch(async () => {
    calls += 1;
    return { logoUrl: "/two.png", instituteName: "Two" };
  });

  authEpoch = 2;
  const twoNewEpoch = await cache.getOrFetch(async () => {
    calls += 1;
    return { logoUrl: "/two-reauth.png", instituteName: "Two" };
  });

  assert.equal(calls, 3);
  assert.equal(one.logoUrl, "/one.png");
  assert.equal(two.logoUrl, "/two.png");
  assert.equal(twoNewEpoch.logoUrl, "/two-reauth.png");
});

test("normalizes origin casing in scope keys", () => {
  assert.equal(
    buildScopeKey({ origin: "HTTPS://Alpha.Example.COM", authEpoch: 3 }),
    buildScopeKey({ origin: "https://alpha.example.com", authEpoch: 3 })
  );
});

test("invalidation clears cache and prevents stale in-flight request from repopulating it", async () => {
  let resolveStale;
  let calls = 0;

  const cache = createPublicBrandingCache({
    getScopeKey: () => buildScopeKey({ origin: "https://a.example.com", authEpoch: 0 }),
  });

  const stalePromise = cache.getOrFetch(() => {
    calls += 1;
    return new Promise((resolve) => {
      resolveStale = resolve;
    });
  });

  // Invalidate before the stale request finishes
  cache.clear();
  resolveStale({ logoUrl: "/stale.png" });
  const staleResult = await stalePromise;
  assert.deepEqual(staleResult, { logoUrl: "/stale.png" });
  assert.equal(cache.size(), 0);

  const fresh = await cache.getOrFetch(async () => {
    calls += 1;
    return { logoUrl: "/fresh.png" };
  });

  assert.equal(calls, 2);
  assert.deepEqual(fresh, { logoUrl: "/fresh.png" });
});

test("returns defensive clones so caller mutations cannot poison cached branding", async () => {
  const cache = createPublicBrandingCache({
    getScopeKey: () => buildScopeKey({ origin: "https://a.example.com", authEpoch: 0 }),
  });

  const first = await cache.getOrFetch(async () => ({ logoUrl: "/safe.png" }));
  first.logoUrl = "/mutated.png";

  const second = await cache.getOrFetch(async () => ({ logoUrl: "/should-not-run.png" }));
  assert.equal(second.logoUrl, "/safe.png");
});
