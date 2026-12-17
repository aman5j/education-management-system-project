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
  buildLocalDateBoundsUtc,
  formatAudienceSummary,
  formatConductorSummary,
  formatCourseSummary,
  formatProviderLabel,
  formatScheduleDateTime,
  getClassRowPermissions,
  getCohostSyncMeta,
  getId,
  getProvisioningMeta,
  getResponseData,
  getStartWindowState,
  getStatusClassName,
  openMeetingUrlSafe,
} from "./liveClassHelpers";
import "../../../styles/LiveClasses.css";

export default function LiveClasses() {
  const { user } = useAuth();

  const canCreate = hasPermission(user, "live_classes.create");
  const canManage = hasPermission(user, "live_classes.manage");
  const hasAssignCohostsPerm = hasPermission(user, "live_classes.assign_cohosts");
  const canConduct =
    hasPermission(user, "live_classes.conduct") || canManage;
  const canViewList = hasAnyPermission(user, [
    "live_classes.view",
    "live_classes.conduct",
    "live_classes.join",
    "live_classes.manage",
  ]);
  const isStaffScopedView = user?.role === "staff" && !canManage;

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
  const [viewingClass, setViewingClass] = useState(null);
  const [cancellingClass, setCancellingClass] = useState(null);
  const [blockedSession, setBlockedSession] = useState(null);

  const loadReferenceData = useCallback(async () => {
    if (!canViewList && !canCreate) return;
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
  }, [canViewList, canCreate]);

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
    setEditingClass(null);
    setFormOpen(true);
  };

  const handleOpenEdit = async (item) => {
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
        "Popup blocked by your browser. Use the 'Open Google Meet' link in the banner below."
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
      text: `This marks "${item.title}" as Completed in EMS. Ending it in EMS does not disconnect an ongoing Google Meet call inside Google Meet itself.`,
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
                  <th>Faculty</th>
                  <th>Scheduled Time</th>
                  <th>Status</th>
                  <th>Meeting Space</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {liveClasses.map((item) => {
                  const busy = actionId === item.id;
                  const editable = ["Draft", "Scheduled"].includes(item.status);
                  const provMeta = getProvisioningMeta(item);
                  const cohostMeta = getCohostSyncMeta(item);
                  const isGoogleMeetScheduled =
                    item.provider === "google_meet" &&
                    item.status === "Scheduled";
                  const startWindow = getStartWindowState(item);
                  const rowPerms = getClassRowPermissions(user, item);
                  const canStartMeet =
                    rowPerms.canStartClass &&
                    isGoogleMeetScheduled &&
                    provMeta.status === "ready" &&
                    startWindow.canStart;
                  const canRejoinMeet =
                    rowPerms.canStartClass &&
                    item.provider === "google_meet" &&
                    item.status === "Live" &&
                    provMeta.status === "ready";
                  const canJoinMeet =
                    !canRejoinMeet &&
                    rowPerms.canJoinClass &&
                    item.provider === "google_meet" &&
                    item.status === "Live" &&
                    provMeta.status === "ready";
                  const canEndMeet =
                    rowPerms.canEndClass && item.status === "Live";
                  const canRetryProvision =
                    canManage &&
                    isGoogleMeetScheduled &&
                    ["not_started", "failed"].includes(provMeta.status);
                  const canRetryCohostSync =
                    canManage &&
                    isGoogleMeetScheduled &&
                    provMeta.status === "ready" &&
                    ["partial", "failed", "unknown"].includes(cohostMeta?.status);
                  const canRecoverProvision =
                    user?.role === "admin" &&
                    isGoogleMeetScheduled &&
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
                          {formatConductorSummary(item)}
                        </strong>
                        {Array.isArray(item.conductors) &&
                          item.conductors.length > 1 && (
                            <small className="lc-sub">
                              {item.conductors.length} conductors
                            </small>
                          )}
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
                          <span
                            className={`lc-prov-badge ${provMeta.className}`}
                            title={
                              item.meetingProvisioning?.lastErrorMessage || ""
                            }
                          >
                            {provMeta.label}
                          </span>
                        </div>
                        {cohostMeta && (
                          <div style={{ marginTop: 4 }}>
                            <span
                              className={`lc-prov-badge ${cohostMeta.className}`}
                              title={
                                item.meetingProvisioning?.cohostSync
                                  ?.lastErrorMessage || ""
                              }
                            >
                              {cohostMeta.label}
                            </span>
                          </div>
                        )}
                        <small className="lc-sub">
                          {formatProviderLabel(item.provider)}
                        </small>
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

                          {canManage && editable && (
                            <button
                              type="button"
                              className="tablebtn accept"
                              onClick={() => handleOpenEdit(item)}
                              disabled={busy}
                            >
                              <FiEdit2 /> Edit
                            </button>
                          )}

                          {canManage && item.status === "Draft" && (
                            <button
                              type="button"
                              className="tablebtn pending"
                              onClick={() => handleScheduleDraft(item)}
                              disabled={busy}
                            >
                              <FiSend /> Schedule
                            </button>
                          )}

                          {canManage && item.status === "Scheduled" && (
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

                          {canRetryCohostSync && (
                            <button
                              type="button"
                              className="tablebtn pending"
                              onClick={() => handleProvisionMeeting(item)}
                              disabled={busy}
                            >
                              <FiRefreshCw /> Retry Co-Hosts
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

                          {canRejoinMeet && (
                            <button
                              type="button"
                              className="tablebtn accept"
                              onClick={() => handleStartClass(item)}
                              disabled={busy || Boolean(actionId)}
                            >
                              <FiPlay /> Rejoin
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

                          {canManage && editable && (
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
        canAssignOthers={canAssignOthers}
        canAssignCohosts={canAssignCohosts}
        canConduct={canConduct}
        currentUserId={user?._id || user?.id}
        currentUserName={user?.name}
        saving={saving}
        onClose={() => {
          if (!saving) {
            setFormOpen(false);
            setEditingClass(null);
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
