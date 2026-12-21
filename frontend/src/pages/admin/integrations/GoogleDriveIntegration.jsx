import { FiHardDrive, FiInfo } from "react-icons/fi";

import Breadcrumb from "../../../common/Breadcrumb";
import GoogleDriveIntegrationSection from "../../../components/settings/GoogleDriveIntegrationSection";
import GoogleDriveLibrarySection from "../../../components/settings/GoogleDriveLibrarySection";

import "./GoogleDriveIntegration.css";

const GoogleDriveIntegration = () => {
  return (
    <div className="gdrive-integration-page">
      <Breadcrumb currentPage="Google Drive Integration" />

      <header className="gdrive-page-header">
        <div className="gdrive-page-title-group">
          <span className="gdrive-page-icon" aria-hidden="true">
            <FiHardDrive />
          </span>
          <div>
            <h1>Google Drive Integration</h1>
            <p>
              Manage your institute&apos;s connected Google Drive account for
              secure OAuth-based storage access. Only institute administrators
              can connect, reconnect, or disconnect this integration.
            </p>
          </div>
        </div>
      </header>

      <div className="gdrive-page-content">
        <GoogleDriveIntegrationSection />

        <GoogleDriveLibrarySection />

        <aside
          className="common-card gdrive-info-card"
          aria-labelledby="gdrive-notes-heading"
        >
          <div className="gdrive-info-header">
            <FiInfo aria-hidden="true" />
            <h2 id="gdrive-notes-heading">Connection Guidelines</h2>
          </div>

          <ul className="gdrive-info-list">
            <li>
              Each institute maintains one dedicated Google Drive connection
              scoped strictly to that institute.
            </li>
            <li>
              Connecting or reconnecting redirects you to Google&apos;s official
              OAuth 2.0 consent screen.
            </li>
            <li>
              Disconnecting revokes EMS access to the currently linked Google
              account until an administrator reconnects it.
            </li>
          </ul>
        </aside>
      </div>
    </div>
  );
};

export default GoogleDriveIntegration;
