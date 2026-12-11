
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  FiAward,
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
import certificateDesignService from "../../../services/certificateDesignService";
import { getDocumentTypes } from "../../../document-studio/registry/documentTypes";
import DocumentIssuanceHistoryTab from "./components/DocumentIssuanceHistoryTab";
import "./DocumentStudio.css";

const DOCUMENT_TYPES = getDocumentTypes();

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

const DocumentStudio = () => {
  const navigate = useNavigate();

  const [designs, setDesigns] = useState([]);
  const [selectedType, setSelectedType] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [activeView, setActiveView] = useState("designs");

  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(INITIAL_FORM);

  // Read both APIs without changing either backend model or response format.
  const fetchDesigns = useCallback(async () => {
    const [genericResult, certificateResult] = await Promise.allSettled([
      documentDesignService.getDesigns(),
      certificateDesignService.getAll(),
    ]);

    const genericDesigns =
      genericResult.status === "fulfilled"
        ? extractList(genericResult.value).map(normalizeGenericDesign)
        : [];

    const certificateDesigns =
      certificateResult.status === "fulfilled"
        ? extractList(certificateResult.value).map(normalizeCertificate)
        : [];

    if (
      genericResult.status === "rejected" &&
      certificateResult.status === "rejected"
    ) {
      throw genericResult.reason;
    }

    return {
      designs: [...certificateDesigns, ...genericDesigns],
      genericError:
        genericResult.status === "rejected"
          ? getErrorMessage(genericResult.reason)
          : "",
      certificateError:
        certificateResult.status === "rejected"
          ? getErrorMessage(certificateResult.reason)
          : "",
    };
  }, []);

  // Initial fetch updates state after the asynchronous requests complete.
  useEffect(() => {
    let mounted = true;

    const initialize = async () => {
      try {
        const result = await fetchDesigns();

        if (!mounted) return;

        setDesigns(result.designs);

        if (result.genericError || result.certificateError) {
          setError(
            [
              result.genericError
                ? `Other document designs: ${result.genericError}`
                : "",
              result.certificateError
                ? `Certificate designs: ${result.certificateError}`
                : "",
            ]
              .filter(Boolean)
              .join(" | ")
          );
        }
      } catch (requestError) {
        if (mounted) setError(getErrorMessage(requestError));
      } finally {
        if (mounted) setLoading(false);
      }
    };

    initialize();

    return () => {
      mounted = false;
    };
  }, [fetchDesigns]);

  const loadDesigns = async () => {
    setLoading(true);
    setError("");

    try {
      const result = await fetchDesigns();

      setDesigns(result.designs);

      if (result.genericError || result.certificateError) {
        setError(
          [
            result.genericError
              ? `Other document designs: ${result.genericError}`
              : "",
            result.certificateError
              ? `Certificate designs: ${result.certificateError}`
              : "",
          ]
            .filter(Boolean)
            .join(" | ")
        );
      }
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setLoading(false);
    }
  };

  const counts = useMemo(
    () => ({
      total: designs.length,
      active: designs.filter((item) => item.status === "Active").length,
      drafts: designs.filter((item) => item.status === "Draft").length,
      defaults: designs.filter((item) => item.isDefault).length,
    }),
    [designs]
  );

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

  const getTypeCount = (typeId) =>
    designs.filter((design) => design.documentType === typeId).length;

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

    const selectedDocumentType = DOCUMENT_TYPES.find(
      (item) => item.id === form.documentType
    );

    if (!selectedDocumentType) {
      setError("Please select a valid document type.");
      return;
    }

    setActionLoading("create");
    setError("");
    setSuccess("");

    try {
      if (form.documentType === "certificate") {
        // Preserve the existing certificate design API and data structure.
        await certificateDesignService.create({
          name: form.name.trim(),
          description: form.description.trim(),
          orientation: form.orientation,
          status: "Draft",
        });
      } else {
        const width =
          form.orientation === "landscape"
            ? selectedDocumentType.page.height
            : selectedDocumentType.page.width;

        const height =
          form.orientation === "landscape"
            ? selectedDocumentType.page.width
            : selectedDocumentType.page.height;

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
      }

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
      () =>
        design.source === "certificate"
          ? certificateDesignService.duplicate(design.id)
          : documentDesignService.duplicateDesign(design.id),
      "Design duplicated successfully."
    );
  };

  const handleStatus = (design) => {
    const nextStatus =
      design.status === "Active" ? "Draft" : "Active";

    if (design.isDefault && nextStatus === "Draft") {
      setError(
        "Choose another default design before moving this design to Draft."
      );
      return;
    }

    runAction(
      `status-${design.id}`,
      () =>
        design.source === "certificate"
          ? certificateDesignService.updateStatus(design.id, nextStatus)
          : documentDesignService.updateStatus(design.id, nextStatus),
      `Design moved to ${nextStatus}.`
    );
  };

  const handleSetDefault = (design) => {
    if (design.status !== "Active") {
      setError("Only Active designs can be set as default.");
      return;
    }

    const message =
      design.documentType === "paymentReceipt"
        ? `"${design.name}" is now Default for Payment Receipts and will be used when downloading receipts.`
        : design.documentType === "admissionForm"
          ? `"${design.name}" is now Default for Admission Forms and will be used when downloading admission forms.`
          : design.documentType === "studentIdCard"
            ? `"${design.name}" is now Default for Student ID Cards and will be used when downloading ID cards.`
            : design.documentType === "hallTicket"
              ? `"${design.name}" is now Default for Hall Tickets and will be used when downloading hall tickets.`
              : "Default design updated successfully.";

    runAction(
      `default-${design.id}`,
      () =>
        design.source === "certificate"
          ? certificateDesignService.setDefault(design.id)
          : documentDesignService.setDefault(design.id),
      message
    );
  };

  const handleDelete = (design) => {
    if (design.isDefault) {
      setError(
        "Choose another default design before deleting this design."
      );
      return;
    }

    const confirmed = window.confirm(
      `Delete "${design.name}"? This action cannot be undone.`
    );

    if (!confirmed) return;

    runAction(
      `delete-${design.id}`,
      () =>
        design.source === "certificate"
          ? certificateDesignService.delete(design.id)
          : documentDesignService.deleteDesign(design.id),
      "Design deleted successfully."
    );
  };

// const openEditor = (design) => {
// //   if (design.source === "certificate") {
// //     navigate(`/admin/certificate-designs/${design.id}/editor`);
// //     return;
// //   }

//   navigate(`/admin/document-studio/${design.id}/edit`);
// };

const openEditor = (design) => {
  navigate(
    `/admin/document-studio/${design.id}/edit?source=${design.source}`
  );
};

  return (
    <div className="document-studio-page">
      <div className="document-studio-heading">
        <div>
          <div className="document-studio-eyebrow">
            DOCUMENT MANAGEMENT
          </div>
          <h1>Document Studio</h1>
          <p>
            Manage all institute document designs from one place.
          </p>
        </div>

        <div className="ds-heading-actions">
          <div className="ds-view-tabs" role="tablist" aria-label="Document Studio views">
            <button
              type="button"
              role="tab"
              aria-selected={activeView === "designs"}
              className={`ds-view-tab ${activeView === "designs" ? "active" : ""}`}
              onClick={() => setActiveView("designs")}
            >
              Saved Designs
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeView === "history"}
              className={`ds-view-tab ${activeView === "history" ? "active" : ""}`}
              onClick={() => setActiveView("history")}
            >
              Issuance History
            </button>
          </div>

          {activeView === "designs" && (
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
          )}
        </div>
      </div>

      {activeView === "history" ? (
        <DocumentIssuanceHistoryTab />
      ) : (
        <>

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
            <p>Select a document type to view its saved designs.</p>
          </div>
        </div>

        <div className="ds-type-grid">
          <button
            type="button"
            className={`ds-type-card ${
              selectedType === "all" ? "selected" : ""
            }`}
            onClick={() => setSelectedType("all")}
          >
            <span className="ds-type-icon">
              <FiFileText />
            </span>
            <strong>All Documents</strong>
            <small>{designs.length} designs</small>
          </button>

          {DOCUMENT_TYPES.map((type) => (
            <button
              type="button"
              key={type.id}
              className={`ds-type-card ${
                selectedType === type.id ? "selected" : ""
              }`}
              onClick={() => setSelectedType(type.id)}
            >
              <span className="ds-type-icon">
                {type.id === "certificate" ? (
                  <FiAward />
                ) : (
                  <FiFileText />
                )}
              </span>

              <strong>{type.label}</strong>
              <small>{getTypeCount(type.id)} designs</small>
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="ds-alert ds-alert-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError("")}>
            ×
          </button>
        </div>
      )}

      {success && (
        <div className="ds-alert ds-alert-success" role="status">
          <span>{success}</span>
          <button type="button" onClick={() => setSuccess("")}>
            ×
          </button>
        </div>
      )}

      <section className="ds-design-section">
        <div className="ds-section-heading ds-design-toolbar">
          <div>
            <h2>All Saved Designs</h2>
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
          <div className="ds-empty-state">
            Loading document designs...
          </div>
        ) : filteredDesigns.length === 0 ? (
          <div className="ds-empty-state">
            <FiFileText />
            <h3>No designs found</h3>
            <p>Create a design or change your filters.</p>
          </div>
        ) : (
          <div className="ds-design-grid">
            {filteredDesigns.map((design) => {
              const busy = actionLoading.endsWith(design.id);

              return (
                <article className="ds-design-card" key={`${design.source}-${design.id}`}>
                  <div className="ds-design-card-top">
                    <span className="ds-design-icon">
                      {design.source === "certificate" ? (
                        <FiAward />
                      ) : (
                        <FiFileText />
                      )}
                    </span>

                    <div className="ds-design-badges">
                      <span
                        className={`ds-status ${
                          design.status === "Active" ? "active" : "draft"
                        }`}
                      >
                        {design.status}
                      </span>

                      {design.isDefault && (
                        <span className="ds-default-badge">
                          <FiStar />{" "}
                          {design.documentType === "paymentReceipt"
                            ? "Default for Payment Receipts"
                            : design.documentType === "admissionForm"
                              ? "Default for Admission Forms"
                              : design.documentType === "studentIdCard"
                                ? "Default for Student ID Cards"
                                : design.documentType === "hallTicket"
                                  ? "Default for Hall Tickets"
                                  : "Default"}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="ds-design-info">
                    <span className="ds-design-type">
                      {design.documentTypeLabel}
                    </span>

                    <h3>{design.name}</h3>

                    <p>
                      {design.description || "No description provided."}
                    </p>
                  </div>

                  {(design.documentType === "paymentReceipt" ||
                    design.documentType === "admissionForm" ||
                    design.documentType === "studentIdCard" ||
                    design.documentType === "hallTicket") && (
                    <p
                      className={`ds-default-usage-note ${
                        design.status === "Active" && design.isDefault
                          ? "active-default"
                          : ""
                      }`}
                    >
                      {design.documentType === "hallTicket"
                        ? design.status === "Active" && design.isDefault
                          ? "Active + Default for Hall Tickets: real-data preview & PDF download available; official QR issuance pending."
                          : design.status === "Active"
                            ? "Active template: real-data preview available; select Set Default for Hall Ticket PDF downloads (official QR issuance pending)."
                            : "Draft template: real-data preview available; Activate and Set Default for Hall Ticket PDF downloads (official QR issuance pending)."
                        : design.status === "Active" && design.isDefault
                          ? `Active + Default: used for ${design.documentTypeLabel} downloads.`
                          : design.status === "Active"
                            ? `Active template: select Set Default to use for ${design.documentTypeLabel} downloads.`
                            : `Draft template: Activate and Set Default to use for ${design.documentTypeLabel} downloads.`}
                    </p>
                  )}

                  <div className="ds-design-meta">
                    <span>{design.orientation || "—"}</span>

                    <span>
                      {design.canvas?.width || "—"} ×{" "}
                      {design.canvas?.height || "—"} px
                    </span>

                    <span>v{design.version || 1}</span>
                  </div>

                  <div className="ds-design-actions">
                    <button
                      type="button"
                      className="ds-action-button ds-edit-button"
                      onClick={() => openEditor(design)}
                    >
                      <FiEdit2 />
                      {design.source === "certificate"
                        ? "Open Editor"
                        : "Open Editor"}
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
                      {design.status === "Active"
                        ? "Move to Draft"
                        : "Activate"}
                    </button>

                    {!design.isDefault && (
                      <button
                        type="button"
                        className="ds-action-button"
                        disabled={
                          busy ||
                          Boolean(actionLoading) ||
                          design.status !== "Active"
                        }
                        title={
                          design.status !== "Active"
                            ? "Activate this design first before setting it as Default"
                            : `Set as Default for ${design.documentTypeLabel} downloads`
                        }
                        onClick={() => handleSetDefault(design)}
                      >
                        <FiStar /> Set Default
                      </button>
                    )}

                    <button
                      type="button"
                      className="ds-action-button ds-danger-button"
                      disabled={
                        busy ||
                        Boolean(actionLoading) ||
                        design.isDefault
                      }
                      onClick={() => handleDelete(design)}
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
        </>
      )}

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
                <p>Choose the document type and enter its details.</p>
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
                onChange={(event) => {
                  const documentType = event.target.value;

                  setForm((previous) => ({
                    ...previous,
                    documentType,
                    orientation:
                      documentType === "certificate"
                        ? "landscape"
                        : previous.orientation,
                  }));
                }}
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
                placeholder="e.g. Standard Certificate Design"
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

            {form.documentType === "certificate" && (
              <p className="ds-form-note">
                Certificate designs use the existing Certificate Design
                service and editor.
              </p>
            )}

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
                {actionLoading === "create"
                  ? "Creating..."
                  : "Create Design"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default DocumentStudio;
