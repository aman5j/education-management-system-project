import api from "./api";
import { isValidGoogleAuthorizationUrl } from "../utils/googleDriveOAuthCallback";

export { isValidGoogleAuthorizationUrl };

export const getGoogleDriveStatus = async () => {
  const response = await api.get("/google-drive/status", {
    silent: true,
  });

  const data = response?.data?.data || {};

  return {
    connected: Boolean(data.connected),
    connection: data.connection || null,
  };
};

export const connectGoogleDrive = async () => {
  const response = await api.post(
    "/google-drive/connect",
    {},
    { silent: true }
  );

  const authorizationUrl = response?.data?.data?.authorizationUrl;

  if (!isValidGoogleAuthorizationUrl(authorizationUrl)) {
    throw new Error(
      "Received an invalid Google authorization URL from the server."
    );
  }

  return authorizationUrl;
};

export const disconnectGoogleDrive = async () => {
  const response = await api.delete("/google-drive/connection", {
    silent: true,
  });

  return response?.data || {
    success: true,
    message: "Google Drive has been disconnected from this institute.",
  };
};

const googleDriveService = {
  getGoogleDriveStatus,
  connectGoogleDrive,
  disconnectGoogleDrive,
  isValidGoogleAuthorizationUrl,
};

export default googleDriveService;
