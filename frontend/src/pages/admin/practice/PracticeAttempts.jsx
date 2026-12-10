import { useCallback, useEffect, useState } from "react";
import {
  FiActivity,
  FiArrowLeft,
  FiCheckCircle,
  FiClock,
  FiEye,
  FiInbox,
  FiMinusCircle,
  FiRefreshCw,
  FiSearch,
  FiXCircle,
} from "react-icons/fi";

import {
  getPracticeAttempts,
  getPracticeAttempt,
} from "../../../services/practiceService";

import Pagination from "../../../components/common/Pagination";
import notification, { getApiErrorMessage } from "../../../utils/notification";

import "../../../styles/PracticeAttempts.css";

/* ------------------------------------------------------------------ */
/* Constants & helpers                                                 */
/* ------------------------------------------------------------------ */

const DEFAULT_LIMIT = 10;

const EMPTY_FILTERS = {
  test_id: "",
  course_id: "",
  subject_id: "",
  student_id: "",
  status: "",
};

const EMPTY_STATS = { total: 0, inProgress: 0, submitted: 0, timedOut: 0 };

const REVIEW_TABS = [
  { label: "All", value: "all" },
  { label: "Wrong", value: "incorrect" },
  { label: "Skipped", value: "unanswered" },
  { label: "Correct", value: "correct" },
];

const unwrap = (response) => response?.data ?? response;

const getStudentName = (student) => {
  if (!student) return "Unknown Student";
  const name = [student.firstName, student.surname].filter(Boolean).join(" ").trim();
  return name || student.name || "Unknown Student";
};

const getInitials = (student) =>
  getStudentName(student)
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("") || "?";

const formatDateTime = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const formatMarks = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? Number(n.toFixed(2)).toString() : "0";
};

const formatDuration = (seconds) => {
  const total = Math.max(Number(seconds) || 0, 0);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m ? `${m}m ${s}s` : `${s}s`;
};

const getTone = (percentage) => {
  const p = Number(percentage) || 0;
  if (p >= 70) return "green";
  if (p >= 40) return "amber";
  return "red";
};

const getOptionText = (question, option) =>
  question?.[`option${option}`] || option;

const getAnswerState = (q) => {
  if (!q.selectedAnswer) return "unanswered";
  return q.selectedAnswer === q.correctAnswer ? "correct" : "incorrect";
};

/* ------------------------------------------------------------------ */
/* Skeleton loaders                                                    */
/* ------------------------------------------------------------------ */

function Sk({ w = "100%", h = 12, r = 6, style }) {
  return (
    <span
      className="pa-sk"
      style={{ width: w, height: h, borderRadius: r, ...style }}
    />
  );
}

function TableSkeleton({ rows = DEFAULT_LIMIT }) {
  return Array.from({ length: rows }).map((_, i) => (
    <tr key={i} className="pa-sk-row">
      <td>
        <div className="pa-student">
          <Sk w={38} h={38} r="50%" />
          <div className="pa-sk-stack">
            <Sk w={120} h={12} />
            <Sk w={80} h={10} />
          </div>
        </div>
      </td>

      <td>
        <div className="pa-sk-stack">
          <Sk w={140} h={12} />
          <Sk w={100} h={10} />
        </div>
      </td>

      <td>
        <Sk w={110} h={12} />
      </td>

      <td>
        <Sk w={80} h={24} r={99} />
      </td>

      <td>
        <div className="pa-sk-stack">
          <Sk w={110} h={12} />
          <Sk w={140} h={7} r={99} />
          <Sk w={90} h={10} />
        </div>
      </td>

      <td>
        <Sk w={70} h={32} r={8} />
      </td>
    </tr>
  ));
}

function DetailSkeleton() {
  return (
    <section className="pa-detail">
      {/* header */}
      <div className="pa-sk-header">
        <div className="pa-sk-stack">
          <Sk w={220} h={22} />
          <Sk w={340} h={12} />
        </div>
        <Sk w={150} h={38} r={8} />
      </div>

      {/* score hero */}
      <section className="common-card">
        <div className="cardbody">
          <div className="pa-score-hero">
            <Sk w={130} h={130} r="50%" style={{ flex: "none" }} />

            <div className="pa-score-info pa-sk-stack">
              <Sk w={180} h={22} />
              <Sk h={12} r={99} />
              <Sk w={260} h={12} />
              <Sk w={300} h={12} />
            </div>
          </div>
        </div>
      </section>

      {/* review heading */}
      <div className="pa-review-head">
        <Sk w={200} h={20} />
        <Sk w={260} h={36} r={8} />
      </div>

      {/* question cards */}
      <div className="pa-questions">
        {[1, 2, 3].map((n) => (
          <article className="pa-question" key={n}>
            <div className="pa-sk-header">
              <Sk w={110} h={16} />
              <Sk w={90} h={14} />
            </div>

            <Sk w="70%" h={16} style={{ margin: "14px 0" }} />

            <div className="pa-options">
              {[1, 2, 3, 4].map((o) => (
                <Sk key={o} h={46} r={5} />
              ))}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Small components                                                    */
/* ------------------------------------------------------------------ */

function StatusBadge({ status }) {
  const tone =
    status === "Submitted" ? "green" : status === "Timed Out" ? "red" : "amber";
  return <span className={`pa-badge ${tone}`}>{status}</span>;
}

function ScoreCell({ attempt }) {
  const done = ["Submitted", "Timed Out"].includes(attempt.status);
  if (!done) return <span className="pa-muted">Not submitted</span>;

  const pct = Number(attempt.percentage) || 0;

  return (
    <div className="pa-score">
      <div className="pa-score-top">
        <strong>
          {formatMarks(attempt.marksObtained)} / {formatMarks(attempt.totalMarks)}
        </strong>
        <span>{formatMarks(pct)}%</span>
      </div>

      <div className="pa-bar">
        <i className={getTone(pct)} style={{ width: `${Math.min(pct, 100)}%` }} />
      </div>

      <div className="pa-mini-counts">
        <span className="green">✓ {attempt.correctCount ?? 0}</span>
        <span className="red">✗ {attempt.incorrectCount ?? 0}</span>
        <span className="grey">– {attempt.unansweredCount ?? 0}</span>
      </div>
    </div>
  );
}

function QuestionCard({ question, index, marksPerQuestion }) {
  const state = getAnswerState(question);
  const awarded = state === "correct" ? marksPerQuestion : 0;

  const label = {
    correct: "Correct",
    incorrect: "Wrong",
    unanswered: "Skipped",
  }[state];

  return (
    <article className={`pa-question ${state}`}>
      <header>
        <div className="pa-q-title">
          <span className="pa-q-num">Q{index + 1}</span>
          <span className={`pa-badge ${state}`}>{label}</span>
        </div>
        <span className="pa-q-marks">
          {formatMarks(awarded)} / {formatMarks(marksPerQuestion)} marks
        </span>
      </header>

      <h4>{question.questionText}</h4>

      <div className="pa-options">
        {["A", "B", "C", "D"].map((opt) => {
          const isSelected = question.selectedAnswer === opt;
          const isCorrect = question.correctAnswer === opt;

          const cls = [
            isCorrect && "is-correct",
            isSelected && !isCorrect && "is-wrong",
            isSelected && "is-selected",
          ]
            .filter(Boolean)
            .join(" ");

          return (
            <div className={`pa-option ${cls}`} key={opt}>
              <b>{opt}</b>
              <span>{getOptionText(question, opt)}</span>

              {isSelected && (
                <em className="pa-tag">
                  {isCorrect ? "Student's answer" : "Student chose this"}
                </em>
              )}
              {isCorrect && !isSelected && (
                <em className="pa-tag ok">Correct answer</em>
              )}
              {isCorrect && <FiCheckCircle className="pa-ico ok" />}
              {isSelected && !isCorrect && <FiXCircle className="pa-ico bad" />}
            </div>
          );
        })}
      </div>

      {state === "unanswered" && (
        <p className="pa-skipped-note">
          <FiMinusCircle /> The student did not answer this question.
        </p>
      )}
    </article>
  );
}

/* ------------------------------------------------------------------ */
/* Main page                                                           */
/* ------------------------------------------------------------------ */

export default function PracticeAttempts() {
  const [attempts, setAttempts] = useState([]);
  const [filterOptions, setFilterOptions] = useState({
    tests: [],
    courses: [],
    subjects: [],
    students: [],
  });
  const [stats, setStats] = useState(EMPTY_STATS);
  const [pagination, setPagination] = useState({ total: 0, totalPages: 0 });

  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");

  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(DEFAULT_LIMIT);
  const [loading, setLoading] = useState(false);

  const [selectedAttempt, setSelectedAttempt] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [reviewFilter, setReviewFilter] = useState("all");

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  /* ---------------- Load attempts ---------------- */

  const loadAttempts = useCallback(async () => {
    setLoading(true);

    try {
      const params = { page, limit };
      if (search) params.search = search;
      Object.entries(filters).forEach(([k, v]) => v && (params[k] = v));

      const root = unwrap(await getPracticeAttempts(params));
      const data = root?.data ?? root;
      const list = (x) => (Array.isArray(x) ? x : []);

      setAttempts(list(data?.attempts));

      setPagination({
        total: Number(data?.pagination?.total) || 0,
        totalPages: Number(data?.pagination?.totalPages) || 0,
      });

      setStats({
        total: Number(data?.stats?.total) || 0,
        inProgress: Number(data?.stats?.inProgress) || 0,
        submitted: Number(data?.stats?.submitted) || 0,
        timedOut: Number(data?.stats?.timedOut) || 0,
      });

      setFilterOptions({
        tests: list(data?.filterOptions?.tests),
        courses: list(data?.filterOptions?.courses),
        subjects: list(data?.filterOptions?.subjects),
        students: list(data?.filterOptions?.students),
      });
    } catch (err) {
      notification.error(getApiErrorMessage(err));
      setAttempts([]);
      setPagination({ total: 0, totalPages: 0 });
    } finally {
      setLoading(false);
    }
  }, [page, limit, search, filters]);

  useEffect(() => {
    loadAttempts();
  }, [loadAttempts]);

  /* ---------------- Filters ---------------- */

  const updateFilter = (name, value) => {
    setFilters((cur) => ({ ...cur, [name]: value }));
    setPage(1);
  };

  const hasActiveFilters =
    Object.values(filters).some(Boolean) || Boolean(searchInput.trim());

  /* ---------------- View attempt ---------------- */

  const handleViewAttempt = async (attempt) => {
    setSelectedAttempt(null);
    setReviewFilter("all");

    if (attempt.status === "In Progress") {
      setSelectedAttempt({ ...attempt, _reviewUnavailable: true });
      return;
    }

    setDetailLoading(true);

    try {
      const root = unwrap(await getPracticeAttempt(attempt._id));
      const data = root?.data ?? root;

      if (!data || !Array.isArray(data.questions)) {
        throw new Error("Attempt review data is incomplete. Please refresh and try again.");
      }

      setSelectedAttempt(data);
    } catch (err) {
      notification.error(getApiErrorMessage(err));
    } finally {
      setDetailLoading(false);
    }
  };

  /* ---------------- Detail data ---------------- */

  const a = selectedAttempt;
  const questions = a?.questions || [];
  const correct = Number(a?.correctCount || 0);
  const incorrect = Number(a?.incorrectCount || 0);
  const unanswered = Number(a?.unansweredCount || 0);
  const totalQ = Math.max(correct + incorrect + unanswered, 1);
  const pct = Number(a?.percentage) || 0;

  const visibleQuestions = questions
    .map((q, i) => ({ q, i }))
    .filter(({ q }) => reviewFilter === "all" || getAnswerState(q) === reviewFilter);

  const inListView = !selectedAttempt && !detailLoading;

  /* ---------------- UI ---------------- */

  return (
    <main className="practice-attempts-page">
      {inListView && (
        <header className="page-header">
          <div>
            <h1>Attempts &amp; Results</h1>
            <p>Monitor student practice attempts, scores and question-wise answers.</p>
          </div>

          <div className="practice-attempts-header-actions">
            <button
              type="button"
              className="themebtn themebtnline"
              onClick={loadAttempts}
              disabled={loading}
            >
              <FiRefreshCw />
              Refresh
            </button>
          </div>
        </header>
      )}

      {inListView && (
        <section className="db-kpis">
          <article className="dashboard-stat-card card-warning">
            <div className="stat-card-top">
              <div className="stat-icon stat-icon-warning">
                <FiActivity />
              </div>
            </div>
            <div className="stat-card-body">
              <span className="stat-card-title">Total Attempts</span>
              <strong className="stat-card-value">{stats.total}</strong>
            </div>
          </article>

          <article className="dashboard-stat-card card-purple">
            <div className="stat-card-top">
              <div className="stat-icon stat-icon-purple">
                <FiClock />
              </div>
            </div>
            <div className="stat-card-body">
              <span className="stat-card-title">In Progress</span>
              <strong className="stat-card-value">{stats.inProgress}</strong>
            </div>
          </article>

          <article className="dashboard-stat-card card-success">
            <div className="stat-card-top">
              <div className="stat-icon stat-icon-success">
                <FiCheckCircle />
              </div>
            </div>
            <div className="stat-card-body">
              <span className="stat-card-title">Submitted</span>
              <strong className="stat-card-value">{stats.submitted}</strong>
            </div>
          </article>

          <article className="dashboard-stat-card card-danger">
            <div className="stat-card-top">
              <div className="stat-icon stat-icon-danger">
                <FiCheckCircle />
              </div>
            </div>
            <div className="stat-card-body">
              <span className="stat-card-title">Timed Out</span>
              <strong className="stat-card-value">{stats.timedOut}</strong>
            </div>
          </article>
        </section>
      )}

      {inListView && (
        <div className="common-card-filters">
          <div className="input-search">
            <FiSearch />
            <input
              type="search"
              value={searchInput}
              maxLength={100}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by student, roll number or test…"
              aria-label="Search attempts"
            />
          </div>

          <div className="input-search">
            <select
              value={filters.course_id}
              onChange={(e) => updateFilter("course_id", e.target.value)}
              aria-label="Filter by course"
            >
              <option value="">All Courses</option>
              {filterOptions.courses.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.courseTitle || "Unknown Course"}
                </option>
              ))}
            </select>
          </div>

          <div className="input-search">
            <select
              value={filters.subject_id}
              onChange={(e) => updateFilter("subject_id", e.target.value)}
              aria-label="Filter by subject"
            >
              <option value="">All Subjects</option>
              {filterOptions.subjects.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.subjectName || "Unknown Subject"}
                </option>
              ))}
            </select>
          </div>

          <div className="input-search">
            <select
              value={filters.status}
              onChange={(e) => updateFilter("status", e.target.value)}
              aria-label="Filter by attempt status"
            >
              <option value="">All Statuses</option>
              <option value="In Progress">In Progress</option>
              <option value="Submitted">Submitted</option>
              <option value="Timed Out">Timed Out</option>
            </select>
          </div>
        </div>
      )}

      <div className="pa-body">
        {/* ============ LIST VIEW ============ */}
        {inListView && (
          <section className="pa-card common-card">
            <div className="common-table-wrapper">
              <table className="common-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Test</th>
                    <th>Date</th>
                    <th>Status</th>
                    <th>Score</th>
                    <th />
                  </tr>
                </thead>

                <tbody>
                  {loading ? (
                    <TableSkeleton rows={limit} />
                  ) : attempts.length === 0 ? (
                    <tr>
                      <td colSpan="6">
                        <div className="pa-empty-state">
                          <FiInbox />
                          <p>
                            {hasActiveFilters
                              ? "No attempts match your search or filters."
                              : "No practice attempts yet."}
                          </p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    attempts.map((attempt) => {
                      const student = attempt.student_id;

                      return (
                        <tr key={attempt._id}>
                          <td>
                            <div className="pa-student">
                              <span className="pa-avatar">{getInitials(student)}</span>
                              <div>
                                <strong className="tabletitle">
                                  {getStudentName(student)}
                                </strong>
                                <small>Roll No: {student?.rollNo || "—"}</small>
                              </div>
                            </div>
                          </td>

                          <td>
                            <strong className="tabletitle">
                              {attempt.practiceTest_id?.title || "—"}
                            </strong>
                            <small>
                              {attempt.course_id?.courseTitle || "—"} ·{" "}
                              {attempt.subject_id?.subjectName || "—"}
                            </small>
                          </td>

                          <td className="pa-date">
                            {formatDateTime(attempt.startedAt || attempt.createdAt)}
                          </td>

                          <td>
                            <StatusBadge status={attempt.status} />
                          </td>

                          <td>
                            <ScoreCell attempt={attempt} />
                          </td>

                          <td>
                            <button
                              type="button"
                              className="tablebtn pending"
                              onClick={() => handleViewAttempt(attempt)}
                              disabled={detailLoading}
                            >
                              <FiEye />
                              View
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <Pagination
              page={page}
              totalPages={Math.max(pagination.totalPages, 1)}
              total={pagination.total}
              itemCount={attempts.length}
              itemLabel="attempts"
              limit={limit}
              loading={loading}
              onPageChange={setPage}
              onLimitChange={(n) => {
                setLimit(n);
                setPage(1);
              }}
            />
          </section>
        )}

        {/* ============ DETAIL LOADING (skeleton) ============ */}
        {detailLoading && <DetailSkeleton />}

        {/* ============ DETAIL VIEW ============ */}
        {a && (
          <section className="pa-detail">
            <header className="page-header">
              <div>
                <h1>Attempts &amp; Results</h1>
                <p>Monitor student practice attempts, scores and question-wise answers.</p>
              </div>

              <div className="practice-attempts-header-actions">
                <button
                  className="themebtn themebtnline"
                  onClick={() => setSelectedAttempt(null)}
                >
                  <FiArrowLeft />
                  Back to attempts
                </button>
              </div>
            </header>

            {a._reviewUnavailable ? (
              <section className="pa-card pa-locked">
                <FiClock />
                <div>
                  <h3>Answer review isn't available yet</h3>
                  <p>
                    This attempt is still in progress. Correct answers stay hidden until
                    the student submits or the time runs out.
                  </p>
                </div>
              </section>
            ) : (
              <>
                {/* Score hero */}
                <section className="common-card">
                  <div className="cardbody">
                    <div className="pa-card pa-score-hero">
                      <div
                        className={`pa-ring ${getTone(pct)}`}
                        style={{ "--p": Math.min(pct, 100) }}
                      >
                        <div>
                          <strong>{formatMarks(pct)}%</strong>
                          <small>Score</small>
                        </div>
                      </div>

                      <div className="pa-score-info">
                        <h3>
                          {formatMarks(a.marksObtained)} / {formatMarks(a.totalMarks)} marks
                        </h3>

                        <div className="pa-stack">
                          <i className="green" style={{ width: `${(correct / totalQ) * 100}%` }} />
                          <i className="red" style={{ width: `${(incorrect / totalQ) * 100}%` }} />
                          <i className="grey" style={{ width: `${(unanswered / totalQ) * 100}%` }} />
                        </div>

                        <div className="pa-legend">
                          <span className="green">● {correct} Correct</span>
                          <span className="red">● {incorrect} Wrong</span>
                          <span className="grey">● {unanswered} Skipped</span>
                        </div>

                        <p className="pa-times">
                          <FiClock /> Time taken: <b>{formatDuration(a.timeTakenSeconds)}</b>
                          <span>·</span> Submitted: <b>{formatDateTime(a.submittedAt)}</b>
                        </p>
                      </div>
                    </div>
                  </div>
                </section>

                {/* Review */}
                <div className="pa-review-head">
                  <h3>
                    Answer Review <small>({questions.length} questions)</small>
                  </h3>

                  <div className="student-profile__tabs">
                    {REVIEW_TABS.map((tab) => (
                      <button
                        key={tab.value}
                        type="button"
                        className={reviewFilter === tab.value ? "active" : ""}
                        onClick={() => setReviewFilter(tab.value)}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {visibleQuestions.length === 0 ? (
                  <section className="pa-card pa-empty">
                    <FiInbox />
                    {questions.length === 0
                      ? "No question review data is available."
                      : "No questions in this category."}
                  </section>
                ) : (
                  <div className="pa-questions">
                    {visibleQuestions.map(({ q, i }) => (
                      <QuestionCard
                        key={`${q.question_id || i}-${i}`}
                        question={q}
                        index={i}
                        marksPerQuestion={a.marksPerQuestion}
                      />
                    ))}
                  </div>
                )}
              </>
            )}
          </section>
        )}
      </div>
    </main>
  );
}