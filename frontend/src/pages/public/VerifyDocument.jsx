import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  FiAlertTriangle,
  FiCheckCircle,
  FiRefreshCw,
  FiShield,
  FiWifiOff,
  FiXCircle,
} from "react-icons/fi";

import {
  resolveVerificationAssetUrl,
  verifyPublicDocument,
} from "../../services/documentVerificationService";
import "./VerifyDocument.css";

const DOCUMENT_TYPE_LABELS = {
  certificate: "Certificate",
  studentIdCard: "Student ID Card",
  paymentReceipt: "Payment Receipt",
  admissionForm: "Admission Form",
  hallTicket: "Hall Ticket",
};

const formatDate = (value) => {
  if (!value) return "—";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
};

const formatCurrency = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "—";

  return `₹${numeric.toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  })}`;
};

const getDocumentTypeLabel = (type) =>
  DOCUMENT_TYPE_LABELS[type] || "Institute Document";

const buildSafeSummaryItems = (documentType, summary = {}) => {
  const items = [];

  if (summary.studentName) {
    items.push({ label: "Student Name", value: summary.studentName });
  }
  if (summary.rollNo) {
    items.push({ label: "Roll Number", value: summary.rollNo });
  }
  if (summary.courseName) {
    items.push({ label: "Course", value: summary.courseName });
  }

  if (documentType === "paymentReceipt") {
    if (Number.isFinite(Number(summary.amount))) {
      items.push({
        label: "Amount Paid",
        value: formatCurrency(summary.amount),
      });
    }
    if (summary.paymentMode) {
      items.push({ label: "Payment Mode", value: summary.paymentMode });
    }
    if (summary.paymentDate) {
      items.push({
        label: "Payment Date",
        value: formatDate(summary.paymentDate),
      });
    }
  }

  if (
    (documentType === "admissionForm" || documentType === "studentIdCard") &&
    summary.admissionDate
  ) {
    if (documentType === "studentIdCard" && summary.batchName) {
      items.push({ label: "Batch", value: summary.batchName });
    }
    items.push({
      label: "Admission Date",
      value: formatDate(summary.admissionDate),
    });
  } else if (documentType === "studentIdCard" && summary.batchName) {
    items.push({ label: "Batch", value: summary.batchName });
  }

  if (documentType === "hallTicket") {
    if (summary.examDate) {
      items.push({ label: "Exam Date", value: formatDate(summary.examDate) });
    }
    if (summary.startTime && summary.endTime) {
      items.push({
        label: "Exam Time",
        value: `${summary.startTime} – ${summary.endTime}`,
      });
    }
    if (summary.reportingTime) {
      items.push({
        label: "Reporting Time",
        value: summary.reportingTime,
      });
    }
  }

  if (documentType === "certificate") {
    if (summary.result) {
      items.push({ label: "Result", value: summary.result });
    }
    if (summary.certificateType) {
      items.push({
        label: "Certificate Type",
        value:
          summary.certificateType === "COURSE_COMPLETION"
            ? "Course Completion"
            : summary.certificateType === "EXAM_PARTICIPATION"
              ? "Exam Participation"
              : summary.certificateType,
      });
    }
  }

  return items;
};

export default function VerifyDocument() {
  const { token } = useParams();

  const [result, setResult] = useState(null);
  const [logoErrorKey, setLogoErrorKey] = useState("");
  const [retryCount, setRetryCount] = useState(0);

  const requestKey = `${token || ""}::${retryCount}`;

  useEffect(() => {
    const controller = new AbortController();

    const loadVerification = async () => {
      try {
        const verification = await verifyPublicDocument(token, {
          signal: controller.signal,
        });

        if (!controller.signal.aborted) {
          setResult({ ...verification, requestKey });
        }
      } catch (error) {
        if (error?.name === "AbortError" || controller.signal.aborted) {
          return;
        }

        setResult({
          state: "NETWORK_ERROR",
          valid: false,
          message:
            "Verification could not be completed due to a connection issue. Please try again.",
          document: null,
          requestKey,
        });
      }
    };

    loadVerification();

    return () => controller.abort();
  }, [token, retryCount, requestKey]);

  const loading = result?.requestKey !== requestKey;
  const logoError = logoErrorKey === requestKey;
  const state = loading ? "LOADING" : result?.state || "INVALID";
  const doc = loading ? null : result?.document || null;
  const institute = doc?.institute || {};
  const logoUrl = !logoError
    ? resolveVerificationAssetUrl(institute.logoUrl)
    : "";

  const isVerified = state === "VERIFIED" && result?.valid === true;
  const isRevoked = state === "REVOKED";
  const isSuperseded = state === "SUPERSEDED";
  const isPending = state === "PENDING";
  const isNetworkError = state === "NETWORK_ERROR";

  const summaryItems = isVerified
    ? buildSafeSummaryItems(doc?.documentType, doc?.summary)
    : [];

  return (
    <main className="verify-doc-page">
      <section className="verify-doc-card" aria-live="polite">
        <header className="verify-doc-header">
          {logoUrl ? (
            <img
              className="verify-doc-logo-image"
              src={logoUrl}
              alt={`${institute.name || "Issuing institute"} logo`}
              onError={() => setLogoErrorKey(requestKey)}
            />
          ) : (
            <span className="verify-doc-logo-badge" aria-hidden="true">
              <FiShield />
            </span>
          )}

          <div className="verify-doc-header-text">
            <span className="verify-doc-eyebrow">
              OFFICIAL DOCUMENT VERIFICATION
            </span>
            <h1>
              {institute.name || "Institute Document Verification"}
            </h1>
            {institute.designation ? (
              <p>{institute.designation}</p>
            ) : (
              <p>Public authenticity check against institute records</p>
            )}
          </div>
        </header>

        {institute.address &&
          (isVerified || isRevoked || isSuperseded || isPending) && (
            <div className="verify-doc-address">{institute.address}</div>
          )}

        {state === "LOADING" && (
          <div className="verify-doc-loading" role="status">
            <span className="verify-doc-spinner" aria-hidden="true" />
            <h2>Verifying document</h2>
            <p>
              Please wait while we check the issuing institute's records.
            </p>
          </div>
        )}

        {isVerified && doc && (
          <div className="verify-doc-body">
            <div className="verify-doc-banner verify-doc-banner--verified">
              <FiCheckCircle aria-hidden="true" />
              <div>
                <strong>Document Verified</strong>
                <span>
                  {result.message ||
                    "This document was checked against the issuing institute's records."}
                </span>
              </div>
            </div>

            <dl className="verify-doc-grid">
              <div className="verify-doc-field">
                <dt>Document Type</dt>
                <dd>{getDocumentTypeLabel(doc.documentType)}</dd>
              </div>

              {doc.documentNumber && (
                <div className="verify-doc-field">
                  <dt>Document Number</dt>
                  <dd>{doc.documentNumber}</dd>
                </div>
              )}

              {doc.issuanceNumber && (
                <div className="verify-doc-field">
                  <dt>Issuance Number</dt>
                  <dd>{doc.issuanceNumber}</dd>
                </div>
              )}

              <div className="verify-doc-field">
                <dt>Issuing Institute</dt>
                <dd>{institute.name || "—"}</dd>
              </div>

              <div className="verify-doc-field">
                <dt>Issue Date</dt>
                <dd>{formatDate(doc.issueDate)}</dd>
              </div>

              {doc.documentStatus && (
                <div className="verify-doc-field">
                  <dt>Record Status</dt>
                  <dd>{doc.documentStatus}</dd>
                </div>
              )}

              {summaryItems.map((item) => (
                <div className="verify-doc-field" key={item.label}>
                  <dt>{item.label}</dt>
                  <dd>{item.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}

        {isRevoked && (
          <div className="verify-doc-body">
            <div className="verify-doc-banner verify-doc-banner--revoked">
              <FiAlertTriangle aria-hidden="true" />
              <div>
                <strong>Document Revoked / Inactive</strong>
                <span>
                  {result?.message ||
                    "This document is no longer valid and has been revoked."}
                </span>
              </div>
            </div>

            {doc && (
              <dl className="verify-doc-grid">
                <div className="verify-doc-field">
                  <dt>Document Type</dt>
                  <dd>{getDocumentTypeLabel(doc.documentType)}</dd>
                </div>

                {doc.documentNumber && (
                  <div className="verify-doc-field">
                    <dt>Document Number</dt>
                    <dd>{doc.documentNumber}</dd>
                  </div>
                )}

                {doc.issuanceNumber && (
                  <div className="verify-doc-field">
                    <dt>Issuance Number</dt>
                    <dd>{doc.issuanceNumber}</dd>
                  </div>
                )}

                {institute.name && (
                  <div className="verify-doc-field">
                    <dt>Issuing Institute</dt>
                    <dd>{institute.name}</dd>
                  </div>
                )}

                {doc.revokedAt && (
                  <div className="verify-doc-field">
                    <dt>Revoked On</dt>
                    <dd>{formatDate(doc.revokedAt)}</dd>
                  </div>
                )}
              </dl>
            )}
          </div>
        )}

        {(isSuperseded || isPending) && (
          <div className="verify-doc-body">
            <div
              className={`verify-doc-banner ${
                isSuperseded
                  ? "verify-doc-banner--superseded"
                  : "verify-doc-banner--pending"
              }`}
            >
              <FiAlertTriangle aria-hidden="true" />
              <div>
                <strong>
                  {isSuperseded
                    ? "Document Superseded"
                    : "Issuance Pending Finalization"}
                </strong>
                <span>
                  {result?.message ||
                    (isSuperseded
                      ? "A newer copy of this document has been issued. Please verify the latest copy."
                      : "This document has not completed official issuance yet.")}
                </span>
              </div>
            </div>

            {doc && (
              <dl className="verify-doc-grid">
                <div className="verify-doc-field">
                  <dt>Document Type</dt>
                  <dd>{getDocumentTypeLabel(doc.documentType)}</dd>
                </div>

                {doc.documentNumber && (
                  <div className="verify-doc-field">
                    <dt>Document Number</dt>
                    <dd>{doc.documentNumber}</dd>
                  </div>
                )}

                {doc.issuanceNumber && (
                  <div className="verify-doc-field">
                    <dt>Issuance Number</dt>
                    <dd>{doc.issuanceNumber}</dd>
                  </div>
                )}

                {institute.name && (
                  <div className="verify-doc-field">
                    <dt>Issuing Institute</dt>
                    <dd>{institute.name}</dd>
                  </div>
                )}

                {isSuperseded && doc.supersededAt && (
                  <div className="verify-doc-field">
                    <dt>Superseded On</dt>
                    <dd>{formatDate(doc.supersededAt)}</dd>
                  </div>
                )}
              </dl>
            )}
          </div>
        )}

        {(state === "INVALID" || state === "NOT_FOUND") && (
          <div className="verify-doc-body">
            <div className="verify-doc-banner verify-doc-banner--error">
              <FiXCircle aria-hidden="true" />
              <div>
                <strong>
                  {state === "NOT_FOUND"
                    ? "Verification Record Not Found"
                    : "Invalid Verification Link"}
                </strong>
                <span>
                  {result?.message ||
                    (state === "NOT_FOUND"
                      ? "No matching verification record or active issuing institute was found."
                      : "This verification link is invalid or appears to have been altered.")}
                </span>
              </div>
            </div>
          </div>
        )}

        {isNetworkError && (
          <div className="verify-doc-body">
            <div className="verify-doc-banner verify-doc-banner--network">
              <FiWifiOff aria-hidden="true" />
              <div>
                <strong>Connection Issue</strong>
                <span>
                  {result?.message ||
                    "Verification could not be completed due to a connection issue."}
                </span>
              </div>
            </div>

            <div className="verify-doc-actions">
              <button
                type="button"
                className="verify-doc-retry"
                onClick={() => setRetryCount((count) => count + 1)}
              >
                <FiRefreshCw aria-hidden="true" />
                Retry Verification
              </button>
            </div>
          </div>
        )}

        <footer className="verify-doc-footer">
          <span>
            <FiShield aria-hidden="true" />
            Verified directly against issuing institute records
          </span>
          <Link to="/login">Institute Login</Link>
        </footer>
      </section>

      <p className="verify-doc-disclaimer">
        Verification status reflects the live state of the document in the
        issuing institute's records. Contact the issuing institute for any
        questions.
      </p>
    </main>
  );
}
