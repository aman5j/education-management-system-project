import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  FiArrowLeft,
  FiUser,
  FiUsers,
  FiBookOpen,
  FiAward,
  FiCalendar,
  FiMail,
  FiPhone,
  FiMapPin,
  FiRefreshCw,
  FiCreditCard,
  FiCheckCircle,
  FiAlertCircle,
  FiInbox,
  FiCopy,
  FiCheck,
  FiMessageCircle,
} from "react-icons/fi";

import api from "../../../services/api";
import { getAssetUrl } from "../../../utils/assetUrl";

import "../../../styles/StudentDetails.css";

/* ---------- helpers ---------- */

const unwrap = (response) =>
  response?.data?.data ?? response?.data ?? response;

const getRows = (data, key) => {
  if (Array.isArray(data)) return data;
  return Array.isArray(data?.[key]) ? data[key] : [];
};

const fullName = (student) =>
  [student?.firstName, student?.surname].filter(Boolean).join(" ") ||
  "Student";

const initials = (student) =>
  fullName(student)
    .split(" ")
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");

const money = (amount) =>
  `₹${Number(amount || 0).toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  })}`;

const formatDate = (input) => {
  if (!input) return "—";
  const parsed = new Date(input);
  return Number.isNaN(parsed.getTime())
    ? "—"
    : parsed.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
};

const value = (item) =>
  item === null || item === undefined || item === "" ? "—" : item;

const attendanceDate = (record) =>
  record.attendance_date || record.date || record.attendanceDate;

// Status text ke hisaab se badge ka color
const tone = (status) => {
  const text = String(status || "").toLowerCase();
  if (/inactive|absent|fail|cancel|reject|block|drop|unpaid/.test(text))
    return "bad";
  if (/pending|late|leave|partial|draft|hold|incomplete/.test(text))
    return "warn";
  if (/active|present|pass|approve|complete|publish|paid|confirm/.test(text))
    return "good";
  return "neutral";
};

const TABS = [
  { key: "overview", label: "Overview", icon: FiUser },
  { key: "admissions", label: "Fees & Courses", icon: FiBookOpen },
  { key: "results", label: "Results", icon: FiAward },
  { key: "attendance", label: "Attendance", icon: FiCalendar },
];

/* ---------- small components ---------- */

function Badge({ status }) {
  return <span className={`stuprof-badge stuprof-${tone(status)}`}>{value(status)}</span>;
}

function Ring({ percent, size = 64, label }) {
  const safe = Math.min(100, Math.max(0, percent || 0));
  return (
    <div
      className="stuprof-ring"
      style={{ "--stuprof-p": safe, width: size, height: size }}
      role="img"
      aria-label={label}
    >
      <span>{Math.round(safe)}%</span>
    </div>
  );
}

function Stat({ icon: Icon, label, main, hint, color, percent, onClick }) {
  return (
    <button type="button" className={`stuprof-stat stuprof-stat-${color}`} onClick={onClick}>
      <span className="stuprof-stat-icon">
        <Icon />
      </span>
      <span className="stuprof-stat-label">{label}</span>
      <strong>{main}</strong>
      <small>{hint}</small>
      {percent !== undefined && (
        <span className="stuprof-bar" aria-hidden="true">
          <span style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
        </span>
      )}
    </button>
  );
}

function Info({ icon: Icon, label, children, copy }) {
  const [copied, setCopied] = useState(false);
  const empty = value(children) === "—";

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(String(copy));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="stuprof-info">
      <span className="stuprof-info-icon">
        <Icon />
      </span>
      <div className="stuprof-info-text">
        <span>{label}</span>
        <strong className={empty ? "stuprof-missing" : ""}>
          {empty ? "Not added" : children}
        </strong>
      </div>
      {copy && (
        <button
          type="button"
          className="stuprof-copy"
          onClick={copyText}
          aria-label={`Copy ${label}`}
          title={copied ? "Copied" : `Copy ${label}`}
        >
          {copied ? <FiCheck /> : <FiCopy />}
        </button>
      )}
    </div>
  );
}

function Panel({ error, isEmpty, emptyText, children }) {
  if (error) {
    return (
      <div className="stuprof-empty stuprof-empty-error" role="alert">
        <FiAlertCircle />
        <p>{error}</p>
      </div>
    );
  }
  if (isEmpty) {
    return (
      <div className="stuprof-empty">
        <FiInbox />
        <p>{emptyText}</p>
      </div>
    );
  }
  return children;
}

/* ---------- page ---------- */

export default function StudentDetails() {
  const { id } = useParams();

  const [student, setStudent] = useState(null);
  const [admissions, setAdmissions] = useState([]);
  const [results, setResults] = useState([]);
  const [attendance, setAttendance] = useState([]);

  const [studentError, setStudentError] = useState("");
  const [sectionErrors, setSectionErrors] = useState({});
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [tab, setTab] = useState("overview");
  const [filter, setFilter] = useState("all");

  const refresh = () => setRefreshKey((current) => current + 1);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      setLoading(true);
      setStudentError("");
      setSectionErrors({});
      setStudent(null);
      setAdmissions([]);
      setResults([]);
      setAttendance([]);
      setFilter("all");

      try {
        const response = await api.get(`/students/${id}`);
        const record = unwrap(response);

        if (!record?._id) {
          throw new Error("Student record was not found.");
        }

        if (cancelled) return;
        setStudent(record);

        const tasks = [
          {
            key: "admissions",
            run: () =>
              api.get("/admissions", {
                params: {
                  student_id: id,
                  page: 1,
                  limit: 100,
                  sortBy: "admission_date",
                  sortOrder: "desc",
                },
              }),
            save: (data) => setAdmissions(getRows(data, "admissions")),
          },
          {
            key: "results",
            run: () =>
              api.get("/exam-results", { params: { page: 1, limit: 100 } }),
            save: (data) =>
              setResults(
                getRows(data, "results").filter(
                  (result) =>
                    String(result.student_id?._id || result.student_id) ===
                    String(id)
                )
              ),
          },
          {
            key: "attendance",
            run: () =>
              api.get("/attendance", {
                params: { student_id: id, page: 1, limit: 100 },
              }),
            // The backend returns records under data.records.
            save: (data) => setAttendance(getRows(data, "records")),
          },
        ];

        await Promise.all(
          tasks.map(async (task) => {
            try {
              const result = await task.run();
              if (cancelled) return;
              task.save(unwrap(result));
            } catch (error) {
              if (cancelled) return;
              setSectionErrors((previous) => ({
                ...previous,
                [task.key]:
                  error.response?.data?.message ||
                  `Unable to load ${task.key}. Your account may not have permission to view this section.`,
              }));
            }
          })
        );
      } catch (error) {
        if (!cancelled) {
          setStudentError(
            error.response?.data?.message ||
              error.message ||
              "Unable to load this student's details."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [id, refreshKey]);

  if (loading) {
    return (
      <main className="stuprof-page" aria-busy="true">
        <p className="stuprof-sr">Loading student details...</p>
        <div className="stuprof-skeleton stuprof-skeleton-hero" />
        <div className="stuprof-stats">
          {[1, 2, 3, 4].map((item) => (
            <div key={item} className="stuprof-skeleton stuprof-skeleton-stat" />
          ))}
        </div>
        <div className="stuprof-skeleton stuprof-skeleton-body" />
      </main>
    );
  }

  if (studentError || !student) {
    return (
      <main className="stuprof-page">
        <Link className="stuprof-back" to="/admin/dashboard">
          <FiArrowLeft /> Back to Dashboard
        </Link>
        <div className="stuprof-card stuprof-empty stuprof-empty-error common-card" role="alert">
          <FiAlertCircle />
          <h2>Unable to open student profile</h2>
          <p>{studentError || "Student not found."}</p>
          <button type="button" className="stuprof-button" onClick={refresh}>
            <FiRefreshCw /> Try again
          </button>
        </div>
      </main>
    );
  }

  /* ---------- summary numbers ---------- */

  const billable = admissions.filter(
    (item) => !/cancel/i.test(item.status || "")
  );
  const totalFee = billable.reduce(
    (sum, item) => sum + Number(item.final_amount || 0),
    0
  );
  const totalPaid = billable.reduce(
    (sum, item) => sum + Number(item.paid_amount || 0),
    0
  );
  const totalDue = billable.reduce(
    (sum, item) =>
      sum +
      Math.max(
        0,
        Number(item.final_amount || 0) - Number(item.paid_amount || 0)
      ),
    0
  );
  const feePercent = totalFee > 0 ? (totalPaid / totalFee) * 100 : 0;

  const countStatus = (word) =>
    attendance.filter(
      (record) => String(record.status || "").toLowerCase() === word
    ).length;
  const present = countStatus("present");
  const absent = countStatus("absent");
  const late = countStatus("late");
  const marked = present + absent + late;
  const attendancePercent =
    marked > 0 ? ((present + late) / marked) * 100 : 0;

  const averageScore = results.length
    ? results.reduce((sum, item) => sum + Number(item.percentage || 0), 0) /
      results.length
    : 0;

  const sortedAttendance = [...attendance].sort(
    (a, b) =>
      new Date(attendanceDate(b) || 0) - new Date(attendanceDate(a) || 0)
  );

  const shownAttendance =
    filter === "all"
      ? sortedAttendance
      : sortedAttendance.filter(
          (record) => String(record.status || "").toLowerCase() === filter
        );

  // WhatsApp ke liye 10 digit number mein India code (91) jodte hain
  const digits = String(student.mobile || "").replace(/\D/g, "");
  const whatsapp =
    digits.length === 10 ? `91${digits}` : digits.length > 10 ? digits : "";

  const counts = {
    admissions: admissions.length,
    results: results.length,
    attendance: attendance.length,
  };

  return (
    <main className="stuprof-page">
      


      <div className="page-header">
        <div>
          <h1>Student Details</h1>
        </div>


<div className="stuprof-topbar">
        <Link className="themebtn" to="/admin/dashboard">
          <FiArrowLeft /> Back to Dashboard
        </Link>
        <button type="button" className="themebtn themebtnline" onClick={refresh}>
          <FiRefreshCw /> Refresh
        </button>
      </div>

      </div>

      {/* ---------- profile card ---------- */}
      <div className="stuprof-card stuprof-hero common-card">
        <div className="stuprof-hero-banner" />
        <div className="stuprof-hero-body">
          <div className="stuprof-avatar">
            <span>{initials(student)}</span>
            {student.profileImage && (
              <img
                key={student.profileImage}
                src={getAssetUrl(student.profileImage)}
                alt={fullName(student)}
                onError={(event) => {
                  event.currentTarget.style.display = "none";
                }}
              />
            )}
          </div>

          <div className="stuprof-hero-text">
            <div className="stuprof-hero-title">
              <h1>{fullName(student)}</h1>
              <Badge status={student.status} />
            </div>
            <p>Roll No. {value(student.rollNo)}</p>
          </div>

          <div className="stuprof-hero-actions">
            {student.mobile && (
              <a className="stuprof-button" href={`tel:${student.mobile}`}>
                <FiPhone /> Call
              </a>
            )}
            {whatsapp && (
              <a
                className="stuprof-button stuprof-button-whatsapp"
                href={`https://wa.me/${whatsapp}`}
                target="_blank"
                rel="noreferrer"
              >
                <FiMessageCircle /> WhatsApp
              </a>
            )}
            {student.email && (
              <a className="stuprof-button stuprof-button-light" href={`mailto:${student.email}`}>
                <FiMail /> Email
              </a>
            )}
          </div>
        </div>
      </div>

      {/* ---------- quick summary ---------- */}
      <section className="stuprof-stats" aria-label="Student summary">
        <Stat
          color="violet"
          icon={FiCreditCard}
          label="Fees Paid"
          main={sectionErrors.admissions ? "—" : money(totalPaid)}
          hint={`of ${sectionErrors.admissions ? "—" : money(totalFee)}`}
          percent={sectionErrors.admissions ? undefined : feePercent}
          onClick={() => setTab("admissions")}
        />
        <Stat
          color="amber"
          icon={totalDue > 0 ? FiAlertCircle : FiCheckCircle}
          label="Fees Due"
          main={sectionErrors.admissions ? "—" : money(totalDue)}
          hint={
            sectionErrors.admissions
              ? "Not available"
              : totalDue > 0
              ? "Payment pending"
              : "Nothing pending"
          }
          onClick={() => setTab("admissions")}
        />
        <Stat
          color="green"
          icon={FiCalendar}
          label="Attendance"
          main={
            sectionErrors.attendance || !marked
              ? "—"
              : `${Math.round(attendancePercent)}%`
          }
          hint={marked ? `${present + late} of ${marked} classes` : "No data yet"}
          percent={
            sectionErrors.attendance || !marked ? undefined : attendancePercent
          }
          onClick={() => setTab("attendance")}
        />
        <Stat
          color="blue"
          icon={FiAward}
          label="Average Score"
          main={
            sectionErrors.results || !results.length
              ? "—"
              : `${averageScore.toFixed(1)}%`
          }
          hint={results.length ? `${results.length} result(s)` : "No data yet"}
          percent={
            sectionErrors.results || !results.length ? undefined : averageScore
          }
          onClick={() => setTab("results")}
        />
      </section>

      {/* ---------- tabs ---------- */}
      <div className="student-profile__tabs" role="tablist">
        {TABS.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? "active" : ""}
            onClick={() => setTab(key)}
          >
            <Icon /> {label}
            {counts[key] > 0 && <em>{counts[key]}</em>}
          </button>
        ))}
      </div>

      <section className="stuprof-card stuprof-content common-card" role="tabpanel" key={tab}>
        
        {tab === "overview" && (
          <>
          <div className="panel-header">
            <div>
              <h3>Overview</h3>
            </div>
          </div>
            <div className="cardbody">
              <div className="stuprof-overview">
              <div className="stuprof-group">
                <h2>Contact</h2>
                <Info icon={FiMail} label="Email" copy={student.email}>{student.email}</Info>
                <Info icon={FiPhone} label="Mobile" copy={student.mobile}>{student.mobile}</Info>
                <Info icon={FiPhone} label="Alternate Mobile" copy={student.alternateMobile}>{student.alternateMobile}</Info>
                <Info icon={FiMapPin} label="Address" copy={student.address}>{student.address}</Info>
                <Info icon={FiMapPin} label="Pincode">{student.pincode}</Info>
              </div>

              <div className="stuprof-group">
                <h2>Personal &amp; Family</h2>
                <Info icon={FiUser} label="Gender">{student.gender}</Info>
                <Info icon={FiCalendar} label="Date of Birth">{formatDate(student.dob)}</Info>
                <Info icon={FiUsers} label="Father / Guardian">{student.fatherName}</Info>
                <Info icon={FiUsers} label="Mother">{student.motherName}</Info>
              </div>
            </div>

            {student.signature && (
              <div className="stuprof-signature">
                <span>Signature</span>
                <img src={getAssetUrl(student.signature)} alt="Student signature" />
              </div>
            )}
            </div>
          </>
        )}

        {tab === "admissions" && (
          <Panel
            error={sectionErrors.admissions}
            isEmpty={!admissions.length}
            emptyText="No admission records found."
          >
            <div className="stuprof-list">
               <div className="panel-header">
            <div>
              <h3>Fees & Course</h3>
            </div>
          </div>

             <div className="cardbody">
               {admissions.map((admission) => {
                const finalAmount = Number(admission.final_amount || 0);
                const paidAmount = Number(admission.paid_amount || 0);
                const due = Math.max(0, finalAmount - paidAmount);
                const progress =
                  finalAmount > 0 ? (paidAmount / finalAmount) * 100 : 0;

                return (
                 <article className="admcard common-card" key={admission._id}>
        <div className="cardbody">
              <div className="admcard-head">
              <div>
                <h3 className="admcard-course">
                  {admission.course_id?.courseTitle || "Course"}
                </h3>
                <p className="admcard-meta">
                  Batch: {admission.batch_id?.batch_name || "—"} · Admitted{" "}
                  {formatDate(admission.admission_date)}
                </p>
              </div>
              <span className={`admcard-status admcard-status-${tone(admission.status)}`}>
                {value(admission.status)}
              </span>
            </div>

  <div className="admcard-due">
    <span className="admcard-label">Due amount</span>
    <strong className={due > 0 ? "admcard-amount admcard-pending" : "admcard-amount"}>
      {money(due)}
    </strong>
  </div>

  <div
    className="admcard-track"
    role="progressbar"
    aria-label="Fee payment progress"
    aria-valuenow={Math.round(Math.min(100, progress))}
    aria-valuemin={0}
    aria-valuemax={100}
  >
    <span className="admcard-fill" style={{ width: `${Math.min(100, progress)}%` }} />
  </div>
  <p className="admcard-percent">{Math.round(Math.min(100, progress))}% fees paid</p>

        </div>
  <dl className="admcard-summary">
    <div>
      <dt className="admcard-label">Total</dt>
      <dd className="admcard-number">{money(finalAmount)}</dd>
    </div>
    <div>
      <dt className="admcard-label">Paid</dt>
      <dd className="admcard-number admcard-paid">{money(paidAmount)}</dd>
    </div>
    <div>
      <dt className="admcard-label">Discount</dt>
      <dd className="admcard-number">{money(admission.discount_amount)}</dd>
    </div>
  </dl>
</article>
                );
              })}
             </div>
            </div>
          </Panel>
        )}

        {tab === "results" && (
          <Panel
            error={sectionErrors.results}
            isEmpty={!results.length}
            emptyText="No examination results found."
          >
            <div className="stuprof-list">
              {results.map((result) => (
                <article className="stuprof-item" key={result._id}>
                  <Ring percent={Number(result.percentage || 0)} label="Percentage" />
                  <div className="stuprof-item-main">
                    <div className="stuprof-item-title">
                      <h3>{result.course_id?.courseTitle || "Examination"}</h3>
                      <Badge status={result.passStatus} />
                    </div>
                    <p>
                      {value(result.resultStatus)} · Updated{" "}
                      {formatDate(result.updatedAt)}
                    </p>
                    <dl className="stuprof-numbers">
                      <div><dt>Marks</dt><dd>{value(result.obtainedMarks)} / {value(result.totalMarks)}</dd></div>
                      <div><dt>Percentage</dt><dd>{Number(result.percentage || 0).toFixed(2)}%</dd></div>
                      <div><dt>Grade</dt><dd>{value(result.grade)}</dd></div>
                    </dl>
                  </div>
                </article>
              ))}
            </div>
          </Panel>
        )}

        {tab === "attendance" && (

          
          <Panel
            error={sectionErrors.attendance}
            isEmpty={!attendance.length}
            emptyText="No attendance records found for this student."
          >
              <div className="panel-header">
            <div>
              <h3>Fees & Attendance</h3>
            </div>
 <div className="stuprof-chips" role="group" aria-label="Filter attendance">
              {["all", "present", "absent", "late"].map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={filter === key}
                  className={filter === key ? "stuprof-active" : ""}
                  onClick={() => setFilter(key)}
                >
                  {key}
                </button>
              ))}
            </div>
          </div>

          <div className="cardbody">
              <div className="stuprof-attendance-summary">
              <Ring percent={attendancePercent} size={96} label="Attendance percentage" />
              <div><strong className="stuprof-text-good">{present}</strong><span>Present</span></div>
              <div><strong className="stuprof-text-bad">{absent}</strong><span>Absent</span></div>
              <div><strong className="stuprof-text-warn">{late}</strong><span>Late</span></div>
            </div>

           

            {!shownAttendance.length && (
              <p className="stuprof-no-match">No {filter} records.</p>
            )}

 </div>
            <ul className="stuprof-timeline">
              {shownAttendance.map((record) => (
                <li key={record._id}>
                  <span className={`stuprof-dot stuprof-${tone(record.status)}`} />
                  <div>
                    <strong>{formatDate(attendanceDate(record))}</strong>
                    <span>
                      {record.course_id?.courseTitle || "—"} ·{" "}
                      {record.batch_id?.batch_name || "—"}
                    </span>
                  </div>
                  <Badge status={record.status} />
                </li>
              ))}
            </ul>
         
          </Panel>
        )}
      </section>
    </main>
  );
}