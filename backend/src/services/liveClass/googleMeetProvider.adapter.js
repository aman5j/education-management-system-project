import {
  createMeetSpace,
  createMeetSpaceMember,
  deleteMeetSpaceMember,
  listMeetSpaceMembers,
} from "./googleMeetClient.service.js";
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

  async createSpaceMember(
    { accessToken, spaceName, email, role } = {},
    deps = {}
  ) {
    return createMeetSpaceMember(
      { accessToken, spaceName, email, role },
      deps
    );
  },

  async listSpaceMembers(
    { accessToken, spaceName, pageSize, pageToken } = {},
    deps = {}
  ) {
    return listMeetSpaceMembers(
      { accessToken, spaceName, pageSize, pageToken },
      deps
    );
  },

  async deleteSpaceMember(
    { accessToken, memberName } = {},
    deps = {}
  ) {
    return deleteMeetSpaceMember({ accessToken, memberName }, deps);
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

    if (!user || !["admin", "staff", "student"].includes(user.role)) {
      throw new LiveClassProviderError(
        "Authorized institute user context is required.",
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

    if (liveClass.googleMeet?.provisioningStatus !== "ready" || !spaceName) {
      throw new LiveClassProviderError(
        "Google Meet space is not provisioned yet. Provision or recover the meeting space before starting or joining.",
        {
          statusCode: 409,
          code: "GOOGLE_MEET_NOT_PROVISIONED",
        }
      );
    }

    let parsedUri = null;
    try {
      parsedUri = new URL(meetingUri);
    } catch {
      parsedUri = null;
    }

    if (
      !parsedUri ||
      parsedUri.protocol !== "https:" ||
      parsedUri.hostname.toLowerCase() !== "meet.google.com" ||
      parsedUri.pathname.length <= 1
    ) {
      throw new LiveClassProviderError(
        "Stored Google Meet URL is missing or invalid.",
        {
          statusCode: 409,
          code: "INVALID_GOOGLE_MEET_URI",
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
