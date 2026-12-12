import { useCallback, useEffect, useMemo, useState } from "react";
import {
  FiArrowLeft,
  FiCalendar,
  FiCheck,
  FiClock,
  FiDownload,
  FiFileText,
  FiInbox,
  FiLock,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiShield,
  FiSlash,
  FiUsers,
  FiX,
} from "react-icons/fi";

import { getCourses } from "../../../services/courseService";
import { getExams } from "../../../services/examService";
import { downloadHallTicketFromDocumentStudio } from "../../../utils/downloadHallTicketFromDocumentStudio";
import { runOfficialIssuanceAction } from "../../../utils/officialIssuanceUiAction";

import {
  getHallTickets,
  getEligibleHallTicketStudents,
  generateHallTickets,
  cancelHallTicket,
  rescheduleMissedHallTicket,
} from "../../../services/hallTicketService";

import Pagination from "../../../components/common/Pagination";
import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";

import "../../../styles/HallTicketManagement.css";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const PAGE_SIZE = 10;

const STEPS = [
  { id: 1, title: "Exam", hint: "Course and paper" },
  { id: 2, title: "Schedule", hint: "Date and timings" },
  { id: 3, title: "Students", hint: "Who gets a ticket" },
];

const TIME_PRESETS = [
  { label: "Morning", start: "10:00", end: "12:00" },
  { label: "Afternoon", start: "14:00", end: "16:00" },
  { label: "Evening", start: "16:30", end: "18:30" },
];

const unwrap = (response) => response?.data ?? response;

const getArray = (response, keys = []) => {
  const root = unwrap(response);
  const data = root?.data ?? root;
  if (Array.isArray(data)) return data;
  for (const key of keys) {
    if (Array.isArray(data?.[key])) return data[key];
  }
  return [];
};

const getFullName = (student) =>
  [student?.firstName, student?.middleName, student?.surname]
    .filter(Boolean)
    .join(" ") || "Unnamed student";

const getInitials = (student) =>
  [student?.firstName, student?.surname]
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .toUpperCase() || "?";

const formatDate = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      });
};

const getDateParts = (value) => {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return { day: "—", month: "" };
  return {
    day: date.toLocaleDateString("en-IN", { day: "2-digit", timeZone: "UTC" }),
    month: date.toLocaleDateString("en-IN", {
      month: "short",
      timeZone: "UTC",
    }),
  };
};

const formatTime = (time) => {
  if (!time) return "—";
  const date = new Date(`1970-01-01T${time}`);
  return Number.isNaN(date.getTime())
    ? time
    : date.toLocaleTimeString("en-IN", {
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      });
};

const todayString = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

const pad = (n) => String(n).padStart(2, "0");

// "10:00" shifted by -30 minutes => "09:30"
const shiftTime = (time, minutes) => {
  const [h, m] = time.split(":").map(Number);
  const total = Math.max(0, h * 60 + m + minutes);
  return `${pad(Math.floor(total / 60) % 24)}:${pad(total % 60)}`;
};

const getDuration = (start, end) => {
  if (!start || !end || start >= end) return "";
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  const mins = eh * 60 + em - (sh * 60 + sm);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return [h ? `${h} hr` : "", m ? `${m} min` : ""].filter(Boolean).join(" ");
};

// Returns an error string, or "" when the schedule is valid.
const validateSchedule = ({ date, start, end, reporting, minDate }) => {
  if (!date) return "Pick the exam date.";
  if (minDate && date < minDate) return "The exam date cannot be in the past.";
  if (!start || !end || !reporting) return "Fill in all three timings.";
  if (start >= end) return "End time must be later than start time.";
  if (reporting > start) return "Reporting time must be at or before start time.";
  return "";
};

const getErrorMessage = (error) => getApiErrorMessage(error);

/* ------------------------------------------------------------------ */
/* Small presentational pieces                                         */
/* ------------------------------------------------------------------ */

function TimePresets({ onPick }) {
  return (
    <div className="ht-presets" role="group" aria-label="Quick time slots">
      <span>Quick slots</span>
      {TIME_PRESETS.map((preset) => (
        <button
          key={preset.label}
          type="button"
          className="ht-chip"
          onClick={() => onPick(preset)}
        >
          {preset.label} · {formatTime(preset.start)}
        </button>
      ))}
    </div>
  );
}

function TicketPreview({
  courseTitle,
  exam,
  date,
  start,
  end,
  reporting,
  studentCount,
}) {
  const duration = getDuration(start, end);

  return (
    <aside className="common-car" aria-label="Hall ticket preview">
     
      {/* <div className="panel-header">
        <div>
          <h3>Live Preview</h3>
        </div>
      </div> */}

      <div className="cadbody">
         <div className="ht-stub">
        <div className="ht-stub__body">
          <span className="ht-stub__kicker">Hall Ticket</span>
          <h3 className={courseTitle ? "" : "is-empty"}>
            {courseTitle || "Choose a course"}
          </h3>
          <p className={exam ? "" : "is-empty"}>
            {exam
              ? `${exam.totalQuestions} questions · ${exam.totalMarks} marks`
              : "Exam details appear here"}
          </p>

          <dl>
            <div>
              <dt>Date</dt>
              <dd>{formatDate(date)}</dd>
            </div>
            <div>
              <dt>Reporting</dt>
              <dd>{formatTime(reporting)}</dd>
            </div>
            <div>
              <dt>Starts</dt>
              <dd>{formatTime(start)}</dd>
            </div>
            <div>
              <dt>Ends</dt>
              <dd>{formatTime(end)}</dd>
            </div>
          </dl>

          {duration && <span className="ht-stub__duration">{duration} paper</span>}
        </div>

        <div className="ht-stub__tear" aria-hidden="true" />

        <div className="ht-stub__foot">
          <strong>{studentCount}</strong>
          <span>{studentCount === 1 ? "Ticket" : "Tickets"}  Issue</span>
        </div>
      </div>
      </div>
    </aside>
  );
}

/* ------------------------------------------------------------------ */
/* Main component                                                      */
/* ------------------------------------------------------------------ */

export default function HallTicketManagement() {
  const [showForm, setShowForm] = useState(false);

  const [courses, setCourses] = useState([]);
  const [exams, setExams] = useState([]);
  const [students, setStudents] = useState([]);
  const [tickets, setTickets] = useState([]);

  const [courseId, setCourseId] = useState("");
  const [examId, setExamId] = useState("");
  const [examDate, setExamDate] = useState(todayString());
  const [startTime, setStartTime] = useState("10:00");
  const [endTime, setEndTime] = useState("12:00");
  const [reportingTime, setReportingTime] = useState("09:30");

  const [selectedStudents, setSelectedStudents] = useState([]);
  const [studentSearch, setStudentSearch] = useState("");
  const [showSelectedOnly, setShowSelectedOnly] = useState(false);

  const [searchInput, setSearchInput] = useState("");
  const [ticketSearch, setTicketSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");

  const [ticketPage, setTicketPage] = useState(1);
  const [ticketLimit, setTicketLimit] = useState(PAGE_SIZE);
  const [ticketPagination, setTicketPagination] = useState({
    page: 1,
    limit: PAGE_SIZE,
    total: 0,
    totalPages: 0,
  });

  const [loadingCourses, setLoadingCourses] = useState(false);
  const [loadingExams, setLoadingExams] = useState(false);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [downloadingTicketId, setDownloadingTicketId] = useState("");
  const [issuingTicketId, setIssuingTicketId] = useState("");
  const [issuanceStepLabel, setIssuanceStepLabel] = useState("");
  const [saving, setSaving] = useState(false);

  const [reissueTicket, setReissueTicket] = useState(null);
  const [reissueDate, setReissueDate] = useState(todayString());
  const [reissueStartTime, setReissueStartTime] = useState("10:00");
  const [reissueEndTime, setReissueEndTime] = useState("12:00");
  const [reissueReportingTime, setReissueReportingTime] = useState("09:30");
  const [reissueReason, setReissueReason] = useState("");
  const [reissuing, setReissuing] = useState(false);

  /* ---------------------------- derived ---------------------------- */

  const selectedExam = useMemo(
    () => exams.find((exam) => exam._id === examId),
    [exams, examId]
  );

  const selectedCourse = useMemo(
    () => courses.find((course) => course._id === courseId),
    [courses, courseId]
  );

  const selectedSet = useMemo(
    () => new Set(selectedStudents),
    [selectedStudents]
  );

  const filteredStudents = useMemo(() => {
    const value = studentSearch.trim().toLowerCase();

    return students.filter((student) => {
      if (showSelectedOnly && !selectedSet.has(student._id)) return false;
      if (!value) return true;

      return [getFullName(student), student.rollNo, student.mobile, student.email]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(value);
    });
  }, [students, studentSearch, showSelectedOnly, selectedSet]);

  const visibleSelectedCount = filteredStudents.filter((s) =>
    selectedSet.has(s._id)
  ).length;

  const allVisibleSelected =
    filteredStudents.length > 0 &&
    visibleSelectedCount === filteredStudents.length;

  const scheduleError = validateSchedule({
    date: examDate,
    start: startTime,
    end: endTime,
    reporting: reportingTime,
    minDate: todayString(),
  });

  const stepValid = {
    1: Boolean(courseId && examId),
    2: !scheduleError,
    3: selectedStudents.length > 0,
  };

  const statusOptions = useMemo(() => {
    const counts = tickets.reduce((acc, ticket) => {
      acc[ticket.status] = (acc[ticket.status] || 0) + 1;
      return acc;
    }, {});
    return [
      { label: "All", count: tickets.length },
      ...Object.entries(counts).map(([label, count]) => ({ label, count })),
    ];
  }, [tickets]);

  const visibleTickets = useMemo(
    () =>
      statusFilter === "All"
        ? tickets
        : tickets.filter((ticket) => ticket.status === statusFilter),
    [tickets, statusFilter]
  );

  const reissueError = reissueTicket
    ? validateSchedule({
        date: reissueDate,
        start: reissueStartTime,
        end: reissueEndTime,
        reporting: reissueReportingTime,
        minDate: todayString(),
      })
    : "";

  /* ----------------------------- loaders --------------------------- */

  const loadCourses = useCallback(async () => {
    setLoadingCourses(true);
    try {
      const response = await getCourses({ page: 1, limit: 100 });
      setCourses(getArray(response, ["courses"]));
    } catch (error) {
      notification.error(getErrorMessage(error));
    } finally {
      setLoadingCourses(false);
    }
  }, []);

  const loadTickets = useCallback(async () => {
    setLoadingTickets(true);
    try {
      const response = await getHallTickets({
        page: ticketPage,
        limit: ticketLimit,
        search: ticketSearch.trim() || undefined,
      });

      const root = unwrap(response);
      const data = root?.data ?? root;

      setTickets(data?.hallTickets || []);

      const pagination = data?.pagination || {};
      setTicketPagination({
        page: Number(pagination.page) || ticketPage,
        limit: Number(pagination.limit) || ticketLimit,
        total: Number(pagination.total) || 0,
        totalPages: Number(pagination.totalPages) || 0,
      });
    } catch (error) {
      notification.error(getErrorMessage(error));
    } finally {
      setLoadingTickets(false);
    }
  }, [ticketPage, ticketLimit, ticketSearch]);

  useEffect(() => {
    loadCourses();
  }, [loadCourses]);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  // Debounce the ticket search so we don't call the API on every keystroke.
  useEffect(() => {
    const timer = setTimeout(() => {
      setTicketSearch((current) => {
        if (current !== searchInput) setTicketPage(1);
        return searchInput;
      });
    }, 400);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Close the reissue dialog with Escape.
  useEffect(() => {
    if (!reissueTicket) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape" && !reissuing) setReissueTicket(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [reissueTicket, reissuing]);

  // Reset the status chip if that status no longer exists on this page.
  useEffect(() => {
    if (
      statusFilter !== "All" &&
      !tickets.some((ticket) => ticket.status === statusFilter)
    ) {
      setStatusFilter("All");
    }
  }, [tickets, statusFilter]);

  /* ----------------------------- wizard ---------------------------- */

  const resetForm = () => {
    setCourseId("");
    setExamId("");
    setExams([]);
    setStudents([]);
    setSelectedStudents([]);
    setStudentSearch("");
    setShowSelectedOnly(false);
    setExamDate(todayString());
    setStartTime("10:00");
    setEndTime("12:00");
    setReportingTime("09:30");
  };

  const handleCreateClick = () => {
    resetForm();
    setShowForm(true);
  };

  const handleBackToList = async () => {
    if (saving) return;

    if (selectedStudents.length > 0) {
      const confirmed = await notification.confirm({
        title: "Discard this hall ticket draft?",
        text: "Your selected students and schedule will be cleared.",
        icon: "warning",
        confirmText: "Discard",
        confirmButtonColor: "#dc2626",
      });
      if (!confirmed) return;
    }

    setShowForm(false);
  };

  const loadExamsForCourse = async (nextCourseId) => {
    setCourseId(nextCourseId);
    setExamId("");
    setExams([]);
    setStudents([]);
    setSelectedStudents([]);
    setStudentSearch("");
    setShowSelectedOnly(false);

    if (!nextCourseId) return;

    setLoadingExams(true);
    setLoadingStudents(true);

    try {
      const [examResponse, studentResponse] = await Promise.all([
        getExams({ course_id: nextCourseId, page: 1, limit: 100 }),
        getEligibleHallTicketStudents(nextCourseId),
      ]);

      const examRoot = unwrap(examResponse);
      const examData = examRoot?.data ?? examRoot;
      const examList = examData?.exams || getArray(examResponse, ["exams"]);
      setExams(examList);

      // Only one exam? Save the admin a click.
      if (examList.length === 1) setExamId(examList[0]._id);

      const eligibleStudents = getArray(studentResponse, ["students"]);
      setStudents(
        eligibleStudents.filter((student) => student.status === "active")
      );
    } catch (error) {
      notification.error(getErrorMessage(error));
    } finally {
      setLoadingExams(false);
      setLoadingStudents(false);
    }
  };

  const applyPreset = (preset) => {
    setStartTime(preset.start);
    setEndTime(preset.end);
    setReportingTime(shiftTime(preset.start, -30));
  };

  const applyReissuePreset = (preset) => {
    setReissueStartTime(preset.start);
    setReissueEndTime(preset.end);
    setReissueReportingTime(shiftTime(preset.start, -30));
  };

  const toggleStudent = (id, checked) => {
    setSelectedStudents((current) =>
      checked
        ? current.includes(id)
          ? current
          : [...current, id]
        : current.filter((studentId) => studentId !== id)
    );
  };

  const toggleVisibleStudents = (checked) => {
    setSelectedStudents((current) => {
      const next = new Set(current);
      filteredStudents.forEach((student) => {
        if (checked) next.add(student._id);
        else next.delete(student._id);
      });
      return [...next];
    });
  };

  /* ----------------------------- actions --------------------------- */

  const handleGenerate = async () => {
    if (!courseId || !examId) {
      notification.warning("Please select a course and an exam.");
      return;
    }

    if (scheduleError) {
      notification.warning(scheduleError);
      return;
    }

    if (selectedStudents.length === 0) {
      notification.warning("Select at least one student.");
      return;
    }

    setSaving(true);

    try {
      const response = await generateHallTickets({
        course_id: courseId,
        exam_id: examId,
        examDate,
        startTime,
        endTime,
        reportingTime,
        studentIds: selectedStudents,
      });

      const root = unwrap(response);

      notification.success(
        root?.message ||
          `Generated ${root?.generatedCount || 0} hall ticket(s).`
      );

      resetForm();
      setShowForm(false);

      if (ticketPage !== 1) setTicketPage(1);
      else await loadTickets();
    } catch (error) {
      notification.error(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const handleCancelTicket = async (ticket) => {
    const name = getFullName(ticket.student_id);

    const confirmed = await notification.confirm({
      title: "Cancel hall ticket?",
      text: `Cancel hall ticket ${ticket.hallTicketNo} for ${name}?`,
      icon: "warning",
      confirmText: "Yes",
      confirmButtonColor: "#dc2626",
    });

    if (!confirmed) return;

    try {
      const response = await cancelHallTicket(ticket._id);
      const root = unwrap(response);
      notification.success(
        root?.message || "Hall ticket cancelled successfully."
      );
      await loadTickets();
    } catch (error) {
      notification.error(getErrorMessage(error));
    }
  };

  const handleDownloadPDF = async (ticket) => {
    if (!ticket?._id || downloadingTicketId) return;

    if (ticket.status === "Cancelled") {
      notification.warning(
        "A cancelled hall ticket cannot be downloaded as a valid ticket."
      );
      return;
    }

    if (ticket.status !== "Active") {
      notification.warning(
        "Only Active hall tickets can be downloaded through Document Studio."
      );
      return;
    }

    try {
      setDownloadingTicketId(ticket._id);
      const result = await downloadHallTicketFromDocumentStudio(ticket._id);

      notification.success(
        `Hall ticket ${ticket.hallTicketNo} downloaded using "${result.designName}" template.`
      );
      notification.info(
        "Official verification QR issuance is pending; any verification fields show preview-only placeholders."
      );
    } catch (error) {
      notification.error(getErrorMessage(error));
    } finally {
      setDownloadingTicketId("");
    }
  };

  const handleIssueOfficialTicket = async (ticket) => {
    if (!ticket?._id || issuingTicketId || downloadingTicketId) return;

    if (ticket.status === "Cancelled") {
      notification.warning(
        "A cancelled hall ticket cannot be officially issued."
      );
      return;
    }

    if (ticket.status !== "Active") {
      notification.warning(
        "Only Active hall tickets can be officially issued."
      );
      return;
    }

    try {
      setIssuingTicketId(ticket._id);
      setIssuanceStepLabel("Checking existing PDF");
      await runOfficialIssuanceAction({
        documentType: "hallTicket",
        recordOrId: ticket._id,
        subjectLabel: `${getFullName(ticket.student_id)} (${ticket.hallTicketNo})`,
        requireConfirmation: false,
        onStepChange: setIssuanceStepLabel,
      });
    } finally {
      setIssuingTicketId("");
      setIssuanceStepLabel("");
    }
  };

  const openReissueModal = (ticket) => {
    setReissueTicket(ticket);
    setReissueDate(todayString());
    setReissueStartTime("10:00");
    setReissueEndTime("12:00");
    setReissueReportingTime("09:30");
    setReissueReason("");
  };

  const closeReissueModal = () => {
    if (reissuing) return;
    setReissueTicket(null);
  };

  const handleReissueSubmit = async (event) => {
    event.preventDefault();
    if (!reissueTicket) return;

    if (reissueError) {
      notification.warning(reissueError);
      return;
    }

    if (reissueReason.trim().length < 5) {
      notification.warning(
        "Please enter a reissue reason of at least 5 characters."
      );
      return;
    }

    setReissuing(true);

    try {
      const response = await rescheduleMissedHallTicket(reissueTicket._id, {
        examDate: reissueDate,
        startTime: reissueStartTime,
        endTime: reissueEndTime,
        reportingTime: reissueReportingTime,
        reason: reissueReason.trim(),
      });

      const root = unwrap(response);
      setReissueTicket(null);
      notification.success(root?.message || "Hall ticket reissued successfully.");
      await loadTickets();
    } catch (error) {
      notification.error(getErrorMessage(error));
    } finally {
      setReissuing(false);
    }
  };

  const handleRefresh = async () => {
    await Promise.all([loadCourses(), loadTickets()]);
  };

  /* ------------------------------ render --------------------------- */

  // Each section unlocks once the one before it is complete.
  const unlocked = {
    1: true,
    2: stepValid[1],
    3: stepValid[1] && stepValid[2],
  };
  const activeStep = !stepValid[1] ? 1 : !stepValid[2] ? 2 : !stepValid[3] ? 3 : 0;

  const readyMessage = !stepValid[1]
    ? "Choose a course and an exam to begin."
    : scheduleError
      ? scheduleError
      : selectedStudents.length === 0
        ? "Select at least one student."
        : `${selectedStudents.length} ticket${
            selectedStudents.length === 1 ? "" : "s"
          } ready to issue.`;

  const blockClass = (id) =>
    `ht-block ${!unlocked[id] ? "is-locked" : ""} ${
      unlocked[id] && stepValid[id] ? "is-done" : ""
    } ${activeStep === id ? "is-active" : ""}`;

  return (
    <main className="ht-page">
      {/* ------------------------- HEADER ------------------------- */}
      <header className="ht-header">
        

       
      </header>

      <div class="page-header"><div><h1>{showForm ? "Issue Hall Tickets" : "Hall Tickets"}</h1>
     <p>
            {showForm
              ? "Three quick steps: pick the exam, set the schedule, choose students."
              : "Download, reissue or cancel the tickets you have issued."}
          </p>
     
     </div>
     
 <div className="admission-report-actions">
          {showForm ? (
            <button
              type="button"
              className="themebtn"
              onClick={handleBackToList}
              disabled={saving}
            >
              <FiArrowLeft /> Back to List
            </button>
          ) : (
            <>
              <button
                type="button"
                className="themebtn themebtnline"
                onClick={handleRefresh}
                disabled={loadingCourses || loadingTickets}
              >
                <FiRefreshCw className={loadingTickets ? "ht-spin" : ""} />
                Refresh
              </button>

              <button
                type="button"
                className="themebtn"
                onClick={handleCreateClick}
              >
                <FiPlus /> Issue Hall Tickets
              </button>
            </>
          )}
        </div>

     </div>


       
          {/* ======================= CREATE FORM ======================= */}
      {showForm && (
        <div className="ht-wizard ">
          <div className="ht-wizard__main ">
            {/* ---------- 1. EXAM ---------- */}
            <section className={`common-card ${blockClass(1)}`}>
              <header className="panel-header">
<div className="text-icon-align">
                 <span className="ht-block__dot">
                  {stepValid[1] ? <FiCheck /> : 1}
                </span>
                <div className="">
                  <h3 className="ce-panel__title">Which exam is this for?</h3>
                  <p>Pick the course first, then the exam paper.</p>
                </div>
</div>

                {stepValid[1] && (
                  <span className="ht-block__summary">
                    {selectedCourse?.courseTitle}
                  </span>
                )}
              </header>


              <fieldset className="ht-block__body" disabled={saving}>
                <div className="input-felid ">
                  <label>Select Course</label>
                  <select
                    value={courseId}
                    onChange={(event) => loadExamsForCourse(event.target.value)}
                    disabled={loadingCourses || saving}
                  >
                    <option value="">
                      {loadingCourses ? "Loading courses..." : "Select a course"}
                    </option>
                    {courses.map((course) => (
                      <option key={course._id} value={course._id}>
                        {course.courseTitle}
                      </option>
                    ))}
                  </select>
                </div>

               <div className="input-felid ">
                  <label>Select Exam</label>
                  <select
                    value={examId}
                    onChange={(event) => setExamId(event.target.value)}
                    disabled={!courseId || loadingExams || saving}
                  >
                    <option value="">
                      {!courseId
                        ? "Select a course first"
                        : loadingExams
                          ? "Loading exams..."
                          : "Select an exam"}
                    </option>
                    {exams.map((exam) => (
                      <option key={exam._id} value={exam._id}>
                        {exam.course_id?.courseTitle || "Exam"} —{" "}
                        {exam.totalQuestions} questions / {exam.totalMarks} marks
                        {exam.createdAt
                          ? ` — Created ${formatDate(exam.createdAt)}`
                          : ""}
                      </option>
                    ))}
                  </select>
                  {courseId && !loadingExams && exams.length === 0 && (
                    <em className="ht-note ht-note--warn">
                      This course has no exams yet. Create an exam first, then
                      come back.
                    </em>
                  )}
                </div>

                {selectedExam && (
                  <div className="ht-facts">
                    <div>
                      <span>Questions</span>
                      <strong>{selectedExam.totalQuestions}</strong>
                    </div>
                    <div>
                      <span>Total marks</span>
                      <strong>{selectedExam.totalMarks}</strong>
                    </div>
                    <div>
                      <span>Marks / question</span>
                      <strong>{selectedExam.marksPerQuestion}</strong>
                    </div>
                  </div>
                )}
              </fieldset>
            </section>

            {/* ---------- 2. SCHEDULE ---------- */}
            <section className={`common-card ${blockClass(2)}`}>
              <header className="panel-header">
                <div className="text-icon-align">
                   <span className="ht-block__dot">
                  {!unlocked[2] ? (
                    <FiLock />
                  ) : stepValid[2] ? (
                    <FiCheck />
                  ) : (
                    2
                  )}
                </span>
                <div >
                  <h3>When is the exam?</h3>
                  <p>
                    {unlocked[2]
                      ? "Reporting time is when students must be at the venue."
                      : "Complete step 1 to unlock this."}
                  </p>
                </div>
                </div>
                {unlocked[2] && stepValid[2] && (
                  <span className="ht-block__summary">
                    {formatDate(examDate)} · {formatTime(startTime)}
                  </span>
                )}
              </header>

              <fieldset className="ht-block__body" disabled={!unlocked[2] || saving}>
                <div className="input-felid ">
                  <label>Set Exam date</label>
                  <input
                    type="date"
                    value={examDate}
                    min={todayString()}
                    onChange={(event) => setExamDate(event.target.value)}
                  />
                </div>

                <TimePresets onPick={applyPreset} />

                <div className="ht-grid-3">
                  <div className="input-felid ">
                    <label>Set Reporting Time</label>
                    <input
                      type="time"
                      value={reportingTime}
                      onChange={(event) => setReportingTime(event.target.value)}
                    />
                  </div>
                  <div className="input-felid ">
                    <label>Set Start Time</label>
                    <input
                      type="time"
                      value={startTime}
                      onChange={(event) => setStartTime(event.target.value)}
                    />
                  </div>
                  <div className="input-felid ">
                    <label>Set End Time</label>
                    <input
                      type="time"
                      value={endTime}
                      onChange={(event) => setEndTime(event.target.value)}
                    />
                  </div>
                </div>

                {scheduleError ? (
                  <p className="ht-note ht-note--warn" role="alert">
                    {scheduleError}
                  </p>
                ) : (
                  <p className="ht-note ht-note--ok">
                    <FiClock /> {getDuration(startTime, endTime)} exam, students
                    report at {formatTime(reportingTime)}.
                  </p>
                )}
              </fieldset>
            </section>

            {/* ---------- 3. STUDENTS ---------- */}
            <section className={`common-card ${blockClass(3)}`}>
              <header className="panel-header">
                <div className="text-icon-align">
                   <span className="ht-block__dot">
                  {!unlocked[3] ? (
                    <FiLock />
                  ) : stepValid[3] ? (
                    <FiCheck />
                  ) : (
                    3
                  )}
                </span>
                <div className="ht-block__title">
                  <h3>Who is sitting this exam?</h3>
                  <p>
                    {unlocked[3]
                      ? "Only active students assigned to this course appear here."
                      : "Complete steps 1 and 2 to unlock this."}
                  </p>
                </div>
                </div>
               


                {unlocked[3] && (
                  <span className="ht-count">
                    <FiUsers /> {selectedStudents.length} selected
                  </span>
                )}
              </header>

              <fieldset className="ht-block__body" disabled={!unlocked[3] || saving}>
                <div className="ht-toolbar">
                  <div className="input-felid withicon">
                    <FiSearch />
                    <input
                      type="search"
                      value={studentSearch}
                      onChange={(event) => setStudentSearch(event.target.value)}
                      placeholder="Search name, roll number or mobile"
                      disabled={loadingStudents}
                    />
                  </div>

                  <label className="ht-check">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={(event) =>
                        toggleVisibleStudents(event.target.checked)
                      }
                      disabled={filteredStudents.length === 0}
                    />
                    {studentSearch || showSelectedOnly ? "Select shown" : "Select all"}
                  </label>
                </div>

                <ul className="ht-students">
                  {loadingStudents ? (
                    <li className="ht-empty">Loading students...</li>
                  ) : filteredStudents.length === 0 ? (
                    <li className="ht-empty">
                      <FiInbox />
                      {showSelectedOnly
                        ? "No students selected yet."
                        : studentSearch
                          ? "No student matches your search."
                          : !courseId
                            ? "Select a course to see its students."
                            : "No active students found for this course."}
                    </li>
                  ) : (
                    filteredStudents.map((student) => {
                      const checked = selectedSet.has(student._id);
                      return (
                        <li key={student._id}>
                          <label
                            className={`ht-student ${checked ? "is-selected" : ""}`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(event) =>
                                toggleStudent(student._id, event.target.checked)
                              }
                            />
                            <span className="ht-avatar">{getInitials(student)}</span>
                            <span className="ht-student__info admission-student-info">
                              <strong>{getFullName(student)}</strong>
                              <small>
                                Roll {student.rollNo || "—"}
                                {student.mobile ? ` · ${student.mobile}` : ""}
                              </small>
                            </span>
                            {checked && <FiCheck className="ht-student__tick" />}
                          </label>
                        </li>
                      );
                    })
                  )}
                </ul>
              </fieldset>
            </section>

           {/* ---------- SUBMIT BAR ---------- */}
            <div className="ht-submitbar">
              <div className={activeStep === 0 ? "ht-note ht-note--warn ht-note--ok fullwidth" : "fullwidth ht-note ht-note--warn"}>
                <p >
                {activeStep === 0 && <FiCheck />} {readyMessage}
              </p>
              </div>
              
              <button
                type="button"
                className="themebtn fullwidth"
                onClick={handleGenerate}
                disabled={
                  saving ||
                  activeStep !== 0 ||
                  loadingStudents
                }
              >
                <FiFileText />
                {saving
                  ? "Generating..."
                  : `Generate ${selectedStudents.length || ""} Hall Ticket${
                      selectedStudents.length === 1 ? "" : "s"
                    }`}
              </button>
            </div>
          </div>

         <div className="ticketsticky">
           <TicketPreview
            courseTitle={selectedCourse?.courseTitle}
            exam={selectedExam}
            date={examDate}
            start={startTime}
            end={endTime}
            reporting={reportingTime}
            studentCount={selectedStudents.length}
          /> 
         </div>
        </div>
      )}
 
      {/* ======================== TICKET LIST ======================== */}
      {!showForm && (
        <div className="common-card ">
        <section className="ht-list">
          <div className="panel-header">
            <div>
              <h3>{ticketPagination.total} hall ticket
            {ticketPagination.total === 1 ? "" : "s"} in total </h3>
            </div>

<div>
    <div className="input-search">
            
              <FiSearch />
              <input
                type="search"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search ticket number, student or roll number"
              />
             
           

           
          </div>
</div>

          </div>

          {loadingTickets ? (
            <div className="cardbody">
            <ul className="ht-tickets" aria-busy="true">
              {[0, 1, 2, 3].map((n) => (
                <li key={n} className="ht-ticket ht-ticket--skeleton" />
              ))}
            </ul>
            </div>
          ) : visibleTickets.length === 0 ? (
            <div className="cardbody">
              <div className="ht-blank">
                <FiInbox />
                {ticketSearch.trim() || statusFilter !== "All" ? (
                  <>
                    <h3>Nothing matches</h3>
                    <p>Try a different search or clear the status filter.</p>
                  </>
                ) : (
                  <>
                    <h3>No hall tickets yet</h3>
                    <p>Issue your first batch and they will show up here.</p>
                    <button
                      type="button"
                      className="ht-btn ht-btn--primary"
                      onClick={handleCreateClick}
                    >
                      <FiPlus /> Issue tickets
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="cardbody">
              <ul className="ht-tickets">
              {visibleTickets.map((ticket) => {
                const { day, month } = getDateParts(ticket.examDate);
                const status = (ticket.status || "").toLowerCase();
                const cancelled = ticket.status === "Cancelled";

                return (
                  <li
                    key={ticket._id}
                    className={`ht-ticket ${cancelled ? "is-cancelled" : ""}`}
                  >
                    <div className="ht-ticket__date" title={formatDate(ticket.examDate)}>
                      <strong>{day}</strong>
                      <span>{month}</span>
                    </div>

                    <div className="ht-ticket__main">
                      <div className="ht-ticket__who">
                        <span className="ht-avatar">
                          {getInitials(ticket.student_id)}
                        </span>
                        <div className="admission-student-info">
                          <strong>{getFullName(ticket.student_id)}</strong>
                          <small>Roll {ticket.student_id?.rollNo || "—"}</small>
                        </div>
                      </div>

                      <p className="ht-ticket__course">
                       Course: {ticket.course_id?.courseTitle || "—"}
                      </p>

                      <p className="ht-ticket__meta">
                        <span>
                          <FiFileText /> {ticket.hallTicketNo}
                        </span>
                        <span>
                          <FiCalendar /> {formatTime(ticket.startTime)} –{" "}
                          {formatTime(ticket.endTime)}
                        </span>
                        <span>
                          <FiClock /> Report by {formatTime(ticket.reportingTime)}
                        </span>
                      </p>
                    </div>

                    <div className="ht-ticket__side">
                      <span className={`ht-status ht-status--${status}`}>
                        {ticket.status}
                      </span>

                      <div className="ht-ticket__actions">
                        <button
                          type="button"
                          className="tablebtn accept"
                          disabled={
                            cancelled ||
                            ticket.status !== "Active" ||
                            Boolean(downloadingTicketId) ||
                            Boolean(issuingTicketId)
                          }
                          onClick={() => handleDownloadPDF(ticket)}
                          title={
                            cancelled
                              ? "Cancelled tickets cannot be downloaded"
                              : ticket.status !== "Active"
                                ? "Only Active tickets can be downloaded"
                                : "Download Preview PDF (not officially issued)"
                          }
                        >
                          <FiDownload />{" "}
                          {downloadingTicketId === ticket._id
                            ? "Preparing..."
                            : "Preview PDF"}
                        </button>

                        <button
                          type="button"
                          className="tablebtn accept"
                          disabled={
                            cancelled ||
                            ticket.status !== "Active" ||
                            Boolean(downloadingTicketId) ||
                            Boolean(issuingTicketId)
                          }
                          onClick={() => handleIssueOfficialTicket(ticket)}
                          title={
                            cancelled
                              ? "Cancelled tickets cannot be downloaded"
                              : ticket.status !== "Active"
                                ? "Only Active tickets can be downloaded"
                                : "Download Official Hall Ticket PDF"
                          }
                        >
                          <FiShield />{" "}
                          {issuingTicketId === ticket._id
                            ? issuanceStepLabel || "Preparing PDF..."
                            : "Download PDF"}
                        </button>

                        {ticket.status === "Active" && (
                          <>
                            <button
                              type="button"
                              className="tablebtn "
                              onClick={() => openReissueModal(ticket)}
                              title="Reissue after the original exam window has ended"
                            >
                              <FiRefreshCw /> Reissue
                            </button>
                            <button
                              type="button"
                              className="tablebtn cancle"
                              onClick={() => handleCancelTicket(ticket)}
                              title="Cancel hall ticket"
                            >
                              <FiSlash /> Cancel
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            </div>
          )}

          <Pagination
            page={ticketPagination.page}
            totalPages={ticketPagination.totalPages}
            total={ticketPagination.total}
            itemCount={tickets.length}
            itemLabel="hall tickets"
            limit={ticketLimit}
            loading={loadingTickets}
            onPageChange={setTicketPage}
            onLimitChange={(nextLimit) => {
              setTicketLimit(nextLimit);
              setTicketPage(1);
            }}
          />
        </section>
        </div>
      )}
        

      {/* ======================= REISSUE MODAL ======================= */}
      {reissueTicket && (
        <div
          className="ht-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeReissueModal();
          }}
        >
          <div
            className="ht-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ht-reissue-title"
          >
            <header className="ht-modal__head">
              <div>
                <h2 id="ht-reissue-title">Reissue hall ticket</h2>
                <p>Set a new slot for a student who missed the exam.</p>
              </div>
              <button
                type="button"
                className="ht-modal__close"
                onClick={closeReissueModal}
                disabled={reissuing}
                aria-label="Close"
              >
                <FiX />
              </button>
            </header>

            <div className="ht-modal__student">
              <span className="ht-avatar ht-avatar--lg">
                {getInitials(reissueTicket.student_id)}
              </span>
              <div>
                <strong>{getFullName(reissueTicket.student_id)}</strong>
                <small>
                  Roll {reissueTicket.student_id?.rollNo || "—"} · Previous ticket{" "}
                  {reissueTicket.hallTicketNo}
                </small>
              </div>
            </div>

            <form onSubmit={handleReissueSubmit} className="ht-modal__form">
              <label className="ht-field">
                <span>New exam date</span>
                <input
                  type="date"
                  value={reissueDate}
                  min={todayString()}
                  onChange={(event) => setReissueDate(event.target.value)}
                  required
                />
              </label>

              <TimePresets onPick={applyReissuePreset} />

              <div className="ht-grid-3">
                <label className="ht-field">
                  <span>Reporting</span>
                  <input
                    type="time"
                    value={reissueReportingTime}
                    onChange={(event) => setReissueReportingTime(event.target.value)}
                    required
                  />
                </label>
                <label className="ht-field">
                  <span>Starts</span>
                  <input
                    type="time"
                    value={reissueStartTime}
                    onChange={(event) => setReissueStartTime(event.target.value)}
                    required
                  />
                </label>
                <label className="ht-field">
                  <span>Ends</span>
                  <input
                    type="time"
                    value={reissueEndTime}
                    onChange={(event) => setReissueEndTime(event.target.value)}
                    required
                  />
                </label>
              </div>

              {reissueError && (
                <p className="ht-note ht-note--warn" role="alert">
                  {reissueError}
                </p>
              )}

              <label className="ht-field">
                <span>Reason</span>
                <textarea
                  value={reissueReason}
                  onChange={(event) => setReissueReason(event.target.value)}
                  placeholder="Example: Student missed the scheduled examination."
                  minLength={5}
                  maxLength={1000}
                  rows={3}
                  required
                />
                <small className="ht-counter">{reissueReason.length}/1000</small>
              </label>

              <footer className="ht-modal__foot">
                <button
                  type="button"
                  className="ht-btn ht-btn--ghost"
                  onClick={closeReissueModal}
                  disabled={reissuing}
                >
                  Keep original
                </button>
                <button
                  type="submit"
                  className="ht-btn ht-btn--primary"
                  disabled={reissuing || Boolean(reissueError)}
                >
                  <FiRefreshCw />
                  {reissuing ? "Reissuing..." : "Reissue ticket"}
                </button>
              </footer>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}