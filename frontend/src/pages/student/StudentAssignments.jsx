import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  FiAlertCircle,
  FiBookOpen,
  FiCheckCircle,
  FiChevronDown,
  FiChevronRight,
  FiFileText,
  FiInbox,
  FiRefreshCw,
  FiSearch,
} from "react-icons/fi";

import studentAssignmentService from "../../services/studentAssignmentService";
import notification, {
  getApiErrorMessage,
} from "../../utils/notification";

import "./StudentAssignments.css";

const DUE_LABELS = {
  upcoming: "Upcoming",
  late: "Late allowed",
  overdue: "Overdue",
  unknown: "No deadline",
};

const DUE_TONES = {
  upcoming: "info",
  late: "warning",
  overdue: "danger",
  unknown: "neutral",
};

const FULL_DATE_OPTIONS = {
  weekday: "long",
  day: "2-digit",
  month: "short",
  year: "numeric",
};

const toTime = (value) => {
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
};

const getSubmissionCount = (item) =>
  Number(item.submission?.submissionCount) || 0;

// Newest assignment = latest "assigned" time (falls back to createdAt)
const getAddedTime = (item) =>
  toTime(item.assignedAt) ?? toTime(item.createdAt) ?? 0;

const getDueState = (item) => {
  const due = toTime(item.dueAt);

  if (due === null) return "unknown";
  if (Date.now() <= due) return "upcoming";

  return item.allowLateSubmission ? "late" : "overdue";
};

const isPastDeadline = (state) =>
  state === "late" || state === "overdue";

const dayKey = (time) => {
  const date = new Date(time);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
};

const formatTime = (value) => {
  const time = toTime(value);
  if (time === null) return "—";

  return new Date(time).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });
};

const getRelativeLabel = (time) => {
  const today = new Date();
  const tomorrow = new Date();
  tomorrow.setDate(today.getDate() + 1);

  const key = dayKey(time);

  if (key === dayKey(today.getTime())) return "Today";
  if (key === dayKey(tomorrow.getTime())) return "Tomorrow";

  return null;
};

export default function StudentAssignments() {
  const navigate = useNavigate();

  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasLoadError, setHasLoadError] = useState(false);

  const [search, setSearch] = useState("");
  const [courseFilter, setCourseFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [collapsedGroups, setCollapsedGroups] = useState(() => new Set());

  const loadAssignments = useCallback(async (refresh = false) => {
    if (refresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    setHasLoadError(false);

    try {
      const response = await studentAssignmentService.getAssignments();
      const list = response?.data?.data;
      setAssignments(Array.isArray(list) ? list : []);
    } catch (err) {
      setAssignments([]);
      setHasLoadError(true);
      notification.error(getApiErrorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadAssignments();
  }, [loadAssignments]);

  const courses = useMemo(() => {
    const map = new Map();

    assignments.forEach((item) => {
      if (item.course?.id) {
        map.set(String(item.course.id), item.course.title || "Course");
      }
    });

    return [...map.entries()].map(([id, title]) => ({ id, title }));
  }, [assignments]);

  const enriched = useMemo(
    () =>
      assignments
        .map((item) => {
          const submissionCount = getSubmissionCount(item);

          return {
            item,
            submissionCount,
            dueState: getDueState(item),
            dueTime: toTime(item.dueAt) ?? Number.POSITIVE_INFINITY,
            addedTime: getAddedTime(item),
          };
        })
        // Latest added assignment first
        .sort((a, b) => {
          if (b.addedTime !== a.addedTime) return b.addedTime - a.addedTime;

          const idDiff = Number(b.item.id) - Number(a.item.id);
          return Number.isNaN(idDiff) ? 0 : idDiff;
        }),
    [assignments]
  );

  const filteredAssignments = useMemo(() => {
    const query = search.trim().toLowerCase();

    return enriched.filter(({ item, submissionCount, dueState }) => {
      const haystack = [
        item.title,
        item.description,
        item.course?.title,
        item.subject?.name,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      const matchesSearch = !query || haystack.includes(query);

      const matchesCourse =
        courseFilter === "all" || String(item.course?.id) === courseFilter;

      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "submitted" && submissionCount > 0) ||
        (statusFilter === "pending" && submissionCount === 0) ||
        (statusFilter === "upcoming" && dueState === "upcoming") ||
        (statusFilter === "past" && isPastDeadline(dueState));

      return matchesSearch && matchesCourse && matchesStatus;
    });
  }, [enriched, search, courseFilter, statusFilter]);

  // Groups are created in the order entries arrive, so the group that
  // holds the newest assignment appears first.
  const groupedByDay = useMemo(() => {
    const groups = new Map();
    const todayKey = dayKey(Date.now());

    filteredAssignments.forEach((entry) => {
      const hasDate = Number.isFinite(entry.dueTime);
      const key = hasDate ? dayKey(entry.dueTime) : "no-date";

      if (!groups.has(key)) {
        const fullDate = hasDate
          ? new Date(entry.dueTime).toLocaleDateString(
              "en-IN",
              FULL_DATE_OPTIONS
            )
          : "";
        const relative = hasDate ? getRelativeLabel(entry.dueTime) : null;

        groups.set(key, {
          key,
          label: hasDate ? relative || fullDate : "No deadline",
          detail: hasDate && relative ? fullDate : null,
          isToday: key === todayKey,
          entries: [],
        });
      }

      groups.get(key).entries.push(entry);
    });

    return [...groups.values()].map((group) => ({
      ...group,
      pending: group.entries.filter((e) => e.submissionCount === 0).length,
      pastPending: group.entries.filter(
        (e) => e.submissionCount === 0 && isPastDeadline(e.dueState)
      ).length,
    }));
  }, [filteredAssignments]);

  const stats = useMemo(() => {
    const total = assignments.length;
    const submitted = enriched.filter((e) => e.submissionCount > 0).length;
    const pastDue = enriched.filter(
      (e) => e.submissionCount === 0 && isPastDeadline(e.dueState)
    ).length;

    return {
      total,
      submitted,
      pending: total - submitted,
      pastDue,
      completion: total ? Math.round((submitted / total) * 100) : 0,
    };
  }, [assignments, enriched]);

  const hasActiveFilters =
    search.trim() !== "" || courseFilter !== "all" || statusFilter !== "all";

  const clearFilters = () => {
    setSearch("");
    setCourseFilter("all");
    setStatusFilter("all");
  };

  const toggleGroup = (key) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);

      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }

      return next;
    });
  };

  const renderSkeletons = () => (
    <div className="sa-groups" aria-hidden="true">
      {[0, 1].map((group) => (
        <div className="sa-group" key={group}>
          <div className="sa-skeleton sa-skeleton--heading" />
          <div className="sa-rows sa-rows--skeleton">
            {[0, 1, 2].map((row) => (
              <div className="sa-skeleton-row" key={row}>
                <div className="sa-skeleton sa-skeleton--icon" />
                <div className="sa-skeleton-row__text">
                  <div className="sa-skeleton sa-skeleton--title" />
                  <div className="sa-skeleton sa-skeleton--line" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );

  const renderError = () => (
    <div className="sa-state sa-state--error" role="alert">
      <FiAlertCircle className="sa-state__icon" />
      <h3>Assignments could not be loaded</h3>
      <p>Check your connection and try again.</p>
      <button
        type="button"
        className="sa-btn sa-btn--primary"
        onClick={() => loadAssignments()}
      >
        Try again
      </button>
    </div>
  );

  const renderEmpty = () => {
    const hasAssignments = assignments.length > 0;

    return (
      <div className="sa-state">
        <FiInbox className="sa-state__icon" />
        <h3>
          {hasAssignments ? "No matching assignments" : "No assignments yet"}
        </h3>
        <p>
          {hasAssignments
            ? "Try adjusting your search or filters."
            : "Published assignments for your active courses will appear here."}
        </p>
        {hasAssignments && hasActiveFilters && (
          <button
            type="button"
            className="sa-btn sa-btn--ghost"
            onClick={clearFilters}
          >
            Clear filters
          </button>
        )}
      </div>
    );
  };

  const renderRow = ({ item, submissionCount, dueState }) => {
    const submitted = submissionCount > 0;
    const tone = submitted ? "submitted" : DUE_TONES[dueState];

    const badge = submitted
      ? { label: "Submitted", tone: "success" }
      : { label: DUE_LABELS[dueState], tone: DUE_TONES[dueState] };

    const Icon = submitted
      ? FiCheckCircle
      : isPastDeadline(dueState)
      ? FiAlertCircle
      : FiFileText;

    return (
      <li key={item.id}>
        <button
          type="button"
          className={`sa-row sa-row--${tone}`}
          onClick={() => navigate(`/student/assignments/${item.id}`)}
        >
          <span className="sa-row__icon" aria-hidden="true">
            <Icon />
          </span>

          <span className="sa-row__main">
            <span className="sa-row__title">{item.title}</span>
            <span className="sa-row__context">
              <FiBookOpen aria-hidden="true" />
              <span>{item.course?.title || "Course"}</span>
              {item.subject?.name && (
                <>
                  <span className="sa-dot" aria-hidden="true">•</span>
                  <span>{item.subject.name}</span>
                </>
              )}
            </span>
          </span>

          <span className="sa-row__meta">
            <span className="sa-row__time">
              <strong>{formatTime(item.dueAt)}</strong>
              <small>Due time</small>
            </span>

            <span className="sa-row__marks">
              <strong>{Number(item.total_marks) || 0}</strong>
              <small>Marks</small>
            </span>

            <span className={`sa-badge sa-badge--${badge.tone}`}>
              {badge.label}
            </span>
          </span>

          <FiChevronRight className="sa-row__chevron" aria-hidden="true" />
        </button>
      </li>
    );
  };

  const renderGroup = (group) => {
    const isCollapsed = collapsedGroups.has(group.key);

    return (
      <section
        key={group.key}
        className={`sa-group ${group.isToday ? "sa-group--today" : ""}`}
      >
        <button
          type="button"
          className="sa-group__header"
          onClick={() => toggleGroup(group.key)}
          aria-expanded={!isCollapsed}
        >
          <span className="sa-group__title">
            <FiChevronDown
              className={`sa-group__chevron ${
                isCollapsed ? "is-collapsed" : ""
              }`}
              aria-hidden="true"
            />
            <strong>{group.label}</strong>
            {group.detail && <small>{group.detail}</small>}
          </span>

          <span className="sa-group__info">
            {group.pastPending > 0 && (
              <span className="sa-group__pending">
                {group.pastPending} past deadline
              </span>
            )}
            {group.pending > 0 && group.pastPending === 0 && (
              <span className="sa-group__pending">{group.pending} pending</span>
            )}
            <span className="sa-group__count">
              {group.entries.length}{" "}
              {group.entries.length === 1 ? "assignment" : "assignments"}
            </span>
          </span>
        </button>

        {!isCollapsed && (
          <ul className="sa-rows">{group.entries.map(renderRow)}</ul>
        )}
      </section>
    );
  };

  const renderBody = () => {
    if (loading) return renderSkeletons();
    if (hasLoadError) return renderError();
    if (filteredAssignments.length === 0) return renderEmpty();

    return (
      <div className="sa-groups">{groupedByDay.map(renderGroup)}</div>
    );
  };

  return (
    <div className="sa-page">
      <header className="page-header">
        <div>
          <h1>My Assignments</h1>
          <p>
            Review instructions, deadlines, and reference files for your active
            courses.
          </p>
        </div>

        <button
          type="button"
          className="themebtn"
          onClick={() => loadAssignments(true)}
          disabled={refreshing || loading}
          aria-busy={refreshing}
        >
          <FiRefreshCw
            className={refreshing ? "sa-spin" : ""}
            aria-hidden="true"
          />
          Refresh
        </button>
      </header>

      <section className="sa-summarys" aria-label="Assignment summary">
        <article className="dashboard-stat-card card-success">
          <div className="stat-card-top">
            <div className="stat-icon stat-icon-success">
              <FiFileText />
            </div>
          </div>
          <div className="stat-card-body">
            <span className="stat-card-title">Total </span>
            <strong className="stat-card-value">{stats.total}</strong>
          </div>
        </article>

        <article className="dashboard-stat-card card-purple">
          <div className="stat-card-top">
            <div className="stat-icon stat-icon-purple">
              <FiCheckCircle />
            </div>
          </div>
          <div className="stat-card-body">
            <span className="stat-card-title">Submitted </span>
            <strong className="stat-card-value">{stats.submitted}</strong>
          </div>
        </article>

        <article className="dashboard-stat-card card-danger">
          <div className="stat-card-top">
            <div className="stat-icon stat-icon-danger">
              <FiFileText />
            </div>
          </div>
          <div className="stat-card-body">
            <span className="stat-card-title">Not submitted </span>
            <strong className="stat-card-value">{stats.pending}</strong>
          </div>
        </article>

        <article className="dashboard-stat-card card-success">
          <div className="stat-card-top">
            <div className="stat-icon stat-icon-success">
              <FiAlertCircle />
            </div>
          </div>
          <div className="stat-card-body">
            <span className="stat-card-title">Completion </span>
            <strong className="stat-card-value">{stats.completion}%</strong>
          </div>
        </article>
      </section>

      <section className="common-card">
        <div className="panel-header">
          <div>
            <h3>Assignment list</h3>
            <p>Newest assignment first.</p>
          </div>

          <div className="sa-toolbar">
            <div className="input-search">
              <FiSearch aria-hidden="true" />
              <input
                type="search"
                placeholder="Search by title, course, or subject"
                aria-label="Search assignments"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>

            <div className="input-search">
              <select
                className="sa-select"
                value={courseFilter}
                onChange={(event) => setCourseFilter(event.target.value)}
                aria-label="Filter by course"
              >
                <option value="all">All courses</option>
                {courses.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="input-search">
              <select
                className="sa-select"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                aria-label="Filter by status"
              >
                <option value="all">All statuses</option>
                <option value="pending">Not submitted</option>
                <option value="submitted">Submitted</option>
                <option value="upcoming">Upcoming deadline</option>
                <option value="past">Past deadline</option>
              </select>
            </div>
          </div>
        </div>

        {renderBody()}
      </section>
    </div>
  );
}