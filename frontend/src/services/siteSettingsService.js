
import api from "./api";

const siteSettingsService = {
  async getPublicSettings() {
    const response = await api.get(
        "/website-site-settings/public",
        { silent: true }
    );

    return response.data?.data?.siteSettings || {
        siteTitle: "",
        siteDescription: "",
        faviconUrl: "",
    };
  },

  async getSettings() {
    const response = await api.get(
      "/website-site-settings/",
      { silent: true }
    );

    return response.data?.data?.settings || {
      siteTitle: "",
      siteDescription: "",
      faviconUrl: "",
    };
  },

  async updateSettings(payload) {
    const response = await api.put(
      "/website-site-settings/",
      payload,
      { silent: true }
    );

    return response.data?.data?.settings || payload;
  },

  async uploadFavicon(file) {
    const formData = new FormData();
    formData.append("favicon", file);

    const response = await api.post(
      "/website-site-settings/favicon",
      formData,
      {
        headers: {
          "Content-Type": undefined,
        },
        silent: true,
      }
    );

    return response.data?.data?.settings || {
      faviconUrl: response.data?.data?.faviconUrl || "",
    };
  },
};

export default siteSettingsService;
