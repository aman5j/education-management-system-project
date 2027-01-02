
import { useCallback, useEffect, useState } from "react";
import {
  FiPlus,
  FiEdit2,
  FiTrash2,
  FiX,
  FiSave,
  FiCreditCard,
  FiSmartphone,
  FiGrid,
  FiRefreshCw,
  FiImage,
} from "react-icons/fi";

import websiteEditorService from "../../../../services/websiteEditorService";
import { getAssetUrl } from "../../../../utils/assetUrl";
import notification, {
  getApiErrorMessage,
} from "../../../../utils/notification";

import "./PaymentDetailsManagement.css";

const EMPTY_FORM = {
  paymentTypes: [],
  bankDetails: {
    accountHolderName: "",
    bankName: "",
    accountNumber: "",
    ifscCode: "",
    branchName: "",
  },
  upiDetails: {
    upiId: "",
  },
  isActive: true,
  qrCode: null,
  existingQrCodeUrl: "",
};

const PAYMENT_OPTIONS = [
  {
    id: "bank",
    title: "Bank Account",
    description: "Add bank account details for traditional transfers",
    Icon: FiCreditCard,
  },
  {
    id: "upi",
    title: "UPI ID",
    description: "Add UPI ID for instant digital payments",
    Icon: FiSmartphone,
  },
  {
    id: "qr",
    title: "QR Code",
    description: "Upload QR code image for easy scanning",
    Icon: FiGrid,
  },
];

const PAYMENT_LABELS = {
  bank: "Bank Account",
  upi: "UPI ID",
  qr: "QR Code",
};

const formatDate = (value) => {
  if (!value) return "N/A";

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? "N/A"
    : date.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
};

const buildPayload = (form) => {
  const payload = new FormData();

  payload.append(
    "paymentTypes",
    JSON.stringify(form.paymentTypes)
  );

  payload.append(
    "isActive",
    String(form.isActive)
  );

  payload.append(
    "bankDetails",
    JSON.stringify(form.bankDetails)
  );

  payload.append(
    "upiDetails",
    JSON.stringify(form.upiDetails)
  );

  if (form.qrCode) {
    payload.append("qrCode", form.qrCode);
  }

  return payload;
};

function PaymentQrImage({
  qrCodeUrl,
  file = null,
  className = "",
  alt = "Payment QR code",
}) {
  const [imageUrl, setImageUrl] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl = "";

    const loadImage = async () => {
      try {
        setFailed(false);
        setImageUrl("");

        if (file) {
          objectUrl = URL.createObjectURL(file);
        } else if (qrCodeUrl) {
          const blob =
            await websiteEditorService.getPaymentQrImage(
              getAssetUrl(qrCodeUrl)
            );

          if (!blob || !blob.size) {
            throw new Error("QR image is empty.");
          }

          if (!blob.type.startsWith("image/")) {
            throw new Error("Invalid QR image response.");
          }

          objectUrl = URL.createObjectURL(blob);
        } else {
          return;
        }

        if (active) {
          setImageUrl(objectUrl);
        }
      } catch (error) {
        if (active) {
          setFailed(true);
        }
      }
    };

    loadImage();

    return () => {
      active = false;

      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [qrCodeUrl, file]);

  if (failed) {
    return (
      <span className={className}>
        QR image unavailable
      </span>
    );
  }

  if (!imageUrl) {
    return (
      <span className={className}>
        Loading QR image...
      </span>
    );
  }

  return (
    <img
      className={className}
      src={imageUrl}
      alt={alt}
      loading="eager"
      decoding="async"
    />
  );
}

export default function PaymentDetailsManagement({
  embedded = false,
}) {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const loadRecords = useCallback(async () => {
    setLoading(true);

    try {
      const data =
        await websiteEditorService.getWebsitePaymentDetails();

      setRecords(Array.isArray(data) ? data : []);
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) ||
          "Unable to load payment details."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRecords();
  }, [loadRecords]);

  const openAddModal = () => {
    setEditingId(null);
    setForm({
      ...EMPTY_FORM,
      bankDetails: { ...EMPTY_FORM.bankDetails },
      upiDetails: { ...EMPTY_FORM.upiDetails },
    });
    setModalOpen(true);
  };

  const openEditModal = (record) => {
    setEditingId(record._id);

    setForm({
      paymentTypes: [...(record.paymentTypes || [])],

      bankDetails: {
        ...EMPTY_FORM.bankDetails,
        ...(record.bankDetails || {}),
      },

      upiDetails: {
        ...EMPTY_FORM.upiDetails,
        ...(record.upiDetails || {}),
      },

      isActive: record.isActive !== false,
      qrCode: null,
      existingQrCodeUrl: record.hasQrCode
        ? record.qrCodeUrl
        : "",
    });

    setModalOpen(true);
  };

  const closeModal = () => {
    if (saving) return;

    setModalOpen(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
  };

  const togglePaymentType = (type) => {
    setForm((current) => {
      const selected = current.paymentTypes.includes(type);

      return {
        ...current,
        paymentTypes: selected
          ? current.paymentTypes.filter((item) => item !== type)
          : [...current.paymentTypes, type],
      };
    });
  };

  const updateBankField = (field, value) => {
    setForm((current) => ({
      ...current,
      bankDetails: {
        ...current.bankDetails,
        [field]: value,
      },
    }));
  };

  const updateUpiField = (value) => {
    setForm((current) => ({
      ...current,
      upiDetails: {
        upiId: value,
      },
    }));
  };

  const handleQrChange = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) return;

    if (!["image/png", "image/jpeg"].includes(file.type)) {
      notification.warning("Choose a PNG or JPEG image.");
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      notification.warning("QR image must be 2 MB or smaller.");
      return;
    }

    setForm((current) => ({
      ...current,
      qrCode: file,
    }));
  };

  const validateForm = () => {
    if (!form.paymentTypes.length) {
      notification.warning(
        "Please select at least one payment type."
      );
      return false;
    }

    if (form.paymentTypes.includes("bank")) {
      const bank = form.bankDetails;

      if (
        !bank.accountHolderName.trim() ||
        !bank.bankName.trim() ||
        !bank.accountNumber.trim() ||
        !bank.ifscCode.trim() ||
        !bank.branchName.trim()
      ) {
        notification.warning(
          "Complete all required bank account fields."
        );
        return false;
      }

      if (!/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(bank.ifscCode.trim())) {
        notification.warning("Enter a valid IFSC code.");
        return false;
      }

      if (!/^[0-9]{6,34}$/.test(bank.accountNumber.trim())) {
        notification.warning("Enter a valid account number.");
        return false;
      }
    }

    if (form.paymentTypes.includes("upi")) {
      const upi = form.upiDetails.upiId.trim();

      if (!/^[a-z0-9._-]{2,100}@[a-z0-9.-]{2,64}$/i.test(upi)) {
        notification.warning("Enter a valid UPI ID.");
        return false;
      }
    }

    if (form.paymentTypes.includes("qr")) {
      if (!form.qrCode && !form.existingQrCodeUrl) {
        notification.warning("Please upload a QR code image.");
        return false;
      }
    }

    return true;
  };

  const handleSave = async (event) => {
    event.preventDefault();

    if (!validateForm()) return;

    setSaving(true);

    try {
      const payload = buildPayload(form);

      if (editingId) {
        await websiteEditorService.updateWebsitePaymentDetail(
          editingId,
          payload
        );

        notification.success(
          "Payment details updated successfully."
        );
      } else {
        await websiteEditorService.createWebsitePaymentDetail(
          payload
        );

        notification.success(
          "Payment details added successfully."
        );
      }

      setModalOpen(false);
      setEditingId(null);
      await loadRecords();
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) ||
          "Unable to save payment details."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    const confirmed = await notification.confirm({
      title: "Delete payment details?",
      text: "This payment information will be permanently deleted.",
      icon: "warning",
      confirmText: "Delete",
      cancelText: "Cancel",
      confirmButtonColor: "#dc2626",
    });

    if (!confirmed) return;

    try {
      await websiteEditorService.deleteWebsitePaymentDetail(id);

      notification.success(
        "Payment details deleted successfully."
      );

      await loadRecords();
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) ||
          "Unable to delete payment details."
      );
    }
  };

  return (
    <div
      className={`we-payment-management ${
        embedded ? "we-payment-management--embedded" : ""
      }`}
    >
      <div className="we-payment-management-card">
        <div className="we-payment-management-header">
          <h2>Manage Payment Details</h2>

          <button
            type="button"
            className="we-payment-add-button"
            onClick={openAddModal}
          >
            <FiPlus />
            Add New Payment Detail
          </button>
        </div>

        {loading ? (
          <div className="we-payment-loading">
            <FiRefreshCw className="we-payment-spin" />
            Loading payment details...
          </div>
        ) : records.length === 0 ? (
          <div className="we-payment-empty">
            <FiImage />
            <h3>No Payment Details Added</h3>
            <p>
              Add bank account, UPI or QR payment information
              for your website visitors.
            </p>
            <button
              type="button"
              className="we-payment-add-button"
              onClick={openAddModal}
            >
              <FiPlus />
              Add Payment Detail
            </button>
          </div>
        ) : (
          <div className="we-payment-table-wrap">
            <table className="we-payment-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Account Holder</th>
                  <th>Bank Name</th>
                  <th>Account Number</th>
                  <th>IFSC Code</th>
                  <th>UPI ID</th>
                  <th>QR Code</th>
                  <th>Status</th>
                  <th>Created At</th>
                  <th>Actions</th>
                </tr>
              </thead>

              <tbody>
                {records.map((record, index) => (
                  <tr key={record._id}>
                    <td>{index + 1}</td>

                    <td>
                      {record.paymentTypes.includes("bank")
                        ? record.bankDetails?.accountHolderName
                        : "N/A"}
                    </td>

                    <td>
                      {record.paymentTypes.includes("bank")
                        ? record.bankDetails?.bankName
                        : "N/A"}
                    </td>

                    <td>
                      {record.paymentTypes.includes("bank")
                        ? record.bankDetails?.accountNumber
                        : "N/A"}
                    </td>

                    <td>
                      {record.paymentTypes.includes("bank")
                        ? record.bankDetails?.ifscCode
                        : "N/A"}
                    </td>

                    <td>
                      {record.paymentTypes.includes("upi")
                        ? record.upiDetails?.upiId
                        : "N/A"}
                    </td>

                    <td>
                      {record.hasQrCode ? (
                        <PaymentQrImage
                          className="we-payment-table-qr"
                          qrCodeUrl={record.qrCodeUrl}
                          alt="Payment QR code"
                        />
                      ) : (
                        "No QR Code"
                      )}
                    </td>

                    <td>
                      <span
                        className={`we-payment-status ${
                          record.isActive
                            ? "is-active"
                            : "is-inactive"
                        }`}
                      >
                        {record.isActive ? "Active" : "Inactive"}
                      </span>
                    </td>

                    <td>{formatDate(record.createdAt)}</td>

                    <td>
                      <div className="we-payment-actions">
                        <button
                          type="button"
                          className="we-payment-edit"
                          title="Edit"
                          onClick={() => openEditModal(record)}
                        >
                          <FiEdit2 />
                        </button>

                        <button
                          type="button"
                          className="we-payment-delete"
                          title="Delete"
                          onClick={() => handleDelete(record._id)}
                        >
                          <FiTrash2 />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <div
          className="we-payment-modal-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeModal();
            }
          }}
        >
          <form
            className="we-payment-modal"
            onSubmit={handleSave}
          >
            <div className="we-payment-modal-header">
              <h2>
                {editingId
                  ? "Edit Payment Detail"
                  : "Add New Payment Detail"}
              </h2>

              <button
                type="button"
                className="we-payment-modal-close"
                onClick={closeModal}
                disabled={saving}
                aria-label="Close"
              >
                <FiX />
              </button>
            </div>

            <div className="we-payment-modal-body">
              <label className="we-payment-field-label">
                Select Payment Types <span>*</span>
              </label>

              <div className="we-payment-type-list">
                {PAYMENT_OPTIONS.map((option) => {
                  const Icon = option.Icon;
                  const selected =
                    form.paymentTypes.includes(option.id);

                  return (
                    <button
                      type="button"
                      key={option.id}
                      className={`we-payment-type-card ${
                        selected ? "selected" : ""
                      }`}
                      onClick={() => togglePaymentType(option.id)}
                    >
                      <input
                        type="checkbox"
                        checked={selected}
                        readOnly
                        tabIndex={-1}
                      />

                      <Icon className="we-payment-type-icon" />

                      <span>
                        <strong>{option.title}</strong>
                        <small>{option.description}</small>
                      </span>
                    </button>
                  );
                })}
              </div>

              <p className="we-payment-hint">
                Select one or more payment types. Click the cards
                to select or deselect.
              </p>

              {form.paymentTypes.includes("bank") && (
                <section className="we-payment-form-section">
                  <h3>
                    <FiCreditCard />
                    Bank Account Details
                  </h3>

                  <div className="we-payment-form-grid">
                    {[
                      ["accountHolderName", "Account Holder Name"],
                      ["bankName", "Bank Name"],
                      ["accountNumber", "Account Number"],
                      ["ifscCode", "IFSC Code"],
                    ].map(([field, label]) => (
                      <label key={field}>
                        {label} <span>*</span>

                        <input
                          type="text"
                          value={form.bankDetails[field]}
                          onChange={(event) =>
                            updateBankField(
                              field,
                              event.target.value
                            )
                          }
                          placeholder={`Enter ${label.toLowerCase()}`}
                          required
                          maxLength={field === "ifscCode" ? 11 : 120}
                        />
                      </label>
                    ))}

                    <label className="full-width">
                      Branch Name <span>*</span>

                      <input
                        type="text"
                        value={form.bankDetails.branchName}
                        onChange={(event) =>
                          updateBankField(
                            "branchName",
                            event.target.value
                          )
                        }
                        placeholder="Enter the branch name"
                        required
                        maxLength={120}
                      />
                    </label>
                  </div>
                </section>
              )}

              {form.paymentTypes.includes("upi") && (
                <section className="we-payment-form-section">
                  <h3>
                    <FiSmartphone />
                    UPI Details
                  </h3>

                  <label className="we-payment-single-field">
                    UPI ID <span>*</span>

                    <input
                      type="text"
                      value={form.upiDetails.upiId}
                      onChange={(event) =>
                        updateUpiField(event.target.value)
                      }
                      placeholder="example@upi"
                      required
                      maxLength={100}
                    />

                    <small>
                      Example: yourname@paytm or
                      yourname@okaxis.
                    </small>
                  </label>
                </section>
              )}

              {form.paymentTypes.includes("qr") && (
                <section className="we-payment-form-section">
                  <h3>
                    <FiGrid />
                    QR Code Upload
                  </h3>

                  <label className="we-payment-single-field">
                    QR Code Image <span>*</span>

                    <input
                      type="file"
                      accept="image/png,image/jpeg"
                      onChange={handleQrChange}
                    />

                    <small>
                      Upload PNG or JPEG image. Maximum 2 MB.
                      Recommended size: 300 × 300 pixels.
                    </small>
                  </label>

                  {form.qrCode ? (
                    <div className="we-payment-qr-preview">
                      <PaymentQrImage
                        file={form.qrCode}
                        alt="Selected payment QR code"
                      />

                      <span>
                        Selected image: {form.qrCode.name}
                      </span>
                    </div>
                  ) : form.existingQrCodeUrl ? (
                    <div className="we-payment-qr-preview">
                      <PaymentQrImage
                        qrCodeUrl={form.existingQrCodeUrl}
                        alt="Existing QR code"
                      />

                      <span>Existing QR code</span>
                    </div>
                  ) : null}
                </section>
              )}

              <label className="we-payment-active-toggle">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      isActive: event.target.checked,
                    }))
                  }
                />

                <span>
                  <strong>Make this payment detail active</strong>
                  <small>
                    Active payment details will be shown to customers.
                  </small>
                </span>
              </label>
            </div>

            <div className="we-payment-modal-footer">
              <button
                type="button"
                className="we-payment-cancel-button"
                onClick={closeModal}
                disabled={saving}
              >
                Cancel
              </button>

              <button
                type="submit"
                className="we-payment-submit-button"
                disabled={saving}
              >
                {saving ? (
                  <FiRefreshCw className="we-payment-spin" />
                ) : (
                  <FiSave />
                )}

                {saving
                  ? "Saving..."
                  : editingId
                    ? "Update Payment Detail"
                    : "Add Payment Detail"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
