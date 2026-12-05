
import axios from "axios";

import notification, {
  getApiErrorMessage,
} from "../utils/notification";

const API_URL = (
  import.meta.env.VITE_API_URL ||
  import.meta.env.VITE_API_BASE_URL ||
  "http://localhost:5000/api"
).replace(/\/+$/, "");

const api = axios.create({
  baseURL: API_URL,
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
});

let accessToken = null;
let refreshPromise = null;
let authExpiryHandled = false;

export const setAccessToken = (token) => {
  accessToken = token || null;

  if (token) {
    authExpiryHandled = false;
  }
};

export const clearAccessToken = () => {
  accessToken = null;
};

const isAuthEndpoint = (url = "") => {
  return [
    "/auth/login",
    "/auth/refresh",
    "/auth/logout",
  ].some((endpoint) => url.includes(endpoint));
};

// Single refresh request shared by concurrent API requests.
const refreshAccessToken = async () => {
  if (!refreshPromise) {
    refreshPromise = axios
      .post(
        `${API_URL}/auth/refresh`,
        {},
        {
          withCredentials: true,
          headers: {
            "Content-Type": "application/json",
          },
        }
      )
      .then((response) => {
        const token = response.data?.data?.accessToken;

        if (!token) {
          throw new Error(
            "Refresh did not return an access token."
          );
        }

        setAccessToken(token);

        return token;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }

  return refreshPromise;
};

api.interceptors.request.use(
  (config) => {
    if (accessToken) {
      config.headers = config.headers || {};
      config.headers.Authorization =
        `Bearer ${accessToken}`;
    }

    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  (response) => response,

  async (error) => {
    const config = error.config || {};
    const responseData = error.response?.data;

    const isAccessTokenExpired =
      error.response?.status === 401 &&
      responseData?.code === "ACCESS_TOKEN_EXPIRED";

    // Do not recursively refresh login, refresh or logout requests.
    if (
      isAccessTokenExpired &&
      config &&
      !config._retry &&
      !isAuthEndpoint(config.url)
    ) {
      config._retry = true;

      try {
        const newToken = await refreshAccessToken();

        config.headers = config.headers || {};
        config.headers.Authorization =
          `Bearer ${newToken}`;

        // Retry the original request with the new access token.
        return api(config);
      } catch (refreshError) {
        clearAccessToken();

        if (!authExpiryHandled) {
          authExpiryHandled = true;

          window.dispatchEvent(
            new CustomEvent("ems:session-expired", {
              detail: {
                message:
                  "Your session has expired. Please sign in again.",
              },
            })
          );
        }

        return Promise.reject(refreshError);
      }
    }

    const shouldShowGlobalError =
      !config.silent &&
      !isAuthEndpoint(config.url) &&
      !isAccessTokenExpired &&
      error.code !== "ERR_CANCELED" &&
      !axios.isCancel(error);

    if (shouldShowGlobalError) {
      notification.error(
        getApiErrorMessage(error),
        {
          duration: 5000,
          id: `api-error-${config.url || "request"}-${error.response?.status || error.code || "network"}`,
        }
      );
    }

    return Promise.reject(error);
  }
);

export default api;
