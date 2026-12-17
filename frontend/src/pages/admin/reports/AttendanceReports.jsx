import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  FiPrinter,
  FiRefreshCw,
  FiChevronLeft,
  FiChevronRight,
  FiX,
  FiSearch,
  FiChevronDown,
} from "react-icons/fi";

import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

import { FaUserClock, FaUserMinus, FaUserTimes } from "react-icons/fa";
import { FaUserCheck } from "react-icons/fa6";
import { FaFilePdf } from "react-icons/fa";
import { RiFileExcel2Line } from "react-icons/ri";
import { MdDateRange, MdOutlineGraphicEq } from "react-icons/md";

import { getAttendanceReport } from "../../../services/attendanceReportService";
import { getCourses } from "../../../services/courseService";
import { getBatches } from "../../../services/batchService";

import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";

import {
  fetchAllReportPages,
  getResponseData,
} from "../../../utils/fetchAllReportPages";

import { getAssetUrl } from "../../../utils/assetUrl";

import "../../../styles/AttendanceReports.css";
import React from "react";

const STATUSES = ["Present", "Absent", "Leave", "Late"];

const INITIAL_FILTERS = {
  from: "",
  to: "",
  course_id: "",
  batch_id: "",
  student_search: "",
  status: "",
};

const INITIAL_SUMMARY = {
  totalRecords: 0,
  present: 0,
  absent: 0,
  leave: 0,
  late: 0,
  attendancePercentage: 0,
};

const INITIAL_REPORT = {
  summary: INITIAL_SUMMARY,
  statusBreakdown: [],
  studentBreakdown: [],
  courseBreakdown: [],
  batchBreakdown: [],
  records: [],
  pagination: {
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 0,
  },
};

const cleanFilters = (values = {}) =>
  Object.fromEntries(
    Object.entries(values).filter(
      ([, value]) =>
        value !== "" &&
        value !== null &&
        value !== undefined
    )
  );

const formatDate = (value) => {
  if (!value) return "-";

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? "-"
    : date.toLocaleDateString("en-IN");
};

const formatDateLong = (value) => {
  if (!value) return { date: "-", day: "" };

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return { date: "-", day: "" };

  return {
    date: date.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }),
    day: date.toLocaleDateString("en-IN", { weekday: "long" }),
  };
};

const formatPercentage = (value) =>
  `${Number(value || 0).toFixed(2)}%`;

const getStudentName = (student) => {
  if (!student) return "-";

  return (
    [student.firstName, student.surname, student.lastName]
      .filter(Boolean)
      .join(" ")
      .trim() ||
    student.name ||
    "-"
  );
};

const getId = (value) =>
  typeof value === "object" && value !== null
    ? value._id || ""
    : value || "";

const getPercentageClass = (value) => {
  const percentage = Number(value) || 0;

  if (percentage <= 20) return "progress-red";
  if (percentage <= 50) return "progress-orange";
  if (percentage <= 80) return "progress-yellow";

  return "progress-green";
};

const getPercentageTextClass = (value) => {
  const percentage = Number(value) || 0;

  if (percentage <= 20) return "progress-text-red";
  if (percentage <= 50) return "progress-text-orange";
  if (percentage <= 80) return "progress-text-yellow";

  return "progress-text-green";
};

const getInitials = (student) => {
  const initials = [
    student?.firstName?.trim()?.[0],
    student?.surname?.trim()?.[0],
  ]
    .filter(Boolean)
    .join("")
    .toUpperCase();

  if (initials) return initials;

  return (
    getStudentName(student)
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join("")
      .toUpperCase() || "S"
  );
};

// --------------------------------------------------
// Searchable student dropdown (name / roll number)
// --------------------------------------------------

const StudentSearchSelect = ({
  id,
  students,
  value,
  onChange,
  placeholder = "Search by name or roll number...",
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const wrapRef = useRef(null);
  const listRef = useRef(null);

  const selected = useMemo(
    () =>
      students.find(
        (item) => String(item.studentId) === String(value)
      ) || null,
    [students, value]
  );

  const selectedLabel = selected
    ? `${getStudentName(selected)}${
        selected.rollNo ? ` (${selected.rollNo})` : ""
      }`
    : "";

  useEffect(() => {
    const handleOutside = (event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutside);

    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const filtered = useMemo(() => {
    const tokens = query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    if (!tokens.length) return students;

    return students.filter((item) => {
      const haystack = `${getStudentName(item)} ${
        item.rollNo || ""
      }`.toLowerCase();

      return tokens.every((token) => haystack.includes(token));
    });
  }, [students, query]);

  useEffect(() => {
    if (!open) return;

    listRef.current?.children?.[activeIndex]?.scrollIntoView({
      block: "nearest",
    });
  }, [activeIndex, open]);

  const choose = (student) => {
    onChange(student.studentId);
    setOpen(false);
    setQuery("");
  };

  const handleKeyDown = (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) =>
        Math.min(index + 1, Math.max(filtered.length - 1, 0))
      );
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();

      if (open && filtered[activeIndex]) {
        choose(filtered[activeIndex]);
      }
    } else if (event.key === "Escape") {
      setOpen(false);
      event.currentTarget.blur();
    }
  };

  return (
    <div className="sss" ref={wrapRef}>

      <div className="sss-input-wrap input-search">
        <FiSearch className="sss-icon" />

        <input
          id={id}
          type="text"
          autoComplete="off"
          value={open ? query : selectedLabel}
          placeholder={open && selectedLabel ? selectedLabel : placeholder}
          onFocus={() => {
            setOpen(true);
            setQuery("");
            setActiveIndex(0);
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
        />
      </div>

      {open && (
        <ul className="sss-list" ref={listRef}>
          {!filtered.length ? (
            <li className="sss-empty">
              No student found for "{query}"
            </li>
          ) : (
            filtered.map((item, index) => (
              <li
                key={item.studentId}
                className={`sss-item ${
                  index === activeIndex ? "active" : ""
                } ${
                  String(item.studentId) === String(value) ? "selected" : ""
                }`}
                onMouseEnter={() => setActiveIndex(index)}
                onMouseDown={(event) => {
                  event.preventDefault();
                  choose(item);
                }}
              >
                <span className="sss-avatar">{getInitials(item)}</span>

                <span className="sss-text">
                  <strong>{getStudentName(item)}</strong>
                  <small>Roll No: {item.rollNo || "—"}</small>
                </span>

                <span
                  className={`sss-pct ${getPercentageTextClass(
                    item.attendancePercentage
                  )}`}
                >
                  {Number(item.attendancePercentage || 0).toFixed(0)}%
                </span>
              </li>
            ))
          )}
        </ul>
      )}

    </div>
  );
};

// --------------------------------------------------
// Single student - full month calendar panel
// --------------------------------------------------

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const STATUS_META = {
  Present: { cls: "present", short: "P" },
  Absent: { cls: "absent", short: "A" },
  Leave: { cls: "leave", short: "L" },
  Late: { cls: "late", short: "Late" },
};

// Ek din me multiple records ho to sabse important status dikhao
const STATUS_PRIORITY = ["Absent", "Leave", "Late", "Present"];

const pad = (n) => String(n).padStart(2, "0");

const toDateKey = (date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

const toMonthValue = (date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;

const formatDayLabel = (key) => {
  const [y, m, d] = key.split("-").map(Number);

  return new Date(y, m - 1, d).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
  });
};

const StudentMonthDetail = ({
  students,
  selectedStudentId,
  onSelectStudent,
  baseFilters,
  onClose,
}) => {
  const [month, setMonth] = useState(
    baseFilters.from
      ? baseFilters.from.slice(0, 7)
      : toMonthValue(new Date())
  );

  const [monthRecords, setMonthRecords] = useState([]);
  const [monthLoading, setMonthLoading] = useState(false);
  const [issuesOpen, setIssuesOpen] = useState(false);

  const student = useMemo(
    () =>
      students.find(
        (item) => String(item.studentId) === String(selectedStudentId)
      ) || null,
    [students, selectedStudentId]
  );

  // Us student ka poora mahina fetch karo
  useEffect(() => {
    if (!student) {
      setMonthRecords([]);
      return undefined;
    }

    let cancelled = false;

    const loadMonth = async () => {
      setMonthLoading(true);

      try {
        const [year, mon] = month.split("-").map(Number);
        const lastDay = new Date(year, mon, 0).getDate();

        const monthFilters = {
          from: `${month}-01`,
          to: `${month}-${pad(lastDay)}`,
          student_search: student.rollNo || getStudentName(student),
        };

        if (baseFilters.course_id) {
          monthFilters.course_id = baseFilters.course_id;
        }

        if (baseFilters.batch_id) {
          monthFilters.batch_id = baseFilters.batch_id;
        }

        const { rows } = await fetchAllReportPages({
          fetchPage: getAttendanceReport,
          filters: monthFilters,
          recordsKey: "records",
        });

        if (cancelled) return;

        // Search galat student na laye, isliye exact ID se filter
        setMonthRecords(
          (rows || []).filter(
            (row) =>
              String(getId(row.student_id)) === String(student.studentId)
          )
        );
      } catch (err) {
        if (!cancelled) {
          notification.error(err?.message || getApiErrorMessage(err));
          setMonthRecords([]);
        }
      } finally {
        if (!cancelled) setMonthLoading(false);
      }
    };

    loadMonth();

    return () => {
      cancelled = true;
    };
  }, [student, month, baseFilters.course_id, baseFilters.batch_id]);

  // Date-wise records
  const dayMap = useMemo(() => {
    const map = {};

    monthRecords.forEach((record) => {
      const date = new Date(record.attendance_date);

      if (Number.isNaN(date.getTime())) return;

      const key = toDateKey(date);

      (map[key] = map[key] || []).push(record);
    });

    return map;
  }, [monthRecords]);

  // Date-wise final status
  const dayStatus = useMemo(() => {
    const result = {};

    Object.keys(dayMap).forEach((key) => {
      const list = dayMap[key];

      result[key] =
        STATUS_PRIORITY.find((status) =>
          list.some((record) => record.status === status)
        ) || list[0].status;
    });

    return result;
  }, [dayMap]);

  const stats = useMemo(() => {
    const count = { Present: 0, Absent: 0, Leave: 0, Late: 0 };

    Object.values(dayStatus).forEach((status) => {
      if (status in count) count[status] += 1;
    });

    const total =
      count.Present + count.Absent + count.Leave + count.Late;

    // Late student aaya hua mana gaya hai
    const percentage = total
      ? ((count.Present + count.Late) / total) * 100
      : 0;

    return { ...count, total, percentage };
  }, [dayStatus]);

  const calendarCells = useMemo(() => {
    const [year, mon] = month.split("-").map(Number);
    const firstWeekday = new Date(year, mon - 1, 1).getDay();
    const daysInMonth = new Date(year, mon, 0).getDate();

    const cells = [];

    for (let i = 0; i < firstWeekday; i += 1) cells.push(null);

    for (let day = 1; day <= daysInMonth; day += 1) {
      const key = `${month}-${pad(day)}`;

      cells.push({
        day,
        key,
        status: dayStatus[key] || null,
        weekday: new Date(year, mon - 1, day).getDay(),
        remarks: (dayMap[key] || [])
          .map((record) => record.remarks)
          .filter(Boolean),
      });
    }

    return cells;
  }, [month, dayMap, dayStatus]);

  // Sirf Absent / Leave / Late wale din
  const problemDays = useMemo(
    () =>
      Object.keys(dayStatus)
        .sort()
        .filter((key) => dayStatus[key] !== "Present")
        .map((key) => ({
          key,
          status: dayStatus[key],
          remarks: dayMap[key]
            .map((record) => record.remarks)
            .filter(Boolean)
            .join(", "),
          course: dayMap[key][0]?.course_id?.courseTitle,
          batch: dayMap[key][0]?.batch_id?.batch_name,
        })),
    [dayMap, dayStatus]
  );

  const shiftMonth = (delta) => {
    const [year, mon] = month.split("-").map(Number);
    setMonth(toMonthValue(new Date(year, mon - 1 + delta, 1)));
  };

  const monthLabel = useMemo(() => {
    const [year, mon] = month.split("-").map(Number);

    return new Date(year, mon - 1, 1).toLocaleDateString("en-IN", {
      month: "long",
      year: "numeric",
    });
  }, [month]);

  const pctClass =
    stats.percentage <= 50
      ? "sad-pct-red"
      : stats.percentage <= 80
      ? "sad-pct-yellow"
      : "sad-pct-green";

  return (
    <section className="common-card sad-card" id="student-attendance-detail">

      <div className="cardbody">
        <div className="sad-top">

        <div className="input-search">
          <StudentSearchSelect
            id="sad-student"
            students={students}
            value={selectedStudentId}
            onChange={onSelectStudent}
          />
        </div>

       <div className="sd-bar-actions">

            <div className="sd-month">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                title="Previous month"
              >
                <FiChevronLeft />
              </button>

              <input
                type="month"
                value={month}
                onChange={(event) =>
                  event.target.value && setMonth(event.target.value)
                }
                aria-label="Select month"
              />

              <button
                type="button"
                onClick={() => shiftMonth(1)}
                title="Next month"
              >
                <FiChevronRight />
              </button>
            </div>

            <button
              type="button"
              className="sd-close"
              onClick={onClose}
              title="Close"
              aria-label="Close student detail"
            >
              <FiX />
            </button>

          </div>

      </div>

      {!student ? (
        <div className="attendance-report-state">
          Please select a student.
        </div>
      ) : (
        <>
          <div className="sad-profile">

            <div className="sad-profile-left">

              {student.profileImage ? (
                <img
                  className="sad-avatar"
                  src={getAssetUrl(student.profileImage)}
                  alt={getStudentName(student)}
                  onError={(event) => {
                    event.currentTarget.style.display = "none";
                  }}
                />
              ) : (
                <div className="sad-avatar sad-avatar-fallback">
                  {getInitials(student)}
                </div>
              )}

              <div>
                <h3>{getStudentName(student)}</h3>
                <p>Roll No: {student.rollNo || "—"}</p>
                <p className="sad-month-label">{monthLabel}</p>
              </div>

            </div>

            <div className={`sad-big-pct ${pctClass}`}>
              <strong>{stats.percentage.toFixed(0)}%</strong>
              <span>Attendance</span>
            </div>

          </div>

          <div className="sad-tiles">
            <div className="sad-tile total">
              <strong>{stats.total}</strong>
              <span>Total Days</span>
            </div>

            <div className="sad-tile present">
              <strong>{stats.Present}</strong>
              <span>Present</span>
            </div>

            <div className="sad-tile absent">
              <strong>{stats.Absent}</strong>
              <span>Absent</span>
            </div>

            <div className="sad-tile leave">
              <strong>{stats.Leave}</strong>
              <span>Leave</span>
            </div>

            <div className="sad-tile late">
              <strong>{stats.Late}</strong>
              <span>Late</span>
            </div>
          </div>

          {monthLoading ? (
            <div className="attendance-report-state">
              Loading {monthLabel} attendance...
            </div>
          ) : !stats.total ? (
            <div className="attendance-report-state">
              No attendance record found for {monthLabel}.
            </div>
          ) : (
            <>
              <div className="pc">

  <div className="pc-head">
    <h4>Attendance Calendar</h4>
    <span>{monthLabel} · hover a day for remarks</span>
  </div>

  <div className="pc-grid">

    {WEEKDAYS.map((dayName) => (
      <div
        key={dayName}
        className={`pc-weekday ${dayName === "Sun" ? "sun" : ""}`}
      >
        {dayName}
      </div>
    ))}

    {calendarCells.map((cell, index) => {
      if (!cell) {
        return <div key={`lead-${index}`} className="pc-cell pc-empty" />;
      }

      const meta = cell.status ? STATUS_META[cell.status] : null;
      const isToday = cell.key === toDateKey(new Date());

      return (
        <div
          key={cell.key}
          className={`pc-cell ${meta ? meta.cls : "none"} ${
            cell.weekday === 0 ? "off" : ""
          } ${isToday ? "today" : ""}`}
          title={`${formatDayLabel(cell.key)} - ${
            cell.status || "No record"
          }${
            cell.remarks.length
              ? `\nRemarks: ${cell.remarks.join(", ")}`
              : ""
          }`}
        >
          <span className="pc-date">{cell.day}</span>

          {meta ? (
            <span className={`pc-pill ${meta.cls}`}>
              <i />
              <em>{cell.status}</em>
            </span>
          ) : cell.weekday === 0 ? (
            <span className="pc-off">Weekly off</span>
          ) : null}

          {cell.remarks.length > 0 && (
            <span className="pc-note" aria-hidden="true" />
          )}
        </div>
      );
    })}

    {Array.from({
      length: (7 - (calendarCells.length % 7)) % 7,
    }).map((_, index) => (
      <div key={`trail-${index}`} className="pc-cell pc-empty" />
    ))}

  </div>

  <div className="pc-legend">
    <span className="present"><i /> Present <b>{stats.Present}</b></span>
    <span className="absent"><i /> Absent <b>{stats.Absent}</b></span>
    <span className="leave"><i /> Leave <b>{stats.Leave}</b></span>
    <span className="late"><i /> Late <b>{stats.Late}</b></span>
    <span className="note"><i /> Has remarks</span>
  </div>

</div>

              

             <div className={`sad-issues ${issuesOpen ? "open" : ""}`}>

  <button
    type="button"
    className="sad-issues-toggle"
    onClick={() => setIssuesOpen((open) => !open)}
    aria-expanded={issuesOpen}
  >
    <span className="sad-issues-title">
      Absent / Leave / Late days{" "}
      <small>({problemDays.length})</small>
    </span>

    <FiChevronDown className="sad-issues-chevron" />
  </button>

  {issuesOpen && (
    <div className="sad-issues-body">
      {!problemDays.length ? (
        <p className="sad-good">
          No absent, leave or late day this month - full attendance!
        </p>
      ) : (
        <ul>
          {problemDays.map((day) => (
            <li key={day.key}>
              <span className="sad-issue-date">
                {formatDayLabel(day.key)}
              </span>

              <span
                className={`attendance-report-status ${day.status.toLowerCase()}`}
              >
                {day.status}
              </span>

              <span className="sad-issue-note">
                {[day.course, day.batch].filter(Boolean).join(" · ")}
                {day.remarks ? ` - ${day.remarks}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )}

</div>
            </>
          )}
        </>
      )}
      </div>

    </section>
  );
};

const AttendanceReports = () => {
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState(INITIAL_FILTERS);

  const [options, setOptions] = useState({
    courses: [],
    batches: [],
  });

  const [report, setReport] = useState(INITIAL_REPORT);

  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [error, setError] = useState("");

  // Jis student ka poora mahina dikhana hai
  const [selectedStudentId, setSelectedStudentId] = useState("");

  const openStudentDetail = (studentId) => {
    if (!studentId) return;

    setSelectedStudentId(studentId);

    setTimeout(() => {
      document
        .getElementById("student-attendance-detail")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 50);
  };

  // --------------------------------------------------
  // Available batches based on selected course
  // --------------------------------------------------

  const availableBatches = useMemo(() => {
    if (!filters.course_id) {
      return options.batches;
    }

    return options.batches.filter((batch) => {
      const courseId =
        getId(batch.course_id) || getId(batch.course);

      return String(courseId) === String(filters.course_id);
    });
  }, [filters.course_id, options.batches]);

  // --------------------------------------------------
  // Load course and batch dropdown options
  // --------------------------------------------------

  const loadOptions = useCallback(async () => {
    setOptionsLoading(true);

    try {
      const [courseResponse, batchResponse] = await Promise.all([
        getCourses({ limit: 100 }),
        getBatches({ limit: 100 }),
      ]);

      const courseData = getResponseData(courseResponse);
      const batchData = getResponseData(batchResponse);

      const courses = Array.isArray(courseData)
        ? courseData
        : courseData?.courses || courseData?.records || [];

      const batches = Array.isArray(batchData)
        ? batchData
        : batchData?.batches || batchData?.records || [];

      setOptions({
        courses,
        batches,
      });
    } catch (err) {
      notification.error(getApiErrorMessage(err));
    } finally {
      setOptionsLoading(false);
    }
  }, []);

  // --------------------------------------------------
  // Load attendance report
  // --------------------------------------------------

  const loadReport = useCallback(
    async (currentFilters, currentPage = 1) => {
      setLoading(true);
      setError("");

      try {
        const response = await getAttendanceReport({
          ...cleanFilters(currentFilters),
          page: currentPage,
          limit: 10,
        });

        const data = getResponseData(response);

        setReport({
          ...INITIAL_REPORT,
          ...data,

          summary: {
            ...INITIAL_SUMMARY,
            ...(data.summary || {}),
          },

          statusBreakdown: Array.isArray(data.statusBreakdown)
            ? data.statusBreakdown
            : [],

          studentBreakdown: Array.isArray(data.studentBreakdown)
            ? data.studentBreakdown
            : [],

          courseBreakdown: Array.isArray(data.courseBreakdown)
            ? data.courseBreakdown
            : [],

          batchBreakdown: Array.isArray(data.batchBreakdown)
            ? data.batchBreakdown
            : [],

          records: Array.isArray(data.records)
            ? data.records
            : [],

          pagination: {
            ...INITIAL_REPORT.pagination,
            ...(data.pagination || {}),
          },
        });

        return true;
      } catch (err) {
        const message = getApiErrorMessage(err);

        setError(message);
        notification.error(message);

        return false;
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // --------------------------------------------------
  // Initial options
  // --------------------------------------------------

  useEffect(() => {
    loadOptions();
  }, [loadOptions]);

  // --------------------------------------------------
  // Fetch only when applied filters or page changes
  // --------------------------------------------------

  useEffect(() => {
    loadReport(appliedFilters, page);
  }, [loadReport, appliedFilters, page]);

  // --------------------------------------------------
  // Filter handlers
  // --------------------------------------------------

  const handleChange = (event) => {
    const { name, value } = event.target;

    setFilters((previous) => ({
      ...previous,
      [name]: value,
      ...(name === "course_id" ? { batch_id: "" } : {}),
    }));
  };

  const handleApply = () => {
    if (filters.from && filters.to && filters.from > filters.to) {
      notification.warning(
        "'From' date cannot be after 'To' date."
      );
      return;
    }

    const nextFilters = {
      ...filters,
      student_search: filters.student_search.trim(),
    };

    setError("");
    setPage(1);
    setAppliedFilters(nextFilters);
  };

  const handleReset = () => {
    setFilters(INITIAL_FILTERS);
    setAppliedFilters(INITIAL_FILTERS);
    setPage(1);
    setError("");
    setSelectedStudentId("");
  };

  // History table ke upar ke quick status buttons
  const handleQuickStatus = (status) => {
    setFilters((previous) => ({ ...previous, status }));
    setAppliedFilters((previous) => ({ ...previous, status }));
    setPage(1);
  };

  const canOpenStudent = (studentId) =>
    Boolean(studentId) &&
    report.studentBreakdown.some(
      (item) => String(item.studentId) === String(studentId)
    );

  const handleRefresh = () => {
    loadReport(appliedFilters, page);
  };

  // --------------------------------------------------
  // Current report data
  // --------------------------------------------------

  const summary = report.summary || INITIAL_SUMMARY;
  const records = report.records || [];
  const pagination = report.pagination || INITIAL_REPORT.pagination;

  // --------------------------------------------------
  // Fetch ALL pages for exports
  // --------------------------------------------------

  const getExportData = async () => {
    return fetchAllReportPages({
      fetchPage: getAttendanceReport,
      filters: cleanFilters(appliedFilters),
      recordsKey: "records",
    });
  };

  // --------------------------------------------------
  // Excel row formatter
  // --------------------------------------------------

  const buildAttendanceRows = (allRecords) => {
    return allRecords.map((record, index) => ({
      "S.No.": index + 1,
      "Attendance Date": formatDate(record.attendance_date),
      "Roll No": record.student_id?.rollNo || "-",
      "Student Name": getStudentName(record.student_id),
      "Father Name": record.student_id?.fatherName || "-",
      Mobile: record.student_id?.mobile || "-",
      Course: record.course_id?.courseTitle || "-",
      Batch: record.batch_id?.batch_name || "-",
      Status: record.status || "-",
      Remarks: record.remarks || "",
      "Marked By": record.marked_by?.name || "-",
    }));
  };

  // --------------------------------------------------
  // Export Excel
  // --------------------------------------------------

  const exportExcel = async () => {
    if (loading || exporting || !pagination.total) return;

    setExporting(true);

    const toastId = notification.loading(
      "Preparing complete attendance Excel report..."
    );

    try {
      const {
        rows: allRecords,
        summary: exportSummary,
      } = await getExportData();

      if (!allRecords.length) {
        notification.dismiss(toastId);
        notification.info(
          "No attendance records match the applied filters."
        );
        return;
      }

      const workbook = XLSX.utils.book_new();

      const exportSummaryData = {
        ...INITIAL_SUMMARY,
        ...(exportSummary || {}),
      };

      const summaryRows = [
        {
          Metric: "Total Records",
          Value: Number(exportSummaryData.totalRecords || 0),
        },
        {
          Metric: "Present",
          Value: Number(exportSummaryData.present || 0),
        },
        {
          Metric: "Absent",
          Value: Number(exportSummaryData.absent || 0),
        },
        {
          Metric: "Leave",
          Value: Number(exportSummaryData.leave || 0),
        },
        {
          Metric: "Late",
          Value: Number(exportSummaryData.late || 0),
        },
        {
          Metric: "Attendance Percentage",
          Value: Number(exportSummaryData.attendancePercentage || 0),
        },
        {
          Metric: "Exported Records",
          Value: allRecords.length,
        },
      ];

      const studentRows = report.studentBreakdown.map((student) => ({
        "Roll No": student.rollNo || "-",
        "Student Name": getStudentName(student),
        "Total Records": Number(student.totalRecords || 0),
        Present: Number(student.present || 0),
        Absent: Number(student.absent || 0),
        Leave: Number(student.leave || 0),
        Late: Number(student.late || 0),
        "Attendance Percentage": Number(
          student.attendancePercentage || 0
        ),
      }));

      const courseRows = report.courseBreakdown.map((item) => ({
        Course: item.courseTitle || "-",
        "Total Records": Number(item.totalRecords || 0),
        Present: Number(item.present || 0),
        "Attendance Percentage": Number(
          item.attendancePercentage || 0
        ),
      }));

      const batchRows = report.batchBreakdown.map((item) => ({
        Batch: item.batchName || "-",
        "Total Records": Number(item.totalRecords || 0),
        Present: Number(item.present || 0),
        "Attendance Percentage": Number(
          item.attendancePercentage || 0
        ),
      }));

      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.json_to_sheet(
          buildAttendanceRows(allRecords)
        ),
        "Attendance Records"
      );

      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.json_to_sheet(summaryRows),
        "Summary"
      );

      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.json_to_sheet(studentRows),
        "Student Breakdown"
      );

      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.json_to_sheet(courseRows),
        "Course Breakdown"
      );

      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.json_to_sheet(batchRows),
        "Batch Breakdown"
      );

      XLSX.writeFile(
        workbook,
        `attendance-report-${new Date().toISOString().slice(0, 10)}.xlsx`
      );

      notification.dismiss(toastId);

      notification.success(
        `Excel report exported successfully (${allRecords.length} records).`
      );
    } catch (err) {
      notification.dismiss(toastId);

      notification.error(
        err?.message || getApiErrorMessage(err)
      );
    } finally {
      setExporting(false);
    }
  };

  // --------------------------------------------------
  // Export PDF
  // --------------------------------------------------

  const exportPDF = async () => {
    if (loading || exporting || !pagination.total) return;

    setExporting(true);

    const toastId = notification.loading(
      "Preparing complete attendance PDF report..."
    );

    try {
      const {
        rows: allRecords,
        summary: exportSummary,
      } = await getExportData();

      if (!allRecords.length) {
        notification.dismiss(toastId);
        notification.info(
          "No attendance records match the applied filters."
        );
        return;
      }

      const exportSummaryData = {
        ...INITIAL_SUMMARY,
        ...(exportSummary || {}),
      };

      const doc = new jsPDF({
        orientation: "landscape",
        unit: "mm",
        format: "a4",
      });

      doc.setFontSize(16);
      doc.text("Attendance Report", 14, 15);

      doc.setFontSize(9);

      doc.text(
        `Generated: ${new Date().toLocaleString("en-IN")}`,
        14,
        22
      );

      const filterLabels = [
        appliedFilters.from
          ? `From: ${appliedFilters.from}`
          : "",

        appliedFilters.to
          ? `To: ${appliedFilters.to}`
          : "",

        appliedFilters.student_search
          ? `Student: ${appliedFilters.student_search}`
          : "",

        appliedFilters.status
          ? `Status: ${appliedFilters.status}`
          : "",
      ].filter(Boolean);

      if (filterLabels.length) {
        doc.text(filterLabels.join(" | "), 14, 28);
      }

      autoTable(doc, {
        startY: filterLabels.length ? 34 : 29,

        head: [[
          "Date",
          "Roll No",
          "Student",
          "Course",
          "Batch",
          "Status",
          "Remarks",
        ]],

        body: allRecords.map((record) => [
          formatDate(record.attendance_date),
          record.student_id?.rollNo || "-",
          getStudentName(record.student_id),
          record.course_id?.courseTitle || "-",
          record.batch_id?.batch_name || "-",
          record.status || "-",
          record.remarks || "-",
        ]),

        styles: {
          fontSize: 8,
          cellPadding: 2.5,
          overflow: "linebreak",
        },

        headStyles: {
          fontSize: 8,
        },

        margin: {
          left: 10,
          right: 10,
        },
      });

      let summaryY = (doc.lastAutoTable?.finalY || 40) + 9;

      if (summaryY > 180) {
        doc.addPage();
        summaryY = 20;
      }

      doc.setFontSize(10);

      doc.text(
        `Total Records: ${exportSummaryData.totalRecords || 0}`,
        14,
        summaryY
      );

      doc.text(
        `Present: ${exportSummaryData.present || 0}`,
        75,
        summaryY
      );

      doc.text(
        `Absent: ${exportSummaryData.absent || 0}`,
        120,
        summaryY
      );

      doc.text(
        `Leave: ${exportSummaryData.leave || 0}`,
        165,
        summaryY
      );

      doc.text(
        `Late: ${exportSummaryData.late || 0}`,
        205,
        summaryY
      );

      doc.text(
        `Attendance Percentage: ${Number(
          exportSummaryData.attendancePercentage || 0
        ).toFixed(2)}%`,
        14,
        summaryY + 7
      );

      doc.save(
        `attendance-report-${new Date().toISOString().slice(0, 10)}.pdf`
      );

      notification.dismiss(toastId);

      notification.success(
        `PDF report exported successfully (${allRecords.length} records).`
      );
    } catch (err) {
      notification.dismiss(toastId);

      notification.error(
        err?.message || getApiErrorMessage(err)
      );
    } finally {
      setExporting(false);
    }
  };

  // --------------------------------------------------
  // Render
  // --------------------------------------------------

  return (
    <div className="attendance-reports-page">

      <div className="page-header">
        <div>
          <h1>Attendance Report</h1>
        </div>
      </div>

      {error && (
        <div className="attendance-report-alert" role="alert">
          {error}
        </div>
      )}

      {/* Summary Cards */}

      {/* <section className="attendance-report-summary-grid">

        <div className="dashboard-stat-card card-success">
          <div className="stat-card-top">
            <div className="stat-icon stat-icon-success">
              <FaUserCheck />
            </div>
          </div>

          <div className="stat-card-body">
            <span className="stat-card-title">Present</span>
            <strong className="stat-card-value">
              {summary.present || 0}
            </strong>
          </div>
        </div>

        <div className="dashboard-stat-card card-danger">
          <div className="stat-card-top">
            <div className="stat-icon stat-icon-danger">
              <FaUserTimes />
            </div>
          </div>

          <div className="stat-card-body">
            <span className="stat-card-title">Absent</span>
            <strong className="stat-card-value">
              {summary.absent || 0}
            </strong>
          </div>
        </div>

        <div className="dashboard-stat-card card-bluewarning">
          <div className="stat-card-top">
            <div className="stat-icon stat-icon-bluewarning">
              <FaUserMinus />
            </div>
          </div>

          <div className="stat-card-body">
            <span className="stat-card-title">Leave</span>
            <strong className="stat-card-value">
              {summary.leave || 0}
            </strong>
          </div>
        </div>

        <div className="dashboard-stat-card card-warning">
          <div className="stat-card-top">
            <div className="stat-icon stat-icon-warning">
              <FaUserClock />
            </div>
          </div>

          <div className="stat-card-body">
            <span className="stat-card-title">Late</span>
            <strong className="stat-card-value">
              {summary.late || 0}
            </strong>
          </div>
        </div>

        <div className="dashboard-stat-card card-purple">
          <div className="stat-card-top">
            <div className="stat-icon stat-icon-purple">
              <MdOutlineGraphicEq />
            </div>
          </div>

          <div className="stat-card-body">
            <span className="stat-card-title">
              Attendance Percentage
            </span>

            <strong className="stat-card-value">
              {formatPercentage(summary.attendancePercentage)}
            </strong>
          </div>
        </div>

      </section> */}

      {/* Filters */}

      <div className="common-card-filters">

        <div className="input-search noicon">
          <label htmlFor="attendance-from-date">
            From Date
          </label>


          <input
            id="attendance-from-date"
            type="date"
            name="from"
            value={filters.from}
            max={filters.to || undefined}
            onChange={handleChange}
          />
        </div>

        <div className="input-search noicon">
          <label htmlFor="attendance-to-date">
            To Date
          </label>

          <input
            id="attendance-to-date"
            type="date"
            name="to"
            value={filters.to}
            min={filters.from || undefined}
            onChange={handleChange}
          />
        </div>

        <div className="input-search">
          <label htmlFor="attendance-course">
            Course
          </label>

          <select
            id="attendance-course"
            name="course_id"
            value={filters.course_id}
            onChange={handleChange}
            disabled={optionsLoading}
          >
            <option value="">All Courses</option>

            {options.courses.map((course) => (
              <option key={course._id} value={course._id}>
                {course.courseTitle || course.title || "Untitled Course"}
              </option>
            ))}
          </select>
        </div>

        <div className="input-search">
          <label htmlFor="attendance-batch">
            Batch
          </label>

          <select
            id="attendance-batch"
            name="batch_id"
            value={filters.batch_id}
            onChange={handleChange}
            disabled={optionsLoading}
          >
            <option value="">All Batches</option>

            {availableBatches.map((batch) => (
              <option key={batch._id} value={batch._id}>
                {batch.batch_name || batch.batchName || "Untitled Batch"}
              </option>
            ))}
          </select>
        </div>

        {/* Student text search */}

        <div className="input-search">
          <label htmlFor="attendance-student-search">
            Student Details
          </label>
 <FiSearch />
          <input
            id="attendance-student-search"
            type="text"
            name="student_search"
            value={filters.student_search}
            onChange={handleChange}
            placeholder="Search name, roll no, mobile, email..."
            maxLength={100}
            autoComplete="off"
          />
        </div>

        <div className="input-search">
          <label htmlFor="attendance-status">
            Attendance Status
          </label>

          <select
            id="attendance-status"
            name="status"
            value={filters.status}
            onChange={handleChange}
          >
            <option value="">All Statuses</option>

            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
        </div>

        <div className="student-filter-actions">
          <button
            type="button"
            className="themebtn"
            onClick={handleApply}
            disabled={loading}
          >
            Apply Filter
          </button>

          <button
            type="button"
            className="themebtn themebtnline"
            onClick={handleReset}
            disabled={loading}
          >
            <FiRefreshCw />
            Reset
          </button>
        </div>

      </div>

      {/* Quick student picker */}

      {!selectedStudentId && report.studentBreakdown.length > 0 && (
        <div className="common-card sad-quick-pick">

         

            <div className="panel-header">
                <div>
                  <h3>Student Attendance Months Wise </h3>
                  <p>Search by name or roll number to see the full month at a glance.</p>
                </div>

                 <div className="sad-picker sad-quick-search">
            <StudentSearchSelect
              id="sad-quick-student"
              students={report.studentBreakdown}
              value=""
              onChange={openStudentDetail}
            />
          </div>
            </div>
            

         
       

        </div>
      )}

      {/* Student month-wise detail */}

      {selectedStudentId && (
        <StudentMonthDetail
          students={report.studentBreakdown}
          selectedStudentId={selectedStudentId}
          onSelectStudent={setSelectedStudentId}
          baseFilters={appliedFilters}
          onClose={() => setSelectedStudentId("")}
        />
      )}

      {/* Attendance Records */}

      <section className="common-card">

        <div className="panel-header">
          <div>
            <h3>Attendance History</h3>
            <p>
              Day-wise attendance entries. Click a student's name to open
              their full month.
            </p>
          </div>

          <div className="attendance-report-export-actions">

            <button
              type="button"
              className="themebtn exceldownload"
              onClick={exportExcel}
              disabled={loading || exporting || !pagination.total}
            >
              <RiFileExcel2Line />
              {exporting ? "Preparing..." : "Excel"}
            </button>

            <button
              type="button"
              className="themebtn pdfdownload"
              onClick={exportPDF}
              disabled={loading || exporting || !pagination.total}
            >
              <FaFilePdf />
              {exporting ? "Preparing..." : "PDF"}
            </button>

            <button
              type="button"
              className="themebtn"
              onClick={() => window.print()}
              disabled={loading || exporting}
            >
              <FiPrinter />
              Print
            </button>

            <button
              type="button"
              className="themebtn"
              onClick={handleRefresh}
              disabled={loading || exporting}
              title="Refresh attendance report"
            >
              <FiRefreshCw />
            </button>

          </div>
        </div>

        <div className="history-chips">
          <span className="history-chips-label">Show:</span>

          {["", ...STATUSES].map((status) => (
            <button
              key={status || "all"}
              type="button"
              className={`history-chip ${status.toLowerCase() || "all"} ${
                (appliedFilters.status || "") === status ? "active" : ""
              }`}
              onClick={() => handleQuickStatus(status)}
              disabled={loading}
            >
              {status || "All"}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="attendance-report-state">
            Loading Attendance Reports...
          </div>
        ) : !records.length ? (
          <div className="attendance-report-state">
            No attendance records match the selected filters.
          </div>
        ) : (
          <div className="common-table-wrapper">
            <table className="common-table history-table">

              <thead>
                <tr>
                  <th>Date</th>
                  <th>Student/Roll No.</th>
                  <th>Status</th>
                  <th>Course / Batch</th>
                  <th>Remarks</th>
                </tr>
              </thead>

              <tbody>
                {records.map((record) => {
                  const status = (record.status || "").toLowerCase();
                  const when = formatDateLong(record.attendance_date);
                  const studentId = getId(record.student_id);
                  const clickable = canOpenStudent(studentId);

                  return (
                    <tr
                      key={record._id}
                      className={`history-row ${status}`}
                    >

                      <td>
                        <div className="history-date">
                          <strong>{when.date}</strong>
                          <span>{when.day}</span>
                        </div>
                      </td>

                      <td className="batch-name-cell">
                        <div className="student-name-cell">

                          <div className="student-avatar-wrapper">

                            {record.student_id?.profileImage && (
                              <img
                                alt={`${getStudentName(record.student_id)} profile`}
                                className="student-avatar"
                                src={getAssetUrl(record.student_id.profileImage)}
                                loading="lazy"
                                onError={(event) => {
                                  event.currentTarget.style.display = "none";

                                  const fallback =
                                    event.currentTarget.parentElement?.querySelector(
                                      ".attendance-avatar-fallback"
                                    );

                                  if (fallback) {
                                    fallback.style.display = "flex";
                                  }
                                }}
                              />
                            )}

                            <div
                              className="student-avatar attendance-avatar-fallback"
                              style={{
                                display: record.student_id?.profileImage
                                  ? "none"
                                  : "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontWeight: 700,
                                background: "#eaf0ff",
                                color: "#2457c5",
                              }}
                              aria-label={`${getStudentName(record.student_id)} initials`}
                            >
                              {getInitials(record.student_id)}
                            </div>

                          </div>

                          <div>
                            <strong
                              className={clickable ? "history-student-link" : ""}
                              onClick={
                                clickable
                                  ? () => openStudentDetail(studentId)
                                  : undefined
                              }
                            >
                              {getStudentName(record.student_id)}
                            </strong>

                            <label className="student-roll">
                              {record.student_id?.rollNo || "—"}
                            </label>
                          </div>

                        </div>
                      </td>

                      <td>
                        <span
                          className={`attendance-report-status history-status ${status}`}
                        >
                          {record.status || "-"}
                        </span>
                      </td>

                      <td>
                        <div className="history-course">
                          <strong>
                            {record.course_id?.courseTitle || "-"}
                          </strong>

                          <span className="batchtag">
                            {record.batch_id?.batch_name || "-"}
                          </span>
                        </div>
                      </td>

                      <td>
                        {record.remarks ? (
                          <span className="history-remarks">
                            {record.remarks}
                          </span>
                        ) : (
                          <span className="history-muted">—</span>
                        )}
                      </td>

                    </tr>
                  );
                })}
              </tbody>

            </table>
          </div>
        )}

        {/* Pagination */}

        <div className="attendance-report-pagination">

          <span>
            Showing{" "}
            {records.length
              ? (pagination.page - 1) * pagination.limit + 1
              : 0}
            {"–"}
            {(pagination.page - 1) * pagination.limit + records.length}
            {" of "}
            {pagination.total || 0}
          </span>

          <p>
            {pagination.total || 0} matching records
            {pagination.totalPages > 0
              ? ` · Page ${pagination.page} of ${pagination.totalPages}`
              : ""}
          </p>

          <div>
            <button
              type="button"
              className="attendance-report-secondary-button"
              disabled={
                loading ||
                exporting ||
                (pagination.page || 1) <= 1
              }
              onClick={() =>
                setPage((current) => Math.max(current - 1, 1))
              }
            >
              Previous
            </button>

            <button
              type="button"
              className="attendance-report-secondary-button"
              disabled={
                loading ||
                exporting ||
                (pagination.page || 1) >=
                  (pagination.totalPages || 1)
              }
              onClick={() =>
                setPage((current) =>
                  Math.min(
                    current + 1,
                    pagination.totalPages || 1
                  )
                )
              }
            >
              Next
            </button>
          </div>

        </div>

      </section>

      {/* Course-wise and Batch-wise Attendance */}

      <div className="twocolumn">

        {/* Course-wise */}

        <div className="common-card">

          <div className="panel-header">
            <div>
              <h3>Course-wise Attendance</h3>
              <p>
                Recorded attendance percentages grouped by course.
              </p>
            </div>
          </div>

          {!report.courseBreakdown.length ? (
            <div className="attendance-report-state">
              {loading
                ? "Loading course attendance..."
                : "No course breakdown available."}
            </div>
          ) : (
            <div className="course-attendance-list">

              {report.courseBreakdown.map((item) => {
                const percentage = Math.min(
                  100,
                  Math.max(
                    0,
                    Number(item.attendancePercentage) || 0
                  )
                );

                return (
                  <div
                    className="course-attendance-item"
                    key={item.courseId || item.courseTitle}
                  >

                    <div className="course-attendance-info">
                      <strong title={item.courseTitle || "Unnamed Course"}>
                        {item.courseTitle || "Unnamed Course"}
                      </strong>
                    </div>

                    <div
                      className="course-attendance-progress"
                      role="progressbar"
                      aria-label={`${item.courseTitle || "Course"} attendance`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={percentage}
                    >
                      <div
                        className={`course-attendance-progress-fill ${getPercentageClass(percentage)}`}
                        style={{
                          "--progress-width": `${percentage}%`,
                        }}
                      />
                    </div>

                    <strong
                      className={`course-attendance-percentage ${getPercentageTextClass(percentage)}`}
                    >
                      {formatPercentage(percentage)}
                    </strong>

                  </div>
                );
              })}

            </div>
          )}

        </div>

        {/* Batch-wise */}

        <div className="common-card">

          <div className="panel-header">
            <div>
              <h3>Batch-wise Attendance</h3>
              <p>
                Recorded attendance percentages grouped by batch.
              </p>
            </div>
          </div>

          {!report.batchBreakdown.length ? (
            <div className="attendance-report-state">
              {loading
                ? "Loading batch attendance..."
                : "No batch breakdown available."}
            </div>
          ) : (
            <div className="course-attendance-list">

              {report.batchBreakdown.map((item) => {
                const percentage = Math.min(
                  100,
                  Math.max(
                    0,
                    Number(item.attendancePercentage) || 0
                  )
                );

                const matchingBatch = options.batches.find(
                  (batch) =>
                    String(batch._id) === String(item.batchId)
                );

                const courseTitle =
                  item.courseTitle ||
                  item.course_id?.courseTitle ||
                  matchingBatch?.course_id?.courseTitle ||
                  matchingBatch?.course?.courseTitle ||
                  "Course not found";

                return (
                  <div
                    className="course-attendance-item"
                    key={item.batchId || item.batchName}
                  >

                    <div className="course-attendance-info">
                      <strong title={item.batchName || "Unnamed Batch"}>
                        {item.batchName || "Unnamed Batch"}
                      </strong>

                      <span className="batch-course-title">
                        Course: {courseTitle}
                      </span>
                    </div>

                    <div
                      className="course-attendance-progress"
                      role="progressbar"
                      aria-label={`${item.batchName || "Batch"} attendance`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={percentage}
                    >
                      <div
                        className={`course-attendance-progress-fill ${getPercentageClass(percentage)}`}
                        style={{
                          "--progress-width": `${percentage}%`,
                        }}
                      />
                    </div>

                    <strong
                      className={`course-attendance-percentage ${getPercentageTextClass(percentage)}`}
                    >
                      {formatPercentage(percentage)}
                    </strong>

                  </div>
                );
              })}

            </div>
          )}

        </div>

      </div>

      {/* Student-wise Attendance */}

      {/* <section className="common-card">

        <div className="panel-header">
          <div>
            <h3>Student-wise Attendance</h3>
            <p>
              Attendance totals and percentages for each student in the
              selected report filters. Click a student to see the full month.
            </p>
          </div>
        </div>

        {!report.studentBreakdown.length ? (
          <div className="attendance-report-state">
            {loading
              ? "Loading student attendance..."
              : "No student breakdown available."}
          </div>
        ) : (
          <div className="common-table-wrapper">

            <table className="common-table">

              <thead>
                <tr>
                  <th>Student/Roll No.</th>
                  <th>Total</th>
                  <th>Present</th>
                  <th>Absent</th>
                  <th>Leave</th>
                  <th>Late</th>
                  <th>Attendance %</th>
                  <th>Action</th>
                </tr>
              </thead>

              <tbody>
                {report.studentBreakdown.map((student) => {
                  const percentage = Math.min(
                    100,
                    Math.max(
                      0,
                      Number(student.attendancePercentage) || 0
                    )
                  );

                  return (
                    <tr
                      key={student.studentId || student.rollNo}
                      className="student-row-clickable"
                      onClick={() => openStudentDetail(student.studentId)}
                    >

                      <td>
                        <div className="student-name-cell">

                          <div className="student-avatar-wrapper">

                            {student.profileImage && (
                              <img
                                alt={`${getStudentName(student)} profile`}
                                className="student-avatar"
                                src={getAssetUrl(student.profileImage)}
                                loading="lazy"
                                onError={(event) => {
                                  event.currentTarget.style.display = "none";

                                  const fallback =
                                    event.currentTarget.parentElement?.querySelector(
                                      ".attendance-avatar-fallback"
                                    );

                                  if (fallback) {
                                    fallback.style.display = "flex";
                                  }
                                }}
                              />
                            )}

                            <div
                              className="student-avatar attendance-avatar-fallback"
                              style={{
                                display: student.profileImage
                                  ? "none"
                                  : "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontWeight: 700,
                                background: "#eaf0ff",
                                color: "#2457c5",
                              }}
                              aria-label={`${getStudentName(student)} initials`}
                            >
                              {getInitials(student)}
                            </div>

                          </div>

                          <div>
                            <strong>{getStudentName(student)}</strong>

                            <label className="student-roll">
                              {student.rollNo || "—"}
                            </label>
                          </div>

                        </div>
                      </td>

                      <td>{student.totalRecords || 0}</td>
                      <td>{student.present || 0}</td>
                      <td>{student.absent || 0}</td>
                      <td>{student.leave || 0}</td>
                      <td>{student.late || 0}</td>

                      <td>
                        <div className="student-attendance-progress-wrap">

                          <div
                            className="course-attendance-progress"
                            role="progressbar"
                            aria-valuenow={percentage}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={`${getStudentName(student)} attendance`}
                          >
                            <div
                              className={`course-attendance-progress-fill ${getPercentageClass(percentage)}`}
                              style={{
                                "--progress-width": `${percentage}%`,
                              }}
                            />
                          </div>

                          <strong
                            className={`course-attendance-percentage ${getPercentageTextClass(percentage)}`}
                          >
                            {formatPercentage(percentage)}
                          </strong>

                        </div>
                      </td>

                      <td>
                        <button
                          type="button"
                          className="sad-view-btn"
                          onClick={(event) => {
                            event.stopPropagation();
                            openStudentDetail(student.studentId);
                          }}
                        >
                          View Month
                        </button>
                      </td>

                    </tr>
                  );
                })}
              </tbody>

            </table>

          </div>
        )}

      </section> */}

    </div>
  );
};

export default AttendanceReports;