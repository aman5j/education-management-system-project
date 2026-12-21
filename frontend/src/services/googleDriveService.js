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

export const getGoogleDriveFolderStatus = async () => {
  const response = await api.get("/google-drive/folders/status", {
    silent: true,
  });

  return response?.data?.data || {
    connected: false,
    connectionStatus: "disconnected",
    driveRootFolderId: "",
    lectureLibraryFolderId: "",
    folderProvisioningStatus: "not_started",
  };
};

export const ensureGoogleDriveFolders = async () => {
  const response = await api.post(
    "/google-drive/folders/ensure",
    {},
    { silent: true }
  );

  return response?.data?.data || null;
};

export const listGoogleDriveFiles = async ({
  pageSize = 25,
  pageToken = "",
} = {}) => {
  const params = { pageSize };
  if (pageToken) {
    params.pageToken = pageToken;
  }

  const response = await api.get("/google-drive/files", {
    params,
    silent: true,
  });

  const data = response?.data?.data || {};

  return {
    folderId: data.folderId || "",
    files: Array.isArray(data.files) ? data.files : [],
    nextPageToken: data.nextPageToken || "",
  };
};

export const getGoogleDrivePickerToken = async () => {
  const response = await api.post(
    "/google-drive/picker/token",
    {},
    { silent: true }
  );

  const data = response?.data?.data || {};

  if (!data.accessToken || !data.apiKey || !data.appId) {
    throw new Error(
      "Google Picker configuration returned by the server is incomplete."
    );
  }

  return data;
};

export const importGoogleDriveFile = async (fileId) => {
  const response = await api.post(
    "/google-drive/files/import",
    { fileId },
    { silent: true }
  );

  return response?.data?.data || null;
};


export const getGoogleDriveUploadConfig = async () => {
  const response = await api.get("/google-drive/uploads/config", {
    silent: true,
  });

  const data = response?.data?.data || {};

  if (
    !Number.isSafeInteger(data.maxUploadSizeBytes) ||
    data.maxUploadSizeBytes < 1 ||
    !Array.isArray(data.supportedMimeTypes)
  ) {
    throw new Error("Google Drive upload configuration is invalid.");
  }

  return {
    maxUploadSizeBytes: data.maxUploadSizeBytes,
    supportedMimeTypes: data.supportedMimeTypes,
  };
};

export const createGoogleDriveUploadSession = async ({
  fileName,
  mimeType,
  sizeBytes,
}) => {
  const response = await api.post(
    "/google-drive/uploads/session",
    {
      fileName,
      mimeType,
      sizeBytes,
    },
    { silent: true }
  );

  const data = response?.data?.data || {};

  if (!data.uploadId || !data.uploadUrl) {
    throw new Error("Google Drive did not create a valid upload session.");
  }

  return data;
};

export const completeGoogleDriveUpload = async ({
  uploadId,
  driveFileId,
}) => {
  const response = await api.post(
    `/google-drive/uploads/${encodeURIComponent(uploadId)}/complete`,
    { driveFileId },
    { silent: true }
  );

  return response?.data?.data || null;
};



const googleDriveService = {
  getGoogleDriveStatus,
  connectGoogleDrive,
  disconnectGoogleDrive,
  getGoogleDriveFolderStatus,
  ensureGoogleDriveFolders,
  listGoogleDriveFiles,
  getGoogleDrivePickerToken,
  importGoogleDriveFile,
  isValidGoogleAuthorizationUrl,
  getGoogleDriveUploadConfig,
  createGoogleDriveUploadSession,
  completeGoogleDriveUpload,
};

export default googleDriveService;
