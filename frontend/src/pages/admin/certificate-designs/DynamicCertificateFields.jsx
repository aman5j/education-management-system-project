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
  FiChevronDown,
  FiChevronRight,
} from "react-icons/fi";

import instituteSettingsService from "../../../services/instituteSettingsService";
import api from "../../../services/api";
import notification from "../../../utils/notification";
import { isImageToken } from "./certificateCanvasUtils.js";

import "./DynamicCertificateFields.css";

const f = (label, key, description) => ({
  label,
  token: `{{${key}}}`,
  description,
});

const FIELD_GROUPS = [
  {
    title: "Student Details",
    icon: FiUser,
    fields: [
      f("Student Name", "student.name", "Full student name"),
      f("Roll Number", "student.rollNo", "Student roll number"),
      f("Student Photo", "student.photo", "Student photograph"),
      f("Student Signature", "student.signature", "Student signature image"),
    ],
  },
  {
    title: "Course Details",
    icon: FiBookOpen,
    fields: [
      f("Course Name", "course.name", "Course title"),
      f("Course Duration", "course.duration", "Course duration"),
    ],
  },
  {
    title: "Certificate Details",
    icon: FiAward,
    fields: [
      f("Certificate Number", "certificate.number", "Unique certificate number"),
      f("Issue Date", "certificate.issueDate", "Certificate issue date"),
      f("Verification QR Code", "certificate.qr", "Scannable QR that opens the public verification page"),
      f("Verification Code", "certificate.verificationCode", "Certificate verification code"),
      f("Verification URL", "certificate.verificationUrl", "Public verification web address"),
    ],
  },
  {
    title: "Result Details",
    icon: FiBarChart2,
    fields: [
      f("Total Marks", "result.totalMarks", "Maximum marks"),
      f("Obtained Marks", "result.obtainedMarks", "Student obtained marks"),
      f("Percentage", "result.percentage", "Result percentage"),
      f("Grade", "result.grade", "Result grade"),
      f("Pass / Fail Status", "result.status", "Published result status"),
    ],
  },
  {
    title: "Institute Details",
    icon: FiBookOpen,
    fields: [
      f("Institute Name", "institute.name", "Institute display name"),
      f("Legal Name", "institute.legalName", "Registered legal name"),
      f("Institute Address", "institute.address", "Complete institute address"),
      f("City", "institute.city", "Institute city"),
      f("State", "institute.state", "Institute state"),
      f("Postal Code", "institute.postalCode", "Institute postal code"),
      f("Country", "institute.country", "Institute country"),
    ],
  },
  {
    title: "Institute Branding Images",
    icon: FiImage,
    fields: [
      f("Institute Logo", "institute.logo", "Institute logo image"),
      f(
        "Controller Signature",
        "institute.controllerSignature",
        "Examination controller signature"
      ),
      f("Owner Signature", "institute.ownerSignature", "Institute owner signature"),
    ],
  },
  {
    title: "Authorized Person",
    icon: FiAward,
    fields: [
      f(
        "Controller Name",
        "institute.controllerName",
        "Authorized examination controller"
      ),
      f(
        "Controller Designation",
        "institute.controllerDesignation",
        "Controller's designation"
      ),
      f("Owner Name", "institute.ownerName", "Institute owner name"),
    ],
  },
];

const BRAND_ASSETS = [
  { key: "logoUrl", label: "Institute Logo", type: "logo" },
  {
    key: "controllerSignatureUrl",
    label: "Controller Signature",
    type: "controllerSignature",
  },
  { key: "ownerSignatureUrl", label: "Owner Signature", type: "ownerSignature" },
].map((asset) => ({
  ...asset,
  accept: "image/jpeg,image/png,image/webp",
}));

const getAssetUrl = (assetPath) => {
  if (!assetPath) return "";

  if (/^https?:\/\//i.test(assetPath)) return assetPath;

  const baseUrl = (api.defaults.baseURL || "http://localhost:5000/api").replace(
    /\/api\/?$/,
    ""
  );

  return `${baseUrl}${assetPath.startsWith("/") ? "" : "/"}${assetPath}`;
};

const TOTAL_FIELDS = FIELD_GROUPS.reduce(
  (total, group) => total + group.fields.length,
  0
);

export default function DynamicCertificateFields({
  onInsert,
  disabled = false,
}) {
  const [search, setSearch] = useState("");
  const [settings, setSettings] = useState(null);
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [uploadingAsset, setUploadingAsset] = useState("");
  const [brandingOpen, setBrandingOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState(
    () => new Set(["Student Details", "Course Details"])
  );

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

  const query = search.trim().toLowerCase();

  const filteredGroups = useMemo(() => {
    if (!query) return FIELD_GROUPS;

    return FIELD_GROUPS.map((group) => ({
      ...group,
      fields: group.fields.filter((field) =>
        [field.label, field.token, field.description, group.title]
          .join(" ")
          .toLowerCase()
          .includes(query)
      ),
    })).filter((group) => group.fields.length > 0);
  }, [query]);

  const toggleGroup = (title) => {
    setOpenGroups((current) => {
      const next = new Set(current);

      if (next.has(title)) next.delete(title);
      else next.add(title);

      return next;
    });
  };

  const handleInsert = (field) => {
    if (disabled || typeof onInsert !== "function") return;

    onInsert(field.token, field);
  };

  const handleAssetUpload = async (asset, event) => {
    const file = event.target.files?.[0];

    event.target.value = "";

    if (!file) return;

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      notification.warning("Choose a JPG, PNG, or WEBP image.");
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      notification.warning("Image must be 2 MB or smaller.");
      return;
    }

    setUploadingAsset(asset.key);

    try {
      const updatedSettings =
        asset.type === "logo"
          ? await instituteSettingsService.uploadLogo(file)
          : await instituteSettingsService.uploadAsset(asset.type, file);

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

  return (
    <section className="dcf-panel">
      <div className="dcf-heading">
        <div>
          <h3>Dynamic fields</h3>
          <p>Click a field to add it to the certificate</p>
        </div>

        <span className="dcf-count">{TOTAL_FIELDS}</span>
      </div>

      <div className="dcf-search">
        <FiSearch />

        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search fields..."
          aria-label="Search dynamic certificate fields"
        />
      </div>

      <div className="dcf-groups">
        {filteredGroups.length === 0 ? (
          <div className="dcf-empty">No matching fields found.</div>
        ) : (
          filteredGroups.map((group) => {
            const GroupIcon = group.icon;
            const expanded = Boolean(query) || openGroups.has(group.title);
            const Chevron = expanded ? FiChevronDown : FiChevronRight;

            return (
              <div className="dcf-group" key={group.title}>
                <button
                  type="button"
                  className="dcf-group-title"
                  onClick={() => toggleGroup(group.title)}
                  aria-expanded={expanded}
                >
                  <GroupIcon />
                  <span>{group.title}</span>
                  <Chevron className="dcf-chevron" />
                </button>

                {expanded && (
                  <div className="dcf-fields">
                    {group.fields.map((field) => (
                      <button
                        type="button"
                        className="dcf-field"
                        key={field.token}
                        disabled={disabled}
                        onClick={() => handleInsert(field)}
                        title={`Add ${field.label}`}
                      >
                        <span className="dcf-field-info">
                          <strong>
                            {field.label}
                            {isImageToken(field.token) && (
                              <em className="dcf-badge">Image box</em>
                            )}
                          </strong>
                          <small>{field.token}</small>
                        </span>

                        <FiPlus className="dcf-add-icon" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="dcf-branding">
        <button
          type="button"
          className="dcf-branding-heading dcf-branding-toggle"
          onClick={() => setBrandingOpen((value) => !value)}
          aria-expanded={brandingOpen}
        >
          <span>
            <strong>Logo and signatures</strong>
            <small>Upload the images used by image fields</small>
          </span>

          {brandingOpen ? <FiChevronDown /> : <FiChevronRight />}
        </button>

        {brandingOpen && (
          <>
            <div className="dcf-branding-actions">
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
              <p className="dcf-status">Loading images...</p>
            ) : (
              <div className="dcf-assets">
                {BRAND_ASSETS.map((asset) => {
                  const value = settings?.[asset.key] || "";

                  return (
                    <div className="dcf-asset" key={asset.key}>
                      <div className="dcf-asset-preview">
                        {value ? (
                          <img src={getAssetUrl(value)} alt={asset.label} />
                        ) : (
                          <FiImage />
                        )}
                      </div>

                      <div className="dcf-asset-info">
                        <strong>{asset.label}</strong>
                        <small>{value ? "Uploaded" : "Not uploaded"}</small>

                        <label className="dcf-upload-button">
                          <FiUpload />
                          {uploadingAsset === asset.key
                            ? "Uploading..."
                            : value
                              ? "Replace"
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
              Saved in your institute settings. Not shared with other
              institutes.
            </p>
          </>
        )}
      </div>

      <div className="dcf-help">
        Text fields can be moved, resized and styled like normal text. Image
        fields are boxes: resize the box to set the image size. Real values are
        filled in when you use "Preview with Student Data".
      </div>
    </section>
  );
}