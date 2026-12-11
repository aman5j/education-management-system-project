import { useCallback, useEffect, useRef, useState } from "react";
import { FiRefreshCw, FiSearch, FiX } from "react-icons/fi";
import {
  fetchHallTicketOptions,
  loadHallTicketPreviewData,
} from "../../../../document-studio/providers/hallTicketProvider";
import { renderDocumentPreviewCanvas } from "../../../../document-studio/core/documentPreviewRenderer";
import { getDocumentCanvasSize } from "../../../../document-studio/core/documentCanvas";
import "./HallTicketPreviewModal.css";

const DEFAULT_PAGINATION = {
  page: 1,
  limit: 10,
  total: 0,
  totalPages: 1,
};

const HallTicketPreviewContent = ({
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

  const [selectedTicketId, setSelectedTicketId] = useState("");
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

  const loadTicketOptions = useCallback(
    async ({ targetSearch = appliedSearch, targetPage = page } = {}) => {
      const requestId = ++listRequestIdRef.current;

      try {
        const result = await fetchHallTicketOptions({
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

        setSelectedTicketId((currentId) => {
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
          "Unable to load active hall tickets.";
        setOptions([]);
        setPagination(DEFAULT_PAGINATION);
        setSelectedTicketId("");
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

    fetchHallTicketOptions({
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

        setSelectedTicketId((currentId) => {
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
          "Unable to load active hall tickets.";
        setOptions([]);
        setPagination(DEFAULT_PAGINATION);
        setSelectedTicketId("");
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
    if (!selectedTicketId) {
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
        const loaded = await loadHallTicketPreviewData(selectedTicketId);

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
          error?.message || "Unable to render Hall Ticket preview."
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
  }, [selectedTicketId, design, getLayoutSnapshot, disposePreviewCanvas]);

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
    options.find((item) => item.id === selectedTicketId) || null;

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    const nextSearch = searchInput.trim();
    if (nextSearch === appliedSearch && page === 1) {
      setLoadingList(true);
      setListError("");
      loadTicketOptions({ targetSearch: nextSearch, targetPage: 1 });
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
      loadTicketOptions({ targetSearch: "", targetPage: 1 });
      return;
    }
    setLoadingList(true);
    setListError("");
    setPage(1);
    setAppliedSearch("");
  };

  return (
    <div
      className="htp-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="htp-modal-title"
    >
      <div className="htp-modal">
        <header className="htp-header">
          <div>
            <span className="htp-eyebrow">Preview Only · No Issuance</span>
            <h2 id="htp-modal-title">Hall Ticket Data Preview</h2>
            <p>
              Select an Active hall ticket from your institute to inspect
              student, examination schedule and institute fields on an isolated
              canvas. Your live design and saved layout are never modified.
            </p>
          </div>

          <button
            type="button"
            className="htp-close"
            onClick={onClose}
            aria-label="Close Hall Ticket preview modal"
          >
            <FiX />
          </button>
        </header>

        <div className="htp-controls">
          <form className="htp-field-group" onSubmit={handleSearchSubmit}>
            <label htmlFor="htp-search-input">Search Active hall tickets</label>
            <div className="htp-search-row">
              <input
                id="htp-search-input"
                type="search"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Ticket number, student name, roll no..."
              />
              <button type="submit" className="htp-btn" disabled={loadingList}>
                <FiSearch />
                Find
              </button>
              {appliedSearch && (
                <button
                  type="button"
                  className="htp-btn"
                  onClick={handleClearSearch}
                  disabled={loadingList}
                >
                  Clear
                </button>
              )}
            </div>
          </form>

          <div className="htp-field-group">
            <label htmlFor="htp-ticket-select">Active hall ticket record</label>
            <select
              id="htp-ticket-select"
              value={selectedTicketId}
              onChange={(event) => {
                const nextId = event.target.value;
                setSelectedTicketId(nextId);
                if (!nextId) {
                  setPreviewData(null);
                  setPreviewError("");
                  setRenderWarnings([]);
                }
              }}
              disabled={loadingList || options.length === 0}
            >
              {options.length === 0 ? (
                <option value="">No Active hall tickets found</option>
              ) : (
                options.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.hallTicketNo} — {item.studentName} ({item.rollNo})
                    {item.courseTitle ? ` · ${item.courseTitle}` : ""}
                    {item.examDate && item.examDate !== "—"
                      ? ` · ${item.examDate}`
                      : ""}
                    {item.status ? ` [${item.status}]` : ""}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="htp-toolbar-actions">
            <button
              type="button"
              className={`htp-btn ${fitToWindow ? "htp-btn-active" : ""}`}
              onClick={() => setFitToWindow((prev) => !prev)}
            >
              {fitToWindow ? "Fit to Window" : "Actual Size (100%)"}
            </button>

            <button
              type="button"
              className="htp-btn"
              onClick={() => {
                setLoadingList(true);
                setListError("");
                loadTicketOptions({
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

        <div className="htp-pagination">
          <span>
            Showing page {pagination.page} of {pagination.totalPages} (
            {pagination.total} Active hall tickets)
          </span>

          <div className="htp-pagination-buttons">
            <button
              type="button"
              className="htp-btn"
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
              className="htp-btn"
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
          <div className="htp-summary-bar">
            <div className="htp-summary-pills">
              <span className="htp-summary-pill">
                <strong>Ticket No:</strong>{" "}
                {previewData?.summary?.hallTicketNo ||
                  selectedOption.hallTicketNo}
              </span>
              <span className="htp-summary-pill">
                <strong>Student:</strong>{" "}
                {previewData?.summary?.studentName || selectedOption.studentName}
              </span>
              <span className="htp-summary-pill">
                <strong>Roll No:</strong>{" "}
                {previewData?.summary?.rollNo || selectedOption.rollNo}
              </span>
              {(previewData?.summary?.courseTitle ||
                selectedOption.courseTitle) && (
                <span className="htp-summary-pill">
                  <strong>Course:</strong>{" "}
                  {previewData?.summary?.courseTitle ||
                    selectedOption.courseTitle}
                </span>
              )}
              {(previewData?.summary?.examDate || selectedOption.examDate) && (
                <span className="htp-summary-pill">
                  <strong>Exam Date:</strong>{" "}
                  {previewData?.summary?.examDate || selectedOption.examDate}
                </span>
              )}
              {previewData?.summary?.startTime &&
                previewData?.summary?.endTime && (
                  <span className="htp-summary-pill">
                    <strong>Time:</strong> {previewData.summary.startTime} –{" "}
                    {previewData.summary.endTime}
                  </span>
                )}
              {previewData?.summary?.reportingTime && (
                <span className="htp-summary-pill">
                  <strong>Reporting:</strong>{" "}
                  {previewData.summary.reportingTime}
                </span>
              )}
              {(previewData?.summary?.status || selectedOption.status) && (
                <span className="htp-summary-pill">
                  <strong>Status:</strong>{" "}
                  {previewData?.summary?.status || selectedOption.status}
                </span>
              )}
            </div>
          </div>
        )}

        <div className="htp-notice htp-notice-preview">
          Verification QR, verification code (<code>PREVIEW-ONLY</code>) and
          verification URL are preview-only placeholders. Official verification
          records and public Hall Ticket verification are not issued in this
          phase.
        </div>

        {listError && (
          <div className="htp-notice htp-notice-error" role="alert">
            <span>{listError}</span>{" "}
            <button
              type="button"
              className="htp-inline-retry"
              onClick={() => {
                setLoadingList(true);
                setListError("");
                loadTicketOptions({
                  targetSearch: appliedSearch,
                  targetPage: page,
                });
              }}
            >
              Retry
            </button>
          </div>
        )}

        {previewError && (
          <div className="htp-notice htp-notice-error" role="alert">
            {previewError}
          </div>
        )}

        {renderWarnings.length > 0 && !previewError && (
          <div className="htp-notice htp-notice-warning" role="status">
            {renderWarnings.join(" ")}
          </div>
        )}

        <div className="htp-body" ref={scrollRef}>
          {loadingList && options.length === 0 ? (
            <div className="htp-state-box">
              <h3>Loading Active hall tickets...</h3>
              <p>Fetching hall ticket records for your active institute.</p>
            </div>
          ) : !listError && options.length === 0 ? (
            <div className="htp-state-box">
              <h3>No Active hall tickets available</h3>
              <p>
                {appliedSearch
                  ? "No Active hall tickets matched your search filter. Clear the search filter to browse available tickets."
                  : "Issue an Active hall ticket in Hall Ticket Management first to preview it with this layout."}
              </p>
            </div>
          ) : loadingPreview ? (
            <div className="htp-state-box">
              <h3>Preparing Hall Ticket preview...</h3>
              <p>
                Loading student, examination schedule and institute data into a
                detached canvas.
              </p>
            </div>
          ) : null}

          <div
            className="htp-canvas-stage"
            ref={hostRef}
            style={{
              display:
                !loadingPreview && !previewError && selectedTicketId
                  ? "block"
                  : "none",
            }}
          />
        </div>
      </div>
    </div>
  );
};

const HallTicketPreviewModal = ({
  open,
  onClose,
  design,
  getLayoutSnapshot,
}) => {
  if (!open) return null;

  return (
    <HallTicketPreviewContent
      onClose={onClose}
      design={design}
      getLayoutSnapshot={getLayoutSnapshot}
    />
  );
};

export default HallTicketPreviewModal;
