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
  FiXCircle,
} from "react-icons/fi";

import Pagination from "../../../components/common/Pagination";
import { useAuth } from "../../../context/AuthContext";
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
} from "../../../services/liveClassService";
import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";
import { hasAnyPermission, hasPermission } from "../../../utils/permissions";
import CancelLiveClassModal from "./CancelLiveClassModal";
import LiveClassFormModal from "./LiveClassFormModal";
import ViewLiveClassModal from "./ViewLiveClassModal";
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
  getId,
  getProvisioningMeta,
  getResponseData,
  getStartWindowState,
  getStatusClassName,
  isManualLiveClass,
  openMeetingUrlSafe,
} from "./liveClassHelpers";
import "../../../styles/LiveClasses.css";

export default function LiveClasses() {
  const { user } = useAuth();

  const canCreate = hasPermission(user, "live_classes.create");
  const canManage = hasPermission(user, "live_classes.manage");
  const canManageOwn = hasPermission(user, "live_classes.manage_own");
  const canConduct =
    hasPermission(user, "live_classes.conduct") || canManage;
  const canViewList = hasAnyPermission(user, [
    "live_classes.view",
    "live_classes.conduct",
    "live_classes.join",
    "live_classes.manage",
    "live_classes.manage_own",
  ]);
  const isStaffScopedView = user?.role === "staff" && !canManage;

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

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [courseFilter, setCourseFilter] = useState("");
  const [batchFilter, setBatchFilter] = useState("");
  const [facultyFilter, setFacultyFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");

  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actionId, setActionId] = useState("");

  const [formOpen, setFormOpen] = useState(false);
  const [editingClass, setEditingClass] = useState(null);
  const [formSubmitError, setFormSubmitError] = useState("");
  const [viewingClass, setViewingClass] = useState(null);
  const [cancellingClass, setCancellingClass] = useState(null);
  const [blockedSession, setBlockedSession] = useState(null);

  const loadReferenceData = useCallback(async () => {
    if (!canViewList && !canCreate && !canManageOwn) return;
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
      if (Array.isArray(platformRoot?.platforms) && platformRoot.platforms.length > 0) {
        setPlatformOptions(platformRoot.platforms);
      }
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    }
  }, [canViewList, canCreate, canManageOwn]);

  const loadLiveClasses = useCallback(async () => {
    if (!canViewList) {
      setLiveClasses([]);
      return;
    }
    setLoading(true);
    try {
      const params = { page, limit };

      if (debouncedSearch.trim()) {
        params.search = debouncedSearch.trim();
      }
      if (statusFilter) {
        params.status = statusFilter;
      }
      if (courseFilter) {
        params.course_id = courseFilter;
      }
      if (batchFilter) {
        params.batch_id = batchFilter;
      }
      if (canManage && facultyFilter) {
        params.facultyId = facultyFilter;
      }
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
  }, [
    canViewList,
    page,
    limit,
    debouncedSearch,
    statusFilter,
    courseFilter,
    batchFilter,
    canManage,
    facultyFilter,
    dateFilter,
  ]);

  useEffect(() => {
    loadReferenceData();
  }, [loadReferenceData]);

  useEffect(() => {
    loadLiveClasses();
  }, [loadLiveClasses]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [
    debouncedSearch,
    statusFilter,
    courseFilter,
    batchFilter,
    facultyFilter,
    dateFilter,
  ]);

  const filteredBatchOptions = useMemo(() => {
    if (!courseFilter) return batches;
    return batches.filter(
      (batch) => getId(batch.course_id) === String(courseFilter)
    );
  }, [batches, courseFilter]);

  const isFiltered = Boolean(
    search.trim() ||
      statusFilter ||
      courseFilter ||
      batchFilter ||
      (canManage && facultyFilter) ||
      dateFilter
  );

  const clearFilters = () => {
    setSearch("");
    setDebouncedSearch("");
    setStatusFilter("");
    setCourseFilter("");
    setBatchFilter("");
    setFacultyFilter("");
    setDateFilter("");
  };

  const handleOpenCreate = () => {
    setFormSubmitError("");
    setEditingClass(null);
    setFormOpen(true);
  };

  const handleOpenEdit = async (item) => {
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

  const handleViewClass = async (item) => {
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
    const provStatus = item?.meetingProvisioning?.status || "not_started";
    const isUnknown = provStatus === "unknown";

    if (isUnknown) {
      const confirmed = await notification.confirm({
        title: "Recover Google Meet Space?",
        text: "The previous Google Meet creation attempt timed out or ended with an uncertain outcome. Continuing may create a new Google Meet space while leaving an orphaned space in your Google account. Proceed with recovery?",
        confirmText: "Recover & Create Space",
        cancelText: "Cancel",
        icon: "warning",
      });

      if (!confirmed) return;
    }

    setActionId(item.id);
    try {
      await provisionLiveClassMeeting(
        item.id,
        isUnknown ? { confirmOrphanRisk: true } : {}
      );
      notification.success("Google Meet space provisioned successfully.");
      await loadLiveClasses();
    } catch (error) {
      notification.error(getApiErrorMessage(error));
      await loadLiveClasses();
    } finally {
      setActionId("");
    }
  };

  const handleMoveToDraft = async (item) => {
    setActionId(item.id);
    try {
      await moveLiveClassToDraft(item.id);
      notification.success("Live class moved back to draft.");
      await loadLiveClasses();
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setActionId("");
    }
  };

  const handleConfirmCancel = async (item, reason) => {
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
        `Popup blocked by your browser. Use the 'Open ${platformLabel}' link in the banner below.`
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
      text: `This marks "${item.title}" as Completed in EMS. Ending it in EMS does not disconnect an ongoing meeting inside ${platformLabel}.`,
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

  const summaryCards = [
    {
      label: isStaffScopedView ? "Assigned Classes" : "Total Classes",
      value: summary.total,
      filterValue: "",
      tone: "blue",
      Icon: FiLayers,
    },
    {
      label: "Upcoming",
      value: summary.upcoming,
      filterValue: "Scheduled",
      tone: "indigo",
      Icon: FiClock,
    },
    {
      label: "Live",
      value: summary.live,
      filterValue: "Live",
      tone: "green",
      Icon: FiRadio,
    },
    {
      label: "Completed",
      value: summary.completed,
      filterValue: "Completed",
      tone: "teal",
      Icon: FiCheckCircle,
    },
    {
      label: "Cancelled",
      value: summary.cancelled,
      filterValue: "Cancelled",
      tone: "red",
      Icon: FiXCircle,
    },
  ];

  return (
    <div className="lc-page">
      <div className="page-header">
        <div>
          <h1>{isStaffScopedView ? "My Live Classes" : "Live Classes"}</h1>
          <p className="page-subtitle">
            {isStaffScopedView
              ? "View upcoming, live, completed, and cancelled live classes assigned to you."
              : "Create, schedule, reschedule, and manage live class sessions by course, batch, and faculty."}
          </p>
        </div>

        <div className="lc-header-actions">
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
              onClick={handleOpenCreate}
            >
              <FiPlus /> Create Live Class
            </button>
          )}
        </div>
      </div>

      <div className="lc-stats">
        {summaryCards.map(({ label, value, filterValue, tone, Icon }) => {
          const active = statusFilter === filterValue;
          return (
            <article
              key={label}
              className={`dashboard-stat-card ${active ? "is-active" : ""}`}
              role="button"
              tabIndex={0}
              aria-pressed={active}
              onClick={() => setStatusFilter(filterValue)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  setStatusFilter(filterValue);
                }
              }}
            >
              <div className="stat-card-top">
                <div className={`stat-icon stat-icon-${tone}`}>
                  <Icon />
                </div>
              </div>
              <div className="stat-card-body">
                <span className="stat-card-title">{label}</span>
                <strong className="stat-card-value">{value ?? 0}</strong>
              </div>
            </article>
          );
        })}
      </div>

      <div className="common-card">
        {blockedSession && (
          <div className="lc-error-box" style={{ background: "#fffaeb", borderColor: "#fedf89", color: "#93370d", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
            <span>
              Popup blocked for <strong>{blockedSession.title}</strong>.
            </span>
            <div style={{ display: "flex", gap: 8 }}>
              <a
                href={blockedSession.url}
                target="_blank"
                rel="noopener noreferrer"
                className="lc-btn lc-primary"
                onClick={() => setBlockedSession(null)}
              >
                <FiExternalLink /> Open {blockedSession.platformLabel || "Meeting"}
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

        <div className="panel-header" style={{ display: "block" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 10,
            }}
          >
            <h3>
              {isStaffScopedView ? "Assigned Live Classes" : "Live Classes"} (
              {pagination.total || 0})
              {summary.draft > 0 ? ` • ${summary.draft} Drafts` : ""}
            </h3>
          </div>

          <div className="lc-filters">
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
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                aria-label="Filter by status"
              >
                <option value="">All statuses</option>
                <option value="Draft">Draft</option>
                <option value="Scheduled">Scheduled (Upcoming)</option>
                <option value="Live">Live</option>
                <option value="Completed">Completed</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </div>

            <div className="lc-filter-control">
              <select
                value={courseFilter}
                onChange={(event) => {
                  const nextCourse = event.target.value;
                  setCourseFilter(nextCourse);
                  setBatchFilter("");
                }}
                aria-label="Filter by course"
              >
                <option value="">All courses</option>
                {courses.map((course) => (
                  <option key={getId(course)} value={getId(course)}>
                    {course.courseTitle}
                  </option>
                ))}
              </select>
            </div>

            <div className="lc-filter-control">
              <select
                value={batchFilter}
                onChange={(event) => setBatchFilter(event.target.value)}
                aria-label="Filter by batch"
              >
                <option value="">All batches</option>
                {filteredBatchOptions.map((batch) => (
                  <option key={getId(batch)} value={getId(batch)}>
                    {batch.batch_name}
                  </option>
                ))}
              </select>
            </div>

            {canManage && (
              <div className="lc-filter-control">
                <select
                  value={facultyFilter}
                  onChange={(event) => setFacultyFilter(event.target.value)}
                  aria-label="Filter by faculty"
                >
                  <option value="">All faculty</option>
                  {facultyOptions.map((faculty) => (
                    <option key={faculty.id} value={faculty.id}>
                      {faculty.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="lc-filter-control">
              <FiCalendar />
              <input
                type="date"
                value={dateFilter}
                onChange={(event) => setDateFilter(event.target.value)}
                aria-label="Filter by date"
              />
            </div>

            {isFiltered && (
              <button
                type="button"
                className="lc-btn"
                onClick={clearFilters}
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <div className="lc-empty">Loading live classes...</div>
        ) : liveClasses.length === 0 ? (
          <div className="lc-empty">
            <FiVideo />
            <strong>
              {isStaffScopedView && !isFiltered
                ? "No live classes assigned to you"
                : "No live classes found"}
            </strong>
            <span>
              {isFiltered
                ? "Try changing or clearing your active filters."
                : isStaffScopedView
                  ? canCreate
                    ? "You do not have any assigned live classes yet. Click Create Live Class to schedule one for yourself."
                    : "You do not have any live classes assigned to your account yet."
                  : "Click Create Live Class to schedule your first session."}
            </span>
          </div>
        ) : (
          <div className="common-table-wrapper">
            <table className="common-table">
              <thead>
                <tr>
                  <th>Class</th>
                  <th>Course &amp; Subject</th>
                  <th>Batch</th>
                  <th>Host &amp; Faculty</th>
                  <th>Scheduled Time</th>
                  <th>Status</th>
                  <th>Platform</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {liveClasses.map((item) => {
                  const busy = actionId === item.id;
                  const editable = ["Draft", "Scheduled"].includes(item.status);
                  const manualClass = isManualLiveClass(item);
                  const platformLabel = formatMeetingPlatformLabel(item);
                  const provMeta = getProvisioningMeta(item);
                  const isLegacyGoogleMeet =
                    !manualClass && item.provider === "google_meet";
                  const isLegacyGoogleMeetScheduled =
                    isLegacyGoogleMeet && item.status === "Scheduled";
                  const startWindow = getStartWindowState(item);
                  const rowPerms = getClassRowPermissions(user, item);
                  const canStartMeet =
                    rowPerms.canStartClass &&
                    item.status === "Scheduled" &&
                    startWindow.canStart &&
                    (manualClass ||
                      (isLegacyGoogleMeet && provMeta.status === "ready"));
                  const canJoinMeet =
                    rowPerms.canJoinClass &&
                    item.status === "Live" &&
                    (manualClass ||
                      (isLegacyGoogleMeet && provMeta.status === "ready"));
                  const canEndMeet =
                    rowPerms.canEndClass && item.status === "Live";
                  const canRetryProvision =
                    rowPerms.canManageClass &&
                    isLegacyGoogleMeetScheduled &&
                    ["not_started", "failed"].includes(provMeta.status);
                  const canRecoverProvision =
                    user?.role === "admin" &&
                    isLegacyGoogleMeetScheduled &&
                    provMeta.status === "unknown";

                  return (
                    <tr key={item.id}>
                      <td>
                        <strong className="tabletitle">{item.title}</strong>
                        {item.description && (
                          <p className="lc-desc">{item.description}</p>
                        )}
                        <small className="lc-sub">
                          {formatAudienceSummary(item)}
                        </small>
                      </td>

                      <td>
                        <strong className="tabletitle">
                          {formatCourseSummary(item)}
                        </strong>
                        <small className="lc-sub">
                          {item.subject?.name || "Subject optional"}
                        </small>
                      </td>

                      <td>
                        <strong className="tabletitle">
                          {item.batch?.name || "Optional / All"}
                        </strong>
                        {item.batch?.status && (
                          <small className="lc-sub">{item.batch.status}</small>
                        )}
                      </td>

                      <td>
                        <strong className="tabletitle">
                          Host: {formatHostSummary(item)}
                        </strong>
                        <small className="lc-sub">
                          Faculty: {formatConductorSummary(item)}
                        </small>
                      </td>

                      <td>
                        <div>{formatScheduleDateTime(item.scheduledStartAt)}</div>
                        <small className="lc-sub">
                          to {formatScheduleDateTime(item.scheduledEndAt)}
                        </small>
                      </td>

                      <td>
                        <span
                          className={`lc-status ${getStatusClassName(
                            item.status
                          )}`}
                        >
                          {item.status}
                        </span>
                      </td>

                      <td>
                        <div>
                          <span className="lc-platform-pill">
                            {platformLabel}
                          </span>
                        </div>
                        {manualClass ? (
                          <small className="lc-sub">Manual Link</small>
                        ) : (
                          <small
                            className={`lc-prov-badge ${provMeta.className}`}
                            style={{ marginTop: 4 }}
                            title={
                              item.meetingProvisioning?.lastErrorMessage || ""
                            }
                          >
                            {provMeta.label}
                          </small>
                        )}
                      </td>

                      <td>
                        <div className="lc-actions">
                          <button
                            type="button"
                            className="tablebtn"
                            onClick={() => handleViewClass(item)}
                            disabled={busy}
                          >
                            <FiEye /> View
                          </button>

                          {rowPerms.canManageClass && editable && (
                            <button
                              type="button"
                              className="tablebtn accept"
                              onClick={() => handleOpenEdit(item)}
                              disabled={busy}
                            >
                              <FiEdit2 /> Edit
                            </button>
                          )}

                          {rowPerms.canManageClass && item.status === "Draft" && (
                            <button
                              type="button"
                              className="tablebtn pending"
                              onClick={() => handleScheduleDraft(item)}
                              disabled={busy}
                            >
                              <FiSend /> Schedule
                            </button>
                          )}

                          {rowPerms.canManageClass && item.status === "Scheduled" && (
                            <button
                              type="button"
                              className="tablebtn"
                              onClick={() => handleMoveToDraft(item)}
                              disabled={busy}
                            >
                              <FiRotateCcw /> Draft
                            </button>
                          )}

                          {canRetryProvision && (
                            <button
                              type="button"
                              className="tablebtn pending"
                              onClick={() => handleProvisionMeeting(item)}
                              disabled={busy}
                            >
                              <FiRefreshCw /> Retry Meet
                            </button>
                          )}

                          {canRecoverProvision && (
                            <button
                              type="button"
                              className="tablebtn pending"
                              onClick={() => handleProvisionMeeting(item)}
                              disabled={busy}
                            >
                              <FiRefreshCw /> Recover Meet
                            </button>
                          )}

                          {canStartMeet && (
                            <button
                              type="button"
                              className="tablebtn accept"
                              onClick={() => handleStartClass(item)}
                              disabled={busy || Boolean(actionId)}
                            >
                              <FiPlay /> Start
                            </button>
                          )}

                          {canJoinMeet && (
                            <button
                              type="button"
                              className="tablebtn accept"
                              onClick={() => handleJoinClass(item)}
                              disabled={busy || Boolean(actionId)}
                            >
                              <FiExternalLink /> Join
                            </button>
                          )}

                          {canEndMeet && (
                            <button
                              type="button"
                              className="tablebtn cancle"
                              onClick={() => handleEndClass(item)}
                              disabled={busy || Boolean(actionId)}
                            >
                              <FiSquare /> End
                            </button>
                          )}

                          {rowPerms.canManageClass && editable && (
                            <button
                              type="button"
                              className="tablebtn cancle"
                              onClick={() => setCancellingClass(item)}
                              disabled={busy}
                            >
                              <FiSlash /> Cancel
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <Pagination
          page={page}
          totalPages={pagination.totalPages || 0}
          total={pagination.total || 0}
          itemCount={liveClasses.length}
          itemLabel="live classes"
          limit={limit}
          loading={loading}
          onPageChange={setPage}
          onLimitChange={(nextLimit) => {
            setLimit(nextLimit);
            setPage(1);
          }}
        />
      </div>

      <LiveClassFormModal
        open={formOpen}
        editingClass={editingClass}
        courses={courses}
        batches={batches}
        facultyOptions={facultyOptions}
        platformOptions={platformOptions}
        canAssignOthers={canAssignOthers}
        canConduct={canConduct}
        currentUserId={user?._id || user?.id}
        currentUserName={user?.name}
        currentUserEmail={user?.email}
        submitError={formSubmitError}
        saving={saving}
        onClose={() => {
          if (!saving) {
            setFormOpen(false);
            setEditingClass(null);
            setFormSubmitError("");
          }
        }}
        onSubmit={handleFormSubmit}
        onStartNow={handleStartNow}
      />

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
    </div>
  );
}
