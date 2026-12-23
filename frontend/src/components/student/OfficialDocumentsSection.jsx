import { useCallback, useEffect, useRef, useState } from "react";
import {
  FiAlertCircle,
  FiAward,
  FiBookOpen,
  FiCalendar,
  FiClipboard,
  FiCreditCard,
  FiDownload,
  FiEye,
  FiFileText,
  FiHash,
  FiRefreshCw,
  FiShield,
  FiUser,
  FiX,
} from "react-icons/fi";

import studentPortalService from "../../services/studentPortalService";
import notification, { getApiErrorMessage } from "../../utils/notification";
import {
  OFFICIAL_DOCUMENT_STATUS_OPTIONS,
  OFFICIAL_DOCUMENT_TYPE_OPTIONS,
  buildOfficialDocumentQueryParams,
  formatDocumentDate,
  formatDocumentSize,
  getOfficialDocumentDownloadName,
  getOfficialDocumentId,
  getOfficialDocumentTypeLabel,
  getOfficialStatusMeta,
  isValidPdfBlob,
} from "../../pages/student/studentDocumentsHelpers";

import "./OfficialDocumentsSection.css";

const TYPE_ICON_MAP = {
  certificate: FiAward,
  studentIdCard: FiUser,
  paymentReceipt: FiCreditCard,
  admissionForm: FiClipboard,
  hallTicket: FiBookOpen,
};

const getErrorMessage = (error, fallback) =>
  getApiErrorMessage(error) ||
  fallback ||
  "Unable to load official documents. Please try again.";

export default function OfficialDocumentsSection() {
  const [documents, setDocuments] = useState([]);
  const [filters, setFilters] = useState({
    documentType: "",
    status: "",
    includeHistory: false,
  });

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const [downloadingId, setDownloadingId] = useState("");
  const [previewState, setPreviewState] = useState({
    open: false,
    doc: null,
    url: "",
    loading: false,
    error: "",
  });

  const requestSeqRef = useRef(0);
  const previewSeqRef = useRef(0);
  const previewUrlRef = useRef("");
  const closeButtonRef = useRef(null);
  const lastTriggerRef = useRef(null);
  const isMountedRef = useRef(true);

  const revokePreviewUrl = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = "";
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
      previewSeqRef.current += 1;
      revokePreviewUrl();
    };
  }, [revokePreviewUrl]);

  const loadOfficialDocuments = useCallback(
    async ({ isRefresh = false, signal } = {}) => {
      const requestId = requestSeqRef.current + 1;
      requestSeqRef.current = requestId;

      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError("");

      try {
        const params = buildOfficialDocumentQueryParams(filters);
        const response = await studentPortalService.getMyOfficialDocuments(
          params,
          { signal }
        );

        if (requestSeqRef.current !== requestId || !isMountedRef.current) {
          return;
        }

        if (!response?.success) {
          throw new Error(
            response?.message || "Unable to load official documents."
          );
        }

        const list = Array.isArray(response?.data?.documents)
          ? response.data.documents
          : [];

        setDocuments(list);
      } catch (err) {
        if (
          err?.code === "ERR_CANCELED" ||
          err?.name === "CanceledError" ||
          err?.name === "AbortError"
        ) {
          return;
        }

        if (requestSeqRef.current !== requestId || !isMountedRef.current) {
          return;
        }

        const message = getErrorMessage(
          err,
          "Unable to load your official documents."
        );
        setError(message);
        notification.error(message);
      } finally {
        if (requestSeqRef.current === requestId && isMountedRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [filters]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadOfficialDocuments({ signal: controller.signal });

    return () => {
      controller.abort();
    };
  }, [loadOfficialDocuments]);

  const closePreview = useCallback(() => {
    previewSeqRef.current += 1;
    revokePreviewUrl();

    setPreviewState({
      open: false,
      doc: null,
      url: "",
      loading: false,
      error: "",
    });

    const trigger = lastTriggerRef.current;
    if (trigger && typeof trigger.focus === "function") {
      window.setTimeout(() => trigger.focus(), 0);
    }
  }, [revokePreviewUrl]);

  useEffect(() => {
    if (!previewState.open) {
      return undefined;
    }

    const previousOverflow = window.document.body.style.overflow;
    window.document.body.style.overflow = "hidden";

    if (closeButtonRef.current) {
      closeButtonRef.current.focus();
    }

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closePreview();
      }
    };

    window.document.addEventListener("keydown", handleKeyDown);

    return () => {
      window.document.body.style.overflow = previousOverflow;
      window.document.removeEventListener("keydown", handleKeyDown);
    };
  }, [previewState.open, closePreview]);

  const openPreview = async (doc, event) => {
    const id = getOfficialDocumentId(doc);
    if (!id || doc?.canPreview === false) return;

    if (previewState.loading && getOfficialDocumentId(previewState.doc) === id) {
      return;
    }

    if (event?.currentTarget) {
      lastTriggerRef.current = event.currentTarget;
    }

    const previewRequestId = previewSeqRef.current + 1;
    previewSeqRef.current = previewRequestId;
    revokePreviewUrl();

    setPreviewState({
      open: true,
      doc,
      url: "",
      loading: true,
      error: "",
    });

    try {
      const blob = await studentPortalService.viewMyOfficialDocument(id);

      if (!(await isValidPdfBlob(blob))) {
        throw new Error("The official document PDF is empty or unavailable.");
      }

      const pdfBlob =
        blob.type === "application/pdf"
          ? blob
          : new Blob([blob], { type: "application/pdf" });

      const objectUrl = URL.createObjectURL(pdfBlob);

      if (previewSeqRef.current !== previewRequestId || !isMountedRef.current) {
        URL.revokeObjectURL(objectUrl);
        return;
      }

      previewUrlRef.current = objectUrl;
      setPreviewState({
        open: true,
        doc,
        url: objectUrl,
        loading: false,
        error: "",
      });
    } catch (err) {
      if (previewSeqRef.current !== previewRequestId || !isMountedRef.current) {
        return;
      }

      const message = getErrorMessage(
        err,
        "Unable to preview this official document."
      );
      notification.error(message);

      setPreviewState({
        open: true,
        doc,
        url: "",
        loading: false,
        error: message,
      });
    }
  };

  const downloadOfficialDocument = async (doc) => {
    const id = getOfficialDocumentId(doc);
    if (!id || doc?.canDownload === false || downloadingId === id) return;

    setDownloadingId(id);

    try {
      const blob = await studentPortalService.downloadMyOfficialDocument(id);

      if (!(await isValidPdfBlob(blob))) {
        throw new Error("The document download returned an empty or invalid file.");
      }

      const pdfBlob =
        blob.type === "application/pdf"
          ? blob
          : new Blob([blob], { type: "application/pdf" });

      const url = URL.createObjectURL(pdfBlob);
      const link = window.document.createElement("a");

      link.href = url;
      link.download = getOfficialDocumentDownloadName(doc);

      window.document.body.appendChild(link);
      link.click();
      link.remove();

      notification.success("Official document downloaded successfully.");

      window.setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 1500);
    } catch (err) {
      notification.error(
        getErrorMessage(err, "Unable to download this official document.")
      );
    } finally {
      if (isMountedRef.current) {
        setDownloadingId("");
      }
    }
  };

  const handleFilterChange = (event) => {
    const { name, type, checked, value } = event.target;
    setFilters((current) => ({
      ...current,
      [name]: type === "checkbox" ? checked : value,
    }));
  };

  const resetFilters = () => {
    setFilters({
      documentType: "",
      status: "",
      includeHistory: false,
    });
  };

  const hasActiveFilters =
    Boolean(filters.documentType) ||
    Boolean(filters.status) ||
    Boolean(filters.includeHistory);

  const previewDoc = previewState.doc;
  const previewStatusMeta = previewDoc
    ? getOfficialStatusMeta(previewDoc.status)
    : null;

  return (
    <div className="official-docs">
      <div className="official-docs__toolbar">
        <div className="official-docs__filters">
          <div className="official-docs__filter-field">
            <label htmlFor="official-doc-type-filter">Document Type</label>
            <select
              id="official-doc-type-filter"
              name="documentType"
              value={filters.documentType}
              onChange={handleFilterChange}
            >
              {OFFICIAL_DOCUMENT_TYPE_OPTIONS.map((option) => (
                <option key={option.value || "all"} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="official-docs__filter-field">
            <label htmlFor="official-doc-status-filter">Status</label>
            <select
              id="official-doc-status-filter"
              name="status"
              value={filters.status}
              onChange={handleFilterChange}
            >
              {OFFICIAL_DOCUMENT_STATUS_OPTIONS.map((option) => (
                <option key={option.value || "all"} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <label className="official-docs__history-toggle">
            <input
              type="checkbox"
              name="includeHistory"
              checked={filters.includeHistory}
              onChange={handleFilterChange}
            />
            <span>Show History</span>
          </label>
        </div>

        <div className="official-docs__toolbar-actions">
          <button
            type="button"
            className="official-docs__refresh-btn"
            onClick={() => loadOfficialDocuments({ isRefresh: true })}
            disabled={loading || refreshing}
          >
            <FiRefreshCw
              className={refreshing ? "official-docs__spin" : ""}
              aria-hidden="true"
            />
            <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
          </button>
        </div>
      </div>

      {loading ? (
        <section className="official-docs__state" aria-live="polite">
          <FiRefreshCw className="official-docs__spin" aria-hidden="true" />
          <h2>Loading official documents</h2>
          <p>Please wait while we fetch your issued institute records.</p>
        </section>
      ) : error ? (
        <section className="official-docs__state official-docs__state--error" role="alert">
          <span className="official-docs__state-icon official-docs__state-icon--error">
            <FiAlertCircle aria-hidden="true" />
          </span>
          <h2>Unable to load official documents</h2>
          <p>{error}</p>
          <button
            type="button"
            className="themebtn"
            onClick={() => loadOfficialDocuments({ isRefresh: true })}
            disabled={refreshing}
          >
            <FiRefreshCw
              className={refreshing ? "official-docs__spin" : ""}
              aria-hidden="true"
            />
            Try Again
          </button>
        </section>
      ) : documents.length === 0 ? (
        <section className="official-docs__state">
          <span className="official-docs__state-icon">
            <FiShield aria-hidden="true" />
          </span>
          <h2>No official documents found</h2>
          <p>
            {hasActiveFilters
              ? "No issued documents match your current filters. Try adjusting filters or enabling Show History."
              : "Official documents issued and shared by your institute (certificates, ID cards, payment receipts, admission forms, and hall tickets) will appear here."}
          </p>
          <div className="official-docs__state-actions">
            {hasActiveFilters && (
              <button
                type="button"
                className="official-docs__secondary-btn"
                onClick={resetFilters}
              >
                Reset Filters
              </button>
            )}
            <button
              type="button"
              className="themebtn"
              onClick={() => loadOfficialDocuments({ isRefresh: true })}
              disabled={refreshing}
            >
              <FiRefreshCw
                className={refreshing ? "official-docs__spin" : ""}
                aria-hidden="true"
              />
              {refreshing ? "Refreshing..." : "Refresh"}
            </button>
          </div>
        </section>
      ) : (
        <section className="official-docs__grid" aria-label="Official issued documents">
          {documents.map((doc) => {
            const id = getOfficialDocumentId(doc);
            const Icon = TYPE_ICON_MAP[doc.documentType] || FiFileText;
            const typeLabel = getOfficialDocumentTypeLabel(doc.documentType);
            const statusMeta = getOfficialStatusMeta(doc.status);
            const issueDate = formatDocumentDate(
              doc.issuedAt,
              doc.issuedDateLabel
            );
            const sizeLabel = formatDocumentSize(doc.fileSizeBytes);
            const isDownloading = downloadingId === id;
            const isPreviewLoading =
              previewState.loading &&
              getOfficialDocumentId(previewState.doc) === id;
            const canPreview = doc.canPreview !== false && doc.hasPdf !== false;
            const canDownload = doc.canDownload !== false && doc.hasPdf !== false;

            return (
              <article className="official-doc-card" key={id}>
                <div className="official-doc-card__top">
                  <div className="official-doc-card__type">
                    <span className="official-doc-card__icon" aria-hidden="true">
                      <Icon />
                    </span>
                    <div className="official-doc-card__title-wrap">
                      <h3>{typeLabel}</h3>
                      <span
                        className="official-doc-card__issuance-no"
                        title={doc.issuanceNumber}
                      >
                        <FiHash aria-hidden="true" />
                        {doc.issuanceNumber || "—"}
                      </span>
                    </div>
                  </div>

                  <span
                    className={`official-doc-card__status official-doc-card__status--${statusMeta.tone}`}
                  >
                    {statusMeta.label}
                  </span>
                </div>

                <dl className="official-doc-card__meta">
                  {doc.documentNumber && (
                    <div>
                      <dt>Document No.</dt>
                      <dd title={doc.documentNumber}>{doc.documentNumber}</dd>
                    </div>
                  )}

                  {doc.recipientName && (
                    <div>
                      <dt>Recipient</dt>
                      <dd title={doc.recipientName}>{doc.recipientName}</dd>
                    </div>
                  )}

                  {doc.recipientCode && (
                    <div>
                      <dt>Roll / Code</dt>
                      <dd title={doc.recipientCode}>{doc.recipientCode}</dd>
                    </div>
                  )}

                  {doc.courseTitle && (
                    <div>
                      <dt>Course</dt>
                      <dd title={doc.courseTitle}>{doc.courseTitle}</dd>
                    </div>
                  )}

                  {doc.instituteName && (
                    <div>
                      <dt>Institute</dt>
                      <dd title={doc.instituteName}>{doc.instituteName}</dd>
                    </div>
                  )}

                  <div>
                    <dt>
                      <FiCalendar aria-hidden="true" /> Issued
                    </dt>
                    <dd>
                      {issueDate}
                      {sizeLabel ? ` • ${sizeLabel}` : ""}
                    </dd>
                  </div>
                </dl>

                {doc.status === "Superseded" && (
                  <div className="official-doc-card__notice official-doc-card__notice--superseded">
                    <strong>Superseded version</strong>
                    {doc.supersededAt && (
                      <span> on {formatDocumentDate(doc.supersededAt)}</span>
                    )}
                    {doc.supersededReason && (
                      <p>{doc.supersededReason}</p>
                    )}
                  </div>
                )}

                {doc.status === "Revoked" && (
                  <div className="official-doc-card__notice official-doc-card__notice--revoked">
                    <strong>Revoked</strong>
                    {doc.revokedAt && (
                      <span> on {formatDocumentDate(doc.revokedAt)}</span>
                    )}
                    {doc.revocationReason && (
                      <p>{doc.revocationReason}</p>
                    )}
                  </div>
                )}

                <div className="official-doc-card__actions">
                  <button
                    type="button"
                    className="official-doc-card__btn official-doc-card__btn--preview"
                    onClick={(event) => openPreview(doc, event)}
                    disabled={!canPreview || isPreviewLoading}
                    aria-label={`Preview ${typeLabel} ${doc.issuanceNumber || ""}`}
                  >
                    {isPreviewLoading ? (
                      <FiRefreshCw className="official-docs__spin" aria-hidden="true" />
                    ) : (
                      <FiEye aria-hidden="true" />
                    )}
                    <span>{isPreviewLoading ? "Loading..." : "Preview"}</span>
                  </button>

                  <button
                    type="button"
                    className="official-doc-card__btn official-doc-card__btn--download"
                    onClick={() => downloadOfficialDocument(doc)}
                    disabled={!canDownload || isDownloading}
                    aria-label={`Download ${typeLabel} ${doc.issuanceNumber || ""}`}
                  >
                    {isDownloading ? (
                      <FiRefreshCw className="official-docs__spin" aria-hidden="true" />
                    ) : (
                      <FiDownload aria-hidden="true" />
                    )}
                    <span>{isDownloading ? "Downloading..." : "Download"}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {previewState.open && previewDoc && (
        <div
          className="official-doc-modal__backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closePreview();
            }
          }}
        >
          <div
            className="official-doc-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="official-doc-modal-title"
          >
            <div className="official-doc-modal__header">
              <div className="official-doc-modal__heading">
                <h2 id="official-doc-modal-title">
                  {getOfficialDocumentTypeLabel(previewDoc.documentType)}
                </h2>
                <div className="official-doc-modal__submeta">
                  <span>{previewDoc.issuanceNumber || "—"}</span>
                  {previewStatusMeta && (
                    <span
                      className={`official-doc-card__status official-doc-card__status--${previewStatusMeta.tone}`}
                    >
                      {previewStatusMeta.label}
                    </span>
                  )}
                  {previewDoc.courseTitle && <span>{previewDoc.courseTitle}</span>}
                  <span>
                    {formatDocumentDate(
                      previewDoc.issuedAt,
                      previewDoc.issuedDateLabel
                    )}
                  </span>
                </div>
              </div>

              <div className="official-doc-modal__header-actions">
                <button
                  type="button"
                  className="official-doc-card__btn official-doc-card__btn--download"
                  onClick={() => downloadOfficialDocument(previewDoc)}
                  disabled={
                    previewDoc.canDownload === false ||
                    downloadingId === getOfficialDocumentId(previewDoc)
                  }
                >
                  {downloadingId === getOfficialDocumentId(previewDoc) ? (
                    <FiRefreshCw className="official-docs__spin" aria-hidden="true" />
                  ) : (
                    <FiDownload aria-hidden="true" />
                  )}
                  <span>Download</span>
                </button>

                <button
                  ref={closeButtonRef}
                  type="button"
                  className="official-doc-modal__close"
                  onClick={closePreview}
                  aria-label="Close document preview"
                  title="Close preview"
                >
                  <FiX aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="official-doc-modal__body">
              {previewState.loading ? (
                <div className="official-docs__state official-doc-modal__state">
                  <FiRefreshCw className="official-docs__spin" aria-hidden="true" />
                  <h2>Loading verified PDF</h2>
                  <p>Please wait while we retrieve your official document.</p>
                </div>
              ) : previewState.error ? (
                <div className="official-docs__state official-doc-modal__state official-docs__state--error" role="alert">
                  <span className="official-docs__state-icon official-docs__state-icon--error">
                    <FiAlertCircle aria-hidden="true" />
                  </span>
                  <h2>Preview unavailable</h2>
                  <p>{previewState.error}</p>
                  <button
                    type="button"
                    className="themebtn"
                    onClick={() => openPreview(previewDoc)}
                  >
                    <FiRefreshCw aria-hidden="true" />
                    Retry Preview
                  </button>
                </div>
              ) : previewState.url ? (
                <iframe
                  className="official-doc-modal__viewer"
                  src={previewState.url}
                  title={`${getOfficialDocumentTypeLabel(
                    previewDoc.documentType
                  )} ${previewDoc.issuanceNumber || ""} preview`}
                />
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
