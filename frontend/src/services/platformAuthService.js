
import platformApi, {
  setPlatformAccessToken,
  clearPlatformAccessToken,
} from "./platformApi";

// Share one initial refresh request across concurrent callers.
let platformInitialRefreshPromise = null;

export const platformAuthService = {
  async login(credentials) {
    const response = await platformApi.post(
      "/auth/login",
      credentials
    );

    const token = response.data?.data?.accessToken;

    if (!token) {
      throw new Error(
        "Platform login did not return an access token."
      );
    }

    setPlatformAccessToken(token);

    return response.data.data.user;
  },

  async refresh() {
    if (!platformInitialRefreshPromise) {
      platformInitialRefreshPromise = platformApi
        .post("/auth/refresh", {})
        .then((response) => {
          const token =
            response.data?.data?.accessToken;

          const user = response.data?.data?.user;

          if (!token || !user) {
            throw new Error(
              "Unable to restore the platform session."
            );
          }

          setPlatformAccessToken(token);

          return user;
        })
        .finally(() => {
          platformInitialRefreshPromise = null;
        });
    }

    return platformInitialRefreshPromise;
  },

  async getMe() {
    const response = await platformApi.get("/auth/me");

    return response.data.data.user;
  },

  async logout() {
    try {
      await platformApi.post("/auth/logout");
    } finally {
      clearPlatformAccessToken();
    }
  },

  async getDashboard() {
    const response = await platformApi.get("/dashboard");

    return response.data.data;
  },
};

export default platformAuthService;
