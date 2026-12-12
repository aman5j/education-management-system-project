
import api from "./api";
import { getAuthSessionEpoch } from "./authSessionEpoch";

const BASE_URL = "/document-designs";
const CACHE_TTL_MS = 60 * 1000;

const cacheStore = new Map();
const inFlightRequests = new Map();

const cacheChannel =
  typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("ems-document-design-cache")
    : null;

const clearLocalCache = () => {
  cacheStore.clear();
  inFlightRequests.clear();
};

if (cacheChannel) {
  cacheChannel.onmessage = (event) => {
    if (event.data?.type === "invalidate") {
      clearLocalCache();
    }
  };
}

if (typeof window !== "undefined") {
  window.addEventListener("ems:session-logout", clearLocalCache);
  window.addEventListener("ems:session-expired", clearLocalCache);
}

const cloneValue = (value) => {
  if (value === null || typeof value !== "object") return value;
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value));
};

const getSessionScopeKey = () => {
  const origin =
    typeof window !== "undefined" ? window.location.origin : "default";
  return `${origin}:epoch-${getAuthSessionEpoch()}`;
};

const buildParamsKey = (params = {}) => {
  const keys = Object.keys(params || {})
    .filter((key) => params[key] !== undefined && params[key] !== "")
    .sort();
  return keys.map((key) => `${key}=${String(params[key])}`).join("&");
};

const readCached = (key) => {
  const entry = cacheStore.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > CACHE_TTL_MS) {
    cacheStore.delete(key);
    return null;
  }
  return cloneValue(entry.data);
};

const writeCached = (key, data) => {
  cacheStore.set(key, {
    cachedAt: Date.now(),
    data: cloneValue(data),
  });
};

const invalidateDesignCache = () => {
  clearLocalCache();
  cacheChannel?.postMessage({ type: "invalidate" });
};

const documentDesignService = {
  invalidateCache() {
    invalidateDesignCache();
  },

  async getDesigns(params = {}) {
    const scope = getSessionScopeKey();
    const cacheKey = `${scope}:list:${buildParamsKey(params)}`;
    const cached = readCached(cacheKey);
    if (cached) return cached;

    if (inFlightRequests.has(cacheKey)) {
      return cloneValue(await inFlightRequests.get(cacheKey));
    }

    const request = api
      .get(BASE_URL, { params })
      .then((response) => {
        writeCached(cacheKey, response.data);
        return response.data;
      })
      .finally(() => {
        inFlightRequests.delete(cacheKey);
      });

    inFlightRequests.set(cacheKey, request);
    return cloneValue(await request);
  },

  async getDesign(id) {
    const scope = getSessionScopeKey();
    const cacheKey = `${scope}:detail:${String(id || "").trim()}`;
    const cached = readCached(cacheKey);
    if (cached) return cached;

    if (inFlightRequests.has(cacheKey)) {
      return cloneValue(await inFlightRequests.get(cacheKey));
    }

    const request = api
      .get(`${BASE_URL}/${id}`)
      .then((response) => {
        writeCached(cacheKey, response.data);
        return response.data;
      })
      .finally(() => {
        inFlightRequests.delete(cacheKey);
      });

    inFlightRequests.set(cacheKey, request);
    return cloneValue(await request);
  },

  async createDesign(payload) {
    const response = await api.post(BASE_URL, payload);
    invalidateDesignCache();
    return response.data;
  },

  async updateDesign(id, payload) {
    const response = await api.put(`${BASE_URL}/${id}`, payload);
    invalidateDesignCache();
    return response.data;
  },

  async duplicateDesign(id) {
    const response = await api.post(`${BASE_URL}/${id}/duplicate`);
    invalidateDesignCache();
    return response.data;
  },

  async updateStatus(id, status) {
    const response = await api.patch(`${BASE_URL}/${id}/status`, {
      status,
    });
    invalidateDesignCache();
    return response.data;
  },

  async setDefault(id) {
    const response = await api.patch(`${BASE_URL}/${id}/default`);
    invalidateDesignCache();
    return response.data;
  },

  async deleteDesign(id) {
    const response = await api.delete(`${BASE_URL}/${id}`);
    invalidateDesignCache();
    return response.data;
  },
};

export default documentDesignService;
