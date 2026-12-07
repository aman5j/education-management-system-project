
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import {
  FiAward,
  FiCopy,
  FiEdit2,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiStar,
  FiTrash2,
  FiX,
} from "react-icons/fi";

import certificateDesignService from "../../../services/certificateDesignService";
import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";

import "./CertificateDesigns.css";

const EMPTY_FORM = {
  name: "",
  description: "",
  orientation: "landscape",
  status: "Draft",
};

const unwrap = (response) =>
  response?.data?.data ?? response?.data ?? response;

const CertificateDesigns = () => {
  const navigate = useNavigate();
  const [designs, setDesigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const loadDesigns = useCallback(async () => {
    setLoading(true);

    try {
      const response = await certificateDesignService.getAll();
      const data = unwrap(response);
      setDesigns(Array.isArray(data) ? data : []);
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDesigns();
  }, [loadDesigns]);

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (design) => {
    setEditingId(design.id);
    setForm({
      name: design.name || "",
      description: design.description || "",
      orientation: design.orientation || "landscape",
      status: design.status || "Draft",
    });
    setModalOpen(true);
  };

  const closeModal = () => {
    if (saving) return;
    setModalOpen(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
  };

  const handleChange = (event) => {
    const { name, value } = event.target;
    setForm((current) => ({
      ...current,
      [name]: value,
    }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (form.name.trim().length < 2) {
      notification.warning("Enter a design name with at least 2 characters.");
      return;
    }

    setSaving(true);

    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim(),
        orientation: form.orientation,
        status: form.status,
      };

      if (editingId) {
        await certificateDesignService.update(editingId, payload);
        notification.success("Certificate design updated successfully.");
      } else {
        await certificateDesignService.create(payload);
        notification.success("Certificate design created successfully.");
      }

      setModalOpen(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      await loadDesigns();
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async (design) => {
    try {
      await certificateDesignService.duplicate(design.id);
      notification.success("Certificate design duplicated successfully.");
      await loadDesigns();
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    }
  };

  const handleDelete = async (design) => {
    const confirmed = await notification.confirmDelete(
      `"${design.name}"`
    );

    if (!confirmed) return;

    try {
      await certificateDesignService.delete(design.id);
      notification.success("Certificate design deleted successfully.");
      await loadDesigns();
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    }
  };

  const handleStatus = async (design) => {
    const nextStatus =
      design.status === "Active" ? "Draft" : "Active";

    if (
      nextStatus === "Draft" &&
      design.isDefault
    ) {
      notification.warning(
        "Choose another default design before moving this design to Draft."
      );
      return;
    }

    try {
      await certificateDesignService.updateStatus(
        design.id,
        nextStatus
      );

      notification.success(`Design moved to ${nextStatus}.`);
      await loadDesigns();
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    }
  };

  const handleDefault = async (design) => {
    try {
      await certificateDesignService.setDefault(design.id);
      notification.success("Default certificate design updated.");
      await loadDesigns();
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    }
  };

  const filteredDesigns = designs.filter((design) => {
    const matchesSearch =
      `${design.name} ${design.description || ""}`
        .toLowerCase()
        .includes(search.toLowerCase());

    const matchesStatus =
      statusFilter === "All" ||
      design.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

  const activeCount = designs.filter(
    (item) => item.status === "Active"
  ).length;

  const draftCount = designs.filter(
    (item) => item.status === "Draft"
  ).length;

  return (
    <main className="certificate-design-page">
      <header className="certificate-design-header">
        <div>
          <div className="certificate-design-eyebrow">
            CERTIFICATE MANAGEMENT
          </div>

          <h1>Certificate Designs</h1>

          <p>
            Create and manage reusable certificate templates for your institute.
          </p>
        </div>

        <button
          type="button"
          className="cd-primary-button"
          onClick={openCreate}
        >
          <FiPlus />
          Create Design
        </button>
      </header>

      <section className="cd-stat-grid">
        <article className="cd-stat-card">
          <span>Total Designs</span>
          <strong>{designs.length}</strong>
        </article>

        <article className="cd-stat-card">
          <span>Active Designs</span>
          <strong>{activeCount}</strong>
        </article>

        <article className="cd-stat-card">
          <span>Draft Designs</span>
          <strong>{draftCount}</strong>
        </article>
      </section>

      <section className="cd-toolbar">
        <div className="cd-search">
          <FiSearch />
          <input
            type="search"
            placeholder="Search certificate designs..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>

        <select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          aria-label="Filter by status"
        >
          <option value="All">All statuses</option>
          <option value="Active">Active</option>
          <option value="Draft">Draft</option>
        </select>

        <button
          type="button"
          className="cd-icon-button"
          onClick={loadDesigns}
          title="Refresh designs"
          aria-label="Refresh designs"
        >
          <FiRefreshCw />
        </button>
      </section>

      {loading ? (
        <div className="cd-state">
          <FiRefreshCw className="cd-spinner" />
          <p>Loading certificate designs...</p>
        </div>
      ) : filteredDesigns.length === 0 ? (
        <div className="cd-empty-state">
          <div className="cd-empty-icon">
            <FiAward />
          </div>

          <h2>
            {designs.length
              ? "No matching designs"
              : "No certificate designs yet"}
          </h2>

          <p>
            {designs.length
              ? "Try changing your search or status filter."
              : "Create your first certificate design to get started."}
          </p>

          {!designs.length && (
            <button
              type="button"
              className="cd-primary-button"
              onClick={openCreate}
            >
              <FiPlus />
              Create your first design
            </button>
          )}
        </div>
      ) : (
        <section className="cd-design-grid">
          {filteredDesigns.map((design) => (
            <article className="cd-design-card" key={design.id}>
              <div className="cd-card-preview">
                <div
                  className={`cd-paper ${
                    design.orientation === "portrait"
                      ? "cd-paper-portrait"
                      : ""
                  }`}
                >
                  <div className="cd-paper-border">
                    <FiAward />
                    <strong>{design.name}</strong>
                    <span>Certificate of Achievement</span>
                    <i />
                    <small>Institute Certificate</small>
                  </div>
                </div>

                {design.isDefault && (
                  <span className="cd-default-label">
                    <FiStar /> Default
                  </span>
                )}
              </div>

              <div className="cd-card-content">
                <div className="cd-card-title-row">
                  <h3>{design.name}</h3>

                  <span
                    className={`cd-status ${
                      design.status === "Active"
                        ? "cd-status-active"
                        : "cd-status-draft"
                    }`}
                  >
                    {design.status}
                  </span>
                </div>

                <p className="cd-description">
                  {design.description || "No description added."}
                </p>

                <div className="cd-card-meta">
                  <span>
                    {design.orientation === "portrait"
                      ? "Portrait"
                      : "Landscape"}
                  </span>

                  <span>Version {design.version || 1}</span>
                </div>

                <div className="cd-card-actions">
                  <button
                    type="button"
                    onClick={() => openEdit(design)}
                    title="Edit design details"
                  >
                    <FiEdit2 /> Edit
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDuplicate(design)}
                    title="Duplicate design"
                  >
                    <FiCopy /> Duplicate
                  </button>

                  <button
                    type="button"
                    onClick={() => handleStatus(design)}
                    title="Change design status"
                  >
                    {design.status === "Active"
                      ? "Move to Draft"
                      : "Activate"}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      navigate(`/admin/certificate-designs/${design.id}/editor`)
                    }
                  >
                    Open Editor
                  </button>
                </div>

                <div className="cd-card-footer">
                  <button
                    type="button"
                    className="cd-default-button"
                    disabled={
                      design.isDefault ||
                      design.status !== "Active"
                    }
                    onClick={() => handleDefault(design)}
                  >
                    <FiStar />
                    {design.isDefault
                      ? "Default design"
                      : "Set as default"}
                  </button>

                  <button
                    type="button"
                    className="cd-delete-button"
                    disabled={design.isDefault}
                    onClick={() => handleDelete(design)}
                    title={
                      design.isDefault
                        ? "Choose another default before deleting"
                        : "Delete design"
                    }
                  >
                    <FiTrash2 />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </section>
      )}

      {modalOpen && (
        <div
          className="cd-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeModal();
          }}
        >
          <section
            className="cd-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cd-modal-title"
          >
            <header className="cd-modal-header">
              <div>
                <h2 id="cd-modal-title">
                  {editingId ? "Edit Certificate Design" : "Create Certificate Design"}
                </h2>
                <p>Enter the basic details for your template.</p>
              </div>

              <button
                type="button"
                className="cd-modal-close"
                onClick={closeModal}
                disabled={saving}
                aria-label="Close"
              >
                <FiX />
              </button>
            </header>

            <form onSubmit={handleSubmit}>
              <label>
                Design name <span>*</span>
                <input
                  name="name"
                  value={form.name}
                  onChange={handleChange}
                  placeholder="e.g. Course Completion Certificate"
                  minLength={2}
                  maxLength={100}
                  required
                />
              </label>

              <label>
                Description
                <textarea
                  name="description"
                  value={form.description}
                  onChange={handleChange}
                  placeholder="Describe when this design should be used..."
                  maxLength={500}
                  rows={3}
                />
              </label>

              <div className="cd-form-row">
                <label>
                  Orientation
                  <select
                    name="orientation"
                    value={form.orientation}
                    onChange={handleChange}
                  >
                    <option value="landscape">Landscape</option>
                    <option value="portrait">Portrait</option>
                  </select>
                </label>

                <label>
                  Status
                  <select
                    name="status"
                    value={form.status}
                    onChange={handleChange}
                  >
                    <option value="Draft">Draft</option>
                    <option value="Active">Active</option>
                  </select>
                </label>
              </div>

              <div className="cd-modal-actions">
                <button
                  type="button"
                  className="cd-cancel-button"
                  onClick={closeModal}
                  disabled={saving}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="cd-primary-button"
                  disabled={saving}
                >
                  {saving
                    ? "Saving..."
                    : editingId
                      ? "Save Changes"
                      : "Create Design"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </main>
  );
};

export default CertificateDesigns;
