import crypto from "node:crypto";

/**
 * Private S3-compatible object storage adapter for HLS manifests and segments.
 *
 * Compatible with AWS S3, Backblaze B2 (S3 API), Wasabi, or self-hosted MinIO.
 * Does NOT use Cloudflare, Cloudinary, or any extra npm dependency (pure node:crypto SigV4).
 *
 * Security invariants:
 * - Objects are ALWAYS private (no public-read ACLs, no public bucket URLs returned).
 * - Every object key is validated against `institutes/{instituteId}/lectures/{lectureId}/hls/...`.
 * - Credentials are read exclusively from backend environment variables.
 */

const STORAGE_TIMEOUT_MS = 30000;
const EMPTY_PAYLOAD_HASH =
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

export const createHlsError = (code, message, statusCode = 500) => {
  const err = new Error(message);
  err.name = "HlsError";
  err.code = code;
  err.statusCode = statusCode;
  return err;
};

export const getHlsStorageConfig = (env = process.env) => {
  const provider = String(env.HLS_STORAGE_PROVIDER || "").trim().toLowerCase();
  const endpoint = String(env.HLS_STORAGE_ENDPOINT || "").trim().replace(/\/+$/, "");
  const region = String(env.HLS_STORAGE_REGION || "us-east-1").trim();
  const bucket = String(env.HLS_STORAGE_BUCKET || "").trim();
  const accessKeyId = String(env.HLS_STORAGE_ACCESS_KEY_ID || "").trim();
  const secretAccessKey = String(env.HLS_STORAGE_SECRET_ACCESS_KEY || "").trim();
  const forcePathStyle = String(env.HLS_STORAGE_FORCE_PATH_STYLE || "true").trim().toLowerCase() !== "false";

  if (
    provider !== "s3_compatible" ||
    !endpoint ||
    !bucket ||
    !accessKeyId ||
    !secretAccessKey
  ) {
    return null;
  }

  let parsedEndpoint;
  try {
    parsedEndpoint = new URL(endpoint);
  } catch {
    return null;
  }

  if (
    (parsedEndpoint.protocol !== "https:" && parsedEndpoint.protocol !== "http:") ||
    parsedEndpoint.username ||
    parsedEndpoint.password
  ) {
    return null;
  }

  return {
    provider,
    endpoint: parsedEndpoint.origin,
    region,
    bucket,
    accessKeyId,
    secretAccessKey,
    forcePathStyle,
  };
};

export const isHlsStorageConfigured = (env = process.env) =>
  Boolean(getHlsStorageConfig(env));

export const buildHlsStoragePrefix = ({
  instituteId,
  lectureId,
  processingVersion = 1,
}) => {
  const ver = Math.max(Number.parseInt(processingVersion, 10) || 1, 1);
  return `institutes/${String(instituteId)}/lectures/${String(lectureId)}/hls/v${ver}`;
};

export const validateScopedObjectKey = (objectKey, { instituteId, lectureId } = {}) => {
  if (typeof objectKey !== "string" || !objectKey.trim()) {
    throw createHlsError("HLS_INVALID_OBJECT_KEY", "Object key is required.", 400);
  }

  const key = objectKey.trim();
  if (key.includes("..") || key.includes("\\") || key.startsWith("/") || /[\r\n\0]/.test(key)) {
    throw createHlsError("HLS_INVALID_OBJECT_KEY", "Object key contains disallowed characters.", 400);
  }

  if (instituteId && lectureId) {
    const requiredPrefix = `institutes/${String(instituteId)}/lectures/${String(lectureId)}/hls/`;
    if (!key.startsWith(requiredPrefix)) {
      throw createHlsError(
        "HLS_OBJECT_KEY_SCOPE_VIOLATION",
        "Object key does not belong to the authorized institute and lecture.",
        403
      );
    }
  }

  return key;
};

const sha256Hex = (data) =>
  crypto.createHash("sha256").update(data).digest("hex");

const hmac = (key, data) =>
  crypto.createHmac("sha256", key).update(data, "utf8").digest();

const encodeRfc3986 = (str) =>
  encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

const encodeS3Path = (key) =>
  key.split("/").map(encodeRfc3986).join("/");

const buildRequestUrl = (config, objectKey = "", query = {}) => {
  const base = new URL(config.endpoint);
  const encodedKey = objectKey ? `/${encodeS3Path(objectKey)}` : "";

  if (config.forcePathStyle) {
    base.pathname = `/${encodeRfc3986(config.bucket)}${encodedKey}`;
  } else {
    base.hostname = `${config.bucket}.${base.hostname}`;
    base.pathname = encodedKey || "/";
  }

  const sortedParams = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== null)
    .sort(([a], [b]) => a.localeCompare(b));
  base.search = sortedParams
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(String(v))}`)
    .join("&");

  return { url: base, sortedParams };
};

export const signS3Request = ({
  config,
  method,
  objectKey = "",
  query = {},
  bodyHash = EMPTY_PAYLOAD_HASH,
  extraHeaders = {},
  now = new Date(),
}) => {
  const { url, sortedParams } = buildRequestUrl(config, objectKey, query);
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);

  const canonicalHeadersMap = {
    host: url.host,
    "x-amz-content-sha256": bodyHash,
    "x-amz-date": amzDate,
  };

  for (const [k, v] of Object.entries(extraHeaders)) {
    canonicalHeadersMap[k.toLowerCase()] = String(v).trim();
  }

  const sortedHeaderKeys = Object.keys(canonicalHeadersMap).sort();
  const canonicalHeaders = sortedHeaderKeys
    .map((k) => `${k}:${canonicalHeadersMap[k]}\n`)
    .join("");
  const signedHeaders = sortedHeaderKeys.join(";");

  const canonicalQuery = sortedParams
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(String(v))}`)
    .join("&");

  const canonicalRequest = [
    method.toUpperCase(),
    url.pathname,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    bodyHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmac(`AWS4${config.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, config.region);
  const kService = hmac(kRegion, "s3");
  const kSigning = hmac(kService, "aws4_request");
  const signature = crypto
    .createHmac("sha256", kSigning)
    .update(stringToSign, "utf8")
    .digest("hex");

  const authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    url: url.toString(),
    headers: {
      ...extraHeaders,
      "x-amz-content-sha256": bodyHash,
      "x-amz-date": amzDate,
      Authorization: authorization,
    },
  };
};

const requireConfig = (env) => {
  const cfg = getHlsStorageConfig(env);
  if (!cfg) {
    throw createHlsError(
      "HLS_STORAGE_NOT_CONFIGURED",
      "Private HLS object storage is not configured on the backend.",
      503
    );
  }
  return cfg;
};

export const putPrivateObject = async ({
  objectKey,
  body,
  contentType = "application/octet-stream",
  instituteId,
  lectureId,
  env = process.env,
  fetchImpl = fetch,
}) => {
  const config = requireConfig(env);
  const safeKey = validateScopedObjectKey(objectKey, { instituteId, lectureId });
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(body);
  const bodyHash = sha256Hex(payload);

  const signed = signS3Request({
    config,
    method: "PUT",
    objectKey: safeKey,
    bodyHash,
    extraHeaders: {
      "Content-Type": contentType,
      "Content-Length": String(payload.length),
    },
  });

  const response = await fetchImpl(signed.url, {
    method: "PUT",
    headers: signed.headers,
    body: payload,
    signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw createHlsError(
      "HLS_STORAGE_UPLOAD_FAILED",
      "Unable to store HLS asset in private object storage.",
      502
    );
  }

  return { objectKey: safeKey, sizeBytes: payload.length };
};

export const getPrivateObject = async ({
  objectKey,
  instituteId,
  lectureId,
  signal = undefined,
  env = process.env,
  fetchImpl = fetch,
}) => {
  const config = requireConfig(env);
  const safeKey = validateScopedObjectKey(objectKey, { instituteId, lectureId });

  const signed = signS3Request({
    config,
    method: "GET",
    objectKey: safeKey,
  });

  const response = await fetchImpl(signed.url, {
    method: "GET",
    headers: signed.headers,
    signal,
  });

  if (response.status === 404) {
    throw createHlsError(
      "HLS_ASSET_NOT_FOUND",
      "Requested HLS asset was not found.",
      404
    );
  }

  if (!response.ok) {
    throw createHlsError(
      "HLS_STORAGE_READ_FAILED",
      "Unable to read HLS asset from private storage.",
      502
    );
  }

  return response;
};

export const listObjectsByPrefix = async ({
  prefix,
  instituteId,
  lectureId,
  maxKeys = 1000,
  env = process.env,
  fetchImpl = fetch,
}) => {
  const config = requireConfig(env);
  const safePrefix = validateScopedObjectKey(prefix, { instituteId, lectureId });

  const signed = signS3Request({
    config,
    method: "GET",
    query: {
      "list-type": "2",
      prefix: safePrefix,
      "max-keys": String(Math.min(Math.max(Number(maxKeys) || 1000, 1), 1000)),
    },
  });

  const response = await fetchImpl(signed.url, {
    method: "GET",
    headers: signed.headers,
    signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw createHlsError(
      "HLS_STORAGE_LIST_FAILED",
      "Unable to list HLS objects in private storage.",
      502
    );
  }

  const xml = await response.text();
  const keys = [];
  const keyRegex = /<Key>([^<]+)<\/Key>/g;
  let match;
  while ((match = keyRegex.exec(xml)) !== null) {
    keys.push(match[1]);
  }
  return keys;
};

export const deletePrivatePrefix = async ({
  prefix,
  instituteId,
  lectureId,
  env = process.env,
  fetchImpl = fetch,
}) => {
  const config = requireConfig(env);
  const keys = await listObjectsByPrefix({
    prefix,
    instituteId,
    lectureId,
    env,
    fetchImpl,
  });

  let deletedCount = 0;
  for (const key of keys) {
    const safeKey = validateScopedObjectKey(key, { instituteId, lectureId });
    const signed = signS3Request({
      config,
      method: "DELETE",
      objectKey: safeKey,
    });
    const res = await fetchImpl(signed.url, {
      method: "DELETE",
      headers: signed.headers,
      signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS),
    });
    if (res.ok || res.status === 204 || res.status === 404) {
      deletedCount += 1;
    }
  }

  return { deletedCount, attemptedCount: keys.length };
};
