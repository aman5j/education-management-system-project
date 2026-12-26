
import api from "./api";
import { getAuthSessionEpoch } from "./authSessionEpoch";
import {
  PUBLIC_BRANDING_CACHE_TTL_MS,
  buildScopeKey,
  cloneValue,
  createPublicBrandingCache,
} from "./publicBrandingCache";

const SETTINGS_CACHE_TTL_MS = 60 * 1000;
const settingsCache = new Map();
const inFlightSettings = new Map();

const getSettingsScopeKey = () =>
  buildScopeKey({
    origin:
      typeof window !== "undefined" ? window.location.origin : "default",
    authEpoch: getAuthSessionEpoch(),
  });

const publicBrandingCache = createPublicBrandingCache({
  ttlMs: PUBLIC_BRANDING_CACHE_TTL_MS,
  getScopeKey: getSettingsScopeKey,
});

const settingsChannel =
  typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("ems-institute-settings-cache")
    : null;

const clearSettingsCache = () => {
  settingsCache.clear();
  inFlightSettings.clear();
  publicBrandingCache.clear();
};

if (settingsChannel) {
  settingsChannel.onmessage = (event) => {
    if (event.data?.type === "invalidate") {
      clearSettingsCache();
    }
  };
}

if (typeof window !== "undefined") {
  window.addEventListener("ems:session-logout", clearSettingsCache);
  window.addEventListener("ems:session-expired", clearSettingsCache);
}

const cloneSettings = cloneValue;

const invalidateSettingsCache = () => {
  clearSettingsCache();
  settingsChannel?.postMessage({ type: "invalidate" });
};

const instituteSettingsService = {
  invalidateCache() {
    invalidateSettingsCache();
  },

  async getPublicBranding() {
    return publicBrandingCache.getOrFetch(async () => {
      const response = await api.get(
        "/institute-settings/public-branding",
        { silent: true }
      );

      return response.data?.data?.branding || { logoUrl: "" };
    });
  },

  async getSettings() {
    const key = getSettingsScopeKey();
    const cached = settingsCache.get(key);
    if (cached && Date.now() - cached.cachedAt <= SETTINGS_CACHE_TTL_MS) {
      return cloneSettings(cached.data);
    }

    if (inFlightSettings.has(key)) {
      return cloneSettings(await inFlightSettings.get(key));
    }

    const request = api
      .get("/institute-settings", {
        silent: true,
      })
      .then((response) => {
        const settings = response.data?.data?.settings;
        settingsCache.set(key, {
          cachedAt: Date.now(),
          data: cloneSettings(settings),
        });
        return settings;
      })
      .finally(() => {
        inFlightSettings.delete(key);
      });

    inFlightSettings.set(key, request);
    return cloneSettings(await request);
  },

  async updateSettings(payload) {
    const response = await api.put(
      "/institute-settings",
      payload,
      { silent: true }
    );
    invalidateSettingsCache();

    return response.data?.data?.settings;
  },

  async uploadLogo(file) {
    const formData = new FormData();
    formData.append("logo", file);

    const response = await api.post(
      "/institute-settings/logo",
      formData,
      {
        headers: {
          "Content-Type": undefined,
        },
        silent: true,
      }
    );
    invalidateSettingsCache();

    return response.data?.data?.settings;
  },

  async uploadAsset(assetType, file) {
    const allowedAssets = [
      "stamp",
      "controllerSignature",
      "ownerPhoto",
      "ownerSignature",
    ];

    if (!allowedAssets.includes(assetType)) {
      throw new Error("Unsupported image type.");
    }

    const formData = new FormData();
    formData.append("image", file);

    const response = await api.post(
      `/institute-settings/assets/${assetType}`,
      formData,
      {
        headers: {
          "Content-Type": undefined,
        },
        silent: true,
      }
    );
    invalidateSettingsCache();

    return response.data?.data?.settings;
  },
};

export default instituteSettingsService;
