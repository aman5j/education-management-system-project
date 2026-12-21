import { getGoogleDrivePickerToken } from "./googleDriveService";
import {
  extractPickedFileId,
  isPickerSessionExpired,
} from "../utils/googlePickerUtils";

export { extractPickedFileId, isPickerSessionExpired };

const GOOGLE_API_SCRIPT_URL = "https://apis.google.com/js/api.js";
const DEFAULT_VIDEO_MIME_TYPES = Object.freeze([
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-msvideo",
  "video/x-matroska",
]);

let scriptLoadPromise = null;
let pickerApiLoadPromise = null;
let pickerOpen = false;

export const isPickerOpen = () => pickerOpen;

export const loadGoogleApiScript = () => {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.reject(
      new Error("Google Picker can only be loaded in a browser environment.")
    );
  }

  if (window.gapi) {
    return Promise.resolve(window.gapi);
  }

  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise((resolve, reject) => {
    const existingScript = document.querySelector(
      `script[src="${GOOGLE_API_SCRIPT_URL}"]`
    );

    if (existingScript) {
      existingScript.addEventListener("load", () => {
        if (window.gapi) {
          resolve(window.gapi);
        } else {
          scriptLoadPromise = null;
          reject(new Error("Google API script loaded without gapi."));
        }
      });
      existingScript.addEventListener("error", () => {
        scriptLoadPromise = null;
        reject(new Error("Failed to load Google Picker SDK."));
      });
      return;
    }

    const script = document.createElement("script");
    script.src = GOOGLE_API_SCRIPT_URL;
    script.async = true;
    script.defer = true;

    script.onload = () => {
      if (window.gapi) {
        resolve(window.gapi);
      } else {
        scriptLoadPromise = null;
        reject(new Error("Google API script loaded without gapi."));
      }
    };

    script.onerror = () => {
      scriptLoadPromise = null;
      script.remove();
      reject(new Error("Failed to load Google Picker SDK."));
    };

    document.head.appendChild(script);
  });

  return scriptLoadPromise;
};

export const loadGooglePickerApi = async () => {
  if (window.google?.picker) {
    return window.google.picker;
  }

  if (pickerApiLoadPromise) {
    return pickerApiLoadPromise;
  }

  const gapi = await loadGoogleApiScript();

  pickerApiLoadPromise = new Promise((resolve, reject) => {
    gapi.load("picker", {
      callback: () => {
        if (window.google?.picker) {
          resolve(window.google.picker);
        } else {
          pickerApiLoadPromise = null;
          reject(new Error("Google Picker library failed to initialize."));
        }
      },
      onerror: () => {
        pickerApiLoadPromise = null;
        reject(new Error("Google Picker library failed to load."));
      },
      timeout: 15000,
      ontimeout: () => {
        pickerApiLoadPromise = null;
        reject(new Error("Loading Google Picker timed out."));
      },
    });
  });

  return pickerApiLoadPromise;
};

/**
 * Opens the Google Picker modal restricted to supported video MIME types.
 * Uses a short-lived access token fetched from the backend solely in memory;
 * never persists tokens to localStorage or sessionStorage.
 *
 * Returns { cancelled: true } on cancel, or { cancelled: false, fileId }.
 * Backend must independently verify file metadata, size, MIME, and ownership.
 */
export const openGoogleDriveVideoPicker = async ({
  tokenFetcher = getGoogleDrivePickerToken,
  pickerLoader = loadGooglePickerApi,
  origin = typeof window !== "undefined" ? window.location.origin : "",
} = {}) => {
  if (pickerOpen) {
    const error = new Error("Google Picker is already open.");
    error.code = "GOOGLE_PICKER_ALREADY_OPEN";
    throw error;
  }

  pickerOpen = true;

  try {
    const session = await tokenFetcher();

    if (isPickerSessionExpired(session?.expiresAt)) {
      const error = new Error(
        "Google Drive Picker session expired. Please try again."
      );
      error.code = "GOOGLE_PICKER_TOKEN_EXPIRED";
      throw error;
    }

    const pickerLib = await pickerLoader();

    const mimeTypes =
      Array.isArray(session.mimeTypes) && session.mimeTypes.length > 0
        ? session.mimeTypes
        : DEFAULT_VIDEO_MIME_TYPES;

    return await new Promise((resolve, reject) => {
      let settled = false;

      const finish = (callback) => {
        if (settled) return;
        settled = true;
        pickerOpen = false;
        callback();
      };

      try {
        const docsView = new pickerLib.DocsView(pickerLib.ViewId.DOCS);
        docsView.setMimeTypes(mimeTypes.join(","));
        docsView.setIncludeFolders(false);
        docsView.setSelectFolderEnabled(false);

        const builder = new pickerLib.PickerBuilder()
          .setDeveloperKey(session.apiKey)
          .setAppId(session.appId)
          .setOAuthToken(session.accessToken)
          .setOrigin(origin)
          .addView(docsView)
          .setTitle("Select a Video from Google Drive")
          .setCallback((data) => {
            const outcome = extractPickedFileId(data, pickerLib);

            if (outcome.action === "cancel") {
              finish(() => resolve({ cancelled: true, fileId: "" }));
              return;
            }

            if (outcome.action === "picked") {
              if (!outcome.fileId) {
                finish(() =>
                  reject(
                    new Error("No valid Google Drive file ID was selected.")
                  )
                );
                return;
              }

              finish(() =>
                resolve({ cancelled: false, fileId: outcome.fileId })
              );
            }
          });

        const picker = builder.build();
        picker.setVisible(true);
      } catch (err) {
        finish(() => reject(err));
      }
    });
  } catch (error) {
    pickerOpen = false;
    throw error;
  }
};
