import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  FiArrowLeft,
  FiBarChart2,
  FiCheckCircle,
  FiPlayCircle,
  FiRefreshCw,
  FiSearch,
  FiUsers,
} from "react-icons/fi";

import Breadcrumb from "../../../common/Breadcrumb";
import Pagination from "../../../components/common/Pagination";
import { getCourses, getCourse } from "../../../services/courseService";
import { getSubjects } from "../../../services/subjectService";
import { getBatches } from "../../../services/batchService";
import {
  getLectures,
  getLectureWiseReport,
  getStudentWiseReport,
} from "../../../services/lectureService";
import {
  extractApiArray,
  formatDuration,
  formatLectureDate,
  getEntityId,
  getLectureBasePath,
} from "../../../utils/lectureUtils";
import { getApiErrorMessage } from "../../../utils/notification";

import "./Lectures.css";

const EMPTY_FILTERS = {
  search: "",
  course_id: "",
  subject_id: "",
  batch_id: "",
  lecture_id: "",
  completion_status: "all",
  from_date: "",
  to_date: "",
  page: 1,
  limit: 20,
};

const LectureReports = () => {
  const location = useLocation();
  const basePath = getLectureBasePath(location.pathname);

  const [activeTab, setActiveTab] = useState("lectures"); // "lectures" | "students"
  const [searchInput, setSearchInput] = useState("");
  const [filters, setFilters] = useState(EMPTY_FILTERS);

  const [courses, setCourses] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [batches, setBatches] = useState([]);
  const [lectureOptions, setLectureOptions] = useState([]);

  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState({
    totalLectures: 0,
    totalStartedStudents: 0,
    totalCompletedStudents: 0,
    averageCompletionRate: 0,
  });
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Load filter dropdown options once.
  useEffect(() => {
    let active = true;

    const loadBaseOptions = async () => {
      try {
        const [coursesRes, lecturesRes] = await Promise.all([
          getCourses({ page: 1, limit: 200 }),
          getLectures({ page: 1, limit: 100 }),
        ]);

        if (!active) return;
        setCourses(extractApiArray(coursesRes, "courses"));
        setLectureOptions(lecturesRes.lectures || []);
      } catch {
        // Non-blocking filter load failure.
      }
    };

    loadBaseOptions();
    return () => {
      active = false;
    };
  }, []);

  // Load dependent subjects & batches when course changes.
  useEffect(() => {
    let active = true;

    const loadRelations = async () => {
      if (!filters.course_id) {
        setSubjects([]);
        setBatches([]);
        return;
      }

      try {
        const [courseRes, batchRes] = await Promise.all([
          getCourse(filters.course_id),
          getBatches({ page: 1, limit: 200, course_id: filters.course_id }),
        ]);
        if (!active) return;

        const root = courseRes?.data?.data ?? courseRes?.data ?? {};
        const courseDoc = root.course || root;
        const linked = Array.isArray(courseDoc?.subjects)
          ? courseDoc.subjects
          : [];

        let resolvedSubjects = linked.filter((s) => s && typeof s === "object");
        if (linked.length > 0 && linked.some((s) => typeof s !== "object")) {
          const subjectRes = await getSubjects({ page: 1, limit: 200 });
          if (!active) return;
          const all = extractApiArray(subjectRes, "subjects");
          const linkedIds = new Set(linked.map(getEntityId));
          resolvedSubjects = all.filter((s) => linkedIds.has(getEntityId(s)));
        }

        setSubjects(resolvedSubjects);
        setBatches(extractApiArray(batchRes, "batches"));
      } catch {
        if (!active) return;
        setSubjects([]);
        setBatches([]);
      }
    };

    loadRelations();
    return () => {
      active = false;
    };
  }, [filters.course_id]);

  const buildQueryParams = useCallback((activeFilters) => {
    const params = {
      page: activeFilters.page,
      limit: activeFilters.limit,
    };
    if (activeFilters.search) params.search = activeFilters.search;
    if (activeFilters.course_id) params.course_id = activeFilters.course_id;
    if (activeFilters.subject_id) params.subject_id = activeFilters.subject_id;
    if (activeFilters.batch_id) params.batch_id = activeFilters.batch_id;
    if (activeFilters.lecture_id) params.lecture_id = activeFilters.lecture_id;
    if (activeFilters.completion_status && activeFilters.completion_status !== "all") {
      params.completion_status = activeFilters.completion_status;
    }
    if (activeFilters.from_date) params.from_date = activeFilters.from_date;
    if (activeFilters.to_date) params.to_date = activeFilters.to_date;
    return params;
  }, []);

  const fetchReport = useCallback(
    async (tab, activeFilters) => {
      setLoading(true);
      setError("");
      try {
        const params = buildQueryParams(activeFilters);
        if (tab === "students") {
          const res = await getStudentWiseReport(params);
          setRows(res.rows);
          setPagination(res.pagination);
        } else {
          const res = await getLectureWiseReport(params);
          setRows(res.rows);
          setSummary(res.summary);
          setPagination(res.pagination);
        }
      } catch (err) {
        setError(getApiErrorMessage(err));
        setRows([]);
      } finally {
        setLoading(false);
      }
    },
    [buildQueryParams]
  );

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const params = buildQueryParams(filters);
        if (activeTab === "students") {
          const res = await getStudentWiseReport(params);
          if (!active) return;
          setRows(res.rows);
          setPagination(res.pagination);
        } else {
          const res = await getLectureWiseReport(params);
          if (!active) return;
          setRows(res.rows);
          setSummary(res.summary);
          setPagination(res.pagination);
        }
        setError("");
      } catch (err) {
        if (!active) return;
        setError(getApiErrorMessage(err));
        setRows([]);
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, [activeTab, filters, buildQueryParams]);

  const handleTabSwitch = (nextTab) => {
    if (nextTab === activeTab) return;
    setLoading(true);
    setError("");
    setActiveTab(nextTab);
    setFilters((prev) => ({
      ...prev,
      page: 1,
      completion_status:
        nextTab === "students" &&
        prev.completion_status === "not_started" &&
        !prev.lecture_id
          ? "all"
          : prev.completion_status,
    }));
  };

  const handleCourseChange = (value) => {
    setLoading(true);
    setFilters((prev) => ({
      ...prev,
      course_id: value,
      subject_id: "",
      batch_id: "",
      page: 1,
    }));
  };

  const handleFilterChange = (key, value) => {
    setLoading(true);
    setFilters((prev) => ({ ...prev, [key]: value, page: 1 }));
  };

  const handleSearch = (event) => {
    event.preventDefault();
    setLoading(true);
    setFilters((prev) => ({
      ...prev,
      search: searchInput.trim(),
      page: 1,
    }));
  };

  const handleClear = () => {
    setSearchInput("");
    setLoading(true);
    setFilters({ ...EMPTY_FILTERS, limit: filters.limit });
  };

  const visibleLectureOptions = filters.course_id
    ? lectureOptions.filter(
        (l) => getEntityId(l.course) === filters.course_id
      )
    : lectureOptions;

  return (
    <div className="lec-page">
      <Breadcrumb currentPage="Lecture Engagement Reports" />

      <header className="lec-header">
        <div className="lec-title-group">
          <span className="lec-header-icon" aria-hidden="true">
            <FiBarChart2 />
          </span>
          <div>
            <h1>Lecture Engagement Reports</h1>
            <p>
              Track estimated watch progress, completion rates, and student
              engagement across your institute lecture library.
            </p>
          </div>
        </div>

        <div className="lec-header-actions">
          <Link to={basePath} className="lec-btn lec-btn-secondary">
            <FiArrowLeft aria-hidden="true" />
            Back to Library
          </Link>
          <button
            type="button"
            className="lec-btn lec-btn-secondary"
            onClick={() => fetchReport(activeTab, filters)}
            disabled={loading}
          >
            <FiRefreshCw
              className={loading ? "lec-spin" : ""}
              aria-hidden="true"
            />
            Refresh
          </button>
        </div>
      </header>

      {/* Summary KPI cards (lecture-wise overview) */}
      <section className="lec-stats-grid" aria-label="Engagement summary">
        <div className="lec-stat-card">
          <div>
            <span className="lec-stat-label">Tracked Lectures</span>
            <strong className="lec-stat-value">{summary.totalLectures}</strong>
          </div>
          <span className="lec-stat-icon" aria-hidden="true">
            <FiPlayCircle />
          </span>
        </div>

        <div className="lec-stat-card">
          <div>
            <span className="lec-stat-label">Student Starts</span>
            <strong className="lec-stat-value">
              {summary.totalStartedStudents}
            </strong>
          </div>
          <span className="lec-stat-icon" aria-hidden="true">
            <FiUsers />
          </span>
        </div>

        <div className="lec-stat-card">
          <div>
            <span className="lec-stat-label">Completions</span>
            <strong className="lec-stat-value">
              {summary.totalCompletedStudents}
            </strong>
          </div>
          <span className="lec-stat-icon" aria-hidden="true">
            <FiCheckCircle />
          </span>
        </div>

        <div className="lec-stat-card">
          <div>
            <span className="lec-stat-label">Avg. Completion Rate</span>
            <strong className="lec-stat-value">
              {summary.averageCompletionRate}%
            </strong>
          </div>
          <span className="lec-stat-icon" aria-hidden="true">
            <FiBarChart2 />
          </span>
        </div>
      </section>

      {/* Tabs */}
      <div className="lec-rep-tabs" role="tablist" aria-label="Report views">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "lectures"}
          className={`lec-rep-tab${activeTab === "lectures" ? " active" : ""}`}
          onClick={() => handleTabSwitch("lectures")}
        >
          Lecture-wise Progress
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "students"}
          className={`lec-rep-tab${activeTab === "students" ? " active" : ""}`}
          onClick={() => handleTabSwitch("students")}
        >
          Student-wise Progress
        </button>
      </div>

      {/* Filters */}
      <section className="lec-card">
        <div className="lec-card-body">
          <form className="lec-rep-filters" onSubmit={handleSearch}>
            <div className="lec-field">
              <label htmlFor="lec-rep-search">Search</label>
              <div className="lec-search-wrap">
                <FiSearch aria-hidden="true" />
                <input
                  id="lec-rep-search"
                  type="text"
                  className="lec-input"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder={
                    activeTab === "students"
                      ? "Student name, roll no, or lecture..."
                      : "Lecture title..."
                  }
                />
              </div>
            </div>

            <div className="lec-field">
              <label htmlFor="lec-rep-course">Course</label>
              <select
                id="lec-rep-course"
                className="lec-select"
                value={filters.course_id}
                onChange={(e) => handleCourseChange(e.target.value)}
              >
                <option value="">All Courses</option>
                {courses.map((course) => (
                  <option key={getEntityId(course)} value={getEntityId(course)}>
                    {course.courseTitle || course.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="lec-field">
              <label htmlFor="lec-rep-subject">Subject</label>
              <select
                id="lec-rep-subject"
                className="lec-select"
                value={filters.subject_id}
                onChange={(e) =>
                  handleFilterChange("subject_id", e.target.value)
                }
                disabled={!filters.course_id}
              >
                <option value="">All Subjects</option>
                {subjects.map((subject) => (
                  <option
                    key={getEntityId(subject)}
                    value={getEntityId(subject)}
                  >
                    {subject.subjectName || subject.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="lec-field">
              <label htmlFor="lec-rep-batch">Batch</label>
              <select
                id="lec-rep-batch"
                className="lec-select"
                value={filters.batch_id}
                onChange={(e) => handleFilterChange("batch_id", e.target.value)}
                disabled={!filters.course_id}
              >
                <option value="">All Batches</option>
                {batches.map((batch) => (
                  <option key={getEntityId(batch)} value={getEntityId(batch)}>
                    {batch.name || batch.batch_name}
                  </option>
                ))}
              </select>
            </div>

            <div className="lec-field">
              <label htmlFor="lec-rep-lecture">Lecture</label>
              <select
                id="lec-rep-lecture"
                className="lec-select"
                value={filters.lecture_id}
                onChange={(e) =>
                  handleFilterChange("lecture_id", e.target.value)
                }
              >
                <option value="">All Lectures</option>
                {visibleLectureOptions.map((lecture) => (
                  <option key={lecture.id} value={lecture.id}>
                    {lecture.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="lec-field">
              <label htmlFor="lec-rep-completion">Completion Status</label>
              <select
                id="lec-rep-completion"
                className="lec-select"
                value={filters.completion_status}
                onChange={(e) =>
                  handleFilterChange("completion_status", e.target.value)
                }
              >
                <option value="all">All Statuses</option>
                <option value="completed">Completed</option>
                <option value="in_progress">In Progress</option>
                <option
                  value="not_started"
                  disabled={activeTab === "students" && !filters.lecture_id}
                >
                  Not Started
                  {activeTab === "students" && !filters.lecture_id
                    ? " (select a lecture)"
                    : ""}
                </option>
              </select>
            </div>

            <div className="lec-field">
              <label htmlFor="lec-rep-from">From Date</label>
              <input
                id="lec-rep-from"
                type="date"
                className="lec-input"
                value={filters.from_date}
                onChange={(e) =>
                  handleFilterChange("from_date", e.target.value)
                }
              />
            </div>

            <div className="lec-field">
              <label htmlFor="lec-rep-to">To Date</label>
              <input
                id="lec-rep-to"
                type="date"
                className="lec-input"
                value={filters.to_date}
                onChange={(e) => handleFilterChange("to_date", e.target.value)}
              />
            </div>

            <div className="lec-rep-filter-actions">
              <button type="submit" className="lec-btn lec-btn-primary">
                Apply
              </button>
              <button
                type="button"
                className="lec-btn lec-btn-secondary"
                onClick={handleClear}
              >
                Clear
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* Results Table */}
      <section className="lec-card">
        {loading ? (
          <div className="lec-state" role="status">
            <FiRefreshCw size={24} className="lec-spin" aria-hidden="true" />
            <p>Loading lecture engagement report...</p>
          </div>
        ) : error ? (
          <div className="lec-state" role="alert">
            <h3>Unable to load report</h3>
            <p>{error}</p>
            <button
              type="button"
              className="lec-btn lec-btn-secondary"
              onClick={() => fetchReport(activeTab, filters)}
            >
              Retry
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className="lec-state">
            <FiBarChart2 size={28} aria-hidden="true" />
            <h3>No report records found</h3>
            <p>
              Try adjusting your filters or wait until students start watching
              published lectures.
            </p>
          </div>
        ) : activeTab === "lectures" ? (
          <div className="lec-table-wrap">
            <table className="lec-table">
              <thead>
                <tr>
                  <th>Lecture</th>
                  <th>Course</th>
                  <th>Subject</th>
                  <th>Status</th>
                  <th>Eligible</th>
                  <th>Started</th>
                  <th>Not Started</th>
                  <th>Completed</th>
                  <th>Completion Rate</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.lectureId}>
                    <td>
                      <Link
                        to={`${basePath}/${row.lectureId}`}
                        className="lec-rep-link"
                      >
                        {row.title}
                      </Link>
                    </td>
                    <td>{row.course?.title || "—"}</td>
                    <td>{row.subject?.name || "General"}</td>
                    <td>
                      <span
                        className={`lec-badge ${
                          row.status === "Published"
                            ? "lec-badge-published"
                            : row.status === "Archived"
                              ? "lec-badge-archived"
                              : "lec-badge-draft"
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td>{row.eligibleStudents}</td>
                    <td>{row.studentsStarted}</td>
                    <td>{row.studentsNotStarted}</td>
                    <td>{row.studentsCompleted}</td>
                    <td>
                      <div className="lec-rep-rate-cell">
                        <span>{row.completionRate}%</span>
                        <div className="lec-rep-bar">
                          <div
                            className="lec-rep-bar-fill"
                            style={{
                              width: `${Math.min(
                                Math.max(Number(row.completionRate || 0), 0),
                                100
                              )}%`,
                            }}
                          />
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="lec-table-wrap">
            <table className="lec-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Course / Batch</th>
                  <th>Lecture</th>
                  <th>Progress</th>
                  <th>Est. Watched</th>
                  <th>Last Watched</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, idx) => (
                  <tr key={`${row.student?.id}-${row.lecture?.id}-${idx}`}>
                    <td>
                      <strong>{row.student?.name || "Student"}</strong>
                      {row.student?.rollNo && (
                        <div className="lec-rep-subtext">
                          {row.student.rollNo}
                        </div>
                      )}
                    </td>
                    <td>
                      <div>{row.course?.title || "—"}</div>
                      <div className="lec-rep-subtext">
                        {Array.isArray(row.batches) && row.batches.length > 0
                          ? row.batches.join(", ")
                          : "—"}
                      </div>
                    </td>
                    <td>
                      <Link
                        to={`${basePath}/${row.lecture?.id}`}
                        className="lec-rep-link"
                      >
                        {row.lecture?.title || "—"}
                      </Link>
                    </td>
                    <td>
                      <div className="lec-rep-rate-cell">
                        <span>{Math.round(Number(row.completionPercent || 0))}%</span>
                        <div className="lec-rep-bar">
                          <div
                            className={`lec-rep-bar-fill${
                              row.isCompleted ? " completed" : ""
                            }`}
                            style={{
                              width: `${Math.min(
                                Math.max(Number(row.completionPercent || 0), 0),
                                100
                              )}%`,
                            }}
                          />
                        </div>
                      </div>
                    </td>
                    <td>{formatDuration(row.watchedSeconds)}</td>
                    <td>{formatLectureDate(row.lastWatchedAt)}</td>
                    <td>
                      <span
                        className={`lec-badge ${
                          row.isCompleted
                            ? "lec-badge-published"
                            : row.progressStatus === "Not Started"
                              ? "lec-badge-draft"
                              : "lec-badge-active"
                        }`}
                      >
                        {row.progressStatus}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!loading && !error && rows.length > 0 && (
          <div className="lec-card-body" style={{ paddingTop: 12 }}>
            <Pagination
              page={pagination.page}
              totalPages={pagination.totalPages}
              total={pagination.total}
              itemCount={rows.length}
              itemLabel={activeTab === "students" ? "records" : "lectures"}
              limit={filters.limit}
              loading={loading}
              onPageChange={(nextPage) => {
                setLoading(true);
                setFilters((prev) => ({ ...prev, page: nextPage }));
              }}
              onLimitChange={(nextLimit) => {
                setLoading(true);
                setFilters((prev) => ({
                  ...prev,
                  limit: nextLimit,
                  page: 1,
                }));
              }}
            />
          </div>
        )}
      </section>

      <p className="lec-rep-disclaimer">
        Note: Watch progress and completion percentages are engagement estimates
        based on validated player events and server-side elapsed-time limits.
      </p>
    </div>
  );
};

export default LectureReports;
