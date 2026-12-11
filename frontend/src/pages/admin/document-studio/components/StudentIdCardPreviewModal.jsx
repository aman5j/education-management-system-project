import { useCallback, useEffect, useRef, useState } from "react";
import { FiRefreshCw, FiSearch, FiX } from "react-icons/fi";
import {
  fetchStudentIdCardOptions,
  loadStudentIdCardPreviewData,
} from "../../../../document-studio/providers/studentIdCardProvider";
import { renderDocumentPreviewCanvas } from "../../../../document-studio/core/documentPreviewRenderer";
import { getDocumentCanvasSize } from "../../../../document-studio/core/documentCanvas";
import "./StudentIdCardPreviewModal.css";

const DEFAULT_PAGINATION = {
  page: 1,
  limit: 10,
  total: 0,
  totalPages: 1,
};

const StudentIdCardPreviewContent = ({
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

  const [selectedAdmissionId, setSelectedAdmissionId] = useState("");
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

  const loadAdmissions = useCallback(
    async ({ targetSearch = appliedSearch, targetPage = page } = {}) => {
      const requestId = ++listRequestIdRef.current;

      try {
        const result = await fetchStudentIdCardOptions({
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

        setSelectedAdmissionId((currentId) => {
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
          "Unable to load student admission records.";
        setOptions([]);
        setPagination(DEFAULT_PAGINATION);
        setSelectedAdmissionId("");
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

    fetchStudentIdCardOptions({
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

        setSelectedAdmissionId((currentId) => {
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
          "Unable to load student admission records.";
        setOptions([]);
        setPagination(DEFAULT_PAGINATION);
        setSelectedAdmissionId("");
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
    if (!selectedAdmissionId) {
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
        const loaded = await loadStudentIdCardPreviewData(selectedAdmissionId);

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
          error?.message || "Unable to render Student ID Card preview."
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
  }, [selectedAdmissionId, design, getLayoutSnapshot, disposePreviewCanvas]);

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
        2,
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
    options.find((item) => item.id === selectedAdmissionId) || null;

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    const nextSearch = searchInput.trim();
    if (nextSearch === appliedSearch && page === 1) {
      setLoadingList(true);
      setListError("");
      loadAdmissions({ targetSearch: nextSearch, targetPage: 1 });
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
      loadAdmissions({ targetSearch: "", targetPage: 1 });
      return;
    }
    setLoadingList(true);
    setListError("");
    setPage(1);
    setAppliedSearch("");
  };

  return (
    <div
      className="scp-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="scp-modal-title"
    >
      <div className="scp-modal">
        <header className="scp-header">
          <div>
            <span className="scp-eyebrow">Preview Only · No Issuance</span>
            <h2 id="scp-modal-title">Student ID Card Data Preview</h2>
            <p>
              Select an admission record from your institute to inspect Student
              ID Card fields on an isolated canvas. Your live design and saved
              layout are never modified.
            </p>
          </div>

          <button
            type="button"
            className="scp-close"
            onClick={onClose}
            aria-label="Close Student ID Card preview modal"
          >
            <FiX />
          </button>
        </header>

        <div className="scp-controls">
          <form className="scp-field-group" onSubmit={handleSearchSubmit}>
            <label htmlFor="scp-search-input">Search student admissions</label>
            <div className="scp-search-row">
              <input
                id="scp-search-input"
                type="search"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Student name, roll no, course..."
              />
              <button type="submit" className="scp-btn" disabled={loadingList}>
                <FiSearch />
                Find
              </button>
              {appliedSearch && (
                <button
                  type="button"
                  className="scp-btn"
                  onClick={handleClearSearch}
                  disabled={loadingList}
                >
                  Clear
                </button>
              )}
            </div>
          </form>

          <div className="scp-field-group">
            <label htmlFor="scp-admission-select">Student admission record</label>
            <select
              id="scp-admission-select"
              value={selectedAdmissionId}
              onChange={(event) => {
                const nextId = event.target.value;
                setSelectedAdmissionId(nextId);
                if (!nextId) {
                  setPreviewData(null);
                  setPreviewError("");
                  setRenderWarnings([]);
                }
              }}
              disabled={loadingList || options.length === 0}
            >
              {options.length === 0 ? (
                <option value="">No admission records found</option>
              ) : (
                options.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.studentName} ({item.rollNo})
                    {item.courseTitle ? ` — ${item.courseTitle}` : ""}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="scp-toolbar-actions">
            <button
              type="button"
              className={`scp-btn ${fitToWindow ? "scp-btn-active" : ""}`}
              onClick={() => setFitToWindow((prev) => !prev)}
            >
              {fitToWindow ? "Fit to Window" : "Actual Size (100%)"}
            </button>

            <button
              type="button"
              className="scp-btn"
              onClick={() => {
                setLoadingList(true);
                setListError("");
                loadAdmissions({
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

        <div className="scp-pagination">
          <span>
            Showing page {pagination.page} of {pagination.totalPages} (
            {pagination.total} total admission records)
          </span>

          <div className="scp-pagination-buttons">
            <button
              type="button"
              className="scp-btn"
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
              className="scp-btn"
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
          <div className="scp-summary-bar">
            <div className="scp-summary-pills">
              <span className="scp-summary-pill">
                <strong>Student:</strong>{" "}
                {previewData?.summary?.studentName || selectedOption.studentName}
              </span>
              <span className="scp-summary-pill">
                <strong>Roll No:</strong>{" "}
                {previewData?.summary?.rollNo || selectedOption.rollNo}
              </span>
              {(previewData?.summary?.courseTitle ||
                selectedOption.courseTitle) && (
                <span className="scp-summary-pill">
                  <strong>Course:</strong>{" "}
                  {previewData?.summary?.courseTitle ||
                    selectedOption.courseTitle}
                </span>
              )}
              {(previewData?.summary?.batchName ||
                selectedOption.batchName) && (
                <span className="scp-summary-pill">
                  <strong>Batch:</strong>{" "}
                  {previewData?.summary?.batchName || selectedOption.batchName}
                </span>
              )}
              {(previewData?.summary?.admissionStatus ||
                selectedOption.admissionStatus) && (
                <span className="scp-summary-pill">
                  <strong>Status:</strong>{" "}
                  {previewData?.summary?.admissionStatus ||
                    selectedOption.admissionStatus}
                </span>
              )}
            </div>
          </div>
        )}

        <div className="scp-notice scp-notice-preview">
          Verification QR, verification code (<code>PREVIEW-ONLY</code>) and
          verification URL are preview-only placeholders. Official verification
          records and public ID Card verification are not issued in this phase.
        </div>

        {listError && (
          <div className="scp-notice scp-notice-error" role="alert">
            {listError}
          </div>
        )}

        {previewError && (
          <div className="scp-notice scp-notice-error" role="alert">
            {previewError}
          </div>
        )}

        {renderWarnings.length > 0 && !previewError && (
          <div className="scp-notice scp-notice-warning" role="status">
            {renderWarnings.join(" ")}
          </div>
        )}

        <div className="scp-body" ref={scrollRef}>
          {loadingList && options.length === 0 ? (
            <div className="scp-state-box">
              <h3>Loading student admissions...</h3>
              <p>Fetching admission records for your active institute.</p>
            </div>
          ) : !listError && options.length === 0 ? (
            <div className="scp-state-box">
              <h3>No admission records available</h3>
              <p>
                {appliedSearch
                  ? "No student admissions matched your search filter. Clear the search filter to browse available records."
                  : "Create a student admission record in this institute first to preview it with this Student ID Card layout."}
              </p>
            </div>
          ) : loadingPreview ? (
            <div className="scp-state-box">
              <h3>Preparing Student ID Card preview...</h3>
              <p>Loading student and institute data into a detached canvas.</p>
            </div>
          ) : null}

          <div
            className="scp-canvas-stage"
            ref={hostRef}
            style={{
              display:
                !loadingPreview && !previewError && selectedAdmissionId
                  ? "block"
                  : "none",
            }}
          />
        </div>
      </div>
    </div>
  );
};

const StudentIdCardPreviewModal = ({
  open,
  onClose,
  design,
  getLayoutSnapshot,
}) => {
  if (!open) return null;

  return (
    <StudentIdCardPreviewContent
      onClose={onClose}
      design={design}
      getLayoutSnapshot={getLayoutSnapshot}
    />
  );
};

export default StudentIdCardPreviewModal;
