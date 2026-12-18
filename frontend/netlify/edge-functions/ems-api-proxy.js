const HOSTNAME_REGEX =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1"]);

const textEncoder = new TextEncoder();

export const normalizeEdgeHostname = (rawHost) => {
  if (typeof rawHost !== "string") return "";

  let candidate = rawHost.trim().toLowerCase();
  if (!candidate) return "";

  // Strip IPv6 brackets if present, otherwise remove optional :port.
  if (candidate.startsWith("[")) {
    const closeIdx = candidate.indexOf("]");
    if (closeIdx === -1) return "";
    candidate = candidate.slice(1, closeIdx);
  } else {
    const colonCount = (candidate.match(/:/g) || []).length;
    if (colonCount === 1) {
      candidate = candidate.split(":")[0];
    }
  }

  candidate = candidate.replace(/\.+$/, "");
  if (!candidate || candidate.length > 253) return "";

  if (LOCAL_HOSTNAMES.has(candidate) || HOSTNAME_REGEX.test(candidate)) {
    return candidate;
  }

  return "";
};

export const extractIncomingHostname = (request) => {
  const headerHost = normalizeEdgeHostname(
    String(request.headers.get("host") || "")
  );

  try {
    const urlHost = normalizeEdgeHostname(new URL(request.url).hostname);
    return urlHost || headerHost;
  } catch {
    return headerHost;
  }
};

export const isAllowedProxyPath = (pathname) =>
  typeof pathname === "string" &&
  (pathname === "/api" ||
    pathname.startsWith("/api/") ||
    pathname === "/uploads" ||
    pathname.startsWith("/uploads/"));

export const parseAllowedOriginUrl = (rawOrigin) => {
  if (!rawOrigin || typeof rawOrigin !== "string") return null;

  try {
    const parsed = new URL(rawOrigin.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
};

export const signEdgePayload = async (secret, payload) => {
  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signatureBuffer = await crypto.subtle.sign(
    "HMAC",
    key,
    textEncoder.encode(payload)
  );

  return Array.from(new Uint8Array(signatureBuffer))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
};

const jsonErrorResponse = (status, code, message) =>
  new Response(
    JSON.stringify({
      success: false,
      code,
      message,
    }),
    {
      status,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
      },
    }
  );

const buildUpstreamHeaders = (incomingHeaders) => {
  const headers = new Headers();

  for (const [key, value] of incomingHeaders.entries()) {
    const lower = key.toLowerCase();

    // Never trust or pass through client-supplied edge/proxy/hop-by-hop headers.
    if (
      lower.startsWith("x-ems-edge-") ||
      lower === "host" ||
      lower === "x-forwarded-host" ||
      lower === "forwarded" ||
      lower === "connection" ||
      lower === "keep-alive" ||
      lower === "transfer-encoding" ||
      lower === "upgrade"
    ) {
      continue;
    }

    headers.set(key, value);
  }

  return headers;
};

const buildProxiedResponseHeaders = (upstreamHeaders) => {
  const headers = new Headers();
  const hasContentEncoding = upstreamHeaders.has("content-encoding");

  for (const [key, value] of upstreamHeaders.entries()) {
    const lower = key.toLowerCase();

    if (
      lower === "connection" ||
      lower === "keep-alive" ||
      lower === "transfer-encoding" ||
      lower === "set-cookie"
    ) {
      continue;
    }

    // Fetch decodes compressed upstream payloads transparently; remove stale encoding/length headers.
    if (
      hasContentEncoding &&
      (lower === "content-encoding" || lower === "content-length")
    ) {
      continue;
    }

    headers.append(key, value);
  }

  if (typeof upstreamHeaders.getSetCookie === "function") {
    for (const cookie of upstreamHeaders.getSetCookie()) {
      headers.append("set-cookie", cookie);
    }
  } else {
    const rawSetCookie = upstreamHeaders.get("set-cookie");
    if (rawSetCookie) {
      headers.append("set-cookie", rawSetCookie);
    }
  }

  return headers;
};

const readEnvValue = (key, envOverride) => {
  if (envOverride && typeof envOverride[key] === "string") {
    return envOverride[key];
  }

  if (typeof globalThis.Netlify?.env?.get === "function") {
    return globalThis.Netlify.env.get(key) || "";
  }

  return "";
};

export const createEdgeProxyHandler = ({
  fetchImpl = fetch,
  nowImpl = Date.now,
  env = null,
} = {}) => {
  return async (request, context = {}) => {
    let incomingUrl;
    try {
      incomingUrl = new URL(request.url);
    } catch {
      return jsonErrorResponse(
        400,
        "INVALID_REQUEST_URL",
        "Invalid request URL."
      );
    }

    if (!isAllowedProxyPath(incomingUrl.pathname)) {
      return typeof context.next === "function"
        ? context.next()
        : jsonErrorResponse(
            404,
            "PROXY_PATH_NOT_ALLOWED",
            "Requested route is not proxied."
          );
    }

    const rawRenderOrigin = readEnvValue("RENDER_ORIGIN_URL", env);
    if (!rawRenderOrigin) {
      // Migration fallback: allow legacy netlify.toml [[redirects]] if edge proxy env is not yet enabled.
      if (
        readEnvValue("EDGE_PROXY_FAIL_CLOSED", env) !== "true" &&
        typeof context.next === "function"
      ) {
        return context.next();
      }

      return jsonErrorResponse(
        503,
        "EDGE_PROXY_NOT_CONFIGURED",
        "Edge API proxy origin is not configured."
      );
    }

    const renderOrigin = parseAllowedOriginUrl(rawRenderOrigin);
    if (!renderOrigin) {
      return jsonErrorResponse(
        500,
        "EDGE_PROXY_INVALID_ORIGIN",
        "Edge API proxy origin configuration is invalid."
      );
    }

    const signingSecret = readEnvValue("EDGE_PROXY_SIGNING_SECRET", env);
    if (!signingSecret || signingSecret.length < 16) {
      return jsonErrorResponse(
        500,
        "EDGE_PROXY_SECRET_MISSING",
        "Edge proxy signing configuration is incomplete."
      );
    }

    const normalizedHost = extractIncomingHostname(request);
    if (!normalizedHost) {
      return jsonErrorResponse(
        400,
        "INVALID_REQUEST_HOST",
        "Request hostname is missing or malformed."
      );
    }

    const timestamp = String(nowImpl());
    const signature = await signEdgePayload(
      signingSecret,
      `${timestamp}.${normalizedHost}`
    );

    const upstreamHeaders = buildUpstreamHeaders(request.headers);
    upstreamHeaders.set("x-ems-edge-host", normalizedHost);
    upstreamHeaders.set("x-ems-edge-ts", timestamp);
    upstreamHeaders.set("x-ems-edge-sig", signature);

    // Preserve documented Netlify runtime client IP when present, signed against tampering.
    const runtimeClientIp =
      typeof context?.ip === "string" ? context.ip.trim() : "";
    if (runtimeClientIp && runtimeClientIp.length <= 64) {
      const ipSignature = await signEdgePayload(
        signingSecret,
        `${timestamp}.${normalizedHost}.${runtimeClientIp}`
      );
      upstreamHeaders.set("x-ems-edge-client-ip", runtimeClientIp);
      upstreamHeaders.set("x-ems-edge-ip-sig", ipSignature);
    }

    const targetUrl = new URL(
      `${incomingUrl.pathname}${incomingUrl.search}`,
      renderOrigin
    );

    if (targetUrl.origin !== renderOrigin) {
      return jsonErrorResponse(
        400,
        "INVALID_PROXY_TARGET",
        "Proxy target origin mismatch."
      );
    }

    const method = String(request.method || "GET").toUpperCase();
    const hasBody = method !== "GET" && method !== "HEAD";

    const fetchOptions = {
      method,
      headers: upstreamHeaders,
      redirect: "manual",
    };

    if (hasBody && request.body !== null && request.body !== undefined) {
      fetchOptions.body = request.body;
      fetchOptions.duplex = "half";
    }

    try {
      const upstreamResponse = await fetchImpl(
        targetUrl.toString(),
        fetchOptions
      );

      const responseHeaders = buildProxiedResponseHeaders(
        upstreamResponse.headers
      );
      const nullBodyStatus =
        upstreamResponse.status === 204 ||
        upstreamResponse.status === 205 ||
        upstreamResponse.status === 304;

      return new Response(nullBodyStatus ? null : upstreamResponse.body, {
        status: upstreamResponse.status,
        statusText: upstreamResponse.statusText,
        headers: responseHeaders,
      });
    } catch {
      return jsonErrorResponse(
        502,
        "UPSTREAM_API_UNAVAILABLE",
        "The backend service is temporarily unavailable."
      );
    }
  };
};

export const config = {
  path: ["/api/*", "/uploads/*"],
};

export default createEdgeProxyHandler();
