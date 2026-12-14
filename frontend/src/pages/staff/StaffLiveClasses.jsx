import { useCallback, useEffect, useMemo, useState } from "react";
import {
  FiCalendar,
  FiCheckCircle,
  FiClock,
  FiExternalLink,
  FiEye,
  FiLayers,
  FiPlay,
  FiPlus,
  FiRadio,
  FiRefreshCw,
  FiSearch,
  FiSquare,
  FiVideo,
} from "react-icons/fi";

import Pagination from "../../components/common/Pagination";
import { useAuth } from "../../context/AuthContext";
import {
  createLiveClass,
  endLiveClass,
  getLiveClass,
  getLiveClassAcademicOptions,
  getLiveClassFacultyOptions,
  getLiveClasses,
  joinLiveClass,
  startLiveClass,
} from "../../services/liveClassService";
import notification, { getApiErrorMessage } from "../../utils/notification";
import { hasPermission } from "../../utils/permissions";
import LiveClassFormModal from "../admin/liveClasses/LiveClassFormModal";
import ViewLiveClassModal from "../admin/liveClasses/ViewLiveClassModal";
import {
  DEFAULT_LIVE_CLASS_SUMMARY,
  DEFAULT_PAGINATION,
  buildLocalDateBoundsUtc,
  formatProviderLabel,
  formatScheduleDateTime,
  getProvisioningMeta,
  getResponseData,
  getStartWindowState,
  getStatusClassName,
  openMeetingUrlSafe,
} from "../admin/liveClasses/liveClassHelpers";
import "../../styles/LiveClasses.css";
import "./StaffLiveClasses.css";

export default function StaffLiveClasses() {
  const { user } = useAuth();

  const canCreate = hasPermission(user, "live_classes.create");
  const canManage = hasPermission(user, "live_classes.manage");
  const canConduct =
    hasPermission(user, "live_classes.conduct") || canManage;

  const [liveClasses, setLiveClasses] = useState([]);
  const [summary, setSummary] = useState(DEFAULT_LIVE_CLASS_SUMMARY);
  const [pagination, setPagination] = useState(DEFAULT_PAGINATION);

  const [courses, setCourses] = useState([]);
  const [batches, setBatches] = useState([]);
  const [facultyOptions, setFacultyOptions] = useState([]);
  const [canAssignOthers, setCanAssignOthers] = useState(false);

  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actionId, setActionId] = useState("");
  const [viewingClass, setViewingClass] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [blockedSession, setBlockedSession] = useState(null);

  const loadReferenceData = useCallback(async () => {
    if (!canCreate) return;

    try {
      const [academicRes, facultyRes] = await Promise.all([
        getLiveClassAcademicOptions(),
        getLiveClassFacultyOptions(),
      ]);

      const academicRoot = getResponseData(academicRes);
      setCourses(
        Array.isArray(academicRoot?.courses) ? academicRoot.courses : []
      );
      setBatches(
        Array.isArray(academicRoot?.batches) ? academicRoot.batches : []
      );

      const facultyRoot = getResponseData(facultyRes);
      setFacultyOptions(
        Array.isArray(facultyRoot?.faculty) ? facultyRoot.faculty : []
      );
      setCanAssignOthers(Boolean(facultyRoot?.canAssignOthers));
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    }
  }, [canCreate]);

  const loadLiveClasses = useCallback(async () => {
    setLoading(true);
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

      const response = await getLiveClasses(params);
      const data = getResponseData(response);

      setLiveClasses(
        Array.isArray(data?.liveClasses) ? data.liveClasses : []
      );
      setPagination(data?.pagination || DEFAULT_PAGINATION);
      setSummary(data?.summary || DEFAULT_LIVE_CLASS_SUMMARY);
    } catch (error) {
      notification.error(getApiErrorMessage(error));
      setLiveClasses([]);
    } finally {
      setLoading(false);
    }
  }, [page, limit, statusFilter, debouncedSearch, dateFilter]);

  useEffect(() => {
    const t = setTimeout(() => {
      loadReferenceData();
    }, 0);
    return () => clearTimeout(t);
  }, [loadReferenceData]);

  useEffect(() => {
    const t = setTimeout(() => {
      loadLiveClasses();
    }, 0);
    return () => clearTimeout(t);
  }, [loadLiveClasses]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const interval = setInterval(() => {
      setNowTick(Date.now());
    }, 30000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    return () => {
      setBlockedSession(null);
    };
  }, []);

  const visibleTabs = useMemo(() => {
    const tabs = [
      { label: "All Sessions", value: "" },
      { label: `Live (${summary.live || 0})`, value: "Live" },
      { label: `Upcoming (${summary.upcoming || 0})`, value: "Scheduled" },
      { label: `Completed (${summary.completed || 0})`, value: "Completed" },
    ];

    if (canCreate || canManage || summary.draft > 0) {
      tabs.push({ label: `Drafts (${summary.draft || 0})`, value: "Draft" });
    }

    return tabs;
  }, [summary, canCreate, canManage]);

  const handleSelectStatusTab = (value) => {
    setStatusFilter(value);
    setPage(1);
  };

  const handleViewClass = async (item) => {
    if (actionId) return;
    setActionId(item.id);
    try {
      const response = await getLiveClass(item.id);
      const data = getResponseData(response);
      setViewingClass(data?.liveClass || item);
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setActionId("");
    }
  };

  const handleCreateSubmit = async (payload) => {
    setSaving(true);
    try {
      await createLiveClass(payload);
      notification.success(
        payload.status === "Scheduled"
          ? "Live class scheduled successfully."
          : "Live class saved as draft."
      );
      setFormOpen(false);
      await loadLiveClasses();
    } catch (error) {
      notification.error(getApiErrorMessage(error));
      await loadLiveClasses();
    } finally {
      setSaving(false);
    }
  };

  const launchMeetingSession = (item, session) => {
    const result = openMeetingUrlSafe(session?.meetingUri);
    if (!result.valid) {
      notification.error(
        "The server returned an invalid Google Meet URL. Please refresh and try again."
      );
      return;
    }

    if (!result.opened) {
      setBlockedSession({
        classId: item.id,
        title: item.title,
        url: result.url,
      });
      notification.warning(
        "Popup was blocked by your browser. Click 'Open Google Meet' in the banner above to join."
      );
      return;
    }

    setBlockedSession(null);
  };

  const handleStartClass = async (item) => {
    if (actionId) return;
    setActionId(item.id);
    try {
      const response = await startLiveClass(item.id);
      const data = getResponseData(response);
      notification.success(
        data?.meetingSession?.alreadyLive
          ? "Class is already live. Rejoining Google Meet..."
          : "Live class started. Opening Google Meet..."
      );
      launchMeetingSession(item, data?.meetingSession);
      await loadLiveClasses();
    } catch (error) {
      notification.error(getApiErrorMessage(error));
      await loadLiveClasses();
    } finally {
      setActionId("");
    }
  };

  const handleJoinClass = async (item) => {
    if (actionId) return;
    setActionId(item.id);
    try {
      const response = await joinLiveClass(item.id);
      const data = getResponseData(response);
      notification.success("Opening Google Meet...");
      launchMeetingSession(item, data?.meetingSession);
      await loadLiveClasses();
    } catch (error) {
      notification.error(getApiErrorMessage(error));
      await loadLiveClasses();
    } finally {
      setActionId("");
    }
  };

  const handleEndClass = async (item) => {
    if (actionId) return;
    const confirmed = await notification.confirm({
      title: "End Live Class in EMS?",
      text: `This marks "${item.title}" as Completed in EMS and records the end timestamp. Ending it here does not disconnect an active Google Meet call inside Google Meet itself.`,
      confirmText: "End Class",
      cancelText: "Keep Live",
      icon: "warning",
    });

    if (!confirmed) return;

    setActionId(item.id);
    try {
      await endLiveClass(item.id);
      if (blockedSession?.classId === item.id) {
        setBlockedSession(null);
      }
      notification.success("Live class marked as Completed.");
      await loadLiveClasses();
    } catch (error) {
      notification.error(getApiErrorMessage(error));
      await loadLiveClasses();
    } finally {
      setActionId("");
    }
  };

  return (
    <main className="staff-lc">
      <header className="staff-lc__header">
        <div>
          <p className="staff-lc__eyebrow">FACULTY LIVE WORKSPACE</p>
          <h1>My Live Classes</h1>
          <p className="staff-lc__subtitle">
            Start scheduled classes, rejoin active Google Meet sessions, and
            complete live classes assigned to you.
          </p>
        </div>

        <div className="staff-lc__header-actions">
          <span className="staff-lc__scope-badge">
            {canManage ? "Institute-wide access" : "Assigned classes only"}
          </span>

          <button
            type="button"
            className="lc-btn"
            onClick={loadLiveClasses}
            disabled={loading}
          >
            <FiRefreshCw className={loading ? "lc-spin" : ""} /> Refresh
          </button>

          {canCreate && (
            <button
              type="button"
              className="lc-btn lc-primary"
              onClick={() => setFormOpen(true)}
            >
              <FiPlus /> Create Live Class
            </button>
          )}
        </div>
      </header>

      <section className="staff-lc__cards" aria-label="Faculty live class summary">
        <button
          type="button"
          className={`staff-lc__card ${statusFilter === "Live" ? "is-active" : ""}`}
          onClick={() => handleSelectStatusTab("Live")}
        >
          <span className="staff-lc__card-icon is-live">
            <FiRadio />
          </span>
          <div>
            <p>Live Now</p>
            <strong>{summary.live ?? 0}</strong>
          </div>
        </button>

        <button
          type="button"
          className={`staff-lc__card ${statusFilter === "Scheduled" ? "is-active" : ""}`}
          onClick={() => handleSelectStatusTab("Scheduled")}
        >
          <span className="staff-lc__card-icon is-upcoming">
            <FiClock />
          </span>
          <div>
            <p>Upcoming</p>
            <strong>{summary.upcoming ?? 0}</strong>
          </div>
        </button>

        <button
          type="button"
          className={`staff-lc__card ${statusFilter === "Completed" ? "is-active" : ""}`}
          onClick={() => handleSelectStatusTab("Completed")}
        >
          <span className="staff-lc__card-icon is-completed">
            <FiCheckCircle />
          </span>
          <div>
            <p>Completed</p>
            <strong>{summary.completed ?? 0}</strong>
          </div>
        </button>

        <button
          type="button"
          className={`staff-lc__card ${statusFilter === "" ? "is-active" : ""}`}
          onClick={() => handleSelectStatusTab("")}
        >
          <span className="staff-lc__card-icon">
            <FiLayers />
          </span>
          <div>
            <p>{canManage ? "All Institute Classes" : "Total Assigned"}</p>
            <strong>{summary.total ?? 0}</strong>
          </div>
        </button>
      </section>

      {blockedSession && (
        <div className="staff-lc__popup-alert" role="alert">
          <div>
            <strong>Popup blocked for &ldquo;{blockedSession.title}&rdquo;.</strong>{" "}
            Your browser blocked the automatic Google Meet tab.
          </div>
          <div className="staff-lc__popup-actions">
            <a
              href={blockedSession.url}
              target="_blank"
              rel="noopener noreferrer"
              className="lc-btn lc-primary"
              onClick={() => setBlockedSession(null)}
            >
              <FiExternalLink /> Open Google Meet
            </a>
            <button
              type="button"
              className="lc-btn"
              onClick={() => setBlockedSession(null)}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <section className="staff-lc__panel">
        <div className="staff-lc__toolbar">
          <div className="staff-lc__tabs" role="tablist" aria-label="Class status tabs">
            {visibleTabs.map((tab) => (
              <button
                key={tab.label}
                type="button"
                role="tab"
                aria-selected={statusFilter === tab.value}
                className={`staff-lc__tab ${
                  statusFilter === tab.value ? "is-active" : ""
                }`}
                onClick={() => handleSelectStatusTab(tab.value)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="staff-lc__filters">
            <div className="lc-filter-control lc-filter-search">
              <FiSearch />
              <input
                type="search"
                placeholder="Search class title"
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

            {(search.trim() || statusFilter || dateFilter) && (
              <button
                type="button"
                className="lc-btn"
                onClick={() => {
                  setSearch("");
                  setDebouncedSearch("");
                  setStatusFilter("");
                  setDateFilter("");
                  setPage(1);
                }}
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <div className="lc-empty">Loading your live classes...</div>
        ) : liveClasses.length === 0 ? (
          <div className="lc-empty">
            <FiVideo />
            <strong>
              {statusFilter || debouncedSearch || dateFilter
                ? "No matching live classes"
                : "No live classes assigned to you"}
            </strong>
            <span>
              {statusFilter || debouncedSearch || dateFilter
                ? "Try clearing filters or switching tabs."
                : "Upcoming, live, and completed classes assigned to you will appear here."}
            </span>
          </div>
        ) : (
          <div className="staff-lc__list">
            {liveClasses.map((item) => {
              const busy = actionId === item.id;
              const provMeta = getProvisioningMeta(item);
              const isGoogleMeet = item.provider === "google_meet";
              const isReady = provMeta.status === "ready";
              const windowState = getStartWindowState(item, nowTick);
              const canStartNow =
                canConduct &&
                item.status === "Scheduled" &&
                isGoogleMeet &&
                isReady &&
                windowState.canStart;
              const canJoinNow =
                canConduct &&
                item.status === "Live" &&
                isGoogleMeet &&
                isReady;
              const canEndNow = canConduct && item.status === "Live";

              return (
                <article key={item.id} className="staff-lc__item">
                  <div>
                    <div className="staff-lc__item-title">
                      <h3>{item.title}</h3>
                      <span
                        className={`lc-status ${getStatusClassName(item.status)}`}
                      >
                        {item.status}
                      </span>
                      <span className={`lc-prov-badge ${provMeta.className}`}>
                        {provMeta.label}
                      </span>
                    </div>

                    {item.description && (
                      <p className="staff-lc__desc">{item.description}</p>
                    )}

                    <div className="staff-lc__meta">
                      <span>
                        <strong>Course:</strong> {item.course?.title || "—"}
                      </span>
                      <span>
                        <strong>Subject:</strong>{" "}
                        {item.subject?.name || "General course session"}
                      </span>
                      <span>
                        <strong>Batch:</strong> {item.batch?.name || "—"}
                      </span>
                      <span>
                        <strong>Provider:</strong>{" "}
                        {formatProviderLabel(item.provider)}
                      </span>
                    </div>
                  </div>

                  <div className="staff-lc__schedule">
                    <div>
                      <strong>Scheduled:</strong>{" "}
                      {formatScheduleDateTime(item.scheduledStartAt)} –{" "}
                      {formatScheduleDateTime(item.scheduledEndAt)}
                    </div>

                    {item.actualStartedAt && (
                      <div>
                        <strong>Started:</strong>{" "}
                        {formatScheduleDateTime(item.actualStartedAt)}
                      </div>
                    )}

                    {item.actualEndedAt && (
                      <div>
                        <strong>Ended:</strong>{" "}
                        {formatScheduleDateTime(item.actualEndedAt)}
                      </div>
                    )}

                    {item.status === "Scheduled" && !isGoogleMeet && (
                      <p className="staff-lc__hint">
                        Legacy Jitsi classes cannot be started through the Google
                        Meet workflow.
                      </p>
                    )}

                    {item.status === "Scheduled" &&
                      isGoogleMeet &&
                      !isReady && (
                        <p className="staff-lc__hint is-error">
                          {item.meetingProvisioning?.lastErrorMessage ||
                            "Google Meet space is not provisioned yet. Contact your institute administrator."}
                        </p>
                      )}

                    {item.status === "Scheduled" &&
                      isGoogleMeet &&
                      isReady &&
                      !windowState.canStart && (
                        <p className="staff-lc__hint">{windowState.reason}</p>
                      )}
                  </div>

                  <div className="staff-lc__actions">
                    <button
                      type="button"
                      className="tablebtn"
                      onClick={() => handleViewClass(item)}
                      disabled={Boolean(actionId)}
                    >
                      <FiEye /> View
                    </button>

                    {canConduct &&
                      item.status === "Scheduled" &&
                      isGoogleMeet && (
                        <button
                          type="button"
                          className="tablebtn staff-lc__btn-start"
                          onClick={() => handleStartClass(item)}
                          disabled={busy || Boolean(actionId) || !canStartNow}
                          title={
                            !isReady
                              ? "Meeting space must be Ready before starting."
                              : !windowState.canStart
                                ? windowState.reason
                                : "Start class and open Google Meet"
                          }
                        >
                          <FiPlay /> {busy ? "Starting..." : "Start Class"}
                        </button>
                      )}

                    {canJoinNow && (
                      <button
                        type="button"
                        className="tablebtn staff-lc__btn-join"
                        onClick={() => handleJoinClass(item)}
                        disabled={busy || Boolean(actionId)}
                      >
                        <FiExternalLink />{" "}
                        {busy ? "Opening..." : "Join Class"}
                      </button>
                    )}

                    {canEndNow && (
                      <button
                        type="button"
                        className="tablebtn staff-lc__btn-end"
                        onClick={() => handleEndClass(item)}
                        disabled={busy || Boolean(actionId)}
                      >
                        <FiSquare /> End Class
                      </button>
                    )}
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

        <div className="staff-lc__footer-note">
          Meeting links open securely in Google Meet only after Start Class or
          Join Class authorization. Ending a class marks it{" "}
          <strong>Completed</strong> in EMS and does not disconnect an ongoing
          call inside Google Meet.
        </div>
      </section>

      {canCreate && (
        <LiveClassFormModal
          open={formOpen}
          onClose={() => setFormOpen(false)}
          onSubmit={handleCreateSubmit}
          saving={saving}
          courses={courses}
          batches={batches}
          facultyOptions={facultyOptions}
          canAssignOthers={canAssignOthers}
          canScheduleDirectly={canManage}
          currentUserId={user?._id || user?.id}
        />
      )}

      <ViewLiveClassModal
        liveClass={viewingClass}
        onClose={() => setViewingClass(null)}
      />
    </main>
  );
}
