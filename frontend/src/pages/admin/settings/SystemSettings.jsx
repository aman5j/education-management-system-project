import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import {
  disconnectGoogleMeet,
  getGoogleMeetIntegrationStatus,
  initiateGoogleMeetOAuth,
} from "../../../services/googleMeetIntegrationService";
import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";
import GoogleMeetIntegrationCard from "./GoogleMeetIntegrationCard";
import "../../../styles/SystemSettings.css";

const CALLBACK_ERROR_MESSAGES = {
  access_denied: "Google account connection was cancelled.",
  token_exchange_failed:
    "Could not complete Google authorization. Please try again.",
  missing_meet_scope:
    "Google Meet permission was not granted during authorization.",
  refresh_token_missing:
    "Google did not issue a refresh token. Please reconnect and approve access.",
  account_mismatch_reconnect_required:
    "Reconnection targeted a different Google account without issuing a new refresh token. Please approve consent again.",
};

export default function SystemSettings() {
  const location = useLocation();
  const navigate = useNavigate();

  const [integration, setIntegration] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState("");

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const response = await getGoogleMeetIntegrationStatus();
      setIntegration(response?.data?.data?.integration || null);
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get("integration") !== "google-meet") return;

    const status = params.get("status");
    const reason = params.get("reason");

    if (status === "connected") {
      notification.success("Google Meet account connected successfully.");
    } else if (status === "error") {
      notification.error(
        CALLBACK_ERROR_MESSAGES[reason] ||
          "Google Meet authorization could not be completed."
      );
    }

    navigate("/admin/system-settings", { replace: true });
    loadStatus();
  }, [location.search, navigate, loadStatus]);

  const handleConnect = async () => {
    setBusyAction("connecting");
    try {
      const response = await initiateGoogleMeetOAuth();
      const launchUrl = response?.data?.data?.launchUrl;

      if (!launchUrl || !/^https?:\/\//i.test(launchUrl)) {
        throw new Error("Invalid Google OAuth launch URL returned.");
      }

      window.location.assign(launchUrl);
    } catch (error) {
      setBusyAction("");
      notification.error(getApiErrorMessage(error));
    }
  };

  const handleDisconnect = async () => {
    setBusyAction("disconnecting");
    try {
      const response = await disconnectGoogleMeet();
      setIntegration(response?.data?.data?.integration || null);
      notification.success("Google Meet integration disconnected.");
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setBusyAction("");
    }
  };

  return (
    <div className="ss-page">
      <div className="page-header">
        <div>
          <h1>Settings &amp; Integrations</h1>
          <p className="page-subtitle">
            Manage institute-level external service integrations for your
            organization.
          </p>
        </div>
      </div>

      <GoogleMeetIntegrationCard
        integration={integration}
        loading={loading}
        busyAction={busyAction}
        onConnect={handleConnect}
        onDisconnect={handleDisconnect}
        onRefresh={loadStatus}
      />
    </div>
  );
}
