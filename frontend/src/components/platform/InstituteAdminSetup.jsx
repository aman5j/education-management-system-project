
import { useState } from "react";
import { FiUserPlus, FiX, FiSave } from "react-icons/fi";

import platformInstituteService from "../../services/platformInstituteService";
import notification, {
  getApiErrorMessage,
} from "../../utils/notification";

import "./InstituteAdminSetup.css";

const initialForm = {
  name: "",
  email: "",
  phone: "",
  password: "",
};

const InstituteAdminSetup = ({ institute, onCreated }) => {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(initialForm);

  const instituteId = institute?._id || institute?.id;

  const handleChange = (event) => {
    const { name, value } = event.target;

    setForm((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  const closeModal = () => {
    if (saving) return;

    setOpen(false);
    setForm(initialForm);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (!instituteId) {
      notification.error("Institute ID is missing.");
      return;
    }

    if (form.password.length < 12) {
      notification.warning(
        "Use an initial password containing at least 12 characters."
      );
      return;
    }

    try {
      setSaving(true);

      const result =
        await platformInstituteService.createInstituteAdmin(
          instituteId,
          {
            name: form.name.trim(),
            email: form.email.trim().toLowerCase(),
            phone: form.phone.trim(),
            password: form.password,
          }
        );

      notification.success(
        result.message ||
          "Institute Admin account created successfully."
      );

      setOpen(false);
      setForm(initialForm);

      if (onCreated) {
        onCreated(result.data?.admin);
      }
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className="platform-institute-admin-trigger"
        title="Create institute Admin account"
        onClick={() => setOpen(true)}
        disabled={!instituteId}
      >
        <FiUserPlus />
      </button>

      {open && (
        <div
          className="institute-admin-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeModal();
            }
          }}
        >
          <section
            className="institute-admin-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="institute-admin-title"
          >
            <header className="institute-admin-modal-header">
              <div>
                <span>INSTITUTE ACCOUNT SETUP</span>
                <h2 id="institute-admin-title">
                  Create Institute Admin
                </h2>
              </div>

              <button
                type="button"
                onClick={closeModal}
                disabled={saving}
                aria-label="Close"
              >
                <FiX />
              </button>
            </header>

            <div className="institute-admin-target">
              <span>Selected institute</span>
              <strong>{institute.name}</strong>
              <small>
                Institute ID: {instituteId}
              </small>
            </div>

            <form onSubmit={handleSubmit}>
              <label>
                Admin full name *
                <input
                  name="name"
                  value={form.name}
                  onChange={handleChange}
                  placeholder="Enter Admin name"
                  minLength={2}
                  maxLength={100}
                  required
                />
              </label>

              <label>
                Admin email *
                <input
                  name="email"
                  type="email"
                  value={form.email}
                  onChange={handleChange}
                  placeholder="admin@example.com"
                  maxLength={254}
                  required
                />
              </label>

              <label>
                Phone number
                <input
                  name="phone"
                  value={form.phone}
                  onChange={handleChange}
                  placeholder="Enter phone number"
                  maxLength={25}
                />
              </label>

              <label>
                Initial password *
                <input
                  name="password"
                  type="password"
                  value={form.password}
                  onChange={handleChange}
                  placeholder="At least 12 characters"
                  minLength={12}
                  maxLength={128}
                  autoComplete="new-password"
                  required
                />
                <small>
                  This password is hashed by the backend before storage.
                  Share it securely with the institute Admin.
                </small>
              </label>

              <div className="institute-admin-notice">
                This account will have the Admin role and will be
                assigned to this institute by the backend. It cannot
                log in until the institute is provisioned and activated.
              </div>

              <footer className="institute-admin-modal-actions">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={saving}
                  className="institute-admin-cancel"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={saving}
                  className="institute-admin-submit"
                >
                  <FiSave />
                  {saving ? "Creating..." : "Create Admin"}
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}
    </>
  );
};

export default InstituteAdminSetup;
