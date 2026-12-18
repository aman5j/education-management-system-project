import {
  FiAlertTriangle,
  FiCheckCircle,
  FiLink,
  FiRefreshCw,
  FiSlash,
  FiVideo,
  FiXCircle,
} from "react-icons/fi";

const STATUS_META = {
  disconnected: {
    label: "Disconnected",
    className: "is-disconnected",
    Icon: FiSlash,
  },
  connecting: {
    label: "Connecting",
    className: "is-connecting",
    Icon: FiRefreshCw,
  },
  connected: {
    label: "Connected",
    className: "is-connected",
    Icon: FiCheckCircle,
  },
  reconnect_required: {
    label: "Reconnect required",
    className: "is-reconnect",
    Icon: FiAlertTriangle,
  },
  error: {
    label: "Error",
    className: "is-error",
    Icon: FiXCircle,
  },
};

const formatDateTime = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export default function GoogleMeetIntegrationCard({
  integration,
  loading,
  busyAction,
  onConnect,
  onDisconnect,
  onRefresh,
}) {
  const effectiveStatus =
    busyAction === "connecting"
      ? "connecting"
      : integration?.status || "disconnected";

  const statusInfo = STATUS_META[effectiveStatus] || STATUS_META.disconnected;
  const StatusIcon = statusInfo.Icon;

  const isConnected = effectiveStatus === "connected";
  const isReconnectRequired = effectiveStatus === "reconnect_required";
  const isError = effectiveStatus === "error";
  const canDisconnect =
    isConnected || isReconnectRequired || isError;

  return (
    <section className="common-card ss-card" aria-labelledby="gmeet-heading">
      <div className="ss-head">
        <div className="ss-title-wrap">
          <div className="ss-icon">
            <FiVideo />
          </div>
          <div>
            <h2 id="gmeet-heading">Google Meet OAuth (Legacy Optional)</h2>
            <p>
              Optional legacy integration for existing auto-provisioned Google
              Meet classes. New Live Classes use manual meeting links (Google
              Meet, Zoom, Microsoft Teams, or Other) without requiring OAuth.
            </p>
          </div>
        </div>

        <span className={`ss-badge ${statusInfo.className}`}>
          <StatusIcon />
          {statusInfo.label}
        </span>
      </div>

      <div className="ss-body">
        {loading ? (
          <p style={{ color: "#667085", margin: 0 }}>
            Loading Google Meet integration status...
          </p>
        ) : (
          <>
            <div className="ss-meta-grid">
              <div className="ss-meta-item">
                <span>Connected Google Account</span>
                <strong>
                  {integration?.connectedGoogleEmail || "Not connected"}
                </strong>
              </div>

              <div className="ss-meta-item">
                <span>Connected At</span>
                <strong>{formatDateTime(integration?.connectedAt)}</strong>
              </div>
            </div>

            {isReconnectRequired && (
              <div className="ss-alert is-warning" role="alert">
                {integration?.lastErrorMessage ||
                  "Google authorization has expired or was revoked. Please reconnect your Google account."}
              </div>
            )}

            {isError && (
              <div className="ss-alert is-error" role="alert">
                {integration?.lastErrorMessage ||
                  "Google Meet connection encountered an error. Please try reconnecting."}
              </div>
            )}

            {effectiveStatus === "disconnected" && (
              <div className="ss-alert is-info">
                Not required for manual Live Classes. Only connect a Google
                account if your institute still manages legacy auto-provisioned
                Google Meet sessions.
              </div>
            )}

            <div className="ss-actions">
              {(effectiveStatus === "disconnected" ||
                effectiveStatus === "connecting" ||
                isError) && (
                <button
                  type="button"
                  className="ss-btn ss-primary"
                  disabled={Boolean(busyAction)}
                  onClick={onConnect}
                >
                  <FiLink />
                  {busyAction === "connecting"
                    ? "Redirecting to Google..."
                    : "Connect Google Account"}
                </button>
              )}

              {(isConnected || isReconnectRequired) && (
                <button
                  type="button"
                  className="ss-btn ss-primary"
                  disabled={Boolean(busyAction)}
                  onClick={onConnect}
                >
                  <FiRefreshCw />
                  {busyAction === "connecting"
                    ? "Redirecting to Google..."
                    : "Reconnect Google Account"}
                </button>
              )}

              {canDisconnect && (
                <button
                  type="button"
                  className="ss-btn ss-danger"
                  disabled={Boolean(busyAction)}
                  onClick={onDisconnect}
                >
                  <FiSlash />
                  {busyAction === "disconnecting"
                    ? "Disconnecting..."
                    : "Disconnect"}
                </button>
              )}

              <button
                type="button"
                className="ss-btn"
                disabled={Boolean(busyAction)}
                onClick={onRefresh}
              >
                <FiRefreshCw /> Refresh Status
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
