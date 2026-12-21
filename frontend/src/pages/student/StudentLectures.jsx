import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  FiCalendar,
  FiClock,
  FiPlayCircle,
  FiRefreshCw,
  FiSearch,
} from "react-icons/fi";

import Pagination from "../../components/common/Pagination";
import { getStudentLectures } from "../../services/studentLectureService";
import { formatDuration, formatLectureDate } from "../../utils/lectureUtils";
import { getApiErrorMessage } from "../../utils/notification";

import "./StudentLectures.css";

export default function StudentLectures() {
  const [lectures, setLectures] = useState([]);
  const [filterOptions, setFilterOptions] = useState({
    courses: [],
    subjects: [],
    chapters: [],
  });
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 12,
    total: 0,
    totalPages: 1,
  });

  const [searchInput, setSearchInput] = useState("");
  const [filters, setFilters] = useState({
    search: "",
    course_id: "",
    subject_id: "",
    chapter: "",
    page: 1,
    limit: 12,
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchList = useCallback(async (activeFilters) => {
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
      if (activeFilters.chapter) params.chapter = activeFilters.chapter;

      const result = await getStudentLectures(params);
      setLectures(result.lectures);
      setFilterOptions(result.filters);
      setPagination(result.pagination);
    } catch (err) {
      setError(getApiErrorMessage(err));
      setLectures([]);
    } finally {
      setLoading(false);
    }
  }, []);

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
        if (filters.chapter) params.chapter = filters.chapter;

        const result = await getStudentLectures(params);
        if (!active) return;
        setLectures(result.lectures);
        setFilterOptions(result.filters);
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

  const handleSearch = (event) => {
    event.preventDefault();
    setLoading(true);
    setFilters((prev) => ({
      ...prev,
      search: searchInput.trim(),
      page: 1,
    }));
  };

  const handleCourseChange = (value) => {
    setLoading(true);
    setFilters((prev) => ({
      ...prev,
      course_id: value,
      subject_id: "",
      page: 1,
    }));
  };

  const handleFilterChange = (key, value) => {
    setLoading(true);
    setFilters((prev) => ({ ...prev, [key]: value, page: 1 }));
  };

  const handleClear = () => {
    setSearchInput("");
    setLoading(true);
    setFilters({
      search: "",
      course_id: "",
      subject_id: "",
      chapter: "",
      page: 1,
      limit: filters.limit,
    });
  };

  const availableSubjects = filters.course_id
    ? filterOptions.subjects.filter(
        (s) => !s.courseId || s.courseId === filters.course_id
      )
    : filterOptions.subjects;

  return (
    <div className="stu-lec-page">
      <header className="stu-lec-header">
        <div className="stu-lec-title-group">
          <span className="stu-lec-header-icon" aria-hidden="true">
            <FiPlayCircle />
          </span>
          <div>
            <h1>Lecture Library</h1>
            <p>
              Watch published video lectures assigned to your enrolled courses
              and batches.
            </p>
          </div>
        </div>

        <button
          type="button"
          className="stu-lec-btn stu-lec-btn-secondary"
          onClick={() => fetchList(filters)}
          disabled={loading}
        >
          <FiRefreshCw
            className={loading ? "stu-lec-spin" : ""}
            aria-hidden="true"
          />
          Refresh
        </button>
      </header>

      <section className="stu-lec-card">
        <div className="stu-lec-card-body">
          <form className="stu-lec-filters" onSubmit={handleSearch}>
            <div className="stu-lec-field">
              <label htmlFor="stu-lec-search">Search</label>
              <div className="stu-lec-search-wrap">
                <FiSearch aria-hidden="true" />
                <input
                  id="stu-lec-search"
                  type="text"
                  className="stu-lec-input"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Title, chapter, or topic..."
                />
              </div>
            </div>

            <div className="stu-lec-field">
              <label htmlFor="stu-lec-course">Course</label>
              <select
                id="stu-lec-course"
                className="stu-lec-select"
                value={filters.course_id}
                onChange={(e) => handleCourseChange(e.target.value)}
              >
                <option value="">All Courses</option>
                {filterOptions.courses.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="stu-lec-field">
              <label htmlFor="stu-lec-subject">Subject</label>
              <select
                id="stu-lec-subject"
                className="stu-lec-select"
                value={filters.subject_id}
                onChange={(e) =>
                  handleFilterChange("subject_id", e.target.value)
                }
              >
                <option value="">All Subjects</option>
                {availableSubjects.map((subject) => (
                  <option key={subject.id} value={subject.id}>
                    {subject.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="stu-lec-field">
              <label htmlFor="stu-lec-chapter">Chapter</label>
              <select
                id="stu-lec-chapter"
                className="stu-lec-select"
                value={filters.chapter}
                onChange={(e) => handleFilterChange("chapter", e.target.value)}
              >
                <option value="">All Chapters</option>
                {filterOptions.chapters.map((chapter) => (
                  <option key={chapter} value={chapter}>
                    {chapter}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ display: "flex", gap: 8 }}>
              <button type="submit" className="stu-lec-btn stu-lec-btn-primary">
                Search
              </button>
              <button
                type="button"
                className="stu-lec-btn stu-lec-btn-secondary"
                onClick={handleClear}
              >
                Clear
              </button>
            </div>
          </form>
        </div>
      </section>

      {loading ? (
        <section className="stu-lec-card">
          <div className="stu-lec-state" role="status">
            <FiRefreshCw size={24} className="stu-lec-spin" aria-hidden="true" />
            <p>Loading your lecture library...</p>
          </div>
        </section>
      ) : error ? (
        <section className="stu-lec-card">
          <div className="stu-lec-state" role="alert">
            <h3>Unable to load lectures</h3>
            <p>{error}</p>
            <button
              type="button"
              className="stu-lec-btn stu-lec-btn-secondary"
              onClick={() => fetchList(filters)}
            >
              Retry
            </button>
          </div>
        </section>
      ) : lectures.length === 0 ? (
        <section className="stu-lec-card">
          <div className="stu-lec-state">
            <FiPlayCircle size={28} aria-hidden="true" />
            <h3>No lectures available yet</h3>
            <p>
              {filters.search ||
              filters.course_id ||
              filters.subject_id ||
              filters.chapter
                ? "Try clearing your filters to view more published lectures."
                : "Published lectures for your active courses and batches will appear here."}
            </p>
          </div>
        </section>
      ) : (
        <>
          <div className="stu-lec-grid">
            {lectures.map((lecture) => (
              <article key={lecture.id} className="stu-lec-item">
                <div className="stu-lec-item-top">
                  <div className="stu-lec-tags">
                    {lecture.course?.title && (
                      <span className="stu-lec-tag">{lecture.course.title}</span>
                    )}
                    {lecture.chapterTitle && (
                      <span className="stu-lec-tag chapter">
                        {lecture.chapterTitle}
                      </span>
                    )}
                  </div>

                  <h2>{lecture.title}</h2>

                  {lecture.subject?.name && (
                    <div className="stu-lec-meta-row">
                      <span>{lecture.subject.name}</span>
                    </div>
                  )}

                  {lecture.description && (
                    <p className="stu-lec-desc">{lecture.description}</p>
                  )}
                </div>

                <div>
                  <div
                    className="stu-lec-meta-row"
                    style={{ marginBottom: 12 }}
                  >
                    <span>
                      <FiClock aria-hidden="true" />
                      {formatDuration(lecture.durationSeconds)}
                    </span>
                    <span>
                      <FiCalendar aria-hidden="true" />
                      {formatLectureDate(lecture.publishedAt)}
                    </span>
                  </div>

                  {lecture.progress && (
                    <div className="stu-lec-card-progress">
                      <div className="stu-lec-card-progress-meta">
                        <span>
                          {lecture.progress.isCompleted
                            ? "Completed"
                            : "In Progress"}
                        </span>
                        <span>
                          {Math.round(Number(lecture.progress.completionPercent || 0))}%
                        </span>
                      </div>
                      <div className="stu-lec-progress-track">
                        <div
                          className={`stu-lec-progress-fill${
                            lecture.progress.isCompleted ? " completed" : ""
                          }`}
                          style={{
                            width: `${Math.min(
                              Math.max(Number(lecture.progress.completionPercent || 0), 0),
                              100
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  <Link
                    to={`/student/lectures/${lecture.id}`}
                    className="stu-lec-btn stu-lec-btn-primary"
                    style={{ width: "100%" }}
                  >
                    <FiPlayCircle aria-hidden="true" />
                    {lecture.progress?.isCompleted
                      ? "Rewatch Lecture"
                      : lecture.progress?.lastPositionSeconds >= 5
                        ? "Resume Lecture"
                        : "Watch Lecture"}
                  </Link>
                </div>
              </article>
            ))}
          </div>

          <div className="stu-lec-pagination">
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
          </div>
        </>
      )}
    </div>
  );
}
