import { useCallback, useEffect, useMemo, useState } from "react";
import {
  FiBookOpen,
  FiCalendar,
  FiCheckCircle,
  FiClock,
  FiEdit2,
  FiExternalLink,
  FiEye,
  FiFilter,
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
  FiUser,
  FiUsers,
  FiVideo,
  FiX,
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
  getResponseData,
  getStartWindowState,
  getStatusClassName,
  openMeetingUrlSafe,
} from "./liveClassHelpers";
import "../../../styles/LiveClasses.css";

/* ------------------------------------------------------------------ */
/*  Thumbnail helpers (static placeholder, no image file required)     */
/* ------------------------------------------------------------------ */

const THUMB_GRADIENTS = [
  ["#4f46e5", "#7c3aed"],
  ["#0ea5e9", "#2563eb"],
  ["#10b981", "#0d9488"],
  ["#f59e0b", "#ef4444"],
  ["#ec4899", "#8b5cf6"],
  ["#06b6d4", "#4f46e5"],
];

const hashString = (value = "") => {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  }
  return hash;
};

const getInitials = (title = "") => {
  const words = String(title)
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "LC";
  return words
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("");
};

const buildPlaceholderThumbnail = (item) => {
  const seed = `${item?.title || ""}${item?.id || ""}`;
  const [from, to] = THUMB_GRADIENTS[hashString(seed) % THUMB_GRADIENTS.length];
  const initials = getInitials(item?.title);

  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${from}"/>
      <stop offset="1" stop-color="${to}"/>
    </linearGradient>
  </defs>
  <rect width="640" height="360" fill="url(#g)"/>
  <circle cx="540" cy="60" r="150" fill="#ffffff" fill-opacity="0.08"/>
  <circle cx="90" cy="320" r="130" fill="#ffffff" fill-opacity="0.08"/>
  <rect x="48" y="46" width="132" height="14" rx="7" fill="#ffffff" fill-opacity="0.35"/>
  <rect x="48" y="72" width="84" height="10" rx="5" fill="#ffffff" fill-opacity="0.22"/>
  <text x="48" y="318" font-family="Arial, Helvetica, sans-serif" font-size="64" font-weight="700" fill="#ffffff" fill-opacity="0.9">${initials}</text>
  <circle cx="320" cy="180" r="48" fill="#ffffff" fill-opacity="0.95"/>
  <path d="M306 156 L346 180 L306 204 Z" fill="${from}"/>
</svg>`;

  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg.trim())}`;
};

const getDurationLabel = (start, end) => {
  if (!start || !end) return "";
  const diff = Math.round((new Date(end) - new Date(start)) / 60000);
  if (!Number.isFinite(diff) || diff <= 0) return "";
  const hours = Math.floor(diff / 60);
  const mins = diff % 60;
  if (hours && mins) return `${hours}h ${mins}m`;
  if (hours) return `${hours}h`;
  return `${mins}m`;
};

function LiveClassThumbnail({ item, platformLabel }) {
  const [failed, setFailed] = useState(false);

  const customSrc = item.thumbnail || item.thumbnailUrl || "";
  const placeholder = useMemo(() => buildPlaceholderThumbnail(item), [item]);
  const src = customSrc && !failed ? customSrc : placeholder;
  const duration = getDurationLabel(item.scheduledStartAt, item.scheduledEndAt);
  const isLive = item.status === "Live";

  return (
    <div className="lc-thumb">
      <img
        src={src}
        alt={`${item.title} thumbnail`}
        loading="lazy"
        onError={() => setFailed(true)}
      />
      <div className="lc-thumb-shade" />

      {isLive ? (
        <span className="lc-thumb-badge lc-thumb-live">
          <i className="lc-live-dot" /> LIVE
        </span>
      ) : (
        <span className="lc-thumb-badge">{item.status}</span>
      )}

      {duration && (
        <span className="lc-thumb-duration">
          <FiClock /> {duration}
        </span>
      )}

      <span className="lc-thumb-platform">{platformLabel}</span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */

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
      if (
        Array.isArray(platformRoot?.platforms) &&
        platformRoot.platforms.length > 0
      ) {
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

      if (debouncedSearch.trim()) params.search = debouncedSearch.trim();
      if (statusFilter) params.status = statusFilter;
      if (courseFilter) params.course_id = courseFilter;
      if (batchFilter) params.batch_id = batchFilter;
      if (canManage && facultyFilter) params.facultyId = facultyFilter;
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



  return (
    <div className="lc-page">
      {/* ---------- Page header ---------- */}
      <div className="page-header">
          <div>
            <h1>{isStaffScopedView ? "My Live Classes" : "Live Classes"}</h1>
            <p>
              {isStaffScopedView
                ? "View upcoming, live, completed, and cancelled live classes assigned to you."
                : "Create, schedule, reschedule, and manage live class sessions by course, batch, and faculty."}
            </p>
          </div>

        <div className="admission-report-actions">
          <button
            type="button"
            className="themebtn themebtnline"
            onClick={loadLiveClasses}
            disabled={loading}
          >
            <FiRefreshCw className={loading ? "lc-spin" : ""} /> Refresh
          </button>

          {canCreate && (
            <button
              type="button"
              className="themebtn"
              onClick={handleOpenCreate}
            >
              <FiPlus /> Create Live Class
            </button>
          )}
        </div>
      </div>

      {/* ---------- KPI cards ---------- */}
    {/* ---------- KPI cards ---------- */}
<div className="lc-kpis">
  {/* Total */}
 
  <article class="dashboard-stat-card card-warning">
    <div class="stat-card-top">
      <div class="stat-icon stat-icon-warning">
          <FiLayers />
      </div>
      </div>
      <div class="stat-card-body">
        <span class="stat-card-title">{isStaffScopedView ? "Assigned Classes" : "Total Classes"}</span>
        <strong class="stat-card-value">{summary.total || 0}</strong>
    </div>
  </article>





  {/* Live */}

   <article class="dashboard-stat-card card-success">
    <div class="stat-card-top">
      <div class="stat-icon stat-icon-success">
        <FiRadio />
      </div>
      </div>
      <div class="stat-card-body">
        <span class="stat-card-title">Live</span>
        <strong class="stat-card-value">{summary.live || 0}</strong>
    </div>
  </article>

    {/* Upcoming */}

    <article class="dashboard-stat-card card-purple">
    <div class="stat-card-top">
      <div class="stat-icon stat-icon-purple">
         <FiClock />
      </div>
      </div>
      <div class="stat-card-body">
        <span class="stat-card-title">Upcoming</span>
        <strong class="stat-card-value">{summary.upcoming || 0}</strong>
    </div>
  </article>

 

  {/* Completed */}

   <article class="dashboard-stat-card card-success">
    <div class="stat-card-top">
      <div class="stat-icon stat-icon-success">
        <FiCheckCircle />
      </div>
      </div>
      <div class="stat-card-body">
        <span class="stat-card-title">Completed</span>
        <strong class="stat-card-value">{summary.completed || 0}</strong>
    </div>
  </article>

   <article class="dashboard-stat-card card-danger">
    <div class="stat-card-top">
      <div class="stat-icon stat-icon-danger">
         <FiXCircle />
      </div>
      </div>
      <div class="stat-card-body">
        <span class="stat-card-title">Cancelled</span>
        <strong class="stat-card-value">{summary.cancelled || 0}</strong>
    </div>
  </article>


</div>

  <div className="common-card-filters">
             <div className="input-search">
              {/* <label>Search</label> */}
             
                <FiSearch />
                <input
                  type="search"
                  placeholder="Search by class title"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  aria-label="Search live classes"
                />
             
            </div>

            <div className="input-search">
              {/* <label>Status</label> */}
             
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

            <div className="input-search ">
              {/* <label>Course</label> */}
             
                <select
                  value={courseFilter}
                  onChange={(event) => {
                    setCourseFilter(event.target.value);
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

            <div className="input-search">
              {/* <label >Batch</label> */}
            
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

           

            <div className="input-search noicon">
              {/* <label >Date</label> */}
             
                {/* <FiCalendar /> */}
                <input
                  type="date"
                  value={dateFilter}
                  onChange={(event) => setDateFilter(event.target.value)}
                  aria-label="Filter by date"
                />
             
            </div>
          </div>

      {/* ---------- List card ---------- */}
      <div className="common-card lc-list-card">
        {blockedSession && (
          <div className="lc-blocked-banner">
            <span>
              Popup blocked for <strong>{blockedSession.title}</strong>.
            </span>
            <div className="lc-blocked-actions">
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

        <div className="panel-header">
          <div>
            <h3>
              {isStaffScopedView ? "Assigned Live Classes" : "All Live Classes"}
              <span className="lc-count-pill">{pagination.total || 0}</span>
            </h3>
            {summary.draft > 0 && (
              <p >
                {summary.draft} draft{summary.draft > 1 ? "s" : ""} not yet
                scheduled
              </p>
            )}
          </div>
          <span className="lc-view-tag">
            <FiLayers /> List View
          </span>
        </div>

       

        {/* ---------- List ---------- */}
        
             {loading ? (
          <div className="lc-list">
            {[1, 2, 3].map((n) => (
              <div className="lc-item lc-skeleton" key={n}>
                <div className="lc-thumb lc-skel-block" />
                <div className="lc-item-body">
                  <div className="lc-skel-line" style={{ width: "55%" }} />
                  <div className="lc-skel-line" style={{ width: "80%" }} />
                  <div className="lc-skel-line" style={{ width: "40%" }} />
                </div>
              </div>
            ))}
          </div>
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
          <div className="lc-list">
            {liveClasses.map((item) => {
              const busy = actionId === item.id;
              const editable = ["Draft", "Scheduled"].includes(item.status);
              const platformLabel = formatMeetingPlatformLabel(item);
              const startWindow = getStartWindowState(item);
              const rowPerms = getClassRowPermissions(user, item);
              const canStartMeet =
                rowPerms.canStartClass &&
                item.status === "Scheduled" &&
                startWindow.canStart;
              const canJoinMeet =
                rowPerms.canJoinClass && item.status === "Live";
              const canEndMeet =
                rowPerms.canEndClass && item.status === "Live";

              return (
                <article
                  key={item.id}
                  className={`lc-item  ${
                    item.status === "Live" ? "is-live" : ""
                  }`}
                >
                  <LiveClassThumbnail
                    item={item}
                    platformLabel={platformLabel}
                  />

                  <div className="lc-item-body">
                    <div className="lc-item-top">
                      <div className="lc-item-heading">
                        <h4 className="lc-item-title">{item.title}</h4>
                        <small className="lc-sub">
                          {formatAudienceSummary(item)}
                        </small>
                      </div>
                      <span
                        className={`lc-status status ${getStatusClassName(
                          item.status
                        )}`}
                      >
                        {item.status}
                      </span>
                    </div>

                    {item.description && (
                      <p className="lc-item-desc">{item.description}</p>
                    )}

                   
                      {/* <div className="lc-meta">
                        <FiBookOpen />
                        <div>
                          <span>Course &amp; Subject</span>
                          <strong>{formatCourseSummary(item)}</strong>
                          <small>
                            {item.subject?.name || "Subject optional"}
                          </small>
                        </div>
                      </div> */}

                      {/* <div className="lc-meta">
                        <FiUsers />
                        <div>
                          <span>Batch</span>
                          <strong>{item.batch?.name || "Optional / All"}</strong>
                          {item.batch?.status && (
                            <small>{item.batch.status}</small>
                          )}
                        </div>
                      </div> */}

                      {/* <div className="lc-meta">
                        <FiUser />
                        <div>
                          <span>Host &amp; Faculty</span>
                          <strong>Host: {formatHostSummary(item)}</strong>
                          <small>Faculty: {formatConductorSummary(item)}</small>
                        </div>
                      </div> */}

                      <div className="lc-meta">
                        <FiCalendar />
                        <div>
                          {/* <span>Scheduled Time</span> */}
                          <strong>
                            {formatScheduleDateTime(item.scheduledStartAt)}  to {formatScheduleDateTime(item.scheduledEndAt)}
                          </strong>
                         
                           
                          
                        </div>
                      </div>
                   

                    <div className="lc-item-footer">
                      <div className="lc-actions">
                        <button
                          type="button"
                          className="tablebtn pending"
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

                        {rowPerms.canManageClass &&
                          item.status === "Scheduled" && (
                            <button
                              type="button"
                              className="tablebtn"
                              onClick={() => handleMoveToDraft(item)}
                              disabled={busy}
                            >
                              <FiRotateCcw /> Draft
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
                    </div>
                  </div>
                </article>
              );
            })}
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