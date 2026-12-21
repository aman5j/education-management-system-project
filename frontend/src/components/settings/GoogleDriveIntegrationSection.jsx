import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  FiAlertCircle,
  FiAlertTriangle,
  FiCalendar,
  FiCheckCircle,
  FiHardDrive,
  FiLink,
  FiMail,
  FiRefreshCw,
  FiShield,
  FiTrash2,
} from "react-icons/fi";

import { useAuth } from "../../context/AuthContext";
import { ROLES } from "../../constants/roles";
import {
  connectGoogleDrive,
  disconnectGoogleDrive,
  getGoogleDriveStatus,
  isValidGoogleAuthorizationUrl,
} from "../../services/googleDriveService";
import {
  extractGoogleDriveCallback,
  getSafeGoogleDriveErrorMessage,
} from "../../utils/googleDriveOAuthCallback";
import notification, {
  getApiErrorMessage,
} from "../../utils/notification";

import "./GoogleDriveIntegrationSection.css";

const STATUS_META = Object.freeze({
  connected: {
    label: "Connected",
    tone: "connected",
    Icon: FiCheckCircle,
    description:
      "This institute's Google Drive account is connected and ready for authorized Lecture Library features.",
  },
  reconnect_required: {
    label: "Reconnect Required",
    tone: "warning",
    Icon: FiAlertTriangle,
    description:
      "Google Drive access needs to be re-authorized by an institute administrator.",
  },
  error: {
    label: "Error",
    tone: "error",
    Icon: FiAlertCircle,
    description:
      "There is an issue with the Google Drive connection. Reconnect or try again.",
  },
  disconnected: {
    label: "Disconnected",
    tone: "disconnected",
    Icon: FiHardDrive,
    description:
      "No Google Drive account is currently connected to this institute.",
  },
});

const formatConnectedDate = (value) => {
  if (!value) return "";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  return date.toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
};

const GoogleDriveIntegrationSection = () => {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const isAdmin = user?.role === ROLES.ADMIN;

  const [statusData, setStatusData] = useState({
    connected: false,
    connection: null,
  });
  const [loading, setLoading] = useState(isAdmin);
  const [loadError, setLoadError] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  const handledCallbackSearchRef = useRef("");
  const pendingCallbackRef = useRef(null);

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    setLoadError("");

    try {
      const data = await getGoogleDriveStatus();
      setStatusData({
        connected: Boolean(data?.connected),
        connection: data?.connection || null,
      });
      return data;
    } catch (error) {
      const message = getApiErrorMessage(error);
      setLoadError(message);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isAdmin) {
      return undefined;
    }

    const callback = extractGoogleDriveCallback(location.search);

    if (
      callback.hasCallback &&
      handledCallbackSearchRef.current !== location.search
    ) {
      handledCallbackSearchRef.current = location.search;
      pendingCallbackRef.current = callback;

      navigate(
        {
          pathname: location.pathname,
          search: callback.cleanSearch,
          hash: location.hash,
        },
        { replace: true }
      );
    }

    let active = true;

    const loadInitialStatus = async () => {
      const data = await fetchStatus();

      if (!active || !pendingCallbackRef.current) {
        return;
      }

      const pending = pendingCallbackRef.current;
      pendingCallbackRef.current = null;

      if (pending.status === "connected") {
        if (data?.connected) {
          notification.success(
            "Google Drive connected successfully."
          );
        } else {
          notification.warning(
            "Google Drive returned from authorization, but the connection could not be confirmed yet. Please refresh status."
          );
        }
      } else {
        notification.error(
          getSafeGoogleDriveErrorMessage(pending.errorCode)
        );
      }
    };

    loadInitialStatus();

    return () => {
      active = false;
    };
  }, [
    isAdmin,
    location.pathname,
    location.search,
    location.hash,
    navigate,
    fetchStatus,
  ]);

  if (!isAdmin) {
    return null;
  }

  const connection = statusData.connection;
  const rawStatus = connection?.connectionStatus || "disconnected";
  const resolvedStatus = Object.hasOwn(STATUS_META, rawStatus)
    ? rawStatus
    : "disconnected";
  const meta = STATUS_META[resolvedStatus];
  const StatusIcon = meta.Icon;

  const isConnected = resolvedStatus === "connected";
  const needsReconnect =
    resolvedStatus === "reconnect_required" ||
    resolvedStatus === "error";
  const canDisconnect = Boolean(
    connection &&
      (isConnected ||
        resolvedStatus === "reconnect_required" ||
        resolvedStatus === "error")
  );
  const busy = loading || connecting || disconnecting;

  const connectedAccountEmail =
    resolvedStatus !== "disconnected"
      ? connection?.connectedAccountEmail || ""
      : "";
  const connectedDateText =
    resolvedStatus !== "disconnected"
      ? formatConnectedDate(connection?.connectedAt)
      : "";
  const lastErrorHint =
    needsReconnect && connection?.lastErrorCode
      ? getSafeGoogleDriveErrorMessage(connection.lastErrorCode)
      : "";

  const handleConnect = async () => {
    if (busy) return;

    setConnecting(true);

    try {
      const authorizationUrl = await connectGoogleDrive();

      if (!isValidGoogleAuthorizationUrl(authorizationUrl)) {
        throw new Error(
          "Received an invalid Google authorization URL from the server."
        );
      }

      window.location.assign(authorizationUrl);
    } catch (error) {
      notification.error(getApiErrorMessage(error));
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    if (busy || !canDisconnect) return;

    const confirmed = await notification.confirm({
      title: "Disconnect Google Drive?",
      text: "This will disconnect the institute's Google Drive account and revoke EMS access. Only an institute administrator can reconnect it later.",
      confirmText: "Disconnect",
      cancelText: "Cancel",
      icon: "warning",
      confirmButtonColor: "#dc2626",
    });

    if (!confirmed) {
      return;
    }

    setDisconnecting(true);

    try {
      const result = await disconnectGoogleDrive();
      await fetchStatus();
      notification.success(
        result?.message ||
          "Google Drive has been disconnected from this institute."
      );
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setDisconnecting(false);
    }
  };

  return (
    <section
      className="common-card gdrive-card"
      aria-labelledby="google-drive-integration-heading"
    >
      <div className="panel-header gdrive-panel-header">
        <div className="gdrive-heading-group">
          <span className="gdrive-header-icon" aria-hidden="true">
            <FiHardDrive />
          </span>
          <div>
            <h3 id="google-drive-integration-heading">
              Google Drive Integration
            </h3>
            <p>
              Connect one Google Drive account for this institute. Only
              institute administrators can connect, reconnect, or disconnect
              this account.
            </p>
          </div>
        </div>

        {!loading && (
          <span
            className={`gdrive-status-badge gdrive-status-${meta.tone}`}
            role="status"
          >
            <StatusIcon aria-hidden="true" />
            {meta.label}
          </span>
        )}
      </div>

      <div className="admin-profile-section-body gdrive-body">
        {loading ? (
          <div className="gdrive-loading" role="status">
            <FiRefreshCw className="gdrive-spin" aria-hidden="true" />
            <span>Checking Google Drive connection status...</span>
          </div>
        ) : loadError ? (
          <div className="gdrive-error-box" role="alert">
            <div className="gdrive-error-text">
              <FiAlertCircle aria-hidden="true" />
              <span>{loadError}</span>
            </div>

            <button
              type="button"
              className="gdrive-btn gdrive-btn-secondary"
              onClick={fetchStatus}
              disabled={busy}
            >
              <FiRefreshCw aria-hidden="true" />
              Retry
            </button>
          </div>
        ) : (
          <>
            <p className="gdrive-description">{meta.description}</p>

            {lastErrorHint && (
              <div className="gdrive-inline-warning" role="alert">
                <FiAlertTriangle aria-hidden="true" />
                <span>{lastErrorHint}</span>
              </div>
            )}

            {(connectedAccountEmail || connectedDateText) && (
              <div className="gdrive-details-grid">
                {connectedAccountEmail && (
                  <div className="gdrive-detail-item">
                    <span className="gdrive-detail-label">
                      <FiMail aria-hidden="true" />
                      Connected Google Account
                    </span>
                    <strong className="gdrive-detail-value">
                      {connectedAccountEmail}
                    </strong>
                  </div>
                )}

                {connectedDateText && (
                  <div className="gdrive-detail-item">
                    <span className="gdrive-detail-label">
                      <FiCalendar aria-hidden="true" />
                      Connected On
                    </span>
                    <strong className="gdrive-detail-value">
                      {connectedDateText}
                    </strong>
                  </div>
                )}
              </div>
            )}

            <div className="gdrive-security-note">
              <FiShield aria-hidden="true" />
              <span>
                Authorization uses Google OAuth 2.0 with encrypted server-side
                token storage scoped strictly to your institute.
              </span>
            </div>

            <div className="gdrive-actions">
              {isConnected || needsReconnect ? (
                <button
                  type="button"
                  className="gdrive-btn gdrive-btn-primary"
                  onClick={handleConnect}
                  disabled={busy}
                >
                  <FiRefreshCw
                    className={connecting ? "gdrive-spin" : ""}
                    aria-hidden="true"
                  />
                  {connecting
                    ? "Redirecting to Google..."
                    : "Reconnect Google Drive"}
                </button>
              ) : (
                <button
                  type="button"
                  className="gdrive-btn gdrive-btn-primary"
                  onClick={handleConnect}
                  disabled={busy}
                >
                  <FiLink aria-hidden="true" />
                  {connecting
                    ? "Redirecting to Google..."
                    : "Connect Google Drive"}
                </button>
              )}

              {canDisconnect && (
                <button
                  type="button"
                  className="gdrive-btn gdrive-btn-danger"
                  onClick={handleDisconnect}
                  disabled={busy}
                >
                  <FiTrash2 aria-hidden="true" />
                  {disconnecting
                    ? "Disconnecting..."
                    : "Disconnect Google Drive"}
                </button>
              )}

              <button
                type="button"
                className="gdrive-btn gdrive-btn-secondary"
                onClick={fetchStatus}
                disabled={busy}
              >
                <FiRefreshCw aria-hidden="true" />
                Refresh Status
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
};

export default GoogleDriveIntegrationSection;
