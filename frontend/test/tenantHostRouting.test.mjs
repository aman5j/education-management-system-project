import assert from "node:assert/strict";
import test from "node:test";

import {
  classifyHost,
  getRouteAccessDecision,
} from "../src/utils/tenantHost.js";

const ENV = {
  VITE_PLATFORM_BASE_DOMAIN: "emsplatform.in",
  VITE_PLATFORM_ADMIN_HOST: "admin.emsplatform.in",
  VITE_LEGACY_SHARED_HOSTS: "education-management-frontend.netlify.app",
  VITE_ALLOW_LEGACY_PLATFORM_ROUTES: "true",
};

test("Platform admin host allows /platform/* and public verify routes, blocks tenant portals", () => {
  const host = classifyHost("admin.emsplatform.in", ENV);
  assert.equal(host.mode, "platform");
  assert.equal(host.isPlatformHost, true);

  assert.equal(
    getRouteAccessDecision({ pathname: "/platform/login", hostClassification: host }).action,
    "allow"
  );
  assert.equal(
    getRouteAccessDecision({ pathname: "/", hostClassification: host }).action,
    "redirect_platform_login"
  );
  assert.equal(
    getRouteAccessDecision({ pathname: "/admin/dashboard", hostClassification: host }).action,
    "block_tenant_on_platform_host"
  );
  assert.equal(
    getRouteAccessDecision({ pathname: "/login", hostClassification: host }).action,
    "block_tenant_on_platform_host"
  );
  assert.equal(
    getRouteAccessDecision({
      pathname: "/verify-certificate/CERT-123",
      hostClassification: host,
    }).action,
    "allow"
  );
});

test("Free institute subdomain allows tenant portals & public verify, blocks /platform/*", () => {
  const host = classifyHost("abc.emsplatform.in", ENV);
  assert.equal(host.mode, "tenant");
  assert.equal(host.isTenantHost, true);
  assert.equal(host.isFreeSubdomain, true);
  assert.equal(host.subdomainSlug, "abc");

  assert.equal(
    getRouteAccessDecision({ pathname: "/login", hostClassification: host }).requiresTenantResolution,
    true
  );
  assert.equal(
    getRouteAccessDecision({ pathname: "/website", hostClassification: host }).action,
    "allow"
  );
  assert.equal(
    getRouteAccessDecision({ pathname: "/platform/login", hostClassification: host }).action,
    "block_platform_on_tenant_host"
  );
  assert.equal(
    getRouteAccessDecision({
      pathname: "/verify-document/TOKEN-XYZ",
      hostClassification: host,
    }).requiresTenantResolution,
    false
  );
});

test("Purchased custom domain routes as tenant host and blocks platform routes", () => {
  const host = classifyHost("www.abcschool.in", ENV);
  assert.equal(host.mode, "tenant");
  assert.equal(host.isCustomDomain, true);

  assert.equal(
    getRouteAccessDecision({ pathname: "/student/dashboard", hostClassification: host }).requiresTenantResolution,
    true
  );
  assert.equal(
    getRouteAccessDecision({ pathname: "/platform/domains", hostClassification: host }).action,
    "block_platform_on_tenant_host"
  );
});

test("Reserved root platform domain is flagged reserved and blocked from tenant access", () => {
  const wwwHost = classifyHost("www.emsplatform.in", ENV);
  assert.equal(wwwHost.isReservedPlatformHost, true);

  const rootHost = classifyHost("emsplatform.in", ENV);
  assert.equal(rootHost.isReservedPlatformHost, true);
});

test("Legacy shared host and localhost preserve existing migration flows", () => {
  const sharedHost = classifyHost("education-management-frontend.netlify.app", ENV);
  assert.equal(sharedHost.mode, "shared_or_local");
  assert.equal(
    getRouteAccessDecision({ pathname: "/login", hostClassification: sharedHost }).requiresTenantResolution,
    false
  );
  assert.equal(
    getRouteAccessDecision({ pathname: "/platform/login", hostClassification: sharedHost }).action,
    "allow"
  );

  const lockedShared = classifyHost("education-management-frontend.netlify.app", {
    ...ENV,
    VITE_ALLOW_LEGACY_PLATFORM_ROUTES: "false",
  });
  assert.equal(
    getRouteAccessDecision({ pathname: "/platform/login", hostClassification: lockedShared }).action,
    "block_platform_on_tenant_host"
  );

  const localHost = classifyHost("localhost", ENV);
  assert.equal(localHost.mode, "shared_or_local");
  assert.equal(
    getRouteAccessDecision({ pathname: "/admin/dashboard", hostClassification: localHost }).action,
    "allow"
  );
});
