import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

import {
  FiAlertCircle,
  FiArrowLeft,
  FiBookOpen,
  FiCalendar,
  FiCheck,
  FiCheckCircle,
  FiClock,
  FiDownload,
  FiFileText,
  FiInfo,
  FiRefreshCw,
  FiSave,
  FiSend,
} from "react-icons/fi";

import {
  getSubmissionEvaluation,
  saveSubmissionEvaluation,
  publishSubmissionEvaluation,
  downloadSubmissionFile,
} from "../../../services/assignmentService";

import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";

import "./AssignmentEvaluation.css";

/* ------------------------------------------------------------------ */
/* CONSTANTS                                                           */
/* ------------------------------------------------------------------ */

const FEEDBACK_MAX = 10000;

// One-click phrases that get added to the feedback box.
const FEEDBACK_SUGGESTIONS = [
  "Well done, good work!",
  "Good effort. Please add more detail.",
  "Please recheck your calculations.",
  "Presentation needs improvement.",
];

const SUBMISSION_STATUS_LABELS = {
  Pending: "Not submitted",
  Submitted: "Submitted",
  Late: "Submitted late",
  UnderEvaluation: "Being checked",
  Evaluated: "Graded",
};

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
  if (!blob) {
    throw new Error("Downloaded file is empty.");
  }

  const fileBlob = blob instanceof Blob ? blob : new Blob([blob]);

  const url = window.URL.createObjectURL(fileBlob);
  const anchor = document.createElement("a");

  anchor.href = url;
  anchor.download = filename || "submission-file";

  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  // Give the browser time to start the download.
  window.setTimeout(() => {
    window.URL.revokeObjectURL(url);
  }, 1000);
};

const getInitials = (student) => {
  const first = student?.firstName?.[0] || "";
  const last = student?.surname?.[0] || "";

  return (first + last).toUpperCase() || "?";
};

// Rounds to 2 decimals so buttons like "75%" never give 18.7500001.
const roundMarks = (value) => String(Math.round(value * 100) / 100);

const toMarksString = (value) =>
  value !== undefined && value !== null ? String(value) : "";

/* ------------------------------------------------------------------ */
/* COMPONENT                                                           */
/* ------------------------------------------------------------------ */

export default function AssignmentEvaluation() {
  const { id, submissionId } = useParams();
  const navigate = useNavigate();

  const [details, setDetails] = useState(null);

  const [marks, setMarks] = useState("");
  const [feedback, setFeedback] = useState("");
  const [showErrors, setShowErrors] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [downloading, setDownloading] = useState("");

  const [loadError, setLoadError] = useState("");

  /* ---------------- LOAD DETAILS ----------------
     silent = true refreshes data without the full-page loader,
     so the screen doesn't jump after saving.
  ------------------------------------------------ */

  const loadDetails = useCallback(
    async ({ toast = false, silent = false } = {}) => {
      if (!submissionId) {
        setLoadError("Submission ID is missing.");
        setLoading(false);
        return;
      }

      if (!silent) setLoading(true);
      setLoadError("");

      try {
        const response = await getSubmissionEvaluation(submissionId);
        const root = getRoot(response);

        if (!root.assignment || !root.submission) {
          throw new Error(
            "The server returned incomplete submission details."
          );
        }

        setDetails(root);
        setMarks(toMarksString(root.evaluation?.marksObtained));
        setFeedback(root.evaluation?.feedback || "");
        setShowErrors(false);
      } catch (error) {
        const message = getApiErrorMessage(error);

        setLoadError(message);

        if (toast) {
          notification.error(message);
        }
      } finally {
        setLoading(false);
      }
    },
    [submissionId]
  );

  useEffect(() => {
    loadDetails();
  }, [loadDetails]);

  /* ---------------- DERIVED DATA ---------------- */

  const assignment = details?.assignment;
  const submission = details?.submission;
  const student = submission?.student;
  const version = submission?.latestVersion;
  const evaluation = details?.evaluation;

  const totalMarks = Number(assignment?.total_marks || 0);

  const isPublished = evaluation?.status === "Published";
  const isDraft = evaluation?.status === "Draft";
  const hasEvaluation = Boolean(evaluation);

  const studentName =
    [student?.firstName, student?.surname].filter(Boolean).join(" ") ||
    "Unknown student";

  const savedMarks = toMarksString(evaluation?.marksObtained);
  const savedFeedback = evaluation?.feedback || "";

  // True when the admin typed something that is not saved yet.
  const isDirty = useMemo(
    () => marks !== savedMarks || feedback !== savedFeedback,
    [marks, feedback, savedMarks, savedFeedback]
  );

  // Warn before closing the tab with unsaved work.
  useEffect(() => {
    if (!isDirty) return undefined;

    const warn = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", warn);

    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  // The saved evaluation belongs to an older version of the work.
  const isStaleEvaluation = Boolean(
    evaluation?.submissionVersion_id &&
      version?.id &&
      String(evaluation.submissionVersion_id) !== String(version.id)
  );

  // Publishing needs a fresh save first in these cases.
  const needsSaveBeforePublish =
    !hasEvaluation || !isDraft || isDirty || isStaleEvaluation;

  const isBusy = saving || publishing;

  /* ---------------- MARKS VALIDATION ---------------- */

  const getMarksError = (value) => {
    if (value === "") return "Enter the marks to continue.";

    const numeric = Number(value);

    if (!Number.isFinite(numeric) || numeric < 0) {
      return "Marks must be 0 or more.";
    }

    if (numeric > totalMarks) {
      return `Marks can't be more than ${totalMarks}.`;
    }

    return "";
  };

  const marksError =
    marks !== "" || showErrors ? getMarksError(marks) : "";

  const numericMarks = Number(marks);

  const percentage =
    marks !== "" && !getMarksError(marks) && totalMarks > 0
      ? Math.round((numericMarks / totalMarks) * 100)
      : null;

  const validateForm = () => {
    setShowErrors(true);

    if (getMarksError(marks)) return false;

    if (feedback.length > FEEDBACK_MAX) {
      notification.warning(
        "Feedback is too long. Please keep it under 10,000 characters."
      );
      return false;
    }

    return true;
  };

  /* ---------------- STEPS ---------------- */

  const steps = [
    { label: "Check the work", done: true },
    { label: "Enter marks", done: hasEvaluation && !isStaleEvaluation },
    { label: "Publish to student", done: isPublished && !isStaleEvaluation },
  ];

  const activeStep = steps.findIndex((step) => !step.done);

  const statusLabel = isStaleEvaluation
    ? "Needs new grading"
    : isPublished
    ? "Published"
    : isDraft
    ? "Draft (private)"
    : "Not graded yet";

  const statusTone = isStaleEvaluation
    ? "warning"
    : isPublished
    ? "published"
    : isDraft
    ? "draft"
    : "empty";

  /* ---------------- HANDLERS ---------------- */

  const handleBack = async () => {
    if (isDirty) {
      const leave = await notification.confirm({
        title: "Leave without saving?",
        text: "Your marks and feedback haven't been saved yet.",
        confirmText: "Leave page",
        cancelText: "Stay here",
        icon: "warning",
        confirmButtonColor: "#d97706",
      });

      if (!leave) return;
    }

    navigate(`/admin/assignments/${id}/submissions`);
  };

  const handleQuickMarks = (percent) => {
    setMarks(roundMarks((totalMarks * percent) / 100));
  };

  const handleAddFeedback = (phrase) => {
    setFeedback((current) => {
      const trimmed = current.trim();
      const next = trimmed ? `${trimmed} ${phrase}` : phrase;

      return next.slice(0, FEEDBACK_MAX);
    });
  };

  const handleDownload = async (file) => {
    if (!file?.id || downloading) return;

    setDownloading(file.id);

    try {
      const response = await downloadSubmissionFile(submissionId, file.id);

      saveBlob(response?.data, file.originalName);

      notification.success("Download started.");
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setDownloading("");
    }
  };

  const persistEvaluation = () =>
    saveSubmissionEvaluation(submissionId, {
      marksObtained: Number(marks),
      feedback: feedback.trim(),
    });

  // Save as a private draft. The student cannot see it yet.
  const handleSaveDraft = async () => {
    if (isBusy) return;
    if (!validateForm()) return;

    // Editing a published result makes it private again.
    if (isPublished) {
      const confirmed = await notification.confirm({
        title: "Change a published result?",
        text:
          "If you save, the result goes back to Draft and the student " +
          "can't see it until you publish it again.",
        confirmText: "Yes, save changes",
        cancelText: "Cancel",
        icon: "warning",
        confirmButtonColor: "#d97706",
      });

      if (!confirmed) return;
    }

    setSaving(true);

    try {
      const response = await persistEvaluation();

      notification.success(
        response?.data?.message || "Saved as draft. The student can't see it yet."
      );

      await loadDetails({ toast: true, silent: true });
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  // One button for the common case: save what is typed, then publish.
  const handlePublish = async () => {
    if (isBusy) return;
    if (!validateForm()) return;

    const confirmed = await notification.confirm({
      title: "Publish this result?",
      text:
        `${studentName} will see ${marks} out of ${totalMarks} marks` +
        (feedback.trim() ? " and your feedback." : "."),
      confirmText: "Yes, publish",
      cancelText: "Go back",
      icon: "question",
      confirmButtonColor: "#2563eb",
    });

    if (!confirmed) return;

    setPublishing(true);

    try {
      if (needsSaveBeforePublish) {
        await persistEvaluation();
      }

      const response = await publishSubmissionEvaluation(submissionId);

      notification.success(
        response?.data?.message || "Result published. The student can now see it."
      );

      await loadDetails({ toast: true, silent: true });
    } catch (error) {
      notification.error(getApiErrorMessage(error));

      // Keep the page in sync in case the save worked but publishing didn't.
      await loadDetails({ silent: true });
    } finally {
      setPublishing(false);
    }
  };

  /* ---------------- LOADING / ERROR ---------------- */

  if (loading) {
    return (
      <div className="ae-page">
        <div className="ae-loading" role="status">
          <span className="ae-loader" />
          Loading student's work...
        </div>
      </div>
    );
  }

  if (!details || !assignment || !submission) {
    return (
      <div className="ae-page">
        <div className="ae-alert ae-error" role="alert">
          <FiAlertCircle />
          <div>
            <strong>We couldn't open this submission.</strong>
            <p>{loadError || "Please try again in a moment."}</p>
          </div>
        </div>

        <div className="ae-error-actions">
          <button
            type="button"
            className="ae-secondary-button"
            onClick={() => navigate(`/admin/assignments/${id}/submissions`)}
          >
            <FiArrowLeft />
            Back to submissions
          </button>

          <button
            type="button"
            className="ae-primary-button"
            onClick={() => loadDetails({ toast: true })}
          >
            <FiRefreshCw />
            Try again
          </button>
        </div>
      </div>
    );
  }

  /* ---------------- PRIMARY BUTTON TEXT ---------------- */

  const publishLabel = publishing
    ? needsSaveBeforePublish
      ? "Saving & publishing..."
      : "Publishing..."
    : isPublished && !needsSaveBeforePublish
    ? "Published"
    : needsSaveBeforePublish
    ? "Save & publish"
    : "Publish to student";

  /* ---------------- RENDER ---------------- */

  return (
    <div className="ae-page">
     
        <div class="page-header"><div>
          <h1>Review &amp; Grade</h1>
          <p>Read the student's work, enter marks, then publish the result.</p>
        </div>

     <div>
        <span className={`ae-status ae-status-${statusTone}`}>
          {statusLabel}
        </span>
         <button
            type="button"
            className="themebtn"
            onClick={handleBack}
          >
            <FiArrowLeft />
            Back to submissions
          </button>
         

        </div>
        
     </div>


      {/* PROGRESS STEPS */}

      <ol className="ae-steps" aria-label="Grading progress">
        {steps.map((step, index) => {
          const state = step.done
            ? "done"
            : index === activeStep
            ? "active"
            : "todo";

          return (
            <li
              key={step.label}
              className={`ae-step ae-step-${state}`}
              aria-current={state === "active" ? "step" : undefined}
            >
              <span className="ae-step-dot">
                {step.done ? <FiCheck /> : index + 1}
              </span>
              {step.label}
            </li>
          );
        })}
      </ol>

      <div className="ae-layout">
        {/* ============ LEFT: STUDENT'S WORK ============ */}

        <div className="ae-column">
          {/* SUBMITTED WORK */}

          <section className="ae-card common-card">
            <div className="panel-header">
              <div>
                <h3>Student's work</h3>
                <p>
                  Version {version?.versionNumber || 1} · Submitted{" "}
                  {formatDate(version?.submittedAt)}
                </p>
              </div>
            </div>

            <div className="cardbody">

            {Number(submission.submissionCount) > 1 && (
              <div className="ae-note ae-note-info">
                <FiInfo />
                <span>
                  This student submitted {submission.submissionCount} times.
                  You are looking at the latest version.
                </span>
              </div>
            )}

            {version?.isLate && (
              <div className="ae-note ae-note-warning">
                <FiClock />
                <span>
                  This work was submitted after the due date.
                </span>
              </div>
            )}

            {version?.comment && (
              <div className="ae-comment">
                <span>Message from the student</span>
                <p>{version.comment}</p>
              </div>
            )}

            <div className="ae-file-list">
              {(version?.files || []).length === 0 ? (
                <p className="ae-muted">
                  The student didn't attach any files.
                </p>
              ) : (
                version.files.map((file) => (
                  <div className="ae-file-row" key={file.id}>
                    <div className="ae-file-info">
                      <FiFileText />

                      <div>
                        <strong>{file.originalName}</strong>
                        <span>{formatSize(file.fileSize)}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="ae-download-button"
                      onClick={() => handleDownload(file)}
                      disabled={Boolean(downloading)}
                      title={`Download ${file.originalName || "file"}`}
                    >
                      <FiDownload />
                      {downloading === file.id
                        ? "Downloading..."
                        : "Download"}
                    </button>
                  </div>
                ))
              )}
            </div>
            </div>
          </section>

          {/* STUDENT */}

          <section className="ae-card common-card">
           <div className="panel-header">
             <div className="ae-student">
              <div className="ae-avatar" aria-hidden="true">
                {getInitials(student)}
              </div>

              <div className="ae-student-text">
                <h2>{studentName}</h2>
                <p>Roll no. {student?.rollNo || "—"}</p>
              </div>
            </div>
           </div>

           <div className="cardbody">
             <dl className="ae-details">
              <div>
                <dt>Email</dt>
                <dd>{student?.email || "—"}</dd>
              </div>

              <div>
                <dt>Mobile</dt>
                <dd>{student?.mobile || "—"}</dd>
              </div>
            </dl>
           </div>
          </section>

          {/* ASSIGNMENT */}

          <section className="ae-card common-card">
            <div className="panel-header">
             
              <div>
                <h3>{assignment.title || "Assignment"}</h3>
                <p>
                  {assignment.course || "Course"} ·{" "}
                  {assignment.subject || "General assignment"}
                </p>
              </div>
            </div>

            <div className="cardbody">
              <dl className="ae-details">
              <div>
                <dt>Total marks</dt>
                <dd>{totalMarks}</dd>
              </div>

              <div>
                <dt>Due date</dt>
                <dd>{formatDate(assignment.dueAt)}</dd>
              </div>

              <div>
                <dt>Submission status</dt>
                <dd>
                  {SUBMISSION_STATUS_LABELS[submission.status] ||
                    submission.status ||
                    "—"}
                </dd>
              </div>
            </dl>
            </div>
          </section>
        </div>

        {/* ============ RIGHT: GRADING PANEL ============ */}

        <aside className="ae-column">
          <section className="ae-card common-card  ae-grading">
            <div className="panel-header">
            

              <div>
                <h3>Marks &amp; feedback</h3>
                <p>
                  Save a draft to keep it private, or publish it for the
                  student.
                </p>
              </div>
            </div>

            {/* NOTICES */}

           <div className="cardbody">
             {isPublished && !isStaleEvaluation && !isDirty && (
              <div className="ae-note ae-note-success">
                <FiCheckCircle />
                <span>
                  The student can see this result. If you change it, it goes
                  back to Draft until you publish again.
                </span>
              </div>
            )}

            {isStaleEvaluation && (
              <div className="ae-note ae-note-warning">
                <FiAlertCircle />
                <span>
                  The student uploaded a newer version after this was
                  graded. Check the latest work, then save new marks.
                </span>
              </div>
            )}

            {isDirty && (
              <div className="ae-note ae-note-info">
                <FiInfo />
                <span>You have changes that are not saved yet.</span>
              </div>
            )}

            {/* MARKS */}

            <div className="ae-field">
              <label htmlFor="ae-marks">
                Marks <span aria-hidden="true">*</span>
              </label>

              <div
                className={
                  marksError
                    ? "ae-marks-input ae-has-error"
                    : "ae-marks-input"
                }
              >
                <input
                  id="ae-marks"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max={totalMarks}
                  step="0.01"
                  value={marks}
                  onChange={(event) => setMarks(event.target.value)}
                  placeholder="0"
                  disabled={isBusy}
                  aria-invalid={Boolean(marksError)}
                  aria-describedby="ae-marks-help"
                />

                <span>out of {totalMarks}</span>
              </div>

              {percentage !== null && (
                <div className="ae-progress" aria-hidden="true">
                  <div
                    className="ae-progress-bar"
                    style={{ width: `${Math.min(percentage, 100)}%` }}
                  />
                </div>
              )}

              <small
                id="ae-marks-help"
                className={marksError ? "ae-error-text" : ""}
                role={marksError ? "alert" : undefined}
              >
                {marksError ||
                  (percentage !== null
                    ? `${percentage}% of total marks`
                    : `Enter a number from 0 to ${totalMarks}.`)}
              </small>

              <div className="ae-quick" role="group" aria-label="Quick marks">
                <span>Quick fill:</span>

                {[
                  { label: "0", percent: 0 },
                  { label: "50%", percent: 50 },
                  { label: "75%", percent: 75 },
                  { label: "Full marks", percent: 100 },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => handleQuickMarks(item.percent)}
                    disabled={isBusy || totalMarks <= 0}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* FEEDBACK */}

            <div className="ae-field">
              <label htmlFor="ae-feedback">
                Feedback for the student{" "}
                

                <small className="ae-counter">
                {feedback.length.toLocaleString("en-IN")} /{" "}
                {FEEDBACK_MAX.toLocaleString("en-IN")} characters
              </small>
              </label>
               

              <textarea
                id="ae-feedback"
                rows="6"
                maxLength={FEEDBACK_MAX}
                value={feedback}
                onChange={(event) => setFeedback(event.target.value)}
                placeholder="What went well? What can they improve?"
                disabled={isBusy}
              />

              <div className="ae-quick" role="group" aria-label="Quick feedback">
                <span>Add:</span>

                {FEEDBACK_SUGGESTIONS.map((phrase) => (
                  <button
                    key={phrase}
                    type="button"
                    onClick={() => handleAddFeedback(phrase)}
                    disabled={isBusy}
                  >
                    {phrase}
                  </button>
                ))}
              </div>

             
            </div>

            {/* ACTIONS */}

  {/* <p className="ae-action-help">
              <strong>Save as draft</strong> keeps it private.{" "}
              <strong>
                {needsSaveBeforePublish ? "Save & publish" : "Publish"}
              </strong>{" "}
              shows it to the student right away.
            </p> */}

            {evaluation?.publishedAt && isPublished && (
              <div className="ae-published-date">
                <FiCalendar />
                Published on {formatDate(evaluation.publishedAt)}
              </div>
            )}

            <div className="ae-actions">
              <button
                type="button"
                className="themebtn themebtnline"
                onClick={handleSaveDraft}
                disabled={isBusy || (!isDirty && hasEvaluation)}
                title="Keep the marks private. The student can't see them yet."
              >
                <FiSave />
                {saving ? "Saving..." : "Save as draft"}
              </button>

              <button
                type="button"
                className="themebtn"
                onClick={handlePublish}
                disabled={
                  isBusy || (isPublished && !needsSaveBeforePublish)
                }
                title="Show the marks and feedback to the student"
              >
                <FiSend />
                {publishLabel}
              </button>
            </div>

          
           </div>
          </section>
        </aside>
      </div>
    </div>
  );
}