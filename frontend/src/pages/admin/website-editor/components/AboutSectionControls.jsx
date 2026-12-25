
import { useState } from "react";
import {
  FiImage,
  FiUpload,
  FiEye,
  FiEyeOff,
  FiInfo,
} from "react-icons/fi";

import RichTextEditor from "../../../../components/common/RichTextEditor";
import { getAssetUrl } from "../../../../utils/assetUrl";
import notification, {
  getApiErrorMessage,
} from "../../../../utils/notification";

import "./AboutSectionControls.css";

const TAB_KEYS = ["mission", "vision", "core-values"];

const MAX_IMAGE_SIZE = 8 * 1024 * 1024;

const IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
];

const AboutSectionControls = ({
  settings,
  onChange,
  onUploadImage,
}) => {
  const [activeTab, setActiveTab] = useState("mission");
  const [uploadingImage, setUploadingImage] = useState("");

  const updateField = (field, value) => {
    onChange({
      ...settings,
      [field]: value,
    });
  };

  const updateTab = (key, field, value) => {
    onChange({
      ...settings,
      tabs: settings.tabs.map((tab) =>
        tab.key === key
          ? { ...tab, [field]: value }
          : tab
      ),
    });
  };

  const activeTabData =
    settings.tabs.find((tab) => tab.key === activeTab) ||
    settings.tabs[0];

  const uploadImage = async (imageKey, file) => {
    if (!file) return;

    if (!IMAGE_TYPES.includes(file.type)) {
      notification.error("Choose a JPG, PNG or WEBP image.");
      return;
    }

    if (file.size > MAX_IMAGE_SIZE) {
      notification.error("Image size cannot exceed 8 MB.");
      return;
    }

    setUploadingImage(imageKey);

    try {
      const uploaded = await onUploadImage(imageKey, file);

      if (!uploaded?.imageUrl || !uploaded?.imageVersion) {
        throw new Error("The uploaded image response is incomplete.");
      }

      const prefix =
        imageKey === "primary" ? "primary" : "secondary";

      onChange({
        ...settings,
        [`${prefix}ImageUrl`]: uploaded.imageUrl,
        [`${prefix}ImageVersion`]: uploaded.imageVersion,
      });

      notification.success(
        `${imageKey === "primary" ? "Primary" : "Secondary"} image uploaded. Save the Website Editor draft to apply it.`
      );
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) ||
          error.message ||
          "Unable to upload About Section image."
      );
    } finally {
      setUploadingImage("");
    }
  };

  const renderImageControl = (imageKey, label) => {
    const prefix =
      imageKey === "primary" ? "primary" : "secondary";

    const imageUrl = settings[`${prefix}ImageUrl`];

    return (
      <div className="about-editor-image-control">
        <label>{label}</label>

        <div className="about-editor-image-preview">
          {imageUrl ? (
            <img
              src={getAssetUrl(imageUrl)}
              alt={`${label} preview`}
            />
          ) : (
            <div className="about-editor-image-placeholder">
              <FiImage />
              <span>No image selected</span>
            </div>
          )}
        </div>

        <label className="about-editor-upload-button">
          <FiUpload />
          {uploadingImage === imageKey
            ? "Uploading..."
            : imageUrl
              ? "Replace image"
              : "Upload image"}

          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={Boolean(uploadingImage)}
            onChange={(event) => {
              const file = event.target.files?.[0];
              uploadImage(imageKey, file);
              event.target.value = "";
            }}
          />
        </label>

        <small>JPG, PNG or WEBP · Maximum 8 MB</small>
      </div>
    );
  };

  return (
    <div className="about-editor-controls">
      <div className="about-editor-intro">
        <h3>About Section Settings</h3>
        <p>
          Manage the About Section displayed on your institute
          homepage.
        </p>
      </div>

      <div className="about-editor-visibility">
        <div>
          <strong>Section visibility</strong>
          <small>
            Control whether visitors can see this section.
          </small>
        </div>

        <button
          type="button"
          className={settings.isVisible ? "visible" : "hidden"}
          onClick={() =>
            updateField("isVisible", !settings.isVisible)
          }
        >
          {settings.isVisible ? <FiEye /> : <FiEyeOff />}
          {settings.isVisible ? "Visible" : "Hidden"}
        </button>
      </div>

      <div className="about-editor-field">
        <label>Section label</label>
        <input
          type="text"
          maxLength={100}
          value={settings.eyebrow || ""}
          onChange={(event) =>
            updateField("eyebrow", event.target.value)
          }
          placeholder="ABOUT US"
        />
      </div>

      <div className="about-editor-field">
        <label>Section title</label>
        <input
          type="text"
          maxLength={180}
          value={settings.title || ""}
          onChange={(event) =>
            updateField("title", event.target.value)
          }
          placeholder="Discover Our Journey"
        />
      </div>

      <div className="about-editor-field">
        <label>Section description</label>
        <textarea
          maxLength={2000}
          rows={5}
          value={settings.description || ""}
          onChange={(event) =>
            updateField("description", event.target.value)
          }
          placeholder="Write a short introduction about your institute..."
        />
        <small>
          {(settings.description || "").length}/2000 characters
        </small>
      </div>

      <hr />

      <h3>Primary Image</h3>
      {renderImageControl("primary", "Left-side image")}

      <hr />

      <h3>About Section Tabs</h3>
      <p className="about-editor-help">
        Exactly three tabs are available. You can edit their
        labels and rich-text content.
      </p>

      <div className="about-editor-tabs">
        {settings.tabs.map((tab) => (
          <button
            type="button"
            key={tab.key}
            className={
              activeTab === tab.key ? "active" : ""
            }
            onClick={() => setActiveTab(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTabData && (
        <div className="about-editor-tab-content">
          <div className="about-editor-field">
            <label>Tab label</label>
            <input
              type="text"
              maxLength={60}
              value={activeTabData.label}
              onChange={(event) =>
                updateTab(
                  activeTab,
                  "label",
                  event.target.value
                )
              }
            />
          </div>

          <div className="about-editor-field">
            <label>{activeTabData.label} content</label>
            <RichTextEditor
              value={activeTabData.contentHtml || ""}
              onChange={(value) =>
                updateTab(activeTab, "contentHtml", value)
              }
              placeholder={`Write your ${activeTabData.label} content...`}
            />
          </div>
        </div>
      )}

      <hr />

      <h3>Secondary Image</h3>
      {renderImageControl("secondary", "Bottom-right image")}

      <div className="about-editor-field">
        <label>Secondary image description</label>
        <textarea
          rows={3}
          maxLength={1000}
          value={settings.secondaryImageDescription || ""}
          onChange={(event) =>
            updateField(
              "secondaryImageDescription",
              event.target.value
            )
          }
          placeholder="Describe the image..."
        />
      </div>

      <hr />

      <h3>Experience Information</h3>

      <div className="about-editor-field">
        <label>Experience value</label>
        <input
          type="number"
          min="0"
          max="100"
          step="1"
          value={settings.experienceValue ?? 0}
          onChange={(event) =>
            updateField(
              "experienceValue",
              event.target.value === ""
                ? ""
                : Number(event.target.value)
            )
          }
        />
      </div>

      <div className="about-editor-field">
        <label>Experience suffix</label>
        <input
          type="text"
          maxLength={20}
          value={settings.experienceSuffix || ""}
          onChange={(event) =>
            updateField("experienceSuffix", event.target.value)
          }
          placeholder="+"
        />
      </div>

      <div className="about-editor-field">
        <label>Experience label</label>
        <input
          type="text"
          maxLength={100}
          value={settings.experienceLabel || ""}
          onChange={(event) =>
            updateField("experienceLabel", event.target.value)
          }
          placeholder="Years of Experience"
        />
      </div>

      <div className="about-editor-note">
        <FiInfo />
        <span>
          Use the Website Editor's Save Draft button to save all
          About Section changes. Image uploads are stored first;
          their references are saved with the draft.
        </span>
      </div>
    </div>
  );
};

export default AboutSectionControls;
