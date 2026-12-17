import { useCallback, useEffect, useMemo, useState } from "react";
import {
  FiCalendar,
  FiCheckCircle,
  FiClock,
  FiEdit2,
  FiExternalLink,
  FiEye,
  FiLayers,
  FiPlay,
  FiPlus,
  FiRadio,
  FiRefreshCw,
  FiSearch,
  FiSend,
  FiSlash,
  FiSquare,
  FiVideo,
} from "react-icons/fi";

import Pagination from "../../components/common/Pagination";
import { useAuth } from "../../context/AuthContext";
import {
  cancelLiveClass,
  createLiveClass,
  endLiveClass,
  getLiveClass,
  getLiveClassAcademicOptions,
  getLiveClassFacultyOptions,
  getLiveClasses,
  joinLiveClass,
  provisionLiveClassMeeting,
  scheduleLiveClass,
  startLiveClass,
  updateLiveClass,
} from "../../services/liveClassService";
import notification, { getApiErrorMessage } from "../../utils/notification";
import { hasAnyPermission, hasPermission } from "../../utils/permissions";
import CancelLiveClassModal from "../admin/liveClasses/CancelLiveClassModal";
import LiveClassFormModal from "../admin/liveClasses/LiveClassFormModal";
import ViewLiveClassModal from "../admin/liveClasses/ViewLiveClassModal";
import {
  DEFAULT_LIVE_CLASS_SUMMARY,
  DEFAULT_PAGINATION,
  buildLocalDateBoundsUtc,
  formatAudienceSummary,
  formatConductorSummary,
  formatCourseSummary,
  formatProviderLabel,
  formatScheduleDateTime,
  getClassRowPermissions,
  getCohostSyncMeta,
  getProvisioningMeta,
  getResponseData,
  getStartWindowState,
  getStatusClassName,
  getViewerRoleMeta,
  openMeetingUrlSafe,
} from "../admin/liveClasses/liveClassHelpers";
import "../../styles/LiveClasses.css";
import "./StaffLiveClasses.css";

export default function StaffLiveClasses() {
  const { user } = useAuth();

  const canCreate = hasPermission(user, "live_classes.create");
  const canManage = hasPermission(user, "live_classes.manage");
  const hasAssignCohostsPerm = hasPermission(user, "live_classes.assign_cohosts");
  const canConduct =
    hasPermission(user, "live_classes.conduct") || canManage;
  const canJoinRole = hasPermission(user, "live_classes.join");
  const canViewList = hasAnyPermission(user, [
    "live_classes.view",
    "live_classes.conduct",
    "live_classes.join",
    "live_classes.manage",
  ]);

  const [liveClasses, setLiveClasses] = useState([]);
  const [summary, setSummary] = useState(DEFAULT_LIVE_CLASS_SUMMARY);
  const [pagination, setPagination] = useState(DEFAULT_PAGINATION);

  const [courses, setCourses] = useState([]);
  const [batches, setBatches] = useState([]);
  const [facultyOptions, setFacultyOptions] = useState([]);
  const [canAssignOthers, setCanAssignOthers] = useState(false);
  const [canAssignCohostsFromServer, setCanAssignCohostsFromServer] =
    useState(false);
  const canAssignCohosts = hasAssignCohostsPerm || canAssignCohostsFromServer;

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
  const [editingClass, setEditingClass] = useState(null);
  const [cancellingClass, setCancellingClass] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [blockedSession, setBlockedSession] = useState(null);

  const loadReferenceData = useCallback(async () => {
    if (!canCreate && !canManage && !canAssignCohosts) return;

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
      setCanAssignCohostsFromServer(Boolean(facultyRoot?.canAssignCohosts));
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    }
  }, [canCreate, canManage]);

  const loadLiveClasses = useCallback(async () => {
    if (!canViewList) {
      setLiveClasses([]);
      return;
    }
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
  }, [canViewList, page, limit, statusFilter, debouncedSearch, dateFilter]);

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

  const handleOpenCreate = () => {
    setEditingClass(null);
    setFormOpen(true);
  };

  const handleOpenEdit = async (item) => {
    if (actionId) return;
    setActionId(item.id);
    try {
      const response = await getLiveClass(item.id);
      const data = getResponseData(response);
      setEditingClass(data?.liveClass || item);
      setFormOpen(true);
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setActionId("");
    }
  };

  const handleFormSubmit = async (payload) => {
    if (saving) return;
    setSaving(true);
    try {
      if (editingClass) {
        await updateLiveClass(editingClass.id, payload);
        notification.success("Live class updated successfully.");
      } else {
        await createLiveClass(payload);
        notification.success(
          payload.status === "Scheduled"
            ? "Live class scheduled successfully."
            : "Live class saved as draft."
        );
      }
      setFormOpen(false);
      setEditingClass(null);
      await loadLiveClasses();
    } catch (error) {
      notification.error(getApiErrorMessage(error));
      await loadLiveClasses();
    } finally {
      setSaving(false);
    }
  };

  const handleStartNow = async (payload) => {
    if (saving) return;
    setSaving(true);
    let savedClass = null;
    try {
      if (editingClass) {
        const res = await updateLiveClass(editingClass.id, {
          ...payload,
          status: "Scheduled",
        });
        savedClass = getResponseData(res)?.liveClass;
      } else {
        const res = await createLiveClass({
          ...payload,
          status: "Scheduled",
        });
        savedClass = getResponseData(res)?.liveClass;
      }

      if (!savedClass?.id) {
        throw new Error("Unable to schedule live class before starting.");
      }

      if (savedClass.meetingProvisioning?.status !== "ready") {
        const provRes = await provisionLiveClassMeeting(savedClass.id);
        savedClass = getResponseData(provRes)?.liveClass || savedClass;
      }

      if (savedClass.meetingProvisioning?.status !== "ready") {
        throw new Error(
          "Google Meet space is not ready yet. The class remains Scheduled."
        );
      }

      const startRes = await startLiveClass(savedClass.id);
      const startData = getResponseData(startRes);
      notification.success("Live class started. Opening Google Meet...");
      setFormOpen(false);
      setEditingClass(null);
      launchMeetingSession(
        startData?.liveClass || savedClass,
        startData?.meetingSession
      );
      await loadLiveClasses();
    } catch (error) {
      const message = getApiErrorMessage(error);
      if (savedClass?.id) {
        setFormOpen(false);
        setEditingClass(null);
        notification.warning(
          `Class was scheduled, but could not start immediately: ${message}`
        );
      } else {
        notification.error(message);
      }
      await loadLiveClasses();
    } finally {
      setSaving(false);
    }
  };

  const handleScheduleDraft = async (item) => {
    if (actionId) return;
    setActionId(item.id);
    try {
      await scheduleLiveClass(item.id);
      notification.success("Live class scheduled successfully.");
      await loadLiveClasses();
    } catch (error) {
      notification.error(getApiErrorMessage(error));
      await loadLiveClasses();
    } finally {
      setActionId("");
    }
  };

  const handleProvisionMeeting = async (item) => {
    if (actionId) return;
    setActionId(item.id);
    try {
      const response = await provisionLiveClassMeeting(item.id);
      const updated = getResponseData(response)?.liveClass;
      const syncStatus = updated?.meetingProvisioning?.cohostSync?.status;
      if (syncStatus && syncStatus !== "synced") {
        notification.warning(
          `Google Meet space is ready, but co-host sync status is "${syncStatus}".`
        );
      } else {
        notification.success("Google Meet space and co-hosts synchronized.");
      }
      await loadLiveClasses();
    } catch (error) {
      notification.error(getApiErrorMessage(error));
      await loadLiveClasses();
    } finally {
      setActionId("");
    }
  };

  const handleConfirmCancel = async (item, reason) => {
    if (saving) return;
    setSaving(true);
    try {
      await cancelLiveClass(item.id, reason);
      notification.success("Live class cancelled.");
      setCancellingClass(null);
      await loadLiveClasses();
    } catch (error) {
      notification.error(getApiErrorMessage(error));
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
            {canManage
              ? "Institute-wide access"
              : canConduct
                ? "Assigned classes"
                : canJoinRole
                  ? "Invited attendee access"
                  : "Create access"}
          </span>

          {canViewList && (
            <button
              type="button"
              className="lc-btn"
              onClick={loadLiveClasses}
              disabled={loading}
            >
              <FiRefreshCw className={loading ? "lc-spin" : ""} /> Refresh
            </button>
          )}

          {canCreate && (
            <button
              type="button"
              className="lc-btn lc-primary"
              onClick={handleOpenCreate}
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

        {!canViewList ? (
          <div className="lc-empty">
            <FiVideo />
            <strong>Create Live Class Access Enabled</strong>
            <span>
              Your role allows creating new live classes. Viewing class lists
              requires view, conduct, join, or manage permission.
            </span>
          </div>
        ) : loading ? (
          <div className="lc-empty">Loading your live classes...</div>
        ) : liveClasses.length === 0 ? (
          <div className="lc-empty">
            <FiVideo />
            <strong>
              {statusFilter || debouncedSearch || dateFilter
                ? "No matching live classes"
                : "No live classes available for your account"}
            </strong>
            <span>
              {statusFilter || debouncedSearch || dateFilter
                ? "Try clearing filters or switching tabs."
                : canCreate
                  ? "Click Create Live Class to schedule a session, or wait for sessions assigned to you."
                  : "Upcoming, live, and completed classes you can conduct or join will appear here."}
            </span>
          </div>
        ) : (
          <div className="staff-lc__list">
            {liveClasses.map((item) => {
              const busy = actionId === item.id;
              const editable = ["Draft", "Scheduled"].includes(item.status);
              const provMeta = getProvisioningMeta(item);
              const cohostMeta = getCohostSyncMeta(item);
              const isGoogleMeet = item.provider === "google_meet";
              const isReady = provMeta.status === "ready";
              const windowState = getStartWindowState(item, nowTick);
              const rowPerms = getClassRowPermissions(user, item);
              const roleMeta = getViewerRoleMeta(rowPerms.viewerRole);
              const canStartNow =
                rowPerms.canStartClass &&
                item.status === "Scheduled" &&
                isGoogleMeet &&
                isReady &&
                windowState.canStart;
              const canRejoinNow =
                rowPerms.canStartClass &&
                item.status === "Live" &&
                isGoogleMeet &&
                isReady;
              const canJoinNow =
                !canRejoinNow &&
                rowPerms.canJoinClass &&
                item.status === "Live" &&
                isGoogleMeet &&
                isReady;
              const canEndNow = rowPerms.canEndClass && item.status === "Live";
              const canRetryProvision =
                canManage &&
                item.status === "Scheduled" &&
                isGoogleMeet &&
                ["not_started", "failed"].includes(provMeta.status);
              const canRetryCohostSync =
                (canManage || (canAssignCohosts && rowPerms.isConductor)) &&
                item.status === "Scheduled" &&
                isGoogleMeet &&
                isReady &&
                ["partial", "failed", "unknown"].includes(cohostMeta?.status);

              return (
                <article key={item.id} className="staff-lc__item">
                  <div>
                    <div className="staff-lc__item-title">
                      <h3>{item.title}</h3>
                      {roleMeta && (
                        <span
                          className={`staff-lc__role-badge ${roleMeta.className}`}
                        >
                          {roleMeta.label}
                        </span>
                      )}
                      <span
                        className={`lc-status ${getStatusClassName(item.status)}`}
                      >
                        {item.status}
                      </span>
                      <span className={`lc-prov-badge ${provMeta.className}`}>
                        {provMeta.label}
                      </span>
                      {cohostMeta && (
                        <span
                          className={`lc-prov-badge ${cohostMeta.className}`}
                          title={
                            item.meetingProvisioning?.cohostSync
                              ?.lastErrorMessage || ""
                          }
                        >
                          {cohostMeta.label}
                        </span>
                      )}
                    </div>

                    {item.description && (
                      <p className="staff-lc__desc">{item.description}</p>
                    )}

                    <div className="staff-lc__meta">
                      <span>
                        <strong>Courses:</strong> {formatCourseSummary(item)}
                      </span>
                      <span>
                        <strong>Subject:</strong>{" "}
                        {item.subject?.name || "Optional"}
                      </span>
                      <span>
                        <strong>Batch:</strong> {item.batch?.name || "Optional"}
                      </span>
                      <span>
                        <strong>Conductors:</strong>{" "}
                        {formatConductorSummary(item)}
                      </span>
                      <span>
                        <strong>Audience:</strong> {formatAudienceSummary(item)}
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
                      rowPerms.canStartClass &&
                      !windowState.canStart && (
                        <p className="staff-lc__hint">{windowState.reason}</p>
                      )}

                    {item.status === "Scheduled" &&
                      rowPerms.isAttendee &&
                      !rowPerms.canStartClass && (
                        <p className="staff-lc__hint">
                          Attendee invite: Join becomes available once a
                          conductor starts the live session.
                        </p>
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

                    {canManage && editable && (
                      <button
                        type="button"
                        className="tablebtn accept"
                        onClick={() => handleOpenEdit(item)}
                        disabled={busy || Boolean(actionId)}
                      >
                        <FiEdit2 /> Edit
                      </button>
                    )}

                    {canManage && item.status === "Draft" && (
                      <button
                        type="button"
                        className="tablebtn pending"
                        onClick={() => handleScheduleDraft(item)}
                        disabled={busy || Boolean(actionId)}
                      >
                        <FiSend /> Schedule
                      </button>
                    )}

                    {rowPerms.canStartClass &&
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

                    {canRetryProvision && (
                      <button
                        type="button"
                        className="tablebtn pending"
                        onClick={() => handleProvisionMeeting(item)}
                        disabled={busy || Boolean(actionId)}
                      >
                        <FiRefreshCw /> Retry Meet
                      </button>
                    )}

                    {canRetryCohostSync && (
                      <button
                        type="button"
                        className="tablebtn pending"
                        onClick={() => handleProvisionMeeting(item)}
                        disabled={busy || Boolean(actionId)}
                      >
                        <FiRefreshCw /> Retry Co-Hosts
                      </button>
                    )}

                    {canRejoinNow && (
                      <button
                        type="button"
                        className="tablebtn staff-lc__btn-start"
                        onClick={() => handleStartClass(item)}
                        disabled={busy || Boolean(actionId)}
                      >
                        <FiPlay /> {busy ? "Opening..." : "Rejoin Class"}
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

                    {canManage && editable && (
                      <button
                        type="button"
                        className="tablebtn cancle"
                        onClick={() => setCancellingClass(item)}
                        disabled={busy || Boolean(actionId)}
                      >
                        <FiSlash /> Cancel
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

      {(canCreate || canManage) && (
        <LiveClassFormModal
          open={formOpen}
          editingClass={editingClass}
          onClose={() => {
            if (!saving) {
              setFormOpen(false);
              setEditingClass(null);
            }
          }}
          onSubmit={handleFormSubmit}
          onStartNow={handleStartNow}
          saving={saving}
          courses={courses}
          batches={batches}
          facultyOptions={facultyOptions}
          canAssignOthers={canAssignOthers}
          canAssignCohosts={canAssignCohosts}
          canConduct={canConduct}
          currentUserId={user?._id || user?.id}
          currentUserName={user?.name}
        />
      )}

      <ViewLiveClassModal
        liveClass={viewingClass}
        onClose={() => setViewingClass(null)}
      />

      <CancelLiveClassModal
        liveClass={cancellingClass}
        saving={saving}
        onClose={() => {
          if (!saving) setCancellingClass(null);
        }}
        onConfirm={handleConfirmCancel}
      />
    </main>
  );
}
