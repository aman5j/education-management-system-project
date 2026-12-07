import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  FiAlertCircle,
  FiArrowLeft,
  FiAward,
  FiCalendar,
  FiCheck,
  FiCheckCircle,
  FiChevronDown,
  FiClock,
  FiDownload,
  FiFileText,
  FiInfo,
  FiRefreshCw,
  FiUploadCloud,
  FiX,
} from "react-icons/fi";

import studentAssignmentService from "../../services/studentAssignmentService";
import notification, {
  getApiErrorMessage,
} from "../../utils/notification";

import "./StudentAssignmentDetails.css";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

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

const formatSize = (bytes) => {
  const size = Number(bytes || 0);

  if (!size) return "Size unavailable";

  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} KB`;
  }

  return `${(size / (1024 * 1024)).toFixed(2)} MB`;
};

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

const getTimeLeft = (dueAt) => {
  if (!dueAt) return null;

  const due = new Date(dueAt);
  if (Number.isNaN(due.getTime())) return null;

  const diff = due.getTime() - Date.now();
  const minutes = Math.floor(Math.abs(diff) / 60000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  let text;
  if (days >= 1) text = plural(days, "day");
  else if (hours >= 1) text = plural(hours, "hour");
  else text = plural(Math.max(minutes, 1), "minute");

  return {
    text,
    overdue: diff < 0,
    urgent: diff >= 0 && diff < 24 * 60 * 60 * 1000,
  };
};

const MAX_FILES = 10;
const MAX_FILE_SIZE = 20 * 1024 * 1024;

const ALLOWED_EXTENSIONS = [
  ".pdf",
  ".doc",
  ".docx",
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".zip",
];

const getFileExtension = (name) => {
  const index = name.lastIndexOf(".");
  return index >= 0 ? name.slice(index).toLowerCase() : "";
};

const fileKey = (file) => `${file.name}-${file.size}-${file.lastModified}`;

const saveBlob = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");

  anchor.href = url;
  anchor.download = filename || "assignment-file";

  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function StudentAssignmentDetails() {
  const { id } = useParams();
  const navigate = useNavigate();

  const submitRef = useRef(null);
  const resultRef = useRef(null);

  const [assignment, setAssignment] = useState(null);
  const [submission, setSubmission] = useState(null);
  const [history, setHistory] = useState([]);
  const [evaluation, setEvaluation] = useState(null);

  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const [downloading, setDownloading] = useState("");
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  /* ---------------------------- Data loading ---------------------------- */

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);

    try {
      const response =
        await studentAssignmentService.getSubmissionHistory(id);

      const list = response?.data?.data;
      setHistory(Array.isArray(list) ? list : []);
    } catch (err) {
      notification.error(getApiErrorMessage(err));
    } finally {
      setHistoryLoading(false);
    }
  }, [id]);

  const loadAssignment = useCallback(async () => {
    setLoading(true);

    try {
      const response =
        await studentAssignmentService.getAssignment(id);

      const data = response?.data?.data;

      if (!data?.assignment) {
        throw new Error("Assignment details were not returned.");
      }

      setAssignment(data.assignment);
      setSubmission(data.submission || null);

      // Only show published evaluation results to students.
      setEvaluation(
        data.evaluation?.status === "Published"
          ? data.evaluation
          : null
      );
    } catch (err) {
      setAssignment(null);
      setSubmission(null);
      setEvaluation(null);

      notification.error(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadAssignment();
  }, [loadAssignment]);

  useEffect(() => {
    if (!loading && assignment) {
      loadHistory();
    }
  }, [loading, assignment, loadHistory]);

  /* --------------------------- Derived values --------------------------- */

  const submitted = Number(submission?.submissionCount) > 0;

  const dueDate = useMemo(
    () => new Date(assignment?.dueAt),
    [assignment?.dueAt]
  );

  const isPastDue =
    assignment &&
    !Number.isNaN(dueDate.getTime()) &&
    Date.now() > dueDate.getTime();

  const lateBlocked =
    Boolean(isPastDue) && !assignment?.allowLateSubmission;

  const canResubmit =
    submitted &&
    Boolean(assignment?.allowResubmission) &&
    Boolean(submission?.resubmissionEnabled);

  const submissionBlocked =
    lateBlocked || (submitted && !canResubmit);

  const timeLeft = getTimeLeft(assignment?.dueAt);

  const totalMarks = Number(assignment?.total_marks || 0);
  const marksObtained = Number(evaluation?.marksObtained || 0);
  const percentage =
    totalMarks > 0
      ? Math.min(100, Math.max(0, (marksObtained / totalMarks) * 100))
      : 0;

  /* ------------------------------ Actions ------------------------------- */

  const scrollTo = (ref) => {
    ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const downloadFile = async (file, type, versionId = null) => {
    const key = `${type}-${file.id}`;

    setDownloading(key);

    try {
      const response =
        type === "reference"
          ? await studentAssignmentService.downloadReferenceFile(
              id,
              file.id
            )
          : await studentAssignmentService.downloadSubmissionFile(
              id,
              versionId,
              file.id
            );

      const blob = response?.data;

      if (!(blob instanceof Blob) || blob.size === 0) {
        throw new Error("The requested file is empty or unavailable.");
      }

      saveBlob(blob, file.originalName || "assignment-file");

      notification.success("File downloaded successfully.");
    } catch (err) {
      notification.error(getApiErrorMessage(err));
    } finally {
      setDownloading("");
    }
  };

  const addFiles = (incoming) => {
    if (!incoming.length || submitting) return;

    const problems = [];
    const accepted = [];

    incoming.forEach((file) => {
      const extension = getFileExtension(file.name);

      if (!ALLOWED_EXTENSIONS.includes(extension)) {
        problems.push(`${file.name} is not an allowed file type.`);
      } else if (file.size > MAX_FILE_SIZE) {
        problems.push(`${file.name} is bigger than 20 MB.`);
      } else {
        accepted.push(file);
      }
    });

    const known = new Set(selectedFiles.map(fileKey));
    const merged = [...selectedFiles];

    accepted.forEach((file) => {
      const key = fileKey(file);

      if (!known.has(key)) {
        known.add(key);
        merged.push(file);
      }
    });

    if (merged.length > MAX_FILES) {
      problems.push(
        `You can upload up to ${MAX_FILES} files. Extra files were not added.`
      );
    }

    setSelectedFiles(merged.slice(0, MAX_FILES));

    if (problems.length) {
      notification.error(
        problems.length > 1
          ? `${problems[0]} (and ${problems.length - 1} more problem${
              problems.length > 2 ? "s" : ""
            })`
          : problems[0]
      );
    }
  };

  const handleFileInput = (event) => {
    addFiles(Array.from(event.target.files || []));
    event.target.value = "";
  };

  const handleDrop = (event) => {
    event.preventDefault();
    setDragOver(false);
    addFiles(Array.from(event.dataTransfer?.files || []));
  };

  const removeSelectedFile = (index) => {
    setSelectedFiles((current) =>
      current.filter((_, fileIndex) => fileIndex !== index)
    );
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (!selectedFiles.length) {
      notification.error("Please choose at least one file.");
      return;
    }

    if (selectedFiles.length > MAX_FILES) {
      notification.error(
        `You can upload a maximum of ${MAX_FILES} files.`
      );
      return;
    }

    if (submissionBlocked) {
      notification.error(
        lateBlocked
          ? "The deadline has passed and late submissions are not allowed."
          : "Your teacher has not allowed a new submission yet."
      );
      return;
    }

    const formData = new FormData();

    selectedFiles.forEach((file) => {
      formData.append("files", file);
    });

    formData.append("comment", comment.trim());

    setSubmitting(true);

    try {
      const response =
        await studentAssignmentService.submitAssignment(id, formData);

      notification.success(
        response?.data?.message || "Assignment submitted successfully."
      );

      setSelectedFiles([]);
      setComment("");

      await loadAssignment();
      await loadHistory();

      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      notification.error(getApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  /* ------------------------------ Loading ------------------------------- */

  if (loading) {
    return (
      <div className="sad-page common-card">
        <div className="sad-state">
          <FiRefreshCw className="sad-spin" />
          <h3>Opening your assignment</h3>
          <p>Please wait a moment.</p>
        </div>
      </div>
    );
  }

  if (!assignment) {
    return (
      <div className="sad-page">
        <button
          type="button"
          className="sad-back"
          onClick={() => navigate("/student/assignments")}
        >
          <FiArrowLeft /> Back to assignments
        </button>

        <div className="sad-state sad-state-error">
          <FiAlertCircle />
          <h3>We could not open this assignment</h3>
          <p>
            Check your internet connection and try again, or go back to the
            assignments list.
          </p>

          <button
            type="button"
            className="sad-btn sad-btn-primary"
            onClick={loadAssignment}
          >
            <FiRefreshCw /> Try again
          </button>
        </div>
      </div>
    );
  }

  /* --------------------------- Status banner ---------------------------- */

  let banner;

  if (evaluation) {
    banner = {
      tone: "success",
      icon: <FiAward />,
      title: "Your result is ready",
      text: `You scored ${marksObtained} out of ${totalMarks}.`,
      action: { label: "See my result", onClick: () => scrollTo(resultRef) },
    };
  } else if (submitted) {
    banner = {
      tone: "success",
      icon: <FiCheckCircle />,
      title: "Your work is submitted",
      text: canResubmit
        ? "Your teacher has allowed you to upload a new version, if you want to."
        : "Your teacher will check it. The result will show on this page.",
      action: canResubmit
        ? { label: "Upload new version", onClick: () => scrollTo(submitRef) }
        : null,
    };
  } else if (lateBlocked) {
    banner = {
      tone: "danger",
      icon: <FiAlertCircle />,
      title: "The deadline is over",
      text: "This assignment is no longer accepting submissions.",
      action: null,
    };
  } else if (isPastDue) {
    banner = {
      tone: "warning",
      icon: <FiAlertCircle />,
      title: "Deadline is over, but you can still submit",
      text: "Your work will be marked as late.",
      action: { label: "Upload my work", onClick: () => scrollTo(submitRef) },
    };
  } else {
    banner = {
      tone: timeLeft?.urgent ? "warning" : "info",
      icon: <FiClock />,
      title: timeLeft
        ? `${timeLeft.text} left to submit`
        : "Submit your work",
      text: `Last date: ${formatDate(assignment.dueAt)}`,
      action: { label: "Upload my work", onClick: () => scrollTo(submitRef) },
    };
  }

  /* ----------------------------- Step tracker --------------------------- */

  const steps = [
    {
      label: "Read the task",
      state: "done",
    },
    {
      label: "Upload your work",
      state: submitted ? "done" : "current",
    },
    {
      label: "See your result",
      state: evaluation ? "done" : submitted ? "current" : "upcoming",
    },
  ];

  /* ------------------------------- Render ------------------------------- */

  return (
    <div className="sad-page">
     

      {/* Title */}
     
      <div className="page-header">
        <div>
          <h1>Assignment Details</h1>
          {/* <p>
          {[assignment.course?.title, assignment.subject?.name]
            .filter(Boolean)
            .join(" • ") || "Assignment"}
        </p> */}
        </div>
         <button
        type="button"
        className="themebtn themebtnline"
        onClick={() => navigate("/student/assignments")}
      >
        <FiArrowLeft /> Back to assignments
      </button>

      </div>

      

      {/* 3 simple steps */}
      <ol className="sad-steps" aria-label="Assignment progress">
        {steps.map((step, index) => (
          <li
            key={step.label}
            className={`sad-step sad-step-${step.state}`}
            aria-current={step.state === "current" ? "step" : undefined}
          >
            <span className="sad-step-dot">
              {step.state === "done" ? <FiCheck /> : index + 1}
            </span>
            <span className="sad-step-label">{step.label}</span>
          </li>
        ))}
      </ol>




      {/* What to do now */}
      <section
        className={`sad-banner sad-banner-${banner.tone}`}
        aria-live="polite"
      >
        <span className="sad-banner-icon">{banner.icon}</span>

        <div className="sad-banner-text">
          <strong>{banner.title}</strong>
          <span>{banner.text}</span>
        </div>

        {banner.action && (
          <button
            type="button"
            className="sad-btn sad-btn-light"
            onClick={banner.action.onClick}
          >
            {banner.action.label}
          </button>
        )}
      </section>
      
      {/* ------------------------- STEP 1: READ ------------------------- */}
      <section className="sad-card common-card">
        <div className="panel-header">
          
          <h3><span className="sad-badge">1</span> Read the task</h3>
        </div>

        <div className="cardbody">
           <div className="sad-facts">
          <div className="sad-fact">
            <FiCalendar />
            <div>
              <small>Last date</small>
              <strong>{formatDate(assignment.dueAt)}</strong>
            </div>
          </div>

          <div className="sad-fact">
            <FiFileText />
            <div>
              <small>Total marks</small>
              <strong>{totalMarks}</strong>
            </div>
          </div>

          <div className="sad-fact">
            <FiClock />
            <div>
              <small>Late submission</small>
              <strong>
                {assignment.allowLateSubmission
                  ? "Allowed (marked late)"
                  : "Not allowed"}
              </strong>
            </div>
          </div>

          <div className="sad-fact">
            <FiRefreshCw />
            <div>
              <small>Submit again</small>
              <strong>
                {assignment.allowResubmission
                  ? "Only if your teacher allows"
                  : "Not allowed"}
              </strong>
            </div>
          </div>
        </div>

        <div className="sad-block">
          <h3>What you need to do</h3>

           <header className="sad-header">
        <h1>{assignment.title}</h1>
        <p>
          {[assignment.course?.title, assignment.subject?.name]
            .filter(Boolean)
            .join(" • ") || "Assignment"}
        </p>
      </header>

          <p className="sad-text">
            {assignment.description || "No description provided."}
          </p>
        </div>

        <div className="sad-block">
          <h3>Instructions</h3>
          <p className="sad-text">
            {assignment.instructions ||
              "No additional instructions provided."}
          </p>
        </div>

        {assignment.batches?.length > 0 && (
          <div className="sad-block">
            <h3>For batches</h3>
            <div className="sad-chips">
              {assignment.batches.map((batch) => (
                <span key={batch.id}>{batch.name}</span>
              ))}
            </div>
          </div>
        )}

        <div className="sad-block">
          <h3>Files from your teacher</h3>

          {assignment.attachments?.length ? (
            <div className="sad-file-list">
              {assignment.attachments.map((file) => (
                <div className="sad-file" key={file.id}>
                  <span className="sad-file-icon">
                    <FiFileText />
                  </span>

                  <div className="sad-file-name">
                    <strong>{file.originalName}</strong>
                    <small>{formatSize(file.fileSize)}</small>
                  </div>

                  <button
                    type="button"
                    className="sad-btn sad-btn-outline"
                    disabled={downloading === `reference-${file.id}`}
                    onClick={() => downloadFile(file, "reference")}
                  >
                    {downloading === `reference-${file.id}` ? (
                      <FiRefreshCw className="sad-spin" />
                    ) : (
                      <FiDownload />
                    )}
                    Download
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="sad-muted">
              Your teacher has not added any files for this assignment.
            </p>
          )}
        </div>
        </div>
      </section>

      {/* ------------------------ STEP 2: UPLOAD ------------------------ */}
      <section className="sad-card common-card" ref={submitRef}>
        <div className="panel-header">
          
         <h3>
           <h3> <span className="sad-badge">2</span> {submitted ? "Upload a new version" : "Upload your work"}</h3>

          {submitted && (
            <span className="sad-pill sad-pill-success">
              Version {submission.submissionCount} submitted
            </span>
          )}
         </h3>
        </div>

       <div className="cardbody">
         {lateBlocked ? (
          <div className="sad-notice sad-notice-danger">
            <FiAlertCircle />
            <div>
              <strong>The deadline is over</strong>
              <p>
                {submitted
                  ? "You cannot upload a new version now."
                  : "This assignment does not accept late submissions."}
              </p>
            </div>
          </div>
        ) : submitted && !canResubmit ? (
          <div className="sad-notice sad-notice-info">
            <FiInfo />
            <div>
              <strong>You have already submitted this assignment</strong>
              <p>
                If you want to upload again, please ask your teacher or
                administrator to allow it.
              </p>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            {isPastDue && assignment.allowLateSubmission && (
              <div className="sad-notice sad-notice-warning">
                <FiAlertCircle />
                <div>
                  <strong>This will be a late submission</strong>
                  <p>The deadline has passed, so your work will be marked late.</p>
                </div>
              </div>
            )}

            <label
              className={`sad-drop ${dragOver ? "is-over" : ""} ${
                submitting ? "is-disabled" : ""
              }`}
              htmlFor="sad-files"
              onDragOver={(event) => {
                event.preventDefault();
                if (!submitting) setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleDrop}
            >
              <FiUploadCloud />
              <strong>
                {selectedFiles.length
                  ? "Add more files"
                  : "Tap here to choose your files"}
              </strong>
              <span>You can also drag and drop files here</span>
              <small>
                PDF, Word, photo (JPG, PNG, WEBP) or ZIP. Up to 10 files, 20 MB
                each.
              </small>

              <input
                id="sad-files"
                type="file"
                multiple
                accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp,.zip"
                onChange={handleFileInput}
                disabled={submitting}
              />
            </label>

            {selectedFiles.length > 0 && (
              <div className="sad-selected">
                <h3>
                  Files ready to submit ({selectedFiles.length}/{MAX_FILES})
                </h3>

                <div className="sad-file-list">
                  {selectedFiles.map((file, index) => (
                    <div className="sad-file" key={fileKey(file)}>
                      <span className="sad-file-icon">
                        <FiFileText />
                      </span>

                      <div className="sad-file-name">
                        <strong>{file.name}</strong>
                        <small>{formatSize(file.size)}</small>
                      </div>

                      <button
                        type="button"
                        className="sad-icon-btn"
                        onClick={() => removeSelectedFile(index)}
                        disabled={submitting}
                        aria-label={`Remove ${file.name}`}
                      >
                        <FiX />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <label className="sad-label" htmlFor="sad-comment">
              Message for your teacher <span>(optional)</span>
            </label>

            <textarea
              id="sad-comment"
              className="sad-textarea"
              rows={3}
              maxLength={5000}
              placeholder="Example: Sir, I have attached my work in two files."
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              disabled={submitting}
            />

            <button
              type="submit"
              className="sad-btn themebtn fullwidth"
              disabled={submitting || !selectedFiles.length}
            >
              {submitting ? (
                <>
                  <FiRefreshCw className="sad-spin" />
                  Uploading... please do not close this page
                </>
              ) : (
                <>
                  <FiCheckCircle />
                  {submitted ? "Submit new version" : "Submit my work"}
                </>
              )}
            </button>

            {!selectedFiles.length && (
              <p className="sad-hint">
                Choose at least one file to enable the submit button.
              </p>
            )}
          </form>
        )}

        {/* History (kept simple: hidden until opened) */}
        <div className="sad-history">
          <button
            type="button"
            className="sad-history-toggle"
            onClick={() => setHistoryOpen((open) => !open)}
            aria-expanded={historyOpen}
          >
            <span>
              Your earlier submissions
              {history.length > 0 && ` (${history.length})`}
            </span>
            <FiChevronDown className={historyOpen ? "is-open" : ""} />
          </button>

          {historyOpen && (
            <div className="sad-history-body">
              <div className="sad-history-tools">
                <small>Every version you submit is saved here.</small>

                <button
                  type="button"
                  className="sad-link-btn"
                  onClick={loadHistory}
                  disabled={historyLoading}
                >
                  <FiRefreshCw className={historyLoading ? "sad-spin" : ""} />
                  Refresh
                </button>
              </div>

              {historyLoading ? (
                <p className="sad-muted">Loading your submissions...</p>
              ) : history.length === 0 ? (
                <p className="sad-muted">You have not submitted anything yet.</p>
              ) : (
                history.map((version) => (
                  <article className="sad-version" key={version.id}>
                    <div className="sad-version-top">
                      <div>
                        <strong>Version {version.versionNumber}</strong>
                        <small>{formatDate(version.submittedAt)}</small>
                      </div>

                      <span
                        className={`sad-pill ${
                          version.isLate ? "sad-pill-warning" : "sad-pill-success"
                        }`}
                      >
                        {version.isLate ? "Late" : "On time"}
                      </span>
                    </div>

                    {version.comment && (
                      <p className="sad-version-comment">{version.comment}</p>
                    )}

                    <div className="sad-file-list">
                      {(version.files || []).map((file) => (
                        <div className="sad-file" key={file.id}>
                          <span className="sad-file-icon">
                            <FiFileText />
                          </span>

                          <div className="sad-file-name">
                            <strong>{file.originalName}</strong>
                            <small>{formatSize(file.fileSize)}</small>
                          </div>

                          <button
                            type="button"
                            className="sad-btn sad-btn-outline"
                            disabled={downloading === `history-${file.id}`}
                            onClick={() =>
                              downloadFile(file, "history", version.id)
                            }
                          >
                            {downloading === `history-${file.id}` ? (
                              <FiRefreshCw className="sad-spin" />
                            ) : (
                              <FiDownload />
                            )}
                            Download
                          </button>
                        </div>
                      ))}
                    </div>
                  </article>
                ))
              )}
            </div>
          )}
        </div>
       </div>
      </section>

      {/* ------------------------ STEP 3: RESULT ------------------------ */}
      <section className="sad-card common-card" ref={resultRef}>
        <div className="panel-header">
          
          <h3><span className="sad-badge">3</span> Your result</h3>

          {evaluation && (
            <span className="sad-pill sad-pill-success">Published</span>
          )}
        </div>

          <div className="cardbody">
             {!evaluation ? (
          <div className="sad-notice sad-notice-neutral">
            <FiClock />
            <div>
              <strong>Result not published yet</strong>
              <p>
                {submitted
                  ? "Your teacher is checking your work. Please check back later."
                  : "Submit your work first. Your marks and feedback will appear here after your teacher checks it."}
              </p>
            </div>
          </div>
        ) : (
          <>
            <div className="sad-score">
              <div>
                <small>Marks you got</small>
                <strong>
                  {marksObtained}
                  <span> out of {totalMarks}</span>
                </strong>
              </div>

              <div className="sad-score-percent">
                <small>Percentage</small>
                <strong>{percentage.toFixed(2)}%</strong>
              </div>
            </div>

            <div
              className="sad-bar"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(percentage)}
            >
              <div style={{ width: `${percentage}%` }} />
            </div>

            <p className="sad-published-on">
              <FiCalendar /> Published on {formatDate(evaluation.publishedAt)}
            </p>

            <div className="sad-feedback">
              <h3>Message from your teacher</h3>
              <p>
                {evaluation.feedback?.trim()
                  ? evaluation.feedback
                  : "No additional feedback provided."}
              </p>
            </div>
          </>
        )}
          </div>
      </section>
    </div>
  );
}