import crypto from "node:crypto";

export class LiveClassProviderError extends Error {
  constructor(
    message,
    { statusCode = 500, code = "LIVE_CLASS_PROVIDER_ERROR" } = {}
  ) {
    super(message);
    this.name = "LiveClassProviderError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export const JITSI_PROVIDER_CAPABILITIES = Object.freeze({
  provider: "jitsi",
  roomMode: "private_authenticated",
  publicRoomsAllowed: false,
  requiresAuthenticatedSession: true,
  recordingSupported: false,
  replaySupported: false,
});

/**
 * Phase 1 Jitsi provider adapter boundary.
 *
 * Establishes private-room identifier generation and capability reporting
 * without implementing meeting creation, token signing, or join workflows.
 */
export const jitsiProviderAdapter = Object.freeze({
  providerName: "jitsi",

  generateRoomDescriptor({ instituteId, courseId, batchId } = {}) {
    if (!instituteId || !courseId || !batchId) {
      throw new LiveClassProviderError(
        "instituteId, courseId, and batchId are required to generate a Jitsi room descriptor.",
        {
          statusCode: 400,
          code: "INVALID_ROOM_DESCRIPTOR_INPUT",
        }
      );
    }

    const randomToken = crypto.randomBytes(16).toString("hex");

    return {
      provider: "jitsi",
      providerRoomId: `ems_lc_${randomToken}`,
      providerMetadata: {
        provider: "jitsi",
        roomMode: "private_authenticated",
        recordingEnabled: false,
        replayEnabled: false,
      },
    };
  },

  async buildJoinSession() {
    throw new LiveClassProviderError(
      "Jitsi meeting token generation and join sessions are not enabled in Phase 1.",
      {
        statusCode: 501,
        code: "PROVIDER_JOIN_NOT_IMPLEMENTED_IN_PHASE_1",
      }
    );
  },

  async verifyAttendanceWebhook() {
    throw new LiveClassProviderError(
      "Jitsi attendance webhook verification is not enabled in Phase 1.",
      {
        statusCode: 501,
        code: "PROVIDER_WEBHOOK_NOT_IMPLEMENTED_IN_PHASE_1",
      }
    );
  },

  getPublicCapabilities() {
    return { ...JITSI_PROVIDER_CAPABILITIES };
  },
});

export default jitsiProviderAdapter;
