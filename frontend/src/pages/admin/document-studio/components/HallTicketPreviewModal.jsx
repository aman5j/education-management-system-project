import { useCallback, useEffect, useRef, useState } from "react";
import {
  FiAlertCircle,
  FiCheck,
  FiChevronLeft,
  FiChevronRight,
  FiFileText,
  FiInfo,
  FiMinus,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiX,
} from "react-icons/fi";
import {
  fetchHallTicketOptions,
  loadHallTicketPreviewData,
} from "../../../../document-studio/providers/hallTicketProvider";
import { renderDocumentPreviewCanvas } from "../../../../document-studio/core/documentPreviewRenderer";
import { getDocumentCanvasSize } from "../../../../document-studio/core/documentCanvas";
import "./DocumentPreviewModal.css";

const DEFAULT_PAGINATION = { page: 1, limit: 10, total: 0, totalPages: 1 };
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2;
const SEARCH_DELAY = 400;

const HallTicketPreviewContent = ({ onClose, design, getLayoutSnapshot }) => {
  const viewportRef = useRef(null);
  const hostRef = useRef(null);
  const fabricRef = useRef(null);
  const previewRequestIdRef = useRef(0);

  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState({ search: "", page: 1, reload: 0 });
  const [options, setOptions] = useState([]);
  const [pagination, setPagination] = useState(DEFAULT_PAGINATION);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState("");

  const [selectedTicketId, setSelectedTicketId] = useState("");
  const [previewData, setPreviewData] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [renderWarnings, setRenderWarnings] = useState([]);
  const [retryKey, setRetryKey] = useState(0);
  const [zoom, setZoom] = useState(null); // null = fit to screen
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });

  const disposePreviewCanvas = useCallback(() => {
    if (fabricRef.current) {
      fabricRef.current.dispose();
      fabricRef.current = null;
    }
    if (hostRef.current) hostRef.current.innerHTML = "";
  }, []);

  const requestList = useCallback((changes) => {
    setLoadingList(true);
    setListError("");
    setQuery((current) => ({
      ...current,
      ...changes,
      reload: current.reload + 1,
    }));
  }, []);

  // Search while typing.
  useEffect(() => {
    const search = searchInput.trim();
    if (search === query.search) return undefined;

    const timer = setTimeout(
      () => requestList({ search, page: 1 }),
      SEARCH_DELAY
    );
    return () => clearTimeout(timer);
  }, [searchInput, query.search, requestList]);

  // Load the record list.
  useEffect(() => {
    let cancelled = false;

    fetchHallTicketOptions({ search: query.search, page: query.page, limit: 10 })
      .then((result) => {
        if (cancelled) return;

        setOptions(result.items);
        setPagination(result.pagination);
        setSelectedTicketId((currentId) =>
          result.items.some((item) => item.id === currentId)
            ? currentId
            : result.items[0]?.id || ""
        );
      })
      .catch((error) => {
        if (cancelled) return;

        setOptions([]);
        setPagination(DEFAULT_PAGINATION);
        setSelectedTicketId("");
        setListError(
          error?.response?.data?.message ||
            error?.message ||
            "Unable to load active hall tickets."
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });

    return () => {
      cancelled = true;
    };
  }, [query]);

  // Render the selected record on a separate canvas.
  useEffect(() => {
    if (!selectedTicketId) {
      disposePreviewCanvas();
      return undefined;
    }

    const requestId = ++previewRequestIdRef.current;
    const controller = new AbortController();
    const isStale = () =>
      controller.signal.aborted || requestId !== previewRequestIdRef.current;

    const runPreview = async () => {
      setLoadingPreview(true);
      setPreviewError("");
      setRenderWarnings([]);
      setPreviewData(null);

      try {
        const loaded = await loadHallTicketPreviewData(selectedTicketId);
        if (isStale() || !hostRef.current) return;

        setPreviewData(loaded);
        const layoutSnapshot = getLayoutSnapshot?.();

        disposePreviewCanvas();
        const canvasElement = document.createElement("canvas");
        hostRef.current.appendChild(canvasElement);

        const rendered = await renderDocumentPreviewCanvas({
          canvasElement,
          design: { ...design, layout: layoutSnapshot || design?.layout },
          tokenValues: loaded.tokenValues,
          signal: controller.signal,
        });

        if (isStale()) {
          rendered.canvas?.dispose();
          return;
        }

        fabricRef.current = rendered.canvas;
        setRenderWarnings([
          ...(loaded.warnings || []),
          ...(rendered.warnings || []),
        ]);
      } catch (error) {
        if (error?.name === "AbortError" || isStale()) return;

        disposePreviewCanvas();
        setPreviewData(null);
        setPreviewError(
          error?.message || "Unable to render Hall Ticket preview."
        );
      } finally {
        if (!isStale()) setLoadingPreview(false);
      }
    };

    runPreview();

    return () => {
      controller.abort();
      disposePreviewCanvas();
    };
  }, [selectedTicketId, design, getLayoutSnapshot, disposePreviewCanvas, retryKey]);

  useEffect(() => {
    const container = viewportRef.current;
    if (!container) return undefined;

    const updateSize = () =>
      setViewportSize({
        width: container.clientWidth,
        height: container.clientHeight,
      });

    updateSize();
    if (typeof ResizeObserver === "undefined") return undefined;

    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const pageSize = getDocumentCanvasSize(design?.canvas);
  const fitScale =
    viewportSize.width > 0 && viewportSize.height > 0
      ? Math.min(
          1,
          Math.max(200, viewportSize.width - 48) / pageSize.width,
          Math.max(200, viewportSize.height - 48) / pageSize.height
        )
      : 1;
  const scale = zoom ?? fitScale;

  useEffect(() => {
    fabricRef.current?.setDimensions(
      {
        width: `${Math.round(pageSize.width * scale)}px`,
        height: `${Math.round(pageSize.height * scale)}px`,
      },
      { cssOnly: true }
    );
  }, [scale, pageSize.width, pageSize.height, loadingPreview, previewData]);

  useEffect(() => {
    const handleEscape = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [onClose]);

  const changeZoom = (step) =>
    setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale + step)));

  const selectedOption =
    options.find((item) => item.id === selectedTicketId) || null;
  const summary = previewData?.summary;
  const details = selectedOption
    ? [
        ["Ticket no", summary?.hallTicketNo || selectedOption.hallTicketNo],
        ["Student", summary?.studentName || selectedOption.studentName],
        ["Roll no", summary?.rollNo || selectedOption.rollNo],
        ["Course", summary?.courseTitle || selectedOption.courseTitle],
        ["Exam date", summary?.examDate || selectedOption.examDate],
        [
          "Time",
          summary?.startTime && summary?.endTime
            ? `${summary.startTime} – ${summary.endTime}`
            : "",
        ],
        ["Reporting", summary?.reportingTime],
        ["Status", summary?.status || selectedOption.status],
      ].filter(([, value]) => value)
    : [];

  const isRendering = Boolean(selectedTicketId) && loadingPreview;
  const showCanvas =
    Boolean(selectedTicketId) && !loadingPreview && !previewError;

  return (
    <div
      className="dpm-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dpm-modal-title"
    >
      <div className="dpm-modal">
        <header className="dpm-header">
          <span className="dpm-header-icon">
            <FiFileText />
          </span>
          <div className="dpm-header-text">
            <h2 id="dpm-modal-title">Hall Ticket Preview</h2>
            <p>Check your design with real data. Nothing is saved or issued.</p>
          </div>
          <button
            type="button"
            className="dpm-icon-btn"
            onClick={onClose}
            aria-label="Close Hall Ticket preview"
            title="Close (Esc)"
          >
            <FiX />
          </button>
        </header>

        <div className="dpm-layout">
          {/* ───── Left: all options ───── */}
          <aside className="dpm-sidebar">
            <div className="dpm-search">
              <label htmlFor="dpm-search-input">Find an active hall ticket</label>
              <div className="dpm-search-box">
                <FiSearch />
                <input
                  id="dpm-search-input"
                  type="text"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Ticket no, name or roll no"
                  autoComplete="off"
                  autoFocus
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => setSearchInput("")}
                    aria-label="Clear search"
                  >
                    <FiX />
                  </button>
                )}
              </div>
            </div>

            <div className="dpm-list-head">
              <span>
                {loadingList ? "Loading..." : `${pagination.total} records`}
              </span>
              <button
                type="button"
                className="dpm-link"
                onClick={() => requestList({})}
                disabled={loadingList}
              >
                <FiRefreshCw className={loadingList ? "dpm-spin" : ""} />
                Refresh
              </button>
            </div>

            <div className="dpm-list" aria-busy={loadingList}>
              {listError && (
                <div className="dpm-message dpm-message-error" role="alert">
                  <FiAlertCircle />
                  <span>{listError}</span>
                </div>
              )}

              {!loadingList && !listError && options.length === 0 && (
                <p className="dpm-empty">
                  {query.search
                    ? "No hall ticket matches this search."
                    : "No active hall tickets yet. Issue one in Hall Ticket Management first."}
                </p>
              )}

              {options.map((item) => {
                const active = item.id === selectedTicketId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`dpm-record ${active ? "dpm-record-active" : ""}`}
                    onClick={() => setSelectedTicketId(item.id)}
                    aria-pressed={active}
                  >
                    <span className="dpm-record-top">
                      <strong>{item.studentName}</strong>
                      {item.status && (
                        <b className="dpm-record-tag">{item.status}</b>
                      )}
                    </span>
                    <span className="dpm-record-sub">
                      {[item.hallTicketNo, item.rollNo].filter(Boolean).join(" · ")}
                    </span>
                    <span className="dpm-record-sub">
                      {[item.courseTitle, item.examDate]
                        .filter((value) => value && value !== "—")
                        .join(" · ")}
                    </span>
                    {active && <FiCheck className="dpm-record-check" />}
                  </button>
                );
              })}
            </div>

            <div className="dpm-pagination">
              <button
                type="button"
                className="dpm-btn"
                onClick={() => requestList({ page: Math.max(1, query.page - 1) })}
                disabled={loadingList || pagination.page <= 1}
              >
                <FiChevronLeft /> Prev
              </button>
              <span>
                {pagination.page} / {Math.max(1, pagination.totalPages)}
              </span>
              <button
                type="button"
                className="dpm-btn"
                onClick={() => requestList({ page: query.page + 1 })}
                disabled={loadingList || pagination.page >= pagination.totalPages}
              >
                Next <FiChevronRight />
              </button>
            </div>

            {details.length > 0 && (
              <details className="dpm-details">
                <summary>Selected hall ticket details</summary>
                <dl>
                  {details.map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            )}
          </aside>

          {/* ───── Right: preview ───── */}
          <section className="dpm-preview">
            <div className="dpm-preview-bar">
              <span className="dpm-badge">Preview only</span>
              <div className="dpm-zoom">
                <button
                  type="button"
                  className="dpm-icon-btn"
                  onClick={() => changeZoom(-0.1)}
                  disabled={!showCanvas || scale <= MIN_ZOOM}
                  title="Zoom out"
                >
                  <FiMinus />
                </button>
                <strong>{Math.round(scale * 100)}%</strong>
                <button
                  type="button"
                  className="dpm-icon-btn"
                  onClick={() => changeZoom(0.1)}
                  disabled={!showCanvas || scale >= MAX_ZOOM}
                  title="Zoom in"
                >
                  <FiPlus />
                </button>
                <button
                  type="button"
                  className={`dpm-btn ${zoom === null ? "dpm-btn-active" : ""}`}
                  onClick={() => setZoom(null)}
                >
                  Fit
                </button>
                <button
                  type="button"
                  className={`dpm-btn ${zoom === 1 ? "dpm-btn-active" : ""}`}
                  onClick={() => setZoom(1)}
                >
                  100%
                </button>
              </div>
            </div>

            {renderWarnings.length > 0 && !previewError && (
              <details className="dpm-message dpm-message-warning">
                <summary>
                  {renderWarnings.length} warning(s). Click to read.
                </summary>
                <ul>
                  {renderWarnings.map((warning, index) => (
                    <li key={`${index}-${warning}`}>{warning}</li>
                  ))}
                </ul>
              </details>
            )}

            <div className="dpm-viewport-wrap">
              <div className="dpm-viewport" ref={viewportRef}>
                <div
                  className="dpm-canvas-stage"
                  ref={hostRef}
                  style={{ display: showCanvas ? "block" : "none" }}
                />
              </div>

              {!showCanvas && (
                <div className="dpm-state">
                  {previewError ? (
                    <>
                      <FiAlertCircle className="dpm-state-icon dpm-state-icon-error" />
                      <h3>Preview could not load</h3>
                      <p role="alert">{previewError}</p>
                      <button
                        type="button"
                        className="dpm-btn"
                        onClick={() => setRetryKey((key) => key + 1)}
                      >
                        <FiRefreshCw /> Try again
                      </button>
                    </>
                  ) : isRendering || loadingList ? (
                    <>
                      <span className="dpm-spinner" />
                      <h3>Preparing preview...</h3>
                    </>
                  ) : (
                    <>
                      <FiFileText className="dpm-state-icon" />
                      <h3>No hall ticket selected</h3>
                      <p>Choose a hall ticket from the list on the left.</p>
                    </>
                  )}
                </div>
              )}
            </div>

            <p className="dpm-footnote">
              <FiInfo />
              <span>
                QR code, verification code (<code>PREVIEW-ONLY</code>) and URL are
                placeholders. Official Hall Ticket verification is not issued here.
              </span>
            </p>
          </section>
        </div>
      </div>
    </div>
  );
};

const HallTicketPreviewModal = ({ open, onClose, design, getLayoutSnapshot }) => {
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