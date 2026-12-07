
import { useEffect, useMemo, useState } from "react";
import {
  FiSearch,
  FiPlus,
  FiUser,
  FiBookOpen,
  FiAward,
  FiBarChart2,
  FiImage,
  FiUpload,
  FiRefreshCw,
} from "react-icons/fi";

import instituteSettingsService from "../../../services/instituteSettingsService";
import api from "../../../services/api";
import notification from "../../../utils/notification";

import "./DynamicCertificateFields.css";

const FIELD_GROUPS = [
  {
    title: "Institute Details",
    icon: FiBookOpen,
    fields: [
      {
        label: "Institute Name",
        token: "{{institute.name}}",
        description: "Institute display name",
      },
      {
        label: "Legal Name",
        token: "{{institute.legalName}}",
        description: "Registered legal name",
      },
      {
        label: "Institute Address",
        token: "{{institute.address}}",
        description: "Complete institute address",
      },
      {
        label: "City",
        token: "{{institute.city}}",
        description: "Institute city",
      },
      {
        label: "State",
        token: "{{institute.state}}",
        description: "Institute state",
      },
      {
        label: "Postal Code",
        token: "{{institute.postalCode}}",
        description: "Institute postal code",
      },
      {
        label: "Country",
        token: "{{institute.country}}",
        description: "Institute country",
      },
    ],
  },
  {
    title: "Institute Branding Images",
    icon: FiImage,
    fields: [
      {
        label: "Institute Logo",
        token: "{{institute.logo}}",
        description: "Institute logo image",
      },
      {
        label: "Controller Signature",
        token: "{{institute.controllerSignature}}",
        description: "Examination controller signature",
      },
      {
        label: "Owner Signature",
        token: "{{institute.ownerSignature}}",
        description: "Institute owner signature",
      },
    ],
  },
  {
    title: "Authorized Person",
    icon: FiAward,
    fields: [
      {
        label: "Controller Name",
        token: "{{institute.controllerName}}",
        description: "Authorized examination controller",
      },
      {
        label: "Controller Designation",
        token: "{{institute.controllerDesignation}}",
        description: "Controller's designation",
      },
      {
        label: "Owner Name",
        token: "{{institute.ownerName}}",
        description: "Institute owner name",
      },
    ],
  },
  {
    title: "Student Details",
    icon: FiUser,
    fields: [
      {
        label: "Student Name",
        token: "{{student.name}}",
        description: "Full student name",
      },
      {
        label: "Roll Number",
        token: "{{student.rollNo}}",
        description: "Student roll number",
      },
      {
        label: "Student Photo",
        token: "{{student.photo}}",
        description: "Student photograph",
      },
      {
        label: "Student Signature",
        token: "{{student.signature}}",
        description: "Student signature image",
      },
    ],
  },
  {
    title: "Course Details",
    icon: FiBookOpen,
    fields: [
      {
        label: "Course Name",
        token: "{{course.name}}",
        description: "Course title",
      },
      {
        label: "Course Duration",
        token: "{{course.duration}}",
        description: "Course duration",
      },
    ],
  },
  {
    title: "Certificate Details",
    icon: FiAward,
    fields: [
      {
        label: "Certificate Number",
        token: "{{certificate.number}}",
        description: "Unique certificate number",
      },
      {
        label: "Issue Date",
        token: "{{certificate.issueDate}}",
        description: "Certificate issue date",
      },
    ],
  },
  {
    title: "Result Details",
    icon: FiBarChart2,
    fields: [
      {
        label: "Total Marks",
        token: "{{result.totalMarks}}",
        description: "Maximum marks",
      },
      {
        label: "Obtained Marks",
        token: "{{result.obtainedMarks}}",
        description: "Student obtained marks",
      },
      {
        label: "Percentage",
        token: "{{result.percentage}}",
        description: "Result percentage",
      },
      {
        label: "Grade",
        token: "{{result.grade}}",
        description: "Result grade",
      },
      {
        label: "Pass / Fail Status",
        token: "{{result.status}}",
        description: "Published result status",
      },
    ],
  },
];

const BRAND_ASSETS = [
  {
    key: "logoUrl",
    label: "Institute Logo",
    type: "logo",
    accept: "image/jpeg,image/png,image/webp",
  },
  {
    key: "controllerSignatureUrl",
    label: "Controller Signature",
    type: "controllerSignature",
    accept: "image/jpeg,image/png,image/webp",
  },
  {
    key: "ownerSignatureUrl",
    label: "Owner Signature",
    type: "ownerSignature",
    accept: "image/jpeg,image/png,image/webp",
  },
];

const getAssetUrl = (assetPath) => {
  if (!assetPath) return "";

  if (/^https?:\/\//i.test(assetPath)) {
    return assetPath;
  }

  const baseUrl = (
    api.defaults.baseURL || "http://localhost:5000/api"
  ).replace(/\/api\/?$/, "");

  return `${baseUrl}${assetPath.startsWith("/") ? "" : "/"}${assetPath}`;
};

export default function DynamicCertificateFields({
  onInsert,
  disabled = false,
}) {
  const [search, setSearch] = useState("");
  const [settings, setSettings] = useState(null);
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [uploadingAsset, setUploadingAsset] = useState("");

  const loadSettings = async () => {
    try {
      setLoadingSettings(true);

      const data = await instituteSettingsService.getSettings();

      setSettings(data || {});
    } catch (error) {
      notification.error(
        error?.response?.data?.message ||
          "Unable to load institute branding settings."
      );
    } finally {
      setLoadingSettings(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const filteredGroups = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) return FIELD_GROUPS;

    return FIELD_GROUPS
      .map((group) => ({
        ...group,
        fields: group.fields.filter((field) =>
          [
            field.label,
            field.token,
            field.description,
            group.title,
          ]
            .join(" ")
            .toLowerCase()
            .includes(query)
        ),
      }))
      .filter((group) => group.fields.length > 0);
  }, [search]);

  const handleInsert = (field) => {
    if (disabled || typeof onInsert !== "function") return;

    onInsert(field.token, field);
  };

  const handleAssetUpload = async (asset, event) => {
    const file = event.target.files?.[0];

    event.target.value = "";

    if (!file) return;

    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
    ];

    if (!allowedTypes.includes(file.type)) {
      notification.warning("Choose a JPG, PNG, or WEBP image.");
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      notification.warning("Image must be 2 MB or smaller.");
      return;
    }

    setUploadingAsset(asset.key);

    try {
      let updatedSettings;

      if (asset.type === "logo") {
        updatedSettings =
          await instituteSettingsService.uploadLogo(file);
      } else {
        updatedSettings =
          await instituteSettingsService.uploadAsset(
            asset.type,
            file
          );
      }

      setSettings((previous) => ({
        ...(previous || {}),
        ...(updatedSettings || {}),
      }));

      notification.success(`${asset.label} uploaded successfully.`);
    } catch (error) {
      notification.error(
        error?.response?.data?.message ||
          error?.message ||
          `Unable to upload ${asset.label.toLowerCase()}.`
      );
    } finally {
      setUploadingAsset("");
    }
  };

  const getAssetValue = (asset) => {
    return settings?.[asset.key] || "";
  };

  return (
    <section className="dcf-panel">
      <div className="dcf-heading">
        <div>
          <h3>Dynamic Fields</h3>
          <p>Insert automatic certificate values</p>
        </div>

        <span className="dcf-count">
          {FIELD_GROUPS.reduce(
            (total, group) => total + group.fields.length,
            0
          )}
        </span>
      </div>

      <div className="dcf-search">
        <FiSearch />

        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search dynamic fields..."
          aria-label="Search dynamic certificate fields"
        />
      </div>

      <div className="dcf-branding">
        <div className="dcf-branding-heading">
          <div>
            <strong>Institute Branding Assets</strong>
            <small>Manage certificate images</small>
          </div>

          <button
            type="button"
            className="dcf-refresh"
            onClick={loadSettings}
            disabled={loadingSettings || disabled}
            title="Refresh branding settings"
          >
            <FiRefreshCw />
          </button>
        </div>

        {loadingSettings ? (
          <p className="dcf-status">Loading branding assets...</p>
        ) : (
          <div className="dcf-assets">
            {BRAND_ASSETS.map((asset) => {
              const value = getAssetValue(asset);

              return (
                <div className="dcf-asset" key={asset.key}>
                  <div className="dcf-asset-preview">
                    {value ? (
                      <img
                        src={getAssetUrl(value)}
                        alt={asset.label}
                      />
                    ) : (
                      <FiImage />
                    )}
                  </div>

                  <div className="dcf-asset-info">
                    <strong>{asset.label}</strong>

                    <small>
                      {value ? "Uploaded" : "Not uploaded"}
                    </small>

                    <label className="dcf-upload-button">
                      <FiUpload />
                      {uploadingAsset === asset.key
                        ? "Uploading..."
                        : "Upload"}

                      <input
                        type="file"
                        accept={asset.accept}
                        hidden
                        disabled={
                          disabled ||
                          loadingSettings ||
                          Boolean(uploadingAsset)
                        }
                        onChange={(event) =>
                          handleAssetUpload(asset, event)
                        }
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <p className="dcf-branding-note">
          Uploads are saved in the existing institute settings.
          They are not shared between institutes.
        </p>
      </div>

      <div className="dcf-groups">
        {filteredGroups.length === 0 ? (
          <div className="dcf-empty">
            No matching fields found.
          </div>
        ) : (
          filteredGroups.map((group) => {
            const GroupIcon = group.icon;

            return (
              <div className="dcf-group" key={group.title}>
                <div className="dcf-group-title">
                  <GroupIcon />
                  <span>{group.title}</span>
                </div>

                <div className="dcf-fields">
                  {group.fields.map((field) => (
                    <button
                      type="button"
                      className="dcf-field"
                      key={field.token}
                      disabled={disabled}
                      onClick={() => handleInsert(field)}
                      title={`Insert ${field.token}`}
                    >
                      <span className="dcf-field-info">
                        <strong>{field.label}</strong>
                        <small>{field.token}</small>
                      </span>

                      <FiPlus className="dcf-add-icon" />
                    </button>
                  ))}
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="dcf-help">
        Select a field to insert its placeholder into the
        certificate canvas. You can move, resize and style it
        like normal text. Real values and images will be
        resolved in the certificate preview phase.
      </div>
    </section>
  );
}
