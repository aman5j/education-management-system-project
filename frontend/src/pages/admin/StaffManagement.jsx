import { useCallback, useEffect, useRef, useState } from "react";

import staffService from "../../services/staffService";
import roleService from "../../services/roleService";

import notification, {
  getApiErrorMessage,
} from "../../utils/notification";

import Pagination from "../../components/common/Pagination";
import "./StaffManagement.css";

import { FiKey, FiPlus, FiSearch, FiX } from "react-icons/fi";

const emptyForm = {
  name: "",
  email: "",
  phone: "",
  password: "",
  assignedRoleId: "",
};

const DEFAULT_PAGINATION = {
  page: 1,
  total: 0,
  totalPages: 0,
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const STATUS_TABS = [
  { value: "", label: "All" },
  { value: "active", label: "Active" },
  { value: "suspended", label: "Suspended" },
];

// Strong random password, without look-alike characters (0/O, 1/l/I).
const generatePassword = () => {
  const chars =
    "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789@#$%";
  const values = crypto.getRandomValues(new Uint32Array(14));

  return Array.from(values, (value) => chars[value % chars.length]).join("");
};

export default function StaffManagement() {
  const [staff, setStaff] = useState([]);
  const [roles, setRoles] = useState([]);

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);

  const [pagination, setPagination] = useState(DEFAULT_PAGINATION);

  const [loading, setLoading] = useState(true);
  const [rolesLoading, setRolesLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [showForm, setShowForm] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [fieldErrors, setFieldErrors] = useState({});

  const [busyAction, setBusyAction] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  // Prevent outdated requests from overwriting newer results.
  const staffRequestId = useRef(0);
  const rolesRequestId = useRef(0);

  const activeRoles = roles.filter(
    (role) => role.isActive !== false
  );

  // ---------------------------------------
  // Load staff
  // ---------------------------------------

  const loadStaff = useCallback(async () => {
    const requestId = ++staffRequestId.current;

    setLoading(true);

    try {
      const response = await staffService.getStaff({
        search: search.trim(),
        status,
        page,
        limit,
      });

      if (requestId !== staffRequestId.current) return;

      const data = response?.data || {};

      setStaff(Array.isArray(data.staff) ? data.staff : []);

      setPagination(
        data.pagination || {
          ...DEFAULT_PAGINATION,
          page,
        }
      );
    } catch (error) {
      if (requestId !== staffRequestId.current) return;

      notification.error(
        getApiErrorMessage(error),
        { id: "staff-list-error" }
      );
    } finally {
      if (requestId === staffRequestId.current) {
        setLoading(false);
      }
    }
  }, [search, status, page, limit, reloadKey]);

  // ---------------------------------------
  // Load staff roles
  // ---------------------------------------

  const loadRoles = useCallback(async () => {
    const requestId = ++rolesRequestId.current;

    setRolesLoading(true);

    try {
      const response = await roleService.getRoles({
        silent: true,
      });

      if (requestId !== rolesRequestId.current) return;

      const data = response?.data;

      const roleList = Array.isArray(data?.data)
        ? data.data
        : Array.isArray(data)
          ? data
          : [];

      setRoles(roleList);
    } catch (error) {
      if (requestId !== rolesRequestId.current) return;

      notification.error(
        getApiErrorMessage(error),
        { id: "staff-roles-error" }
      );
    } finally {
      if (requestId === rolesRequestId.current) {
        setRolesLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    loadStaff();

    return () => {
      staffRequestId.current += 1;
    };
  }, [loadStaff]);

  useEffect(() => {
    loadRoles();

    return () => {
      rolesRequestId.current += 1;
    };
  }, [loadRoles]);

  // ---------------------------------------
  // Form handling
  // ---------------------------------------

  const updateField = (event) => {
    const { name, value } = event.target;

    setForm((current) => ({
      ...current,
      [name]: value,
    }));

    setFieldErrors((current) => ({
      ...current,
      [name]: "",
    }));
  };

  const openCreateForm = () => {
    setForm(emptyForm);
    setFieldErrors({});
    setShowPassword(false);
    setShowForm(true);
  };

  const closeCreateForm = () => {
    if (saving) return;

    setShowForm(false);
    setForm(emptyForm);
    setFieldErrors({});
    setShowPassword(false);
  };

  const validateForm = () => {
    const errors = {};

    const name = form.name.trim();
    const email = form.email.trim();
    const password = form.password;

    if (!name) {
      errors.name = "Please enter the staff name.";
    } else if (name.length < 2 || name.length > 100) {
      errors.name = "Name must contain 2–100 characters.";
    }

    if (!email) {
      errors.email = "Please enter the email address.";
    } else if (!EMAIL_REGEX.test(email)) {
      errors.email = "Please enter a valid email address.";
    }

    if (!form.assignedRoleId) {
      errors.assignedRoleId = "Please select a staff role.";
    } else if (
      !activeRoles.some(
        (role) => String(role.id) === String(form.assignedRoleId)
      )
    ) {
      errors.assignedRoleId = "Please select an active staff role.";
    }

    if (!password) {
      errors.password = "Please enter the initial password.";
    } else if (password.length < 12 || password.length > 128) {
      errors.password = "Password must contain 12–128 characters.";
    }

    setFieldErrors(errors);

    return Object.keys(errors).length === 0;
  };

  // ---------------------------------------
  // Create staff account
  // ---------------------------------------

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (saving || !validateForm()) return;

    setSaving(true);

    try {
      await staffService.createStaff({
        name: form.name.trim(),
        email: form.email.trim().toLowerCase(),
        phone: form.phone.trim(),
        password: form.password,
        assignedRoleId: form.assignedRoleId,
      });

      notification.success("Staff account created successfully.");

      setShowForm(false);
      setForm(emptyForm);
      setFieldErrors({});
      setShowPassword(false);

      setPage(1);
      setSearch("");
      setStatus("");
      // Reload even when the filters above were already empty.
      setReloadKey((key) => key + 1);
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  // ---------------------------------------
  // Suspend / Reactivate
  // ---------------------------------------

  const handleStatusChange = async (member) => {
    if (busyAction) return;

    const isActive = member.status === "active";
    const nextStatus = isActive ? "suspended" : "active";

    const confirmed = await notification.confirmStatusChange({
      itemName: member.name,
      action: isActive ? "suspend" : "reactivate",
    });

    if (!confirmed) return;

    setBusyAction(`${member.id}-status`);

    try {
      await staffService.updateStatus(member.id, nextStatus);

      notification.success(
        `${member.name}'s account has been ${
          nextStatus === "active" ? "reactivated" : "suspended"
        } successfully.`
      );

      await loadStaff();
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setBusyAction("");
    }
  };

  // ---------------------------------------
  // Reset password
  // ---------------------------------------

  const handlePasswordReset = async (member) => {
    if (busyAction) return;

    // The password prompt already contains its own
    // confirmation button. Do not ask for confirmation twice.
    const newPassword = await notification.promptPassword({
      title: "Reset staff password",
      text: `Enter a new temporary password for ${member.name}.`,
      confirmText: "Reset password",
      minLength: 12,
      maxLength: 128,
    });

    if (newPassword === null) return;

    setBusyAction(`${member.id}-password`);

    try {
      const response = await staffService.resetPassword(
        member.id,
        newPassword
      );

      notification.success(
        response?.message ||
        `Password reset successfully for ${member.name}.`
      );
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setBusyAction("");
    }
  };

  // ---------------------------------------
  // Close the side panel with the Escape key
  // ---------------------------------------

  useEffect(() => {
    if (!showForm || saving) return undefined;

    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;

      setShowForm(false);
      setForm(emptyForm);
      setFieldErrors({});
      setShowPassword(false);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showForm, saving]);

  const fillPassword = () => {
    setForm((current) => ({ ...current, password: generatePassword() }));
    setFieldErrors((current) => ({ ...current, password: "" }));
    setShowPassword(true);
  };

  const fieldError = (name) =>
    fieldErrors[name] && (
      <small className="field-error">{fieldErrors[name]}</small>
    );

  // ---------------------------------------
  // Render
  // ---------------------------------------

  return (
    <main className="staff-management sm">
      <header className="page-header">
        <div>
          <h1>Staff Management</h1>
          <p>Add staff, turn their access on or off, and reset passwords.</p>
        </div>

        <button type="button" className="themebtn" onClick={openCreateForm}>
          <FiPlus /> Create Staff
        </button>
      </header>

      <section className="sm-card common-card">
        <div className="panel-header">
          <div className="student-profile__tabs" role="group" aria-label="Filter by status">
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.label}
                type="button"
                className={status === tab.value ? "active" : ""}
                aria-pressed={status === tab.value}
                onClick={() => {
                  setStatus(tab.value);
                  setPage(1);
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div>
            <div className="input-search">
            <FiSearch />
            <input
              type="search"
              value={search}
              onChange={(event) => {
                setPage(1);
                setSearch(event.target.value);
              }}
              placeholder="Search staff..."
              aria-label="Search staff"
            />
          </div>
          </div>
        </div>

        {loading && staff.length === 0 ? (
          <p className="sm-state">Loading staff accounts...</p>
        ) : staff.length === 0 ? (
          <div className="sm-state">
            <strong>No staff accounts found</strong>
            <p>
              {search || status
                ? "Try another search or choose the All tab."
                : "Click Create Staff to add your first member."}
            </p>
          </div>
        ) : (
          <table className={`sm-table ${loading ? "is-loading" : ""}`}>
            <thead>
              <tr>
                <th>Staff</th>
                <th>Role</th>
                <th>Phone</th>
                <th>Created</th>
                <th>Access</th>
                <th>Password</th>
              </tr>
            </thead>

            <tbody>
              {staff.map((member) => {
                const isActive = member.status === "active";
                const statusBusy = busyAction === `${member.id}-status`;
                const passwordBusy = busyAction === `${member.id}-password`;

                return (
                  <tr key={member.id}>
                    <td>
                      <div className="sm-person">
                        <span className="sm-avatar">
                          {member.name?.charAt(0)?.toUpperCase() || "S"}
                        </span>
                        <div>
                          <strong className="tabletitle">{member.name}</strong>
                          <a href={`mailto:${member.email}`}>{member.email}</a>
                        </div>
                      </div>
                    </td>

                    <td data-label="Role">
                      <span className="sm-role">
                        {member.assignedRole?.label ||
                          member.assignedRole?.name ||
                          "No role assigned"}
                      </span>
                    </td>

                    <td data-label="Phone">
                      {member.phone ? (
                        <a href={`tel:${member.phone}`}>{member.phone}</a>
                      ) : (
                        "—"
                      )}
                    </td>

                    <td data-label="Created">
                      {member.createdAt
                        ? new Date(member.createdAt).toLocaleDateString("en-IN", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })
                        : "—"}
                    </td>

                    <td data-label="Access">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isActive}
                        aria-label={`Account access for ${member.name}`}
                        className="sm-switch"
                        disabled={Boolean(busyAction)}
                        onClick={() => handleStatusChange(member)}
                      >
                        <i />
                        {statusBusy
                          ? "Please wait..."
                          : isActive
                            ? "Active"
                            : "Suspended"}
                      </button>
                    </td>

                    <td data-label="Password">
                      <button
                        type="button"
                        className="tablebtn accept"
                        disabled={Boolean(busyAction)}
                        onClick={() => handlePasswordReset(member)}
                      >
                        <FiKey /> {passwordBusy ? "Resetting..." : "Reset"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        <Pagination
          page={page}
          totalPages={pagination.totalPages}
          total={pagination.total}
          itemCount={staff.length}
          itemLabel="staff accounts"
          limit={limit}
          loading={loading}
          onPageChange={setPage}
          onLimitChange={(nextLimit) => {
            setLimit(nextLimit);
            setPage(1);
          }}
        />
      </section>

      {showForm && (
        <div className="sm-overlay">
          <form
            className="sm-drawer"
            onSubmit={handleSubmit}
            noValidate
            role="dialog"
            aria-modal="true"
            aria-labelledby="sm-drawer-title"
          >
            <div className="sm-drawer__head">
              <h2 id="sm-drawer-title">New staff member</h2>
              <button
                type="button"
                className="sm-btn"
                onClick={closeCreateForm}
                disabled={saving}
                aria-label="Close"
              >
                <FiX />
              </button>
            </div>

            <div className="sm-drawer__body">
              <div className="input-felid admission-form-full">
                <label>Full name <span className="required">*</span> </label>
                <input
                  name="name"
                  value={form.name}
                  onChange={updateField}
                  maxLength={100}
                  autoFocus
                  autoComplete="off"
                  placeholder="Enter staff name"
                  aria-invalid={!!fieldErrors.name}
                />
                {fieldError("name")}
              </div>

              <div className="input-felid admission-form-full">
                <label>Email address <span className="required">*</span></label>
                <input
                  name="email"
                  type="email"
                  value={form.email}
                  onChange={updateField}
                  autoComplete="off"
                  placeholder="staff@example.com"
                  aria-invalid={!!fieldErrors.email}
                />
                {fieldError("email")}
              </div>

             <div className="input-felid admission-form-full">
                <label>Phone number</label>
                <input
                  name="phone"
                  type="tel"
                  value={form.phone}
                  onChange={updateField}
                  maxLength={30}
                  autoComplete="off"
                  placeholder="Enter phone number"
                />
              </div>

             <div className="input-felid admission-form-full">
                <label>Staff role <span className="required">*</span></label>
                <select
                  name="assignedRoleId"
                  value={form.assignedRoleId}
                  onChange={updateField}
                  disabled={rolesLoading}
                  aria-invalid={!!fieldErrors.assignedRoleId}
                >
                  <option value="">
                    {rolesLoading ? "Loading roles..." : "Select a staff role"}
                  </option>
                  {activeRoles.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.label || role.name}
                    </option>
                  ))}
                </select>
                {fieldError("assignedRoleId")}
                {!rolesLoading && activeRoles.length === 0 && (
                  <small>
                    No active staff roles found. Create a role under Settings →
                    Roles first.
                  </small>
                )}
              </div>

              <div className="input-felid admission-form-full">
                <label htmlFor="sm-password">Initial password <span className="required">*</span></label>
                <div className="sm-password">
                  <input
                    id="sm-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    value={form.password}
                    onChange={updateField}
                    maxLength={128}
                    autoComplete="new-password"
                    placeholder="At least 12 characters"
                    aria-invalid={!!fieldErrors.password}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                  >
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
                {fieldError("password")}
                <button type="button" className="sm-link" onClick={fillPassword}>
                  Generate strong password
                </button>
              </div>
                              <small>Note it down and share it securely with the staff member.</small>

            </div>

            <footer className="sm-drawer__foot">
              {/* <button
                type="button"
                className="themebtn themebtnline"
                onClick={closeCreateForm}
                disabled={saving}
              >
                Cancel
              </button> */}
              <button
                type="submit"
                className="themebtn fullwidth"
                disabled={saving || rolesLoading || activeRoles.length === 0}
              >
                {saving ? "Creating..." : "Create Staff"}
              </button>
            </footer>
          </form>
        </div>
      )}
    </main>
  );
}