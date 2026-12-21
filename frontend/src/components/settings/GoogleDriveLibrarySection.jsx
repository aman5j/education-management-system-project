import { useCallback, useEffect, useState } from "react";
import {
  FiAlertCircle,
  FiFilm,
  FiFolderPlus,
  FiRefreshCw,
  FiUploadCloud,
} from "react-icons/fi";

import { useAuth } from "../../context/AuthContext";
import { ROLES } from "../../constants/roles";
import {
  ensureGoogleDriveFolders,
  getGoogleDriveFolderStatus,
  importGoogleDriveFile,
  listGoogleDriveFiles,
} from "../../services/googleDriveService";
import { openGoogleDriveVideoPicker } from "../../services/googlePickerService";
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

const GoogleDriveLibrarySection = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === ROLES.ADMIN;

  const [folderStatus, setFolderStatus] = useState(null);
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(isAdmin);
  const [provisioning, setProvisioning] = useState(false);
  const [importing, setImporting] = useState(false);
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
  const busy = loading || provisioning || importing;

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

  return (
    <section
      className="common-card gdrive-library-card"
      aria-labelledby="google-drive-library-heading"
    >
      <div className="panel-header gdrive-library-header">
        <div>
          <h3 id="google-drive-library-heading">Lecture Library Videos</h3>
          <p>
            Select existing videos from your institute&apos;s connected Google
            Drive. External videos are copied into your EMS-managed Lecture
            Library while keeping originals untouched.
          </p>
        </div>

        <div className="gdrive-library-header-actions">
          {isFolderReady && (
            <button
              type="button"
              className="gdrive-btn gdrive-btn-primary"
              onClick={handleSelectExistingVideo}
              disabled={busy}
            >
              <FiUploadCloud aria-hidden="true" />
              {importing ? "Selecting / Importing..." : "Select Existing Video"}
            </button>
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
            No files found in the Lecture Library folder yet. Click
            &ldquo;Select Existing Video&rdquo; to import a video from Google
            Drive.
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
