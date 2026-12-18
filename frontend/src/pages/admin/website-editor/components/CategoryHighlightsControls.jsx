import { useRef, useState } from "react";

import {
  FiPlus,
  FiImage,
  FiTrash2,
  FiUpload,
  FiChevronUp,
  FiChevronDown,
  FiEye,
  FiEyeOff,
  FiInfo,
  FiArrowUp,
  FiArrowDown,
} from "react-icons/fi";

import { getAssetUrl } from "../../../../utils/assetUrl";
import notification from "../../../../utils/notification";
import "./CategoryHighlights.css"

const MAX_ITEMS = 8;
const TITLE_MAX = 60;
const DESC_MAX = 150;
const MAX_FILE_SIZE = 8 * 1024 * 1024;
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

const createItem = () => ({
  key: `highlight-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  title: "",
  description: "",
  iconUrl: "",
  iconVersion: "",
  isVisible: true,
});

export default function CategoryHighlightsControls({
  items = [],
  onChange,
  onUploadIcon,
}) {
  const [uploadingKey, setUploadingKey] = useState("");
  const [openKey, setOpenKey] = useState("");
  const inputRefs = useRef({});

  const toggleOpen = (key) => {
    setOpenKey((current) => (current === key ? "" : key));
  };

  const updateItem = (key, field, value) => {
    onChange(
      items.map((item) =>
        item.key === key ? { ...item, [field]: value } : item
      )
    );
  };

  const addItem = () => {
    if (items.length >= MAX_ITEMS) {
      notification.warning(`You can add a maximum of ${MAX_ITEMS} highlights.`);
      return;
    }
    const newItem = createItem();
    onChange([...items, newItem]);
    setOpenKey(newItem.key);
  };

  const deleteItem = (key) => {
    onChange(items.filter((item) => item.key !== key));
    if (openKey === key) setOpenKey("");
  };

  const moveItem = (index, direction) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= items.length) return;

    const nextItems = [...items];
    [nextItems[index], nextItems[nextIndex]] = [
      nextItems[nextIndex],
      nextItems[index],
    ];
    onChange(nextItems);
  };

  const handleIconUpload = async (event, item) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) return;

    if (!ALLOWED_TYPES.includes(file.type)) {
      notification.warning("Choose a JPG, PNG or WEBP icon image.");
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      notification.warning("Icon image must be 8 MB or smaller.");
      return;
    }

    setUploadingKey(item.key);

    try {
      const uploaded = await onUploadIcon(file);

      if (!uploaded?.iconUrl || !uploaded?.iconVersion) {
        throw new Error("The uploaded icon response was incomplete.");
      }

      onChange(
        items.map((current) =>
          current.key === item.key
            ? {
                ...current,
                iconUrl: uploaded.iconUrl,
                iconVersion: uploaded.iconVersion,
              }
            : current
        )
      );
    } catch (error) {
      notification.error(error?.message || "Unable to upload highlight icon.");
    } finally {
      setUploadingKey("");
    }
  };

  return (
    <div className="we-category-controls">
      {/* Header */}
      <div className="we-category-intro">
        <div>
          <h4>Category Highlights</h4>
          {/* <p>Highlights strip shown below the homepage banner.</p> */}
        </div>
        <span className="we-category-count">
          {items.length} / {MAX_ITEMS}
        </span>
      </div>

      {/* <div className="we-category-note">
        <FiInfo />
        <span>
          Use square PNG or WEBP icons with a transparent background for the
          best result.
        </span>
      </div> */}

      {/* Cards */}
      <div className="we-category-list">
        {items.map((item, index) => {
          const isHidden = item.isVisible === false;
          const isUploading = uploadingKey === item.key;
          const isOpen = openKey === item.key;

          return (
            <div
              className={`we-category-card${isOpen ? " is-open" : ""}${
                isHidden ? " is-hidden" : ""
              }`}
              key={item.key}
            >
              {/* Header row */}
              <div className="we-category-card-heading">
                <button
                  type="button"
                  className="we-category-card-toggle"
                  aria-expanded={isOpen}
                  onClick={() => toggleOpen(item.key)}
                >
                  <span className="we-category-thumb">
                    {item.iconUrl ? (
                      <img
                        src={getAssetUrl(item.iconUrl)}
                        alt={`${item.title || "Highlight"} icon`}
                      />
                    ) : (
                      <FiImage />
                    )}
                    <span className="we-category-index">{index + 1}</span>
                  </span>

                  <span className="we-category-summary">
                    <strong>{item.title?.trim() || `Highlight ${index + 1}`}</strong>
                    <small>
                      {item.description?.trim() ||
                        (item.iconUrl ? "No description" : "No icon, no description")}
                    </small>
                  </span>
                </button>

                <div className="we-category-card-actions">
                  <button
                    type="button"
                    title="Move up"
                    aria-label={`Move highlight ${index + 1} up`}
                    disabled={index === 0 || isUploading}
                    onClick={() => moveItem(index, -1)}
                  >
                    <FiArrowUp />
                  </button>

                  <button
                    type="button"
                    title="Move down"
                    aria-label={`Move highlight ${index + 1} down`}
                    disabled={index === items.length - 1 || isUploading}
                    onClick={() => moveItem(index, 1)}
                  >
                    <FiArrowDown />
                  </button>

                  <button
                    type="button"
                    className={isHidden ? "is-off" : ""}
                    title={isHidden ? "Show highlight" : "Hide highlight"}
                    aria-label={`${isHidden ? "Show" : "Hide"} highlight ${index + 1}`}
                    onClick={() => updateItem(item.key, "isVisible", isHidden)}
                  >
                    {isHidden ? <FiEyeOff /> : <FiEye />}
                  </button>

                  <span className="we-category-divider" />

                  <button
                    type="button"
                    className="we-category-chevron"
                    title={isOpen ? "Collapse" : "Expand"}
                    aria-label={isOpen ? "Collapse highlight" : "Expand highlight"}
                    onClick={() => toggleOpen(item.key)}
                  >
                    {isOpen ? <FiChevronUp /> : <FiChevronDown />}
                  </button>
                </div>
              </div>

              {/* Expanded content */}
              {isOpen && (
                <div className="we-category-card-body">
                  <div className="we-category-icon-row">
                    <div className="we-category-icon-preview">
                      {item.iconUrl ? (
                        <img
                          src={getAssetUrl(item.iconUrl)}
                          alt={`${item.title || "Highlight"} icon`}
                        />
                      ) : (
                        <FiImage />
                      )}
                    </div>

                    <div className="we-category-icon-upload">
                      <strong>Icon</strong>
                      <span>JPG, PNG or WEBP · up to 8 MB</span>
                    </div>

                    <button
                      type="button"
                      className="we-category-upload-btn"
                      disabled={isUploading}
                      onClick={() => inputRefs.current[item.key]?.click()}
                    >
                      <FiUpload />
                      {isUploading
                        ? "Uploading…"
                        : item.iconUrl
                          ? "Replace"
                          : "Upload"}
                    </button>

                    <input
                      ref={(node) => {
                        inputRefs.current[item.key] = node;
                      }}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      hidden
                      onChange={(event) => handleIconUpload(event, item)}
                    />
                  </div>

                  <label className="we-control-field">
                    <span className="we-control-label">
                      Title
                      <em>
                        {(item.title || "").length}/{TITLE_MAX}
                      </em>
                    </span>
                    <input
                      type="text"
                      maxLength={TITLE_MAX}
                      value={item.title || ""}
                      placeholder="e.g. Daily Live"
                      onChange={(event) =>
                        updateItem(item.key, "title", event.target.value)
                      }
                    />
                  </label>

                  <label className="we-control-field">
                    <span className="we-control-label">
                      Description
                      <em>
                        {(item.description || "").length}/{DESC_MAX}
                      </em>
                    </span>
                    <input
                      type="text"
                      maxLength={DESC_MAX}
                      value={item.description || ""}
                      placeholder="e.g. Interactive classes"
                      onChange={(event) =>
                        updateItem(item.key, "description", event.target.value)
                      }
                    />
                  </label>

                  {isHidden && (
                    <div className="we-category-hidden-note">
                      <FiEyeOff />
                      This highlight is hidden from the preview.
                    </div>
                  )}

                  <div className="we-category-card-footer">
                    <button
                      type="button"
                      className="danger"
                      disabled={isUploading}
                      onClick={() => deleteItem(item.key)}
                    >
                      <FiTrash2 />
                      Delete highlight
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {items.length === 0 && (
        <div className="we-category-empty">
          <FiImage />
          <strong>No highlights yet</strong>
          <span>Add a highlight to show it below the homepage banner.</span>
        </div>
      )}

      <button
        type="button"
        className="we-category-add-button"
        disabled={items.length >= MAX_ITEMS}
        onClick={addItem}
      >
        <FiPlus />
        Add Highlight
      </button>
    </div>
  );
}