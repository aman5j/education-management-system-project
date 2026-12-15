import assert from "node:assert/strict";
import { test } from "node:test";

import {
  getAssetUrl,
  resolveApiServerUrl,
  resolveAssetUrl,
} from "../src/utils/assetUrl.js";

test("resolveAssetUrl preserves absolute HTTPS, HTTP, blob, and data URLs", () => {
  const cloudinaryUrl =
    "https://res.cloudinary.com/demo/image/upload/v1730000000/ems/alert-notices/alert-1.png";

  assert.equal(resolveAssetUrl(cloudinaryUrl, "http://localhost:5000"), cloudinaryUrl);
  assert.equal(resolveAssetUrl(cloudinaryUrl, ""), cloudinaryUrl);
  assert.equal(getAssetUrl(cloudinaryUrl), cloudinaryUrl);
  assert.equal(resolveAssetUrl("http://cdn.example.com/a.png", ""), "http://cdn.example.com/a.png");
  assert.equal(resolveAssetUrl("blob:http://localhost:5173/123", ""), "blob:http://localhost:5173/123");
  assert.equal(resolveAssetUrl("data:image/png;base64,AAAA", ""), "data:image/png;base64,AAAA");
});

test("resolveApiServerUrl and resolveAssetUrl resolve relative upload paths for dev and production", () => {
  const devBase = resolveApiServerUrl({
    apiUrl: "http://localhost:5000/api",
    apiBaseUrl: "",
    isDev: true,
  });
  assert.equal(devBase, "http://localhost:5000");
  assert.equal(
    resolveAssetUrl("/uploads/alert-notices/legacy.png", devBase),
    "http://localhost:5000/uploads/alert-notices/legacy.png"
  );

  const prodProxyBase = resolveApiServerUrl({
    apiUrl: "",
    apiBaseUrl: "",
    isDev: false,
  });
  assert.equal(prodProxyBase, "");
  assert.equal(
    resolveAssetUrl("/uploads/alert-notices/legacy.png", prodProxyBase),
    "/uploads/alert-notices/legacy.png"
  );

  const prodRenderBase = resolveApiServerUrl({
    apiUrl: "https://education-management-backend-79g1.onrender.com/api",
    apiBaseUrl: "",
    isDev: false,
  });
  assert.equal(
    prodRenderBase,
    "https://education-management-backend-79g1.onrender.com"
  );
  assert.equal(
    resolveAssetUrl("uploads/alert-notices/legacy.png", prodRenderBase),
    "https://education-management-backend-79g1.onrender.com/uploads/alert-notices/legacy.png"
  );
});

test("resolveAssetUrl returns empty string for empty or non-string paths", () => {
  assert.equal(resolveAssetUrl("", "http://localhost:5000"), "");
  assert.equal(resolveAssetUrl("   ", "http://localhost:5000"), "");
  assert.equal(resolveAssetUrl(null, "http://localhost:5000"), "");
  assert.equal(resolveAssetUrl(undefined, "http://localhost:5000"), "");
});
