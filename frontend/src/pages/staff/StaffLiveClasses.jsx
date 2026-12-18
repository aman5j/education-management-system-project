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
  FiRotateCcw,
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
  getLiveClassPlatformOptions,
  getLiveClasses,
  joinLiveClass,
  moveLiveClassToDraft,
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
  MEETING_PLATFORM_OPTIONS,
  buildLocalDateBoundsUtc,
  formatAudienceSummary,
  formatConductorSummary,
  formatCourseSummary,
  formatHostSummary,
  formatMeetingPlatformLabel,
  formatScheduleDateTime,
  getClassRowPermissions,
  getProvisioningMeta,
  getResponseData,
  getStartWindowState,
  getStatusClassName,
  getViewerRoleMeta,
  isManualLiveClass,
  openMeetingUrlSafe,
} from "../admin/liveClasses/liveClassHelpers";
import "../../styles/LiveClasses.css";
import "./StaffLiveClasses.css";

export default function StaffLiveClasses() {
  const { user } = useAuth();

  const canCreate = hasPermission(user, "live_classes.create");
  const canManage = hasPermission(user, "live_classes.manage");
  const canManageOwn = hasPermission(user, "live_classes.manage_own");
  const canConduct =
    hasPermission(user, "live_classes.conduct") || canManage;
  const canJoinRole = hasPermission(user, "live_classes.join");
  const canViewList = hasAnyPermission(user, [
    "live_classes.view",
    "live_classes.conduct",
    "live_classes.join",
    "live_classes.manage",
    "live_classes.manage_own",
  ]);

  const [liveClasses, setLiveClasses] = useState([]);
  const [summary, setSummary] = useState(DEFAULT_LIVE_CLASS_SUMMARY);
  const [pagination, setPagination] = useState(DEFAULT_PAGINATION);

  const [courses, setCourses] = useState([]);
  const [batches, setBatches] = useState([]);
  const [facultyOptions, setFacultyOptions] = useState([]);
  const [platformOptions, setPlatformOptions] = useState(
    MEETING_PLATFORM_OPTIONS
  );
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
  const [editingClass, setEditingClass] = useState(null);
  const [formSubmitError, setFormSubmitError] = useState("");
  const [cancellingClass, setCancellingClass] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [blockedSession, setBlockedSession] = useState(null);

  const loadReferenceData = useCallback(async () => {
    if (!canCreate && !canManage && !canManageOwn) return;

    try {
      const [academicRes, facultyRes, platformRes] = await Promise.all([
        getLiveClassAcademicOptions(),
        getLiveClassFacultyOptions(),
        getLiveClassPlatformOptions().catch(() => null),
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

      const platformRoot = getResponseData(platformRes);
      if (
        Array.isArray(platformRoot?.platforms) &&
        platformRoot.platforms.length > 0
      ) {
        setPlatformOptions(platformRoot.platforms);
      }
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    }
  }, [canCreate, canManage, canManageOwn]);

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

    if (canCreate || canManage || canManageOwn || summary.draft > 0) {
      tabs.push({ label: `Drafts (${summary.draft || 0})`, value: "Draft" });
    }

    return tabs;
  }, [summary, canCreate, canManage, canManageOwn]);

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
    setFormSubmitError("");
    setEditingClass(null);
    setFormOpen(true);
  };

  const handleOpenEdit = async (item) => {
    if (actionId) return;
    setActionId(item.id);
    setFormSubmitError("");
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
    setFormSubmitError("");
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
      const message = getApiErrorMessage(error);
      setFormSubmitError(message);
      notification.error(message);
      await loadLiveClasses();
    } finally {
      setSaving(false);
    }
  };

  const handleStartNow = async (payload) => {
    if (saving) return;
    setSaving(true);
    setFormSubmitError("");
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

      if (!isManualLiveClass(savedClass)) {
        if (savedClass.meetingProvisioning?.status !== "ready") {
          const provRes = await provisionLiveClassMeeting(savedClass.id);
          savedClass = getResponseData(provRes)?.liveClass || savedClass;
        }

        if (savedClass.meetingProvisioning?.status !== "ready") {
          throw new Error(
            "Google Meet space is not ready yet. The class remains Scheduled."
          );
        }
      }

      const startRes = await startLiveClass(savedClass.id);
      const startData = getResponseData(startRes);
      const targetClass = startData?.liveClass || savedClass;
      const platformLabel = formatMeetingPlatformLabel(targetClass);
      notification.success(`Live class started. Opening ${platformLabel}...`);
      setFormOpen(false);
      setEditingClass(null);
      launchMeetingSession(targetClass, startData?.meetingSession);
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
        setFormSubmitError(message);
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

  const handleMoveToDraft = async (item) => {
    if (actionId) return;
    setActionId(item.id);
    try {
      await moveLiveClassToDraft(item.id);
      notification.success("Live class moved back to draft.");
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
    const platformLabel = formatMeetingPlatformLabel(session || item);
    const result = openMeetingUrlSafe(session);
    if (!result.valid) {
      notification.error(
        `The server returned an invalid ${platformLabel} URL. Please refresh and try again.`
      );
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
        `Popup was blocked by your browser. Click 'Open ${platformLabel}' in the banner above to join.`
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
      const platformLabel = formatMeetingPlatformLabel(
        data?.meetingSession || data?.liveClass || item
      );
      notification.success(
        data?.meetingSession?.alreadyLive
          ? `Class is already live. Rejoining ${platformLabel}...`
          : `Live class started. Opening ${platformLabel}...`
      );
      launchMeetingSession(data?.liveClass || item, data?.meetingSession);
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
      const platformLabel = formatMeetingPlatformLabel(
        data?.meetingSession || data?.liveClass || item
      );
      notification.success(`Opening ${platformLabel}...`);
      launchMeetingSession(data?.liveClass || item, data?.meetingSession);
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
    const platformLabel = formatMeetingPlatformLabel(item);
    const confirmed = await notification.confirm({
      title: "End Live Class in EMS?",
      text: `This marks "${item.title}" as Completed in EMS and records the end timestamp. Ending it here does not disconnect an active meeting inside ${platformLabel}.`,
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
            Create, start, rejoin, and manage live classes according to your
            assigned workspace permissions.
          </p>
        </div>

        <div className="staff-lc__header-actions">
          <span className="staff-lc__scope-badge">
            {canManage
              ? "Institute-wide access"
              : canManageOwn
                ? "Own-class manager"
                : canConduct
                  ? "Assigned / hosted classes"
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
            Your browser blocked the automatic{" "}
            {blockedSession.platformLabel || "meeting"} tab.
          </div>
          <div className="staff-lc__popup-actions">
            <a
              href={blockedSession.url}
              target="_blank"
              rel="noopener noreferrer"
              className="lc-btn lc-primary"
              onClick={() => setBlockedSession(null)}
            >
              <FiExternalLink /> Open{" "}
              {blockedSession.platformLabel || "Meeting"}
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
              const manualClass = isManualLiveClass(item);
              const platformLabel = formatMeetingPlatformLabel(item);
              const provMeta = getProvisioningMeta(item);
              const isLegacyGoogleMeet =
                !manualClass && item.provider === "google_meet";
              const isReady = provMeta.status === "ready";
              const windowState = getStartWindowState(item, nowTick);
              const rowPerms = getClassRowPermissions(user, item);
              const roleMeta = getViewerRoleMeta(rowPerms.viewerRole, item);
              const canStartNow =
                rowPerms.canStartClass &&
                item.status === "Scheduled" &&
                windowState.canStart &&
                (manualClass || (isLegacyGoogleMeet && isReady));
              const canJoinNow =
                rowPerms.canJoinClass &&
                item.status === "Live" &&
                (manualClass || (isLegacyGoogleMeet && isReady));
              const canEndNow = rowPerms.canEndClass && item.status === "Live";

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
                      <span className="lc-platform-pill">{platformLabel}</span>
                      {!manualClass && (
                        <span className={`lc-prov-badge ${provMeta.className}`}>
                          {provMeta.label}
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
                        <strong>Host:</strong> {formatHostSummary(item)}
                      </span>
                      <span>
                        <strong>
                          {manualClass ? "Assigned Faculty:" : "Conductors:"}
                        </strong>{" "}
                        {formatConductorSummary(item)}
                      </span>
                      <span>
                        <strong>Audience:</strong> {formatAudienceSummary(item)}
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

                    {item.status === "Scheduled" &&
                      !manualClass &&
                      !isLegacyGoogleMeet && (
                        <p className="staff-lc__hint">
                          Legacy Jitsi classes cannot be started through this
                          workflow.
                        </p>
                      )}

                    {item.status === "Scheduled" &&
                      isLegacyGoogleMeet &&
                      !isReady && (
                        <p className="staff-lc__hint is-error">
                          {item.meetingProvisioning?.lastErrorMessage ||
                            "Google Meet space is not provisioned yet. Contact your institute administrator."}
                        </p>
                      )}

                    {item.status === "Scheduled" &&
                      (manualClass || (isLegacyGoogleMeet && isReady)) &&
                      rowPerms.canStartClass &&
                      !windowState.canStart && (
                        <p className="staff-lc__hint">{windowState.reason}</p>
                      )}

                    {item.status === "Scheduled" &&
                      rowPerms.isAttendee &&
                      !rowPerms.canStartClass && (
                        <p className="staff-lc__hint">
                          Attendee invite: Join becomes available once an
                          authorized host or faculty member starts the session.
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

                    {rowPerms.canManageClass && editable && (
                      <button
                        type="button"
                        className="tablebtn accept"
                        onClick={() => handleOpenEdit(item)}
                        disabled={busy || Boolean(actionId)}
                      >
                        <FiEdit2 /> Edit
                      </button>
                    )}

                    {rowPerms.canManageClass && item.status === "Draft" && (
                      <button
                        type="button"
                        className="tablebtn pending"
                        onClick={() => handleScheduleDraft(item)}
                        disabled={busy || Boolean(actionId)}
                      >
                        <FiSend /> Schedule
                      </button>
                    )}

                    {rowPerms.canManageClass && item.status === "Scheduled" && (
                      <button
                        type="button"
                        className="tablebtn"
                        onClick={() => handleMoveToDraft(item)}
                        disabled={busy || Boolean(actionId)}
                      >
                        <FiRotateCcw /> Move to Draft
                      </button>
                    )}

                    {rowPerms.canStartClass &&
                      item.status === "Scheduled" &&
                      (manualClass || isLegacyGoogleMeet) && (
                        <button
                          type="button"
                          className="tablebtn staff-lc__btn-start"
                          onClick={() => handleStartClass(item)}
                          disabled={busy || Boolean(actionId) || !canStartNow}
                          title={
                            !manualClass && !isReady
                              ? "Meeting space must be Ready before starting."
                              : !windowState.canStart
                                ? windowState.reason
                                : `Start class and open ${platformLabel}`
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

                    {rowPerms.canManageClass && editable && (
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
          Meeting links open securely in the configured platform only after
          authorized Start Class or Join Class actions. Ending a class marks it{" "}
          <strong>Completed</strong> in EMS and does not disconnect an ongoing
          external meeting.
        </div>
      </section>

      {(canCreate || canManage || canManageOwn) && (
        <LiveClassFormModal
          open={formOpen}
          editingClass={editingClass}
          onClose={() => {
            if (!saving) {
              setFormOpen(false);
              setEditingClass(null);
              setFormSubmitError("");
            }
          }}
          onSubmit={handleFormSubmit}
          onStartNow={handleStartNow}
          submitError={formSubmitError}
          saving={saving}
          courses={courses}
          batches={batches}
          facultyOptions={facultyOptions}
          platformOptions={platformOptions}
          canAssignOthers={canAssignOthers}
          canConduct={canConduct}
          currentUserId={user?._id || user?.id}
          currentUserName={user?.name}
          currentUserEmail={user?.email}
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
