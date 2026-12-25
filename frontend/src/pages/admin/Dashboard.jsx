import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FiAlertCircle,
  FiArrowRight,
  FiAward,
  FiBell,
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
  FiUserPlus,
  FiUsers,
  FiVideo,
  FiX,
} from "react-icons/fi";
import { useNavigate } from "react-router-dom";

import dashboardService from "../../services/dashboardService";
import FeeCollection from "../../components/dashboard/FeeCollection";
import RecentAdmissions from "../../components/dashboard/RecentAdmissions";
import TodaysClasses from "../../components/dashboard/TodaysClasses";
import PendingActions from "../../components/dashboard/PendingActions";

import "./admindashboard.css";

/* ------------------------------------------------------------------ */

const IST_TIME_ZONE = "Asia/Kolkata";

const ATTENTION_ICONS = {
  "pending-leaves": FiCalendar,
  "open-tickets": FiLifeBuoy,
  "draft-results": FiAward,
  "draft-notes": FiFileText,
  "pending-fee-admissions": FiCreditCard,
  "pending-payments": FiDollarSign,
};

const ACTIVITY_ICONS = {
  admission: FiUserPlus,
  payment: FiDollarSign,
  note: FiFileText,
  assignment: FiClipboard,
  certificate: FiAward,
};

const formatCurrency = (value) =>
  `₹${Math.trunc(Number(value) || 0).toLocaleString("en-IN")}`;

const compact = (value) => {
  const n = Number(value) || 0;
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(1)}Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) return `₹${(n / 1000).toFixed(1)}K`;
  return `₹${Math.trunc(n)}`;
};

const formatDateTime = (date = new Date()) =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TIME_ZONE,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);

const getGreeting = (date = new Date()) => {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: IST_TIME_ZONE,
      hour: "numeric",
      hour12: false,
    }).format(date)
  );
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
};

const formatExamScheduleDate = (dateStr, startTime, endTime) => {
  if (!dateStr) return `${startTime || ""}`.trim();
  const parsed = new Date(`${dateStr}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return `${dateStr} ${startTime || ""}`.trim();

  const label = new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  }).format(parsed);

  const timeRange = startTime && endTime ? `${startTime}–${endTime}` : startTime || "";
  return [label, timeRange].filter(Boolean).join(", ");
};

const formatRelativeTime = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin} min ago`;

  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `${diffHrs} hr${diffHrs === 1 ? "" : "s"} ago`;

  const diffDays = Math.floor(diffHrs / 24);
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays} days ago`;

  return new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TIME_ZONE,
    day: "numeric",
    month: "short",
  }).format(date);
};

const getFullName = (student) =>
  [student?.firstName, student?.surname].filter(Boolean).join(" ") ||
  "Unnamed student";

const statusClassName = (status = "") =>
  String(status).toLowerCase().replace(/\s+/g, "-");

const Panel = ({ title, hint, link, onLink, children, className = "" }) => (
  <section className={`db-panel ${className}`}>
    <div className="db-panel-head">
      <div>
        <h3>{title}</h3>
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

const EmptyMessage = ({ title, description }) => (
  <div className="db-empty-panel">
    <strong>{title}</strong>
    {description && <span>{description}</span>}
  </div>
);

const Donut = ({ segments = [], center, sub }) => {
  const total = segments.reduce((sum, s) => sum + (Number(s.value) || 0), 0);
  let background = "#eef0f4";

  if (total > 0) {
    let acc = 0;
    const stops = segments
      .filter((s) => (Number(s.value) || 0) > 0)
      .map((s) => {
        const val = Number(s.value) || 0;
        const from = (acc / total) * 100;
        acc += val;
        return `${s.color} ${from}% ${(acc / total) * 100}%`;
      })
      .join(", ");
    background = `conic-gradient(${stops})`;
  }

  return (
    <div className="db-donut" style={{ background }}>
      <div>
        <strong>{center}</strong>
        <small>{sub}</small>
      </div>
    </div>
  );
};

const Legend = ({ items = [], money = false }) => (
  <ul className="db-legend">
    {items.map((item) => (
      <li key={item.label || item.role}>
        <i style={{ background: item.color }} />
        <span>{item.label || item.role}</span>
        <b>{money ? compact(item.value) : item.value ?? item.count ?? 0}</b>
      </li>
    ))}
  </ul>
);

const getErrorMessage = (reason, fallback) =>
  reason?.response?.data?.message || reason?.message || fallback;

const Dashboard = () => {
  const navigate = useNavigate();

  const [now, setNow] = useState(() => new Date());
  const [summary, setSummary] = useState(null);
  const [admissions, setAdmissions] = useState([]);
  const [feeData, setFeeData] = useState([]);
  const [pendingActions, setPendingActions] = useState([]);
  const [overview, setOverview] = useState(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [overviewError, setOverviewError] = useState("");

  const [studentSearch, setStudentSearch] = useState("");
  const [studentResults, setStudentResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);

  const searchBox = useRef(null);
  const requestIdRef = useRef(0);

  // Keep date/time and greeting current in IST.
  useEffect(() => {
    const interval = setInterval(() => {
      setNow(new Date());
    }, 30000);
    return () => clearInterval(interval);
  }, []);

  const loadDashboard = useCallback(async ({ isRefresh = false } = {}) => {
    const requestId = ++requestIdRef.current;

    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError("");
    setOverviewError("");

    const results = await Promise.allSettled([
      dashboardService.getSummary(),
      dashboardService.getRecentAdmissions(),
      dashboardService.getFeeSummary(),
      dashboardService.getPendingActions(),
      dashboardService.getOverview(),
    ]);

    if (requestId !== requestIdRef.current) return;

    const [
      summaryResult,
      admissionsResult,
      feeResult,
      pendingResult,
      overviewResult,
    ] = results;

    const errors = [];

    if (summaryResult.status === "fulfilled") {
      setSummary(summaryResult.value.data?.data || {});
    } else {
      setSummary(null);
      errors.push(
        getErrorMessage(summaryResult.reason, "Unable to load summary metrics.")
      );
    }

    if (admissionsResult.status === "fulfilled") {
      setAdmissions(admissionsResult.value.data?.data || []);
    } else {
      setAdmissions([]);
      errors.push(
        getErrorMessage(admissionsResult.reason, "Unable to load recent admissions.")
      );
    }

    if (feeResult.status === "fulfilled") {
      setFeeData(feeResult.value.data?.data?.monthly || []);
    } else {
      setFeeData([]);
      errors.push(
        getErrorMessage(feeResult.reason, "Unable to load fee collection chart.")
      );
    }

    if (pendingResult.status === "fulfilled") {
      setPendingActions(pendingResult.value.data?.data || []);
    } else {
      setPendingActions([]);
      errors.push(
        getErrorMessage(pendingResult.reason, "Unable to load pending actions.")
      );
    }

    if (overviewResult.status === "fulfilled") {
      setOverview(overviewResult.value.data?.data || null);
    } else {
      const msg = getErrorMessage(
        overviewResult.reason,
        "Unable to load extended dashboard analytics."
      );
      setOverview(null);
      setOverviewError(msg);
      errors.push(msg);
    }

    if (errors.length > 0) {
      setError(
        errors.length === results.length
          ? errors[0]
          : `Some dashboard sections could not be loaded: ${errors[0]}`
      );
    }

    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    loadDashboard();
    return () => {
      requestIdRef.current += 1;
    };
  }, [loadDashboard]);

  // Search the existing students API while the admin types.
  useEffect(() => {
    const query = studentSearch.trim();
    const controller = new AbortController();
    let cancelled = false;

    setSearchError("");

    if (query.length < 2) {
      setStudentResults([]);
      setSearchLoading(false);
      return () => {
        cancelled = true;
        controller.abort();
      };
    }

    setSearchLoading(true);

    const timer = setTimeout(async () => {
      try {
        const response = await dashboardService.searchStudents(query, {
          signal: controller.signal,
        });

        if (cancelled) return;

        const rows = response.data?.data?.students;
        setStudentResults(Array.isArray(rows) ? rows : []);
      } catch (requestError) {
        if (
          cancelled ||
          requestError?.code === "ERR_CANCELED" ||
          requestError?.name === "CanceledError"
        ) {
          return;
        }

        setStudentResults([]);
        setSearchError(
          getErrorMessage(
            requestError,
            "Unable to search students. Please try again."
          )
        );
      } finally {
        if (!cancelled) setSearchLoading(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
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

  const summaryAvailable = summary !== null;
  const collected = Number(summary?.feesCollected) || 0;
  const pending = Number(summary?.pendingFees) || 0;
  const totalExpenses = Number(summary?.totalExpenses) || 0;
  const netBalance = collected - totalExpenses;
  const collectionRate =
    collected + pending > 0
      ? Math.round((collected / (collected + pending)) * 100)
      : 0;

  const kpis = useMemo(
    () => [
      {
        title: "Total Students",
        value: summaryAvailable ? summary.totalStudents ?? 0 : "—",
        note: "Enrolled in institute",
        icon: FiUsers,
        tone: "success",
      },
      {
        title: "Active Courses",
        value: summaryAvailable ? summary.activeCourses ?? 0 : "—",
        note: "Published right now",
        icon: FiBookOpen,
        tone: "purple",
      },
      {
        title: "New Admissions",
        value: summaryAvailable ? summary.newAdmissions ?? 0 : "—",
        note: "This month",
        icon: FiUserPlus,
        tone: "bluewarning",
      },
      {
        title: "Outstanding Fees",
        value: summaryAvailable ? formatCurrency(pending) : "—",
        note: "Yet to be collected",
        icon: FiAlertCircle,
        tone: "warning",
      },
      {
        title: "Fees Collected",
        value: summaryAvailable ? formatCurrency(collected) : "—",
        note: "Verified this year",
        icon: FiDollarSign,
        tone: "success",
      },
      {
        title: "Total Expenses",
        value: summaryAvailable ? formatCurrency(totalExpenses) : "—",
        note: "Paid this year",
        icon: FiTrendingUp,
        tone: "danger",
      },
      {
        title: "Net Balance",
        value: summaryAvailable ? formatCurrency(netBalance) : "—",
        note: "Collected - Expenses",
        icon: FiCheckCircle,
        tone: "purple",
      },
      {
        title: "Collection Rate",
        value: summaryAvailable ? `${collectionRate}%` : "—",
        note: "Collected vs total fees",
        icon: FiPieChart,
        tone: "bluewarning",
      },
    ],
    [summaryAvailable, summary, pending, collected, totalExpenses, netBalance, collectionRate]
  );

  const moduleCounts = overview?.moduleCounts;
  const overviewAvailable = overview !== null;

  const modules = useMemo(
    () => [
      {
        label: "Students",
        icon: FiUsers,
        tone: "green",
        value: summaryAvailable ? summary.totalStudents ?? 0 : "—",
        sub: summaryAvailable ? `${summary.newAdmissions ?? 0} new this month` : "Unavailable",
        path: "/admin/students",
      },
      {
        label: "Fee Management",
        icon: FiCreditCard,
        tone: "purple",
        value: summaryAvailable ? compact(collected) : "—",
        sub: summaryAvailable ? `${compact(pending)} pending` : "Unavailable",
        path: "/admin/payments",
      },
      {
        label: "Results",
        icon: FiAward,
        tone: "amber",
        value: overviewAvailable ? moduleCounts?.results?.published ?? 0 : "—",
        sub: overviewAvailable
          ? `${moduleCounts?.results?.awaitingPublication ?? 0} awaiting publish`
          : "Unavailable",
        path: "/admin/exams/update-marks",
      },
      {
        label: "Notes",
        icon: FiFileText,
        tone: "blue",
        value: overviewAvailable ? moduleCounts?.notes?.total ?? 0 : "—",
        sub: overviewAvailable ? `${moduleCounts?.notes?.draft ?? 0} drafts` : "Unavailable",
        path: "/admin/notes",
      },
      {
        label: "Assignments",
        icon: FiClipboard,
        tone: "teal",
        value: overviewAvailable ? moduleCounts?.assignments?.total ?? 0 : "—",
        sub: overviewAvailable
          ? `${moduleCounts?.assignments?.dueThisWeek ?? 0} due this week`
          : "Unavailable",
        path: "/admin/assignments",
      },
      {
        label: "Leave Management",
        icon: FiCalendar,
        tone: "pink",
        value: overviewAvailable ? moduleCounts?.leaves?.pending ?? 0 : "—",
        sub: overviewAvailable ? "pending approval" : "Unavailable",
        path: "/admin/leave-requests",
      },
      {
        label: "Help Desk",
        icon: FiLifeBuoy,
        tone: "red",
        value: overviewAvailable ? moduleCounts?.helpDesk?.open ?? 0 : "—",
        sub: overviewAvailable
          ? `${moduleCounts?.helpDesk?.progress ?? 0} in progress`
          : "Unavailable",
        path: "/admin/support",
      },
      {
        label: "Practice Zone",
        icon: FiCode,
        tone: "purple",
        value: overviewAvailable ? moduleCounts?.practice?.completedAttempts ?? 0 : "—",
        sub: overviewAvailable
          ? `${moduleCounts?.practice?.availableTests ?? 0} tests available`
          : "Unavailable",
        path: "/admin/practice",
      },
      {
        label: "Live Exams",
        icon: FiVideo,
        tone: "red",
        value: overviewAvailable ? moduleCounts?.exams?.liveCount ?? 0 : "—",
        sub: overviewAvailable
          ? `${moduleCounts?.exams?.upcomingCount ?? 0} upcoming scheduled`
          : "Unavailable",
        path: "/admin/exams/schedule",
      },
      {
        label: "Certificates",
        icon: FiAward,
        tone: "green",
        value: overviewAvailable ? moduleCounts?.certificates?.activeTotal ?? 0 : "—",
        sub: overviewAvailable
          ? `${moduleCounts?.certificates?.issuedThisMonth ?? 0} issued this month`
          : "Unavailable",
        path: "/admin/certificates",
      },
      {
        label: "Expenses",
        icon: FiTrendingUp,
        tone: "amber",
        value: summaryAvailable ? compact(totalExpenses) : "—",
        sub: summaryAvailable ? "paid this year" : "Unavailable",
        path: "/admin/expenses",
      },
      {
        label: "Staff & Roles",
        icon: FiBriefcase,
        tone: "blue",
        value: overviewAvailable ? moduleCounts?.staff?.active ?? 0 : "—",
        sub: overviewAvailable
          ? `${moduleCounts?.staff?.roleCount ?? 0} roles`
          : "Unavailable",
        path: "/admin/staff",
      },
    ],
    [summaryAvailable, summary, collected, pending, totalExpenses, overviewAvailable, moduleCounts]
  );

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

  const unreadNotifications = Number(overview?.notifications?.unreadCount) || 0;
  const attentionItems = overview?.attention || [];
  const feeStatusItems = overview?.feeStatus?.items || [];
  const feeStatusTotal = Number(overview?.feeStatus?.total) || 0;
  const expenseBreakdown = overview?.expenseBreakdown || [];
  const expenseTotal = Number(overview?.expenseTotal) || 0;
  const courses = overview?.studentsByCourse || [];
  const maxCourseStudents = Math.max(...courses.map((c) => c.students), 1);
  const examSchedule = overview?.examSchedule || [];
  const resultStats = overview?.results || {
    published: 0,
    draft: 0,
    awaitingPublication: 0,
    passPercent: 0,
    averageMarks: 0,
  };
  const topPerformers = overview?.topPerformers || [];
  const attendance = overview?.attendance || {
    present: 0,
    absent: 0,
    late: 0,
    leave: 0,
    total: 0,
    percent: 0,
  };
  const attendanceSegments = [
    { label: "Present", value: attendance.present, color: "#12b76a" },
    { label: "Absent", value: attendance.absent, color: "#f04438" },
    { label: "Late", value: attendance.late, color: "#f79009" },
    { label: "On leave", value: attendance.leave, color: "#2e90fa" },
  ];
  const practice = overview?.practice || {
    availableTests: 0,
    completedAttempts: 0,
    sessionsThisWeek: 0,
    activeLearners: 0,
    avgScore: 0,
  };
  const helpDesk = overview?.helpDesk || { open: 0, progress: 0, resolved: 0, total: 0 };
  const recentTickets = overview?.recentTickets || [];
  const recentLeaves = overview?.recentLeaves || [];
  const staffRoles = overview?.staffRoles || [];
  const staffActiveTotal = Number(overview?.staffSummary?.active) || 0;
  const staffSuspendedTotal = Number(overview?.staffSummary?.suspended) || 0;
  const maxStaffCount = Math.max(...staffRoles.map((r) => r.count), 1);
  const todaysClasses = overview?.todaysClasses || [];
  const activity = overview?.activity || [];

  return (
    <div className="dashboard-page db-page">
      {error && (
        <div className="dashboard-error" role="alert">
          <strong>Dashboard data could not be fully loaded.</strong>
          <span>{error}</span>
          <button type="button" onClick={() => loadDashboard({ isRefresh: true })}>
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
                <FiCalendar /> {formatDateTime(now)}
              </span>
              <h1>
                {getGreeting(now)}, {summary?.instituteName || "Your Institute"} 👋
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
              <button
                type="button"
                className="db-round db-notif-btn"
                onClick={() => navigate("/admin/notifications")}
                title="Notifications"
                aria-label={`Notifications (${unreadNotifications} unread)`}
              >
                <FiBell />
                {unreadNotifications > 0 && (
                  <span className="db-notif-badge">
                    {unreadNotifications > 99 ? "99+" : unreadNotifications}
                  </span>
                )}
              </button>
              <button
                type="button"
                className="db-round"
                onClick={() => loadDashboard({ isRefresh: true })}
                title="Refresh"
                aria-label="Refresh dashboard"
                disabled={refreshing}
              >
                <FiRefreshCw className={refreshing ? "db-spin" : ""} />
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
                    <button
                      type="button"
                      aria-label="Clear student search"
                      title="Clear search"
                      onClick={clearStudentSearch}
                    >
                      <FiX />
                    </button>
                  )}
                </div>

                {searchOpen && studentSearch.trim().length >= 2 && (
                  <div className="db-results" role="listbox" aria-label="Matching students">
                    {searchLoading ? (
                      <div className="db-result-msg">Searching students...</div>
                    ) : searchError ? (
                      <div className="db-result-msg db-error" role="alert">
                        {searchError}
                      </div>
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
                  <p className="db-hint db-error" role="alert">
                    {searchError}
                  </p>
                )}

                {studentSearch.trim().length > 0 && studentSearch.trim().length < 2 && (
                  <p className="db-hint">Enter at least 2 characters to search.</p>
                )}
              </div>
            </Panel>

            <Panel title="Needs your attention" hint="Things waiting for an admin">
              {overviewError ? (
                <EmptyMessage title="Unable to load attention items" description={overviewError} />
              ) : attentionItems.length === 0 ? (
                <EmptyMessage
                  title="Nothing waiting right now"
                  description="Action items from your institute modules will appear here."
                />
              ) : (
                <ul className="db-attention">
                  {attentionItems.map(({ id, label, count, path, tone }) => {
                    const Icon = ATTENTION_ICONS[id] || FiAlertCircle;
                    return (
                      <li key={id}>
                        <button type="button" onClick={() => navigate(path)}>
                          <i className={`t-${tone}`}>
                            <Icon />
                          </i>
                          <span>{label}</span>
                          <b className={`t-${tone}`}>{count}</b>
                          <FiArrowRight />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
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
                <button
                  key={label}
                  type="button"
                  className="db-module"
                  onClick={() => navigate(path)}
                >
                  <i className={`t-${tone}`}>
                    <Icon />
                  </i>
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

            <Panel
              title="Fee status"
              hint="Non-dropped admissions by payment status"
              link="Open fees"
              onLink={() => navigate("/admin/payments")}
            >
              {overviewError ? (
                <EmptyMessage title="Unable to load fee status" description={overviewError} />
              ) : feeStatusTotal === 0 ? (
                <EmptyMessage
                  title="No admissions yet"
                  description="Fee payment statuses will appear once admissions are recorded."
                />
              ) : (
                <div className="db-split">
                  <Donut segments={feeStatusItems} center={feeStatusTotal} sub="admissions" />
                  <Legend items={feeStatusItems} />
                </div>
              )}
            </Panel>
          </section>

          <section className="db-grid db-g-1-1">
            <Panel
              title="Where the money goes"
              hint={`Paid expenses by category (${overview?.year || new Date().getFullYear()})`}
              link="Open expenses"
              onLink={() => navigate("/admin/expenses")}
            >
              {overviewError ? (
                <EmptyMessage title="Unable to load expenses" description={overviewError} />
              ) : expenseBreakdown.length === 0 ? (
                <EmptyMessage
                  title="No paid expenses this year"
                  description="Expenses marked as Paid will be grouped by category here."
                />
              ) : (
                <div className="db-split">
                  <Donut segments={expenseBreakdown} center={compact(expenseTotal)} sub="total" />
                  <Legend items={expenseBreakdown} money />
                </div>
              )}
            </Panel>

            <Panel
              title="Students by course"
              hint="Active enrollments by course"
              link="Open courses"
              onLink={() => navigate("/admin/courses")}
            >
              {overviewError ? (
                <EmptyMessage title="Unable to load courses" description={overviewError} />
              ) : courses.length === 0 ? (
                <EmptyMessage
                  title="No courses available"
                  description="Published courses and active student counts will appear here."
                />
              ) : (
                <ul className="db-bars">
                  {courses.map((course) => (
                    <li key={course.id || course.name}>
                      <div>
                        <span>{course.name}</span>
                        <b>{course.students}</b>
                      </div>
                      <p>
                        <i
                          style={{
                            width: `${(course.students / maxCourseStudents) * 100}%`,
                          }}
                        />
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </section>

          {/* ---------- EXAMS + RESULTS ---------- */}
          <section className="db-grid db-g-1-1">
            <Panel
              title="Live & upcoming exams"
              hint="From active hall ticket schedules"
              link="Open exams"
              onLink={() => navigate("/admin/exams/schedule")}
            >
              {overviewError ? (
                <EmptyMessage title="Unable to load exam schedule" description={overviewError} />
              ) : examSchedule.length === 0 ? (
                <EmptyMessage
                  title="No live or upcoming exams scheduled"
                  description="Exams appear here once active hall tickets are scheduled for today or upcoming dates."
                />
              ) : (
                <ul className="db-exams">
                  {examSchedule.map((exam) => (
                    <li key={exam.id} className={exam.live ? "is-live" : ""}>
                      <div>
                        <strong>{exam.courseTitle}</strong>
                        <small>
                          {formatExamScheduleDate(exam.examDate, exam.startTime, exam.endTime)}
                          {` · ${exam.scheduledStudents} scheduled`}
                          {exam.live && exam.inProgressStudents > 0
                            ? ` · ${exam.inProgressStudents} in progress`
                            : ""}
                        </small>
                      </div>
                      {exam.live ? (
                        <span className="db-live">
                          <i /> LIVE
                        </span>
                      ) : (
                        <span className="db-soon">
                          <FiClock /> Upcoming
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel
              title="Result performance"
              hint="Across published submitted results"
              link="Open results"
              onLink={() => navigate("/admin/exams/update-marks")}
            >
              {overviewError ? (
                <EmptyMessage title="Unable to load results" description={overviewError} />
              ) : (
                <>
                  <div className="db-mini-stats">
                    <div>
                      <strong>{resultStats.passPercent}%</strong>
                      <small>Pass rate</small>
                    </div>
                    <div>
                      <strong>{resultStats.averageMarks}</strong>
                      <small>Average marks</small>
                    </div>
                    <div>
                      <strong>{resultStats.published}</strong>
                      <small>
                        Published
                        {resultStats.awaitingPublication > 0
                          ? ` (${resultStats.awaitingPublication} awaiting)`
                          : ""}
                      </small>
                    </div>
                  </div>

                  <h4 className="db-sub">Top performers</h4>
                  {topPerformers.length === 0 ? (
                    <EmptyMessage
                      title="No published results yet"
                      description="Top performers appear once submitted results are published."
                    />
                  ) : (
                    <ul className="db-top">
                      {topPerformers.map((student, index) => (
                        <li key={student.id}>
                          <b>{index + 1}</b>
                          <span>
                            <strong>{student.name}</strong>
                            <small>{student.course}</small>
                          </span>
                          <em>{student.score}%</em>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </Panel>
          </section>

          {/* ---------- ATTENDANCE + PRACTICE ---------- */}
          <section className="db-grid db-g-1-1">
            <Panel
              title="Today's attendance"
              hint={
                attendance.date
                  ? `Attendance marked for ${attendance.date} (IST)`
                  : "Students present today"
              }
              link="Open attendance"
              onLink={() => navigate("/admin/attendance")}
            >
              {overviewError ? (
                <EmptyMessage title="Unable to load attendance" description={overviewError} />
              ) : attendance.total === 0 ? (
                <div className="db-split">
                  <Donut segments={[]} center="0%" sub="no records" />
                  <Legend items={attendanceSegments} />
                </div>
              ) : (
                <div className="db-split">
                  <Donut
                    segments={attendanceSegments}
                    center={`${attendance.percent}%`}
                    sub="present"
                  />
                  <Legend items={attendanceSegments} />
                </div>
              )}
            </Panel>

            <Panel
              title="Practice zone"
              hint="Self-practice tests and attempts"
              link="Open practice"
              onLink={() => navigate("/admin/practice")}
            >
              {overviewError ? (
                <EmptyMessage title="Unable to load practice zone" description={overviewError} />
              ) : (
                <>
                  <div className="db-mini-stats">
                    <div>
                      <strong>{practice.availableTests}</strong>
                      <small>Published tests</small>
                    </div>
                    <div>
                      <strong>{practice.completedAttempts}</strong>
                      <small>Completed attempts</small>
                    </div>
                    <div>
                      <strong>{practice.avgScore}%</strong>
                      <small>Average score</small>
                    </div>
                  </div>
                  <p className="db-hint db-practice-meta">
                    {practice.sessionsThisWeek} session
                    {practice.sessionsThisWeek === 1 ? "" : "s"} started in the last 7 days ·{" "}
                    {practice.activeLearners} active learner
                    {practice.activeLearners === 1 ? "" : "s"} in the last 30 days
                  </p>
                </>
              )}
            </Panel>
          </section>

          {/* ---------- SUPPORT + LEAVE ---------- */}
          <section className="db-grid db-g-1-1">
            <Panel
              title="Help desk"
              hint="Latest student queries"
              link="Open help desk"
              onLink={() => navigate("/admin/support")}
            >
              {overviewError ? (
                <EmptyMessage title="Unable to load help desk" description={overviewError} />
              ) : (
                <>
                  <div className="db-chips">
                    <span className="t-red">{helpDesk.open} open</span>
                    <span className="t-amber">{helpDesk.progress} in progress</span>
                    <span className="t-green">{helpDesk.resolved} resolved</span>
                  </div>

                  {recentTickets.length === 0 ? (
                    <EmptyMessage
                      title="No support tickets yet"
                      description="Student queries will appear here once submitted."
                    />
                  ) : (
                    <ul className="db-rows">
                      {recentTickets.map((ticket) => (
                        <li key={ticket.id}>
                          <span>
                            <strong>{ticket.title}</strong>
                            <small>
                              by {ticket.by}
                              {ticket.ticketNumber ? ` · ${ticket.ticketNumber}` : ""}
                            </small>
                          </span>
                          <em className={`pr-${statusClassName(ticket.priority)}`}>
                            {ticket.priority}
                          </em>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </Panel>

            <Panel
              title="Leave requests"
              hint="Latest student leave requests"
              link="Open leaves"
              onLink={() => navigate("/admin/leave-requests")}
            >
              {overviewError ? (
                <EmptyMessage title="Unable to load leave requests" description={overviewError} />
              ) : recentLeaves.length === 0 ? (
                <EmptyMessage
                  title="No leave requests yet"
                  description="Student leave applications will appear here."
                />
              ) : (
                <ul className="db-rows">
                  {recentLeaves.map((leave) => (
                    <li key={leave.id}>
                      <span>
                        <strong>{leave.name}</strong>
                        <small>
                          {leave.type} · {leave.days} day{leave.days === 1 ? "" : "s"}
                        </small>
                      </span>
                      <em className={`st-${statusClassName(leave.status)}`}>
                        {leave.status}
                      </em>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </section>

          {/* ---------- EXISTING LIVE DATA ---------- */}
          <section className="db-grid db-g-1-1">
            <RecentAdmissions admissions={admissions} />
            <PendingActions actions={pendingActions} />
          </section>

          <section className="db-grid db-g-1-1">
            <TodaysClasses classes={todaysClasses} error={overviewError} />

            <Panel
              title="Staff & roles"
              hint={
                overviewAvailable
                  ? `${staffActiveTotal} active team member${
                      staffActiveTotal === 1 ? "" : "s"
                    }${
                      staffSuspendedTotal > 0 ? ` · ${staffSuspendedTotal} suspended` : ""
                    }`
                  : "Team members by role"
              }
              link="Manage staff"
              onLink={() => navigate("/admin/staff")}
            >
              {overviewError ? (
                <EmptyMessage title="Unable to load staff & roles" description={overviewError} />
              ) : staffRoles.length === 0 ? (
                <EmptyMessage
                  title="No active staff found"
                  description="Admin and staff accounts will appear grouped by role here."
                />
              ) : (
                <ul className="db-bars">
                  {staffRoles.map((role) => (
                    <li key={role.role}>
                      <div>
                        <span>{role.role}</span>
                        <b>{role.count}</b>
                      </div>
                      <p>
                        <i
                          style={{
                            width: `${(role.count / maxStaffCount) * 100}%`,
                            background: role.color,
                          }}
                        />
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </section>

          {/* ---------- ACTIVITY ---------- */}
          <Panel
            title="Recent activity"
            hint="Latest admissions, verified payments, published notes, assignments and certificates"
          >
            {overviewError ? (
              <EmptyMessage title="Unable to load recent activity" description={overviewError} />
            ) : activity.length === 0 ? (
              <EmptyMessage
                title="No recent activity yet"
                description="Activity from admissions, payments, notes, assignments and certificates will appear here."
              />
            ) : (
              <ul className="db-activity">
                {activity.map(({ id, source, text, timestamp, tone, path }) => {
                  const Icon = ACTIVITY_ICONS[source] || FiClock;
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        className="db-activity-row"
                        onClick={() => path && navigate(path)}
                      >
                        <i className={`t-${tone}`}>
                          <Icon />
                        </i>
                        <span>{text}</span>
                        <small>{formatRelativeTime(timestamp)}</small>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </>
      )}
    </div>
  );
};

export default Dashboard;
