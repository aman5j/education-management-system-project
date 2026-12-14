import api from "./api";

export const getGoogleMeetIntegrationStatus = () =>
  api.get("/integrations/google-meet/status", {
    silent: true,
  });

export const initiateGoogleMeetOAuth = () =>
  api.post(
    "/integrations/google-meet/oauth/initiate",
    {},
    {
      silent: true,
    }
  );

export const disconnectGoogleMeet = () =>
  api.post(
    "/integrations/google-meet/disconnect",
    {},
    {
      silent: true,
    }
  );
