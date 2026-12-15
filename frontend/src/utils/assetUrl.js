const env = import.meta.env || {};

export const resolveApiServerUrl = ({
  apiUrl = env.VITE_API_URL,
  apiBaseUrl = env.VITE_API_BASE_URL,
  isDev = Boolean(env.DEV),
} = {}) => {
  const rawBaseUrl = (
    apiUrl ||
    apiBaseUrl ||
    (isDev ? "http://localhost:5000/api" : "/api")
  ).replace(/\/+$/, "");

  return rawBaseUrl.replace(/\/api$/i, "");
};

export const API_SERVER_URL = resolveApiServerUrl();

export const resolveAssetUrl = (
  filePath,
  serverBaseUrl = API_SERVER_URL
) => {
  if (!filePath || typeof filePath !== "string") return "";

  const path = filePath.trim();
  if (!path) return "";

  if (/^(https?:\/\/|blob:|data:)/i.test(path)) {
    return path;
  }

  const normalizedBase = String(serverBaseUrl || "").replace(/\/+$/, "");
  const normalizedPath = path.replace(/^\/+/, "");

  // Handles both /uploads/... and /api/... paths.
  return normalizedBase
    ? `${normalizedBase}/${normalizedPath}`
    : `/${normalizedPath}`;
};

export const getAssetUrl = (filePath) =>
  resolveAssetUrl(filePath, API_SERVER_URL);
