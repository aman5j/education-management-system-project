
/**
 * Uploads a selected video directly to Google's resumable upload URL.
 * The upload URL is held in memory only and is never persisted.
 */
export const uploadVideoToGoogleDrive = ({
  uploadUrl,
  file,
  mimeType,
  onProgress,
}) => {
  if (typeof uploadUrl !== "string" || !uploadUrl.trim()) {
    return Promise.reject(new Error("Google Drive upload URL is missing."));
  }

  if (!(file instanceof File)) {
    return Promise.reject(new Error("A valid video file is required."));
  }

  let parsedUrl;

  try {
    parsedUrl = new URL(uploadUrl);
  } catch {
    return Promise.reject(new Error("Invalid Google Drive upload URL."));
  }

  if (
    parsedUrl.protocol !== "https:" ||
    !parsedUrl.hostname.toLowerCase().endsWith("googleapis.com")
  ) {
    return Promise.reject(
      new Error("The upload URL is not a trusted Google Drive URL.")
    );
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();

    xhr.open("PUT", parsedUrl.toString(), true);
    xhr.setRequestHeader(
    "Content-Type",
    mimeType || file.type || "application/octet-stream"
    );

    xhr.withCredentials = false;

    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable || event.total <= 0) {
        return;
      }

      const percentage = Math.min(
        100,
        Math.round((event.loaded / event.total) * 100)
      );

      if (typeof onProgress === "function") {
        onProgress(percentage);
      }
    };

    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(
          new Error(
            `Google Drive upload failed with HTTP ${xhr.status}.`
          )
        );
        return;
      }

      let response;

      try {
        response = JSON.parse(xhr.responseText || "{}");
      } catch {
        reject(
          new Error("Google Drive returned an invalid upload response.")
        );
        return;
      }

      if (typeof response.id !== "string" || !response.id.trim()) {
        reject(
          new Error("Google Drive did not return the uploaded file ID.")
        );
        return;
      }

      if (typeof onProgress === "function") {
        onProgress(100);
      }

      resolve({
        fileId: response.id.trim(),
        name: response.name || file.name,
        mimeType: response.mimeType || file.type,
        size: Number(response.size) || file.size,
      });
    };

    xhr.onerror = () => {
      reject(
        new Error(
          "Network error while uploading to Google Drive. Check your connection and try again."
        )
      );
    };

    xhr.onabort = () => {
      reject(new Error("Google Drive upload was cancelled."));
    };

    xhr.send(file);
  });
};

export default uploadVideoToGoogleDrive;
