import { useCallback, useEffect, useRef, useState } from "react";
import { FiRefreshCw, FiSearch, FiX } from "react-icons/fi";
import {
  fetchPaymentOptions,
  loadPaymentReceiptPreviewData,
} from "../../../../document-studio/providers/paymentReceiptProvider";
import { renderDocumentPreviewCanvas } from "../../../../document-studio/core/documentPreviewRenderer";
import { getDocumentCanvasSize } from "../../../../document-studio/core/documentCanvas";
import "./PaymentReceiptPreviewModal.css";

const DEFAULT_PAGINATION = {
  page: 1,
  limit: 10,
  total: 0,
  totalPages: 1,
};

const PaymentReceiptPreviewContent = ({
  onClose,
  design,
  getLayoutSnapshot,
}) => {
  const scrollRef = useRef(null);
  const hostRef = useRef(null);
  const fabricRef = useRef(null);
  const isMountedRef = useRef(true);
  const listRequestIdRef = useRef(0);
  const previewRequestIdRef = useRef(0);

  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [options, setOptions] = useState([]);
  const [pagination, setPagination] = useState(DEFAULT_PAGINATION);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState("");

  const [selectedPaymentId, setSelectedPaymentId] = useState("");
  const [previewData, setPreviewData] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [renderWarnings, setRenderWarnings] = useState([]);
  const [fitToWindow, setFitToWindow] = useState(true);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const disposePreviewCanvas = useCallback(() => {
    if (fabricRef.current) {
      fabricRef.current.dispose();
      fabricRef.current = null;
    }

    if (hostRef.current) {
      hostRef.current.innerHTML = "";
    }
  }, []);

  const loadPayments = useCallback(
    async ({ targetSearch = appliedSearch, targetPage = page } = {}) => {
      const requestId = ++listRequestIdRef.current;

      try {
        const result = await fetchPaymentOptions({
          search: targetSearch,
          page: targetPage,
          limit: 10,
        });

        if (!isMountedRef.current || requestId !== listRequestIdRef.current) {
          return;
        }

        setListError("");
        setOptions(result.items);
        setPagination(result.pagination);

        setSelectedPaymentId((currentId) => {
          if (
            currentId &&
            result.items.some((item) => item.id === currentId)
          ) {
            return currentId;
          }
          return result.items[0]?.id || "";
        });
      } catch (error) {
        if (!isMountedRef.current || requestId !== listRequestIdRef.current) {
          return;
        }

        const message =
          error?.response?.data?.message ||
          error?.message ||
          "Unable to load verified payment records.";
        setOptions([]);
        setPagination(DEFAULT_PAGINATION);
        setSelectedPaymentId("");
        setListError(message);
      } finally {
        if (isMountedRef.current && requestId === listRequestIdRef.current) {
          setLoadingList(false);
        }
      }
    },
    [appliedSearch, page]
  );

  useEffect(() => {
    let cancelled = false;
    const requestId = ++listRequestIdRef.current;

    fetchPaymentOptions({
      search: appliedSearch,
      page,
      limit: 10,
    })
      .then((result) => {
        if (
          cancelled ||
          !isMountedRef.current ||
          requestId !== listRequestIdRef.current
        ) {
          return;
        }

        setListError("");
        setOptions(result.items);
        setPagination(result.pagination);

        setSelectedPaymentId((currentId) => {
          if (
            currentId &&
            result.items.some((item) => item.id === currentId)
          ) {
            return currentId;
          }
          return result.items[0]?.id || "";
        });
      })
      .catch((error) => {
        if (
          cancelled ||
          !isMountedRef.current ||
          requestId !== listRequestIdRef.current
        ) {
          return;
        }

        const message =
          error?.response?.data?.message ||
          error?.message ||
          "Unable to load verified payment records.";
        setOptions([]);
        setPagination(DEFAULT_PAGINATION);
        setSelectedPaymentId("");
        setListError(message);
      })
      .finally(() => {
        if (
          !cancelled &&
          isMountedRef.current &&
          requestId === listRequestIdRef.current
        ) {
          setLoadingList(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [appliedSearch, page]);

  useEffect(() => {
    if (!selectedPaymentId) {
      disposePreviewCanvas();
      return undefined;
    }

    const requestId = ++previewRequestIdRef.current;
    const controller = new AbortController();

    const runPreview = async () => {
      setLoadingPreview(true);
      setPreviewError("");
      setRenderWarnings([]);

      try {
        const loaded = await loadPaymentReceiptPreviewData(selectedPaymentId);

        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          requestId !== previewRequestIdRef.current
        ) {
          return;
        }

        setPreviewData(loaded);

        const layoutSnapshot = getLayoutSnapshot?.();
        if (!hostRef.current) return;

        disposePreviewCanvas();

        const canvasElement = document.createElement("canvas");
        hostRef.current.appendChild(canvasElement);

        const rendered = await renderDocumentPreviewCanvas({
          canvasElement,
          design: {
            ...design,
            layout: layoutSnapshot || design?.layout,
          },
          tokenValues: loaded.tokenValues,
          signal: controller.signal,
        });

        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          requestId !== previewRequestIdRef.current
        ) {
          rendered.canvas?.dispose();
          return;
        }

        fabricRef.current = rendered.canvas;
        setRenderWarnings([
          ...(loaded.warnings || []),
          ...(rendered.warnings || []),
        ]);
      } catch (error) {
        if (error?.name === "AbortError") {
          return;
        }

        if (!isMountedRef.current || requestId !== previewRequestIdRef.current) {
          return;
        }

        disposePreviewCanvas();
        setPreviewData(null);
        setPreviewError(
          error?.message || "Unable to render Payment Receipt preview."
        );
      } finally {
        if (
          isMountedRef.current &&
          !controller.signal.aborted &&
          requestId === previewRequestIdRef.current
        ) {
          setLoadingPreview(false);
        }
      }
    };

    runPreview();

    return () => {
      controller.abort();
      disposePreviewCanvas();
    };
  }, [selectedPaymentId, design, getLayoutSnapshot, disposePreviewCanvas]);

  useEffect(() => {
    if (!scrollRef.current) return undefined;

    const container = scrollRef.current;
    const updateSize = () => {
      setViewportSize({
        width: container.clientWidth,
        height: container.clientHeight,
      });
    };

    updateSize();

    if (typeof ResizeObserver === "undefined") {
      return undefined;
    }

    const observer = new ResizeObserver(updateSize);
    observer.observe(container);

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!fabricRef.current) return;

    const canvas = fabricRef.current;
    const pageSize = getDocumentCanvasSize(design?.canvas);

    let zoomScale = 1;
    if (fitToWindow && viewportSize.width > 0 && viewportSize.height > 0) {
      const availableWidth = Math.max(200, viewportSize.width - 48);
      const availableHeight = Math.max(200, viewportSize.height - 48);
      zoomScale = Math.min(
        1,
        availableWidth / pageSize.width,
        availableHeight / pageSize.height
      );
    }

    canvas.setDimensions(
      {
        width: `${Math.round(pageSize.width * zoomScale)}px`,
        height: `${Math.round(pageSize.height * zoomScale)}px`,
      },
      { cssOnly: true }
    );
  }, [design, fitToWindow, viewportSize, loadingPreview, previewData]);

  useEffect(() => {
    const handleEscape = (event) => {
      if (event.key === "Escape") {
        onClose?.();
      }
    };

    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [onClose]);

  const selectedOption =
    options.find((item) => item.id === selectedPaymentId) || null;

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    const nextSearch = searchInput.trim();
    if (nextSearch === appliedSearch && page === 1) {
      setLoadingList(true);
      setListError("");
      loadPayments({ targetSearch: nextSearch, targetPage: 1 });
      return;
    }
    setLoadingList(true);
    setListError("");
    setPage(1);
    setAppliedSearch(nextSearch);
  };

  const handleClearSearch = () => {
    setSearchInput("");
    if (appliedSearch === "" && page === 1) {
      setLoadingList(true);
      setListError("");
      loadPayments({ targetSearch: "", targetPage: 1 });
      return;
    }
    setLoadingList(true);
    setListError("");
    setPage(1);
    setAppliedSearch("");
  };

  return (
    <div
      className="prp-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="prp-modal-title"
    >
      <div className="prp-modal">
        <header className="prp-header">
          <div>
            <span className="prp-eyebrow">Preview Only · No Issuance</span>
            <h2 id="prp-modal-title">Payment Receipt Data Preview</h2>
            <p>
              Select a Verified payment receipt from your institute to inspect
              dynamic fields on an isolated canvas. Your live design and saved
              layout are never modified.
            </p>
          </div>

          <button
            type="button"
            className="prp-close"
            onClick={onClose}
            aria-label="Close payment receipt preview modal"
          >
            <FiX />
          </button>
        </header>

        <div className="prp-controls">
          <form className="prp-field-group" onSubmit={handleSearchSubmit}>
            <label htmlFor="prp-search-input">Search verified receipts</label>
            <div className="prp-search-row">
              <input
                id="prp-search-input"
                type="search"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Receipt no, student name, roll no..."
              />
              <button type="submit" className="prp-btn" disabled={loadingList}>
                <FiSearch />
                Find
              </button>
              {appliedSearch && (
                <button
                  type="button"
                  className="prp-btn"
                  onClick={handleClearSearch}
                  disabled={loadingList}
                >
                  Clear
                </button>
              )}
            </div>
          </form>

          <div className="prp-field-group">
            <label htmlFor="prp-payment-select">Verified payment record</label>
            <select
              id="prp-payment-select"
              value={selectedPaymentId}
              onChange={(event) => {
                const nextId = event.target.value;
                setSelectedPaymentId(nextId);
                if (!nextId) {
                  setPreviewData(null);
                  setPreviewError("");
                  setRenderWarnings([]);
                }
              }}
              disabled={loadingList || options.length === 0}
            >
              {options.length === 0 ? (
                <option value="">No verified payments found</option>
              ) : (
                options.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.receiptNo} — {item.studentName} ({item.rollNo}) ·{" "}
                    {item.amountFormatted} · {item.paymentDate}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="prp-toolbar-actions">
            <button
              type="button"
              className={`prp-btn ${fitToWindow ? "prp-btn-active" : ""}`}
              onClick={() => setFitToWindow((prev) => !prev)}
            >
              {fitToWindow ? "Fit to Window" : "Actual Size (100%)"}
            </button>

            <button
              type="button"
              className="prp-btn"
              onClick={() => {
                setLoadingList(true);
                setListError("");
                loadPayments({
                  targetSearch: appliedSearch,
                  targetPage: page,
                });
              }}
              disabled={loadingList}
            >
              <FiRefreshCw />
              Refresh
            </button>
          </div>
        </div>

        <div className="prp-pagination">
          <span>
            Showing page {pagination.page} of {pagination.totalPages} (
            {pagination.total} verified payment records)
          </span>

          <div className="prp-pagination-buttons">
            <button
              type="button"
              className="prp-btn"
              onClick={() => {
                setLoadingList(true);
                setListError("");
                setPage((prev) => Math.max(1, prev - 1));
              }}
              disabled={loadingList || pagination.page <= 1}
            >
              Previous
            </button>
            <button
              type="button"
              className="prp-btn"
              onClick={() => {
                setLoadingList(true);
                setListError("");
                setPage((prev) => Math.min(pagination.totalPages, prev + 1));
              }}
              disabled={loadingList || pagination.page >= pagination.totalPages}
            >
              Next
            </button>
          </div>
        </div>

        {selectedOption && (
          <div className="prp-summary-bar">
            <div className="prp-summary-pills">
              <span className="prp-summary-pill">
                <strong>Receipt:</strong>{" "}
                {previewData?.summary?.receiptNo || selectedOption.receiptNo}
              </span>
              <span className="prp-summary-pill">
                <strong>Student:</strong>{" "}
                {previewData?.summary?.studentName ||
                  selectedOption.studentName}{" "}
                ({previewData?.summary?.rollNo || selectedOption.rollNo})
              </span>
              <span className="prp-summary-pill">
                <strong>Amount:</strong>{" "}
                {previewData?.summary?.amount || selectedOption.amountFormatted}
              </span>
              <span className="prp-summary-pill">
                <strong>Date:</strong>{" "}
                {previewData?.summary?.paymentDate || selectedOption.paymentDate}
              </span>
              {(previewData?.summary?.paymentMode ||
                selectedOption.paymentMode) && (
                <span className="prp-summary-pill">
                  <strong>Mode:</strong>{" "}
                  {previewData?.summary?.paymentMode ||
                    selectedOption.paymentMode}
                </span>
              )}
              {(previewData?.summary?.courseTitle ||
                selectedOption.courseTitle) && (
                <span className="prp-summary-pill">
                  <strong>Course:</strong>{" "}
                  {previewData?.summary?.courseTitle ||
                    selectedOption.courseTitle}
                </span>
              )}
            </div>
          </div>
        )}

        <div className="prp-notice prp-notice-preview">
          Verification QR, verification code (<code>PREVIEW-ONLY</code>) and
          verification URL are preview-only placeholders. Official verification
          records are not issued during preview, and Finance receipt downloads
          remain unchanged.
        </div>

        {listError && (
          <div className="prp-notice prp-notice-error" role="alert">
            {listError}
          </div>
        )}

        {previewError && (
          <div className="prp-notice prp-notice-error" role="alert">
            {previewError}
          </div>
        )}

        {renderWarnings.length > 0 && !previewError && (
          <div className="prp-notice prp-notice-warning" role="status">
            {renderWarnings.join(" ")}
          </div>
        )}

        <div className="prp-body" ref={scrollRef}>
          {loadingList && options.length === 0 ? (
            <div className="prp-state-box">
              <h3>Loading verified payments...</h3>
              <p>Fetching verified receipt records for your active institute.</p>
            </div>
          ) : !listError && options.length === 0 ? (
            <div className="prp-state-box">
              <h3>No verified payments available</h3>
              <p>
                {appliedSearch
                  ? "No verified payments matched your search filter. Clear the search filter to browse available receipts."
                  : "Record and verify a student payment in Finance first to preview it with this Payment Receipt layout."}
              </p>
            </div>
          ) : loadingPreview ? (
            <div className="prp-state-box">
              <h3>Preparing Payment Receipt preview...</h3>
              <p>Loading payment and institute data into a detached canvas.</p>
            </div>
          ) : null}

          <div
            className="prp-canvas-stage"
            ref={hostRef}
            style={{
              display:
                !loadingPreview && !previewError && selectedPaymentId
                  ? "block"
                  : "none",
            }}
          />
        </div>
      </div>
    </div>
  );
};

const PaymentReceiptPreviewModal = ({
  open,
  onClose,
  design,
  getLayoutSnapshot,
}) => {
  if (!open) return null;

  return (
    <PaymentReceiptPreviewContent
      onClose={onClose}
      design={design}
      getLayoutSnapshot={getLayoutSnapshot}
    />
  );
};

export default PaymentReceiptPreviewModal;
