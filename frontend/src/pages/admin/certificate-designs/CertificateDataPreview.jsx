import { useCallback, useEffect, useRef, useState } from "react";
import certificateService from "../../../services/certificateService";
import certificateDesignService from "../../../services/certificateDesignService";
import api from "../../../services/api";
import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";
import {
  canvasToPngBlob,
  downloadBlob,
  explainExportError,
  renderCertificate,
  slugify,
} from "./certificateCanvasUtils.js";
import "./CertificateDataPreview.css";

const unwrap = (response) =>
  response?.data?.data ?? response?.data ?? response;

const getApiOrigin = () => {
  const base = api.defaults.baseURL || "";

  if (/^https?:\/\//i.test(base)) {
    return base.replace(/\/api\/?$/i, "").replace(/\/+$/, "");
  }

  return window.location.origin;
};

const QUALITY_OPTIONS = [
  { value: 1, label: "Standard (1×)" },
  { value: 2, label: "High (2×)" },
  { value: 3, label: "Print (3×)" },
];

/**
 * Props:
 *  - design:    the last saved design
 *  - getDesign: optional function returning the CURRENT editor layout, so the
 *               preview works before saving and always matches the canvas.
 */
export default function CertificateDataPreview({
  design,
  getDesign,
  open: controlledOpen,
  onClose,
}) {
  const hostRef = useRef(null);
  const scrollRef = useRef(null);
  const fabricRef = useRef(null);
  const fitRef = useRef(null);
  const actualSizeRef = useRef(false);

  const [open, setOpen] = useState(false);
  const [activeDesign, setActiveDesign] = useState(null);
  const [eligibleResults, setEligibleResults] = useState([]);
  const [selectedResultId, setSelectedResultId] = useState("");
  const [loadingResults, setLoadingResults] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [previewData, setPreviewData] = useState(null);
  const [warnings, setWarnings] = useState([]);
  const [renderError, setRenderError] = useState("");
  const [quality, setQuality] = useState(2);
  const [actualSize, setActualSize] = useState(false);

  const canOpen = Boolean(getDesign || design?.designConfiguration?.fabric);
  const busy = loadingResults || loadingData || rendering;

  const loadEligibleResults = useCallback(async () => {
    try {
      setLoadingResults(true);

      const response = await certificateService.getEligibleResults({
        page: 1,
        limit: 100,
      });

      const data = unwrap(response);
      const results = Array.isArray(data?.results) ? data.results : [];

      setEligibleResults(results);

      if (results.length === 0) {
        notification.warning(
          "No eligible published student results were found."
        );
      }
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setLoadingResults(false);
    }
  }, []);

  const openPreview = async () => {
    const source = typeof getDesign === "function" ? getDesign() : design;

    if (!source?.designConfiguration?.fabric) {
      notification.warning("Add something to the certificate first.");
      return;
    }

    // Freeze the layout for this preview session.
    setActiveDesign(source);
    setPreviewData(null);
    setSelectedResultId("");
    setWarnings([]);
    setRenderError("");
    setOpen(true);

    await loadEligibleResults();
  };

  const closePreview = () => {
    setOpen(false);
    setPreviewData(null);
    setSelectedResultId("");
    setWarnings([]);
    setRenderError("");
    onClose?.();
  };

  useEffect(() => {
    if (controlledOpen === true) {
      void openPreview();
    } else if (controlledOpen === false && open) {
      closePreview();
    }
    // The parent controls opening; the existing standalone button still works.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controlledOpen]);

  const loadPreview = async () => {
    if (!selectedResultId) {
      notification.warning("Please select a student result first.");
      return;
    }

    try {
      setLoadingData(true);
      setPreviewData(null);
      setRenderError("");

      const response = await certificateDesignService.getPreviewData(
        selectedResultId
      );

      const data = unwrap(response);

      if (!data?.tokenValues) {
        throw new Error(
          "The server did not return certificate preview values."
        );
      }

      setPreviewData(data);
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setLoadingData(false);
    }
  };

  // Close with the Escape key.
  useEffect(() => {
    if (!open) return undefined;

    const onKey = (event) => {
      if (event.key === "Escape") closePreview();
    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // Render the certificate. The <canvas> is created by code (not by React)
  // so Fabric and React never fight over the same DOM node.
  useEffect(() => {
    if (!open || !previewData || !activeDesign || !hostRef.current) {
      return undefined;
    }

    let cancelled = false;
    let observer = null;
    const host = hostRef.current;

    (async () => {
      setRendering(true);
      setWarnings([]);
      setRenderError("");

      try {
        const element = document.createElement("canvas");

        host.replaceChildren(element);

        const result = await renderCertificate({
          canvasElement: element,
          design: activeDesign,
          tokenValues: previewData.tokenValues,
          apiOrigin: getApiOrigin(),
          retina: true,
        });

        if (cancelled) {
          result.canvas.dispose();
          return;
        }

        fabricRef.current = result.canvas;
        setWarnings(result.warnings);

        // Only the CSS size changes; the drawing stays at the real size.
        fitRef.current = (showActual) => {
          const container = scrollRef.current;

          if (!container) return;

          const available = Math.max(240, container.clientWidth - 48);

          const scale = showActual
            ? 1
            : Math.min(1, available / result.width);

          element.style.width = `${Math.round(result.width * scale)}px`;
          element.style.height = `${Math.round(result.height * scale)}px`;
        };

        fitRef.current(actualSizeRef.current);

        observer = new ResizeObserver(() =>
          fitRef.current?.(actualSizeRef.current)
        );
        observer.observe(scrollRef.current);
      } catch (error) {
        console.error("Certificate preview failed:", error);

        if (!cancelled) {
          setRenderError(
            error?.message || "Unable to render the certificate preview."
          );
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    })();

    return () => {
      cancelled = true;
      observer?.disconnect();
      fitRef.current = null;

      if (fabricRef.current) {
        fabricRef.current.dispose();
        fabricRef.current = null;
      }

      host.replaceChildren();
    };
  }, [open, previewData, activeDesign]);

  // Switch between "fit to window" and "actual size".
  useEffect(() => {
    actualSizeRef.current = actualSize;
    fitRef.current?.(actualSize);
  }, [actualSize]);

  const downloadPng = async () => {
    const canvas = fabricRef.current;

    if (!canvas || exporting) {
      notification.warning("Load a student preview first.");
      return;
    }

    setExporting(true);

    try {
      const blob = await canvasToPngBlob(canvas, quality);

      const student =
        previewData?.values?.student?.rollNo ||
        previewData?.values?.student?.name ||
        "student";

      downloadBlob(
        blob,
        `${slugify(activeDesign?.name || design?.name)}-${slugify(
          student
        )}-preview.png`
      );

      notification.success("Certificate preview downloaded.");
    } catch (error) {
      console.error("Preview PNG export failed:", error);
      notification.error(explainExportError(error));
    } finally {
      setExporting(false);
    }
  };

  const showCanvas = Boolean(previewData) && !rendering && !renderError;

  return (
    <>
      {controlledOpen === undefined && (
        <button
          type="button"
          className="cdp-open-button"
          onClick={openPreview}
          disabled={!canOpen}
          title="Preview this design with a real student's data"
        >
          Preview with Student Data
        </button>
      )}

      {open && (
        <div
          className="cdp-overlay"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closePreview();
          }}
        >
          <section
            className="cdp-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cdp-title"
          >
            <header className="cdp-header">
              <div>
                <h2 id="cdp-title">Preview with student data</h2>
                <p>
                  Preview only. No certificate is issued and the QR code is
                  not valid. Your design is not changed.
                </p>
              </div>

              <button
                type="button"
                className="cdp-close"
                onClick={closePreview}
                aria-label="Close preview"
              >
                ×
              </button>
            </header>

            <div className="cdp-controls">
              <label htmlFor="cdp-student">Student</label>

              <select
                id="cdp-student"
                value={selectedResultId}
                onChange={(event) => setSelectedResultId(event.target.value)}
                disabled={busy}
              >
                <option value="">
                  {loadingResults
                    ? "Loading students..."
                    : eligibleResults.length
                      ? "Choose a student"
                      : "No eligible students"}
                </option>

                {eligibleResults.map((item) => (
                  <option key={item.resultId} value={item.resultId}>
                    {item.student?.name || "Student"} — Roll No.{" "}
                    {item.student?.rollNo || "—"} —{" "}
                    {item.course?.name || "Course"}
                  </option>
                ))}
              </select>

              <button
                type="button"
                className="cdp-primary"
                onClick={loadPreview}
                disabled={!selectedResultId || busy}
              >
                {loadingData || rendering ? "Loading..." : "Show preview"}
              </button>

              <button
                type="button"
                className="cdp-secondary"
                onClick={loadEligibleResults}
                disabled={busy}
              >
                Refresh list
              </button>
            </div>

            {previewData && (
              <div className="cdp-preview-meta">
                <strong>
                  {previewData.values?.student?.name || "Student"}
                </strong>

                <span>
                  Roll No. {previewData.values?.student?.rollNo || "—"}
                </span>

                <span>{previewData.values?.course?.name || "Course"}</span>

                <span className="cdp-preview-label">PREVIEW ONLY</span>

                <button
                  type="button"
                  className="cdp-link-button"
                  onClick={() => setActualSize((value) => !value)}
                  disabled={!showCanvas}
                >
                  {actualSize ? "Fit to window" : "Actual size"}
                </button>
              </div>
            )}

            {warnings.length > 0 && (
              <ul className="cdp-warnings" role="status">
                {warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            )}

            <div className="cdp-canvas-scroll" ref={scrollRef}>
              {(loadingData || rendering) && (
                <div className="cdp-loading">Preparing certificate...</div>
              )}

              {renderError && (
                <div className="cdp-empty cdp-error">
                  <div>
                    <strong>The preview could not be drawn.</strong>
                    <p>{renderError}</p>
                  </div>
                </div>
              )}

              {!previewData && !loadingData && !renderError && (
                <div className="cdp-empty">
                  Choose a student, then select "Show preview".
                </div>
              )}

              <div
                className="cdp-canvas-wrap"
                style={{ display: showCanvas ? "block" : "none" }}
              >
                <div ref={hostRef} className="cdp-canvas-host" />
              </div>
            </div>

            <footer className="cdp-footer">
              <label className="cdp-quality">
                PNG quality
                <select
                  value={quality}
                  onChange={(event) => setQuality(Number(event.target.value))}
                >
                  {QUALITY_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>

              <div>
                <button
                  type="button"
                  className="cdp-secondary"
                  onClick={closePreview}
                >
                  Close
                </button>

                <button
                  type="button"
                  className="cdp-primary"
                  onClick={downloadPng}
                  disabled={!showCanvas || exporting}
                >
                  {exporting ? "Preparing PNG..." : "Download PNG"}
                </button>
              </div>
            </footer>
          </section>
        </div>
      )}
    </>
  );
}