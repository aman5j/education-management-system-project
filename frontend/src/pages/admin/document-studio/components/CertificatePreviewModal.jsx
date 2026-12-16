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
  fetchCertificateOptions,
  loadCertificatePreviewData,
} from "../../../../document-studio/providers/certificatePreviewProvider";
import { renderDocumentPreviewCanvas } from "../../../../document-studio/core/documentPreviewRenderer";
import { getDocumentCanvasSize } from "../../../../document-studio/core/documentCanvas";
import { adaptCertificateToEditorDesign } from "../../../../document-studio/core/certificateDesignAdapter";
import "./DocumentPreviewModal.css";

const DEFAULT_PAGINATION = { page: 1, limit: 10, total: 0, totalPages: 1 };
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2;
const SEARCH_DELAY = 400;

const buildUniversalCertificateDesign = (design, layoutSnapshot) => {
  const baseDesign =
    design?.layout !== undefined
      ? design
      : design?.designConfiguration
        ? adaptCertificateToEditorDesign(design)
        : design;

  const canvas = {
    ...(baseDesign?.canvas || {}),
    ...(layoutSnapshot?.canvas || {}),
  };

  const fabric = layoutSnapshot?.fabric ?? baseDesign?.layout?.fabric ?? null;
  const backgroundColor =
    layoutSnapshot?.backgroundColor ||
    baseDesign?.layout?.backgroundColor ||
    "#ffffff";

  return {
    ...baseDesign,
    canvas,
    layout: {
      fabric: fabric || { objects: [] },
      backgroundColor,
    },
  };
};

const CertificatePreviewContent = ({ onClose, design, getLayoutSnapshot }) => {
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

  const [selectedResultId, setSelectedResultId] = useState("");
  const [previewData, setPreviewData] = useState(null);
  const [renderedSize, setRenderedSize] = useState(null);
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

  // Load the eligible student result list.
  useEffect(() => {
    let cancelled = false;

    fetchCertificateOptions({ search: query.search, page: query.page, limit: 10 })
      .then((result) => {
        if (cancelled) return;

        setOptions(result.items);
        setPagination(result.pagination);
        setSelectedResultId((currentId) =>
          result.items.some((item) => item.id === currentId)
            ? currentId
            : result.items[0]?.id || ""
        );
      })
      .catch((error) => {
        if (cancelled) return;

        setOptions([]);
        setPagination(DEFAULT_PAGINATION);
        setSelectedResultId("");
        setListError(
          error?.response?.data?.message ||
            error?.message ||
            "Unable to load eligible student results."
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });

    return () => {
      cancelled = true;
    };
  }, [query]);

  // Render the selected student result on a separate canvas.
  useEffect(() => {
    if (!selectedResultId) {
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
        const loaded = await loadCertificatePreviewData(selectedResultId);
        if (isStale() || !hostRef.current) return;

        setPreviewData(loaded);
        const layoutSnapshot = getLayoutSnapshot?.();
        const universalDesign = buildUniversalCertificateDesign(
          design,
          layoutSnapshot
        );

        disposePreviewCanvas();
        const canvasElement = document.createElement("canvas");
        hostRef.current.appendChild(canvasElement);

        const rendered = await renderDocumentPreviewCanvas({
          canvasElement,
          design: universalDesign,
          tokenValues: loaded.tokenValues,
          verificationMode: "preview",
          signal: controller.signal,
        });

        if (isStale()) {
          rendered.canvas?.dispose();
          return;
        }

        fabricRef.current = rendered.canvas;
        setRenderedSize(rendered.size || universalDesign.canvas);
        setRenderWarnings([
          ...(loaded.warnings || []),
          ...(rendered.warnings || []),
        ]);
      } catch (error) {
        if (error?.name === "AbortError" || isStale()) return;

        disposePreviewCanvas();
        setPreviewData(null);
        setRenderedSize(null);
        setPreviewError(
          error?.response?.data?.message ||
            error?.message ||
            "Unable to render Certificate preview."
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
  }, [selectedResultId, design, getLayoutSnapshot, disposePreviewCanvas, retryKey]);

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

  const pageSize = getDocumentCanvasSize(
    (selectedResultId && renderedSize) || design?.canvas
  );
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
    options.find((item) => item.id === selectedResultId) || null;
  const summary = previewData?.summary;
  const details = selectedOption
    ? [
        ["Student", summary?.studentName || selectedOption.studentName],
        ["Roll no", summary?.rollNo || selectedOption.rollNo],
        ["Course", summary?.courseTitle || selectedOption.courseTitle],
        ["Marks", summary?.marksDisplay],
        ["Percentage", summary?.percentage || selectedOption.percentage],
        ["Grade", summary?.grade || selectedOption.grade],
        ["Status", summary?.passStatus || selectedOption.passStatus],
        ["Certificate no", summary?.certificateNumber],
        ["Issue date", summary?.issueDate],
      ].filter(([, value]) => value)
    : [];

  const isRendering = Boolean(selectedResultId) && loadingPreview;
  const showCanvas =
    Boolean(selectedResultId) && !loadingPreview && !previewError;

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
            <h2 id="dpm-modal-title">Certificate Preview</h2>
            <p>Check your design with real data. Nothing is saved or issued.</p>
          </div>
          <button
            type="button"
            className="dpm-icon-btn"
            onClick={onClose}
            aria-label="Close Certificate preview"
            title="Close (Esc)"
          >
            <FiX />
          </button>
        </header>

        <div className="dpm-layout">
          {/* ───── Left: all options ───── */}
          <aside className="dpm-sidebar">
            <div className="dpm-search">
              <label htmlFor="dpm-search-input">Find an eligible student</label>
              <div className="dpm-search-box">
                <FiSearch />
                <input
                  id="dpm-search-input"
                  type="text"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Name, roll no, email or course"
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
                    ? "No student result matches this search."
                    : "No eligible published student results yet."}
                </p>
              )}

              {options.map((item) => {
                const active = item.id === selectedResultId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`dpm-record ${active ? "dpm-record-active" : ""}`}
                    onClick={() => setSelectedResultId(item.id)}
                    aria-pressed={active}
                  >
                    <span className="dpm-record-top">
                      <strong>{item.studentName}</strong>
                      {item.passStatus && (
                        <b className="dpm-record-tag">{item.passStatus}</b>
                      )}
                    </span>
                    <span className="dpm-record-sub">
                      {[item.rollNo, item.courseTitle].filter(Boolean).join(" · ")}
                    </span>
                    {(item.grade || item.percentage) && (
                      <span className="dpm-record-sub">
                        {[
                          item.grade ? `Grade ${item.grade}` : "",
                          item.percentage,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    )}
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
                <summary>Selected student details</summary>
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
                      <h3>No student selected</h3>
                      <p>Choose an eligible student result from the list on the left.</p>
                    </>
                  )}
                </div>
              )}
            </div>

            <p className="dpm-footnote">
              <FiInfo />
              <span>
                QR code, verification code (<code>PREVIEW-ONLY</code>) and URL are
                placeholders. No official certificate or verification record is
                created during preview.
              </span>
            </p>
          </section>
        </div>
      </div>
    </div>
  );
};

const CertificatePreviewModal = ({
  open,
  onClose,
  design,
  getLayoutSnapshot,
}) => {
  if (!open) return null;

  return (
    <CertificatePreviewContent
      onClose={onClose}
      design={design}
      getLayoutSnapshot={getLayoutSnapshot}
    />
  );
};

export default CertificatePreviewModal;
