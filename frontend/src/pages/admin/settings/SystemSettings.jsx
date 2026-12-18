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
  redirect_uri_mismatch:
    "Google OAuth redirect URI mismatch. Verify GOOGLE_OAUTH_REDIRECT_URI in Google Cloud Console.",
  invalid_client:
    "Google OAuth client credentials were rejected. Check Client ID and Client Secret.",
  invalid_grant:
    "Google authorization code expired or was invalid. Please try connecting again.",
  unauthorized_client:
    "Google OAuth client is not authorized for this request.",
  token_exchange_failed:
    "Could not complete Google authorization. Please try again.",
  missing_meet_scope:
    "Google Meet permission was not granted during authorization.",
  google_identity_unavailable:
    "Google did not return your account email and identity. Please retry consent.",
  refresh_token_missing:
    "Google did not issue a refresh token. Please reconnect and approve access.",
  account_mismatch_reconnect_required:
    "Reconnection targeted a different Google account without issuing a new refresh token. Please approve consent again.",
  invalid_browser_binding:
    "Browser session cookie could not be verified during callback. Keep the same browser domain (localhost vs 127.0.0.1) and try again.",
  oauth_state_expired:
    "Google sign-in took longer than 10 minutes and expired. Please try again.",
  oauth_state_replayed:
    "This authorization link was already used. Please click Connect Google Account again.",
  invalid_oauth_state:
    "Google authorization state was invalid or expired. Please try again.",
  admin_authorization_required:
    "Only an active institute administrator can complete Google OAuth.",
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
    const params = new URLSearchParams(location.search);
    if (params.get("integration") === "google-meet") {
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
      return;
    }

    const timer = setTimeout(() => {
      loadStatus();
    }, 0);
    return () => clearTimeout(timer);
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
            Manage optional institute-level external service integrations. New
            Live Classes use manual meeting links and do not require OAuth setup.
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
