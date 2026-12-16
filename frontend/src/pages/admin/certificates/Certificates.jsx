
import { useCallback, useEffect, useState } from "react";
import {
  FiAward,
  FiCheckCircle,
  FiClock,
  FiDownload,
  FiEye,
  FiFileText,
  FiGrid,
  FiList,
  FiRefreshCw,
  FiSearch,
  FiX,
  FiAlertCircle,
  FiExternalLink,
} from "react-icons/fi";

import certificateService from "../../../services/certificateService";
import CertificateShareAction from "./CertificateShareAction";
import CertificateIssueAction from "./CertificateIssueAction";
// import CertificateQrRefreshAction from "./CertificateQrRefreshAction";
import Pagination from "../../../components/common/Pagination";
import { getAssetUrl } from "../../../utils/assetUrl";
import { runOfficialIssuanceAction } from "../../../utils/officialIssuanceUiAction";
import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";

import "./Certificates.css";


const DEFAULT_PAGE_SIZE = 10;

const EMPTY_SUMMARY = {
  total: 0,
  generated: 0,
  shared: 0,
  revoked: 0,
  generating: 0,
  failed: 0,
};

const unwrap = (response) =>
  response?.data?.data ?? response?.data ?? response;

const formatDate = (value) => {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const formatNumber = (value) =>
  Number(value || 0).toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  });

const getStudentName = (student) =>
  [student?.firstName, student?.surname]
    .filter(Boolean)
    .join(" ") || "Student";

const getCertificateTypeLabel = (type) => {
  if (type === "COURSE_COMPLETION") {
    return "Course Completion";
  }

  if (type === "EXAM_PARTICIPATION") {
    return "Exam Participation";
  }

  return type || "—";
};

const toClass = (value) => String(value || "none").toLowerCase();

const getInitials = (name) =>
  String(name || "Student")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");

const Certificates = () => {
  const [activeTab, setActiveTab] = useState("eligible");

  // "grid" or "row". The choice is remembered in this browser.
  const [viewMode, setViewMode] = useState(() => {
    try {
      return localStorage.getItem("certificateLayout") || "row";
    } catch {
      return "grid";
    }
  });

  const changeView = (mode) => {
    setViewMode(mode);

    try {
      localStorage.setItem("certificateLayout", mode);
    } catch {
      // Storage is optional.
    }
  };

  const [eligibleResults, setEligibleResults] = useState([]);
  const [certificates, setCertificates] = useState([]);

  const [summary, setSummary] = useState(EMPTY_SUMMARY);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");

  const [businessStatus, setBusinessStatus] = useState("All");
  const [generationState, setGenerationState] = useState("All");

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  const [pagination, setPagination] = useState({
    page: 1,
    limit: DEFAULT_PAGE_SIZE,
    total: 0,
    totalPages: 1,
  });

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [generatingId, setGeneratingId] = useState("");
  const [downloadingId, setDownloadingId] = useState("");

  const [selectedCertificate, setSelectedCertificate] =
    useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadData = useCallback(
    async (showRefresh = false) => {
      if (showRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        if (activeTab === "eligible") {
          const [eligibleResponse, summaryResponse] =
            await Promise.all([
              certificateService.getEligibleResults({
                page,
                limit: pageSize,
                search,
              }),
              certificateService.getCertificates({
                page: 1,
                limit: 1,
              }),
            ]);

          const eligibleData = unwrap(eligibleResponse);
          const summaryData = unwrap(summaryResponse);

          setEligibleResults(
            eligibleData?.results || []
          );

          setPagination(
            eligibleData?.pagination || {
              page,
              limit: pageSize,
              total: 0,
              totalPages: 1,
            }
          );

          setSummary(
            summaryData?.summary || EMPTY_SUMMARY
          );
        } else {
          const response =
            await certificateService.getCertificates({
              page,
              limit: pageSize,
              search,
              status: businessStatus,
              generationState,
            });

          const data = unwrap(response);

          setCertificates(data?.certificates || []);

          setPagination(
            data?.pagination || {
              page,
              limit: pageSize,
              total: 0,
              totalPages: 1,
            }
          );

          setSummary(data?.summary || EMPTY_SUMMARY);
        }
      } catch (error) {
        notification.error(
          getApiErrorMessage(error)
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [
      activeTab,
      page,
      pageSize,
      search,
      businessStatus,
      generationState,
    ]
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!selectedCertificate) return undefined;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleEscape = (event) => {
      if (event.key === "Escape") {
        setSelectedCertificate(null);
      }
    };

    window.addEventListener("keydown", handleEscape);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener(
        "keydown",
        handleEscape
      );
    };
  }, [selectedCertificate]);

  const handleSearch = (event) => {
    event.preventDefault();

    setPage(1);
    setSearch(searchInput.trim());
  };

  const handleClearSearch = () => {
    setSearchInput("");
    setSearch("");
    setPage(1);
  };

  const handleTabChange = (tab) => {
    if (tab === activeTab) return;

    setActiveTab(tab);
    setPage(1);
  };

  const handleGenerate = async (result) => {
    if (!result?.resultId || generatingId) return;

    const studentName =
      result.student?.name || "this student";

    const confirmed = await notification.confirm({
      title: "Generate certificate?",
      text:
        `Generate a certificate for ${studentName}? ` +
        `Certificate type: ${getCertificateTypeLabel(
          result.certificateType
        )}.`,
      confirmText: "Yes",
      cancelText: "Cancel",
      icon: "question",
      confirmButtonColor: "#2563eb",
    });

    if (!confirmed) return;

    setGeneratingId(result.resultId);

    try {
      const response =
        await certificateService.generateCertificate(
          result.resultId
        );

      const data = unwrap(response);

      notification.success(
        data?.message ||
          "Certificate generated successfully."
      );

      await loadData(true);
    } catch (error) {
      notification.error(
        getApiErrorMessage(error)
      );
    } finally {
      setGeneratingId("");
    }
  };

  const handleViewCertificate = async (certificate) => {
    if (!certificate?._id) return;

    setSelectedCertificate(certificate);
    setDetailLoading(true);

    try {
      const response =
        await certificateService.getCertificateById(
          certificate._id
        );

      const data = unwrap(response);

      setSelectedCertificate(data);
    } catch (error) {
      notification.error(
        getApiErrorMessage(error)
      );
    } finally {
      setDetailLoading(false);
    }
  };

  const handleDownloadOfficialPdf = async (certificate) => {
    if (!certificate?._id) {
      notification.warning("Certificate is not available.");
      return;
    }

    if (certificate.status === "Revoked") {
      notification.warning("Revoked certificates cannot be downloaded.");
      return;
    }

    if (
      certificate.generationState !== "Generated" ||
      !certificate.certificateUrl
    ) {
      notification.warning("Certificate PDF is not available yet.");
      return;
    }

    if (downloadingId) return;

    const subjectLabel =
      certificate.studentNameSnapshot ||
      getStudentName(certificate.student_id) ||
      certificate.certificateNo ||
      "";

    setDownloadingId(certificate._id);

    try {
      await runOfficialIssuanceAction({
        documentType: "certificate",
        recordOrId: certificate._id,
        subjectLabel,
        requireConfirmation: false,
      });
    } finally {
      setDownloadingId("");
    }
  };

  const handlePageChange = (nextPage) => {
    const totalPages = Math.max(
      Number(pagination.totalPages) || 1,
      1
    );

    if (
      nextPage < 1 ||
      nextPage > totalPages ||
      nextPage === page
    ) {
      return;
    }

    setPage(nextPage);
  };

  const handlePageSizeChange = (nextLimit) => {
    const allowedLimits = [10, 25, 50];

    if (!allowedLimits.includes(Number(nextLimit))) {
      return;
    }

    setPageSize(Number(nextLimit));
    setPage(1);
  };

  const handleFilterChange = (type, value) => {
    setPage(1);

    if (type === "businessStatus") {
      setBusinessStatus(value);
    }

    if (type === "generationState") {
      setGenerationState(value);
    }
  };

  const selected = selectedCertificate;
  const isEligible = activeTab === "eligible";
  const currentRows = isEligible ? eligibleResults : certificates;
  const currentItemCount = currentRows.length;

  const steps = [
    {
      tab: "eligible",
      title: "Choose a student",
      text: "See everyone with a published result.",
    },
    {
      tab: "eligible",
      title: "Generate certificate",
      text: "One click, then confirm.",
    },
    {
      tab: "issued",
      title: "Download & share",
      text: "Open the PDF or send it.",
    },
  ];

  const statFilters = [ 
    { label: "All Certificates", value: summary.total, status: "All", state: "All" },
    { label: "Generated", value: summary.generated, status: "Generated", state: "All" },
    { label: "Shared", value: summary.shared, status: "Shared", state: "All" },
    { label: "Generating", value: summary.generating, status: "All", state: "Generating" },
    { label: "Failed", value: summary.failed, status: "All", state: "Failed" },
  ];

  const showIssued = (status, state) => {
    setActiveTab("issued");
    setBusinessStatus(status);
    setGenerationState(state);
    setPage(1);
  };

  return (
    <div className="cg-page">
  
      <div className="page-header">
        <div>
          <h1>Certificates</h1>
          <p>Generate and share student certificates in three steps.</p>
        </div>
         <button
          type="button"
          className="themebtn"
          onClick={() => loadData(true)}
          disabled={loading || refreshing}
        >
          <FiRefreshCw className={refreshing ? "cg-spin" : ""} />
          Refresh
        </button>

      </div>

      {/* <ol className="cg-steps">
        {steps.map((step, index) => (
          <li key={step.title}>
            <button
              type="button"
              className={activeTab === step.tab ? "active" : ""}
              onClick={() => handleTabChange(step.tab)}
            >
              <b>{index + 1}</b>
              <span>
                <strong>{step.title}</strong>
                <small>{step.text}</small>
              </span>
            </button>
          </li>
        ))}
      </ol> */}

      <div className="cg-stats">
        {statFilters.map((stat) => {
          const active =
            !isEligible &&
            businessStatus === stat.status &&
            generationState === stat.state;

          return (
            <div
              key={stat.label}
              type="button"
              className="dashboard-stat-card card-success"
              aria-pressed={active}
              onClick={() => showIssued(stat.status, stat.state)}
            >

<div className="stat-card-top">
  <div className="stat-icon stat-icon-success">
             <FiAward />
  </div>
</div>
<div class="stat-card-body"><span class="stat-card-title">{stat.label}</span><strong class="stat-card-value">{stat.value ?? 0}</strong></div>
              
            </div>
          );
        })}
      </div>

      <div className="cg-toolbar">
        <div className="student-profile__tabs">
          <button
            type="button"
            className={isEligible ? "active" : ""}
            onClick={() => handleTabChange("eligible")}
          >
            <FiCheckCircle /> Ready to generate
          </button>
          <button
            type="button"
            className={!isEligible ? "active" : ""}
            onClick={() => handleTabChange("issued")}
          >
            <FiAward /> Generated certificates
          </button>
        </div>

       <div className="cg-heading-right">
          <span>{pagination.total} Records</span>

          <div className="cg-view" role="group" aria-label="Choose layout">
            <button
              type="button"
              className={viewMode === "row" ? "active" : ""}
              aria-pressed={viewMode === "row"}
              onClick={() => changeView("row")}
            >
              <FiList /> Row
            </button>
            <button
              type="button"
              className={viewMode === "grid" ? "active" : ""}
              aria-pressed={viewMode === "grid"}
              onClick={() => changeView("grid")}
            >
              <FiGrid /> Grid
            </button>
          </div>
        </div>

       
      </div>

      <div className="common-card">
        <div className="panel-header">
          <div>
        <h3>{isEligible ? "Students ready for a certificate" : "Certificate records"}</h3>

          </div>



          <form className="rightfilter" onSubmit={handleSearch}>
          <div className="input-search">
            <FiSearch />
          <input
            type="text"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder={
              isEligible
                ? "Student, roll no. or course"
                : "Certificate no., student or course"
            }
            aria-label="Search"
          />
          </div>
            {!isEligible && (
          <div className="cg-toolbar-filters">
          <div className="input-search">
            <select
              value={businessStatus}
              onChange={(event) =>
                handleFilterChange("businessStatus", event.target.value)
              }
              aria-label="Certificate status"
            >
              <option value="All">All statuses</option>
              <option value="Generated">Generated</option>
              <option value="Shared">Shared</option>
              <option value="Revoked">Revoked</option>
            </select>
          </div>

          <div className="input-search">
             <select
              value={generationState}
              onChange={(event) =>
                handleFilterChange("generationState", event.target.value)
              }
              aria-label="PDF status"
            >
              <option value="All">All PDF states</option>
              <option value="Generated">PDF Generated</option>
              <option value="Generating">Generating</option>
              <option value="Failed">Failed</option>
            </select>
          </div>
          </div>
        )}

        </form>
       



        </div>

      
 


     

      {loading ? (
        <div className="cardbody">
          <div className="cg-grid" aria-label="Loading">
          {[1, 2, 3].map((item) => (
            <div key={item} className="cg-card  cg-skeleton" />
          ))}
        </div>
        </div>
      ) : currentItemCount === 0 ? (
        <div className="cg-empty">
          <FiFileText />
          <h3>{isEligible ? "No students waiting" : "No certificates found"}</h3>
          <p>
            {isEligible
              ? "Students appear here after their exam result is published."
              : "Try another search or filter, or generate a new certificate."}
          </p>
        </div>
      ) : viewMode === "row" && isEligible ? (

       <div className="common-card">
         <div className="common-table-wrapper">
          <table className="common-table">
          <thead>
            <tr>
              <th>Student</th>
              <th>Course</th>
              <th>Result</th>
              <th>Published</th>
              <th className="cg-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {eligibleResults.map((item) => {
              const busy = generatingId === item.resultId;

              return (
                <tr key={item.resultId}>
                  <td data-label="Student">
                    <div className="admission-student-profile">
                      <div className="admission-student-fallback">
                        {getInitials(item.student?.name)}
                      </div>
                      <div className="admission-student-info">
                        <strong>{item.student?.name || "Student"}</strong>
                        Roll No. {item.student?.rollNo || "—"}
                      </div>
                    </div>
                  </td>
                  <td data-label="Course">
                    <strong className="tabletitle">{item.course?.name || "—"}</strong>
                    <small>{getCertificateTypeLabel(item.certificateType)}</small>
                  </td>
                  <td data-label="Result">
                    <strong className="tabletitle">
                      {formatNumber(item.result?.obtainedMarks)}/
                      {formatNumber(item.exam?.totalMarks)} ·{" "}
                      {formatNumber(item.result?.percentage)}%
                    </strong>
                    <br></br>
                    <span className={`cg-pill cg-${toClass(item.result?.passStatus || "Fail")}`}>
                      {item.result?.passStatus || "Fail"}
                    </span>
                  </td>
                  <td data-label="Published">
                    {formatDate(item.result?.publishedAt)}
                  </td>
                  <td className="cg-right">
                    {/* <button
                      type="button"
                      className="cg-btn cg-btn-primary cg-btn-generate"
                      onClick={() => handleGenerate(item)}
                      disabled={Boolean(generatingId)}
                    >
                      {busy ? <FiRefreshCw className="cg-spin" /> : <FiAward />}
                      {busy ? "Generating..." : "Generate"}
                    </button> */}
                    <CertificateIssueAction
                      result={item}
                      disabled={Boolean(generatingId)}
                      onGenerated={() => loadData(true)}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
       </div>
      ) : viewMode === "row" ? (
        <div className="common-card">
        <div className="common-table-wrapper">
        <table className="common-table">
          <thead>
            <tr>
              <th>Student</th>
              <th>Certificate</th>
              <th>Course</th>
              <th>Result</th>
              <th>Status</th>
              <th className="cg-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {certificates.map((item) => {
              const name =
                item.studentNameSnapshot || getStudentName(item.student_id);
              const canDownloadPdf =
                item.generationState === "Generated" &&
                Boolean(item.certificateUrl) &&
                item.status !== "Revoked";
              const downloadingThis = downloadingId === item._id;

              return (
                <tr key={item._id}>
                  <td data-label="Student">
                    <div className="admission-student-profile">
                      <div className="admission-student-fallback">
                        {getInitials(name)}
                      </div>
                      <div className="admission-student-info">
                        <strong>{name}</strong>
                           Roll No.{" "} {item.rollNoSnapshot || item.student_id?.rollNo || "—"}
                      </div>
                    </div>

                  </td>
                  <td data-label="Certificate">
                    <strong className="tabletitle">{item.certificateNo || "—"}</strong>
                  
                      
                        
                   
                    
                   
                    {formatDate(item.issueDate)}
                  </td>
                  <td >
                    <span className="tabletitle">
                    {item.courseNameSnapshot ||
                        item.course_id?.courseTitle ||
                        "—"}</span> </td>
                  <td data-label="Result">
                    <strong className="tabletitle">
                      {formatNumber(item.obtainedMarksSnapshot)}/
                      {formatNumber(item.totalMarksSnapshot)} ·{" "}
                      {formatNumber(item.percentageSnapshot)}%
                    </strong>
                    <span className="gap-blank-10"></span>
                    <span className={`cg-pill cg-${toClass(item.passStatusSnapshot)}`}>
                      {item.passStatusSnapshot || "—"}
                    </span>
                  </td>
                  <td data-label="Status">
                    <span className={`cg-pill cg-${toClass(item.status)}`}>
                      {item.status || "—"}
                    </span>
                   <span className="gap-blank-10"></span>
                    <small>PDF: {item.generationState || "Unknown"}</small>
                  <span className="gap-blank-5"></span>
                    {item.generationState === "Failed" && item.generationError && (
                      <small className="cg-error">{item.generationError}</small>
                    )}
                  </td>
                  <td className="cg-right">
                    <div className="cg-row-actions">
                      <CertificateShareAction
                          certificate={item}
                          onShared={() => loadData(true)}
                        />

                      {/* <CertificateQrRefreshAction
                            certificate={item}
                            onRefreshed={() => loadData(true)}
                          /> */}

                      <button
                        type="button"
                        className="tablebtn accept"
                        onClick={() => handleViewCertificate(item)}
                      >
                        <FiEye /> View
                      </button>
                      <button
                        type="button"
                        className="tablebtn cancle"
                        onClick={() => handleDownloadOfficialPdf(item)}
                        disabled={!canDownloadPdf || Boolean(downloadingId)}
                        title={
                          item.status === "Revoked"
                            ? "Revoked certificates cannot be downloaded"
                            : "Download official Certificate PDF"
                        }
                      >
                        {downloadingThis ? (
                          <FiRefreshCw className="cg-spin" />
                        ) : (
                          <FiDownload />
                        )}{" "}
                        {downloadingThis ? "Preparing..." : "PDF"}
                      </button>
                     
                        
                     
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
        </div>
      ) : isEligible ? (
       <div className="cardbody">
         <div className="cg-grid">
          {eligibleResults.map((item) => {
            const busy = generatingId === item.resultId;

            return (
              <article key={item.resultId} className="cg-card common-card">
                <div className="cg-person">
                  <span className="cg-avatar">
                    {getInitials(item.student?.name)}
                  </span>
                  <div>
                    <h3>{item.student?.name || "Student"}</h3>
                    <small>Roll No. {item.student?.rollNo || "—"}</small>
                  </div>
                  <span className={`cg-pill cg-${toClass(item.result?.passStatus || "Fail")}`}>
                    {item.result?.passStatus || "Fail"}
                  </span>
                </div>

                <div className="cg-course">
                  <strong>{item.course?.name || "—"}</strong>
                  <small>{item.course?.duration || ""}</small>
                </div>

                <dl className="cg-facts">
                  <div>
                    <dt>Marks</dt>
                    <dd>
                      {formatNumber(item.result?.obtainedMarks)}/
                      {formatNumber(item.exam?.totalMarks)}
                    </dd>
                  </div>
                  <div>
                    <dt>Score</dt>
                    <dd>{formatNumber(item.result?.percentage)}%</dd>
                  </div>
                  <div>
                    <dt>Published</dt>
                    <dd>{formatDate(item.result?.publishedAt)}</dd>
                  </div>
                </dl>

                <p className="cg-type">
                  <FiAward /> {getCertificateTypeLabel(item.certificateType)}
                </p>

                {/* <button
                  type="button"
                  className="themebtn"
                  onClick={() => handleGenerate(item)}
                  disabled={Boolean(generatingId)}
                >
                  {busy ? <FiRefreshCw className="cg-spin" /> : <FiAward />}
                  {busy ? "Generating..." : "Generate Certificate"}
                </button> */}
                <CertificateIssueAction
                  result={item}
                  disabled={Boolean(generatingId)}
                  onGenerated={() => loadData(true)}
                />
              </article>
            );
          })}
        </div>
       </div>
      ) : (
       <div className="cardbody">
         <div className="cg-grid">
          {certificates.map((item) => {
            const name =
              item.studentNameSnapshot || getStudentName(item.student_id);
            const canDownloadPdf =
              item.generationState === "Generated" &&
              Boolean(item.certificateUrl) &&
              item.status !== "Revoked";
            const downloadingThis = downloadingId === item._id;

            return (
              <article key={item._id} className="cg-card common-card cg-certificate">
                <div className="cg-paper">
                  <FiAward />
                  <small>{getCertificateTypeLabel(item.certificateType)}</small>
                  <h3>{name}</h3>
                  <p>
                    {item.courseNameSnapshot ||
                      item.course_id?.courseTitle ||
                      "—"}
                  </p>
                  <code>{item.certificateNo || "—"}</code>
                </div>

                <p className="cg-meta">
                  Roll No. {item.rollNoSnapshot || item.student_id?.rollNo || "—"}
                  {" · "}Issued {formatDate(item.issueDate)}
                </p>
                <p className="cg-meta">
                  {formatNumber(item.obtainedMarksSnapshot)}/
                  {formatNumber(item.totalMarksSnapshot)} marks ·{" "}
                  {formatNumber(item.percentageSnapshot)}% ·{" "}
                  {item.passStatusSnapshot || "—"}
                </p>

                <div className="cg-badges">
                  <span className={`cg-pill cg-${toClass(item.generationState)}`}>
                    PDF: {item.generationState || "Unknown"}
                  </span>
                  <span className={`cg-pill cg-${toClass(item.status)}`}>
                    {item.status || "—"}
                  </span>
                </div>

                {item.generationState === "Failed" && item.generationError && (
                  <p className="cg-error">{item.generationError}</p>
                )}

                <div className="cg-actions">
                  <button
                    type="button"
                    className="tablebtn accept"
                    onClick={() => handleViewCertificate(item)}
                  >
                    <FiEye /> Details
                  </button>

                  {canDownloadPdf && (
                    <button
                      type="button"
                      className="tablebtn cancle"
                      onClick={() => handleDownloadOfficialPdf(item)}
                      disabled={Boolean(downloadingId)}
                      title="Download official Certificate PDF"
                    >
                      {downloadingThis ? (
                        <FiRefreshCw className="cg-spin" />
                      ) : (
                        <FiDownload />
                      )}{" "}
                      {downloadingThis ? "Preparing..." : "Open PDF"}
                    </button>
                  )}

                  <CertificateShareAction
                    certificate={item}
                    onShared={() => loadData(true)}
                  />

                  {/* <CertificateQrRefreshAction
                        certificate={item}
                        onRefreshed={() => loadData(true)}
                      /> */}
                </div>


              </article>
            );
          })}
        </div>
       </div>
      )}

      {!loading && currentItemCount > 0 && (
        <Pagination
          page={pagination.page || page}
          totalPages={pagination.totalPages || 1}
          total={pagination.total || 0}
          itemCount={currentItemCount}
          itemLabel={isEligible ? "eligible results" : "certificates"}
          limit={pageSize}
          loading={loading}
          onPageChange={handlePageChange}
          onLimitChange={handlePageSizeChange}
        />
      )}

      </div>
      {/* Certificate detail modal */}
      {selected && (
        <div
          className="cg-modal-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setSelectedCertificate(null);
            }
          }}
        >
          <div
            className="cg-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cg-modal-title"
          >
            <div className="cg-modal-header">
              <div>
                <h2 id="cg-modal-title">
                  Certificate Details
                </h2>
                <p>
                  View certificate information and PDF status.
                </p>
              </div>

              <button
                type="button"
                className="cg-modal-close"
                onClick={() =>
                  setSelectedCertificate(null)
                }
                aria-label="Close details"
              >
                <FiX />
              </button>
            </div>

            {detailLoading ? (
              <div className="cg-modal-loading">
                <span className="cg-loader" />
                <p>Loading certificate details...</p>
              </div>
            ) : (
              <>
                <div className="cg-modal-body">
                  <div className="cg-detail-highlight">
                    <div className="cg-detail-award">
                      <FiAward />
                    </div>

                    <div>
                      <span>Certificate Number</span>
                      <strong>
                        {selected.certificateNo || "—"}
                      </strong>
                    </div>
                  </div>

                  <div className="cg-detail-grid">
                    <DetailItem
                      label="Student Name"
                      value={
                        selected.studentNameSnapshot ||
                        getStudentName(selected.student_id)
                      }
                    />

                    <DetailItem
                      label="Roll Number"
                      value={
                        selected.rollNoSnapshot ||
                        selected.student_id?.rollNo
                      }
                    />

                    <DetailItem
                      label="Course"
                      value={
                        selected.courseNameSnapshot ||
                        selected.course_id?.courseTitle
                      }
                    />

                    <DetailItem
                      label="Course Duration"
                      value={selected.courseDurationSnapshot}
                    />

                    <DetailItem
                      label="Certificate Type"
                      value={getCertificateTypeLabel(
                        selected.certificateType
                      )}
                    />

                    <DetailItem
                      label="Issue Date"
                      value={formatDate(selected.issueDate)}
                    />

                    <DetailItem
                      label="Obtained Marks"
                      value={`${formatNumber(
                        selected.obtainedMarksSnapshot
                      )} / ${formatNumber(
                        selected.totalMarksSnapshot
                      )}`}
                    />

                    <DetailItem
                      label="Percentage"
                      value={`${formatNumber(
                        selected.percentageSnapshot
                      )}%`}
                    />

                    <DetailItem
                      label="Grade"
                      value={selected.gradeSnapshot}
                    />

                    <DetailItem
                      label="Result"
                      value={selected.passStatusSnapshot}
                    />

                    <DetailItem
                      label="PDF Generation"
                      value={selected.generationState}
                    />

                    <DetailItem
                      label="Certificate Status"
                      value={selected.status}
                    />

                    <DetailItem
                      label="Result Published"
                      value={formatDate(
                        selected.resultPublishedAt
                      )}
                    />
                  </div>

                  {selected.generationError && (
                    <div className="cg-detail-error">
                      <FiAlertCircle />
                      <div>
                        <strong>Generation error</strong>
                        <p>{selected.generationError}</p>
                      </div>
                    </div>
                  )}

                  {selected.auditHistory?.length > 0 && (
                    <div className="cg-audit-section">
                      <h3>Activity History</h3>

                      <div className="cg-audit-list">
                        {selected.auditHistory
                          .slice()
                          .reverse()
                          .map((entry, index) => (
                            <div
                              className="cg-audit-item"
                              key={`${entry.action}-${index}`}
                            >
                              <span className="cg-audit-dot" />

                              <div>
                                <strong>
                                  {entry.action}
                                </strong>

                                <span>
                                  {formatDate(
                                    entry.performedAt
                                  )}
                                </span>

                                {entry.remarks && (
                                  <p>{entry.remarks}</p>
                                )}
                              </div>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="cg-modal-footer">
                  <button
                    type="button"
                    className="cg-btn cg-btn-light"
                    onClick={() =>
                      setSelectedCertificate(null)
                    }
                  >
                    Close
                  </button>

                  {selected.generationState === "Generated" &&
                    selected.certificateUrl &&
                    selected.status !== "Revoked" && (
                      <button
                        type="button"
                        className="cg-btn cg-btn-primary"
                        onClick={() => handleDownloadOfficialPdf(selected)}
                        disabled={Boolean(downloadingId)}
                      >
                        {downloadingId === selected._id ? (
                          <FiRefreshCw className="cg-spin" />
                        ) : (
                          <FiExternalLink />
                        )}
                        {downloadingId === selected._id
                          ? "Preparing PDF..."
                          : "Open Certificate PDF"}
                      </button>
                    )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const DetailItem = ({ label, value }) => (
  <div className="cg-detail-item">
    <span>{label}</span>
    <strong>{value || "—"}</strong>
  </div>
);

export default Certificates;