import { useEffect, useMemo, useRef, useState } from "react";
import {
  FiAlertCircle,
  FiArrowRight,
  FiAward,
  FiBookOpen,
  FiBriefcase,
  FiCalendar,
  FiCheckCircle,
  FiClipboard,
  FiClock,
  FiCode,
  FiCreditCard,
  FiDollarSign,
  FiFileText,
  FiLifeBuoy,
  FiPieChart,
  FiRefreshCw,
  FiSearch,
  FiTrendingUp,
  FiUserCheck,
  FiUserPlus,
  FiUsers,
  FiVideo,
  FiX,
} from "react-icons/fi";
import { useNavigate } from "react-router-dom";

import api from "../../services/api";
import FeeCollection from "../../components/dashboard/FeeCollection";
import RecentAdmissions from "../../components/dashboard/RecentAdmissions";
import TodaysClasses from "../../components/dashboard/TodaysClasses";
import PendingActions from "../../components/dashboard/PendingActions";

import "./admindashboard.css";

/* ==================================================================
   SAMPLE DATA  (jahan API nahi hai wahan yeh dikhta hai)
   Jab API ready ho, bas yahan ki value ko state se replace kar do.
================================================================== */

const SAMPLE = {
  attendance: { present: 182, absent: 14, late: 9, leave: 5 },

  feeStatus: [
    { label: "Fully paid", value: 142, color: "#12b76a" },
    { label: "Partially paid", value: 64, color: "#f79009" },
    { label: "Not paid", value: 42, color: "#f04438" },
  ],

  results: { passPercent: 86, average: 72, published: 18, draft: 4 },
  topStudents: [
    { name: "Priya Verma", course: "Web Development", score: 96 },
    { name: "Rahul Sharma", course: "Python", score: 93 },
    { name: "Ankit Singh", course: "Data Science", score: 91 },
  ],

  expenses: [
    { label: "Salaries", value: 320000, color: "#4338ca" },
    { label: "Rent", value: 120000, color: "#7a5af8" },
    { label: "Utilities", value: 64000, color: "#2e90fa" },
    { label: "Marketing", value: 70000, color: "#f79009" },
    { label: "Other", value: 46000, color: "#98a2b3" },
  ],

  courses: [
    { name: "Web Development", students: 64 },
    { name: "Python Programming", students: 48 },
    { name: "Data Science", students: 36 },
    { name: "Digital Marketing", students: 27 },
    { name: "Graphic Design", students: 17 },
  ],

  liveExams: [
    { title: "Python Basics - Unit Test", batch: "Batch A", info: "112 / 120 students writing", live: true },
    { title: "Web Development - Mid Term", batch: "Batch B", info: "Tomorrow, 10:00 AM", live: false },
    { title: "Data Science - Quiz 3", batch: "Batch C", info: "10 Dec, 2:00 PM", live: false },
  ],

  attention: [
    { icon: FiCalendar, label: "Leave requests waiting", count: 7, path: "/admin/leaves", tone: "amber" },
    { icon: FiLifeBuoy, label: "Open help desk tickets", count: 12, path: "/admin/help-desk", tone: "red" },
    { icon: FiAward, label: "Results ready to publish", count: 4, path: "/admin/results", tone: "purple" },
    { icon: FiFileText, label: "Draft notes not published", count: 6, path: "/admin/notes", tone: "blue" },
    { icon: FiCreditCard, label: "Fees overdue this week", count: 23, path: "/admin/fees", tone: "red" },
  ],

  tickets: { open: 12, progress: 5, resolved: 86 },
  ticketList: [
    { title: "Unable to download certificate", by: "Rahul Sharma", priority: "High" },
    { title: "Fee receipt not generated", by: "Neha Gupta", priority: "Medium" },
    { title: "Assignment upload failing", by: "Karan Patel", priority: "Low" },
  ],

  leaves: [
    { name: "Aman Joshi", type: "Sick leave", days: "2 days", status: "Pending" },
    { name: "Sneha Rao", type: "Casual leave", days: "1 day", status: "Approved" },
    { name: "Vikas Mehta", type: "Emergency", days: "3 days", status: "Pending" },
    { name: "Pooja Nair", type: "Sick leave", days: "1 day", status: "Rejected" },
  ],

  staff: [
    { role: "Admins", count: 3, color: "#4338ca" },
    { role: "Teachers", count: 18, color: "#12b76a" },
    { role: "Accountants", count: 2, color: "#f79009" },
    { role: "Support staff", count: 6, color: "#2e90fa" },
  ],

  practice: { sessions: 420, avgScore: 68, active: 96 },

  activity: [
    { icon: FiUserPlus, text: "New admission added - Rahul Sharma", time: "10 min ago", tone: "green" },
    { icon: FiDollarSign, text: "Fee received ₹12,000 - Priya Verma", time: "35 min ago", tone: "purple" },
    { icon: FiFileText, text: "Notes published - React Hooks Chapter 3", time: "2 hrs ago", tone: "amber" },
    { icon: FiAward, text: "Certificate generated - Python Basics (24)", time: "Yesterday", tone: "blue" },
    { icon: FiClipboard, text: "Assignment created - HTML Forms", time: "Yesterday", tone: "red" },
  ],
};

/* ------------------------------------------------------------------ */

const formatCurrency = (value) =>
  `₹${Math.trunc(Number(value) || 0).toLocaleString("en-IN")}`;

const compact = (value) => {
  const n = Number(value) || 0;
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(1)}Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) return `₹${(n / 1000).toFixed(1)}K`;
  return `₹${n}`;
};

const formatDate = () =>
  new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date());

const getGreeting = () => {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
};

const getFullName = (student) =>
  [student?.firstName, student?.surname].filter(Boolean).join(" ") ||
  "Unnamed student";

const Sample = () => <b className="db-sample">Sample</b>;

const Panel = ({ title, hint, sample, link, onLink, children, className = "" }) => (
  <section className={`db-panel ${className}`}>
    <div className="db-panel-head">
      <div>
        <h3>
          {title} {sample && <Sample />}
        </h3>
        {hint && <span>{hint}</span>}
      </div>
      {link && (
        <button type="button" className="db-link" onClick={onLink}>
          {link} <FiArrowRight />
        </button>
      )}
    </div>
    {children}
  </section>
);

const Donut = ({ segments, center, sub }) => {
  const total = segments.reduce((sum, s) => sum + s.value, 0) || 1;
  let acc = 0;
  const stops = segments
    .map((s) => {
      const from = (acc / total) * 100;
      acc += s.value;
      return `${s.color} ${from}% ${(acc / total) * 100}%`;
    })
    .join(", ");

  return (
    <div className="db-donut" style={{ background: `conic-gradient(${stops})` }}>
      <div>
        <strong>{center}</strong>
        <small>{sub}</small>
      </div>
    </div>
  );
};

const Legend = ({ items, money }) => (
  <ul className="db-legend">
    {items.map((item) => (
      <li key={item.label || item.role}>
        <i style={{ background: item.color }} />
        <span>{item.label || item.role}</span>
        <b>{money ? compact(item.value) : item.value ?? item.count}</b>
      </li>
    ))}
  </ul>
);

const Dashboard = () => {
  const navigate = useNavigate();

  const [summary, setSummary] = useState(null);
  const [admissions, setAdmissions] = useState([]);
  const [feeData, setFeeData] = useState([]);
  const [pendingActions, setPendingActions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [studentSearch, setStudentSearch] = useState("");
  const [studentResults, setStudentResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchBox = useRef(null);

  const loadDashboard = async () => {
    setLoading(true);
    setError("");

    try {
      const [summaryResponse, admissionsResponse, feeResponse, pendingResponse] =
        await Promise.all([
          api.get("/dashboard/summary"),
          api.get("/dashboard/recent-admissions"),
          api.get("/dashboard/fee-summary"),
          api.get("/dashboard/pending-actions"),
        ]);

      setSummary(summaryResponse.data?.data || {});
      setAdmissions(admissionsResponse.data?.data || []);
      setFeeData(feeResponse.data?.data?.monthly || []);
      setPendingActions(pendingResponse.data?.data || []);
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
          "Unable to load dashboard data. Please retry."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  // Search the existing students API while the admin types.
  useEffect(() => {
    const query = studentSearch.trim();
    let cancelled = false;

    setSearchError("");

    if (query.length < 2) {
      setStudentResults([]);
      setSearchLoading(false);
      return undefined;
    }

    setSearchLoading(true);

    const timer = setTimeout(async () => {
      try {
        const response = await api.get("/students", {
          params: {
            search: query,
            page: 1,
            limit: 8,
            sortBy: "firstName",
            sortOrder: "asc",
          },
        });

        if (cancelled) return;

        const rows = response.data?.data?.students;
        setStudentResults(Array.isArray(rows) ? rows : []);
      } catch (requestError) {
        if (cancelled) return;

        setStudentResults([]);
        setSearchError(
          requestError.response?.data?.message ||
            "Unable to search students. Please try again."
        );
      } finally {
        if (!cancelled) setSearchLoading(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [studentSearch]);

  // Close the result list when clicking outside the search box.
  useEffect(() => {
    const onDown = (event) => {
      if (searchBox.current && !searchBox.current.contains(event.target)) {
        setSearchOpen(false);
      }
    };

    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const netBalance =
    (Number(summary?.feesCollected) || 0) -
    (Number(summary?.totalExpenses) || 0);

  const collected = Number(summary?.feesCollected) || 0;
  const pending = Number(summary?.pendingFees) || 0;
  const collectionRate =
    collected + pending > 0
      ? Math.round((collected / (collected + pending)) * 100)
      : 0;

  const kpis = useMemo(
    () => [
      { title: "Total Students", value: summary?.totalStudents ?? 0, note: "Enrolled in institute", icon: FiUsers, tone: "success" },
      { title: "Active Courses", value: summary?.activeCourses ?? 0, note: "Running right now", icon: FiBookOpen, tone: "purple" },
      { title: "New Admissions", value: summary?.newAdmissions ?? 0, note: "This month", icon: FiUserPlus, tone: "bluewarning" },
      { title: "Outstanding Fees", value: formatCurrency(summary?.pendingFees), note: "Yet to be collected", icon: FiAlertCircle, tone: "warning" },
      { title: "Fees Collected", value: formatCurrency(summary?.feesCollected), note: "This year", icon: FiDollarSign, tone: "success" },
      { title: "Total Expenses", value: formatCurrency(summary?.totalExpenses), note: "This year", icon: FiTrendingUp, tone: "danger" },
      { title: "Net Balance", value: formatCurrency(netBalance), note: "Collected - Expenses", icon: FiCheckCircle, tone: "purple" },
      { title: "Collection Rate", value: `${collectionRate}%`, note: "Collected vs total fees", icon: FiPieChart, tone: "bluewarning" },
    ],
    [summary, netBalance, collectionRate]
  );

  // One tile per module. Real numbers where the summary API has them,
  // everything else is sample. Change `path` to your real routes.
  const modules = [
    { label: "Students", icon: FiUsers, tone: "green", value: summary?.totalStudents ?? 0, sub: `${summary?.newAdmissions ?? 0} new this month`, path: "/admin/students" },
    { label: "Fee Management", icon: FiCreditCard, tone: "purple", value: compact(summary?.feesCollected), sub: `${compact(summary?.pendingFees)} pending`, path: "/admin/fees" },
    { label: "Results", icon: FiAward, tone: "amber", value: SAMPLE.results.published, sub: `${SAMPLE.results.draft} drafts to publish`, path: "/admin/results" },
    { label: "Notes", icon: FiFileText, tone: "blue", value: 64, sub: "6 drafts", path: "/admin/notes" },
    { label: "Assignments", icon: FiClipboard, tone: "teal", value: 28, sub: "9 due this week", path: "/admin/assignments" },
    { label: "Leave Management", icon: FiCalendar, tone: "pink", value: 7, sub: "pending approval", path: "/admin/leaves" },
    { label: "Help Desk", icon: FiLifeBuoy, tone: "red", value: SAMPLE.tickets.open, sub: `${SAMPLE.tickets.progress} in progress`, path: "/admin/help-desk" },
    { label: "Practice Zone", icon: FiCode, tone: "purple", value: SAMPLE.practice.sessions, sub: `${SAMPLE.practice.active} active learners`, path: "/admin/practice-zone" },
    { label: "Live Exams", icon: FiVideo, tone: "red", value: 1, sub: "live right now", path: "/admin/live-exams" },
    { label: "Certificates", icon: FiAward, tone: "green", value: 214, sub: "24 issued this month", path: "/admin/certificates" },
    { label: "Expenses", icon: FiTrendingUp, tone: "amber", value: compact(summary?.totalExpenses), sub: "this year", path: "/admin/expenses" },
    { label: "Staff & Roles", icon: FiBriefcase, tone: "blue", value: SAMPLE.staff.reduce((s, r) => s + r.count, 0), sub: `${SAMPLE.staff.length} roles`, path: "/admin/staff" },
  ];

  const quickActions = [
    { label: "Add Admission", icon: FiUserPlus, path: "/admin/admissions" },
    { label: "Collect Fee", icon: FiCreditCard, path: "/admin/payments" },
    { label: "Add Note", icon: FiFileText, path: "/admin/notes" },
    { label: "New Assignment", icon: FiClipboard, path: "/admin/assignments" },
  ];

  const openStudentDetails = (student) => {
    if (!student?._id) {
      setSearchError("Unable to open this student. Student ID is missing.");
      return;
    }

    setSearchOpen(false);
    setSearchError("");
    navigate(`/admin/students/${student._id}/details`);
  };

  const clearStudentSearch = () => {
    setStudentSearch("");
    setStudentResults([]);
    setSearchError("");
    setSearchOpen(false);
  };

  const att = SAMPLE.attendance;
  const attTotal = att.present + att.absent + att.late + att.leave;
  const attPercent = Math.round((att.present / attTotal) * 100);
  const maxStudents = Math.max(...SAMPLE.courses.map((c) => c.students));
  const feeTotal = SAMPLE.feeStatus.reduce((s, f) => s + f.value, 0);
  const expenseTotal = SAMPLE.expenses.reduce((s, e) => s + e.value, 0);
  const staffTotal = SAMPLE.staff.reduce((s, r) => s + r.count, 0);

  return (
    <div className="dashboard-page db-page">
      {error && (
        <div className="dashboard-error">
          <strong>Dashboard data could not be loaded.</strong>
          <span>{error}</span>
          <button type="button" onClick={loadDashboard}>
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="dbskel" role="status" aria-busy="true" aria-label="Loading dashboard">
          <div className="dbskel-box dbskel-hero" />

          <div className="db-kpis">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="dbskel-card">
                <div className="dbskel-box dbskel-icon" />
                <div className="dbskel-box dbskel-line dbskel-w50" />
                <div className="dbskel-box dbskel-value" />
                <div className="dbskel-box dbskel-line dbskel-w70" />
              </div>
            ))}
          </div>

          <div className="db-grid db-g-3-2">
            <div className="dbskel-card">
              <div className="dbskel-box dbskel-title" />
              <div className="dbskel-box dbskel-input" />
            </div>
            <div className="dbskel-card">
              <div className="dbskel-box dbskel-title" />
              {Array.from({ length: 5 }, (_, i) => (
                <div key={i} className="dbskel-box dbskel-row" />
              ))}
            </div>
          </div>

          <div className="db-modules">
            {Array.from({ length: 12 }, (_, i) => (
              <div key={i} className="dbskel-card">
                <div className="dbskel-box dbskel-icon" />
                <div className="dbskel-box dbskel-line dbskel-w70" />
                <div className="dbskel-box dbskel-value" />
              </div>
            ))}
          </div>

          <div className="db-grid db-g-2-1">
            <div className="dbskel-card">
              <div className="dbskel-box dbskel-title" />
              <div className="dbskel-box dbskel-chart" />
            </div>
            <div className="dbskel-card">
              <div className="dbskel-box dbskel-title" />
              <div className="dbskel-box dbskel-circle" />
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* ---------- HERO ---------- */}
          <header className="db-hero">
            <div className="db-hero-text">
              <span className="db-date">
                <FiCalendar /> {formatDate()}
              </span>
              <h1>
                {getGreeting()}, {summary?.instituteName || "Admin"} 👋
              </h1>
              <p>
                Students, fees, exams and staff - your whole institute at a glance.
              </p>
            </div>

            <div className="db-hero-actions">
              {quickActions.map(({ label, icon: Icon, path }) => (
                <button key={label} type="button" onClick={() => navigate(path)}>
                  <Icon /> {label}
                </button>
              ))}
              <button type="button" className="db-round" onClick={loadDashboard} title="Refresh" aria-label="Refresh dashboard">
                <FiRefreshCw />
              </button>
            </div>
          </header>

          {/* ---------- KPI CARDS ---------- */}
          <section className="db-kpis">
            {kpis.map(({ title, value, note, icon: Icon, tone }) => (
              <article key={title} className={`dashboard-stat-card card-${tone}`}>
                <div className="stat-card-top">
                  <div className={`stat-icon stat-icon-${tone}`}>
                    <Icon />
                  </div>
                </div>
                <div className="stat-card-body">
                  <span className="stat-card-title">{title}</span>
                  <strong className="stat-card-value">{value}</strong>
                  <small className="db-kpi-note">{note}</small>
                </div>
              </article>
            ))}
          </section>

          {/* ---------- SEARCH + ATTENTION ---------- */}
          <section className="db-grid db-g-3-2">
            <Panel title="Find Student" hint="Search by name, roll number, mobile or email">
              <div className="db-search" ref={searchBox}>
                <div className="db-search-box">
                  <FiSearch />
                  <input
                    type="search"
                    placeholder="Start typing a student's name..."
                    value={studentSearch}
                    autoComplete="off"
                    aria-label="Search students"
                    onFocus={() => setSearchOpen(true)}
                    onChange={(event) => {
                      setStudentSearch(event.target.value);
                      setSearchOpen(true);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") setSearchOpen(false);

                      if (event.key === "Enter" && studentResults.length > 0) {
                        event.preventDefault();
                        openStudentDetails(studentResults[0]);
                      }
                    }}
                  />
                  {studentSearch && (
                    <button type="button" aria-label="Clear student search" title="Clear search" onClick={clearStudentSearch}>
                      <FiX />
                    </button>
                  )}
                </div>


                {searchOpen && studentSearch.trim().length >= 2 && (
                  <div className="db-results" role="listbox" aria-label="Matching students">
                    {searchLoading ? (
                      <div className="db-result-msg">Searching students...</div>
                    ) : searchError ? (
                      <div className="db-result-msg db-error" role="alert">{searchError}</div>
                    ) : studentResults.length === 0 ? (
                      <div className="db-result-msg">No matching students found.</div>
                    ) : (
                      studentResults.map((student) => (
                        <button
                          key={student._id}
                          type="button"
                          role="option"
                          aria-selected="false"
                          className="db-result"
                          onClick={() => openStudentDetails(student)}
                        >
                          <i>{(student.firstName || "S").charAt(0).toUpperCase()}</i>
                          <span>
                            <strong>{getFullName(student)}</strong>
                            <small>
                              {student.rollNo || "No roll number"}
                              {student.mobile ? ` · ${student.mobile}` : ""}
                            </small>
                          </span>
                          <em className={student.status === "active" ? "is-active" : ""}>
                            {student.status || ""}
                          </em>
                        </button>
                      ))
                    )}
                  </div>
                )}

                {searchError && !searchOpen && (
                  <p className="db-hint db-error" role="alert">{searchError}</p>
                )}

                {studentSearch.trim().length > 0 && studentSearch.trim().length < 2 && (
                  <p className="db-hint">Enter at least 2 characters to search.</p>
                )}
              </div>
            </Panel>

            <Panel title="Needs your attention" hint="Things waiting for an admin" sample>
              <ul className="db-attention">
                {SAMPLE.attention.map(({ icon: Icon, label, count, path, tone }) => (
                  <li key={label}>
                    <button type="button" onClick={() => navigate(path)}>
                      <i className={`t-${tone}`}><Icon /></i>
                      <span>{label}</span>
                      <b className={`t-${tone}`}>{count}</b>
                      <FiArrowRight />
                    </button>
                  </li>
                ))}
              </ul>
            </Panel>
          </section>

          {/* ---------- ALL MODULES ---------- */}
          <section>
            <div className="db-section-title">
              <h2>All modules at a glance</h2>
              <span>Click any card to open that module</span>
            </div>

            <div className="db-modules">
              {modules.map(({ label, icon: Icon, tone, value, sub, path }) => (
                <button key={label} type="button" className="db-module" onClick={() => navigate(path)}>
                  <i className={`t-${tone}`}><Icon /></i>
                  <span>{label}</span>
                  <strong>{value}</strong>
                  <small>{sub}</small>
                </button>
              ))}
            </div>
          </section>

          {/* ---------- MONEY ---------- */}
          <section className="db-grid db-g-2-1">
            <FeeCollection data={feeData} />

            <Panel title="Fee status" hint="Students by payment status" sample link="Open fees" onLink={() => navigate("/admin/fees")}>
              <div className="db-split">
                <Donut segments={SAMPLE.feeStatus} center={feeTotal} sub="students" />
                <Legend items={SAMPLE.feeStatus} />
              </div>
            </Panel>
          </section>

          <section className="db-grid db-g-1-1">
            <Panel title="Where the money goes" hint="Expenses by category" sample link="Open expenses" onLink={() => navigate("/admin/expenses")}>
              <div className="db-split">
                <Donut segments={SAMPLE.expenses} center={compact(expenseTotal)} sub="total" />
                <Legend items={SAMPLE.expenses} money />
              </div>
            </Panel>

            <Panel title="Students by course" hint="Where your students are enrolled" sample>
              <ul className="db-bars">
                {SAMPLE.courses.map((course) => (
                  <li key={course.name}>
                    <div><span>{course.name}</span><b>{course.students}</b></div>
                    <p><i style={{ width: `${(course.students / maxStudents) * 100}%` }} /></p>
                  </li>
                ))}
              </ul>
            </Panel>
          </section>

          {/* ---------- EXAMS + RESULTS ---------- */}
          <section className="db-grid db-g-1-1">
            <Panel title="Live & upcoming exams" hint="Online exams in progress" sample link="Open exams" onLink={() => navigate("/admin/live-exams")}>
              <ul className="db-exams">
                {SAMPLE.liveExams.map((exam) => (
                  <li key={exam.title} className={exam.live ? "is-live" : ""}>
                    <div>
                      <strong>{exam.title}</strong>
                      <small>{exam.batch} · {exam.info}</small>
                    </div>
                    {exam.live ? (
                      <span className="db-live"><i /> LIVE</span>
                    ) : (
                      <span className="db-soon"><FiClock /> Soon</span>
                    )}
                  </li>
                ))}
              </ul>
            </Panel>

            <Panel title="Result performance" hint="Across all published results" sample link="Open results" onLink={() => navigate("/admin/results")}>
              <div className="db-mini-stats">
                <div><strong>{SAMPLE.results.passPercent}%</strong><small>Pass rate</small></div>
                <div><strong>{SAMPLE.results.average}</strong><small>Average marks</small></div>
                <div><strong>{SAMPLE.results.published}</strong><small>Published</small></div>
              </div>

              <h4 className="db-sub">Top performers</h4>
              <ul className="db-top">
                {SAMPLE.topStudents.map((student, index) => (
                  <li key={student.name}>
                    <b>{index + 1}</b>
                    <span>
                      <strong>{student.name}</strong>
                      <small>{student.course}</small>
                    </span>
                    <em>{student.score}%</em>
                  </li>
                ))}
              </ul>
            </Panel>
          </section>

          {/* ---------- ATTENDANCE + PRACTICE ---------- */}
          <section className="db-grid db-g-1-1">
            <Panel title="Today's attendance" hint="Students present today" sample>
              <div className="db-split">
                <Donut
                  segments={[
                    { value: att.present, color: "#12b76a" },
                    { value: att.absent, color: "#f04438" },
                    { value: att.late, color: "#f79009" },
                    { value: att.leave, color: "#2e90fa" },
                  ]}
                  center={`${attPercent}%`}
                  sub="present"
                />
                <Legend
                  items={[
                    { label: "Present", value: att.present, color: "#12b76a" },
                    { label: "Absent", value: att.absent, color: "#f04438" },
                    { label: "Late", value: att.late, color: "#f79009" },
                    { label: "On leave", value: att.leave, color: "#2e90fa" },
                  ]}
                />
              </div>
            </Panel>

            <Panel title="Practice zone" hint="Self-practice by students" sample link="Open practice" onLink={() => navigate("/admin/practice-zone")}>
              <div className="db-mini-stats">
                <div><strong>{SAMPLE.practice.sessions}</strong><small>Sessions this week</small></div>
                <div><strong>{SAMPLE.practice.avgScore}%</strong><small>Average score</small></div>
                <div><strong>{SAMPLE.practice.active}</strong><small>Active learners</small></div>
              </div>
            </Panel>
          </section>

          {/* ---------- SUPPORT + LEAVE ---------- */}
          <section className="db-grid db-g-1-1">
            <Panel title="Help desk" hint="Latest student queries" sample link="Open help desk" onLink={() => navigate("/admin/help-desk")}>
              <div className="db-chips">
                <span className="t-red">{SAMPLE.tickets.open} open</span>
                <span className="t-amber">{SAMPLE.tickets.progress} in progress</span>
                <span className="t-green">{SAMPLE.tickets.resolved} resolved</span>
              </div>

              <ul className="db-rows">
                {SAMPLE.ticketList.map((ticket) => (
                  <li key={ticket.title}>
                    <span>
                      <strong>{ticket.title}</strong>
                      <small>by {ticket.by}</small>
                    </span>
                    <em className={`pr-${ticket.priority.toLowerCase()}`}>{ticket.priority}</em>
                  </li>
                ))}
              </ul>
            </Panel>

            <Panel title="Leave requests" hint="Staff and student leaves" sample link="Open leaves" onLink={() => navigate("/admin/leaves")}>
              <ul className="db-rows">
                {SAMPLE.leaves.map((leave) => (
                  <li key={leave.name}>
                    <span>
                      <strong>{leave.name}</strong>
                      <small>{leave.type} · {leave.days}</small>
                    </span>
                    <em className={`st-${leave.status.toLowerCase()}`}>{leave.status}</em>
                  </li>
                ))}
              </ul>
            </Panel>
          </section>

          {/* ---------- EXISTING LIVE DATA ---------- */}
          <section className="db-grid db-g-1-1">
            <RecentAdmissions admissions={admissions} />
            <PendingActions actions={pendingActions} />
          </section>

          <section className="db-grid db-g-1-1">
            <TodaysClasses />

            <Panel title="Staff & roles" hint={`${staffTotal} team members`} sample link="Manage staff" onLink={() => navigate("/admin/staff")}>
              <ul className="db-bars">
                {SAMPLE.staff.map((role) => (
                  <li key={role.role}>
                    <div><span>{role.role}</span><b>{role.count}</b></div>
                    <p><i style={{ width: `${(role.count / staffTotal) * 100}%`, background: role.color }} /></p>
                  </li>
                ))}
              </ul>
            </Panel>
          </section>

          {/* ---------- ACTIVITY ---------- */}
          <Panel title="Recent activity" hint="Latest updates across the institute" sample>
            <ul className="db-activity">
              {SAMPLE.activity.map(({ icon: Icon, text, time, tone }) => (
                <li key={text}>
                  <i className={`t-${tone}`}><Icon /></i>
                  <span>{text}</span>
                  <small>{time}</small>
                </li>
              ))}
            </ul>
          </Panel>
        </>
      )}
    </div>
  );
};

export default Dashboard;