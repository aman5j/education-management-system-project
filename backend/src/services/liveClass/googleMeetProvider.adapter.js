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

  async buildJoinSession({ liveClass, user, action = "join" } = {}) {
    if (!liveClass || liveClass.provider !== "google_meet") {
      throw new LiveClassProviderError(
        "Live class does not use the Google Meet provider.",
        {
          statusCode: 400,
          code: "INVALID_LIVE_CLASS_PROVIDER",
        }
      );
    }

    if (!user || !["admin", "staff"].includes(user.role)) {
      throw new LiveClassProviderError(
        "Authorized faculty or administrator context is required.",
        {
          statusCode: 403,
          code: "PROVIDER_JOIN_FORBIDDEN",
        }
      );
    }

    const spaceName =
      typeof liveClass.googleMeet?.spaceName === "string"
        ? liveClass.googleMeet.spaceName.trim()
        : "";
    const meetingUri =
      typeof liveClass.googleMeet?.meetingUri === "string"
        ? liveClass.googleMeet.meetingUri.trim()
        : "";

    if (
      liveClass.googleMeet?.provisioningStatus !== "ready" ||
      !spaceName ||
      !/^https:\/\/meet\.google\.com\//i.test(meetingUri)
    ) {
      throw new LiveClassProviderError(
        "Google Meet space is not provisioned yet. Provision or recover the meeting space before starting or joining.",
        {
          statusCode: 409,
          code: "GOOGLE_MEET_NOT_PROVISIONED",
        }
      );
    }

    return {
      provider: "google_meet",
      launchMode: "external_tab",
      meetingUri,
      accessType: liveClass.googleMeet?.accessType || "",
      action,
    };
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
