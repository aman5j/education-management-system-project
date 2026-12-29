import { useEffect, useState } from "react";
import { FiSlash, FiX } from "react-icons/fi";
import "./CancelLiveClassModal.css";

export default function CancelLiveClassModal({
  liveClass,
  saving,
  onClose,
  onConfirm,
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (liveClass) {
      setReason("");
      setError("");
    }
  }, [liveClass]);

  if (!liveClass) return null;

  const handleSubmit = (event) => {
    event.preventDefault();
    const trimmed = reason.trim();

    if (trimmed.length < 3) {
      setError("Please enter a cancellation reason (at least 3 characters).");
      return;
    }

    setError("");
    onConfirm(liveClass, trimmed);
  };

  return (
    <div
      className="lc-backdrop lc-cancel-modal-root"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <form
        className="lc-modal lc-modal-sm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lc-cancel-title"
        onSubmit={handleSubmit}
        noValidate
      >
        <div className="lc-modal-head">
          <div>
            <h2 id="lc-cancel-title">Cancel Live Class</h2>
            <p>{liveClass.title}</p>
          </div>
          <button
            type="button"
            className="lc-close"
            onClick={onClose}
            disabled={saving}
            aria-label="Close modal"
          >
            <FiX />
          </button>
        </div>

        <div className="lc-modal-body">
          {error && (
            <div className="lc-error-box" role="alert">
              {error}
            </div>
          )}

          <div className="lc-field">
            <label htmlFor="lc-cancel-reason">
              Cancellation Reason <span>*</span>
            </label>
            <textarea
              id="lc-cancel-reason"
              maxLength={500}
              placeholder="Explain why this class is being cancelled..."
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </div>
        </div>

        <div className="lc-modal-foot">
          <button
            type="button"
            className="lc-btn"
            onClick={onClose}
            disabled={saving}
          >
            Keep Class
          </button>
          <button
            type="submit"
            className="lc-btn lc-danger"
            disabled={saving}
          >
            <FiSlash /> {saving ? "Cancelling..." : "Confirm Cancellation"}
          </button>
        </div>
      </form>
    </div>
  );
}
