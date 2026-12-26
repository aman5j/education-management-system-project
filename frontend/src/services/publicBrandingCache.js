export const PUBLIC_BRANDING_CACHE_TTL_MS = 60 * 1000;

export const cloneValue = (value) => {
  if (value === null || typeof value !== "object") return value;
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value));
};

export const buildScopeKey = ({ origin, authEpoch } = {}) => {
  const normalizedOrigin = String(origin || "default").trim().toLowerCase();
  const normalizedEpoch = Number.isFinite(Number(authEpoch))
    ? Number(authEpoch)
    : 0;
  return `${normalizedOrigin}:epoch-${normalizedEpoch}`;
};

export const createPublicBrandingCache = ({
  ttlMs = PUBLIC_BRANDING_CACHE_TTL_MS,
  now = () => Date.now(),
  getScopeKey = () =>
    buildScopeKey({
      origin:
        typeof window !== "undefined" ? window.location.origin : "default",
      authEpoch: 0,
    }),
} = {}) => {
  const cache = new Map();
  const inFlight = new Map();
  let generation = 0;

  const clear = () => {
    generation += 1;
    cache.clear();
    inFlight.clear();
  };

  const getOrFetch = async (fetcher) => {
    const key = getScopeKey();
    const cached = cache.get(key);

    if (cached && now() - cached.cachedAt <= ttlMs) {
      return cloneValue(cached.data);
    }

    if (inFlight.has(key)) {
      return cloneValue(await inFlight.get(key));
    }

    const requestGeneration = generation;
    const request = new Promise((resolve, reject) => {
      try {
        Promise.resolve(fetcher()).then(resolve, reject);
      } catch (error) {
        reject(error);
      }
    })
      .then((data) => {
        if (requestGeneration === generation) {
          cache.set(key, {
            cachedAt: now(),
            data: cloneValue(data),
          });
        }
        return data;
      })
      .finally(() => {
        if (inFlight.get(key) === request) {
          inFlight.delete(key);
        }
      });

    inFlight.set(key, request);
    return cloneValue(await request);
  };

  return {
    getOrFetch,
    clear,
    size: () => cache.size,
    inFlightSize: () => inFlight.size,
  };
};
