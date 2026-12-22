import { useEffect, useState } from "react";
import { FiChevronLeft, FiChevronRight, FiVideo, FiX } from "react-icons/fi";
import {
  formatAudienceSummary,
  formatConductorSummary,
  formatCourseSummary,
  formatHostSummary,
  formatMeetingPlatformLabel,
  formatScheduleDateTime,
  getStatusClassName,
} from "./liveClassHelpers";
import { useDrawerClose } from "./LiveClassDrawerHeader";
import "./ViewLiveClassModal.css";

const TABS = ["General info", "People", "Schedule"];

const formatDuration = (start, end) => {
  const mins = Math.round((new Date(end) - new Date(start)) / 60000);
  if (!Number.isFinite(mins) || mins <= 0) return "";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return [h && `${h} hr`, m && `${m} min`].filter(Boolean).join(" ");
};

const Row = ({ label, value }) => (
  <div className="lcv-row">
    <dt>{label}</dt>
    <dd>{value}</dd>
  </div>
);

const Entry = ({ title, children }) => (
  <div className="lcv-entry">
    <h4>{title}</h4>
    <p>{children}</p>
  </div>
);

export default function ViewLiveClassModal({ liveClass, onClose }) {
  const [closing, requestClose] = useDrawerClose(onClose);
  const [tab, setTab] = useState(0);
  const isOpen = Boolean(liveClass);
  const classId = liveClass?._id || liveClass?.id;

  useEffect(() => setTab(0), [classId, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e) => e.key === "Escape" && requestClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, requestClose]);

  if (!liveClass) return null;

  const platformLabel = formatMeetingPlatformLabel(liveClass);
  const courseCount = liveClass.courses?.length || 0;
  const duration = formatDuration(liveClass.scheduledStartAt, liveClass.scheduledEndAt);
  const { subject, batch } = liveClass;

  return (
    <div
      className={`lcv-backdrop ${closing ? "is-closing" : ""}`}
      onMouseDown={(e) => e.target === e.currentTarget && requestClose()}
    >
      <aside
        className={`lcv-drawer ${getStatusClassName(liveClass.status)}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="lc-view-title"
      >
        <div className="lcv-topbar">
          <button type="button" className="lcv-nav" disabled={tab === 0} onClick={() => setTab(tab - 1)} aria-label="Previous tab">
            <FiChevronLeft />
          </button>
          <button type="button" className="lcv-nav" disabled={tab === TABS.length - 1} onClick={() => setTab(tab + 1)} aria-label="Next tab">
            <FiChevronRight />
          </button>
          <span>Class details</span>
          <button type="button" className="lcv-close" onClick={requestClose} aria-label="Close details">
            <FiX />
          </button>
        </div>

        <div className="lcv-scroll">
          <div className="lcv-cover">
            <div className="lcv-avatar"><FiVideo /></div>
            <span className="lcv-status">{liveClass.status}</span>
          </div>

          <div className="lcv-profile">
            <h2 id="lc-view-title">{liveClass.title}</h2>
            <p>{platformLabel}{duration && `, ${duration}`}</p>
          </div>

          <nav className="lcv-tabs">
            {TABS.map((name, i) => (
              <button key={name} type="button" className={tab === i ? "is-active" : ""} onClick={() => setTab(i)}>
                {name}
              </button>
            ))}
          </nav>

          <div className="lcv-content" key={tab}>
            {tab === 0 && (
              <>
                {liveClass.status === "Cancelled" && (
                  <div className="lcv-alert">
                    <strong>Cancelled: {liveClass.cancellationReason || "No reason given"}</strong>
                    <span>{formatScheduleDateTime(liveClass.cancelledAt)}</span>
                  </div>
                )}
                <h3>About this class</h3>
                <p className="lcv-text">{liveClass.description || "No description provided."}</p>

                <h3>Academic details</h3>
                <dl>
                  <Row label={courseCount > 1 ? "Courses" : "Course"} value={formatCourseSummary(liveClass)} />
                  <Row
                    label="Subject"
                    value={subject?.name ? `${subject.name}${subject.code ? ` (${subject.code})` : ""}` : "Optional / Not restricted"}
                  />
                  <Row
                    label="Batch"
                    value={`${batch?.name || "Optional / Not restricted"}${batch?.status ? ` (${batch.status})` : ""}`}
                  />
                </dl>

                <h3>Meeting</h3>
                <dl>
                  <Row label="Platform" value={platformLabel} />
                  <Row label="Mode" value="Manual Meeting Link" />
                </dl>

                <p className="lcv-note">
                  Meeting URLs are returned only through authorized Start/Join actions and are never
                  included in ordinary list or detail responses. Ending an EMS live session marks it
                  Completed in EMS without disconnecting an ongoing external meeting on {platformLabel}.
                </p>
              </>
            )}

            {tab === 1 && (
              <>
                <h3>Teaching team</h3>
                <Entry title="Host (Creator)">{formatHostSummary(liveClass)}</Entry>
                <Entry title="Assigned faculty">{formatConductorSummary(liveClass)}</Entry>
                <h3>Who can attend</h3>
                <Entry title="Audience configuration">{formatAudienceSummary(liveClass)}</Entry>
              </>
            )}

            {tab === 2 && (
              <>
                <h3>Timeline</h3>
                <Entry title="Scheduled start">{formatScheduleDateTime(liveClass.scheduledStartAt)}</Entry>
                <Entry title="Scheduled end">{formatScheduleDateTime(liveClass.scheduledEndAt)}</Entry>
                {liveClass.actualStartedAt && (
                  <Entry title="Actual start">{formatScheduleDateTime(liveClass.actualStartedAt)}</Entry>
                )}
                {liveClass.actualEndedAt && (
                  <Entry title="Actual end">{formatScheduleDateTime(liveClass.actualEndedAt)}</Entry>
                )}
                <Entry title="Last updated">{formatScheduleDateTime(liveClass.updatedAt)}</Entry>
              </>
            )}
          </div>
        </div>

        <div className="lcv-foot">
          <button type="button" onClick={requestClose}>Close</button>
        </div>
      </aside>
    </div>
  );
}