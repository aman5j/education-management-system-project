import { useState } from "react";
import {
  FiAlertTriangle,
  FiCheckCircle,
  FiClock,
  FiRefreshCw,
  FiRotateCcw,
  FiSearch,
  FiShield,
  FiWifiOff,
  FiXCircle,
} from "react-icons/fi";

import { resolveVerificationAssetUrl } from "../../../services/documentVerificationService";

const DOCUMENT_TYPE_LABELS = {
  certificate: "Certificate",
  studentIdCard: "Student ID Card",
  paymentReceipt: "Payment Receipt",
  admissionForm: "Admission Form",
  hallTicket: "Hall Ticket",
};

const CERTIFICATE_TYPE_LABELS = {
  COURSE_COMPLETION: "Course Completion",
  EXAM_PARTICIPATION: "Exam Participation",
};

const getDocumentTypeLabel = (type) =>
  DOCUMENT_TYPE_LABELS[type] || "Official Document";

const formatDate = (value) => {
  if (!value) return "";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
};

const formatCurrency = (value) => {
  if (value === undefined || value === null || value === "") return "";
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "";

  return `₹${numeric.toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  })}`;
};

const formatCertificateType = (value) =>
  CERTIFICATE_TYPE_LABELS[value] || value;

const buildDetailRows = (doc, { includeSummary = false } = {}) => {
  if (!doc) return [];

  const rows = [];
  const summary = doc.summary && typeof doc.summary === "object" ? doc.summary : {};
  const institute = doc.institute && typeof doc.institute === "object" ? doc.institute : {};

  if (institute.name) {
    rows.push({ label: "Institute Name", value: institute.name });
  }

  if (doc.documentType) {
    rows.push({
      label: "Document Type",
      value: getDocumentTypeLabel(doc.documentType),
    });
  }

  if (includeSummary && summary.studentName) {
    rows.push({ label: "Student Name", value: summary.studentName });
  }

  if (includeSummary && summary.rollNo) {
    rows.push({ label: "Roll Number", value: summary.rollNo });
  }

  if (doc.documentNumber) {
    rows.push({ label: "Document Number", value: doc.documentNumber });
  }

  if (doc.issuanceNumber) {
    rows.push({ label: "Issuance Number", value: doc.issuanceNumber });
  }

  const formattedIssueDate = formatDate(doc.issueDate);
  if (formattedIssueDate) {
    rows.push({ label: "Issue Date", value: formattedIssueDate });
  }

  if (doc.documentStatus) {
    rows.push({ label: "Document Status", value: doc.documentStatus });
  }

  if (doc.supersededAt) {
    const formattedSupersededAt = formatDate(doc.supersededAt);
    if (formattedSupersededAt) {
      rows.push({ label: "Superseded On", value: formattedSupersededAt });
    }
  }

  if (doc.revokedAt) {
    const formattedRevokedAt = formatDate(doc.revokedAt);
    if (formattedRevokedAt) {
      rows.push({ label: "Revoked On", value: formattedRevokedAt });
    }
  }

  if (includeSummary) {
    if (summary.courseName) {
      rows.push({ label: "Course", value: summary.courseName });
    }

    if (doc.documentType === "certificate") {
      if (summary.result) {
        rows.push({ label: "Result", value: summary.result });
      }
      const certType = summary.certificateType || doc.certificateType;
      if (certType) {
        rows.push({
          label: "Certificate Type",
          value: formatCertificateType(certType),
        });
      }
    }

    if (doc.documentType === "studentIdCard") {
      if (summary.batchName) {
        rows.push({ label: "Batch", value: summary.batchName });
      }
      const formattedAdmissionDate = formatDate(summary.admissionDate);
      if (formattedAdmissionDate) {
        rows.push({ label: "Admission Date", value: formattedAdmissionDate });
      }
    }

    if (doc.documentType === "paymentReceipt") {
      const formattedAmount = formatCurrency(summary.amount);
      if (formattedAmount) {
        rows.push({ label: "Amount Paid", value: formattedAmount });
      }
      if (summary.paymentMode) {
        rows.push({ label: "Payment Mode", value: summary.paymentMode });
      }
      const formattedPaymentDate = formatDate(summary.paymentDate);
      if (formattedPaymentDate) {
        rows.push({ label: "Payment Date", value: formattedPaymentDate });
      }
    }

    if (doc.documentType === "admissionForm") {
      const formattedAdmissionDate = formatDate(summary.admissionDate);
      if (formattedAdmissionDate) {
        rows.push({ label: "Admission Date", value: formattedAdmissionDate });
      }
    }

    if (doc.documentType === "hallTicket") {
      const formattedExamDate = formatDate(summary.examDate);
      if (formattedExamDate) {
        rows.push({ label: "Exam Date", value: formattedExamDate });
      }
      if (summary.startTime && summary.endTime) {
        rows.push({
          label: "Exam Time",
          value: `${summary.startTime} – ${summary.endTime}`,
        });
      } else if (summary.startTime) {
        rows.push({ label: "Start Time", value: summary.startTime });
      } else if (summary.endTime) {
        rows.push({ label: "End Time", value: summary.endTime });
      }
      if (summary.reportingTime) {
        rows.push({ label: "Reporting Time", value: summary.reportingTime });
      }
    }
  }

  return rows;
};

function InstituteIdentityHeader({ institute }) {
  const [logoFailed, setLogoFailed] = useState(false);

  if (!institute || (!institute.name && !institute.designation && !institute.address)) {
    return null;
  }

  const logoSrc =
    !logoFailed && institute.logoUrl
      ? resolveVerificationAssetUrl(institute.logoUrl)
      : "";

  return (
    <div className="pdv-result-institute">
      {logoSrc ? (
        <img
          className="pdv-result-institute-logo"
          src={logoSrc}
          alt={institute.name ? `${institute.name} logo` : "Institute logo"}
          onError={() => setLogoFailed(true)}
        />
      ) : (
        <span className="pdv-result-institute-badge" aria-hidden="true">
          <FiShield />
        </span>
      )}

      <div className="pdv-result-institute-meta">
        {institute.name && <strong>{institute.name}</strong>}
        {institute.designation && <span>{institute.designation}</span>}
        {institute.address && <small>{institute.address}</small>}
      </div>
    </div>
  );
}

function DocumentDetailsGrid({ rows }) {
  if (!rows.length) return null;

  return (
    <dl className="pdv-result-grid">
      {rows.map((row) => (
        <div className="pdv-result-detail" key={row.label}>
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function VerificationResultPanel({
  result,
  onRetry,
  onClear,
  isRetrying = false,
}) {
  if (!result) return null;

  const { state, valid, message, document: doc, certificates, reasonCode } = result;
  const isMultipleCertificates = Array.isArray(certificates) && certificates.length > 0;

  if (state === "VERIFIED" && valid === true && isMultipleCertificates) {
    return (
      <section
        className="pdv-result"
        aria-label="Certificate verification results"
        aria-live="polite"
      >
        <div
          className="pdv-result-banner pdv-result-banner--verified"
          role="status"
        >
          <FiCheckCircle aria-hidden="true" />
          <div>
            <strong>
              {certificates.length === 1
                ? "1 Verified Certificate Found"
                : `${certificates.length} Verified Certificates Found`}
            </strong>
            <span>
              {message ||
                "Matching certificates were verified against official institute issuance records."}
            </span>
          </div>
        </div>

        <div className="pdv-result-list">
          {certificates.map((cert, index) => {
            const rows = buildDetailRows(cert, { includeSummary: true });
            const key =
              cert.issuanceNumber ||
              cert.documentNumber ||
              `verified-certificate-${index}`;

            return (
              <article className="pdv-result-item" key={key}>
                <header className="pdv-result-item-header">
                  <span className="pdv-result-item-title">
                    <FiCheckCircle aria-hidden="true" />
                    Certificate {certificates.length > 1 ? index + 1 : ""}
                  </span>
                  <span className="pdv-status-pill pdv-status-pill--verified">
                    VERIFIED
                  </span>
                </header>

                <InstituteIdentityHeader institute={cert.institute} />

                <DocumentDetailsGrid rows={rows} />

                {cert.message && (
                  <p className="pdv-result-item-note">{cert.message}</p>
                )}
              </article>
            );
          })}
        </div>

        <div className="pdv-result-actions">
          <button
            type="button"
            className="pdv-btn pdv-btn--secondary"
            onClick={onClear}
          >
            <FiRotateCcw aria-hidden="true" />
            Verify Another Document
          </button>
        </div>
      </section>
    );
  }

  if (state === "VERIFIED" && valid === true && doc) {
    const rows = buildDetailRows(doc, { includeSummary: true });

    return (
      <section
        className="pdv-result"
        aria-label="Document verification result"
        aria-live="polite"
      >
        <div
          className="pdv-result-banner pdv-result-banner--verified"
          role="status"
        >
          <FiCheckCircle aria-hidden="true" />
          <div>
            <strong>Document Verified</strong>
            <span>
              {message ||
                "This document is genuine and verified against official institute records."}
            </span>
          </div>
        </div>

        <div className="pdv-result-item">
          <InstituteIdentityHeader institute={doc.institute} />
          <DocumentDetailsGrid rows={rows} />
        </div>

        <div className="pdv-result-actions">
          <button
            type="button"
            className="pdv-btn pdv-btn--secondary"
            onClick={onClear}
          >
            <FiRotateCcw aria-hidden="true" />
            Verify Another Document
          </button>
        </div>
      </section>
    );
  }

  if (state === "SUPERSEDED") {
    const rows = buildDetailRows(doc, { includeSummary: false });

    return (
      <section
        className="pdv-result"
        aria-label="Document verification result"
        aria-live="polite"
      >
        <div
          className="pdv-result-banner pdv-result-banner--superseded"
          role="alert"
        >
          <FiAlertTriangle aria-hidden="true" />
          <div>
            <strong>Document Superseded — Not Currently Valid</strong>
            <span>
              {message ||
                "A newer version of this document has been issued. This copy is superseded and should not be treated as the latest verified document."}
            </span>
          </div>
        </div>

        {doc && (
          <div className="pdv-result-item">
            <InstituteIdentityHeader institute={doc.institute} />
            <DocumentDetailsGrid rows={rows} />
          </div>
        )}

        <div className="pdv-result-actions">
          <button
            type="button"
            className="pdv-btn pdv-btn--secondary"
            onClick={onClear}
          >
            <FiRotateCcw aria-hidden="true" />
            Clear &amp; Search Again
          </button>
        </div>
      </section>
    );
  }

  if (state === "REVOKED") {
    const rows = buildDetailRows(doc, { includeSummary: false });

    return (
      <section
        className="pdv-result"
        aria-label="Document verification result"
        aria-live="polite"
      >
        <div
          className="pdv-result-banner pdv-result-banner--revoked"
          role="alert"
        >
          <FiXCircle aria-hidden="true" />
          <div>
            <strong>Document Revoked / Inactive — Not Verified</strong>
            <span>
              {message ||
                "This document has been revoked or is no longer active in institute records. It is not valid."}
            </span>
          </div>
        </div>

        {doc && (
          <div className="pdv-result-item">
            <InstituteIdentityHeader institute={doc.institute} />
            <DocumentDetailsGrid rows={rows} />
          </div>
        )}

        <div className="pdv-result-actions">
          <button
            type="button"
            className="pdv-btn pdv-btn--secondary"
            onClick={onClear}
          >
            <FiRotateCcw aria-hidden="true" />
            Clear &amp; Search Again
          </button>
        </div>
      </section>
    );
  }

  if (state === "PENDING") {
    const rows = buildDetailRows(doc, { includeSummary: false });

    return (
      <section
        className="pdv-result"
        aria-label="Document verification result"
        aria-live="polite"
      >
        <div
          className="pdv-result-banner pdv-result-banner--pending"
          role="status"
        >
          <FiClock aria-hidden="true" />
          <div>
            <strong>Issuance Pending — Not Yet Verified</strong>
            <span>
              {message ||
                "This document issuance is still pending finalization and cannot be confirmed as verified yet."}
            </span>
          </div>
        </div>

        {doc && (
          <div className="pdv-result-item">
            <InstituteIdentityHeader institute={doc.institute} />
            <DocumentDetailsGrid rows={rows} />
          </div>
        )}

        <div className="pdv-result-actions">
          <button
            type="button"
            className="pdv-btn pdv-btn--secondary"
            onClick={onClear}
          >
            <FiRotateCcw aria-hidden="true" />
            Clear &amp; Search Again
          </button>
        </div>
      </section>
    );
  }

  if (state === "NOT_FOUND") {
    return (
      <section
        className="pdv-result"
        aria-label="Document verification result"
        aria-live="polite"
      >
        <div
          className="pdv-result-banner pdv-result-banner--not-found"
          role="status"
        >
          <FiSearch aria-hidden="true" />
          <div>
            <strong>No Matching Record Found</strong>
            <span>
              {message ||
                "No officially issued and verifiable record was found matching your search. Please double-check the document type and issuance number."}
            </span>
          </div>
        </div>

        <div className="pdv-result-actions">
          <button
            type="button"
            className="pdv-btn pdv-btn--secondary"
            onClick={onClear}
          >
            <FiRotateCcw aria-hidden="true" />
            Clear &amp; Try Another Search
          </button>
        </div>
      </section>
    );
  }

  if (state === "NETWORK_ERROR") {
    const isRateLimited = result.statusCode === 429;

    return (
      <section
        className="pdv-result"
        aria-label="Document verification error"
        aria-live="polite"
      >
        <div
          className="pdv-result-banner pdv-result-banner--network"
          role="alert"
        >
          <FiWifiOff aria-hidden="true" />
          <div>
            <strong>
              {isRateLimited
                ? "Too Many Verification Attempts"
                : "Connection or Server Error"}
            </strong>
            <span>
              {message ||
                "Verification could not be completed due to a connection or server issue. Please try again."}
            </span>
          </div>
        </div>

        <div className="pdv-result-actions">
          {!isRateLimited && onRetry && (
            <button
              type="button"
              className="pdv-btn pdv-btn--primary"
              onClick={onRetry}
              disabled={isRetrying}
            >
              <FiRefreshCw aria-hidden="true" />
              {isRetrying ? "Retrying..." : "Retry Verification"}
            </button>
          )}

          <button
            type="button"
            className="pdv-btn pdv-btn--secondary"
            onClick={onClear}
            disabled={isRetrying}
          >
            <FiRotateCcw aria-hidden="true" />
            Clear Search
          </button>
        </div>
      </section>
    );
  }

  // INVALID (including AMBIGUOUS)
  const isAmbiguous = reasonCode === "AMBIGUOUS";
  const rows = !isAmbiguous ? buildDetailRows(doc, { includeSummary: false }) : [];

  return (
    <section
      className="pdv-result"
      aria-label="Document verification result"
      aria-live="polite"
    >
      <div
        className={`pdv-result-banner ${
          isAmbiguous
            ? "pdv-result-banner--superseded"
            : "pdv-result-banner--invalid"
        }`}
        role="alert"
      >
        {isAmbiguous ? (
          <FiAlertTriangle aria-hidden="true" />
        ) : (
          <FiXCircle aria-hidden="true" />
        )}
        <div>
          <strong>
            {isAmbiguous
              ? "Multiple Records Matched"
              : "Document Could Not Be Verified"}
          </strong>
          <span>
            {message ||
              "The details provided did not match a valid official document record."}
          </span>
        </div>
      </div>

      {!isAmbiguous && doc && rows.length > 0 && (
        <div className="pdv-result-item">
          <InstituteIdentityHeader institute={doc.institute} />
          <DocumentDetailsGrid rows={rows} />
        </div>
      )}

      <div className="pdv-result-actions">
        <button
          type="button"
          className="pdv-btn pdv-btn--secondary"
          onClick={onClear}
        >
          <FiRotateCcw aria-hidden="true" />
          Clear &amp; Search Again
        </button>
      </div>
    </section>
  );
}
