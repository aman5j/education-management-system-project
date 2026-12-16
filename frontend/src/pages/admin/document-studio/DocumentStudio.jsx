import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  FiAward,
  FiChevronDown,
  FiCopy,
  FiEdit2,
  FiFileText,
  FiInfo,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiStar,
  FiToggleLeft,
  FiToggleRight,
  FiTrash2,
} from "react-icons/fi";

import documentDesignService from "../../../services/documentDesignService";
import certificateDesignService from "../../../services/certificateDesignService";
import { getDocumentTypes } from "../../../document-studio/registry/documentTypes";
import "./DocumentStudio.css";

/* -------------------------------------------------------------------------- */
/*  Constants                                                                 */
/* -------------------------------------------------------------------------- */

const DOCUMENT_TYPES = getDocumentTypes();

const INITIAL_FORM = {
  documentType: "paymentReceipt",
  name: "",
  description: "",
  orientation: "portrait",
};

const SUCCESS_TIMEOUT_MS = 4000;
const SKELETON_GROUPS = [4, 3];

// Preview frame (SVG units). The design "sheet" is fitted inside it.
const FRAME_W = 400;
const FRAME_H = 230;
const FRAME_PADDING = 16;
const FALLBACK_CANVAS = { width: 794, height: 1123 };

/** Document types that are picked up automatically for downloads. */
const DEFAULT_USAGE_LABELS = {
  paymentReceipt: { plural: "Payment Receipts", download: "receipts" },
  admissionForm: { plural: "Admission Forms", download: "admission forms" },
  studentIdCard: { plural: "Student ID Cards", download: "ID cards" },
  hallTicket: { plural: "Hall Tickets", download: "hall tickets" },
};

/* -------------------------------------------------------------------------- */
/*  Service layer: one place that routes to the correct backend               */
/* -------------------------------------------------------------------------- */

const designApi = {
  certificate: {
    duplicate: (id) => certificateDesignService.duplicate(id),
    updateStatus: (id, status) =>
      certificateDesignService.updateStatus(id, status),
    setDefault: (id) => certificateDesignService.setDefault(id),
    remove: (id) => certificateDesignService.delete(id),
  },
  generic: {
    duplicate: (id) => documentDesignService.duplicateDesign(id),
    updateStatus: (id, status) =>
      documentDesignService.updateStatus(id, status),
    setDefault: (id) => documentDesignService.setDefault(id),
    remove: (id) => documentDesignService.deleteDesign(id),
  },
};

const getApi = (design) => designApi[design.source] || designApi.generic;

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                   */
/* -------------------------------------------------------------------------- */

const getErrorMessage = (error) =>
  error?.response?.data?.message ||
  error?.message ||
  "Something went wrong. Please try again.";

const extractList = (response) => {
  if (Array.isArray(response)) return response;
  if (Array.isArray(response?.data)) return response.data;
  if (Array.isArray(response?.data?.data)) return response.data.data;
  return [];
};

const normalizeCertificate = (design) => ({
  ...design,
  id: String(design.id || design._id),
  documentType: "certificate",
  documentTypeLabel: "Certificate",
  source: "certificate",
});

const normalizeGenericDesign = (design) => ({
  ...design,
  id: String(design.id || design._id),
  source: "generic",
  documentTypeLabel:
    DOCUMENT_TYPES.find((type) => type.id === design.documentType)?.label ||
    design.documentType,
});

const pluralize = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

const getDefaultBadgeLabel = (documentType) => {
  const usage = DEFAULT_USAGE_LABELS[documentType];
  return usage ? `Default for ${usage.plural}` : "Default";
};

const getDefaultSuccessMessage = (design) => {
  const usage = DEFAULT_USAGE_LABELS[design.documentType];
  return usage
    ? `"${design.name}" is now the default for ${usage.plural} and will be used when downloading ${usage.download}.`
    : "Default design updated successfully.";
};

/** Returns the helper text for downloadable document types (shown as a tooltip). */
const getUsageNote = (design) => {
  if (!DEFAULT_USAGE_LABELS[design.documentType]) return null;

  const isActive = design.status === "Active";
  const isActiveDefault = isActive && design.isDefault;
  const label = design.documentTypeLabel;

  if (design.documentType === "hallTicket") {
    if (isActiveDefault) {
      return "Active and default: real-data preview and PDF download are available. Official QR issuance is pending.";
    }
    return isActive
      ? "Active template: real-data preview is available. Select Set Default to use it for Hall Ticket PDF downloads (official QR issuance pending)."
      : "Draft template: real-data preview is available. Activate it and Set Default to use it for Hall Ticket PDF downloads (official QR issuance pending).";
  }

  if (isActiveDefault) return `Active and default: used for ${label} downloads.`;
  return isActive
    ? `Active template: select Set Default to use it for ${label} downloads.`
    : `Draft template: activate it and Set Default to use it for ${label} downloads.`;
};

/** Default first, then Active before Draft, then alphabetical. */
const compareDesigns = (a, b) => {
  if (Boolean(a.isDefault) !== Boolean(b.isDefault)) return a.isDefault ? -1 : 1;
  if (a.status !== b.status) return a.status === "Active" ? -1 : 1;
  return String(a.name || "").localeCompare(String(b.name || ""));
};

/* -------------------------------------------------------------------------- */
/*  Design preview (renders the saved layout as a real mini thumbnail)        */
/* -------------------------------------------------------------------------- */

const getPreviewObjects = (design) => {
  let fabric = design.layout?.fabric ?? design.layout;

  if (typeof fabric === "string") {
    try {
      fabric = JSON.parse(fabric);
    } catch {
      return [];
    }
  }

  return Array.isArray(fabric?.objects) ? fabric.objects : [];
};

const getPreviewImageUrl = (design) =>
  design.thumbnail ||
  design.thumbnailUrl ||
  design.previewImage ||
  design.previewUrl ||
  "";

const paint = (value, fallback = "none") =>
  typeof value === "string" && value ? value : fallback;

const renderPreviewObject = (object, index) => {
  if (!object || object.visible === false) return null;

  const scaleX = object.scaleX ?? 1;
  const scaleY = object.scaleY ?? 1;
  const width = (object.width || 0) * scaleX;
  const height = (object.height || 0) * scaleY;

  let x = object.left || 0;
  let y = object.top || 0;
  const pivotX = x;
  const pivotY = y;

  if (object.originX === "center") x -= width / 2;
  else if (object.originX === "right") x -= width;
  if (object.originY === "center") y -= height / 2;
  else if (object.originY === "bottom") y -= height;

  const shared = {
    key: index,
    opacity: object.opacity ?? 1,
    transform: object.angle
      ? `rotate(${object.angle} ${pivotX} ${pivotY})`
      : undefined,
  };

  switch (String(object.type || "").toLowerCase()) {
    case "rect":
      return (
        <rect
          {...shared}
          x={x}
          y={y}
          width={width}
          height={height}
          rx={object.rx || 0}
          fill={paint(object.fill)}
          stroke={paint(object.stroke)}
          strokeWidth={object.strokeWidth || 0}
        />
      );

    case "circle":
    case "ellipse":
      return (
        <ellipse
          {...shared}
          cx={x + width / 2}
          cy={y + height / 2}
          rx={width / 2}
          ry={height / 2}
          fill={paint(object.fill)}
          stroke={paint(object.stroke)}
          strokeWidth={object.strokeWidth || 0}
        />
      );

    case "line":
      return (
        <line
          {...shared}
          x1={x}
          y1={y}
          x2={x + width}
          y2={y + height}
          stroke={paint(object.stroke, "#94a3b8")}
          strokeWidth={Math.max(object.strokeWidth || 1, 1)}
        />
      );

    case "text":
    case "textbox":
    case "i-text":
    case "itext": {
      const fontSize = (object.fontSize || 16) * scaleY;
      const align = object.textAlign;
      const anchorX =
        align === "center" ? x + width / 2 : align === "right" ? x + width : x;
      const lines = String(object.text || "").split("\n").slice(0, 4);

      return (
        <text
          {...shared}
          x={anchorX}
          y={y + fontSize * 0.95}
          fontSize={fontSize}
          fontWeight={object.fontWeight}
          fontStyle={object.fontStyle}
          fontFamily={object.fontFamily}
          fill={paint(object.fill, "#0f172a")}
          textAnchor={
            align === "center" ? "middle" : align === "right" ? "end" : "start"
          }
        >
          {lines.map((line, lineIndex) => (
            <tspan key={lineIndex} x={anchorX} dy={lineIndex === 0 ? 0 : "1.2em"}>
              {line}
            </tspan>
          ))}
        </text>
      );
    }

    case "image":
      return object.src ? (
        <image
          {...shared}
          href={object.src}
          x={x}
          y={y}
          width={width}
          height={height}
          preserveAspectRatio="none"
        />
      ) : null;

    default:
      return width && height ? (
        <rect
          {...shared}
          x={x}
          y={y}
          width={width}
          height={height}
          fill="none"
          stroke="#cbd5e1"
          strokeDasharray="6 4"
        />
      ) : null;
  }
};

const DesignPreview = memo(function DesignPreview({ design }) {
  const [imageFailed, setImageFailed] = useState(false);

  const imageUrl = getPreviewImageUrl(design);
  const objects = useMemo(() => getPreviewObjects(design), [design]);

  if (imageUrl && !imageFailed) {
    return (
      <img
        className="ds-preview-img"
        src={imageUrl}
        alt=""
        loading="lazy"
        onError={() => setImageFailed(true)}
      />
    );
  }

  const canvasWidth = design.canvas?.width || FALLBACK_CANVAS.width;
  const canvasHeight = design.canvas?.height || FALLBACK_CANVAS.height;

  const scale = Math.min(
    (FRAME_W - FRAME_PADDING * 2) / canvasWidth,
    (FRAME_H - FRAME_PADDING * 2) / canvasHeight
  );
  const sheetWidth = canvasWidth * scale;
  const sheetHeight = canvasHeight * scale;
  const sheetX = (FRAME_W - sheetWidth) / 2;
  const sheetY = (FRAME_H - sheetHeight) / 2;

  const background =
    paint(design.layout?.backgroundColor, "") ||
    paint(design.layout?.fabric?.backgroundColor, "") ||
    "#ffffff";

  return (
    <svg
      className="ds-preview-svg"
      viewBox={`0 0 ${FRAME_W} ${FRAME_H}`}
      role="img"
      aria-label={`Preview of ${design.name}`}
    >
      {/* soft shadow behind the sheet */}
      <rect
        x={sheetX + 2}
        y={sheetY + 5}
        width={sheetWidth}
        height={sheetHeight}
        rx="3"
        fill="rgba(15, 23, 42, 0.16)"
      />

      <svg
        x={sheetX}
        y={sheetY}
        width={sheetWidth}
        height={sheetHeight}
        viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}
      >
        <rect width={canvasWidth} height={canvasHeight} fill={background} />

        {objects.length > 0 ? (
          objects.map(renderPreviewObject)
        ) : (
          // Blank design: neutral placeholder lines
          <g fill="#e2e8f0">
            <rect x={canvasWidth * 0.1} y={canvasHeight * 0.1} width={canvasWidth * 0.4} height={canvasHeight * 0.03} rx="6" fill="#c7d2fe" />
            <rect x={canvasWidth * 0.1} y={canvasHeight * 0.2} width={canvasWidth * 0.8} height={canvasHeight * 0.015} rx="4" />
            <rect x={canvasWidth * 0.1} y={canvasHeight * 0.25} width={canvasWidth * 0.7} height={canvasHeight * 0.015} rx="4" />
            <rect x={canvasWidth * 0.1} y={canvasHeight * 0.3} width={canvasWidth * 0.75} height={canvasHeight * 0.015} rx="4" />
            <rect x={canvasWidth * 0.1} y={canvasHeight * 0.42} width={canvasWidth * 0.8} height={canvasHeight * 0.2} rx="8" fill="#f1f5f9" />
          </g>
        )}
      </svg>
    </svg>
  );
});

/* -------------------------------------------------------------------------- */
/*  Skeleton loaders                                                          */
/* -------------------------------------------------------------------------- */

const SkeletonCard = () => (
  <div className="ds-design-card ds-skeleton-card" aria-hidden="true">
    <span className="ds-skeleton ds-skeleton-preview" />

    <div className="ds-card-body">
      <span className="ds-skeleton ds-skeleton-line ds-w-70" />
      <span className="ds-skeleton ds-skeleton-line ds-w-100" />
      <div className="ds-skeleton-chips">
        <span className="ds-skeleton ds-skeleton-chip" />
        <span className="ds-skeleton ds-skeleton-chip" />
      </div>
    </div>

    <div className="ds-design-actions">
      <span className="ds-skeleton ds-skeleton-button ds-skeleton-button-wide" />
      <span className="ds-skeleton ds-skeleton-mini" />
      <span className="ds-skeleton ds-skeleton-mini" />
      <span className="ds-skeleton ds-skeleton-mini" />
    </div>
  </div>
);

const LoadingSkeleton = () => (
  <div className="ds-groups" aria-busy="true" aria-live="polite">
    <span className="sr-only">Loading document designs…</span>

    {SKELETON_GROUPS.map((cardCount, groupIndex) => (
      <div className="ds-group" key={groupIndex} aria-hidden="true">
        <div className="ds-group-header">
          <div className="ds-group-title-wrap">
            <span className="ds-skeleton ds-skeleton-icon" />
            <div className="ds-skeleton-stack">
              <span className="ds-skeleton ds-skeleton-line ds-skeleton-title" />
              <span className="ds-skeleton ds-skeleton-line ds-skeleton-sub" />
            </div>
          </div>
        </div>

        <div className="ds-design-grid">
          {Array.from({ length: cardCount }, (_, index) => (
            <SkeletonCard key={index} />
          ))}
        </div>
      </div>
    ))}
  </div>
);

/* -------------------------------------------------------------------------- */
/*  Presentational components                                                 */
/* -------------------------------------------------------------------------- */

const Alert = ({ type, message, onClose }) => {
  if (!message) return null;

  return (
    <div
      className={`ds-alert ds-alert-${type}`}
      role={type === "error" ? "alert" : "status"}
    >
      <span>{message}</span>
      <button type="button" onClick={onClose} aria-label="Dismiss message">
        ×
      </button>
    </div>
  );
};

// `count === null` renders a skeleton (used while data is loading).
const TypeCard = ({ icon, label, count, selected, onSelect }) => (
  <button
    type="button"
    className={`ds-type-card ${selected ? "selected" : ""}`}
    onClick={onSelect}
    aria-pressed={selected}
  >
    <span className="ds-type-icon">{icon}</span>
    <strong>{label}</strong>
    {count === null ? (
      <span className="ds-skeleton ds-skeleton-count" aria-hidden="true" />
    ) : (
      <small>{pluralize(count, "design")}</small>
    )}
  </button>
);

const DesignGroup = ({ group, collapsed, onToggle, onCreate, children }) => {
  const activeCount = group.designs.filter((item) => item.status === "Active").length;
  const draftCount = group.designs.length - activeCount;
  const defaultDesign = group.designs.find((item) => item.isDefault);
  const panelId = `ds-group-${group.id}`;

  return (
    <section className="ds-group" aria-label={group.label}>
      <div className={`ds-group-header ${collapsed ? "collapsed" : ""}`}>
        <button
          type="button"
          className="ds-group-toggle"
          onClick={onToggle}
          aria-expanded={!collapsed}
          aria-controls={panelId}
        >
          <span className="ds-group-icon">
            {group.id === "certificate" ? <FiAward /> : <FiFileText />}
          </span>

          <span className="ds-group-text">
            <span className="ds-group-title">{group.label}</span>
            <span className="ds-group-sub">
              {activeCount} active · {draftCount} draft
            </span>
          </span>

          <span className="ds-group-count">{group.designs.length}</span>
        </button>

        <div className="ds-group-actions">
          {defaultDesign && (
            <span
              className="ds-group-default"
              title={`Default: ${defaultDesign.name}`}
            >
              <FiStar /> {defaultDesign.name}
            </span>
          )}

          <button
            type="button"
            className="ds-group-add"
            onClick={() => onCreate(group.id)}
          >
            <FiPlus /> New
          </button>
        </div>

        {/* Arrow sits at the far end of the header (decorative; the left button is the accessible toggle) */}
        <button
          type="button"
          className="ds-group-chevron-btn"
          onClick={onToggle}
          tabIndex={-1}
          aria-hidden="true"
        >
          <FiChevronDown
            className={`ds-group-chevron ${collapsed ? "collapsed" : ""}`}
          />
        </button>
      </div>

      {!collapsed && (
        <div className="ds-design-grid" id={panelId}>
          {children}
        </div>
      )}
    </section>
  );
};

const DesignCard = ({
  design,
  disabled,
  busy,
  onEdit,
  onDuplicate,
  onStatus,
  onSetDefault,
  onDelete,
}) => {
  const isActive = design.status === "Active";
  const usageNote = getUsageNote(design);

  return (
    <article className="ds-design-card" aria-busy={busy}>
      <button
        type="button"
        className="ds-preview"
        onClick={() => onEdit(design)}
        aria-label={`Open ${design.name} in the editor`}
      >
        <DesignPreview design={design} />

        <span className="ds-preview-badges">
          <span className={`ds-status ${isActive ? "active" : "draft"}`}>
            {design.status}
          </span>

          {design.isDefault && (
            <span
              className="ds-default-badge"
              title={getDefaultBadgeLabel(design.documentType)}
            >
              <FiStar /> Default
            </span>
          )}
        </span>

        <span className="ds-preview-cta">
          <FiEdit2 /> Open editor
        </span>
      </button>

      <div className="ds-card-body">
        <h3 title={design.name}>{design.name}</h3>
        <p title={design.description || undefined}>
          {design.description || "No description provided."}
        </p>

        <div className="ds-design-meta">
          <span>{design.orientation || "—"}</span>
          <span>
            {design.canvas?.width || "—"}×{design.canvas?.height || "—"}
          </span>
          <span>v{design.version || 1}</span>

          {usageNote && (
            <span
              className="ds-info"
              title={usageNote}
              tabIndex={0}
              aria-label={usageNote}
            >
              <FiInfo />
            </span>
          )}
        </div>
      </div>

      <div className="ds-design-actions">
        <button
          type="button"
          className="ds-action-button ds-edit-button"
          onClick={() => onEdit(design)}
        >
          <FiEdit2 /> Edit
        </button>

        <div className="ds-icon-actions">
          <button
            type="button"
            className="ds-mini-button"
            disabled={disabled}
            onClick={() => onDuplicate(design)}
            title="Duplicate"
            aria-label="Duplicate design"
          >
            <FiCopy />
          </button>

          <button
            type="button"
            className={`ds-mini-button ${isActive ? "is-on" : ""}`}
            disabled={disabled}
            onClick={() => onStatus(design)}
            title={isActive ? "Active — click to move to Draft" : "Draft — click to Activate"}
            aria-label={isActive ? "Move to Draft" : "Activate design"}
          >
            {isActive ? <FiToggleRight /> : <FiToggleLeft />}
          </button>

          {!design.isDefault && (
            <button
              type="button"
              className="ds-mini-button"
              disabled={disabled || !isActive}
              onClick={() => onSetDefault(design)}
              title={
                isActive
                  ? `Set as default for ${design.documentTypeLabel} downloads`
                  : "Activate this design before setting it as default"
              }
              aria-label="Set as default"
            >
              <FiStar />
            </button>
          )}

          <button
            type="button"
            className="ds-mini-button ds-mini-danger"
            disabled={disabled || design.isDefault}
            onClick={() => onDelete(design)}
            title={
              design.isDefault
                ? "Choose another default design before deleting this one"
                : "Delete design"
            }
            aria-label="Delete design"
          >
            <FiTrash2 />
          </button>
        </div>
      </div>
    </article>
  );
};

const CreateDesignModal = ({ form, setForm, saving, onClose, onSubmit }) => {
  // Close on Escape for keyboard users.
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose, saving]);

  const updateField = (field) => (event) =>
    setForm((previous) => ({ ...previous, [field]: event.target.value }));

  const handleTypeChange = (event) => {
    const documentType = event.target.value;
    setForm((previous) => ({
      ...previous,
      documentType,
      orientation:
        documentType === "certificate" ? "landscape" : previous.orientation,
    }));
  };

  return (
    <div
      className="ds-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <form
        className="ds-modal"
        onSubmit={onSubmit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ds-create-title"
      >
        <div className="ds-modal-heading">
          <div>
            <h2 id="ds-create-title">Create Document Design</h2>
            <p>Choose the document type and enter its details.</p>
          </div>

          <button
            type="button"
            className="ds-modal-close"
            onClick={onClose}
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <label>
          Document Type
          <select value={form.documentType} onChange={handleTypeChange}>
            {DOCUMENT_TYPES.map((type) => (
              <option value={type.id} key={type.id}>
                {type.label}
              </option>
            ))}
          </select>
        </label>

        <label>
          Design Name
          <input
            type="text"
            value={form.name}
            maxLength={100}
            minLength={2}
            required
            autoFocus
            onChange={updateField("name")}
            placeholder="e.g. Standard Certificate Design"
          />
        </label>

        <label>
          Description
          <textarea
            rows={3}
            maxLength={500}
            value={form.description}
            onChange={updateField("description")}
            placeholder="Describe the purpose of this design"
          />
        </label>

        <label>
          Orientation
          <select value={form.orientation} onChange={updateField("orientation")}>
            <option value="portrait">Portrait</option>
            <option value="landscape">Landscape</option>
          </select>
        </label>

        {form.documentType === "certificate" && (
          <p className="ds-form-note">
            Certificate designs use the existing Certificate Design service and
            editor.
          </p>
        )}

        <div className="ds-modal-actions">
          <button
            type="button"
            className="ds-secondary-button"
            onClick={onClose}
            disabled={saving}
          >
            Cancel
          </button>

          <button type="submit" className="ds-primary-button" disabled={saving}>
            {saving ? "Creating..." : "Create Design"}
          </button>
        </div>
      </form>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  Page                                                                      */
/* -------------------------------------------------------------------------- */

const DocumentStudio = () => {
  const navigate = useNavigate();

  const [designs, setDesigns] = useState([]);
  const [selectedType, setSelectedType] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [collapsedGroups, setCollapsedGroups] = useState(() => new Set());

  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(INITIAL_FORM);

  /* ------------------------------ Data loading ----------------------------- */

  // Reads both APIs without changing either backend model or response format.
  // Returns the designs plus a combined warning if only one API failed.
  const fetchDesigns = useCallback(async () => {
    const [genericResult, certificateResult] = await Promise.allSettled([
      documentDesignService.getDesigns(),
      certificateDesignService.getAll(),
    ]);

    if (
      genericResult.status === "rejected" &&
      certificateResult.status === "rejected"
    ) {
      throw genericResult.reason;
    }

    const genericDesigns =
      genericResult.status === "fulfilled"
        ? extractList(genericResult.value).map(normalizeGenericDesign)
        : [];

    const certificateDesigns =
      certificateResult.status === "fulfilled"
        ? extractList(certificateResult.value).map(normalizeCertificate)
        : [];

    const warnings = [
      genericResult.status === "rejected" &&
        `Other document designs: ${getErrorMessage(genericResult.reason)}`,
      certificateResult.status === "rejected" &&
        `Certificate designs: ${getErrorMessage(certificateResult.reason)}`,
    ].filter(Boolean);

    return {
      designs: [...certificateDesigns, ...genericDesigns],
      warning: warnings.join(" | "),
    };
  }, []);

  // `silent` refreshes the list without replacing it with the skeleton.
  const loadDesigns = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);

      try {
        const result = await fetchDesigns();
        setDesigns(result.designs);
        setError(result.warning);
      } catch (requestError) {
        setError(getErrorMessage(requestError));
      } finally {
        setLoading(false);
      }
    },
    [fetchDesigns]
  );

  useEffect(() => {
    loadDesigns();
  }, [loadDesigns]);

  // Success messages dismiss themselves.
  useEffect(() => {
    if (!success) return undefined;
    const timer = setTimeout(() => setSuccess(""), SUCCESS_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [success]);

  /* ------------------------------ Derived data ----------------------------- */

  const typeCounts = useMemo(
    () =>
      designs.reduce((accumulator, design) => {
        accumulator[design.documentType] =
          (accumulator[design.documentType] || 0) + 1;
        return accumulator;
      }, {}),
    [designs]
  );

  const filteredDesigns = useMemo(() => {
    const query = search.trim().toLowerCase();

    return designs.filter((design) => {
      const matchesType =
        selectedType === "all" || design.documentType === selectedType;
      const matchesStatus =
        statusFilter === "all" || design.status === statusFilter;
      const matchesSearch =
        !query ||
        design.name?.toLowerCase().includes(query) ||
        design.description?.toLowerCase().includes(query);

      return matchesType && matchesStatus && matchesSearch;
    });
  }, [designs, selectedType, statusFilter, search]);

  // Group designs by document type, following the registry order.
  const groups = useMemo(() => {
    const byType = new Map();

    filteredDesigns.forEach((design) => {
      if (!byType.has(design.documentType)) {
        byType.set(design.documentType, {
          id: design.documentType,
          label: design.documentTypeLabel || design.documentType,
          designs: [],
        });
      }
      byType.get(design.documentType).designs.push(design);
    });

    const knownOrder = DOCUMENT_TYPES.map((type) => type.id);
    const orderOf = (id) => {
      const index = knownOrder.indexOf(id);
      return index === -1 ? knownOrder.length : index;
    };

    return [...byType.values()]
      .map((group) => ({ ...group, designs: [...group.designs].sort(compareDesigns) }))
      .sort((a, b) => orderOf(a.id) - orderOf(b.id));
  }, [filteredDesigns]);

  const hasActiveFilters =
    selectedType !== "all" || statusFilter !== "all" || search.trim() !== "";

  const resetFilters = () => {
    setSelectedType("all");
    setStatusFilter("all");
    setSearch("");
  };

  const toggleGroup = (groupId) =>
    setCollapsedGroups((previous) => {
      const next = new Set(previous);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });

  /* -------------------------------- Actions -------------------------------- */

  const clearMessages = () => {
    setError("");
    setSuccess("");
  };

  // Runs one backend action, shows feedback, then refreshes the list silently.
  const runAction = async (key, callback, successMessage) => {
    setActionLoading(key);
    clearMessages();

    try {
      await callback();
      await loadDesigns({ silent: true });
      setSuccess(successMessage);
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setActionLoading("");
    }
  };

  // Pre-selects the type from the group (or the active type filter).
  const openCreateModal = (typeId) => {
    const documentType =
      typeof typeId === "string"
        ? typeId
        : selectedType !== "all"
          ? selectedType
          : INITIAL_FORM.documentType;

    clearMessages();
    setForm({
      ...INITIAL_FORM,
      documentType,
      orientation: documentType === "certificate" ? "landscape" : "portrait",
    });
    setShowCreate(true);
  };

  const closeCreateModal = useCallback(() => setShowCreate(false), []);

  const handleCreate = async (event) => {
    event.preventDefault();

    const name = form.name.trim();
    const description = form.description.trim();

    if (name.length < 2) {
      setError("Design name must contain at least 2 characters.");
      return;
    }

    const documentType = DOCUMENT_TYPES.find(
      (item) => item.id === form.documentType
    );

    if (!documentType) {
      setError("Please select a valid document type.");
      return;
    }

    setActionLoading("create");
    clearMessages();

    try {
      if (form.documentType === "certificate") {
        // Preserve the existing certificate design API and data structure.
        await certificateDesignService.create({
          name,
          description,
          orientation: form.orientation,
          status: "Draft",
        });
      } else {
        const isLandscape = form.orientation === "landscape";

        await documentDesignService.createDesign({
          documentType: form.documentType,
          name,
          description,
          orientation: form.orientation,
          canvas: {
            width: isLandscape
              ? documentType.page.height
              : documentType.page.width,
            height: isLandscape
              ? documentType.page.width
              : documentType.page.height,
          },
          layout: {
            fabric: { objects: [] },
            backgroundColor: "#ffffff",
          },
        });
      }

      setShowCreate(false);
      setForm(INITIAL_FORM);
      await loadDesigns({ silent: true });
      setSuccess("Document design created successfully.");
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setActionLoading("");
    }
  };

  const handleDuplicate = (design) =>
    runAction(
      `duplicate-${design.id}`,
      () => getApi(design).duplicate(design.id),
      "Design duplicated successfully."
    );

  const handleStatus = (design) => {
    const nextStatus = design.status === "Active" ? "Draft" : "Active";

    if (design.isDefault && nextStatus === "Draft") {
      setError(
        "Choose another default design before moving this design to Draft."
      );
      return;
    }

    runAction(
      `status-${design.id}`,
      () => getApi(design).updateStatus(design.id, nextStatus),
      `Design moved to ${nextStatus}.`
    );
  };

  const handleSetDefault = (design) => {
    if (design.status !== "Active") {
      setError("Only Active designs can be set as default.");
      return;
    }

    runAction(
      `default-${design.id}`,
      () => getApi(design).setDefault(design.id),
      getDefaultSuccessMessage(design)
    );
  };

  const handleDelete = (design) => {
    if (design.isDefault) {
      setError("Choose another default design before deleting this design.");
      return;
    }

    const confirmed = window.confirm(
      `Delete "${design.name}"? This action cannot be undone.`
    );
    if (!confirmed) return;

    runAction(
      `delete-${design.id}`,
      () => getApi(design).remove(design.id),
      "Design deleted successfully."
    );
  };

  const openEditor = (design) =>
    navigate(`/admin/document-studio/${design.id}/edit?source=${design.source}`);

  /* --------------------------------- Render -------------------------------- */

  const isBusy = Boolean(actionLoading);

  return (
    <div className="document-studio-page">
      {/* Page heading */}
      <header className="page-header">
        <div>
          <h1>Document Studio</h1>
          <p>Manage all institute document designs from one place.</p>
        </div>

        <button
          type="button"
          className="themebtn"
          onClick={() => openCreateModal()}
        >
          <FiPlus /> Create Design
        </button>
      </header>

      {/* Type selector */}
      <section className="ds-type-section">
        <div className="ds-type-grid">
          <TypeCard
            icon={<FiFileText />}
            label="All Documents"
            count={loading ? null : designs.length}
            selected={selectedType === "all"}
            onSelect={() => setSelectedType("all")}
          />

          {DOCUMENT_TYPES.map((type) => (
            <TypeCard
              key={type.id}
              icon={type.id === "certificate" ? <FiAward /> : <FiFileText />}
              label={type.label}
              count={loading ? null : typeCounts[type.id] || 0}
              selected={selectedType === type.id}
              onSelect={() => setSelectedType(type.id)}
            />
          ))}
        </div>
      </section>

      {/* Feedback */}
      <Alert type="error" message={error} onClose={() => setError("")} />
      <Alert type="success" message={success} onClose={() => setSuccess("")} />

      {/* Design list */}
      <section className="ds-design-section common-card">
        <div className="ds-section-heading ds-design-toolbar panel-header">
          <div>
            <h3>Saved Designs</h3>
            {loading ? (
              <span className="ds-skeleton ds-skeleton-line ds-skeleton-subtitle" />
            ) : (
              <p>
                {pluralize(filteredDesigns.length, "design")} in{" "}
                {pluralize(groups.length, "category").replace("categorys", "categories")}
              </p>
            )}
          </div>

          <div className="ds-filters">
            <label className="input-search">
              <FiSearch />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search designs..."
                aria-label="Search designs"
              />
            </label>
 <label className="input-search">
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              aria-label="Filter by status"
            >
              <option value="all">All Statuses</option>
              <option value="Active">Active</option>
              <option value="Draft">Draft</option>
            </select>

</label>

           
          </div>
        </div>

        {loading ? (
          <LoadingSkeleton />
        ) : groups.length === 0 ? (
          <div className="ds-empty-state">
            <FiFileText />
            <h3>No designs found</h3>
            <p>
              {hasActiveFilters
                ? "No designs match your current filters."
                : "Create your first design to get started."}
            </p>
            {hasActiveFilters ? (
              <button
                type="button"
                className="ds-secondary-button"
                onClick={resetFilters}
              >
                Clear filters
              </button>
            ) : (
              <button
                type="button"
                className="ds-primary-button"
                onClick={() => openCreateModal()}
              >
                <FiPlus /> Create Design
              </button>
            )}
          </div>
        ) : (
          <div className="ds-groups">
            {groups.map((group) => (
              <DesignGroup
                key={group.id}
                group={group}
                collapsed={collapsedGroups.has(group.id)}
                onToggle={() => toggleGroup(group.id)}
                onCreate={openCreateModal}
              >
                {group.designs.map((design) => (
                  <DesignCard
                    key={`${design.source}-${design.id}`}
                    design={design}
                    disabled={isBusy}
                    busy={actionLoading.endsWith(`-${design.id}`)}
                    onEdit={openEditor}
                    onDuplicate={handleDuplicate}
                    onStatus={handleStatus}
                    onSetDefault={handleSetDefault}
                    onDelete={handleDelete}
                  />
                ))}
              </DesignGroup>
            ))}
          </div>
        )}
      </section>

      {showCreate && (
        <CreateDesignModal
          form={form}
          setForm={setForm}
          saving={actionLoading === "create"}
          onClose={closeCreateModal}
          onSubmit={handleCreate}
        />
      )}
    </div>
  );
};

export default DocumentStudio;