
import platformApi, {
  setPlatformAccessToken,
  clearPlatformAccessToken,
  refreshPlatformSession,
} from "./platformApi";

export const platformAuthService = {
  async login(credentials) {
    const response = await platformApi.post(
      "/auth/login",
      credentials
    );

    const token = response.data?.data?.accessToken;
    const user = response.data?.data?.user;

    if (!token || !user) {
      throw new Error(
        "Platform login did not return a complete session."
      );
    }

    setPlatformAccessToken(token);

    return user;
  },

  async refresh() {
    const { user } = await refreshPlatformSession();

    return user;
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
