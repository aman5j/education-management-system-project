import { useCallback, useEffect, useState } from "react";
import {
  FiDownload,
  FiEye,
  FiFileText,
  FiRefreshCw,
  FiSearch,
  FiShieldOff,
  FiX,
} from "react-icons/fi";
import documentIssuanceService from "../../../../services/documentIssuanceService";
import { downloadDocumentPdfBlob } from "../../../../document-studio/core/documentPdfRenderer";
import notification, { getApiErrorMessage } from "../../../../utils/notification";
import "./DocumentIssuanceHistoryTab.css";

const TYPE_LABELS = {
  certificate: "Certificate",
  paymentReceipt: "Payment Receipt",
  admissionForm: "Admission Form",
  studentIdCard: "Student ID Card",
  hallTicket: "Hall Ticket",
};

const formatDate = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const formatFileSize = (bytes) => {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num <= 0) return "—";
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
};

const DocumentIssuanceHistoryTab = () => {
  const [issuances, setIssuances] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });

  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [documentType, setDocumentType] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");

  const [detailRecord, setDetailRecord] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [revokeTarget, setRevokeTarget] = useState(null);
  const [revokeReason, setRevokeReason] = useState("");
  const [revoking, setRevoking] = useState(false);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await documentIssuanceService.getDocumentIssuanceHistory(
        {
          page,
          limit: 10,
          ...(documentType ? { documentType } : {}),
          ...(statusFilter ? { status: statusFilter } : {}),
          ...(appliedSearch ? { search: appliedSearch } : {}),
        }
      );

      const data = response?.data || {};
      setIssuances(Array.isArray(data.issuances) ? data.issuances : []);
      setPagination(
        data.pagination || {
          page: 1,
          limit: 10,
          total: 0,
          totalPages: 1,
        }
      );
    } catch (loadError) {
      setError(getApiErrorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, [page, documentType, statusFilter, appliedSearch]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  };

  const handleViewDetails = async (item) => {
    setDetailLoading(true);
    setDetailRecord(item);
    try {
      const response = await documentIssuanceService.getDocumentIssuanceById(
        item.id
      );
      if (response?.data) {
        setDetailRecord(response.data);
      }
    } catch (detailError) {
      notification.error(getApiErrorMessage(detailError));
    } finally {
      setDetailLoading(false);
    }
  };

  const handleDownloadStoredPdf = async (item) => {
    if (!item?.id || busyId) return;

    setBusyId(item.id);
    try {
      const { blob, fileName } =
        await documentIssuanceService.getDocumentIssuancePdf(item.id);
      downloadDocumentPdfBlob(blob, fileName.replace(/\.pdf$/i, ""));
      notification.success(
        `Downloaded stored PDF for ${item.issuanceNumber}.`
      );
    } catch (downloadError) {
      notification.error(getApiErrorMessage(downloadError));
    } finally {
      setBusyId("");
    }
  };

  const openRevokeModal = (item) => {
    setRevokeTarget(item);
    setRevokeReason("");
  };

  const handleConfirmRevoke = async (event) => {
    event.preventDefault();
    if (!revokeTarget || revoking) return;

    const trimmed = revokeReason.trim();
    if (trimmed.length < 3) {
      notification.warning(
        "Please enter a revocation reason (minimum 3 characters)."
      );
      return;
    }

    const confirmed = await notification.confirm({
      title: `Revoke ${revokeTarget.issuanceNumber}?`,
      text: "Revoking marks this issuance invalid for public QR verification while keeping the ledger history and stored PDF intact.",
      icon: "warning",
      confirmText: "Yes, Revoke Document",
      cancelText: "Cancel",
      confirmButtonColor: "#dc2626",
    });

    if (!confirmed) return;

    setRevoking(true);
    try {
      await documentIssuanceService.revokeDocumentIssuance(
        revokeTarget.id,
        trimmed
      );
      notification.success(
        `Issuance ${revokeTarget.issuanceNumber} has been revoked.`
      );
      setRevokeTarget(null);
      setRevokeReason("");
      await loadHistory();
    } catch (revokeError) {
      notification.error(getApiErrorMessage(revokeError));
    } finally {
      setRevoking(false);
    }
  };

  return (
    <section className="dih-container" aria-label="Document Issuance History">
      <div className="dih-toolbar">
        <div>
          <h2>Official Document Issuance History</h2>
          <p>
            Auditable ledger of issued PDFs, stored checksums, lineage, and
            revocations ({pagination.total} records).
          </p>
        </div>

        <button
          type="button"
          className="ds-secondary-button"
          onClick={loadHistory}
          disabled={loading}
        >
          <FiRefreshCw /> Refresh
        </button>
      </div>

      <form className="dih-filters" onSubmit={handleSearchSubmit}>
        <label className="ds-search-box dih-search">
          <FiSearch />
          <input
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search issuance no, student name, roll no, receipt..."
          />
        </label>

        <button type="submit" className="ds-secondary-button" disabled={loading}>
          Search
        </button>

        <select
          aria-label="Filter by document type"
          value={documentType}
          onChange={(event) => {
            setDocumentType(event.target.value);
            setPage(1);
          }}
        >
          <option value="">All Document Types</option>
          <option value="paymentReceipt">Payment Receipt</option>
          <option value="admissionForm">Admission Form</option>
          <option value="studentIdCard">Student ID Card</option>
          <option value="hallTicket">Hall Ticket</option>
          <option value="certificate">Certificate</option>
        </select>

        <select
          aria-label="Filter by issuance status"
          value={statusFilter}
          onChange={(event) => {
            setStatusFilter(event.target.value);
            setPage(1);
          }}
        >
          <option value="">All Statuses</option>
          <option value="Issued">Issued</option>
          <option value="Pending">Pending</option>
          <option value="Revoked">Revoked</option>
          <option value="Superseded">Superseded</option>
          <option value="Failed">Failed</option>
        </select>
      </form>

      {error && (
        <div className="ds-alert ds-alert-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError("")}>
            ×
          </button>
        </div>
      )}

      {loading ? (
        <div className="ds-empty-state">Loading issuance history...</div>
      ) : issuances.length === 0 ? (
        <div className="ds-empty-state">
          <FiFileText />
          <h3>No document issuances found</h3>
          <p>
            Official issuances appear here after issuing documents from Admissions,
            Payments, or Hall Ticket Management.
          </p>
        </div>
      ) : (
        <div className="dih-table-wrap">
          <table className="dih-table">
            <thead>
              <tr>
                <th>Issuance No.</th>
                <th>Document Type</th>
                <th>Source / Recipient</th>
                <th>Status</th>
                <th>Issued Date</th>
                <th>Design</th>
                <th>PDF Storage</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {issuances.map((item) => {
                const statusLower = String(item.status || "").toLowerCase();
                const hasStoredPdf =
                  item.artifact?.storageStatus === "Stored" &&
                  item.status !== "Pending" &&
                  item.status !== "Failed";

                return (
                  <tr key={item.id}>
                    <td>
                      <strong className="dih-mono">{item.issuanceNumber}</strong>
                      <div className="dih-sub">
                        Seq #{item.issuanceSequence}
                        {item.reissueOf ? " · Reissue" : ""}
                        {item.supersededByIssuanceId ? " · Replaced" : ""}
                      </div>
                    </td>

                    <td>{TYPE_LABELS[item.documentType] || item.documentType}</td>

                    <td>
                      <div className="dih-primary-text">
                        {item.sourceSnapshot?.recipientName || "—"}
                      </div>
                      <div className="dih-sub">
                        {[
                          item.sourceDocumentNumber ||
                            item.sourceSnapshot?.documentNumber,
                          item.sourceSnapshot?.recipientCode,
                          item.sourceSnapshot?.courseTitle,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "—"}
                      </div>
                    </td>

                    <td>
                      <span className={`dih-badge dih-badge--${statusLower}`}>
                        {item.status}
                      </span>
                    </td>

                    <td>{formatDate(item.issuedAt || item.createdAt)}</td>

                    <td>
                      <div className="dih-primary-text">
                        {item.designSnapshot?.designNameSnapshot || "—"}
                      </div>
                      <div className="dih-sub">
                        {item.designSnapshot?.designVersion
                          ? `v${item.designSnapshot.designVersion}`
                          : ""}
                      </div>
                    </td>

                    <td>
                      <div>{item.artifact?.storageStatus || "NotStored"}</div>
                      <div className="dih-sub">
                        {formatFileSize(item.artifact?.fileSizeBytes)}
                      </div>
                    </td>

                    <td>
                      <div className="dih-actions">
                        <button
                          type="button"
                          className="dih-btn"
                          title="View Issuance Details"
                          onClick={() => handleViewDetails(item)}
                        >
                          <FiEye /> Details
                        </button>

                        {hasStoredPdf && (
                          <button
                            type="button"
                            className="dih-btn dih-btn--download"
                            disabled={busyId === item.id}
                            title="Download stored PDF from backend"
                            onClick={() => handleDownloadStoredPdf(item)}
                          >
                            <FiDownload />{" "}
                            {busyId === item.id ? "Loading..." : "PDF"}
                          </button>
                        )}

                        {item.status === "Issued" && (
                          <button
                            type="button"
                            className="dih-btn dih-btn--revoke"
                            title="Revoke issued document"
                            onClick={() => openRevokeModal(item)}
                          >
                            <FiShieldOff /> Revoke
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pagination.totalPages > 1 && (
        <div className="dih-pagination">
          <span>
            Page {pagination.page} of {pagination.totalPages} ({pagination.total}{" "}
            total)
          </span>
          <div className="dih-pagination-btns">
            <button
              type="button"
              className="dih-btn"
              disabled={loading || pagination.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </button>
            <button
              type="button"
              className="dih-btn"
              disabled={loading || pagination.page >= pagination.totalPages}
              onClick={() =>
                setPage((p) => Math.min(pagination.totalPages, p + 1))
              }
            >
              Next
            </button>
          </div>
        </div>
      )}

      {detailRecord && (
        <div
          className="ds-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDetailRecord(null);
          }}
        >
          <div className="ds-modal dih-modal" role="dialog" aria-modal="true">
            <div className="ds-modal-heading">
              <div>
                <h2>Issuance Details — {detailRecord.issuanceNumber}</h2>
                <p>
                  {TYPE_LABELS[detailRecord.documentType] ||
                    detailRecord.documentType}{" "}
                  · Status: {detailRecord.status}
                </p>
              </div>
              <button
                type="button"
                className="ds-modal-close"
                onClick={() => setDetailRecord(null)}
                aria-label="Close details"
              >
                <FiX />
              </button>
            </div>

            {detailLoading ? (
              <p>Loading latest issuance metadata...</p>
            ) : (
              <dl className="dih-detail-grid">
                <div>
                  <dt>Issuance Number</dt>
                  <dd className="dih-mono">{detailRecord.issuanceNumber}</dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>{detailRecord.status}</dd>
                </div>
                <div>
                  <dt>Recipient</dt>
                  <dd>{detailRecord.sourceSnapshot?.recipientName || "—"}</dd>
                </div>
                <div>
                  <dt>Document / Code Ref</dt>
                  <dd>
                    {detailRecord.sourceDocumentNumber ||
                      detailRecord.sourceSnapshot?.documentNumber ||
                      "—"}
                  </dd>
                </div>
                <div>
                  <dt>Design Template</dt>
                  <dd>
                    {detailRecord.designSnapshot?.designNameSnapshot || "—"}{" "}
                    {detailRecord.designSnapshot?.designVersion
                      ? `(v${detailRecord.designSnapshot.designVersion})`
                      : ""}
                  </dd>
                </div>
                <div>
                  <dt>Issued At</dt>
                  <dd>
                    {formatDate(detailRecord.issuedAt || detailRecord.createdAt)}
                  </dd>
                </div>
                <div>
                  <dt>PDF Storage Status</dt>
                  <dd>
                    {detailRecord.artifact?.storageStatus || "NotStored"} (
                    {formatFileSize(detailRecord.artifact?.fileSizeBytes)})
                  </dd>
                </div>
                <div>
                  <dt>SHA-256 Checksum</dt>
                  <dd className="dih-mono dih-wrap">
                    {detailRecord.artifact?.sha256Checksum || "—"}
                  </dd>
                </div>
                {detailRecord.revocationReason && (
                  <div className="dih-span-2">
                    <dt>Revocation Reason</dt>
                    <dd>{detailRecord.revocationReason}</dd>
                  </div>
                )}
                {detailRecord.supersededReason && (
                  <div className="dih-span-2">
                    <dt>Superseded Info</dt>
                    <dd>{detailRecord.supersededReason}</dd>
                  </div>
                )}
                {detailRecord.failureReason && (
                  <div className="dih-span-2">
                    <dt>Failure Reason</dt>
                    <dd>{detailRecord.failureReason}</dd>
                  </div>
                )}
              </dl>
            )}
          </div>
        </div>
      )}

      {revokeTarget && (
        <div
          className="ds-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !revoking) {
              setRevokeTarget(null);
            }
          }}
        >
          <form
            className="ds-modal dih-modal"
            onSubmit={handleConfirmRevoke}
            role="dialog"
            aria-modal="true"
          >
            <div className="ds-modal-heading">
              <div>
                <h2>Revoke {revokeTarget.issuanceNumber}</h2>
                <p>
                  Enter the reason for revoking this issued document. Its QR
                  verification will immediately report REVOKED, while its PDF
                  artifact remains preserved for auditing.
                </p>
              </div>
              <button
                type="button"
                className="ds-modal-close"
                disabled={revoking}
                onClick={() => setRevokeTarget(null)}
                aria-label="Close revoke dialog"
              >
                <FiX />
              </button>
            </div>

            <label>
              Revocation Reason
              <textarea
                rows={3}
                minLength={3}
                maxLength={500}
                required
                value={revokeReason}
                onChange={(event) => setRevokeReason(event.target.value)}
                placeholder="e.g. Corrected student spelling / reissued replacement"
              />
            </label>

            <div className="ds-modal-actions">
              <button
                type="button"
                className="ds-secondary-button"
                disabled={revoking}
                onClick={() => setRevokeTarget(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="ds-primary-button dih-revoke-submit"
                disabled={revoking}
              >
                {revoking ? "Revoking..." : "Revoke Issuance"}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
};

export default DocumentIssuanceHistoryTab;
