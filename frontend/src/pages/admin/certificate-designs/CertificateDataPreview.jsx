
import { useEffect, useRef, useState } from "react";
import { FabricImage, StaticCanvas } from "fabric";
import certificateService from "../../../services/certificateService";
import certificateDesignService from "../../../services/certificateDesignService";
import api from "../../../services/api";
import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";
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

const getAssetUrl = (value) => {
  if (!value || typeof value !== "string") return "";

  const path = value.trim();

  if (/^https?:\/\//i.test(path)) return path;

  if (path.startsWith("data:")) return path;

  const origin = getApiOrigin();

  return `${origin}${path.startsWith("/") ? "" : "/"}${path}`;
};

const formatPreviewDate = (value) => {
  if (!value) return "";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return String(value);

  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(date);
};

const resolveTokenValue = (tokenValues, token) => {
  const value = tokenValues?.[token];

  if (value === undefined || value === null) return "";

  if (token === "{{certificate.issueDate}}") {
    return formatPreviewDate(value);
  }

  if (typeof value === "number") return String(value);

  return String(value);
};

const isImageToken = (token) =>
  [
    "{{institute.logo}}",
    "{{institute.controllerSignature}}",
    "{{institute.ownerSignature}}",
    "{{student.photo}}",
    "{{student.signature}}",
  ].includes(token);

const getImageDimensions = (object, token) => {
  const defaults = {
    "{{institute.logo}}": { width: 150, height: 90 },
    "{{institute.controllerSignature}}": {
      width: 160,
      height: 65,
    },
    "{{institute.ownerSignature}}": {
      width: 160,
      height: 65,
    },
    "{{student.photo}}": { width: 110, height: 130 },
    "{{student.signature}}": { width: 150, height: 65 },
  };

  return {
    width: Math.max(
      Number(object.width) || 0,
      defaults[token]?.width || 120
    ),
    height: Math.max(
      Number(object.height) || 0,
      defaults[token]?.height || 70
    ),
  };
};

const renderDynamicDesign = async ({
  canvasElement,
  design,
  tokenValues,
  previewData,
}) => {
  const width = Number(
    design?.canvas?.width || 1123
  );

  const height = Number(
    design?.canvas?.height || 794
  );

  const canvas = new StaticCanvas(canvasElement, {
    width,
    height,
    backgroundColor:
      design?.designConfiguration?.backgroundColor || "#ffffff",
    renderOnAddRemove: false,
  });

  try {
    const savedFabric = design?.designConfiguration?.fabric;

    if (!savedFabric) {
      throw new Error(
        "This design does not contain a saved Fabric layout."
      );
    }

    const normalizedFabric = JSON.parse(
      JSON.stringify(savedFabric)
    );

    // Older saved designs may contain the editor's zoom.
    // Always render the actual page using its original coordinates.
    normalizedFabric.viewportTransform = [
      1, 0, 0, 1, 0, 0,
    ];

    await canvas.loadFromJSON(normalizedFabric);

    canvas.setViewportTransform([
      1, 0, 0, 1, 0, 0,
    ]);

    canvas.setDimensions({ width, height });

    const objects = [...canvas.getObjects()];

    for (const object of objects) {
      if (typeof object.text !== "string") continue;

      const originalText = object.text.trim();

      const matchedToken = originalText.match(
        /^\{\{[a-zA-Z0-9_.]+\}\}$/
      )?.[0];

      if (matchedToken && isImageToken(matchedToken)) {
        const imagePath = resolveTokenValue(
          tokenValues,
          matchedToken
        );

        if (!imagePath) {
          canvas.remove(object);
          continue;
        }

        const imageUrl = getAssetUrl(imagePath);

        try {
          const image = await FabricImage.fromURL(
            imageUrl,
            { crossOrigin: "anonymous" }
          );

          const dimensions = getImageDimensions(
            object,
            matchedToken
          );

          const scale = Math.min(
            dimensions.width / image.width,
            dimensions.height / image.height
          );

          image.set({
            left: object.left,
            top: object.top,
            originX: object.originX,
            originY: object.originY,
            scaleX: scale,
            scaleY: scale,
            angle: object.angle || 0,
            opacity: object.opacity ?? 1,
          });

          canvas.remove(object);
          canvas.add(image);
        } catch {
          object.set({
            text: "Image unavailable",
            fill: "#b91c1c",
          });
        }

        continue;
      }

      const replacedText = object.text.replace(
        /\{\{[a-zA-Z0-9_.]+\}\}/g,
        (token) => resolveTokenValue(tokenValues, token)
      );

      object.set("text", replacedText);
    }

    canvas.requestRenderAll();

    return {
      canvas,
      width,
      height,
      previewData,
    };
  } catch (error) {
    canvas.dispose();
    throw error;
  }
};

export default function CertificateDataPreview({
  design,
}) {
  const canvasElementRef = useRef(null);
  const previewCanvasRef = useRef(null);
  const canvasScrollRef = useRef(null);

  const [open, setOpen] = useState(false);
  const [eligibleResults, setEligibleResults] = useState([]);
  const [selectedResultId, setSelectedResultId] = useState("");
  const [loadingResults, setLoadingResults] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewData, setPreviewData] = useState(null);

  const hasSavedLayout = Boolean(
    design?.designConfiguration?.fabric
  );

  const loadEligibleResults = async () => {
    try {
      setLoadingResults(true);

      const response =
        await certificateService.getEligibleResults({
          page: 1,
          limit: 100,
        });

      const data = unwrap(response);

      const results = Array.isArray(data?.results)
        ? data.results
        : [];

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
  };

  const openPreview = async () => {
    setOpen(true);
    setPreviewData(null);
    setSelectedResultId("");

    await loadEligibleResults();
  };

  const loadPreview = async () => {
    if (!selectedResultId) {
      notification.warning(
        "Please select a student result first."
      );
      return;
    }

    try {
      setLoadingPreview(true);
      setPreviewData(null);

      const response =
        await certificateDesignService.getPreviewData(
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
      setLoadingPreview(false);
    }
  };

  useEffect(() => {
    let active = true;
    let renderedCanvas = null;

    const render = async () => {
      if (
        !open ||
        !previewData ||
        !canvasElementRef.current ||
        !design
      ) {
        return;
      }

      try {
        setLoadingPreview(true);

        if (previewCanvasRef.current) {
          previewCanvasRef.current.dispose();
          previewCanvasRef.current = null;
        }

        const result = await renderDynamicDesign({
          canvasElement: canvasElementRef.current,
          design,
          tokenValues: previewData.tokenValues,
          previewData,
        });

        if (!active) {
          result.canvas.dispose();
          return;
        }



        renderedCanvas = result.canvas;
        previewCanvasRef.current = result.canvas;

        // Keep the original document dimensions, but scale its
        // displayed width to fit the preview window.
        const fitPreview = () => {
          const container = canvasScrollRef.current;
          const currentCanvas = previewCanvasRef.current;

          if (!container || !currentCanvas) return;

          const availableWidth = Math.max(
            240,
            container.clientWidth - 48
          );

          const scale = Math.min(
            1,
            availableWidth / result.width
          );

          currentCanvas.setZoom(scale);

          currentCanvas.setDimensions(
            {
              width: Math.round(result.width * scale),
              height: Math.round(result.height * scale),
            },
            { cssOnly: true }
          );

          currentCanvas.requestRenderAll();
        };

        fitPreview();

        const resizeObserver = new ResizeObserver(fitPreview);
        resizeObserver.observe(canvasScrollRef.current);

        renderedCanvas.__previewResizeObserver = resizeObserver;
      } catch (error) {
        notification.error(
          error?.message ||
            "Unable to render the dynamic certificate preview."
        );
      } finally {
        if (active) setLoadingPreview(false);
      }
    };

    render();

    return () => {
      active = false;

      if (renderedCanvas) {
        renderedCanvas.__previewResizeObserver?.disconnect();
        renderedCanvas.dispose();

        if (previewCanvasRef.current === renderedCanvas) {
          previewCanvasRef.current = null;
        }
      }
    };
  }, [open, previewData, design]);

  const closePreview = () => {
    setOpen(false);
    setPreviewData(null);
    setSelectedResultId("");

    if (previewCanvasRef.current) {
      previewCanvasRef.current.dispose();
      previewCanvasRef.current = null;
    }
  };

  const downloadPng = async () => {
    if (!previewData?.tokenValues || !design) {
      notification.warning("Render the preview first.");
      return;
    }

    let exportCanvas = null;

    try {
      const exportElement = document.createElement("canvas");

      const result = await renderDynamicDesign({
        canvasElement: exportElement,
        design,
        tokenValues: previewData.tokenValues,
        previewData,
      });

      exportCanvas = result.canvas;

      // Export at the original document dimensions,
      // not the modal's display dimensions.
      exportCanvas.setViewportTransform([
        1, 0, 0, 1, 0, 0,
      ]);

      exportCanvas.setDimensions({
        width: result.width,
        height: result.height,
      });

      exportCanvas.requestRenderAll();

      const dataUrl = exportCanvas.toDataURL({
        format: "png",
        multiplier: 1,
        enableRetinaScaling: false,
      });

      const link = document.createElement("a");

      link.href = dataUrl;
      link.download = `${
        (design?.name || "certificate").replace(
          /[^a-z0-9-_]/gi,
          "_"
        )
      }-actual-data-preview.png`;

      document.body.appendChild(link);
      link.click();
      link.remove();

      notification.success(
        "Full-size certificate preview downloaded."
      );
    } catch (error) {
      console.error("Actual certificate PNG export failed:", error);

      notification.error(
        "Unable to download the full-size preview. Check the certificate images and try again."
      );
    } finally {
      if (exportCanvas) {
        await exportCanvas.dispose();
      }
    }
  };

  return (
    <>
      <button
        type="button"
        className="cdp-open-button"
        onClick={openPreview}
        disabled={!hasSavedLayout}
        title={
          hasSavedLayout
            ? "Preview this design with actual student data"
            : "Save your certificate layout before previewing"
        }
      >
        {hasSavedLayout
          ? "Preview with Student Data"
          : "Save Design to Enable Preview"}
      </button>

      {open && (
        <div
          className="cdp-overlay"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closePreview();
            }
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
                <span className="cdp-eyebrow">
                  DYNAMIC CERTIFICATE PREVIEW
                </span>

                <h2 id="cdp-title">
                  Preview with actual student data
                </h2>

                <p>
                  This is a preview only. It does not issue a
                  certificate or create a valid verification QR.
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
              <label htmlFor="cdp-student">
                Select eligible student
              </label>

              <select
                id="cdp-student"
                value={selectedResultId}
                onChange={(event) =>
                  setSelectedResultId(event.target.value)
                }
                disabled={loadingResults || loadingPreview}
              >
                <option value="">
                  {loadingResults
                    ? "Loading eligible students..."
                    : "Choose a student"}
                </option>

                {eligibleResults.map((item) => (
                  <option
                    key={item.resultId}
                    value={item.resultId}
                  >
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
                disabled={
                  !selectedResultId ||
                  loadingResults ||
                  loadingPreview
                }
              >
                {loadingPreview
                  ? "Loading..."
                  : "Load Actual Preview"}
              </button>

              <button
                type="button"
                className="cdp-secondary"
                onClick={loadEligibleResults}
                disabled={loadingResults || loadingPreview}
              >
                Refresh Students
              </button>
            </div>

            {previewData && (
              <div className="cdp-preview-meta">
                <strong>
                  {previewData.values?.student?.name || "Student"}
                </strong>

                <span>
                  Roll No.{" "}
                  {previewData.values?.student?.rollNo || "—"}
                </span>

                <span>
                  {previewData.values?.course?.name || "Course"}
                </span>

                <span className="cdp-preview-label">
                  PREVIEW ONLY
                </span>
              </div>
            )}

            <div
              className="cdp-canvas-scroll"
              ref={canvasScrollRef}
            >
              {loadingPreview && (
                <div className="cdp-loading">
                  Rendering certificate preview...
                </div>
              )}

              {!previewData && !loadingPreview && (
                <div className="cdp-empty">
                  Select an eligible student and click
                  "Load Actual Preview".
                </div>
              )}

              <div
                className="cdp-canvas-wrap"
                style={{
                  display:
                    previewData && !loadingPreview
                      ? "block"
                      : "none",
                }}
              >
                <canvas ref={canvasElementRef} />
              </div>
            </div>

            <footer className="cdp-footer">
              <span>
                The saved design is not modified by this preview.
              </span>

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
                  disabled={!previewData || loadingPreview}
                >
                  Download Preview PNG
                </button>
              </div>
            </footer>
          </section>
        </div>
      )}
    </>
  );
}
