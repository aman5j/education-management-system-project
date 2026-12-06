import React, {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  FiArrowLeft,
  FiBookOpen,
  FiCalendar,
  FiCheckCircle,
  FiClock,
  FiDownload,
  FiEdit3,
  FiFileText,
  FiInbox,
  FiLayers,
  FiRefreshCw,
  FiSearch,
  FiUsers,
  FiX,
} from "react-icons/fi";

import {
  getAssignment,
  getAssignmentSubmissions,
  getAdminSubmissionHistory,
  setStudentResubmission,
  downloadSubmissionFile,
} from "../../../services/assignmentService";

import Pagination from "../../../components/common/Pagination";
import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";

import "./AssignmentSubmissions.css";

/* ------------------------------------------------------------------ */
/* CONSTANTS                                                           */
/* ------------------------------------------------------------------ */

// "value" is what the API expects. "label" is what the admin sees.
const STATUS_FILTERS = [
  { value: "", label: "All students" },
  { value: "Pending", label: "Not submitted" },
  { value: "Submitted", label: "Submitted" },
  { value: "Late", label: "Submitted late" },
  { value: "UnderEvaluation", label: "Being checked" },
  { value: "Evaluated", label: "Graded" },
];

const STATUS_LABELS = {
  Pending: "Not submitted",
  Submitted: "Submitted",
  Late: "Submitted late",
  UnderEvaluation: "Being checked",
  Evaluated: "Graded",
};

const DEFAULT_LIMIT = 10;
const SKELETON_ROWS = 5;

/* ------------------------------------------------------------------ */
/* HELPERS                                                             */
/* ------------------------------------------------------------------ */

const getRoot = (response) =>
  response?.data?.data ?? response?.data ?? {};

const formatDate = (value) => {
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

const formatSize = (bytes = 0) => {
  const size = Number(bytes) || 0;

  if (size < 1024) return `${size} B`;

  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} KB`;
  }

  return `${(size / (1024 * 1024)).toFixed(2)} MB`;
};

const saveBlob = (blob, filename) => {
  if (!(blob instanceof Blob)) {
    throw new Error("The downloaded file is invalid.");
  }

  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement("a");

  anchor.href = url;
  anchor.download = filename || "submission-file";

  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  // Let the browser start the download before releasing the URL.
  window.setTimeout(() => {
    window.URL.revokeObjectURL(url);
  }, 1000);
};

const getStudentName = (student) => {
  if (!student) return "Unknown student";

  return (
    [student.firstName, student.surname].filter(Boolean).join(" ") ||
    "Unknown student"
  );
};

const getInitials = (student) => {
  const first = student?.firstName?.[0] || "";
  const last = student?.surname?.[0] || "";

  return (first + last).toUpperCase() || "?";
};

const getBatchName = (submission) =>
  submission?.admission_id?.batch_id?.batch_name || "—";

const getStatusLabel = (status) =>
  STATUS_LABELS[status] || status || "Not submitted";

const getFileId = (file) => file?.id || file?._id || "";

// Friendly deadline text, e.g. "3 days left" or "Deadline passed".
const getDueInfo = (dueAt) => {
  if (!dueAt) return null;

  const due = new Date(dueAt).getTime();

  if (Number.isNaN(due)) return null;

  const diff = due - Date.now();

  if (diff < 0) return { text: "Deadline passed", tone: "closed" };

  const hours = Math.floor(diff / (1000 * 60 * 60));

  if (hours < 1) return { text: "Due within the hour", tone: "soon" };
  if (hours < 24) return { text: `${hours} hours left`, tone: "soon" };

  const days = Math.floor(hours / 24);

  return {
    text: `${days} ${days === 1 ? "day" : "days"} left`,
    tone: days <= 2 ? "soon" : "open",
  };
};

/* ------------------------------------------------------------------ */
/* COMPONENT                                                           */
/* ------------------------------------------------------------------ */

export default function AssignmentSubmissions() {
  const { id } = useParams();
  const navigate = useNavigate();

  // Main data
  const [assignment, setAssignment] = useState(null);
  const [submissions, setSubmissions] = useState([]);

  // Filters and pagination
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(DEFAULT_LIMIT);

  const [pagination, setPagination] = useState({
    page: 1,
    limit: DEFAULT_LIMIT,
    total: 0,
    totalPages: 0,
  });

  // Version history
  const [historyOpen, setHistoryOpen] = useState("");
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Loading and action states
  const [assignmentLoading, setAssignmentLoading] = useState(true);
  const [loading, setLoading] = useState(true);
  const [actionId, setActionId] = useState("");

  const closeHistory = useCallback(() => {
    setHistoryOpen("");
    setHistory([]);
  }, []);

  /* ---------------- LOAD ASSIGNMENT ---------------- */

  const loadAssignment = useCallback(async () => {
    if (!id) return;

    setAssignmentLoading(true);

    try {
      const response = await getAssignment(id);
      setAssignment(getRoot(response));
    } catch (error) {
      notification.error(getApiErrorMessage(error));
      setAssignment(null);
    } finally {
      setAssignmentLoading(false);
    }
  }, [id]);

  /* ---------------- LOAD SUBMISSIONS ---------------- */

  const loadSubmissions = useCallback(async () => {
    if (!id) return;

    setLoading(true);

    try {
      const params = { page, limit };

      if (statusFilter) {
        params.status = statusFilter;
      }

      const response = await getAssignmentSubmissions(id, params);
      const root = getRoot(response);

      setSubmissions(
        Array.isArray(root.submissions) ? root.submissions : []
      );

      setPagination({
        page: Number(root.pagination?.page) || page,
        limit: Number(root.pagination?.limit) || limit,
        total: Number(root.pagination?.total) || 0,
        totalPages: Number(root.pagination?.totalPages) || 0,
      });

      // Version history belongs to the previous page, so close it.
      closeHistory();
    } catch (error) {
      notification.error(getApiErrorMessage(error));
      setSubmissions([]);
    } finally {
      setLoading(false);
    }
  }, [id, page, limit, statusFilter, closeHistory]);

  useEffect(() => {
    loadAssignment();
  }, [loadAssignment]);

  useEffect(() => {
    loadSubmissions();
  }, [loadSubmissions]);

  /* ---------------- PAGE-LEVEL COUNTS ---------------- */

  const counts = useMemo(() => {
    const result = {
      Pending: 0,
      Submitted: 0,
      Late: 0,
      UnderEvaluation: 0,
      Evaluated: 0,
    };

    submissions.forEach((item) => {
      if (Object.prototype.hasOwnProperty.call(result, item.status)) {
        result[item.status] += 1;
      }
    });

    return result;
  }, [submissions]);

  /* ---------------- CLIENT-SIDE SEARCH ----------------
     Searches only the students loaded on the current page.
     Searching all pages needs backend support.
  ------------------------------------------------------ */

  const filteredSubmissions = useMemo(() => {
    const value = search.trim().toLowerCase();

    if (!value) return submissions;

    return submissions.filter((item) => {
      const student = item.student_id || {};

      return (
        getStudentName(student).toLowerCase().includes(value) ||
        String(student.rollNo || "").toLowerCase().includes(value) ||
        String(student.email || "").toLowerCase().includes(value) ||
        getBatchName(item).toLowerCase().includes(value)
      );
    });
  }, [submissions, search]);

  /* ---------------- HANDLERS ---------------- */

  const handleRefresh = async () => {
    closeHistory();

    await Promise.all([loadAssignment(), loadSubmissions()]);
  };

  const handleStatusChange = (value) => {
    if (value === statusFilter) return;

    setStatusFilter(value);
    setPage(1);
    closeHistory();
  };

  const handleSearchChange = (value) => {
    setSearch(value);
    closeHistory();
  };

  const handlePageChange = (nextPage) => {
    setPage(Math.max(1, nextPage));
  };

  const handleLimitChange = (nextLimit) => {
    setLimit(nextLimit);
    setPage(1);
    closeHistory();
  };

  const handleHistory = async (submission) => {
    if (!submission?._id) return;

    if (historyOpen === submission._id) {
      closeHistory();
      return;
    }

    setHistoryOpen(submission._id);
    setHistory([]);
    setHistoryLoading(true);

    try {
      const response = await getAdminSubmissionHistory(
        id,
        submission._id
      );

      const root = getRoot(response);

      setHistory(Array.isArray(root) ? root : []);
    } catch (error) {
      notification.error(getApiErrorMessage(error));
      setHistoryOpen("");
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleResubmission = async (submission, enabled) => {
    if (!submission?._id) return;

    if (!assignment?.allowResubmission && enabled) {
      notification.warning(
        "Turn on resubmission in the assignment settings first."
      );
      return;
    }

    const studentName = getStudentName(submission.student_id);

    const confirmed = await notification.confirm({
      title: enabled
        ? "Let this student resubmit?"
        : "Stop this student from resubmitting?",
      text: enabled
        ? `${studentName} will be able to upload a new version of this assignment.`
        : `${studentName} will no longer be able to upload a new version.`,
      confirmText: enabled ? "Yes, allow" : "Yes, stop",
      cancelText: "Cancel",
      icon: "question",
      confirmButtonColor: enabled ? "#2563eb" : "#d97706",
    });

    if (!confirmed) return;

    setActionId(submission._id);

    try {
      await setStudentResubmission(id, submission._id, enabled);

      notification.success(
        enabled
          ? "Resubmission allowed for this student."
          : "Resubmission stopped for this student."
      );

      await loadSubmissions();
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setActionId("");
    }
  };

  const handleDownload = async (submissionId, file) => {
    const fileId = getFileId(file);

    if (!submissionId || !fileId) {
      notification.error(
        "Unable to download file. Submission or file ID is missing."
      );
      return;
    }

    setActionId(fileId);

    try {
      const response = await downloadSubmissionFile(
        submissionId,
        fileId
      );

      saveBlob(response.data, file.originalName || "submission-file");

      notification.success("Download started.");
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setActionId("");
    }
  };

  // Existing evaluation route is preserved.
  const handleEvaluate = (submission) => {
    if (!submission?._id) return;

    navigate(
      `/admin/assignments/${id}/submissions/${submission._id}/evaluate`
    );
  };

  /* ---------------- LOADING / NOT FOUND ---------------- */

  if (assignmentLoading && !assignment) {
    return (
      <div className="assignment-submissions-page">
        <div className="as-page-loading" role="status">
          <span className="as-loader" />
          Loading assignment details...
        </div>
      </div>
    );
  }

  if (!assignment) {
    return (
      <div className="assignment-submissions-page">
        <div class="page-header"><div><h1>Assignment Submissions</h1></div>
         <button
              type="button"
              className="themebtn"
              onClick={() => navigate("/admin/assignments")}
            >
              <FiArrowLeft />
              Back to assignments
            </button>
        </div>

        <div className="as-alert as-alert-error" role="alert">
          We couldn't find this assignment, or you don't have permission
          to view it. Go back to the assignment list and try again.
        </div>
      </div>
    );
  }

  /* ---------------- SUMMARY VALUES ---------------- */

  const totalEligible = pagination.total || 0;

  const submittedCount = submissions.filter(
    (item) => Number(item.submissionCount || 0) > 0
  ).length;

  const dueInfo = getDueInfo(assignment.dueAt);
  const isFiltering = Boolean(search.trim()) || Boolean(statusFilter);

  /* ---------------- RENDER ---------------- */

  return (
    <div className="assignment-submissions-page">
      {/* HEADER */}

      <div className="as-header">
      </div>

       <div class="page-header"><div><h1>Assignment Submissions</h1> 
       <p>See who has submitted, review their work and grade it.</p>
       </div>

          <div className="admission-report-actions">
             <button
              type="button"
              className="themebtn"
              onClick={() => navigate("/admin/assignments")}
            >
              <FiArrowLeft />
              Back to assignments
            </button>

             <button
          type="button"
          className="themebtn themebtnline"
          onClick={handleRefresh}
          disabled={loading || assignmentLoading}
        >
          <FiRefreshCw className={loading ? "as-spin" : ""} />
          {loading ? "Refreshing..." : "Refresh list"}
        </button>
          </div>

        </div>


      {/* ASSIGNMENT DETAILS */}

      <section className="as-assignment-card common-card">
        <div className="as-assignment-main">
         

          <div className="as-assignment-text">
            <div className="as-assignment-tags">
              <span className="as-assignment-status">
                {assignment.status || "—"}
              </span>

              {dueInfo && (
                <span className={`as-due as-due-${dueInfo.tone}`}>
                  <FiClock />
                  {dueInfo.text}
                </span>
              )}
            </div>

            <h2>{assignment.title || "Untitled assignment"}</h2>

            <p>
              {assignment.description ||
                "No description was added for this assignment."}
            </p>
          </div>
        </div>

        <dl className="as-assignment-meta">
          <div>
            <dt>
              <FiBookOpen /> Course
            </dt>
            <dd>{assignment.course?.title || "—"}</dd>
          </div>

          <div>
            <dt>
              <FiFileText /> Subject
            </dt>
            <dd>{assignment.subject?.name || "General assignment"}</dd>
          </div>

          <div>
            <dt>
              <FiUsers /> Given to
            </dt>
            <dd>
              {assignment.batches?.length
                ? assignment.batches
                    .map((batch) => batch.name)
                    .filter(Boolean)
                    .join(", ")
                : "All eligible batches"}
            </dd>
          </div>

          <div>
            <dt>
              <FiCalendar /> Due date
            </dt>
            <dd>{formatDate(assignment.dueAt)}</dd>
          </div>

          <div>
            <dt>
              <FiCheckCircle /> Total marks
            </dt>
            <dd>{assignment.total_marks ?? "—"}</dd>
          </div>
        </dl>
      </section>

      {/* SUMMARY */}

      <section className="as-stats" aria-label="Submission summary">
        <div className="as-stat-card as-stat-total">
          <span>Students in this assignment</span>
          <strong>{totalEligible}</strong>
        </div>

        <div className="as-stat-card as-stat-submitted">
          <span>Submitted (this page)</span>
          <strong>{submittedCount}</strong>
        </div>

        <div className="as-stat-card as-stat-pending">
          <span>Not submitted (this page)</span>
          <strong>{counts.Pending}</strong>
        </div>

        <div className="as-stat-card as-stat-late">
          <span>Submitted late (this page)</span>
          <strong>{counts.Late}</strong>
        </div>
      </section>

        <div
          className="student-profile__tabs"
          role="group"
          aria-label="Filter by submission status"
        >
          {STATUS_FILTERS.map((option) => (
            <button
              key={option.value || "all"}
              type="button"
              className={
                statusFilter === option.value
                  ? "active"
                  : ""
              }
              aria-pressed={statusFilter === option.value}
              onClick={() => handleStatusChange(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>

      {/* SUBMISSIONS */}

      <section className="common-card">
        <div className="panel-header">
          <div>
            <h3>Students</h3>
            <p>Every student is listed, even if they haven't submitted yet.</p>
          </div>

           <div>
             <div className="input-search">
            <FiSearch />

            <input
              type="search"
              value={search}
              onChange={(event) => handleSearchChange(event.target.value)}
              placeholder="Search by name, roll no. or batch"
              aria-label="Search students on this page"
            />

            
          </div>
           </div>


        </div>





        {/* STATUS FILTER */}

      

        {search && (
          <p className="as-search-note">
            Showing matches from this page only. Use the page buttons below
            to search other students.
          </p>
        )}

        <div className="as-table-wrap">
          <table className="as-table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Batch</th>
                <th>Submitted on</th>
                <th>Versions</th>
                <th>Status</th>
                <th>Allow resubmit</th>
                <th>Actions</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                Array.from({ length: SKELETON_ROWS }).map((_, index) => (
                  <tr key={`skeleton-${index}`} aria-hidden="true">
                    {Array.from({ length: 7 }).map((__, cell) => (
                      <td key={cell}>
                        <span className="as-skeleton" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : filteredSubmissions.length === 0 ? (
                <tr>
                  <td colSpan="7">
                    <div className="as-empty">
                      <FiInbox />

                      <strong>
                        {search
                          ? "No students match your search"
                          : statusFilter
                          ? "No students with this status"
                          : "No students found"}
                      </strong>

                      <p>
                        {search
                          ? "Check the spelling, or try a roll number or batch name."
                          : statusFilter
                          ? "Try a different status to see other students."
                          : "Students will appear here once they are added to this assignment."}
                      </p>

                      {isFiltering && (
                        <button
                          type="button"
                          className="as-empty-action"
                          onClick={() => {
                            setSearch("");
                            handleStatusChange("");
                          }}
                        >
                          Show all students
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                filteredSubmissions.map((item) => {
                  const student = item.student_id || {};

                  const hasSubmitted =
                    Number(item.submissionCount || 0) > 0;

                  const isResubmissionEnabled = Boolean(
                    item.resubmissionEnabled
                  );

                  const latestFile = item.latestVersion_id?.files?.[0];
                  const latestFileId = getFileId(latestFile);

                  const isRowBusy = actionId === item._id;
                  const isDownloading =
                    Boolean(latestFileId) && actionId === latestFileId;

                  const isHistoryOpen = historyOpen === item._id;

                  return (
                    <Fragment key={item._id}>
                      <tr className={isHistoryOpen ? "as-row-open" : ""}>
                        {/* STUDENT */}

                        <td>
                          <div className="as-student-cell">
                            <div className="as-avatar" aria-hidden="true">
                              {getInitials(student)}
                            </div>

                            <div>
                              <strong>{getStudentName(student)}</strong>

                              <span>Roll no. {student.rollNo || "—"}</span>

                              {student.email && (
                                <small>{student.email}</small>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* BATCH */}

                        <td>{getBatchName(item)}</td>

                        {/* SUBMITTED ON */}

                        <td>
                          {hasSubmitted ? (
                            <>
                              {formatDate(item.lastSubmittedAt)}

                              {item.isLate && (
                                <span className="as-late-label">
                                  Late
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="as-muted">
                              Not submitted yet
                            </span>
                          )}
                        </td>

                        {/* VERSIONS */}

                        <td>
                          <strong>{item.submissionCount || 0}</strong>
                        </td>

                        {/* STATUS */}

                        <td>
                          <span
                            className={`as-status as-status-${String(
                              item.status || "Pending"
                            ).toLowerCase()}`}
                          >
                            {getStatusLabel(item.status)}
                          </span>
                        </td>

                        {/* ALLOW RESUBMIT */}

                        <td>
                          {hasSubmitted ? (
                            <label
                              className="as-switch"
                              title={
                                assignment.allowResubmission
                                  ? "Let this student upload a new version"
                                  : "Turn on resubmission in the assignment settings first"
                              }
                            >
                              <input
                                type="checkbox"
                                role="switch"
                                checked={isResubmissionEnabled}
                                disabled={
                                  isRowBusy ||
                                  !assignment.allowResubmission
                                }
                                onChange={(event) =>
                                  handleResubmission(
                                    item,
                                    event.target.checked
                                  )
                                }
                              />

                              <span />

                              <small>
                                {isResubmissionEnabled ? "Allowed" : "Off"}
                              </small>
                            </label>
                          ) : (
                            <span className="as-muted">—</span>
                          )}
                        </td>

                        {/* ACTIONS */}

                        <td>
                          {hasSubmitted ? (
                            <div className="as-actions">
                              <button
                                type="button"
                                className="as-btn-primary"
                                title="Open the work and give marks"
                                onClick={() => handleEvaluate(item)}
                              >
                                {item.status === "Evaluated" ? (
                                  <>
                                    <FiEdit3 />
                                    Update grade
                                  </>
                                ) : (
                                  <>
                                    <FiCheckCircle />
                                    Review &amp; grade
                                  </>
                                )}
                              </button>

                              <button
                                type="button"
                                title="See every version this student has uploaded"
                                aria-expanded={isHistoryOpen}
                                onClick={() => handleHistory(item)}
                                disabled={historyLoading && !isHistoryOpen}
                              >
                                <FiLayers />
                                {isHistoryOpen
                                  ? "Hide versions"
                                  : "All versions"}
                              </button>

                              {latestFile && (
                                <button
                                  type="button"
                                  title="Download the most recent file"
                                  onClick={() =>
                                    handleDownload(item._id, latestFile)
                                  }
                                  disabled={isDownloading}
                                >
                                  <FiDownload />
                                  {isDownloading
                                    ? "Downloading..."
                                    : "Download"}
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="as-muted">
                              Nothing to review yet
                            </span>
                          )}
                        </td>
                      </tr>

                      {/* VERSION HISTORY */}

                      {isHistoryOpen && (
                        <tr className="as-history-row">
                          <td colSpan="7">
                            <div className="as-history-panel">
                              <div className="as-history-heading">
                                <div>
                                  <h3>
                                    All versions by {getStudentName(student)}
                                  </h3>

                                  <p>
                                    {item.submissionCount || 0}{" "}
                                    {Number(item.submissionCount) === 1
                                      ? "version"
                                      : "versions"}{" "}
                                    uploaded. The newest is shown first.
                                  </p>
                                </div>

                                <button
                                  type="button"
                                  onClick={closeHistory}
                                  title="Close"
                                  aria-label="Close versions"
                                >
                                  <FiX />
                                </button>
                              </div>

                              {historyLoading ? (
                                <p className="as-muted">
                                  Loading versions...
                                </p>
                              ) : history.length === 0 ? (
                                <p className="as-muted">
                                  No earlier versions found.
                                </p>
                              ) : (
                                <div className="as-version-list">
                                  {history.map((version, index) => (
                                    <div
                                      className="as-version-card"
                                      key={version.id || version._id || index}
                                    >
                                      <div className="as-version-top">
                                        <strong>
                                          Version {version.versionNumber}
                                        </strong>

                                        {index === 0 && (
                                          <span className="as-latest-label">
                                            Latest
                                          </span>
                                        )}

                                        <span className="as-version-date">
                                          {formatDate(version.submittedAt)}
                                        </span>

                                        {version.isLate && (
                                          <span className="as-late-label">
                                            Late
                                          </span>
                                        )}
                                      </div>

                                      {version.comment && (
                                        <p className="as-version-comment">
                                          “{version.comment}”
                                        </p>
                                      )}

                                      <div className="as-version-files">
                                        {(version.files || []).map((file) => (
                                          <div key={getFileId(file)}>
                                            <FiFileText />

                                            <span>
                                              {file.originalName}
                                              <small>
                                                {formatSize(file.fileSize)}
                                              </small>
                                            </span>

                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleDownload(item._id, file)
                                              }
                                              disabled={
                                                actionId === getFileId(file)
                                              }
                                              title={`Download ${
                                                file.originalName || "file"
                                              }`}
                                              aria-label={`Download ${
                                                file.originalName || "file"
                                              }`}
                                            >
                                              <FiDownload />
                                            </button>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          page={page}
          totalPages={pagination.totalPages}
          total={pagination.total}
          itemCount={filteredSubmissions.length}
          itemLabel="students"
          limit={limit}
          loading={loading}
          onPageChange={handlePageChange}
          onLimitChange={handleLimitChange}
        />
      </section>

      {/* RESUBMISSION NOTE */}

      {!assignment.allowResubmission && (
        <div className="as-information">
          <strong>Resubmission is turned off for this assignment.</strong>{" "}
          To let individual students upload a new version, first turn on
          resubmission in the assignment settings.
        </div>
      )}
    </div>
  );
}