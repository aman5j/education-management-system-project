
import { useCallback, useEffect, useRef, useState } from "react";
import {
  FiAlertCircle,
  FiFilm,
  FiFolderPlus,
  FiRefreshCw,
  FiUploadCloud,
  FiHardDrive,
} from "react-icons/fi";

import { useAuth } from "../../context/AuthContext";
import { ROLES } from "../../constants/roles";
import {
  ensureGoogleDriveFolders,
  getGoogleDriveFolderStatus,
  importGoogleDriveFile,
  listGoogleDriveFiles,
  getGoogleDriveUploadConfig,
  createGoogleDriveUploadSession,
  completeGoogleDriveUpload,
} from "../../services/googleDriveService";
import { openGoogleDriveVideoPicker } from "../../services/googlePickerService";
import uploadVideoToGoogleDrive from "../../services/googleDriveUploadClient";
import notification, {
  getApiErrorMessage,
} from "../../utils/notification";

import "./GoogleDriveIntegrationSection.css";
import "./GoogleDriveLibrarySection.css";

const formatBytes = (bytes) => {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) {
    return "Unknown size";
  }

  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};

const MIME_BY_EXTENSION = {
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  avi: "video/x-msvideo",
  mkv: "video/x-matroska",
};

const getFileMimeType = (file) => {
  const browserMimeType = String(file.type || "")
    .split(";")[0]
    .trim()
    .toLowerCase();

  if (browserMimeType) {
    return browserMimeType;
  }

  const extension = file.name.split(".").pop()?.toLowerCase() || "";

  return MIME_BY_EXTENSION[extension] || "";
};

const GoogleDriveLibrarySection = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === ROLES.ADMIN;

  const fileInputRef = useRef(null);

  const [folderStatus, setFolderStatus] = useState(null);
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(isAdmin);
  const [provisioning, setProvisioning] = useState(false);
  const [importing, setImporting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadFileName, setUploadFileName] = useState("");
  const [error, setError] = useState("");

  const loadLibrary = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const status = await getGoogleDriveFolderStatus();
      setFolderStatus(status);

      if (status.connected && status.folderProvisioningStatus === "ready") {
        const listResult = await listGoogleDriveFiles({ pageSize: 25 });
        setFiles(listResult.files);
      } else {
        setFiles([]);
      }
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isAdmin) {
      return undefined;
    }

    let active = true;

    const loadInitial = async () => {
      try {
        const status = await getGoogleDriveFolderStatus();

        if (!active) return;

        setFolderStatus(status);
        setError("");

        if (status.connected && status.folderProvisioningStatus === "ready") {
          const listResult = await listGoogleDriveFiles({ pageSize: 25 });

          if (!active) return;

          setFiles(listResult.files);
        } else {
          setFiles([]);
        }
      } catch (err) {
        if (!active) return;
        setError(getApiErrorMessage(err));
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    loadInitial();

    return () => {
      active = false;
    };
  }, [isAdmin]);

  if (!isAdmin) {
    return null;
  }

  const isConnected = Boolean(folderStatus?.connected);
  const isFolderReady =
    isConnected && folderStatus?.folderProvisioningStatus === "ready";

  const busy = loading || provisioning || importing || uploading;

  const handleProvisionFolders = async () => {
    if (busy || !isConnected) return;

    setProvisioning(true);

    try {
      await ensureGoogleDriveFolders();
      notification.success("Lecture Library folder is ready.");
      await loadLibrary();
    } catch (err) {
      notification.error(getApiErrorMessage(err));
    } finally {
      setProvisioning(false);
    }
  };

  const handleSelectExistingVideo = async () => {
    if (busy || !isFolderReady) return;

    setImporting(true);

    try {
      const pickResult = await openGoogleDriveVideoPicker();

      if (pickResult?.cancelled || !pickResult?.fileId) {
        return;
      }

      const importResult = await importGoogleDriveFile(pickResult.fileId);

      if (importResult?.alreadyImported) {
        notification.info("This video is already in your Lecture Library.");
      } else if (importResult?.importMode === "reused_existing") {
        notification.success(
          "Selected Lecture Library video is verified and ready."
        );
      } else {
        notification.success(
          "Video imported safely into your institute's Lecture Library. The original file was left untouched."
        );
      }

      await loadLibrary();
    } catch (err) {
      if (err?.code === "GOOGLE_PICKER_ALREADY_OPEN") {
        return;
      }

      notification.error(getApiErrorMessage(err));
    } finally {
      setImporting(false);
    }
  };

  const handleComputerUpload = async (event) => {
    const file = event.target.files?.[0];

    // Allow selecting the same file again after an upload attempt.
    event.target.value = "";

    if (!file || busy || !isFolderReady) {
      return;
    }

    setError("");
    setUploadProgress(0);
    setUploadFileName(file.name);

    try {
      // Step 1: Get authoritative upload configuration from the backend.
      const config = await getGoogleDriveUploadConfig();

      // Step 2: Validate MIME type and configured file size.
      const mimeType = getFileMimeType(file);

      if (!config.supportedMimeTypes.includes(mimeType)) {
        throw new Error(
          "Unsupported video format. Select MP4, WebM, MOV, AVI or MKV."
        );
      }

      if (!Number.isSafeInteger(file.size) || file.size < 1) {
        throw new Error("The selected video has an invalid file size.");
      }

      if (file.size > config.maxUploadSizeBytes) {
        throw new Error(
          `This video exceeds the configured upload limit of ${formatBytes(
            config.maxUploadSizeBytes
          )}.`
        );
      }

      setUploading(true);

      // Step 3: Create a secure resumable upload session.
      const session = await createGoogleDriveUploadSession({
        fileName: file.name,
        mimeType,
        sizeBytes: file.size,
      });

      // Step 4: Upload bytes directly from browser to Google Drive.
      const uploadedFile = await uploadVideoToGoogleDrive({
        uploadUrl: session.uploadUrl,
        file,
        mimeType,
        onProgress: (percentage) => {
          setUploadProgress(percentage);
        },
      });

      // Step 5: Ask EMS backend to verify the uploaded Drive file.
      setUploadProgress(100);

      await completeGoogleDriveUpload({
        uploadId: session.uploadId,
        driveFileId: uploadedFile.fileId,
      });

      notification.success(
        "Video uploaded and verified successfully in your Lecture Library."
      );

      // Step 6: Refresh the list after backend verification.
      await loadLibrary();
    } catch (err) {
      notification.error(getApiErrorMessage(err));
    } finally {
      setUploading(false);
      setUploadProgress(0);
      setUploadFileName("");
    }
  };

  return (
    <section
      className="common-card gdrive-library-card"
      aria-labelledby="google-drive-library-heading"
    >
      <div className="panel-header gdrive-library-header">
        <div>
          <h3 id="google-drive-library-heading">Lecture Library Videos</h3>
          <p>
            Upload videos from your computer or select existing videos from
            your institute&apos;s connected Google Drive.
          </p>
        </div>

        <div className="gdrive-library-header-actions">
          {isFolderReady && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,video/x-msvideo,video/x-matroska,.mp4,.webm,.mov,.avi,.mkv"
                className="gdrive-hidden-file-input"
                onChange={handleComputerUpload}
                disabled={busy}
                aria-label="Choose a video from your computer"
              />

              <button
                type="button"
                className="gdrive-btn gdrive-btn-primary"
                onClick={() => fileInputRef.current?.click()}
                disabled={busy}
              >
                <FiUploadCloud aria-hidden="true" />
                {uploading ? "Uploading..." : "Upload from Computer"}
              </button>

              <button
                type="button"
                className="gdrive-btn gdrive-btn-secondary"
                onClick={handleSelectExistingVideo}
                disabled={busy}
              >
                <FiHardDrive aria-hidden="true" />
                {importing ? "Selecting / Importing..." : "Select Existing Video"}
              </button>
            </>
          )}

          {isConnected && !isFolderReady && (
            <button
              type="button"
              className="gdrive-btn gdrive-btn-primary"
              onClick={handleProvisionFolders}
              disabled={busy}
            >
              <FiFolderPlus aria-hidden="true" />
              {provisioning ? "Preparing..." : "Prepare Lecture Library"}
            </button>
          )}

          <button
            type="button"
            className="gdrive-btn gdrive-btn-secondary"
            onClick={loadLibrary}
            disabled={busy}
          >
            <FiRefreshCw aria-hidden="true" />
            Refresh
          </button>
        </div>
      </div>

      {uploading && (
        <div className="gdrive-upload-progress" role="status" aria-live="polite">
          <div className="gdrive-upload-progress-heading">
            <strong>{uploadFileName}</strong>
            <span>{uploadProgress}%</span>
          </div>

          <div
            className="gdrive-upload-progress-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={uploadProgress}
            aria-label="Video upload progress"
          >
            <div
              className="gdrive-upload-progress-fill"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>

          <p>
            Uploading directly to Google Drive. Please keep this page open.
          </p>
        </div>
      )}

      <div className="gdrive-library-body">
        {loading ? (
          <p className="gdrive-library-muted" role="status">
            Loading Lecture Library files...
          </p>
        ) : error ? (
          <div className="gdrive-error-box" role="alert">
            <div className="gdrive-error-text">
              <FiAlertCircle aria-hidden="true" />
              <span>{error}</span>
            </div>
          </div>
        ) : !isConnected ? (
          <p className="gdrive-library-muted">
            Connect an institute Google Drive account above to access your
            Lecture Library.
          </p>
        ) : !isFolderReady ? (
          <p className="gdrive-library-muted">
            Your Lecture Library folder has not been provisioned yet. Click
            &ldquo;Prepare Lecture Library&rdquo; to create the EMS-managed
            folder structure.
          </p>
        ) : files.length === 0 ? (
          <p className="gdrive-library-muted">
            No files found in the Lecture Library folder yet. Upload a video
            from your computer or select an existing Google Drive video.
          </p>
        ) : (
          <ul className="gdrive-file-list">
            {files.map((file) => (
              <li className="gdrive-file-item" key={file.id}>
                <div className="gdrive-file-info">
                  <span className="gdrive-file-icon" aria-hidden="true">
                    <FiFilm />
                  </span>

                  <div className="gdrive-file-meta">
                    <strong>{file.name}</strong>
                    <span>
                      {file.mimeType} · {formatBytes(file.size)}
                    </span>
                  </div>
                </div>

                <span
                  className={`gdrive-status-badge ${
                    file.isSupportedVideo
                      ? "gdrive-status-connected"
                      : "gdrive-status-warning"
                  }`}
                >
                  {file.isSupportedVideo
                    ? "Supported Video"
                    : "Unsupported Format"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
};

export default GoogleDriveLibrarySection;
