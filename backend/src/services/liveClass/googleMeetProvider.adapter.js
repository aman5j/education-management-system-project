import { createMeetSpace } from "./googleMeetClient.service.js";
import { LiveClassProviderError } from "./jitsiProvider.adapter.js";

export const GOOGLE_MEET_PROVIDER_CAPABILITIES = Object.freeze({
  provider: "google_meet",
  roomMode: "external_google_meet",
  requiresInstituteOAuth: true,
  supportsAsyncProvisioning: true,
  publicRoomsAllowed: false,
  requiresAuthenticatedSession: true,
  recordingSupported: false,
  replaySupported: false,
});

export const googleMeetProviderAdapter = Object.freeze({
  providerName: "google_meet",

  generateRoomDescriptor({ instituteId, courseId, batchId } = {}) {
    if (!instituteId || !courseId || !batchId) {
      throw new LiveClassProviderError(
        "instituteId, courseId, and batchId are required for a Google Meet descriptor.",
        {
          statusCode: 400,
          code: "INVALID_ROOM_DESCRIPTOR_INPUT",
        }
      );
    }

    // Google Meet spaces are provisioned asynchronously when scheduled.
    return {
      provider: "google_meet",
      providerRoomId: null,
      providerMetadata: {
        provider: "google_meet",
        roomMode: "external_google_meet",
        recordingEnabled: false,
        replayEnabled: false,
      },
      googleMeet: {
        provisioningStatus: "not_started",
      },
    };
  },

  async provisionSpace(
    { accessToken, accessType } = {},
    deps = {}
  ) {
    return createMeetSpace({ accessToken, accessType }, deps);
  },

  async buildJoinSession() {
    throw new LiveClassProviderError(
      "Google Meet join sessions are not enabled in Phase 4C.",
      {
        statusCode: 501,
        code: "PROVIDER_JOIN_NOT_IMPLEMENTED_IN_PHASE_4C",
      }
    );
  },

  async verifyAttendanceWebhook() {
    throw new LiveClassProviderError(
      "Google Meet attendance verification is not enabled in Phase 4C.",
      {
        statusCode: 501,
        code: "PROVIDER_ATTENDANCE_NOT_IMPLEMENTED_IN_PHASE_4C",
      }
    );
  },

  getPublicCapabilities() {
    return { ...GOOGLE_MEET_PROVIDER_CAPABILITIES };
  },
});

export default googleMeetProviderAdapter;
