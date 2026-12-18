import crypto from "crypto";
import net from "node:net";

import { isLocalHostname, normalizeHostname } from "./instituteDomain.js";

const DEFAULT_REPLAY_WINDOW_SECONDS = 60;
const MIN_REPLAY_WINDOW_SECONDS = 5;
const MAX_REPLAY_WINDOW_SECONDS = 300;
const HEX_SHA256_REGEX = /^[0-9a-f]{64}$/i;
const DIGITS_REGEX = /^\d+$/;

const verificationCache = new WeakMap();

export const isEdgeProxyStrict = () =>
  String(process.env.EDGE_PROXY_STRICT || "")
    .trim()
    .toLowerCase() === "true";

export const isLegacySharedHostEnabled = () =>
  String(process.env.LEGACY_SHARED_HOST_ENABLED ?? "true")
    .trim()
    .toLowerCase() !== "false";

export const getEdgeProxySigningSecret = () =>
  String(process.env.EDGE_PROXY_SIGNING_SECRET || "").trim();

export const getEdgeProxyReplayWindowMs = () => {
  const raw = process.env.EDGE_PROXY_REPLAY_WINDOW_SECONDS;
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return DEFAULT_REPLAY_WINDOW_SECONDS * 1000;
  }

  const parsed = Number(raw);
  if (
    !Number.isFinite(parsed) ||
    parsed < MIN_REPLAY_WINDOW_SECONDS ||
    parsed > MAX_REPLAY_WINDOW_SECONDS
  ) {
    return DEFAULT_REPLAY_WINDOW_SECONDS * 1000;
  }

  return parsed * 1000;
};

export const normalizeEdgeTargetHostname = (rawHost) => {
  if (typeof rawHost !== "string") return "";

  let cleaned = rawHost.trim().toLowerCase();
  if (!cleaned) return "";

  if (cleaned.startsWith("[")) {
    const closingIdx = cleaned.indexOf("]");
    if (closingIdx === -1) return "";
    cleaned = cleaned.slice(1, closingIdx);
  } else {
    const colonCount = (cleaned.match(/:/g) || []).length;
    if (colonCount === 1) {
      cleaned = cleaned.split(":")[0];
    }
  }

  cleaned = cleaned.replace(/\.+$/, "");
  if (!cleaned) return "";

  if (isLocalHostname(cleaned)) {
    return cleaned;
  }

  return normalizeHostname(cleaned) || "";
};

export const computeEdgeHmacHex = (secret, payload) =>
  crypto.createHmac("sha256", secret).update(payload).digest("hex");

export const safeHexTimingEqual = (leftHex, rightHex) => {
  if (
    typeof leftHex !== "string" ||
    typeof rightHex !== "string" ||
    !HEX_SHA256_REGEX.test(leftHex) ||
    !HEX_SHA256_REGEX.test(rightHex)
  ) {
    return false;
  }

  const leftBuf = Buffer.from(leftHex.toLowerCase(), "hex");
  const rightBuf = Buffer.from(rightHex.toLowerCase(), "hex");

  return (
    leftBuf.length === rightBuf.length &&
    crypto.timingSafeEqual(leftBuf, rightBuf)
  );
};

const readHeader = (req, name) => {
  if (typeof req?.get === "function") {
    return req.get(name);
  }

  const headers = req?.headers || {};
  return headers[name] ?? headers[name.toLowerCase()];
};

const hasAnyEdgeProxyHeader = (req) => {
  const keys = Object.keys(req?.headers || {});
  return keys.some((key) => key.toLowerCase().startsWith("x-ems-edge-"));
};

const buildFailure = ({
  present,
  strict,
  code,
  message,
}) => ({
  present,
  verified: false,
  strict,
  hostname: "",
  clientIp: "",
  code,
  message,
});

export const verifyEdgeProxyHeaders = (req, options = undefined) => {
  const hasExplicitNow =
    options && Object.prototype.hasOwnProperty.call(options, "nowMs");
  const nowMs = hasExplicitNow ? options.nowMs : Date.now();

  if (
    !hasExplicitNow &&
    req &&
    typeof req === "object" &&
    verificationCache.has(req)
  ) {
    return verificationCache.get(req);
  }

  const strict = isEdgeProxyStrict();
  const present = hasAnyEdgeProxyHeader(req);

  const cacheAndReturn = (result) => {
    if (!hasExplicitNow && req && typeof req === "object") {
      verificationCache.set(req, result);
    }
    return result;
  };

  if (!present) {
    return cacheAndReturn(
      buildFailure({
        present: false,
        strict,
        code: strict ? "EDGE_PROXY_SIGNATURE_REQUIRED" : null,
        message: strict
          ? "Signed edge proxy headers are required."
          : "",
      })
    );
  }

  const secret = getEdgeProxySigningSecret();
  if (!secret || secret.length < 16) {
    return cacheAndReturn(
      buildFailure({
        present: true,
        strict,
        code: "EDGE_PROXY_SECRET_NOT_CONFIGURED",
        message: "Edge proxy verification secret is not configured.",
      })
    );
  }

  const rawHost = String(readHeader(req, "x-ems-edge-host") || "").trim();
  const rawTs = String(readHeader(req, "x-ems-edge-ts") || "").trim();
  const rawSig = String(readHeader(req, "x-ems-edge-sig") || "").trim();

  if (!rawHost || !rawTs || !rawSig) {
    return cacheAndReturn(
      buildFailure({
        present: true,
        strict,
        code: "EDGE_PROXY_SIGNATURE_MISSING",
        message: "Required edge proxy signature headers are missing.",
      })
    );
  }

  if (!DIGITS_REGEX.test(rawTs)) {
    return cacheAndReturn(
      buildFailure({
        present: true,
        strict,
        code: "EDGE_PROXY_TIMESTAMP_INVALID",
        message: "Edge proxy timestamp header is malformed.",
      })
    );
  }

  const tsMs = Number(rawTs);
  if (!Number.isSafeInteger(tsMs) || tsMs <= 0) {
    return cacheAndReturn(
      buildFailure({
        present: true,
        strict,
        code: "EDGE_PROXY_TIMESTAMP_INVALID",
        message: "Edge proxy timestamp header is invalid.",
      })
    );
  }

  const replayWindowMs = getEdgeProxyReplayWindowMs();
  if (Math.abs(nowMs - tsMs) > replayWindowMs) {
    return cacheAndReturn(
      buildFailure({
        present: true,
        strict,
        code: "EDGE_PROXY_SIGNATURE_EXPIRED",
        message: "Edge proxy request signature has expired.",
      })
    );
  }

  const normalizedHost = normalizeEdgeTargetHostname(rawHost);
  if (!normalizedHost) {
    return cacheAndReturn(
      buildFailure({
        present: true,
        strict,
        code: "EDGE_PROXY_MALFORMED_HOST",
        message: "Edge proxy hostname header is invalid.",
      })
    );
  }

  const expectedSig = computeEdgeHmacHex(secret, `${rawTs}.${normalizedHost}`);
  if (!safeHexTimingEqual(rawSig, expectedSig)) {
    return cacheAndReturn(
      buildFailure({
        present: true,
        strict,
        code: "EDGE_PROXY_SIGNATURE_INVALID",
        message: "Edge proxy request signature verification failed.",
      })
    );
  }

  // Only trust client IP if supplied alongside a matching HMAC over ts.host.ip.
  let verifiedClientIp = "";
  const rawClientIp = String(
    readHeader(req, "x-ems-edge-client-ip") || ""
  ).trim();
  const rawIpSig = String(readHeader(req, "x-ems-edge-ip-sig") || "").trim();

  if (rawClientIp && rawIpSig && net.isIP(rawClientIp) > 0) {
    const expectedIpSig = computeEdgeHmacHex(
      secret,
      `${rawTs}.${normalizedHost}.${rawClientIp}`
    );
    if (safeHexTimingEqual(rawIpSig, expectedIpSig)) {
      verifiedClientIp = rawClientIp;
    }
  }

  return cacheAndReturn({
    present: true,
    verified: true,
    strict,
    hostname: normalizedHost,
    clientIp: verifiedClientIp,
    code: null,
    message: "",
  });
};

export const getTrustedClientIp = (req) => {
  const edge = verifyEdgeProxyHeaders(req);
  if (edge.verified && edge.clientIp) {
    return edge.clientIp;
  }

  return req?.ip || req?.socket?.remoteAddress || "unknown";
};
