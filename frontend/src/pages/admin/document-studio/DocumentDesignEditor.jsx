
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Canvas,
  FabricImage,
  IText,
  Rect,
} from "fabric";
import {
  FiArrowLeft,
  FiDownload,
  FiImage,
  FiPlus,
  FiRotateCw,
  FiSave,
  FiSquare,
  FiTrash2,
  FiType,
  FiRotateCcw,
  FiZoomIn,
  FiZoomOut,
} from "react-icons/fi";

import documentDesignService from "../../../services/documentDesignService";
import {
  serializeDocumentCanvas,
} from "../../../document-studio/core/documentCanvas";
import {
  createDocumentPdfBlob,
  downloadDocumentPdfBlob,
} from "../../../document-studio/core/documentPdfRenderer";
import "./DocumentDesignEditor.css";

const getErrorMessage = (error) =>
  error?.response?.data?.message ||
  error?.message ||
  "Something went wrong. Please try again.";

const unwrapResponse = (response) => response?.data || response;

const DocumentDesignEditor = () => {
  const { id } = useParams();
  const navigate = useNavigate();

  const canvasElementRef = useRef(null);
  const canvasRef = useRef(null);
  const imageInputRef = useRef(null);
  const historyRef = useRef([]);
  const historyIndexRef = useRef(-1);
  const restoringRef = useRef(false);

  const [design, setDesign] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [canvasReady, setCanvasReady] = useState(false);
  const [selectedObject, setSelectedObject] = useState(null);
  const [zoom, setZoom] = useState(0.65);
  const [dirty, setDirty] = useState(false);

  const [properties, setProperties] = useState({
    text: "",
    fontSize: 28,
    fill: "#172033",
    fontFamily: "Arial",
    fontWeight: "normal",
    textAlign: "left",
  });

  const saveHistory = useCallback(() => {
    const canvas = canvasRef.current;

    if (!canvas || restoringRef.current) return;

    const snapshot = JSON.stringify(
      canvas.toObject([
        "selectable",
        "evented",
        "lockMovementX",
        "lockMovementY",
        "lockScalingX",
        "lockScalingY",
      ])
    );

    const history = historyRef.current.slice(
      0,
      historyIndexRef.current + 1
    );

    history.push(snapshot);

    if (history.length > 40) history.shift();

    historyRef.current = history;
    historyIndexRef.current = history.length - 1;
    setDirty(true);
  }, []);

  const updateSelectedObject = useCallback(() => {
    const canvas = canvasRef.current;
    const active = canvas?.getActiveObject();

    if (!active) {
      setSelectedObject(null);
      return;
    }

    setSelectedObject(active);

    setProperties({
      text: typeof active.text === "string" ? active.text : "",
      fontSize: Number(active.fontSize) || 28,
      fill:
        typeof active.fill === "string" ? active.fill : "#172033",
      fontFamily: active.fontFamily || "Arial",
      fontWeight: active.fontWeight || "normal",
      textAlign: active.textAlign || "left",
    });
  }, []);

  // Load the design from the existing institute-scoped API.
  useEffect(() => {
    let mounted = true;

    const loadDesign = async () => {
      try {
        setLoading(true);
        setError("");

        const response = await documentDesignService.getDesign(id);
        const result = unwrapResponse(response);
        const item = result?.data || result;

        if (!item || !item.id && !item._id) {
          throw new Error("The document design could not be loaded.");
        }

        if (mounted) setDesign(item);
      } catch (requestError) {
        if (mounted) setError(getErrorMessage(requestError));
      } finally {
        if (mounted) setLoading(false);
      }
    };

    loadDesign();

    return () => {
      mounted = false;
    };
  }, [id]);

  // Initialize an interactive Fabric canvas after the design is loaded.
  useEffect(() => {
    if (loading || !design || !canvasElementRef.current) {
      return undefined;
    }

    let mounted = true;

    const canvas = new Canvas(canvasElementRef.current, {
      width: Number(design.canvas?.width) || 794,
      height: Number(design.canvas?.height) || 1123,
      backgroundColor: design.layout?.backgroundColor || "#ffffff",
      preserveObjectStacking: true,
      selection: true,
      renderOnAddRemove: true,
    });

    canvasRef.current = canvas;

    const handleSelection = () => {
      if (mounted) updateSelectedObject();
    };

    const handleModified = () => {
      if (!mounted) return;
      updateSelectedObject();
      saveHistory();
    };

    canvas.on("selection:created", handleSelection);
    canvas.on("selection:updated", handleSelection);
    canvas.on("selection:cleared", handleSelection);
    canvas.on("object:modified", handleModified);

    const restoreLayout = async () => {
      try {
        const savedFabric = design.layout?.fabric;

        if (savedFabric && Array.isArray(savedFabric.objects)) {
          restoringRef.current = true;
          await canvas.loadFromJSON(savedFabric);
          canvas.backgroundColor =
            design.layout?.backgroundColor || "#ffffff";
          canvas.renderAll();
        }

        if (!mounted) return;

        historyRef.current = [
          JSON.stringify(
            canvas.toObject([
              "selectable",
              "evented",
              "lockMovementX",
              "lockMovementY",
              "lockScalingX",
              "lockScalingY",
            ])
          ),
        ];
        historyIndexRef.current = 0;

        setDirty(false);
        setCanvasReady(true);
      } catch (restoreError) {
        if (mounted) setError(getErrorMessage(restoreError));
      } finally {
        restoringRef.current = false;
      }
    };

    restoreLayout();

    return () => {
      mounted = false;
      canvas.off("selection:created", handleSelection);
      canvas.off("selection:updated", handleSelection);
      canvas.off("selection:cleared", handleSelection);
      canvas.off("object:modified", handleModified);
      canvas.dispose();
      canvasRef.current = null;
      setCanvasReady(false);
    };
  }, [loading, design, saveHistory, updateSelectedObject]);

  useEffect(() => {
    const canvas = canvasRef.current;

    if (!canvas || !canvasReady) return;

    canvas.setZoom(zoom);
    canvas.requestRenderAll();
  }, [zoom, canvasReady]);

  const addText = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const text = new IText("Double-click to edit", {
      left: 80,
      top: 80,
      fontFamily: "Arial",
      fontSize: 28,
      fill: "#172033",
      editable: true,
      selectable: true,
    });

    canvas.add(text);
    canvas.setActiveObject(text);
    canvas.requestRenderAll();
    updateSelectedObject();
    saveHistory();
  };

  const addRectangle = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rectangle = new Rect({
      left: 90,
      top: 90,
      width: 220,
      height: 110,
      fill: "#dbeafe",
      stroke: "#3157d5",
      strokeWidth: 2,
      rx: 4,
      ry: 4,
    });

    canvas.add(rectangle);
    canvas.setActiveObject(rectangle);
    canvas.requestRenderAll();
    updateSelectedObject();
    saveHistory();
  };

  const addImage = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setError("Please select a valid image file.");
      return;
    }

    if (file.size > 8 * 1024 * 1024) {
      setError("Image size cannot exceed 8 MB.");
      return;
    }

    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(
          new Error("Unable to read the selected image.")
        );
        reader.readAsDataURL(file);
      });

      const image = await FabricImage.fromURL(dataUrl);

      const canvas = canvasRef.current;
      if (!canvas) return;

      const maxWidth = Math.min(300, canvas.getWidth() * 0.5);
      const maxHeight = Math.min(300, canvas.getHeight() * 0.5);
      const scale = Math.min(
        maxWidth / image.width,
        maxHeight / image.height,
        1
      );

      image.set({
        left: 80,
        top: 80,
        scaleX: scale,
        scaleY: scale,
      });

      canvas.add(image);
      canvas.setActiveObject(image);
      canvas.requestRenderAll();
      updateSelectedObject();
      saveHistory();
    } catch (imageError) {
      setError(getErrorMessage(imageError));
    }
  };

  const deleteSelected = () => {
    const canvas = canvasRef.current;
    const active = canvas?.getActiveObject();

    if (!canvas || !active) return;

    canvas.remove(active);
    canvas.discardActiveObject();
    canvas.requestRenderAll();
    setSelectedObject(null);
    saveHistory();
  };

  const updateProperty = (key, value) => {
    const canvas = canvasRef.current;
    const active = canvas?.getActiveObject();

    if (!canvas || !active) return;

    active.set(key, value);
    active.setCoords();
    canvas.requestRenderAll();

    updateSelectedObject();
    saveHistory();
  };

  const undo = async () => {
    const canvas = canvasRef.current;
    if (!canvas || historyIndexRef.current <= 0) return;

    historyIndexRef.current -= 1;
    const snapshot = historyRef.current[historyIndexRef.current];

    try {
      restoringRef.current = true;
      await canvas.loadFromJSON(JSON.parse(snapshot));
      canvas.requestRenderAll();
      setSelectedObject(null);
      setDirty(true);
    } catch (restoreError) {
      setError(getErrorMessage(restoreError));
    } finally {
      restoringRef.current = false;
    }
  };

  const redo = async () => {
    const canvas = canvasRef.current;

    if (
      !canvas ||
      historyIndexRef.current >= historyRef.current.length - 1
    ) {
      return;
    }

    historyIndexRef.current += 1;
    const snapshot = historyRef.current[historyIndexRef.current];

    try {
      restoringRef.current = true;
      await canvas.loadFromJSON(JSON.parse(snapshot));
      canvas.requestRenderAll();
      setSelectedObject(null);
      setDirty(true);
    } catch (restoreError) {
      setError(getErrorMessage(restoreError));
    } finally {
      restoringRef.current = false;
    }
  };

  const saveDesign = async () => {
    const canvas = canvasRef.current;

    if (!canvas || !design) return;

    try {
      setSaving(true);
      setError("");
      setSuccess("");

      const layout = serializeDocumentCanvas(canvas);

      const payload = {
        name: design.name,
        description: design.description || "",
        orientation: design.orientation,
        canvas: {
          width: canvas.getWidth(),
          height: canvas.getHeight(),
        },
        layout,
      };

      await documentDesignService.updateDesign(id, payload);

      setDirty(false);

      setSuccess("Document design saved successfully.");
    } catch (saveError) {
      setError(getErrorMessage(saveError));
    } finally {
      setSaving(false);
    }
  };

  const downloadPdf = async () => {
    const canvas = canvasRef.current;

    if (!canvas || !design) return;

    let rendered;

    try {
      setExporting(true);
      setError("");
      setSuccess("");

      const layout = serializeDocumentCanvas(canvas);

      rendered = await import(
        "../../../document-studio/core/documentCanvas"
      ).then(({ renderDocumentCanvas }) =>
        renderDocumentCanvas({
          canvasElement: document.createElement("canvas"),
          design: {
            ...design,
            canvas: {
              width: canvas.getWidth(),
              height: canvas.getHeight(),
            },
            layout,
          },
        })
      );

      const blob = await createDocumentPdfBlob({
        canvas: rendered.canvas,
        fileName: design.name,
        documentTitle: design.name,
        multiplier: 3,
      });

      downloadDocumentPdfBlob(blob, design.name);
      setSuccess("PDF downloaded successfully.");
    } catch (exportError) {
      setError(getErrorMessage(exportError));
    } finally {
      if (rendered?.canvas) rendered.canvas.dispose();
      setExporting(false);
    }
  };

  const goBack = () => {
    if (dirty) {
      const confirmed = window.confirm(
        "You have unsaved changes. Leave this editor without saving?"
      );

      if (!confirmed) return;
    }

    navigate("/admin/document-studio");
  };

  useEffect(() => {
    const handleBeforeUnload = (event) => {
      if (!dirty) return;

      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [dirty]);

  if (loading) {
    return (
      <div className="document-editor-state">
        Loading document design...
      </div>
    );
  }

  if (!design) {
    return (
      <div className="document-editor-state">
        <p>{error || "Document design not found."}</p>
        <button type="button" onClick={goBack}>
          Back to Document Studio
        </button>
      </div>
    );
  }

  return (
    <div className="document-editor-page">
      <header className="document-editor-header">
        <div className="document-editor-title">
          <button
            type="button"
            className="de-back-button"
            onClick={goBack}
            title="Back to Document Studio"
          >
            <FiArrowLeft />
          </button>

          <div>
            <h1>{design.name}</h1>
            <p>
              {design.documentType} · {design.orientation} ·{" "}
              {design.canvas?.width} × {design.canvas?.height} px
              {dirty ? " · Unsaved changes" : ""}
            </p>
          </div>
        </div>

        <div className="document-editor-header-actions">
          <button
            type="button"
            className="de-secondary-button"
            onClick={downloadPdf}
            disabled={!canvasReady || exporting}
          >
            <FiDownload />
            {exporting ? "Preparing PDF..." : "Download PDF"}
          </button>

          <button
            type="button"
            className="de-primary-button"
            onClick={saveDesign}
            disabled={!canvasReady || saving || !dirty}
          >
            <FiSave />
            {saving ? "Saving..." : "Save Design"}
          </button>
        </div>
      </header>

      {error && (
        <div className="de-alert de-alert-error" role="alert">
          {error}
          <button type="button" onClick={() => setError("")}>×</button>
        </div>
      )}

      {success && (
        <div className="de-alert de-alert-success" role="status">
          {success}
          <button type="button" onClick={() => setSuccess("")}>×</button>
        </div>
      )}

      <div className="document-editor-workspace">
        <aside className="de-tool-panel">
          <h2>Elements</h2>

          <button type="button" onClick={addText} disabled={!canvasReady}>
            <FiType /> Add Text
          </button>

          <button
            type="button"
            onClick={addRectangle}
            disabled={!canvasReady}
          >
            <FiSquare /> Add Rectangle
          </button>

          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            disabled={!canvasReady}
          >
            <FiImage /> Add Image
          </button>

          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            hidden
            onChange={addImage}
          />

          <div className="de-panel-divider" />

          <h2>History</h2>

          <button
            type="button"
            onClick={undo}
            disabled={historyIndexRef.current <= 0}
          >
            <FiRotateCcw /> Undo
          </button>

          <button
            type="button"
            onClick={redo}
            disabled={
              historyIndexRef.current >= historyRef.current.length - 1
            }
          >
            <FiRotateCw /> Redo
          </button>

          <div className="de-panel-divider" />

          <h2>Zoom</h2>

          <div className="de-zoom-controls">
            <button
              type="button"
              onClick={() => setZoom((value) => Math.max(0.2, value - 0.1))}
              aria-label="Zoom out"
            >
              <FiZoomOut />
            </button>

            <span>{Math.round(zoom * 100)}%</span>

            <button
              type="button"
              onClick={() => setZoom((value) => Math.min(1.5, value + 0.1))}
              aria-label="Zoom in"
            >
              <FiZoomIn />
            </button>
          </div>
        </aside>

        <main className="de-canvas-area">
          <div className="de-canvas-scroll">
            <div className="de-canvas-frame">
              <canvas ref={canvasElementRef} />
            </div>
          </div>
        </main>

        <aside className="de-properties-panel">
          <h2>Properties</h2>

          {!selectedObject ? (
            <p className="de-properties-empty">
              Select an element on the page to edit its properties.
            </p>
          ) : (
            <>
              {typeof selectedObject.text === "string" && (
                <label>
                  Text
                  <textarea
                    rows={3}
                    value={properties.text}
                    onChange={(event) => {
                      setProperties((current) => ({
                        ...current,
                        text: event.target.value,
                      }));
                      updateProperty("text", event.target.value);
                    }}
                  />
                </label>
              )}

              <label>
                Fill Color
                <input
                  type="color"
                  value={
                    /^#[0-9a-f]{6}$/i.test(properties.fill)
                      ? properties.fill
                      : "#172033"
                  }
                  onChange={(event) =>
                    updateProperty("fill", event.target.value)
                  }
                />
              </label>

              {typeof selectedObject.text === "string" && (
                <>
                  <label>
                    Font Family
                    <select
                      value={properties.fontFamily}
                      onChange={(event) =>
                        updateProperty("fontFamily", event.target.value)
                      }
                    >
                      <option value="Arial">Arial</option>
                      <option value="Georgia">Georgia</option>
                      <option value="Times New Roman">Times New Roman</option>
                      <option value="Verdana">Verdana</option>
                      <option value="Courier New">Courier New</option>
                    </select>
                  </label>

                  <label>
                    Font Size
                    <input
                      type="number"
                      min="8"
                      max="200"
                      value={properties.fontSize}
                      onChange={(event) =>
                        updateProperty(
                          "fontSize",
                          Math.max(8, Math.min(200, Number(event.target.value) || 8))
                        )
                      }
                    />
                  </label>

                  <label>
                    Font Weight
                    <select
                      value={properties.fontWeight}
                      onChange={(event) =>
                        updateProperty("fontWeight", event.target.value)
                      }
                    >
                      <option value="normal">Normal</option>
                      <option value="bold">Bold</option>
                    </select>
                  </label>

                  <label>
                    Text Alignment
                    <select
                      value={properties.textAlign}
                      onChange={(event) =>
                        updateProperty("textAlign", event.target.value)
                      }
                    >
                      <option value="left">Left</option>
                      <option value="center">Center</option>
                      <option value="right">Right</option>
                      <option value="justify">Justify</option>
                    </select>
                  </label>
                </>
              )}

              <button
                type="button"
                className="de-delete-button"
                onClick={deleteSelected}
              >
                <FiTrash2 /> Delete Selected Element
              </button>
            </>
          )}
        </aside>
      </div>
    </div>
  );
};

export default DocumentDesignEditor;
