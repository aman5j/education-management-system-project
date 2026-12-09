
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  FiCopy,
  FiEdit2,
  FiFileText,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiStar,
  FiTrash2,
} from "react-icons/fi";

import documentDesignService from "../../../services/documentDesignService";
import { getDocumentTypes } from "../../../document-studio/registry/documentTypes";
import "./DocumentStudio.css";

const DOCUMENT_TYPES = getDocumentTypes().filter(
  (item) => item.id !== "certificate"
);

const INITIAL_FORM = {
  documentType: "paymentReceipt",
  name: "",
  description: "",
  orientation: "portrait",
};

const getErrorMessage = (error) =>
  error?.response?.data?.message ||
  error?.message ||
  "Something went wrong. Please try again.";

const DocumentStudio = () => {
  const [designs, setDesigns] = useState([]);
  const [selectedType, setSelectedType] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(INITIAL_FORM);

  const loadDesigns = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await documentDesignService.getDesigns();
      setDesigns(Array.isArray(response?.data) ? response.data : []);
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDesigns();
  }, [loadDesigns]);

  const filteredDesigns = useMemo(() => {
    const query = search.trim().toLowerCase();

    return designs.filter((design) => {
      const matchesType =
        selectedType === "all" ||
        design.documentType === selectedType;

      const matchesStatus =
        statusFilter === "all" ||
        design.status === statusFilter;

      const matchesSearch =
        !query ||
        design.name?.toLowerCase().includes(query) ||
        design.description?.toLowerCase().includes(query);

      return matchesType && matchesStatus && matchesSearch;
    });
  }, [designs, selectedType, statusFilter, search]);

  const counts = useMemo(() => {
    return {
      total: designs.length,
      active: designs.filter((item) => item.status === "Active").length,
      drafts: designs.filter((item) => item.status === "Draft").length,
      defaults: designs.filter((item) => item.isDefault).length,
    };
  }, [designs]);

  const getType = (typeId) =>
    DOCUMENT_TYPES.find((item) => item.id === typeId);

  const runAction = async (key, callback, successMessage) => {
    setActionLoading(key);
    setError("");
    setSuccess("");

    try {
      await callback();
      setSuccess(successMessage);
      await loadDesigns();
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setActionLoading("");
    }
  };

  const handleCreate = async (event) => {
    event.preventDefault();

    if (form.name.trim().length < 2) {
      setError("Design name must contain at least 2 characters.");
      return;
    }

    const selectedDocumentType = getType(form.documentType);

    if (!selectedDocumentType) {
      setError("Please select a valid document type.");
      return;
    }

    const width =
      form.orientation === "landscape"
        ? selectedDocumentType.page.height
        : selectedDocumentType.page.width;

    const height =
      form.orientation === "landscape"
        ? selectedDocumentType.page.width
        : selectedDocumentType.page.height;

    setActionLoading("create");
    setError("");
    setSuccess("");

    try {
      await documentDesignService.createDesign({
        documentType: form.documentType,
        name: form.name.trim(),
        description: form.description.trim(),
        orientation: form.orientation,
        canvas: { width, height },
        layout: {
          fabric: { objects: [] },
          backgroundColor: "#ffffff",
        },
      });

      setShowCreate(false);
      setForm(INITIAL_FORM);
      setSuccess("Document design created successfully.");
      await loadDesigns();
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setActionLoading("");
    }
  };

  const handleDuplicate = (design) => {
    runAction(
      `duplicate-${design.id}`,
      () => documentDesignService.duplicateDesign(design.id),
      "Design duplicated successfully."
    );
  };

  const handleStatus = (design) => {
    const nextStatus = design.status === "Active" ? "Draft" : "Active";

    if (design.isDefault && nextStatus === "Draft") {
      setError(
        "This is the default design. Select another default before moving it to Draft."
      );
      return;
    }

    runAction(
      `status-${design.id}`,
      () => documentDesignService.updateStatus(design.id, nextStatus),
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
      () => documentDesignService.setDefault(design.id),
      "Default design updated successfully."
    );
  };

  const handleDelete = (design) => {
    if (design.isDefault) {
      setError(
        "The default design cannot be deleted. Select another default first."
      );
      return;
    }

    const confirmed = window.confirm(
      `Delete "${design.name}"? This action cannot be undone.`
    );

    if (!confirmed) return;

    runAction(
      `delete-${design.id}`,
      () => documentDesignService.deleteDesign(design.id),
      "Design deleted successfully."
    );
  };

  return (
    <div className="document-studio-page">
      <div className="document-studio-heading">
        <div>
          <div className="document-studio-eyebrow">DOCUMENT MANAGEMENT</div>
          <h1>Document Studio</h1>
          <p>
            Create and manage reusable layouts for your institute documents.
          </p>
        </div>

        <button
          type="button"
          className="ds-primary-button"
          onClick={() => {
            setError("");
            setSuccess("");
            setShowCreate(true);
          }}
        >
          <FiPlus />
          Create Design
        </button>
      </div>

      <div className="ds-stat-grid">
        <div className="ds-stat-card">
          <span>Total Designs</span>
          <strong>{counts.total}</strong>
        </div>
        <div className="ds-stat-card">
          <span>Active Designs</span>
          <strong>{counts.active}</strong>
        </div>
        <div className="ds-stat-card">
          <span>Draft Designs</span>
          <strong>{counts.drafts}</strong>
        </div>
        <div className="ds-stat-card">
          <span>Default Designs</span>
          <strong>{counts.defaults}</strong>
        </div>
      </div>

      <div className="ds-type-section">
        <div className="ds-section-heading">
          <div>
            <h2>Document Types</h2>
            <p>Select a type to view its saved designs.</p>
          </div>
        </div>

        <div className="ds-type-grid">
          <button
            type="button"
            className={`ds-type-card ${selectedType === "all" ? "selected" : ""}`}
            onClick={() => setSelectedType("all")}
          >
            <span className="ds-type-icon"><FiFileText /></span>
            <strong>All Documents</strong>
            <small>{designs.length} designs</small>
          </button>

          {DOCUMENT_TYPES.map((type) => {
            const count = designs.filter(
              (design) => design.documentType === type.id
            ).length;

            return (
              <button
                type="button"
                key={type.id}
                className={`ds-type-card ${
                  selectedType === type.id ? "selected" : ""
                }`}
                onClick={() => setSelectedType(type.id)}
              >
                <span className="ds-type-icon"><FiFileText /></span>
                <strong>{type.label}</strong>
                <small>{count} designs</small>
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="ds-alert ds-alert-error" role="alert">
          {error}
          <button type="button" onClick={() => setError("")}>×</button>
        </div>
      )}

      {success && (
        <div className="ds-alert ds-alert-success" role="status">
          {success}
          <button type="button" onClick={() => setSuccess("")}>×</button>
        </div>
      )}

      <section className="ds-design-section">
        <div className="ds-section-heading ds-design-toolbar">
          <div>
            <h2>Saved Designs</h2>
            <p>{filteredDesigns.length} matching designs</p>
          </div>

          <div className="ds-filters">
            <label className="ds-search-box">
              <FiSearch />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search designs..."
              />
            </label>

            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              aria-label="Filter by status"
            >
              <option value="all">All Statuses</option>
              <option value="Active">Active</option>
              <option value="Draft">Draft</option>
            </select>

            <button
              type="button"
              className="ds-icon-button"
              onClick={loadDesigns}
              disabled={loading}
              title="Refresh designs"
              aria-label="Refresh designs"
            >
              <FiRefreshCw />
            </button>
          </div>
        </div>

        {loading ? (
          <div className="ds-empty-state">Loading document designs...</div>
        ) : filteredDesigns.length === 0 ? (
          <div className="ds-empty-state">
            <FiFileText />
            <h3>No designs found</h3>
            <p>Create a design or change your filters.</p>
          </div>
        ) : (
          <div className="ds-design-grid">
            {filteredDesigns.map((design) => {
              const type = getType(design.documentType);
              const busy = actionLoading.endsWith(design.id);

              return (
                <article className="ds-design-card" key={design.id}>
                  <div className="ds-design-card-top">
                    <span className="ds-design-icon"><FiFileText /></span>
                    <div className="ds-design-badges">
                      <span className={`ds-status ${design.status === "Active" ? "active" : "draft"}`}>
                        {design.status}
                      </span>
                      {design.isDefault && (
                        <span className="ds-default-badge">
                          <FiStar /> Default
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="ds-design-info">
                    <span className="ds-design-type">
                      {type?.label || design.documentType}
                    </span>
                    <h3>{design.name}</h3>
                    <p>{design.description || "No description provided."}</p>
                  </div>

                  <div className="ds-design-meta">
                    <span>{design.orientation}</span>
                    <span>
                      {design.canvas?.width || "—"} × {design.canvas?.height || "—"} px
                    </span>
                    <span>v{design.version || 1}</span>
                  </div>

                  <div className="ds-design-actions">
                    <button
                        type="button"
                        className="ds-action-button"
                        disabled
                        title="The visual editor will be enabled in Phase 5"
                        >
                        <FiEdit2 /> Editor — Phase 5
                    </button>

                    <button
                      type="button"
                      className="ds-action-button"
                      disabled={busy || Boolean(actionLoading)}
                      onClick={() => handleDuplicate(design)}
                    >
                      <FiCopy /> Duplicate
                    </button>

                    <button
                      type="button"
                      className="ds-action-button"
                      disabled={busy || Boolean(actionLoading)}
                      onClick={() => handleStatus(design)}
                    >
                      {design.status === "Active" ? "Move to Draft" : "Activate"}
                    </button>

                    {!design.isDefault && (
                      <button
                        type="button"
                        className="ds-action-button"
                        disabled={busy || Boolean(actionLoading)}
                        onClick={() => handleSetDefault(design)}
                      >
                        <FiStar /> Set Default
                      </button>
                    )}

                    <button
                      type="button"
                      className="ds-action-button ds-danger-button"
                      disabled={busy || Boolean(actionLoading) || design.isDefault}
                      onClick={() => handleDelete(design)}
                      title={design.isDefault ? "Choose another default first" : "Delete design"}
                    >
                      <FiTrash2 /> Delete
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {showCreate && (
        <div
          className="ds-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setShowCreate(false);
            }
          }}
        >
          <form className="ds-modal" onSubmit={handleCreate}>
            <div className="ds-modal-heading">
              <div>
                <h2>Create Document Design</h2>
                <p>Start with a blank document layout.</p>
              </div>
              <button
                type="button"
                className="ds-modal-close"
                onClick={() => setShowCreate(false)}
                aria-label="Close"
              >
                ×
              </button>
            </div>

            <label>
              Document Type
              <select
                value={form.documentType}
                onChange={(event) =>
                  setForm((previous) => ({
                    ...previous,
                    documentType: event.target.value,
                  }))
                }
              >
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
                onChange={(event) =>
                  setForm((previous) => ({
                    ...previous,
                    name: event.target.value,
                  }))
                }
                placeholder="e.g. Standard Payment Receipt"
              />
            </label>

            <label>
              Description
              <textarea
                rows={3}
                maxLength={500}
                value={form.description}
                onChange={(event) =>
                  setForm((previous) => ({
                    ...previous,
                    description: event.target.value,
                  }))
                }
                placeholder="Describe the purpose of this design"
              />
            </label>

            <label>
              Orientation
              <select
                value={form.orientation}
                onChange={(event) =>
                  setForm((previous) => ({
                    ...previous,
                    orientation: event.target.value,
                  }))
                }
              >
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
              </select>
            </label>

            <div className="ds-modal-actions">
              <button
                type="button"
                className="ds-secondary-button"
                onClick={() => setShowCreate(false)}
                disabled={actionLoading === "create"}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="ds-primary-button"
                disabled={actionLoading === "create"}
              >
                {actionLoading === "create" ? "Creating..." : "Create Design"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default DocumentStudio;
