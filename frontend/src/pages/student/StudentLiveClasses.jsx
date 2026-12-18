import { useCallback, useEffect, useState } from "react";
import {
  FiAlertCircle,
  FiCalendar,
  FiCheckCircle,
  FiClock,
  FiExternalLink,
  FiEye,
  FiRadio,
  FiRefreshCw,
  FiSearch,
  FiVideo,
  FiX,
} from "react-icons/fi";

import Pagination from "../../components/common/Pagination";
import {
  getStudentLiveClass,
  getStudentLiveClasses,
  joinStudentLiveClass,
} from "../../services/liveClassService";
import notification, { getApiErrorMessage } from "../../utils/notification";
import {
  DEFAULT_PAGINATION,
  buildLocalDateBoundsUtc,
  formatConductorSummary,
  formatCourseSummary,
  formatHostSummary,
  formatMeetingPlatformLabel,
  formatScheduleDateTime,
  getResponseData,
  getStatusClassName,
  isManualLiveClass,
  openMeetingUrlSafe,
} from "../admin/liveClasses/liveClassHelpers";
import "../../styles/LiveClasses.css";
import "./StudentLiveClasses.css";

const DEFAULT_STUDENT_SUMMARY = {
  live: 0,
  upcoming: 0,
  completed: 0,
  total: 0,
};

const getStudentStatusLabel = (status) => {
  if (status === "Scheduled") return "Upcoming";
  return status || "—";
};

export default function StudentLiveClasses() {
  const [liveClasses, setLiveClasses] = useState([]);
  const [summary, setSummary] = useState(DEFAULT_STUDENT_SUMMARY);
  const [pagination, setPagination] = useState(DEFAULT_PAGINATION);

  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);

  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [selectedClass, setSelectedClass] = useState(null);
  const [detailLoadingId, setDetailLoadingId] = useState("");
  const [joiningId, setJoiningId] = useState("");
  const [blockedSession, setBlockedSession] = useState(null);

  const loadStudentLiveClasses = useCallback(async () => {
    setLoading(true);
    setErrorMessage("");
    try {
      const params = { page, limit };
      if (statusFilter) params.status = statusFilter;
      if (debouncedSearch.trim()) params.search = debouncedSearch.trim();

      if (dateFilter) {
        const bounds = buildLocalDateBoundsUtc(dateFilter);
        if (bounds) {
          params.dateFrom = bounds.dateFrom;
          params.dateTo = bounds.dateTo;
        }
      }

      const response = await getStudentLiveClasses(params);
      const data = getResponseData(response);

      setLiveClasses(
        Array.isArray(data?.liveClasses) ? data.liveClasses : []
      );
      setPagination(data?.pagination || DEFAULT_PAGINATION);
      setSummary(data?.summary || DEFAULT_STUDENT_SUMMARY);
    } catch (error) {
      setLiveClasses([]);
      setSummary(DEFAULT_STUDENT_SUMMARY);
      setPagination(DEFAULT_PAGINATION);
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }, [page, limit, statusFilter, debouncedSearch, dateFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadStudentLiveClasses();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadStudentLiveClasses]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const onEscape = (event) => {
      if (event.key === "Escape") {
        setSelectedClass(null);
      }
    };
    window.addEventListener("keydown", onEscape);
    return () => {
      window.removeEventListener("keydown", onEscape);
      setBlockedSession(null);
    };
  }, []);

  const handleSelectStatus = (nextStatus) => {
    setStatusFilter(nextStatus);
    setPage(1);
  };

  const handleOpenDetails = async (item) => {
    if (detailLoadingId || joiningId) return;
    setDetailLoadingId(item.id);
    try {
      const response = await getStudentLiveClass(item.id);
      const data = getResponseData(response);
      setSelectedClass(data?.liveClass || item);
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error));
    } finally {
      setDetailLoadingId("");
    }
  };

  const handleJoinClass = async (item) => {
    if (joiningId || detailLoadingId) return;
    setJoiningId(item.id);
    setErrorMessage("");
    setBlockedSession(null);

    try {
      const response = await joinStudentLiveClass(item.id);
      const data = getResponseData(response);
      const platformLabel = formatMeetingPlatformLabel(
        data?.meetingSession || item
      );
      const result = openMeetingUrlSafe(data?.meetingSession);

      if (!result.valid) {
        const msg =
          "Unable to open this live class because the meeting link is invalid or unavailable.";
        setErrorMessage(msg);
        notification.error(msg);
        await loadStudentLiveClasses();
        return;
      }

      if (!result.opened) {
        setBlockedSession({
          classId: item.id,
          title: item.title,
          platformLabel,
          url: result.url,
        });
        notification.warning(
          `Your browser blocked the ${platformLabel} popup. Click 'Open ${platformLabel}' in the banner to join.`
        );
        return;
      }

      notification.success(`Opening ${platformLabel} in a new tab...`);
    } catch (error) {
      const msg = getApiErrorMessage(error);
      setErrorMessage(msg);
      notification.error(msg);
      if (selectedClass?.id === item.id) {
        setSelectedClass(null);
      }
      await loadStudentLiveClasses();
    } finally {
      setJoiningId("");
    }
  };

  const tabs = [
    { label: `All (${summary.total ?? 0})`, value: "" },
    { label: `Live Now (${summary.live ?? 0})`, value: "Live" },
    { label: `Upcoming (${summary.upcoming ?? 0})`, value: "Scheduled" },
    { label: `Completed (${summary.completed ?? 0})`, value: "Completed" },
  ];

  const isFiltered = Boolean(
    statusFilter || debouncedSearch.trim() || dateFilter
  );

  return (
    <div className="slc-page">
      <header className="slc-header">
        <div>
          <p className="slc-eyebrow">STUDENT PORTAL</p>
          <h1>My Live Classes</h1>
          <p className="slc-subtitle">
            View upcoming, live, and completed classes scheduled for your active
            course and batch admissions.
          </p>
        </div>

        <button
          type="button"
          className="slc-refresh"
          onClick={loadStudentLiveClasses}
          disabled={loading}
        >
          <FiRefreshCw className={loading ? "lc-spin" : ""} /> Refresh
        </button>
      </header>

      <section className="slc-summary" aria-label="Live classes summary">
        <button
          type="button"
          className={`slc-summary-card ${statusFilter === "Live" ? "is-active" : ""}`}
          onClick={() => handleSelectStatus(statusFilter === "Live" ? "" : "Live")}
        >
          <span className="slc-summary-icon is-live">
            <FiRadio />
          </span>
          <div>
            <span>Live Now</span>
            <strong>{summary.live ?? 0}</strong>
          </div>
        </button>

        <button
          type="button"
          className={`slc-summary-card ${statusFilter === "Scheduled" ? "is-active" : ""}`}
          onClick={() =>
            handleSelectStatus(statusFilter === "Scheduled" ? "" : "Scheduled")
          }
        >
          <span className="slc-summary-icon is-upcoming">
            <FiClock />
          </span>
          <div>
            <span>Upcoming</span>
            <strong>{summary.upcoming ?? 0}</strong>
          </div>
        </button>

        <button
          type="button"
          className={`slc-summary-card ${statusFilter === "Completed" ? "is-active" : ""}`}
          onClick={() =>
            handleSelectStatus(statusFilter === "Completed" ? "" : "Completed")
          }
        >
          <span className="slc-summary-icon is-completed">
            <FiCheckCircle />
          </span>
          <div>
            <span>Completed</span>
            <strong>{summary.completed ?? 0}</strong>
          </div>
        </button>
      </section>

      <section className="slc-panel">
        <div className="slc-toolbar">
          <div className="slc-tabs" role="tablist" aria-label="Filter live classes">
            {tabs.map((tab) => (
              <button
                key={tab.label}
                type="button"
                role="tab"
                aria-selected={statusFilter === tab.value}
                className={`slc-tab ${statusFilter === tab.value ? "is-active" : ""}`}
                onClick={() => handleSelectStatus(tab.value)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="slc-filters">
            <div className="lc-filter-control lc-filter-search">
              <FiSearch />
              <input
                type="search"
                placeholder="Search by class title"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                aria-label="Search live classes"
              />
            </div>

            <div className="lc-filter-control">
              <FiCalendar />
              <input
                type="date"
                value={dateFilter}
                onChange={(event) => {
                  setDateFilter(event.target.value);
                  setPage(1);
                }}
                aria-label="Filter by date"
              />
            </div>

            {isFiltered && (
              <button
                type="button"
                className="slc-tab"
                onClick={() => {
                  setStatusFilter("");
                  setSearch("");
                  setDebouncedSearch("");
                  setDateFilter("");
                  setPage(1);
                }}
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {blockedSession && (
          <div className="slc-popup-alert" role="alert">
            <div>
              <strong>
                Popup blocked for &ldquo;{blockedSession.title}&rdquo;.
              </strong>{" "}
              Your browser prevented the automatic new tab from opening.
            </div>
            <div className="slc-popup-actions">
              <a
                href={blockedSession.url}
                target="_blank"
                rel="noopener noreferrer"
                className="tablebtn slc-btn-join"
                onClick={() => setBlockedSession(null)}
              >
                <FiExternalLink /> Open{" "}
                {blockedSession.platformLabel || "Meeting"}
              </a>
              <button
                type="button"
                className="slc-tab"
                onClick={() => setBlockedSession(null)}
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {errorMessage && (
          <div className="slc-error-box" role="alert">
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <FiAlertCircle />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              className="slc-tab"
              onClick={loadStudentLiveClasses}
            >
              Try Again
            </button>
          </div>
        )}

        {loading ? (
          <div className="lc-empty">Loading your live classes...</div>
        ) : !errorMessage && liveClasses.length === 0 ? (
          <div className="lc-empty">
            <FiVideo />
            <strong>
              {isFiltered
                ? "No matching live classes"
                : "No live classes scheduled yet"}
            </strong>
            <span>
              {isFiltered
                ? "Try clearing active filters or switching class status tabs."
                : "Upcoming, live, and completed sessions for your active batches will appear here."}
            </span>
          </div>
        ) : (
          <div className="slc-cards">
            {liveClasses.map((item) => {
              const loadingThis = detailLoadingId === item.id;
              const manualClass = isManualLiveClass(item);
              const platformLabel = formatMeetingPlatformLabel(item);
              const canJoinClass =
                typeof item.canJoin === "boolean"
                  ? item.canJoin
                  : item.status === "Live" &&
                    (manualClass || item.provider === "google_meet");

              return (
                <article key={item.id} className="slc-card">
                  <div>
                    <div className="slc-card-head">
                      <h3>{item.title}</h3>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <span className="lc-platform-pill">{platformLabel}</span>
                        <span
                          className={`lc-status ${getStatusClassName(item.status)}`}
                        >
                          {getStudentStatusLabel(item.status)}
                        </span>
                      </div>
                    </div>

                    {item.description && (
                      <p className="slc-card-desc">{item.description}</p>
                    )}

                    <div className="slc-meta-grid" style={{ marginTop: 12 }}>
                      <div className="slc-meta-item">
                        <span>
                          {Array.isArray(item.courses) && item.courses.length > 1
                            ? "Courses"
                            : "Course"}
                        </span>
                        <strong>{formatCourseSummary(item)}</strong>
                      </div>
                      <div className="slc-meta-item">
                        <span>Subject</span>
                        <strong>
                          {item.subject?.name || "General course session"}
                        </strong>
                      </div>
                      <div className="slc-meta-item">
                        <span>Batch</span>
                        <strong>{item.batch?.name || "All batches"}</strong>
                      </div>
                      <div className="slc-meta-item">
                        <span>Host &amp; Faculty</span>
                        <strong>
                          {formatConductorSummary(item) !== "—"
                            ? formatConductorSummary(item)
                            : formatHostSummary(item)}
                        </strong>
                      </div>
                    </div>

                    <div className="slc-schedule" style={{ marginTop: 12 }}>
                      <div>
                        <strong>Platform:</strong> {platformLabel}
                      </div>
                      <div>
                        <strong>Scheduled Start:</strong>{" "}
                        {formatScheduleDateTime(item.scheduledStartAt)}
                      </div>
                      <div>
                        <strong>Scheduled End:</strong>{" "}
                        {formatScheduleDateTime(item.scheduledEndAt)}
                      </div>
                      {item.actualStartedAt && (
                        <div>
                          <strong>Actual Started:</strong>{" "}
                          {formatScheduleDateTime(item.actualStartedAt)}
                        </div>
                      )}
                      {item.actualEndedAt && (
                        <div>
                          <strong>Actual Ended:</strong>{" "}
                          {formatScheduleDateTime(item.actualEndedAt)}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="slc-card-foot">
                    <span className="slc-phase-note">
                      {item.status === "Live"
                        ? canJoinClass
                          ? `Session is live now on ${platformLabel}`
                          : "External join is unavailable for this class"
                        : item.status === "Scheduled"
                          ? "Starts when faculty opens the live session"
                          : "Session completed"}
                    </span>
                    <div className="slc-card-actions">
                      <button
                        type="button"
                        className="tablebtn"
                        onClick={() => handleOpenDetails(item)}
                        disabled={Boolean(detailLoadingId) || Boolean(joiningId)}
                      >
                        <FiEye /> {loadingThis ? "Loading..." : "View Details"}
                      </button>

                      {canJoinClass && (
                          <button
                            type="button"
                            className="tablebtn slc-btn-join"
                            onClick={() => handleJoinClass(item)}
                            disabled={Boolean(joiningId) || Boolean(detailLoadingId)}
                          >
                            <FiExternalLink />{" "}
                            {joiningId === item.id
                              ? "Joining..."
                              : "Join Class"}
                          </button>
                        )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        <Pagination
          page={pagination.page || page}
          totalPages={pagination.totalPages || 0}
          total={pagination.total || 0}
          limit={limit}
          itemLabel="classes"
          onPageChange={(nextPage) => setPage(nextPage)}
          onLimitChange={(nextLimit) => {
            setLimit(nextLimit);
            setPage(1);
          }}
        />
      </section>

      {selectedClass && (
        <div
          className="lc-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setSelectedClass(null);
            }
          }}
        >
          <div
            className="lc-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="slc-detail-title"
          >
            <div className="lc-modal-head">
              <div>
                <h2 id="slc-detail-title">{selectedClass.title}</h2>
                <p>
                  Status:{" "}
                  <span
                    className={`lc-status ${getStatusClassName(selectedClass.status)}`}
                  >
                    {getStudentStatusLabel(selectedClass.status)}
                  </span>
                </p>
              </div>
              <button
                type="button"
                className="lc-close"
                onClick={() => setSelectedClass(null)}
                aria-label="Close live class details"
              >
                <FiX />
              </button>
            </div>

            <div className="lc-modal-body">
              <div className="lc-detail-grid">
                <div className="lc-detail-item">
                  <span>
                    {Array.isArray(selectedClass.courses) &&
                    selectedClass.courses.length > 1
                      ? "Courses"
                      : "Course"}
                  </span>
                  <strong>{formatCourseSummary(selectedClass)}</strong>
                </div>

                <div className="lc-detail-item">
                  <span>Subject</span>
                  <strong>
                    {selectedClass.subject?.name
                      ? `${selectedClass.subject.name}${
                          selectedClass.subject.code
                            ? ` (${selectedClass.subject.code})`
                            : ""
                        }`
                      : "General course session"}
                  </strong>
                </div>

                <div className="lc-detail-item">
                  <span>Batch</span>
                  <strong>{selectedClass.batch?.name || "All batches"}</strong>
                </div>

                <div className="lc-detail-item">
                  <span>Platform</span>
                  <strong>{formatMeetingPlatformLabel(selectedClass)}</strong>
                </div>

                <div className="lc-detail-item">
                  <span>Host</span>
                  <strong>{formatHostSummary(selectedClass)}</strong>
                </div>

                <div className="lc-detail-item">
                  <span>
                    {Array.isArray(selectedClass.conductors) &&
                    selectedClass.conductors.length > 1
                      ? "Conductors"
                      : "Faculty"}
                  </span>
                  <strong>{formatConductorSummary(selectedClass)}</strong>
                </div>

                <div className="lc-detail-item">
                  <span>Scheduled Start</span>
                  <strong>
                    {formatScheduleDateTime(selectedClass.scheduledStartAt)}
                  </strong>
                </div>

                <div className="lc-detail-item">
                  <span>Scheduled End</span>
                  <strong>
                    {formatScheduleDateTime(selectedClass.scheduledEndAt)}
                  </strong>
                </div>

                {selectedClass.actualStartedAt && (
                  <div className="lc-detail-item">
                    <span>Actual Started</span>
                    <strong>
                      {formatScheduleDateTime(selectedClass.actualStartedAt)}
                    </strong>
                  </div>
                )}

                {selectedClass.actualEndedAt && (
                  <div className="lc-detail-item">
                    <span>Actual Ended</span>
                    <strong>
                      {formatScheduleDateTime(selectedClass.actualEndedAt)}
                    </strong>
                  </div>
                )}

                <div className="lc-detail-item is-full">
                  <span>Description</span>
                  <p>
                    {selectedClass.description || "No description provided."}
                  </p>
                </div>
              </div>
            </div>

            <div className="lc-modal-foot">
              {(typeof selectedClass.canJoin === "boolean"
                ? selectedClass.canJoin
                : selectedClass.status === "Live" &&
                  (isManualLiveClass(selectedClass) ||
                    selectedClass.provider === "google_meet")) && (
                  <button
                    type="button"
                    className="lc-btn lc-primary"
                    onClick={() => handleJoinClass(selectedClass)}
                    disabled={Boolean(joiningId) || Boolean(detailLoadingId)}
                  >
                    <FiExternalLink />{" "}
                    {joiningId === selectedClass.id
                      ? "Joining..."
                      : "Join Class"}
                  </button>
                )}
              <button
                type="button"
                className="lc-btn"
                onClick={() => setSelectedClass(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
