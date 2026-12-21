import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  FiArchive,
  FiBarChart2,
  FiCheckCircle,
  FiEdit2,
  FiEye,
  FiFileText,
  FiPlayCircle,
  FiPlus,
  FiRefreshCw,
  FiRotateCcw,
  FiSearch,
  FiTrash2,
  FiUpload,
} from "react-icons/fi";

import Breadcrumb from "../../../common/Breadcrumb";
import Pagination from "../../../components/common/Pagination";
import { useAuth } from "../../../context/AuthContext";
import { getCourses, getCourse } from "../../../services/courseService";
import { getSubjects } from "../../../services/subjectService";
import { getBatches } from "../../../services/batchService";
import {
  archiveLecture,
  deleteLecture,
  getLectures,
  publishLecture,
  unpublishLecture,
} from "../../../services/lectureService";
import {
  canArchiveLecture,
  canCreateLecture,
  canDeleteLecture,
  canEditLecture,
  canPublishLecture,
  canUnpublishLecture,
  canViewLecture,
  canViewLectureReports,
  extractApiArray,
  formatBatchAudience,
  formatLectureDate,
  getEntityId,
  getLectureBasePath,
  LECTURE_STATUS_OPTIONS,
} from "../../../utils/lectureUtils";
import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";

import "./Lectures.css";

const getStatusBadgeClass = (status) => {
  if (status === "Published") return "lec-badge lec-badge-published";
  if (status === "Archived") return "lec-badge lec-badge-archived";
  return "lec-badge lec-badge-draft";
};

const Lectures = () => {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const basePath = getLectureBasePath(location.pathname);

  const [lectures, setLectures] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });
  const [counts, setCounts] = useState({
    total: 0,
    draft: 0,
    published: 0,
    archived: 0,
  });

  const [courses, setCourses] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [batches, setBatches] = useState([]);

  const [searchInput, setSearchInput] = useState("");
  const [filters, setFilters] = useState({
    search: "",
    course_id: "",
    subject_id: "",
    batch_id: "",
    status: "",
    page: 1,
    limit: 10,
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionBusyId, setActionBusyId] = useState("");

  const fetchCounts = useCallback(async () => {
    try {
      const [allRes, draftRes, pubRes, archRes] = await Promise.all([
        getLectures({ page: 1, limit: 1 }),
        getLectures({ status: "Draft", page: 1, limit: 1 }),
        getLectures({ status: "Published", page: 1, limit: 1 }),
        getLectures({ status: "Archived", page: 1, limit: 1 }),
      ]);

      setCounts({
        total: allRes.pagination?.total || 0,
        draft: draftRes.pagination?.total || 0,
        published: pubRes.pagination?.total || 0,
        archived: archRes.pagination?.total || 0,
      });
    } catch {
      // Summary count failures should not block the main list.
    }
  }, []);

  const fetchLectures = useCallback(async (activeFilters) => {
    setLoading(true);
    setError("");

    try {
      const params = {
        page: activeFilters.page,
        limit: activeFilters.limit,
      };
      if (activeFilters.search) params.search = activeFilters.search;
      if (activeFilters.course_id) params.course_id = activeFilters.course_id;
      if (activeFilters.subject_id) params.subject_id = activeFilters.subject_id;
      if (activeFilters.batch_id) params.batch_id = activeFilters.batch_id;
      if (activeFilters.status) params.status = activeFilters.status;

      const result = await getLectures(params);
      setLectures(result.lectures);
      setPagination(result.pagination);
    } catch (err) {
      setError(getApiErrorMessage(err));
      setLectures([]);
    } finally {
      setLoading(false);
    }
  }, []);

  // Load initial courses + summary counts.
  useEffect(() => {
    let active = true;

    const loadBoot = async () => {
      try {
        const [courseRes, allRes, draftRes, pubRes, archRes] =
          await Promise.all([
            getCourses({ page: 1, limit: 200 }),
            getLectures({ page: 1, limit: 1 }),
            getLectures({ status: "Draft", page: 1, limit: 1 }),
            getLectures({ status: "Published", page: 1, limit: 1 }),
            getLectures({ status: "Archived", page: 1, limit: 1 }),
          ]);

        if (!active) return;

        setCourses(extractApiArray(courseRes, "courses"));
        setCounts({
          total: allRes.pagination?.total || 0,
          draft: draftRes.pagination?.total || 0,
          published: pubRes.pagination?.total || 0,
          archived: archRes.pagination?.total || 0,
        });
      } catch {
        // Handled gracefully by list fetch.
      }
    };

    loadBoot();
    return () => {
      active = false;
    };
  }, []);

  // Load course-scoped subjects & batches for filters.
  useEffect(() => {
    if (!filters.course_id) {
      return undefined;
    }

    let active = true;

    const loadFilterRelations = async () => {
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

    loadFilterRelations();
    return () => {
      active = false;
    };
  }, [filters.course_id]);

  // Fetch lectures whenever filters change.
  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const params = {
          page: filters.page,
          limit: filters.limit,
        };
        if (filters.search) params.search = filters.search;
        if (filters.course_id) params.course_id = filters.course_id;
        if (filters.subject_id) params.subject_id = filters.subject_id;
        if (filters.batch_id) params.batch_id = filters.batch_id;
        if (filters.status) params.status = filters.status;

        const result = await getLectures(params);
        if (!active) return;
        setLectures(result.lectures);
        setPagination(result.pagination);
        setError("");
      } catch (err) {
        if (!active) return;
        setError(getApiErrorMessage(err));
        setLectures([]);
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, [filters]);

  const handleRefresh = async () => {
    await Promise.all([fetchLectures(filters), fetchCounts()]);
  };

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    setLoading(true);
    setFilters((prev) => ({
      ...prev,
      search: searchInput.trim(),
      page: 1,
    }));
  };

  const handleCourseFilter = (event) => {
    const nextCourseId = event.target.value;
    setSubjects([]);
    setBatches([]);
    setLoading(true);
    setFilters((prev) => ({
      ...prev,
      course_id: nextCourseId,
      subject_id: "",
      batch_id: "",
      page: 1,
    }));
  };

  const handleFilterChange = (key, value) => {
    setLoading(true);
    setFilters((prev) => ({
      ...prev,
      [key]: value,
      page: 1,
    }));
  };

  const handleResetFilters = () => {
    setSearchInput("");
    setSubjects([]);
    setBatches([]);
    setLoading(true);
    setFilters({
      search: "",
      course_id: "",
      subject_id: "",
      batch_id: "",
      status: "",
      page: 1,
      limit: filters.limit,
    });
  };

  const runLifecycleAction = async (lecture, action) => {
    if (actionBusyId) return;

    const configs = {
      publish: {
        title: "Publish lecture?",
        text: `"${lecture.title}" will be re-verified against Google Drive and marked Published.`,
        confirmText: "Publish",
        icon: "question",
        confirmButtonColor: "#16a34a",
        fn: () => publishLecture(lecture.id),
        success: "Lecture published successfully.",
      },
      unpublish: {
        title: "Unpublish lecture?",
        text: `"${lecture.title}" will return to Draft status. Its Google Drive video remains linked.`,
        confirmText: "Unpublish",
        icon: "warning",
        confirmButtonColor: "#d97706",
        fn: () => unpublishLecture(lecture.id),
        success: "Lecture moved back to Draft.",
      },
      archive: {
        title: "Archive lecture?",
        text: `"${lecture.title}" will be archived and become read-only. This cannot be undone in Phase 5.`,
        confirmText: "Archive",
        icon: "warning",
        confirmButtonColor: "#475569",
        fn: () => archiveLecture(lecture.id),
        success: "Lecture archived successfully.",
      },
      delete: {
        title: "Delete draft lecture?",
        text: `Are you sure you want to delete "${lecture.title}"? The Google Drive video file will NOT be deleted.`,
        confirmText: "Delete Draft",
        icon: "warning",
        confirmButtonColor: "#dc2626",
        fn: () => deleteLecture(lecture.id),
        success: "Draft lecture deleted. The Drive video file was preserved.",
      },
    };

    const cfg = configs[action];
    if (!cfg) return;

    const confirmed = await notification.confirm({
      title: cfg.title,
      text: cfg.text,
      confirmText: cfg.confirmText,
      cancelText: "Cancel",
      icon: cfg.icon,
      confirmButtonColor: cfg.confirmButtonColor,
    });

    if (!confirmed) return;

    setActionBusyId(lecture.id);

    try {
      await cfg.fn();
      notification.success(cfg.success);
      await handleRefresh();
    } catch (err) {
      notification.error(getApiErrorMessage(err));
    } finally {
      setActionBusyId("");
    }
  };

  return (
    <div className="lec-page">
      <Breadcrumb currentPage="Lecture Library" />

      <header className="lec-header">
        <div className="lec-title-group">
          <span className="lec-header-icon" aria-hidden="true">
            <FiPlayCircle />
          </span>
          <div>
            <h1>Lecture Library</h1>
            <p>
              Organize verified Google Drive lecture videos by course, subject,
              chapter, and target batch audience.
            </p>
          </div>
        </div>

        <div className="lec-header-actions">
          <button
            type="button"
            className="lec-btn lec-btn-secondary"
            onClick={handleRefresh}
            disabled={loading}
          >
            <FiRefreshCw
              className={loading ? "lec-spin" : ""}
              aria-hidden="true"
            />
            Refresh
          </button>

          {canViewLectureReports(user) && (
            <Link
              to={`${basePath}/reports`}
              className="lec-btn lec-btn-secondary"
            >
              <FiBarChart2 aria-hidden="true" />
              Reports
            </Link>
          )}

          {canCreateLecture(user) && (
            <Link to={`${basePath}/add`} className="lec-btn lec-btn-primary">
              <FiPlus aria-hidden="true" />
              Add Lecture
            </Link>
          )}
        </div>
      </header>

      {/* Summary Counts */}
      <section className="lec-stats-grid" aria-label="Lecture statistics">
        <div className="lec-stat-card">
          <div>
            <span className="lec-stat-label">Total Lectures</span>
            <strong className="lec-stat-value">{counts.total}</strong>
          </div>
          <span className="lec-stat-icon total" aria-hidden="true">
            <FiPlayCircle />
          </span>
        </div>

        <div className="lec-stat-card">
          <div>
            <span className="lec-stat-label">Draft</span>
            <strong className="lec-stat-value">{counts.draft}</strong>
          </div>
          <span className="lec-stat-icon draft" aria-hidden="true">
            <FiFileText />
          </span>
        </div>

        <div className="lec-stat-card">
          <div>
            <span className="lec-stat-label">Published</span>
            <strong className="lec-stat-value">{counts.published}</strong>
          </div>
          <span className="lec-stat-icon published" aria-hidden="true">
            <FiCheckCircle />
          </span>
        </div>

        <div className="lec-stat-card">
          <div>
            <span className="lec-stat-label">Archived</span>
            <strong className="lec-stat-value">{counts.archived}</strong>
          </div>
          <span className="lec-stat-icon archived" aria-hidden="true">
            <FiArchive />
          </span>
        </div>
      </section>

      {/* Filters */}
      <section className="lec-card">
        <div className="lec-card-body">
          <form className="lec-filters" onSubmit={handleSearchSubmit}>
            <div className="lec-field">
              <label htmlFor="lec-search">Search</label>
              <div className="lec-search-wrap">
                <FiSearch aria-hidden="true" />
                <input
                  id="lec-search"
                  type="text"
                  className="lec-input"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Title, chapter, or description..."
                />
              </div>
            </div>

            <div className="lec-field">
              <label htmlFor="lec-filter-course">Course</label>
              <select
                id="lec-filter-course"
                className="lec-select"
                value={filters.course_id}
                onChange={handleCourseFilter}
              >
                <option value="">All Courses</option>
                {courses.map((course) => {
                  const id = getEntityId(course);
                  return (
                    <option key={id} value={id}>
                      {course.courseTitle || course.title}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="lec-field">
              <label htmlFor="lec-filter-subject">Subject</label>
              <select
                id="lec-filter-subject"
                className="lec-select"
                value={filters.subject_id}
                onChange={(e) =>
                  handleFilterChange("subject_id", e.target.value)
                }
                disabled={!filters.course_id}
              >
                <option value="">
                  {filters.course_id ? "All Subjects" : "Select course"}
                </option>
                {subjects.map((subject) => {
                  const id = getEntityId(subject);
                  return (
                    <option key={id} value={id}>
                      {subject.subjectName}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="lec-field">
              <label htmlFor="lec-filter-batch">Batch</label>
              <select
                id="lec-filter-batch"
                className="lec-select"
                value={filters.batch_id}
                onChange={(e) => handleFilterChange("batch_id", e.target.value)}
                disabled={!filters.course_id}
              >
                <option value="">
                  {filters.course_id ? "All Batches" : "Select course"}
                </option>
                {batches.map((batch) => {
                  const id = getEntityId(batch);
                  return (
                    <option key={id} value={id}>
                      {batch.batch_name || batch.name}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="lec-field">
              <label htmlFor="lec-filter-status">Status</label>
              <select
                id="lec-filter-status"
                className="lec-select"
                value={filters.status}
                onChange={(e) => handleFilterChange("status", e.target.value)}
              >
                <option value="">All Statuses</option>
                {LECTURE_STATUS_OPTIONS.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
            </div>

            <div className="lec-actions-row">
              <button type="submit" className="lec-btn lec-btn-primary">
                Search
              </button>
              <button
                type="button"
                className="lec-btn lec-btn-secondary"
                onClick={handleResetFilters}
              >
                Clear
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* Table */}
      <section className="lec-card">
        {loading ? (
          <div className="lec-state" role="status">
            <FiRefreshCw size={24} className="lec-spin" aria-hidden="true" />
            <p>Loading lectures...</p>
          </div>
        ) : error ? (
          <div className="lec-state" role="alert">
            <h3>Could not load lectures</h3>
            <p>{error}</p>
            <button
              type="button"
              className="lec-btn lec-btn-secondary"
              onClick={handleRefresh}
            >
              Retry
            </button>
          </div>
        ) : lectures.length === 0 ? (
          <div className="lec-state">
            <FiPlayCircle size={28} aria-hidden="true" />
            <h3>No lectures found</h3>
            <p>
              {filters.search ||
              filters.course_id ||
              filters.status
                ? "Try clearing your search or filters to view more lectures."
                : "Get started by adding your first lecture linked to a verified Google Drive video."}
            </p>
            {canCreateLecture(user) && (
              <Link to={`${basePath}/add`} className="lec-btn lec-btn-primary">
                <FiPlus aria-hidden="true" />
                Add Lecture
              </Link>
            )}
          </div>
        ) : (
          <>
            <div className="lec-table-wrap">
              <table className="lec-table">
                <thead>
                  <tr>
                    <th>Lecture Title</th>
                    <th>Course</th>
                    <th>Subject</th>
                    <th>Chapter</th>
                    <th>Video Filename</th>
                    <th>Batch Audience</th>
                    <th>Status</th>
                    <th>Created</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {lectures.map((lecture) => {
                    const busy = actionBusyId === lecture.id;
                    return (
                      <tr key={lecture.id}>
                        <td>
                          <div className="lec-cell-title">
                            <strong>{lecture.title}</strong>
                            {lecture.mediaStatus &&
                              lecture.mediaStatus !== "active" && (
                                <span className="lec-cell-sub">
                                  Media: {lecture.mediaStatus}
                                </span>
                              )}
                          </div>
                        </td>
                        <td>{lecture.course?.title || "—"}</td>
                        <td>{lecture.subject?.name || "General"}</td>
                        <td>{lecture.chapterTitle || "—"}</td>
                        <td>
                          <span className="lec-cell-sub">
                            {lecture.videoMeta?.originalFileName ||
                              lecture.driveFileId}
                          </span>
                        </td>
                        <td>{formatBatchAudience(lecture.batches)}</td>
                        <td>
                          <span className={getStatusBadgeClass(lecture.status)}>
                            {lecture.status}
                          </span>
                        </td>
                        <td>{formatLectureDate(lecture.createdAt)}</td>
                        <td>
                          <div className="lec-actions-row">
                            {canViewLecture(lecture, user) && (
                              <button
                                type="button"
                                className="lec-icon-btn"
                                title="View Lecture"
                                aria-label={`View ${lecture.title}`}
                                onClick={() =>
                                  navigate(`${basePath}/${lecture.id}`)
                                }
                              >
                                <FiEye />
                              </button>
                            )}

                            {canEditLecture(lecture, user) && (
                              <button
                                type="button"
                                className="lec-icon-btn"
                                title="Edit Lecture"
                                aria-label={`Edit ${lecture.title}`}
                                disabled={busy}
                                onClick={() =>
                                  navigate(`${basePath}/${lecture.id}/edit`)
                                }
                              >
                                <FiEdit2 />
                              </button>
                            )}

                            {canPublishLecture(lecture, user) && (
                              <button
                                type="button"
                                className="lec-icon-btn success"
                                title="Publish Lecture"
                                aria-label={`Publish ${lecture.title}`}
                                disabled={busy}
                                onClick={() =>
                                  runLifecycleAction(lecture, "publish")
                                }
                              >
                                <FiUpload />
                              </button>
                            )}

                            {canUnpublishLecture(lecture, user) && (
                              <button
                                type="button"
                                className="lec-icon-btn warning"
                                title="Unpublish Lecture"
                                aria-label={`Unpublish ${lecture.title}`}
                                disabled={busy}
                                onClick={() =>
                                  runLifecycleAction(lecture, "unpublish")
                                }
                              >
                                <FiRotateCcw />
                              </button>
                            )}

                            {canArchiveLecture(lecture, user) && (
                              <button
                                type="button"
                                className="lec-icon-btn"
                                title="Archive Lecture"
                                aria-label={`Archive ${lecture.title}`}
                                disabled={busy}
                                onClick={() =>
                                  runLifecycleAction(lecture, "archive")
                                }
                              >
                                <FiArchive />
                              </button>
                            )}

                            {canDeleteLecture(lecture, user) && (
                              <button
                                type="button"
                                className="lec-icon-btn danger"
                                title="Delete Draft"
                                aria-label={`Delete ${lecture.title}`}
                                disabled={busy}
                                onClick={() =>
                                  runLifecycleAction(lecture, "delete")
                                }
                              >
                                <FiTrash2 />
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

            <Pagination
              page={pagination.page}
              totalPages={pagination.totalPages}
              total={pagination.total}
              itemCount={lectures.length}
              itemLabel="lectures"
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
          </>
        )}
      </section>
    </div>
  );
};

export default Lectures;
