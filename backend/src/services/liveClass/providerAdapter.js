import jitsiProviderAdapter, {
  LiveClassProviderError,
} from "./jitsiProvider.adapter.js";

const REQUIRED_ADAPTER_METHODS = Object.freeze([
  "generateRoomDescriptor",
  "buildJoinSession",
  "verifyAttendanceWebhook",
  "getPublicCapabilities",
]);

export const assertValidLiveClassProviderAdapter = (adapter) => {
  if (!adapter || typeof adapter !== "object") {
    throw new LiveClassProviderError(
      "Live class provider adapter must be an object.",
      {
        statusCode: 500,
        code: "INVALID_PROVIDER_ADAPTER",
      }
    );
  }

  if (
    typeof adapter.providerName !== "string" ||
    !adapter.providerName.trim()
  ) {
    throw new LiveClassProviderError(
      "Live class provider adapter must define a non-empty providerName.",
      {
        statusCode: 500,
        code: "INVALID_PROVIDER_ADAPTER",
      }
    );
  }

  for (const methodName of REQUIRED_ADAPTER_METHODS) {
    if (typeof adapter[methodName] !== "function") {
      throw new LiveClassProviderError(
        `Live class provider adapter "${adapter.providerName}" is missing method "${methodName}".`,
        {
          statusCode: 500,
          code: "INVALID_PROVIDER_ADAPTER",
        }
      );
    }
  }

  return adapter;
};

const providerRegistry = new Map();

export const registerLiveClassProvider = (adapter) => {
  const validated = assertValidLiveClassProviderAdapter(adapter);
  const key = validated.providerName.trim().toLowerCase();
  providerRegistry.set(key, validated);
  return validated;
};

// Default Phase 1 provider registration.
registerLiveClassProvider(jitsiProviderAdapter);

export const getLiveClassProviderAdapter = (providerName = "jitsi") => {
  const normalized = String(providerName || "").trim().toLowerCase();
  const adapter = providerRegistry.get(normalized);

  if (!adapter) {
    throw new LiveClassProviderError(
      `Unsupported live class provider: "${providerName}".`,
      {
        statusCode: 400,
        code: "UNSUPPORTED_LIVE_CLASS_PROVIDER",
      }
    );
  }

  return adapter;
};

export const listRegisteredLiveClassProviders = () =>
  Array.from(providerRegistry.keys());

export { LiveClassProviderError };
