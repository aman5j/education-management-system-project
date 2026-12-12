import axios from "axios";

import { bumpAuthSessionEpoch } from "./authSessionEpoch";
import notification, {
  getApiErrorMessage,
} from "../utils/notification";

// Local development uses the local backend.
// Production uses the same-origin Netlify proxy.
const API_URL = (
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV
    ? import.meta.env.VITE_API_BASE_URL ||
      "http://localhost:5000/api"
    : "/api")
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

// Cross-tab communication.
const instituteAuthChannel =
  typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("ems-institute-auth")
    : null;

if (instituteAuthChannel) {
  instituteAuthChannel.onmessage = (event) => {
    if (event.data?.type === "logout") {
      clearAccessToken();

      window.dispatchEvent(
        new CustomEvent("ems:session-logout")
      );
    }
  };
}

export const broadcastInstituteLogout = () => {
  instituteAuthChannel?.postMessage({
    type: "logout",
  });
};

export const setAccessToken = (token) => {
  const nextToken = token || null;
  if (accessToken !== nextToken) {
    bumpAuthSessionEpoch();
  }
  accessToken = nextToken;

  if (token) {
    authExpiryHandled = false;
  }
};

export const getAccessToken = () => accessToken;

export const clearAccessToken = () => {
  if (accessToken !== null) {
    bumpAuthSessionEpoch();
  }
  accessToken = null;
};

const isAuthEndpoint = (url = "") => {
  return [
    "/auth/login",
    "/auth/refresh",
    "/auth/logout",
  ].some((endpoint) => url.includes(endpoint));
};

// Serialize refresh requests across browser tabs.
const withInstituteRefreshLock = async (callback) => {
  if (
    typeof navigator !== "undefined" &&
    navigator.locks?.request
  ) {
    return navigator.locks.request(
      "ems-institute-refresh-session",
      {
        mode: "exclusive",
      },
      callback
    );
  }

  return callback();
};

const performInstituteRefresh = async () => {
  return withInstituteRefreshLock(async () => {
    const response = await axios.post(
      `${API_URL}/auth/refresh`,
      {},
      {
        withCredentials: true,
        headers: {
          "Content-Type": "application/json",
        },
      }
    );

    const data = response.data?.data;

    const token = data?.accessToken;
    const user = data?.user;

    if (!token || !user) {
      throw new Error(
        "Session refresh returned an incomplete response."
      );
    }

    setAccessToken(token);

    return {
      accessToken: token,
      user,
    };
  });
};

// Single refresh request per tab.
export const refreshInstituteSession = async () => {
  if (!refreshPromise) {
    refreshPromise = performInstituteRefresh().finally(() => {
      refreshPromise = null;
    });
  }

  return refreshPromise;
};

const dispatchSessionExpired = (message) => {
  if (authExpiryHandled) {
    return;
  }

  authExpiryHandled = true;

  window.dispatchEvent(
    new CustomEvent("ems:session-expired", {
      detail: {
        message:
          message ||
          "Your session has expired. Please sign in again.",
      },
    })
  );
};

// api.interceptors.request.use(

//   (config) => {
//     if (accessToken) {
//       config.headers = config.headers || {};

//       config.headers.Authorization =
//         `Bearer ${accessToken}`;
//     }

//     return config;
//   },
//   (error) => Promise.reject(error)
// );



api.interceptors.request.use(
  (config) => {
    // Axios turns FormData into JSON when Content-Type is application/json.
    // Remove it so the browser sends real multipart/form-data.
    if (
      typeof FormData !== "undefined" &&
      config.data instanceof FormData
    ) {
      if (typeof config.headers?.delete === "function") {
        config.headers.delete("Content-Type");
      } else if (config.headers) {
        delete config.headers["Content-Type"];
      }
    }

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

    // Refresh only when the backend explicitly identifies
    // an expired access token.
    if (
      isAccessTokenExpired &&
      config &&
      !config._retry &&
      !isAuthEndpoint(config.url)
    ) {
      config._retry = true;

      try {
        const { accessToken: newToken } =
          await refreshInstituteSession();

        config.headers = config.headers || {};

        config.headers.Authorization =
          `Bearer ${newToken}`;

        return api(config);
      } catch (refreshError) {
        const status = refreshError.response?.status;

        // Do not log out on network errors or server errors.
        if (status === 401 || status === 403) {
          clearAccessToken();

          dispatchSessionExpired(
            refreshError.response?.data?.message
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
          id: `api-error-${config.url || "request"}-${
            error.response?.status ||
            error.code ||
            "network"
          }`,
        }
      );
    }

    return Promise.reject(error);
  }
);

export default api;