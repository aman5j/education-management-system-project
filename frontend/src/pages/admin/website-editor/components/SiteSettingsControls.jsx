
import { useEffect, useRef, useState } from "react";
import {
  FiGlobe,
  FiImage,
  FiRefreshCw,
  FiSave,
  FiUpload,
  FiX,
} from "react-icons/fi";

import siteSettingsService from "../../../../services/siteSettingsService";
import { getAssetUrl } from "../../../../utils/assetUrl";

import notification, {
  getApiErrorMessage,
} from "../../../../utils/notification";

import "./SiteSettingsControls.css";

const initialSettings = {
  siteTitle: "",
  siteDescription: "",
  faviconUrl: "",
};

const MAX_FAVICON_SIZE = 1024 * 1024;

const SiteSettingsControls = () => {
  const [settings, setSettings] = useState(initialSettings);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const fileInputRef = useRef(null);

  useEffect(() => {
    let active = true;

    const loadSettings = async () => {
      try {
        setLoading(true);

        const data = await siteSettingsService.getSettings();

        if (!active) return;

        setSettings({
          siteTitle: data.siteTitle || "",
          siteDescription: data.siteDescription || "",
          faviconUrl: data.faviconUrl || "",
        });
      } catch (error) {
        if (active) {
          notification.error(
            getApiErrorMessage(error) ||
              "Unable to load Site Settings."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    loadSettings();

    return () => {
      active = false;
    };
  }, []);

  const updateField = (field, value) => {
    setSettings((current) => ({
      ...current,
      [field]: value,
    }));
  };

  const handleSave = async () => {
    try {
      setSaving(true);

      const saved = await siteSettingsService.updateSettings({
        siteTitle: settings.siteTitle,
        siteDescription: settings.siteDescription,
      });

      setSettings((current) => ({
        ...current,
        siteTitle: saved.siteTitle ?? current.siteTitle,
        siteDescription:
          saved.siteDescription ?? current.siteDescription,
        faviconUrl: saved.faviconUrl ?? current.faviconUrl,
      }));

      notification.success("Site Settings saved successfully.");
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) ||
          "Unable to save Site Settings."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleFaviconUpload = async (event) => {
    const file = event.target.files?.[0];

    if (!file) return;

    const allowedTypes = [
      "image/png",
      "image/x-icon",
      "image/vnd.microsoft.icon",
    ];

    const extensionAllowed = /\.(png|ico)$/i.test(file.name);

    if (
      !allowedTypes.includes(file.type) ||
      !extensionAllowed
    ) {
      notification.error("Please select a valid PNG or ICO file.");
      event.target.value = "";
      return;
    }

    if (file.size > MAX_FAVICON_SIZE) {
      notification.error("Favicon size must not exceed 1 MB.");
      event.target.value = "";
      return;
    }

    try {
      setUploading(true);

      const uploaded =
        await siteSettingsService.uploadFavicon(file);

      setSettings((current) => ({
        ...current,
        faviconUrl:
          uploaded.faviconUrl ||
          uploaded.settings?.faviconUrl ||
          current.faviconUrl,
      }));

      notification.success("Website favicon uploaded successfully.");
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) ||
          "Unable to upload website favicon."
      );
    } finally {
      setUploading(false);

      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const faviconPreview = settings.faviconUrl
    ? getAssetUrl(settings.faviconUrl)
    : "";

  if (loading) {
    return (
      <div className="site-settings-loading">
        <FiRefreshCw className="we-spin" />
        Loading Site Settings...
      </div>
    );
  }

  return (
    <div className="site-settings-controls">
      <div className="site-settings-intro">
        <span className="site-settings-intro-icon">
          <FiGlobe />
        </span>

        <div>
          <h3>Website Identity</h3>
          <p>
            Configure your website title, description and browser favicon.
          </p>
        </div>
      </div>

      <div className="site-settings-field">
        <label htmlFor="site-title">
          Site Title <span>*</span>
        </label>

        <input
          id="site-title"
          type="text"
          value={settings.siteTitle}
          maxLength={150}
          placeholder="Enter your website title"
          onChange={(event) =>
            updateField("siteTitle", event.target.value)
          }
        />

        <small>
          This title will be used as your website's browser title.
          {settings.siteTitle.length}/150
        </small>
      </div>

      <div className="site-settings-field">
        <label htmlFor="site-description">
          Site Description
        </label>

        <textarea
          id="site-description"
          value={settings.siteDescription}
          maxLength={320}
          rows={5}
          placeholder="Write a short description of your institute website..."
          onChange={(event) =>
            updateField("siteDescription", event.target.value)
          }
        />

        <small>
          Used as the website's meta description.
          {settings.siteDescription.length}/320
        </small>
      </div>

      <div className="site-settings-favicon-section">
        <div className="site-settings-favicon-heading">
          <FiImage />
          <div>
            <h3>Website Favicon</h3>
            <p>
              This small icon appears in the browser tab.
            </p>
          </div>
        </div>

        <div className="site-settings-favicon-preview">
          {faviconPreview ? (
            <img
              src={faviconPreview}
              alt="Current website favicon"
            />
          ) : (
            <FiGlobe />
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".png,.ico,image/png,image/x-icon"
          hidden
          onChange={handleFaviconUpload}
        />

        <button
          type="button"
          className="site-settings-upload-button"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
        >
          {uploading ? (
            <FiRefreshCw className="we-spin" />
          ) : (
            <FiUpload />
          )}

          {uploading ? "Uploading..." : "Upload Favicon"}
        </button>

        <small>
          Supported formats: PNG and ICO. Maximum size: 1 MB.
          The uploaded favicon is stored separately from your institute logo.
        </small>
      </div>

      <div className="site-settings-save-area">
        <button
          type="button"
          className="site-settings-save-button"
          disabled={saving || uploading}
          onClick={handleSave}
        >
          {saving ? (
            <FiRefreshCw className="we-spin" />
          ) : (
            <FiSave />
          )}

          {saving ? "Saving..." : "Save Settings"}
        </button>
      </div>
    </div>
  );
};

export default SiteSettingsControls;
