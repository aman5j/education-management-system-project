import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FiAlertCircle,
  FiCalendar,
  FiCheck,
  FiCheckCircle,
  FiClock,
  FiGrid,
  FiList,
  FiMessageSquare,
  FiMinusCircle,
  FiRefreshCw,
  FiRotateCcw,
  FiSave,
  FiSearch,
  FiUsers,
  FiInfo,
  FiX,
} from "react-icons/fi";

import { getCourses } from "../../../services/courseService";
import { getBatches } from "../../../services/batchService";
import { getAttendanceRoster } from "../../../services/studentService";

import { useAuth } from "../../../context/AuthContext";
import { hasPermission } from "../../../utils/permissions";

import {
  getAttendance,
  createAttendance,
  updateAttendance,
} from "../../../services/attendanceService";

import AttendanceQRScanner from "../../../components/attendance/AttendanceQRScanner";

import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";

import "../../../styles/AttendanceManagement.css";

/* ---------------------------------------------------------
   Helpers
--------------------------------------------------------- */

const toInputDate = (date) => {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60000)
    .toISOString()
    .slice(0, 10);
};

const today = () => toInputDate(new Date());

const daysAgo = (days) => {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return toInputDate(date);
};

const formatDate = (value, long = false) => {
  if (!value) return "";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "";

  return date.toLocaleDateString("en-IN", {
    weekday: long ? "long" : "short",
    day: "numeric",
    month: long ? "long" : "short",
    year: "numeric",
  });
};

const getList = (response, keys = []) => {
  const root = response?.data ?? response;
  const data = root?.data ?? root;

  if (Array.isArray(data)) return data;

  for (const key of keys) {
    if (Array.isArray(data?.[key])) return data[key];
  }

  return [];
};

const getId = (value) =>
  typeof value === "object" ? value?._id : value;

const getFullName = (student) =>
  `${student.firstName || ""} ${student.surname || ""}`.trim() ||
  "Unnamed student";

const getInitials = (student) => {
  const first = (student.firstName || "").trim().charAt(0);
  const last = (student.surname || "").trim().charAt(0);
  return (first + last).toUpperCase() || "?";
};

const AVATAR_COLORS = 6;
const getAvatarTone = (student) => {
  const text = String(student._id || getFullName(student));
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash + text.charCodeAt(i)) % AVATAR_COLORS;
  }
  return hash;
};

const STATUSES = [
  { value: "Present", key: "present", icon: FiCheck },
  { value: "Absent", key: "absent", icon: FiX },
  { value: "Leave", key: "leave", icon: FiMinusCircle },
  { value: "Late", key: "late", icon: FiClock },
];

const SKELETON_ITEMS = 6;

/* ---------------------------------------------------------
   Component
--------------------------------------------------------- */

const Attendance = () => {
  const { user } = useAuth();

  const canManageAttendance = hasPermission(user, "attendance.manage");

  const [courses, setCourses] = useState([]);
  const [batches, setBatches] = useState([]);
  const [students, setStudents] = useState([]);
  const [records, setRecords] = useState([]);

  const [courseId, setCourseId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [date, setDate] = useState(today());

  const [statuses, setStatuses] = useState({});
  const [remarks, setRemarks] = useState({});
  const [openNotes, setOpenNotes] = useState({});

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [viewMode, setViewMode] = useState("rows"); // "cards" | "rows"

  const [touched, setTouched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [optionsLoading, setOptionsLoading] = useState(true);

  const [attendanceRefreshKey, setAttendanceRefreshKey] = useState(0);

  const requestRef = useRef(0);

  /* ---------------- Load course + batch options ---------------- */

  useEffect(() => {
    let cancelled = false;

    const loadOptions = async () => {
      setOptionsLoading(true);

      try {
        const [courseResponse, batchResponse] = await Promise.all([
          getCourses({ page: 1, limit: 100 }),
          getBatches({ page: 1, limit: 100 }),
        ]);

        if (cancelled) return;

        setCourses(getList(courseResponse, ["courses"]));
        setBatches(getList(batchResponse, ["batches"]));
      } catch (error) {
        if (!cancelled) notification.error(getApiErrorMessage(error));
      } finally {
        if (!cancelled) setOptionsLoading(false);
      }
    };

    loadOptions();

    return () => {
      cancelled = true;
    };
  }, []);

  /* ---------------- Load roster + attendance ---------------- */
  // The roster is NOT paginated: every student must be available when saving.

  const resetData = () => {
    setStudents([]);
    setRecords([]);
    setStatuses({});
    setRemarks({});
    setOpenNotes({});
    setTouched(false);
  };

  const loadAttendance = useCallback(async () => {
    const requestId = ++requestRef.current;

    if (!courseId || !batchId || !date) {
      resetData();
      return;
    }

    setLoading(true);

    try {
      const [studentResponse, attendanceResponse] = await Promise.all([
        getAttendanceRoster({
          course_id: courseId,
          batch_id: batchId,
        }),
        getAttendance({
          course_id: courseId,
          batch_id: batchId,
          date,
          page: 1,
          limit: 100,
        }),
      ]);

      // Ignore stale responses (user changed filters meanwhile)
      if (requestId !== requestRef.current) return;

      const studentList = getList(studentResponse, ["students"]);

      const attendancePayload =
        attendanceResponse?.data?.data ?? attendanceResponse?.data ?? {};

      const attendanceList = Array.isArray(attendancePayload.records)
        ? attendancePayload.records
        : [];

      setStudents(studentList);
      setRecords(attendanceList);

      const nextStatuses = {};
      const nextRemarks = {};
      const nextOpenNotes = {};

      studentList.forEach((student) => {
        nextStatuses[student._id] = "Present";
        nextRemarks[student._id] = "";
      });

      attendanceList.forEach((record) => {
        const studentId = getId(record.student_id);

        if (studentId) {
          nextStatuses[studentId] = record.status;
          nextRemarks[studentId] = record.remarks || "";
          if (record.remarks) nextOpenNotes[studentId] = true;
        }
      });

      setStatuses(nextStatuses);
      setRemarks(nextRemarks);
      setOpenNotes(nextOpenNotes);
      setTouched(false);
    } catch (error) {
      if (requestId !== requestRef.current) return;

      resetData();
      notification.error(getApiErrorMessage(error));
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }, [courseId, batchId, date]);

  useEffect(() => {
    loadAttendance();
  }, [loadAttendance, attendanceRefreshKey]);

  /* ---------------- Warn before leaving with unsaved work ---------------- */

  useEffect(() => {
    if (!touched) return undefined;

    const handler = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [touched]);

  const confirmDiscard = async () => {
    if (!touched) return true;

    return notification.confirm({
      title: "Discard unsaved changes?",
      text: "You have attendance changes that are not saved yet.",
      icon: "warning",
      confirmText: "Yes, continue",
    });
  };

  /* ---------------- Filters ---------------- */

  const filteredBatches = batches.filter(
    (batch) => !courseId || getId(batch.course_id) === courseId
  );

  const changeCourse = async (value) => {
    if (value === courseId) return;
    if (!(await confirmDiscard())) return;

    setCourseId(value);
    setBatchId("");
    setSearch("");
    setStatusFilter("");
    resetData();
  };

  const changeBatch = async (value) => {
    if (value === batchId) return;
    if (!(await confirmDiscard())) return;

    setBatchId(value);
    setSearch("");
    setStatusFilter("");
  };

  const changeDate = async (value) => {
    if (!value || value === date) return;
    if (!(await confirmDiscard())) return;

    setDate(value);
  };

  const refresh = async () => {
    if (!(await confirmDiscard())) return;
    setAttendanceRefreshKey((previous) => previous + 1);
  };

  /* ---------------- Marking ---------------- */

  const setStatus = (studentId, status) => {
    setStatuses((previous) => ({ ...previous, [studentId]: status }));
    setTouched(true);
  };

  const setRemark = (studentId, value) => {
    setRemarks((previous) => ({ ...previous, [studentId]: value }));
    setTouched(true);
  };

  const markAll = (status) => {
    setStatuses((previous) => {
      const next = { ...previous };
      students.forEach((student) => {
        next[student._id] = status;
      });
      return next;
    });
    setTouched(true);
  };

  const clearAll = () => markAll("");

  /* ---------------- Derived data ---------------- */

  const existingByStudent = useMemo(
    () => new Map(records.map((record) => [getId(record.student_id), record])),
    [records]
  );

  const counts = useMemo(() => {
    const result = { Present: 0, Absent: 0, Leave: 0, Late: 0, Unmarked: 0 };

    students.forEach((student) => {
      const status = statuses[student._id];
      if (result[status] !== undefined) result[status] += 1;
      else result.Unmarked += 1;
    });

    return result;
  }, [students, statuses]);

  // Students whose attendance is new or changed (these are the only ones saved).
  const pendingStudents = useMemo(
    () =>
      students.filter((student) => {
        const existing = existingByStudent.get(student._id);
        if (!existing) return true;

        return (
          existing.status !== statuses[student._id] ||
          (existing.remarks || "") !== (remarks[student._id] || "")
        );
      }),
    [students, existingByStudent, statuses, remarks]
  );

  const visibleStudents = useMemo(() => {
    const term = search.trim().toLowerCase();

    return students.filter((student) => {
      const status = statuses[student._id] || "";

      if (statusFilter === "Unmarked" && status) return false;
      if (statusFilter && statusFilter !== "Unmarked" && status !== statusFilter)
        return false;

      if (!term) return true;

      return (
        getFullName(student).toLowerCase().includes(term) ||
        String(student.rollNo || "").toLowerCase().includes(term)
      );
    });
  }, [students, statuses, search, statusFilter]);

  const total = students.length;
  const attendedCount = counts.Present + counts.Late;
  const rate = total ? Math.round((attendedCount / total) * 100) : 0;

  const percent = (value) => (total ? (value / total) * 100 : 0);

  const alreadySaved = records.length > 0;

  const hasSelection = Boolean(courseId && batchId);
const selectedCourseName =
  courses.find((course) => course._id === courseId)?.courseTitle || "";

const selectedBatchName =
  batches.find((batch) => batch._id === batchId)?.batch_name || "";

  const scanContext = [
    courses.find((course) => course._id === courseId)?.courseTitle,
    batches.find((batch) => batch._id === batchId)?.batch_name,
    formatDate(date, true),
  ]
    .filter(Boolean)
    .join(" • ");

  /* ---------------- Save ---------------- */

  const handleSave = async () => {
    if (!canManageAttendance) {
      notification.error("You do not have permission to manage attendance.");
      return;
    }

    if (!courseId || !batchId || !date) {
      notification.warning("Select a course, batch, and date first.");
      return;
    }

    if (!students.length) {
      notification.warning("No students found for the selected batch.");
      return;
    }

    const incompleteStudent = students.find(
      (student) => !statuses[student._id]
    );

    if (incompleteStudent) {
      setStatusFilter("Unmarked");
      notification.warning(
        `Please select an attendance status for ${getFullName(
          incompleteStudent
        )} before saving.`
      );
      return;
    }

    if (!pendingStudents.length) {
      notification.success("Everything is already saved.");
      return;
    }

    setSaving(true);
    setProgress({ done: 0, total: pendingStudents.length });

    let savedCount = 0;

    try {
      for (const student of pendingStudents) {
        const existing = existingByStudent.get(student._id);

        const payload = {
          status: statuses[student._id],
          remarks: remarks[student._id] || "",
        };

        if (existing?._id) {
          await updateAttendance(existing._id, payload);
        } else {
          await createAttendance({
            student_id: student._id,
            course_id: courseId,
            batch_id: batchId,
            attendance_date: date,
            ...payload,
          });
        }

        savedCount += 1;
        setProgress({ done: savedCount, total: pendingStudents.length });
      }

      notification.success(
        `Attendance saved successfully for ${savedCount} student(s).`
      );

      setTouched(false);
      await loadAttendance();
    } catch (error) {
      // Reload so the UI reflects whatever was saved before the failure.
      try {
        await loadAttendance();
      } catch {
        // loadAttendance already reports its own error.
      }

      notification.error(
        savedCount > 0
          ? `Attendance was saved for ${savedCount} student(s), but the remaining records could not be saved. Review the attendance and retry. ${getApiErrorMessage(error)}`
          : getApiErrorMessage(error)
      );
    } finally {
      setSaving(false);
    }
  };

  /* ---------------- UI ---------------- */

  const filterChips = [
    { value: "", label: "All", count: total, tone: "all" },
    { value: "Present", label: "Present", count: counts.Present, tone: "present" },
    { value: "Absent", label: "Absent", count: counts.Absent, tone: "absent" },
    { value: "Leave", label: "Leave", count: counts.Leave, tone: "leave" },
    { value: "Late", label: "Late", count: counts.Late, tone: "late" },
    { value: "Unmarked", label: "Not marked", count: counts.Unmarked, tone: "unmarked" },
  ];

  return (
    <div className="att-page">
       <div className="page-header">
         <div>
           <h1>Attendance</h1>
         </div>
          
        </div>
      <section className="common-card-filters">
       

        
          <div className="input-search">
            <label htmlFor="att-course">Select Course</label>
            <select
              id="att-course"
              value={courseId}
              onChange={(event) => changeCourse(event.target.value)}
              disabled={optionsLoading || saving}
            >
              <option value="">
                {optionsLoading ? "Loading..." : "Select course"}
              </option>
              {courses.map((course) => (
                <option key={course._id} value={course._id}>
                  {course.courseTitle}
                </option>
              ))}
            </select>
          </div>

          <div className="input-search">
            <label htmlFor="att-batch">Select Batch</label>
            <select
              id="att-batch"
              value={batchId}
              onChange={(event) => changeBatch(event.target.value)}
              disabled={!courseId || optionsLoading || saving}
            >
              <option value="">
                {courseId ? "Select batch" : "Pick a course first"}
              </option>
              {filteredBatches.map((batch) => (
                <option key={batch._id} value={batch._id}>
                  {batch.batch_name}
                </option>
              ))}
            </select>
          </div>

          <div className="input-search noicon">
            <label htmlFor="att-date">Select Date</label>

            <div className="att-date-row">
              <input
                id="att-date"
                type="date"
                value={date}
                max={today()}
                disabled={saving}
                onChange={(event) => changeDate(event.target.value)}
              />

              
            </div>
            
          </div>

         
             <div className="att-mini-seg" role="group" aria-label="Quick date">
                <button
                  type="button"
                  className={date === today() ? "active" : ""}
                  onClick={() => changeDate(today())}
                  disabled={saving}
                >
                  Today
                </button>

                <button
                  type="button"
                  className={date === daysAgo(1) ? "active" : ""}
                  onClick={() => changeDate(daysAgo(1))}
                  disabled={saving}
                >
                  Yesterday
                </button>
              </div>

            
        
            <button
                type="button"
                className="admission-reset-button"
                onClick={refresh}
                disabled={loading || saving || !hasSelection}
                title="Reload records"
                aria-label="Reload records"
              >
                <FiRefreshCw className={loading ? "att-spin" : ""} />
              </button>
      
      </section>

      {/* ---------- Sticky selection info bar ---------- */}
{hasSelection && (
  <div className="att-qr-context ready">
   
     

      <div className="leftside">
         <span>Attendance For: </span>
      <strong title={selectedCourseName}>{selectedCourseName}</strong>
      <i aria-hidden="true">•</i>
      <strong title={selectedBatchName}>{selectedBatchName}</strong>
      <i aria-hidden="true">•</i>
      <strong>{formatDate(date, true)}</strong>
      </div>
   

    {!loading && students.length > 0 && (
      <div className="att-info-stats">
        <span className="att-info-pill">
          {/* {attendedCount}/ */}
        Total  {total} Attended
        </span>

        {/* <span
          className={`att-info-pill ${alreadySaved ? "saved" : "new"}`}
        >
          {alreadySaved ? "Saved" : "Not saved yet"}
        </span>

        {touched && pendingStudents.length > 0 && (
          <span className="att-info-pill dirty">
            {pendingStudents.length} unsaved
          </span>
        )} */}
      </div>
    )}
  </div>
)}

      {/* ---------- Empty: nothing selected ---------- */}
      {/* {!hasSelection && (
        <section className="att-card att-empty common-card">
          <div className="att-empty-icon">
            <FiUsers />
          </div>
          <div>
            <h2>Let's start</h2>
            <p>Select a course and a batch above to load the students.</p>
          </div>
        </section>
      )} */}

      {/* ---------- Loading ---------- */}
      {hasSelection && loading && (
        <section className="att-card" aria-busy="true">
          <span className="att-skel att-skel-bar" />

          <div className="att-list cards">
            {Array.from({ length: SKELETON_ITEMS }).map((_, index) => (
              <div className="att-item att-skel-card" key={index}>
                <span className="att-skel att-skel-md" />
                <span className="att-skel att-skel-seg" />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ---------- No students ---------- */}
      {hasSelection && !loading && !students.length && (
        <section className="att-card att-empty common-card">
          <div className="att-empty-icon">
            <FiAlertCircle />
          </div>
          <div>
            <h2>No students found</h2>
            <p>There are no students in this course and batch yet.</p>
          </div>
        </section>
      )}


      {/* ---------- QR scanner ---------- */}
      {canManageAttendance && (
        <AttendanceQRScanner
          courseId={courseId}
          batchId={batchId}
          date={date}
          students={students}
          contextLabel={scanContext}
          onSuccess={async () => {
            await loadAttendance();
          }}
        />
      )}

      {/* ---------- Main roster ---------- */}
      {hasSelection && !loading && students.length > 0 && (
        <>
          {/* Compact summary strip */}
          <section className="att-card att-summary common-card">
            <div className="att-sum-top">
              <div className="att-rate">
                <div
                  className="att-ring"
                  style={{ "--att-rate": `${rate}%` }}
                  role="img"
                  aria-label={`Attendance rate ${rate} percent`}
                >
                  <strong>{rate}%</strong>
                </div>

                <div className="att-rate-text">
                  <strong>
                    {attendedCount}/{total} attended
                  </strong>

                  <span
                    className={`att-status-tag ${alreadySaved ? "saved" : "new"}`}
                    title={
                      alreadySaved
                        ? "Attendance for this date is already saved"
                        : "Everyone is pre-marked Present until you save"
                    }
                  >
                    {alreadySaved ? "Saved" : "Not saved yet"}
                  </span>
                </div>
              </div>

              <div className="att-chips" role="group" aria-label="Filter by status">
                {filterChips.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    className={`att-chip ${chip.tone} ${
                      statusFilter === chip.value ? "active" : ""
                    }`}
                    aria-pressed={statusFilter === chip.value}
                    onClick={() => setStatusFilter(chip.value)}
                  >
                    <i />
                    {chip.label}
                    <b>{chip.count}</b>
                  </button>
                ))}
              </div>
            </div>

            <div className="att-stack" aria-hidden="true">
              <span className="seg present" style={{ width: `${percent(counts.Present)}%` }} />
              <span className="seg late" style={{ width: `${percent(counts.Late)}%` }} />
              <span className="seg leave" style={{ width: `${percent(counts.Leave)}%` }} />
              <span className="seg absent" style={{ width: `${percent(counts.Absent)}%` }} />
              <span className="seg unmarked" style={{ width: `${percent(counts.Unmarked)}%` }} />
            </div>
          </section>

          {/* Roster */}
          <section className="att-card att-roster common-card">
           <div className="cardbody">
             <div className="att-toolbar">
              <div className="att-search">
                <FiSearch />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search name or roll no."
                  aria-label="Search students"
                />
              </div>

              <div className="att-toolbar-right">
                <div className="att-view" role="group" aria-label="View mode">
                  <button
                    type="button"
                    className={viewMode === "cards" ? "active" : ""}
                    onClick={() => setViewMode("cards")}
                    aria-pressed={viewMode === "cards"}
                  >
                    <FiGrid /> Cards
                  </button>

                  <button
                    type="button"
                    className={viewMode === "rows" ? "active" : ""}
                    onClick={() => setViewMode("rows")}
                    aria-pressed={viewMode === "rows"}
                  >
                    <FiList /> List
                  </button>
                </div>

                {canManageAttendance && (
                  <div className="att-bulk">
                    <button
                      type="button"
                      className="att-bulk-btn present"
                      onClick={() => markAll("Present")}
                      disabled={saving}
                    >
                      <FiCheck /> All present
                    </button>

                    <button
                      type="button"
                      className="att-bulk-btn absent"
                      onClick={() => markAll("Absent")}
                      disabled={saving}
                    >
                      <FiX /> All absent
                    </button>

                    <button
                      type="button"
                      className="att-bulk-btn"
                      onClick={clearAll}
                      disabled={saving}
                      title="Clear all marks"
                    >
                      <FiRotateCcw /> Reset
                    </button>
                  </div>
                )}
              </div>
            </div>
            </div>

            {visibleStudents.length === 0 ? (
              <div className="att-no-match">
                No students match your search or filter.
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setStatusFilter("");
                  }}
                >
                  Clear filters
                </button>
              </div>
            ) : (
              <ul className={`att-list ${viewMode}`}>
                {visibleStudents.map((student) => {
                  const current = statuses[student._id] || "";
                  const hasNote = Boolean(remarks[student._id]);
                  const noteOpen = openNotes[student._id] || hasNote;

                  return (
                    <li
                      key={student._id}
                      className={`att-item ${current ? current.toLowerCase() : "unmarked"}`}
                    >
                      <div className="att-item-head">
                        <span className={`att-avatar tone-${getAvatarTone(student)}`}>
                          {getInitials(student)}
                        </span>

                        <div className="att-item-name">
                          <strong title={getFullName(student)}>
                            {getFullName(student)}
                          </strong>
                          <small>Roll {student.rollNo || "—"}</small>
                        </div>

                        <button
                          type="button"
                          className={`att-note-btn ${hasNote ? "has-note" : ""}`}
                          onClick={() =>
                            setOpenNotes((previous) => ({
                              ...previous,
                              [student._id]: !noteOpen,
                            }))
                          }
                          aria-expanded={noteOpen}
                          aria-label={hasNote ? "Edit note" : "Add note"}
                          title={hasNote ? "Edit note" : "Add note"}
                        >
                          <FiMessageSquare />
                        </button>
                      </div>

                      <div
                        className="att-seg"
                        role="radiogroup"
                        aria-label={`Attendance for ${getFullName(student)}`}
                      >
                        {STATUSES.map(({ value, key, icon: Icon }) => (
                          <button
                            key={value}
                            type="button"
                            role="radio"
                            aria-checked={current === value}
                            className={`att-seg-btn ${key} ${
                              current === value ? "selected" : ""
                            }`}
                            disabled={!canManageAttendance || saving}
                            onClick={() => setStatus(student._id, value)}
                            title={value}
                          >
                            <Icon />
                            <span>{value}</span>
                          </button>
                        ))}
                      </div>

                      {noteOpen && (
                        <div className="att-note">
                          <input
                            type="text"
                            value={remarks[student._id] || ""}
                            placeholder="Short note (optional)"
                            maxLength={500}
                            disabled={!canManageAttendance || saving}
                            onChange={(event) =>
                              setRemark(student._id, event.target.value)
                            }
                          />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
           
          </section>
        </>
      )}

      

      {/* ---------- Sticky save bar ---------- */}
      {canManageAttendance && hasSelection && !loading && students.length > 0 && (
        <div className={`att-savebar ${pendingStudents.length ? "dirty" : "clean"}`}>
          <div className="att-savebar-info">
            {saving ? (
              <>
                <FiRefreshCw className="att-spin" />
                <span>
                  Saving {progress.done} / {progress.total}...
                </span>
              </>
            ) : counts.Unmarked > 0 ? (
              <>
                <FiAlertCircle />
                <span>{counts.Unmarked} student(s) not marked yet</span>
              </>
            ) : pendingStudents.length ? (
              <>
                <FiAlertCircle />
                <span>
                  {pendingStudents.length} change
                  {pendingStudents.length > 1 ? "s" : ""} to save
                </span>
              </>
            ) : (
              <>
                <FiCheckCircle />
                <span>All attendance is saved</span>
              </>
            )}
          </div>

          <button
            type="button"
            className="themebtn"
            onClick={handleSave}
            disabled={saving || loading || !pendingStudents.length}
          >
            <FiSave />
            {saving ? "Saving..." : "Save Attendance"}
          </button>
        </div>
      )}
    </div>
  );
};

export default Attendance;