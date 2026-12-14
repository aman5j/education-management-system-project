import { FiX } from "react-icons/fi";
import {
  formatProviderLabel,
  formatScheduleDateTime,
  getProvisioningMeta,
  getStatusClassName,
} from "./liveClassHelpers";

export default function ViewLiveClassModal({ liveClass, onClose }) {
  if (!liveClass) return null;

  const provMeta = getProvisioningMeta(liveClass);

  return (
    <div
      className="lc-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="lc-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lc-view-title"
      >
        <div className="lc-modal-head">
          <div>
            <h2 id="lc-view-title">{liveClass.title}</h2>
            <p>
              Status:{" "}
              <span
                className={`lc-status ${getStatusClassName(liveClass.status)}`}
              >
                {liveClass.status}
              </span>
            </p>
          </div>
          <button
            type="button"
            className="lc-close"
            onClick={onClose}
            aria-label="Close details"
          >
            <FiX />
          </button>
        </div>

        <div className="lc-modal-body">
          <div className="lc-detail-grid">
            <div className="lc-detail-item">
              <span>Course</span>
              <strong>{liveClass.course?.title || "—"}</strong>
            </div>

            <div className="lc-detail-item">
              <span>Subject</span>
              <strong>
                {liveClass.subject?.name
                  ? `${liveClass.subject.name}${
                      liveClass.subject.code
                        ? ` (${liveClass.subject.code})`
                        : ""
                    }`
                  : "General course session"}
              </strong>
            </div>

            <div className="lc-detail-item">
              <span>Batch</span>
              <strong>
                {liveClass.batch?.name || "—"}
                {liveClass.batch?.status ? ` (${liveClass.batch.status})` : ""}
              </strong>
            </div>

            <div className="lc-detail-item">
              <span>Assigned Faculty</span>
              <strong>
                {liveClass.faculty?.name || "—"}
                {liveClass.faculty?.role ? ` (${liveClass.faculty.role})` : ""}
              </strong>
            </div>

            <div className="lc-detail-item">
              <span>Scheduled Start</span>
              <strong>{formatScheduleDateTime(liveClass.scheduledStartAt)}</strong>
            </div>

            <div className="lc-detail-item">
              <span>Scheduled End</span>
              <strong>{formatScheduleDateTime(liveClass.scheduledEndAt)}</strong>
            </div>

            <div className="lc-detail-item">
              <span>Video Provider</span>
              <strong>{formatProviderLabel(liveClass.provider)}</strong>
            </div>

            <div className="lc-detail-item">
              <span>Meeting Space Status</span>
              <div>
                <span className={`lc-prov-badge ${provMeta.className}`}>
                  {provMeta.label}
                </span>
                {liveClass.meetingProvisioning?.lastErrorMessage && (
                  <p style={{ marginTop: 6, color: "#b42318", fontSize: 12 }}>
                    {liveClass.meetingProvisioning.lastErrorMessage}
                  </p>
                )}
              </div>
            </div>

            <div className="lc-detail-item is-full">
              <span>Last Updated</span>
              <strong>{formatScheduleDateTime(liveClass.updatedAt)}</strong>
            </div>

            <div className="lc-detail-item is-full">
              <span>Description</span>
              <p>{liveClass.description || "No description provided."}</p>
            </div>

            {liveClass.status === "Cancelled" && (
              <div className="lc-detail-item is-full">
                <span>Cancellation Details</span>
                <p>
                  <strong>Reason:</strong>{" "}
                  {liveClass.cancellationReason || "—"}
                </p>
                <p style={{ marginTop: 4 }}>
                  <strong>Cancelled At:</strong>{" "}
                  {formatScheduleDateTime(liveClass.cancelledAt)}
                </p>
              </div>
            )}
          </div>

          <div className="lc-phase-note">
            Meeting join links and Start/End session controls are restricted to
            the authorized conduct and join workflow in the next phase.
          </div>
        </div>

        <div className="lc-modal-foot">
          <button type="button" className="lc-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
