import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  FiAward,
  FiClock,
  FiEdit3,
  FiFileText,
  FiInbox,
  FiLock,
  FiMinus,
  FiPlus,
  FiRefreshCw,
  FiSave,
  FiSearch,
  FiSend,
  FiX,
} from "react-icons/fi";

import {
  getAdminUpdateMarksList,
  getAdminFinalResult,
  updateAdminFinalResult,
  publishAdminFinalResult,
} from "../../../services/examResultService";

import Pagination from "../../../components/common/Pagination";
import notification from "../../../utils/notification";

import "../../../styles/UpdateMarks.css";

const PAGE_SIZE = 10;
const PASS_PERCENTAGE = 40;

const STATUS_TABS = [
  { value: "All", label: "All Results" },
  { value: "Draft", label: "Draft" },
  { value: "Published", label: "Published" },
];

const unwrap = (response) =>
  response?.data?.data ?? response?.data ?? response;

const errorText = (error) =>
  error?.response?.data?.message ||
  error?.message ||
  "Unable to complete this request.";

const fullName = (student) =>
  [student?.firstName, student?.surname].filter(Boolean).join(" ") ||
  "Student";

const initials = (student) =>
  fullName(student)
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");

const fmt = (value) =>
  Number(value || 0).toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  });

const totalOf = (item) =>
  Number(item?.exam_id?.totalMarks ?? item?.totalMarks ?? 0);

const gradeFor = (percentage) => {
  if (percentage >= 90) return "A+";
  if (percentage >= 80) return "A";
  if (percentage >= 70) return "B";
  if (percentage >= 60) return "C";
  if (percentage >= 50) return "D";
  if (percentage >= PASS_PERCENTAGE) return "E";
  return "F";
};

const toneFor = (passStatus) => {
  if (passStatus === "Pass") return "pass";
  if (passStatus === "Fail") return "fail";
  return "pending";
};

// Keeps populated student/course/exam objects if the API returns only IDs.
const mergeResult = (previous, updated) => {
  const merged = { ...previous, ...updated };

  ["student_id", "course_id", "exam_id"].forEach((key) => {
    if (typeof updated?.[key] !== "object" || updated?.[key] === null) {
      merged[key] = previous?.[key];
    }
  });

  return merged;
};

export default function UpdateMarks() {
  const navigate = useNavigate();

  const [results, setResults] = useState([]);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("All");
  const [counts, setCounts] = useState({});

  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [pagination, setPagination] = useState({
    total: 0,
    totalPages: 0,
  });

  const [selected, setSelected] = useState(null);
  const [marks, setMarks] = useState("");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(""); // "", "save" or "publish"
  const [openingId, setOpeningId] = useState("");
  const [publishingId, setPublishingId] = useState("");

  const requestRef = useRef(0);
  const confirmingRef = useRef(false);

  // Wait until the user stops typing before searching.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 350);

    return () => clearTimeout(timer);
  }, [search]);

  const loadResults = useCallback(async () => {
    const requestId = ++requestRef.current;
    setLoading(true);

    try {
      const response = await getAdminUpdateMarksList({
        search: query,
        status,
        page,
        limit,
      });

      // Ignore an older response that arrives late.
      if (requestId !== requestRef.current) return;

      const data = unwrap(response);
      const list = Array.isArray(data?.results) ? data.results : [];
      const total = Number(data?.pagination?.total || 0);
      const totalPages = Number(data?.pagination?.totalPages || 0);

      // e.g. the last draft on page 3 was just published
      if (list.length === 0 && page > 1) {
        setPage(Math.max(1, Math.min(page - 1, totalPages)));
        return;
      }

      setResults(list);
      setPagination({ total, totalPages });
    } catch (error) {
      if (requestId !== requestRef.current) return;

      setResults([]);
      setPagination({ total: 0, totalPages: 0 });
      notification.error(errorText(error));
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }, [query, status, page, limit]);

  useEffect(() => {
    loadResults();
  }, [loadResults]);

  // Total count for each tab. Updates whenever the list reloads.
  useEffect(() => {
    let cancelled = false;

    const loadCounts = async () => {
      try {
        const entries = await Promise.all(
          STATUS_TABS.map(async ({ value }) => {
            const response = await getAdminUpdateMarksList({
              search: query,
              status: value,
              page: 1,
              limit: 1,
            });

            const total = unwrap(response)?.pagination?.total;

            return [value, Number(total || 0)];
          })
        );

        if (!cancelled) setCounts(Object.fromEntries(entries));
      } catch {
        if (!cancelled) setCounts({});
      }
    };

    loadCounts();

    return () => {
      cancelled = true;
    };
  }, [query, results]);

  const askConfirm = async (options) => {
    confirmingRef.current = true;

    try {
      return await notification.confirm({
        icon: "warning",
        cancelText: "Cancel",
        ...options,
      });
    } finally {
      confirmingRef.current = false;
    }
  };

  /* ---------- Editor values ---------- */

  const totalMarks = totalOf(selected);
  const enteredMarks = marks === "" ? 0 : Number(marks);

  const isValid =
    marks !== "" &&
    Number.isFinite(enteredMarks) &&
    enteredMarks >= 0 &&
    enteredMarks <= totalMarks;

  const isDirty =
    Boolean(selected) &&
    (marks === "" ||
      enteredMarks !== Number(selected.obtainedMarks ?? 0));

  const percentage =
    isValid && totalMarks > 0
      ? Number(((enteredMarks / totalMarks) * 100).toFixed(2))
      : 0;

  const passed = percentage >= PASS_PERCENTAGE;
  const isLocked = selected?.resultStatus === "Published";

  const openResult = async (item) => {
    setOpeningId(item._id);

    try {
      const response = await getAdminFinalResult(item._id);
      const result = unwrap(response);

      setSelected(result);
      setMarks(String(result.obtainedMarks ?? 0));
    } catch (error) {
      notification.error(errorText(error));
    } finally {
      setOpeningId("");
    }
  };

  const resetEditor = () => {
    setSelected(null);
    setMarks("");
  };

  const closeEditor = async () => {
    if (busy || confirmingRef.current) return;

    if (isDirty && !isLocked) {
      const discard = await askConfirm({
        title: "Discard changes?",
        text: "Your new marks have not been saved.",
        confirmText: "Discard",
        confirmButtonColor: "#dc2626",
      });

      if (!discard) return;
    }

    resetEditor();
  };

  // Always points to the latest closeEditor for the Escape key.
  const closeRef = useRef(closeEditor);
  closeRef.current = closeEditor;

  const isOpen = Boolean(selected);

  useEffect(() => {
    if (!isOpen) return undefined;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleEscape = (event) => {
      if (event.key === "Escape" && !confirmingRef.current) {
        closeRef.current();
      }
    };

    window.addEventListener("keydown", handleEscape);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleEscape);
    };
  }, [isOpen]);

  const changeMarks = (step) => {
    const current = Number.isFinite(enteredMarks) ? enteredMarks : 0;
    const next = Math.min(totalMarks, Math.max(0, current + step));
    setMarks(String(Number(next.toFixed(2))));
  };

  const validate = () => {
    if (isValid) return true;

    notification.warning(
      `Obtained marks must be between 0 and ${fmt(totalMarks)}.`
    );
    return false;
  };

  const saveMarks = async () => {
    const response = await updateAdminFinalResult(selected._id, {
      obtainedMarks: enteredMarks,
    });

    const updated = mergeResult(selected, unwrap(response));

    setSelected(updated);
    setMarks(String(updated.obtainedMarks ?? 0));
  };

  const handleSave = async (event) => {
    event.preventDefault();

    if (!selected || isLocked || busy || !isDirty || !validate()) return;

    setBusy("save");

    try {
      await saveMarks();
      notification.success("Obtained marks updated successfully.");
      await loadResults();
    } catch (error) {
      notification.error(errorText(error));
    } finally {
      setBusy("");
    }
  };

  const confirmPublish = (student, score) =>
    askConfirm({
      title: "Publish final result?",
      text: `Publish the result for ${fullName(student)}${score}? Once published, obtained marks cannot be changed.`,
      confirmText: "Yes, publish",
      confirmButtonColor: "#047857",
    });

  const handleSaveAndPublish = async () => {
    if (!selected || isLocked || busy || !validate()) return;

    const confirmed = await confirmPublish(
      selected.student_id,
      ` with ${fmt(enteredMarks)}/${fmt(totalMarks)} marks`
    );

    if (!confirmed) return;

    setBusy("publish");

    try {
      if (isDirty) await saveMarks();

      const response = await publishAdminFinalResult(selected._id);

      notification.success(
        unwrap(response)?.message || "Result published successfully."
      );

      resetEditor();
    } catch (error) {
      notification.error(errorText(error));
    } finally {
      setBusy("");
      await loadResults();
    }
  };

  const handlePublish = async (item) => {
    const confirmed = await confirmPublish(
      item.student_id,
      ` with ${fmt(item.obtainedMarks)}/${fmt(totalOf(item))} marks`
    );

    if (!confirmed) return;

    setPublishingId(item._id);

    try {
      const response = await publishAdminFinalResult(item._id);

      notification.success(
        unwrap(response)?.message || "Result published successfully."
      );

      await loadResults();
    } catch (error) {
      notification.error(errorText(error));
    } finally {
      setPublishingId("");
    }
  };

  const firstRecord = pagination.total ? (page - 1) * limit + 1 : 0;
  const lastRecord = Math.min(page * limit, pagination.total);

  return (
    <main className="um-page">
      <div className="page-header">
        <div>
          <h1>Marks &amp; Results</h1>
          <p>Check the answer sheet, update marks, then publish.</p>
        </div>

        <button
          type="button"
          className="themebtn themebtnline"
          onClick={loadResults}
          disabled={loading}
        >
          <FiRefreshCw className={loading ? "um-spin" : ""} />
          Refresh
        </button>
      </div>

      <div
        className="student-profile__tabs"
        role="group"
        aria-label="Filter by status"
      >
        {STATUS_TABS.map((tab) => (
          <button
            key={tab.value}
            type="button"
            className={status === tab.value ? "active" : ""}
            aria-pressed={status === tab.value}
            onClick={() => {
              setStatus(tab.value);
              setPage(1);
            }}
          >
            {tab.label} <span>{counts[tab.value] ?? "…"}</span>
          </button>
        ))}
      </div>

      <section className="common-card">
        <div className="panel-header">
          <div>
            <h3>All Results</h3>
          </div>
          <div>
            <div className="input-search">
            <FiSearch />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search name, roll no. or course"
              aria-label="Search results"
            />
            
          </div>
          </div>
        </div>

        {loading ? (
          <div className="um-skeletons" aria-label="Loading results">
            {[1, 2, 3, 4, 5].map((row) => (
              <div key={row} className="um-skeleton" />
            ))}
          </div>
        ) : results.length === 0 ? (
          <div className="um-empty">
            <FiInbox />
            <h3>No results found</h3>
            <p>Try a different search or status filter.</p>
          </div>
        ) : (
          <>
           <div className="common-table-wrapper">
             <table className="common-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Course</th>
                  <th>Marks</th>
                  <th>Performance</th>
                  <th>Status</th>
                  <th className="um-right">Actions</th>
                </tr>
              </thead>

              <tbody>
                {results.map((item) => {
                  const locked = item.resultStatus === "Published";
                  const tone = toneFor(item.passStatus);
                  const percent = Number(item.percentage || 0);

                  return (
                    <tr key={item._id}>
                      <td data-label="Student">
                        <div className="admission-student-profile">
                            <div className="admission-student-fallback">
                                
                                    {initials(item.student_id)}
                                
                            </div>

                          <div className="admission-student-info">
                            <strong>{fullName(item.student_id)}</strong>
                            <span>
                              Roll No. {item.student_id?.rollNo || "—"}
                            </span>
                          </div>
                        </div>
                      </td>

                      <td data-label="Course">
                        {item.course_id?.courseTitle || "—"}
                      </td>

                      <td data-label="Marks">
                        <span className="um-score">
                          <strong>{fmt(item.obtainedMarks)}</strong> /{" "}
                          {fmt(totalOf(item))}
                        </span>
                      </td>

                      <td data-label="Performance">
                        <div className={`um-perf um-${tone}`}>
                          <div className="um-perf-text">
                            <strong>{fmt(percent)}%</strong>
                            <span>
                              Grade {item.grade || "—"} ·{" "}
                              {item.passStatus || "Pending"}
                            </span>
                          </div>
                          <div className="um-bar">
                            <i
                              style={{
                                width: `${Math.min(100, Math.max(0, percent))}%`,
                              }}
                            />
                          </div>
                        </div>
                      </td>

                      <td data-label="Status">
                        <span
                          className={`um-badge ${locked ? "um-green" : "um-amber"}`}
                        >
                          {locked ? <FiLock /> : <FiClock />}
                          {item.resultStatus || "Draft"}
                        </span>
                      </td>

                      <td className="um-actions-cell">
                        <div className="um-actions">
                          <button
                            type="button"
                            className="um-btn um-btn-ghost um-btn-sm"
                            onClick={() =>
                              navigate(`/admin/exams/answer-sheet/${item._id}`)
                            }
                          >
                            <FiFileText />
                            Answer Sheet
                          </button>

                          {!locked && (
                            <>
                              <button
                                type="button"
                                className="um-btn um-btn-soft um-btn-sm"
                                onClick={() => openResult(item)}
                                disabled={
                                  Boolean(openingId) || Boolean(publishingId)
                                }
                              >
                                <FiEdit3 />
                                {openingId === item._id
                                  ? "Opening..."
                                  : "Edit Marks"}
                              </button>

                              <button
                                type="button"
                                className="um-btn um-btn-success um-btn-sm"
                                onClick={() => handlePublish(item)}
                                disabled={
                                  Boolean(openingId) || Boolean(publishingId)
                                }
                              >
                                <FiSend />
                                {publishingId === item._id
                                  ? "Publishing..."
                                  : "Publish"}
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
           </div>
          </>
        )}

        <Pagination
          page={page}
          totalPages={pagination.totalPages}
          total={pagination.total}
          itemCount={results.length}
          itemLabel="results"
          limit={limit}
          loading={loading}
          onPageChange={setPage}
          onLimitChange={(nextLimit) => {
            setLimit(nextLimit);
            setPage(1);
          }}
        />
      </section>

      {selected && (
        <div
          className="um-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeEditor();
          }}
        >
          <section
            className="um-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="um-drawer-title"
          >
            <header className="um-drawer-header">
              <div className="um-student">
                <span className="um-avatar">
                  {initials(selected.student_id)}
                </span>
                <div>
                  <h2 id="um-drawer-title">{fullName(selected.student_id)}</h2>
                  <small>
                    {selected.course_id?.courseTitle || "Course"} · Roll No.{" "}
                    {selected.student_id?.rollNo || "—"}
                  </small>
                </div>
              </div>

              <button
                type="button"
                className="um-close"
                onClick={closeEditor}
                disabled={Boolean(busy)}
                aria-label="Close"
              >
                <FiX />
              </button>
            </header>

            <form onSubmit={handleSave} noValidate>
              <div className="um-drawer-body">
                <label htmlFor="um-marks" className="um-label">
                  Obtained marks
                </label>

                <div className={`um-stepper ${isValid ? "" : "invalid"}`}>
                  <button
                    type="button"
                    onClick={() => changeMarks(-1)}
                    disabled={isLocked || Boolean(busy)}
                    aria-label="Decrease by 1"
                  >
                    <FiMinus />
                  </button>

                  <input
                    id="um-marks"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    max={totalMarks}
                    step="0.01"
                    value={marks}
                    onChange={(event) => setMarks(event.target.value)}
                    onFocus={(event) => event.target.select()}
                    disabled={isLocked || Boolean(busy)}
                    aria-invalid={!isValid}
                    autoFocus
                  />

                  <span>/ {fmt(totalMarks)}</span>

                  <button
                    type="button"
                    onClick={() => changeMarks(1)}
                    disabled={isLocked || Boolean(busy)}
                    aria-label="Increase by 1"
                  >
                    <FiPlus />
                  </button>
                </div>

                {!isValid && (
                  <p className="um-error" role="alert">
                    Enter marks between 0 and {fmt(totalMarks)}.
                  </p>
                )}

                <input
                  type="range"
                  className="um-range"
                  min="0"
                  max={totalMarks}
                  step="0.5"
                  value={isValid ? enteredMarks : 0}
                  onChange={(event) => setMarks(event.target.value)}
                  disabled={isLocked || Boolean(busy)}
                  aria-label="Adjust obtained marks"
                />

                <div
                  className={`um-preview um-${
                    !isValid ? "pending" : passed ? "pass" : "fail"
                  }`}
                >
                  <div>
                    <span>Percentage</span>
                    <strong>{isValid ? `${fmt(percentage)}%` : "—"}</strong>
                  </div>
                  <div>
                    <span>Grade</span>
                    <strong>{isValid ? gradeFor(percentage) : "—"}</strong>
                  </div>
                  <div>
                    <span>Result</span>
                    <strong>
                      {!isValid ? "—" : passed ? "Pass" : "Fail"}
                    </strong>
                  </div>
                </div>

                <p className="um-note">
                  <FiAward />
                  Pass mark is {PASS_PERCENTAGE}%. Previously saved:{" "}
                  {fmt(selected.obtainedMarks)} / {fmt(totalMarks)}.
                </p>

                {isLocked && (
                  <p className="um-note">
                    <FiLock />
                    This result is published and can no longer be edited.
                  </p>
                )}
              </div>

              {!isLocked && (
                <footer className="um-drawer-footer">
                  <button
                    type="submit"
                    className="themebtn themebtnline"
                    disabled={!isValid || !isDirty || Boolean(busy)}
                  >
                    <FiSave />
                    {busy === "save" ? "Saving..." : "Save as Draft"}
                  </button>

                  <button
                    type="button"
                    className="themebtn"
                    onClick={handleSaveAndPublish}
                    disabled={!isValid || Boolean(busy)}
                  >
                    <FiSend />
                    {busy === "publish"
                      ? "Publishing..."
                      : isDirty
                        ? "Save & Publish"
                        : "Publish Result"}
                  </button>
                </footer>
              )}
            </form>
          </section>
        </div>
      )}
    </main>
  );
}