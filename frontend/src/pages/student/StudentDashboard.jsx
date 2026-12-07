import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  FiActivity,
  FiAlertCircle,
  FiArrowRight,
  FiAward,
  FiBell,
  FiBookOpen,
  FiCalendar,
  FiCheckCircle,
  FiClock,
  FiCreditCard,
  FiEdit3,
  FiFileText,
  FiHash,
  FiInbox,
  FiMail,
  FiPhone,
  FiRefreshCw,
  FiTrendingUp,
} from "react-icons/fi";

import { getAssetUrl } from "../../utils/assetUrl";
import studentPortalService from "../../services/studentPortalService";

import "./StudentDashboard.css";

/* ==========================================================
   SETTINGS (easy to change later)
   ========================================================== */

// The API currently returns: student, summary, attendance,
// admissions, upcomingExams. The sections below are NEW and need
// extra fields from the API. Until the backend sends them, sample
// data is shown (with a "Sample data" tag). Set this to false to
// hide those sections' sample data and show empty states instead.
const SHOW_DEMO_SECTIONS = true;

const MIN_ATTENDANCE = 75; // required attendance percentage

/*
  Fields the backend can add later (all optional arrays):

  data.todaySchedule  : [{ id, subject, startTime, endTime, room, faculty }]
  data.assignments    : [{ id, title, course, dueAt, submitted }]
  data.announcements  : [{ id, title, message, date, type }]   // type: info | important | event
  data.recentResults  : [{ id, exam, course, obtained, total, date }]
  data.recentPayments : [{ id, receiptNo, amount, date, mode }]
*/

const QUICK_LINKS = [
  { label: "My Courses", icon: FiBookOpen, target: "sd-courses" },
  { label: "Attendance", icon: FiActivity, target: "sd-attendance" },
  { label: "Exams", icon: FiCalendar, target: "sd-exams" },
  { label: "Fees", icon: FiCreditCard, target: "sd-fees" },
  { label: "Assignments", icon: FiEdit3, path: "/student/assignments" },
];

/* ==========================================================
   HELPERS
   ========================================================== */

const formatCurrency = (amount) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Number(amount || 0));

const formatDate = (value, fallback = "Date not announced") => {
  if (!value) return fallback;

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return fallback;

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const getGreeting = () => {
  const hour = new Date().getHours();

  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";

  return "Good evening";
};

const daysFromToday = (value) => {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return null;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  date.setHours(0, 0, 0, 0);

  return Math.round((date - today) / 86400000);
};

const relativeDays = (days) => {
  if (days === null) return "";
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";

  return days > 0 ? `In ${days} days` : `${Math.abs(days)} days ago`;
};

const getInitials = (name) =>
  String(name || "S")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("") || "S";

const isoFromToday = (days, hour = 10) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(hour, 0, 0, 0);

  return date.toISOString();
};

const buildDemoData = () => ({
  todaySchedule: [
    { id: "s1", subject: "Mathematics", startTime: "09:00 AM", endTime: "10:00 AM", room: "Room 101", faculty: "Faculty name" },
    { id: "s2", subject: "Physics", startTime: "10:15 AM", endTime: "11:15 AM", room: "Room 204", faculty: "Faculty name" },
    { id: "s3", subject: "English", startTime: "12:00 PM", endTime: "01:00 PM", room: "Room 102", faculty: "Faculty name" },
  ],
  assignments: [
    { id: "a1", title: "Chapter 4 practice set", course: "Mathematics", dueAt: isoFromToday(1, 17), submitted: false },
    { id: "a2", title: "Lab report", course: "Physics", dueAt: isoFromToday(3, 17), submitted: false },
    { id: "a3", title: "Essay writing", course: "English", dueAt: isoFromToday(6, 17), submitted: false },
  ],
  announcements: [
    { id: "n1", title: "Holiday notice", message: "The institute will remain closed on the upcoming public holiday.", date: isoFromToday(-1), type: "important" },
    { id: "n2", title: "Parent-teacher meeting", message: "Meeting scheduled this week. Please check the notice board.", date: isoFromToday(-3), type: "event" },
    { id: "n3", title: "New study material", message: "Updated notes have been shared for your course.", date: isoFromToday(-5), type: "info" },
  ],
  recentResults: [
    { id: "r1", exam: "Unit Test 1", course: "Mathematics", obtained: 42, total: 50, date: isoFromToday(-12) },
    { id: "r2", exam: "Unit Test 1", course: "Physics", obtained: 31, total: 50, date: isoFromToday(-12) },
    { id: "r3", exam: "Monthly Test", course: "English", obtained: 22, total: 50, date: isoFromToday(-20) },
  ],
  recentPayments: [
    { id: "p1", receiptNo: "RCPT-0001", amount: 5000, date: isoFromToday(-15), mode: "UPI" },
    { id: "p2", receiptNo: "RCPT-0002", amount: 5000, date: isoFromToday(-45), mode: "Cash" },
  ],
});

/* ==========================================================
   SMALL UI PIECES
   ========================================================== */

function Avatar({ src, name }) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="sd-avatar sd-avatar--fallback" aria-label={name}>
        {getInitials(name)}
      </div>
    );
  }

  return (
    <img
      className="sd-avatar"
      src={src}
      alt={`${name} profile`}
      onError={() => setFailed(true)}
    />
  );
}

function Card({ id, title, subtitle, icon: Icon, action, demo, children }) {
  return (
    <section className="sd-card" id={id}>
      <header className="sd-card__header">
        <span className="sd-card__icon" aria-hidden="true">
          <Icon />
        </span>

        <div className="sd-card__heading">
          <h2>
            {title}
            {demo && <em className="sd-demo">Sample data</em>}
          </h2>
          {subtitle && <p>{subtitle}</p>}
        </div>

        {action}
      </header>

      {children}
    </section>
  );
}

function EmptyState({ icon: Icon = FiInbox, title, text }) {
  return (
    <div className="sd-empty">
      <span className="sd-empty__icon">
        <Icon aria-hidden="true" />
      </span>
      <strong>{title}</strong>
      {text && <p>{text}</p>}
    </div>
  );
}

function ProgressBar({ value, tone = "primary", label }) {
  return (
    <div
      className={`sd-progress sd-progress--${tone}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
    >
      <span style={{ width: `${value}%` }} />
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="sd-page" aria-busy="true" aria-label="Loading dashboard">
      <div className="sd-skeleton sd-skeleton--hero" />

      <div className="sd-stats">
        {[0, 1, 2, 3, 4].map((key) => (
          <div className="sd-skeleton sd-skeleton--stat" key={key} />
        ))}
      </div>

      <div className="sd-layout">
        <div className="sd-col">
          <div className="sd-skeleton sd-skeleton--card" />
          <div className="sd-skeleton sd-skeleton--card" />
        </div>
        <div className="sd-col">
          <div className="sd-skeleton sd-skeleton--card" />
        </div>
      </div>
    </div>
  );
}

/* ==========================================================
   PAGE
   ========================================================== */

const StudentDashboard = () => {
  const navigate = useNavigate();

  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await studentPortalService.getDashboard();
      setDashboard(response?.data || null);
    } catch (err) {
      setDashboard(null);
      setError(
        err?.response?.data?.message ||
          "Unable to load your dashboard. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const data = dashboard || {};
  const student = data.student || {};
  const summary = data.summary || {};
  const attendance = data.attendance || {};
  const admissions = Array.isArray(data.admissions) ? data.admissions : [];

  const demo = useMemo(() => buildDemoData(), []);

  // Real data from the API if present, otherwise sample data (if enabled).
  const getSection = useCallback(
    (key) => {
      if (Array.isArray(data[key])) {
        return { items: data[key], isDemo: false };
      }

      return SHOW_DEMO_SECTIONS
        ? { items: demo[key] || [], isDemo: true }
        : { items: [], isDemo: false };
    },
    [data, demo]
  );

  const exams = useMemo(() => {
    const list = Array.isArray(data.upcomingExams) ? data.upcomingExams : [];

    return [...list].sort(
      (a, b) => new Date(a.examDate) - new Date(b.examDate)
    );
  }, [data.upcomingExams]);

  const schedule = getSection("todaySchedule");
  const assignments = getSection("assignments");
  const announcements = getSection("announcements");
  const results = getSection("recentResults");
  const payments = getSection("recentPayments");

  // Pending assignments, nearest deadline first
  const pendingAssignments = assignments.items
    .filter((item) => !item.submitted)
    .sort((a, b) => new Date(a.dueAt) - new Date(b.dueAt));

  const attendanceTotal = ["Present", "Absent", "Leave", "Late"].reduce(
    (total, key) => total + Number(attendance[key] || 0),
    0
  );

  const attendancePercentage =
    attendanceTotal > 0
      ? Math.round((Number(attendance.Present || 0) / attendanceTotal) * 100)
      : 0;

  const attendanceTone =
    attendancePercentage >= MIN_ATTENDANCE
      ? "good"
      : attendancePercentage >= MIN_ATTENDANCE - 15
      ? "warn"
      : "bad";

  const activeAdmissions = admissions.filter((item) =>
    String(item.status || "").toLowerCase().includes("active")
  ).length;

  const activeCourses = Number(summary.activeAdmissions ?? activeAdmissions);

  const totalFees = Number(summary.totalFees || 0);
  const totalPaid = Number(summary.totalPaid || 0);
  const outstanding = Number(summary.outstandingFees || 0);

  const feeProgress =
    totalFees > 0
      ? Math.min(100, Math.round((totalPaid / totalFees) * 100))
      : 0;

  const studentName =
    student.name ||
    [student.firstName, student.surname].filter(Boolean).join(" ") ||
    "Student";

  const firstName = student.firstName || studentName.split(" ")[0];

  const todayLabel = new Date().toLocaleDateString("en-IN", {
    weekday: "long",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  const nextExamDays = exams.length ? daysFromToday(exams[0].examDate) : null;

  // The one thing the student should look at next
  const nextUp = exams.length
    ? {
        icon: FiCalendar,
        label: "Next exam",
        title: exams[0].course || "Scheduled exam",
        when: relativeDays(nextExamDays),
      }
    : pendingAssignments.length
    ? {
        icon: FiEdit3,
        label: "Next deadline",
        title: pendingAssignments[0].title,
        when:
          relativeDays(daysFromToday(pendingAssignments[0].dueAt)) ||
          "No deadline",
      }
    : {
        icon: FiCheckCircle,
        label: "You are all set",
        title: "Nothing urgent right now",
        when: "",
      };

  const NextUpIcon = nextUp.icon;

  const goTo = (link) => {
    if (link.path) {
      navigate(link.path);
      return;
    }

    document.getElementById(link.target)?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  };

  /* ---------- Loading and error ---------- */

  if (loading) return <DashboardSkeleton />;

  if (error || !dashboard) {
    const notLinked = error.toLowerCase().includes("not linked");

    return (
      <div className="sd-state" role="alert">
        <FiAlertCircle className="sd-state__icon" />

        <h2>
          {notLinked
            ? "Student account setup required"
            : "Dashboard unavailable"}
        </h2>

        <p>{error || "No dashboard information was returned."}</p>

        {notLinked && (
          <p>
            Please contact your institute administrator to link your login to
            the correct student record.
          </p>
        )}

        <button type="button" className="sd-btn sd-btn--primary" onClick={loadDashboard}>
          <FiRefreshCw /> Try again
        </button>
      </div>
    );
  }

  /* ---------- Page ---------- */

  return (
    <div className="sd-page">
      {/* HERO */}
      <header className="sd-hero">
        <div className="sd-hero__glow" aria-hidden="true" />

        <div className="sd-hero__main">
          <span className="sd-hero__date">
            <FiCalendar aria-hidden="true" /> {todayLabel}
          </span>

          <h1>
            {getGreeting()},
            <br />
            <span>{firstName}</span>
          </h1>

          <p>
            Welcome back. Here is a quick look at your courses, attendance,
            fees and upcoming work.
          </p>

          <ul className="sd-hero__meta">
            <li>
              <FiHash aria-hidden="true" />
              <div>
                <span>Roll No.</span>
                <strong>{student.rollNo || "-"}</strong>
              </div>
            </li>

            <li>
              <FiPhone aria-hidden="true" />
              <div>
                <span>Contact</span>
                <strong>
                  {student.contactNumber || student.phone || student.mobile || "-"}
                </strong>
              </div>
            </li>

            <li>
              <FiMail aria-hidden="true" />
              <div>
                <span>Email</span>
                <strong title={student.email || ""}>{student.email || "-"}</strong>
              </div>
            </li>
          </ul>

          {admissions.length > 0 && (
            <div className="sd-hero__courses" aria-label="Enrolled courses">
              {admissions.slice(0, 4).map((item, index) => (
                <span key={item.id || index}>
                  <FiBookOpen aria-hidden="true" />
                  {item.course || "Course"}
                </span>
              ))}

              {admissions.length > 4 && <span>+{admissions.length - 4} more</span>}
            </div>
          )}
        </div>

        <aside className="sd-hero__side">
          <div className="sd-profile">
            <div className="sd-hero__avatar">
              <Avatar
                src={student.profileImage ? getAssetUrl(student.profileImage) : ""}
                name={studentName}
              />
            </div>

            <div className="sd-profile__text">
              <strong>{studentName}</strong>
              <span>Student</span>
            </div>

            <button
              type="button"
              className="sd-btn sd-btn--glass"
              onClick={loadDashboard}
              aria-label="Refresh dashboard"
            >
              <FiRefreshCw aria-hidden="true" /> Refresh
            </button>
          </div>

          <div className="sd-nextup">
            <span className="sd-nextup__icon">
              <NextUpIcon aria-hidden="true" />
            </span>

            <div>
              <small>{nextUp.label}</small>
              <strong>{nextUp.title}</strong>
            </div>

            {nextUp.when && <em>{nextUp.when}</em>}
          </div>
        </aside>
      </header>

      {/* QUICK ACCESS */}
      <nav className="sd-quick" aria-label="Quick access">
        {QUICK_LINKS.map((link) => {
          const Icon = link.icon;

          return (
            <button type="button" key={link.label} onClick={() => goTo(link)}>
              <Icon aria-hidden="true" />
              {link.label}
            </button>
          );
        })}
      </nav>

      {/* KPI CARDS */}
      <section className="sd-stats" aria-label="Student summary">
        <article className="sd-stat sd-stat--blue">
          <span className="sd-stat__icon"><FiBookOpen /></span>
          <small>Active courses</small>
          <strong>{activeCourses}</strong>
          <em>{admissions.length} admission{admissions.length === 1 ? "" : "s"} in total</em>
        </article>

        <article className={`sd-stat sd-stat--${attendanceTotal ? attendanceTone : "neutral"}`}>
          <span className="sd-stat__icon"><FiActivity /></span>
          <small>Attendance</small>
          <strong>{attendanceTotal ? `${attendancePercentage}%` : "—"}</strong>
          <em>
            {attendanceTotal
              ? attendancePercentage >= MIN_ATTENDANCE
                ? `Meets the ${MIN_ATTENDANCE}% requirement`
                : `Below the ${MIN_ATTENDANCE}% requirement`
              : "No attendance recorded yet"}
          </em>
        </article>

        <article className={`sd-stat ${outstanding > 0 ? "sd-stat--bad" : "sd-stat--good"}`}>
          <span className="sd-stat__icon"><FiCreditCard /></span>
          <small>Fee pending</small>
          <strong>{formatCurrency(outstanding)}</strong>
          <em>{totalFees ? `${feeProgress}% of ${formatCurrency(totalFees)} paid` : "No fee record"}</em>
        </article>

        <article className="sd-stat sd-stat--amber">
          <span className="sd-stat__icon"><FiCalendar /></span>
          <small>Upcoming exams</small>
          <strong>{exams.length}</strong>
          <em>{exams.length ? `Next: ${relativeDays(nextExamDays)}` : "Nothing scheduled"}</em>
        </article>

        <article className="sd-stat sd-stat--purple">
          <span className="sd-stat__icon"><FiEdit3 /></span>
          <small>Assignments due</small>
          <strong>{pendingAssignments.length}</strong>
          <em>{pendingAssignments.length ? "Not submitted yet" : "All caught up"}</em>
        </article>
      </section>

      {/* MAIN LAYOUT */}
      <div className="sd-layout">
        {/* LEFT COLUMN */}
        <div className="sd-col">
          <Card
            title="Today's Schedule"
            subtitle="Your classes for today."
            icon={FiClock}
            demo={schedule.isDemo}
          >
            {schedule.items.length === 0 ? (
              <EmptyState
                icon={FiClock}
                title="No classes today"
                text="Your timetable for today will appear here."
              />
            ) : (
              <ol className="sd-timeline">
                {schedule.items.map((item, index) => (
                  <li key={item.id || index}>
                    <div className="sd-timeline__time">
                      <strong>{item.startTime || "—"}</strong>
                      <small>{item.endTime || ""}</small>
                    </div>

                    <div className="sd-timeline__body">
                      <strong>{item.subject}</strong>
                      <small>
                        {[item.room, item.faculty].filter(Boolean).join(" • ")}
                      </small>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Card>

          <Card
            id="sd-courses"
            title="My Courses"
            subtitle="Enrolled courses and fee progress."
            icon={FiBookOpen}
          >
            {admissions.length === 0 ? (
              <EmptyState
                icon={FiBookOpen}
                title="No course admission yet"
                text="Your courses will appear here once the institute records an admission."
              />
            ) : (
              <div className="sd-courses">
                {admissions.slice(0, 4).map((item, index) => {
                  const total = Number(item.finalAmount || 0);
                  const paid = Number(item.paidAmount || 0);
                  const progress =
                    total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
                  const isActive = String(item.status || "")
                    .toLowerCase()
                    .includes("active");

                  return (
                    <article className="sd-course" key={item.id || index}>
                      <div className="sd-course__top">
                        <span className="sd-course__icon">
                          {getInitials(item.course)}
                        </span>

                        <div>
                          <strong>{item.course || "Course"}</strong>
                          <small>{item.batch || "Batch not assigned"}</small>
                        </div>

                        <span className={`sd-pill ${isActive ? "sd-pill--good" : ""}`}>
                          {item.status || "Status unavailable"}
                        </span>
                      </div>

                      <ProgressBar
                        value={progress}
                        tone={progress >= 100 ? "good" : "primary"}
                        label={`Fee payment progress for ${item.course || "course"}`}
                      />

                      <div className="sd-course__meta">
                        <span>{progress}% fees paid</span>
                        <strong>{formatCurrency(item.remainingAmount)} due</strong>
                      </div>
                    </article>
                  );
                })}

                {admissions.length > 4 && (
                  <p className="sd-hint">Showing 4 of {admissions.length} admissions.</p>
                )}
              </div>
            )}
          </Card>

          <Card
            id="sd-exams"
            title="Upcoming Exams"
            subtitle="Exams with active hall tickets."
            icon={FiCalendar}
          >
            {exams.length === 0 ? (
              <EmptyState
                icon={FiCalendar}
                title="No upcoming exams"
                text="Scheduled exams appear here when an active hall ticket is available."
              />
            ) : (
              <ul className="sd-exams">
                {exams.slice(0, 4).map((exam, index) => {
                  const date = new Date(exam.examDate);
                  const valid = !Number.isNaN(date.getTime());
                  const days = valid ? daysFromToday(exam.examDate) : null;

                  return (
                    <li key={exam.id || index}>
                      <div className="sd-exams__date">
                        <strong>{valid ? date.getDate() : "—"}</strong>
                        <span>
                          {valid
                            ? date.toLocaleDateString("en-IN", { month: "short" })
                            : ""}
                        </span>
                      </div>

                      <div className="sd-exams__body">
                        <strong>{exam.course || "Scheduled exam"}</strong>
                        <small>
                          <FiClock aria-hidden="true" />
                          {exam.startTime || "Time TBA"}
                          {exam.endTime ? ` – ${exam.endTime}` : ""}
                          <span aria-hidden="true">•</span>
                          Hall ticket: {exam.hallTicketNo || "Not available"}
                        </small>
                      </div>

                      {days !== null && (
                        <span className={`sd-pill ${days <= 3 ? "sd-pill--warn" : ""}`}>
                          {relativeDays(days)}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card
            title="Recent Results"
            subtitle="Your latest exam performance."
            icon={FiTrendingUp}
            demo={results.isDemo}
          >
            {results.items.length === 0 ? (
              <EmptyState
                icon={FiTrendingUp}
                title="No results yet"
                text="Published results will appear here."
              />
            ) : (
              <ul className="sd-results">
                {results.items.slice(0, 4).map((item, index) => {
                  const total = Number(item.total) || 0;
                  const obtained = Number(item.obtained) || 0;
                  const percent = total > 0 ? Math.round((obtained / total) * 100) : 0;
                  const tone = percent >= 75 ? "good" : percent >= 50 ? "warn" : "bad";

                  return (
                    <li key={item.id || index}>
                      <div
                        className={`sd-mini-ring sd-mini-ring--${tone}`}
                        style={{ "--sd-value": `${percent}%` }}
                        role="img"
                        aria-label={`Score ${percent}%`}
                      >
                        <span>{percent}%</span>
                      </div>

                      <div className="sd-results__info">
                        <strong>{item.course || "Course"}</strong>
                        <small>
                          {item.exam || "Exam"} • {formatDate(item.date, "—")}
                        </small>
                      </div>

                      <div className="sd-results__marks">
                        <strong>{obtained}</strong>
                        <small>/ {total}</small>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>

        {/* RIGHT COLUMN */}
        <div className="sd-col">
          <Card
            id="sd-attendance"
            title="Attendance"
            subtitle="Your recorded attendance summary."
            icon={FiActivity}
          >
            {attendanceTotal === 0 ? (
              <EmptyState
                icon={FiActivity}
                title="No attendance recorded"
                text="Your attendance will show here once classes begin."
              />
            ) : (
              <div className="sd-attendance">
                <div
                  className={`sd-ring sd-ring--${attendanceTone}`}
                  style={{ "--sd-value": `${attendancePercentage}%` }}
                  role="img"
                  aria-label={`Attendance ${attendancePercentage}%`}
                >
                  <div>
                    <strong>{attendancePercentage}%</strong>
                    <span>{attendanceTotal} classes</span>
                  </div>
                </div>

                <ul className="sd-attendance__list">
                  {[
                    ["Present", attendance.Present, "good"],
                    ["Absent", attendance.Absent, "bad"],
                    ["Leave", attendance.Leave, "warn"],
                    ["Late", attendance.Late, "purple"],
                  ].map(([label, count, tone]) => (
                    <li key={label}>
                      <span className={`sd-dot sd-dot--${tone}`} />
                      <span>{label}</span>
                      <strong>{Number(count || 0)}</strong>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {attendanceTotal > 0 && (
              <p className={`sd-callout sd-callout--${attendanceTone}`}>
                {attendancePercentage >= MIN_ATTENDANCE ? <FiCheckCircle /> : <FiAlertCircle />}
                {attendancePercentage >= MIN_ATTENDANCE
                  ? `Great job! You are above the ${MIN_ATTENDANCE}% requirement.`
                  : `Your attendance is below ${MIN_ATTENDANCE}%. Please attend regularly.`}
              </p>
            )}
          </Card>

          {/* FEES - dark "wallet" card */}
          <section className="sd-card sd-wallet" id="sd-fees">
            <header className="sd-wallet__top">
              <span className="sd-wallet__label">
                <FiCreditCard aria-hidden="true" /> Fee Summary
              </span>
              <span className="sd-wallet__chip">
                {totalFees > 0 ? `${feeProgress}% paid` : "No record"}
              </span>
            </header>

            <div className="sd-wallet__amount">
              <small>Total outstanding</small>
              <strong>{formatCurrency(outstanding)}</strong>
            </div>

            <ProgressBar
              value={feeProgress}
              tone="gold"
              label="Overall fee payment progress"
            />

            <div className="sd-fee-rows">
              <div>
                <span>Total fees</span>
                <strong>{formatCurrency(totalFees)}</strong>
              </div>
              <div>
                <span>Total paid</span>
                <strong className="is-good">{formatCurrency(totalPaid)}</strong>
              </div>
              <div>
                <span>Outstanding</span>
                <strong className="is-bad">{formatCurrency(outstanding)}</strong>
              </div>
            </div>

            <div className="sd-subhead">
              <h3>
                Recent payments
                {payments.isDemo && <em className="sd-demo">Sample data</em>}
              </h3>
            </div>

            {payments.items.length === 0 ? (
              <p className="sd-wallet__empty">No payments recorded yet.</p>
            ) : (
              <ul className="sd-payments">
                {payments.items.slice(0, 3).map((item, index) => (
                  <li key={item.id || index}>
                    <span className="sd-payments__icon">
                      <FiFileText />
                    </span>

                    <div>
                      <strong>{formatCurrency(item.amount)}</strong>
                      <small>
                        {item.receiptNo || "Receipt"} • {item.mode || "—"}
                      </small>
                    </div>

                    <time>{formatDate(item.date, "—")}</time>
                  </li>
                ))}
              </ul>
            )}

            <p className="sd-note">
              For payment clarification, please contact your institute office.
            </p>
          </section>

          <Card
            title="Assignments Due"
            subtitle="Work that needs your attention."
            icon={FiEdit3}
            demo={assignments.isDemo}
            action={
              <button
                type="button"
                className="sd-link"
                onClick={() => navigate("/student/assignments")}
              >
                View all <FiArrowRight aria-hidden="true" />
              </button>
            }
          >
            {pendingAssignments.length === 0 ? (
              <EmptyState
                icon={FiCheckCircle}
                title="All caught up"
                text="You have no pending assignments."
              />
            ) : (
              <ul className="sd-tasks">
                {pendingAssignments.slice(0, 4).map((item, index) => {
                  const days = daysFromToday(item.dueAt);

                  return (
                    <li key={item.id || index}>
                      <div>
                        <strong>{item.title}</strong>
                        <small>{item.course || "Course"}</small>
                      </div>

                      <span
                        className={`sd-pill ${
                          days !== null && days <= 1 ? "sd-pill--warn" : ""
                        } ${days !== null && days < 0 ? "sd-pill--bad" : ""}`}
                      >
                        {relativeDays(days) || "No deadline"}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card
            title="Announcements"
            subtitle="Latest updates from your institute."
            icon={FiBell}
            demo={announcements.isDemo}
          >
            {announcements.items.length === 0 ? (
              <EmptyState
                icon={FiBell}
                title="No announcements"
                text="New notices will appear here."
              />
            ) : (
              <ul className="sd-notices">
                {announcements.items.slice(0, 4).map((item, index) => (
                  <li key={item.id || index} className={`sd-notice sd-notice--${item.type || "info"}`}>
                    <span className="sd-notice__bar" aria-hidden="true" />

                    <div>
                      <strong>{item.title}</strong>
                      <p>{item.message}</p>
                      <small>{formatDate(item.date, "")}</small>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <footer className="sd-footer">
        <span>
          <FiAward />
        </span>
        <p>
          Your dashboard shows information linked to your student account. If
          any detail looks incorrect, please contact your institute
          administrator.
        </p>
      </footer>
    </div>
  );
};

export default StudentDashboard;