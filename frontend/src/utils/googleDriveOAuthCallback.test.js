import assert from "node:assert/strict";
import { test } from "node:test";

import {
  extractGoogleDriveCallback,
  getSafeGoogleDriveErrorMessage,
  isValidGoogleAuthorizationUrl,
} from "./googleDriveOAuthCallback.js";

test("isValidGoogleAuthorizationUrl allows only clean HTTPS accounts.google.com URLs", () => {
  assert.equal(
    isValidGoogleAuthorizationUrl(
      "https://accounts.google.com/o/oauth2/v2/auth?client_id=abc&state=xyz"
    ),
    true
  );

  // Reject non-HTTPS, lookalike hostnames, userinfo, and malformed values
  assert.equal(
    isValidGoogleAuthorizationUrl(
      "http://accounts.google.com/o/oauth2/v2/auth"
    ),
    false
  );
  assert.equal(
    isValidGoogleAuthorizationUrl(
      "https://accounts.google.com.evil.example/o/oauth2/v2/auth"
    ),
    false
  );
  assert.equal(
    isValidGoogleAuthorizationUrl(
      "https://evil.example/accounts.google.com"
    ),
    false
  );
  assert.equal(
    isValidGoogleAuthorizationUrl(
      "https://user:pass@accounts.google.com/o/oauth2/v2/auth"
    ),
    false
  );
  assert.equal(
    isValidGoogleAuthorizationUrl("javascript:alert(1)"),
    false
  );
  assert.equal(isValidGoogleAuthorizationUrl(""), false);
  assert.equal(isValidGoogleAuthorizationUrl(null), false);
});

test("extractGoogleDriveCallback handles connected status and preserves unrelated params", () => {
  const result = extractGoogleDriveCallback(
    "?tab=integrations&google_drive=connected&view=summary"
  );

  assert.equal(result.hasCallback, true);
  assert.equal(result.status, "connected");
  assert.equal(result.errorCode, "");
  assert.equal(result.cleanSearch, "?tab=integrations&view=summary");
});

test("extractGoogleDriveCallback handles error status and removes temporary params", () => {
  const result = extractGoogleDriveCallback(
    "?google_drive=error&google_drive_error=access_denied"
  );

  assert.equal(result.hasCallback, true);
  assert.equal(result.status, "error");
  assert.equal(result.errorCode, "access_denied");
  assert.equal(result.cleanSearch, "");
});

test("extractGoogleDriveCallback normalizes unknown status values safely", () => {
  const result = extractGoogleDriveCallback("?google_drive=unexpected");

  assert.equal(result.hasCallback, true);
  assert.equal(result.status, "error");
  assert.equal(result.errorCode, "oauth_failed");
  assert.equal(result.cleanSearch, "");
});

test("extractGoogleDriveCallback ignores unrelated query strings", () => {
  const result = extractGoogleDriveCallback("?page=2");

  assert.equal(result.hasCallback, false);
  assert.equal(result.status, "");
  assert.equal(result.errorCode, "");
  assert.equal(result.cleanSearch, "?page=2");
});

test("getSafeGoogleDriveErrorMessage maps allowlisted errors and hides unknown raw values", () => {
  assert.equal(
    getSafeGoogleDriveErrorMessage("access_denied"),
    "Google Drive authorization was cancelled or denied."
  );
  assert.equal(
    getSafeGoogleDriveErrorMessage("GOOGLE_DRIVE_OAUTH_NOT_CONFIGURED"),
    "Google Drive integration is not configured on the server yet. Please contact the platform administrator."
  );

  const rawAttempt = "secret_token=abc123<script>alert(1)</script>";
  const message = getSafeGoogleDriveErrorMessage(rawAttempt);
  assert.equal(message, "Google Drive connection failed. Please try again.");
  assert.equal(message.includes("secret_token"), false);
  assert.equal(message.includes("<script>"), false);
});
