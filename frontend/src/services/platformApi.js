import axios from "axios";

const API_URL = (
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV
    ? import.meta.env.VITE_API_BASE_URL ||
      "http://localhost:5000/api"
    : "/api")
).replace(/\/+$/, "");

const PLATFORM_URL = `${API_URL}/platform`;

let platformAccessToken = null;
let refreshPromise = null;
let platformExpiryHandled = false;

// Separate cross-tab communication for Platform accounts.
const platformAuthChannel =
  typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("ems-platform-auth")
    : null;

if (platformAuthChannel) {
  platformAuthChannel.onmessage = (event) => {
    if (event.data?.type === "logout") {
      clearPlatformAccessToken();

      window.dispatchEvent(
        new CustomEvent("ems:platform-session-logout")
      );
    }
  };
}

export const broadcastPlatformLogout = () => {
  platformAuthChannel?.postMessage({
    type: "logout",
  });
};

export const setPlatformAccessToken = (token) => {
  platformAccessToken = token || null;

  if (token) {
    platformExpiryHandled = false;
  }
};

export const getPlatformAccessToken = () => {
  return platformAccessToken;
};

export const clearPlatformAccessToken = () => {
  platformAccessToken = null;
};

const withPlatformRefreshLock = async (callback) => {
  if (
    typeof navigator !== "undefined" &&
    navigator.locks?.request
  ) {
    return navigator.locks.request(
      "ems-platform-refresh-session",
      {
        mode: "exclusive",
      },
      callback
    );
  }

  return callback();
};

const performPlatformRefresh = async () => {
  return withPlatformRefreshLock(async () => {
    const response = await axios.post(
      `${PLATFORM_URL}/auth/refresh`,
      {},
      {
        withCredentials: true,
        timeout: 15000,
      }
    );

    const data = response.data?.data;

    const token = data?.accessToken;
    const user = data?.user;

    if (!token || !user) {
      throw new Error(
        "Platform session refresh returned an incomplete response."
      );
    }

    setPlatformAccessToken(token);

    return {
      accessToken: token,
      user,
    };
  });
};

export const refreshPlatformSession = async () => {
  if (!refreshPromise) {
    refreshPromise = performPlatformRefresh().finally(() => {
      refreshPromise = null;
    });
  }

  return refreshPromise;
};

const dispatchPlatformSessionExpired = (message) => {
  if (platformExpiryHandled) {
    return;
  }

  platformExpiryHandled = true;

  window.dispatchEvent(
    new CustomEvent("ems:platform-session-expired", {
      detail: {
        message:
          message ||
          "Your Platform session has expired. Please sign in again.",
      },
    })
  );
};

const platformApi = axios.create({
  baseURL: PLATFORM_URL,
  withCredentials: true,
  timeout: 15000,
  headers: {
    "Content-Type": "application/json",
  },
});

platformApi.interceptors.request.use((config) => {
  if (platformAccessToken) {
    config.headers = config.headers || {};

    config.headers.Authorization =
      `Bearer ${platformAccessToken}`;
  }

  return config;
});

platformApi.interceptors.response.use(
  (response) => response,

  async (error) => {
    const originalRequest = error.config;

    const isPlatformAuthRequest =
      originalRequest?.url?.includes("/auth/login") ||
      originalRequest?.url?.includes("/auth/refresh") ||
      originalRequest?.url?.includes("/auth/logout");

    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._platformRetry &&
      !isPlatformAuthRequest
    ) {
      originalRequest._platformRetry = true;

      try {
        const {
          accessToken: newToken,
        } = await refreshPlatformSession();

        originalRequest.headers =
          originalRequest.headers || {};

        originalRequest.headers.Authorization =
          `Bearer ${newToken}`;

        return platformApi(originalRequest);
      } catch (refreshError) {
        const status = refreshError.response?.status;

        if (status === 401 || status === 403) {
          clearPlatformAccessToken();

          dispatchPlatformSessionExpired(
            refreshError.response?.data?.message
          );
        }

        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  }
);

export default platformApi;