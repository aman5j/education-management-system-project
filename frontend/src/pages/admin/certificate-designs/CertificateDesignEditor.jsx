import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Canvas,
  StaticCanvas,
  IText,
  Rect,
  Circle,
  Line,
  FabricImage,
} from "fabric";
import DynamicCertificateFields from "./DynamicCertificateFields";
import CertificateDataPreview from "./CertificateDataPreview";
import {
  FiArrowLeft,
  FiType,
  FiSquare,
  FiCircle,
  FiMinus,
  FiImage,
  FiSave,
  FiRotateCcw,
  FiRotateCw,
  FiTrash2,
  FiDownload,
  FiAlignLeft,
  FiAlignCenter,
  FiAlignRight,
} from "react-icons/fi";
import service from "../../../services/certificateDesignService";
import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";
import "./CertificateDesignEditor.css";

const LANDSCAPE = { width: 1123, height: 794 };
const PORTRAIT = { width: 794, height: 1123 };
const MAX_IMAGE_BYTES = 1.5 * 1024 * 1024;

const unwrap = (r) => r?.data?.data ?? r?.data ?? r;

export default function CertificateDesignEditor() {
  const { id } = useParams();
  const navigate = useNavigate();

  const elementRef = useRef(null);
  const canvasRef = useRef(null);
  const historyRef = useRef([]);
  const indexRef = useRef(-1);
  const restoringRef = useRef(false);
  const timerRef = useRef(null);
  const fileRef = useRef(null);

  const [design, setDesign] = useState(null);
  const [size, setSize] = useState(LANDSCAPE);
  // !!!!!!! START CUSTOM SIZE STATE !!!!!!!
  const [customWidth, setCustomWidth] = useState(
    String(size.width)
  );
  const [customHeight, setCustomHeight] = useState(
    String(size.height)
  );
  // !!!!!!! END CUSTOM SIZE STATE !!!!!!!
  const [zoom, setZoom] = useState(0.65);
  const [selected, setSelected] = useState(null);
  const [history, setHistory] = useState({
    undo: false,
    redo: false,
  });
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const [props, setProps] = useState({
    text: "",
    fontSize: 32,
    fontFamily: "Arial",
    fill: "#172033",
    stroke: "#c7a45b",
    strokeWidth: 2,
    opacity: 1,
  });

  const updateHistory = useCallback(() => {
    setHistory({
      undo: indexRef.current > 0,
      redo: indexRef.current < historyRef.current.length - 1,
    });
  }, []);

  const saveSnapshot = useCallback(() => {
    const c = canvasRef.current;

    if (!c || restoringRef.current) return;

    const value = JSON.stringify(c.toJSON());
    const next = historyRef.current.slice(
      0,
      indexRef.current + 1
    );

    if (next[next.length - 1] === value) return;

    next.push(value);

    if (next.length > 60) {
      next.shift();
    }

    historyRef.current = next;
    indexRef.current = next.length - 1;

    updateHistory();
  }, [updateHistory]);

  const scheduleSnapshot = useCallback(() => {
    if (restoringRef.current) return;

    clearTimeout(timerRef.current);

    timerRef.current = setTimeout(() => {
      saveSnapshot();
    }, 250);
  }, [saveSnapshot]);

  const readSelection = useCallback((obj) => {
    setSelected(obj || null);

    if (obj) {
      setProps((p) => ({
        ...p,
        text: obj.text ?? "",
        fontSize: obj.fontSize ?? 32,
        fontFamily: obj.fontFamily ?? "Arial",
        fill:
          typeof obj.fill === "string"
            ? obj.fill
            : "#172033",
        stroke:
          typeof obj.stroke === "string"
            ? obj.stroke
            : "#c7a45b",
        strokeWidth: obj.strokeWidth ?? 2,
        opacity: obj.opacity ?? 1,
      }));
    }
  }, []);

  // Load certificate design
  useEffect(() => {
    let live = true;

    service
      .getById(id)
      .then((r) => {
        if (!live) return;

        const d = unwrap(r);

        setDesign(d);

        setSize(
          d.canvas ||
            (d.orientation === "portrait"
              ? PORTRAIT
              : LANDSCAPE)
        );
      })
      .catch((e) => {
        notification.error(getApiErrorMessage(e));

        navigate("/admin/certificate-designs", {
          replace: true,
        });
      })
      .finally(() => {
        if (live) setLoading(false);
      });

    return () => {
      live = false;
    };
  }, [id, navigate]);

  // Initialize Fabric canvas
  useEffect(() => {
    if (
      !design ||
      !elementRef.current ||
      canvasRef.current
    ) {
      return;
    }

    const c = new Canvas(elementRef.current, {
      width: size.width,
      height: size.height,
      backgroundColor: "#fff",
      preserveObjectStacking: true,
    });

    canvasRef.current = c;

    c.on("selection:created", (e) => {
      readSelection(
        e.selected?.[0] || c.getActiveObject()
      );
    });

    c.on("selection:updated", (e) => {
      readSelection(
        e.selected?.[0] || c.getActiveObject()
      );
    });

    c.on("selection:cleared", () => {
      setSelected(null);
    });

    [
      "object:modified",
      "object:added",
      "object:removed",
      "text:changed",
    ].forEach((eventName) => {
      c.on(eventName, scheduleSnapshot);
    });

    (async () => {
      try {
        const saved =
          design.designConfiguration?.fabric;

        if (saved) {
          restoringRef.current = true;

          await c.loadFromJSON(saved);

          c.backgroundColor =
            design.designConfiguration?.backgroundColor ||
            "#fff";

          c.requestRenderAll();

          restoringRef.current = false;
        }

        historyRef.current = [];
        indexRef.current = -1;

        saveSnapshot();
      } catch {
        restoringRef.current = false;

        notification.warning(
          "The saved canvas could not be restored. You can create a new layout."
        );

        saveSnapshot();
      }
    })();

    return () => {
      clearTimeout(timerRef.current);

      c.dispose();

      canvasRef.current = null;
    };

    // Initialize once for this design ID.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design?.id]);

  // Canvas zoom and dimensions
  useEffect(() => {
    const c = canvasRef.current;

    if (!c) return;

    c.setDimensions(size);

    c.setZoom(zoom);

    c.setDimensions(
      {
        width: Math.round(size.width * zoom),
        height: Math.round(size.height * zoom),
      },
      { cssOnly: true }
    );

    c.requestRenderAll();
  }, [size, zoom]);

  // Add object to canvas
  const add = (obj) => {
    const c = canvasRef.current;

    if (!c) return;

    c.add(obj);
    c.setActiveObject(obj);
    c.requestRenderAll();

    readSelection(obj);
    saveSnapshot();
  };

  // Add text
  const addText = () => {
    add(
      new IText("Your Text Here", {
        left: size.width / 2,
        top: size.height / 2,
        originX: "center",
        originY: "center",
        fontSize: 36,
        fill: "#172033",
        textAlign: "center",
      })
    );
  };

  // Insert a dynamic certificate field as editable Fabric text.
  const addDynamicField = (token, field) => {
    if (!token || typeof token !== "string") return;

    const c = canvasRef.current;

    if (!c) {
      notification.warning("Certificate canvas is not ready.");
      return;
    }

    const obj = new IText(token, {
      left: size.width / 2,
      top: size.height / 2,
      originX: "center",
      originY: "center",
      fontSize: 25,
      fontFamily: "Arial",
      fill: "#172033",
      textAlign: "center",
      editable: true,
    });

    obj.set("dynamicField", true);
    obj.set("dynamicFieldToken", token);
    obj.set("dynamicFieldLabel", field?.label || token);

    add(obj);
  };

  // Add rectangle
  const addRect = () => {
    add(
      new Rect({
        left: size.width / 2 - 130,
        top: size.height / 2 - 70,
        width: 260,
        height: 140,
        fill: "#dbeafe",
        stroke: "#2563eb",
        strokeWidth: 2,
      })
    );
  };

  // Add circle
  const addCircle = () => {
    add(
      new Circle({
        left: size.width / 2 - 65,
        top: size.height / 2 - 65,
        radius: 65,
        fill: "#fef3c7",
        stroke: "#c7a45b",
        strokeWidth: 2,
      })
    );
  };

  // Add line
  const addLine = () => {
    add(
      new Line(
        [
          size.width / 2 - 120,
          size.height / 2,
          size.width / 2 + 120,
          size.height / 2,
        ],
        {
          stroke: "#c7a45b",
          strokeWidth: 3,
        }
      )
    );
  };

  // Add certificate border
  const addBorder = () => {
    const c = canvasRef.current;

    if (!c) return;

    const obj = new Rect({
      left: 24,
      top: 24,
      width: size.width - 48,
      height: size.height - 48,
      fill: "transparent",
      stroke: "#c7a45b",
      strokeWidth: 5,
    });

    c.add(obj);
    c.sendObjectToBack(obj);
    c.setActiveObject(obj);
    c.requestRenderAll();

    readSelection(obj);
    saveSnapshot();
  };

  // Upload image
  const uploadImage = async (e) => {
    const file = e.target.files?.[0];

    e.target.value = "";

    if (!file) return;

    if (!file.type.startsWith("image/")) {
      return notification.warning(
        "Select an image file."
      );
    }

    if (file.size > MAX_IMAGE_BYTES) {
      return notification.warning(
        "Image must be 1.5 MB or smaller."
      );
    }

    try {
      const data = await new Promise(
        (resolve, reject) => {
          const reader = new FileReader();

          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;

          reader.readAsDataURL(file);
        }
      );

      const img = await FabricImage.fromURL(data);

      const scale = Math.min(
        (size.width * 0.45) / img.width,
        (size.height * 0.45) / img.height,
        1
      );

      img.set({
        left: size.width / 2,
        top: size.height / 2,
        scaleX: scale,
        scaleY: scale,
      });

      add(img);
    } catch {
      notification.error(
        "Unable to load the selected image."
      );
    }
  };

  // Update selected object property
  const setProperty = (key, value) => {
    const c = canvasRef.current;
    const obj = c?.getActiveObject();

    if (!obj) return;

    obj.set(key, value);
    obj.setCoords();

    c.requestRenderAll();

    readSelection(obj);
    scheduleSnapshot();
  };

  // Alignment
  const align = (where) => {
    const c = canvasRef.current;
    const obj = c?.getActiveObject();

    if (!c || !obj) return;

    if (where === "left") {
      obj.set({
        left: 0,
        originX: "left",
      });
    }

    if (where === "center") {
      obj.set({
        left: size.width / 2,
        originX: "center",
      });
    }

    if (where === "right") {
      obj.set({
        left: size.width,
        originX: "right",
      });
    }

    if (where === "middle") {
      obj.set({
        top: size.height / 2,
        originY: "center",
      });
    }

    obj.setCoords();

    c.requestRenderAll();

    saveSnapshot();
  };

  // Rotate selected object
  const rotate = (deg) => {
    const c = canvasRef.current;
    const obj = c?.getActiveObject();

    if (!obj) return;

    obj.rotate(
      ((obj.angle || 0) + deg + 360) % 360
    );

    obj.setCoords();

    c.requestRenderAll();

    saveSnapshot();
  };

  // Delete selected object
  const remove = () => {
    const c = canvasRef.current;
    const obj = c?.getActiveObject();

    if (!obj) return;

    c.remove(obj);
    c.discardActiveObject();
    c.requestRenderAll();

    setSelected(null);

    saveSnapshot();
  };

  // Restore history snapshot
  const restore = async (target) => {
    const c = canvasRef.current;
    const raw = historyRef.current[target];

    if (!c || !raw) return;

    restoringRef.current = true;

    await c.loadFromJSON(JSON.parse(raw));

    c.requestRenderAll();

    indexRef.current = target;

    setSelected(null);

    updateHistory();

    restoringRef.current = false;
  };

  const undo = () => {
    if (indexRef.current > 0) {
      restore(indexRef.current - 1);
    }
  };

  const redo = () => {
    if (
      indexRef.current <
      historyRef.current.length - 1
    ) {
      restore(indexRef.current + 1);
    }
  };

  // !!!!!!! START CANVAS SIZE & PRESET HELPERS !!!!!!!
  const applyCanvasSize = (next) => {
    const width = Number(next.width);
    const height = Number(next.height);

    if (
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      width < 100 ||
      height < 100 ||
      width > 5000 ||
      height > 5000
    ) {
      notification.warning(
        "Width and height must be between 100 and 5000 pixels."
      );
      return;
    }

    const c = canvasRef.current;

    if (c) {
      const sx = width / size.width;
      const sy = height / size.height;

      c.getObjects().forEach((object) => {
        object.set({
          left: (object.left || 0) * sx,
          top: (object.top || 0) * sy,
          scaleX: (object.scaleX || 1) * sx,
          scaleY: (object.scaleY || 1) * sy,
        });

        object.setCoords();
      });

      c.requestRenderAll();
    }

    const nextSize = { width, height };

    setSize(nextSize);
    setCustomWidth(String(width));
    setCustomHeight(String(height));

    saveSnapshot();
  };

  const changeOrientation = (orientation) => {
    const next =
      orientation === "portrait"
        ? { width: size.height, height: size.width }
        : { width: size.height, height: size.width };

    applyCanvasSize(next);
  };

  const applyPreset = (value) => {
    const presets = {
      a4_landscape: { width: 1123, height: 794 },
      a4_portrait: { width: 794, height: 1123 },
      a5_landscape: { width: 794, height: 559 },
      a5_portrait: { width: 559, height: 794 },
      letter_landscape: { width: 1056, height: 816 },
      letter_portrait: { width: 816, height: 1056 },
      legal_landscape: { width: 1344, height: 816 },
      legal_portrait: { width: 816, height: 1344 },
    };

    if (presets[value]) {
      applyCanvasSize(presets[value]);
    }
  };

  const applyCustomSize = () => {
    applyCanvasSize({
      width: Number(customWidth),
      height: Number(customHeight),
    });
  };
  // !!!!!!! END CANVAS SIZE & PRESET HELPERS !!!!!!!

  // Save design
  const save = async () => {
    const c = canvasRef.current;

    if (!c) {
      notification.warning("Certificate canvas is not ready.");
      return;
    }

    setBusy(true);

    try {
      
      const fabricJSON = c.toJSON();

      // The editor zoom is only a screen setting. It must never
      // be stored as part of the actual certificate document.
      fabricJSON.viewportTransform = [1, 0, 0, 1, 0, 0];

      const config = {
        editor: "fabric",
        schemaVersion: 1,
        backgroundColor: c.backgroundColor || "#fff",
        fabric: fabricJSON,
      };

      if (
        new Blob([JSON.stringify(config)]).size >
        8 * 1024 * 1024
      ) {
        notification.warning(
          "Design exceeds 8 MB. Reduce image sizes before saving."
        );
        return;
      }

      const response = await service.update(id, {
        canvas: size,
        orientation:
          size.width > size.height
            ? "landscape"
            : "portrait",
        designConfiguration: config,
      });

      // IMPORTANT:
      // Update local React state with the saved backend design.
      // The preview component receives this updated design.
      const updatedDesign = unwrap(response);

      if (
        updatedDesign?.designConfiguration?.fabric
      ) {
        setDesign(updatedDesign);
      } else {
        // Fallback: fetch the saved design again.
        const refreshed = await service.getById(id);
        const refreshedDesign = unwrap(refreshed);

        if (
          !refreshedDesign?.designConfiguration?.fabric
        ) {
          throw new Error(
            "The design was saved, but its Fabric layout could not be reloaded."
          );
        }

        setDesign(refreshedDesign);
      }

      notification.success(
        "Certificate design saved successfully. You can now preview actual student data."
      );
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  // Download PNG preview
  // Export the certificate at its real document dimensions.
  // Never export directly from the zoomed editor canvas.
  const download = async () => {
    const c = canvasRef.current;

    if (!c) {
      notification.warning("Certificate canvas is not ready.");
      return;
    }

    let exportCanvas = null;

    try {
      const width = Number(size.width);
      const height = Number(size.height);

      const fabricJSON = c.toJSON();

      // Remove editor-only zoom and pan.
      fabricJSON.viewportTransform = [1, 0, 0, 1, 0, 0];

      exportCanvas = new StaticCanvas(
        document.createElement("canvas"),
        {
          width,
          height,
          backgroundColor: c.backgroundColor || "#fff",
          renderOnAddRemove: false,
          enableRetinaScaling: false,
        }
      );

      await exportCanvas.loadFromJSON(fabricJSON);

      // Explicitly reset the export viewport.
      exportCanvas.setViewportTransform([
        1, 0, 0, 1, 0, 0,
      ]);

      exportCanvas.setDimensions({ width, height });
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
      }-preview.png`;

      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (error) {
      console.error("Certificate PNG export failed:", error);

      notification.error(
        "Unable to export the certificate. Please check the design and its images."
      );
    } finally {
      if (exportCanvas) {
        await exportCanvas.dispose();
      }
    }
  };

  if (loading) {
    return (
      <div className="cde-loading">
        Loading editor...
      </div>
    );
  }

  if (!design) return null;

  return (
    <main className="cde-page">
      <header className="cde-header">
        <button
          className="cde-back"
          onClick={() =>
            navigate("/admin/certificate-designs")
          }
        >
          <FiArrowLeft />
          Back to designs
        </button>

        <div className="cde-title-row">
          <div>
            <small>CERTIFICATE DESIGN EDITOR</small>
            <h1>{design.name}</h1>
            <p>
              Drag objects, resize them and edit their
              properties.
            </p>
          </div>

          <div className="cde-actions">
            <CertificateDataPreview design={design} />

            <button onClick={download}>
              <FiDownload />
              PNG Preview
            </button>

            <button
              className="cde-primary"
              onClick={save}
              disabled={busy}
            >
              <FiSave />
              {busy ? "Saving..." : "Save Design"}
            </button>
          </div>
        </div>
      </header>

      <section className="cde-layout">
        {/* Elements panel */}
        <aside className="cde-panel">
          <h3>Elements</h3>

          <button onClick={addText}>
            <FiType /> Text
          </button>

          <button onClick={addRect}>
            <FiSquare /> Rectangle
          </button>

          <button onClick={addCircle}>
            <FiCircle /> Circle
          </button>

          <button onClick={addLine}>
            <FiMinus /> Line
          </button>

          <button onClick={addBorder}>
            Border
          </button>

          <button
            onClick={() => fileRef.current?.click()}
          >
            <FiImage /> Upload image
          </button>

          <input
            ref={fileRef}
            hidden
            type="file"
            accept="image/*"
            onChange={uploadImage}
          />

          <DynamicCertificateFields
            onInsert={addDynamicField}
            disabled={busy}
          />

          <hr />

          <h3>Canvas</h3>

          {/* !!!!!!! START PAPER SIZE & CUSTOM DIMENSIONS CONTROLS !!!!!!! */}
          <label>
            Paper size

            <select
              value=""
              onChange={(event) => applyPreset(event.target.value)}
            >
              <option value="" disabled>
                Choose a paper size
              </option>

              <optgroup label="A4">
                <option value="a4_landscape">A4 Landscape</option>
                <option value="a4_portrait">A4 Portrait</option>
              </optgroup>

              <optgroup label="A5">
                <option value="a5_landscape">A5 Landscape</option>
                <option value="a5_portrait">A5 Portrait</option>
              </optgroup>

              <optgroup label="US Letter">
                <option value="letter_landscape">Letter Landscape</option>
                <option value="letter_portrait">Letter Portrait</option>
              </optgroup>

              <optgroup label="US Legal">
                <option value="legal_landscape">Legal Landscape</option>
                <option value="legal_portrait">Legal Portrait</option>
              </optgroup>
            </select>
          </label>

          <div className="cde-custom-size">
            <strong>Custom dimensions</strong>

            <label>
              Width (px)
              <input
                type="number"
                min="100"
                max="5000"
                value={customWidth}
                onChange={(event) =>
                  setCustomWidth(event.target.value)
                }
              />
            </label>

            <label>
              Height (px)
              <input
                type="number"
                min="100"
                max="5000"
                value={customHeight}
                onChange={(event) =>
                  setCustomHeight(event.target.value)
                }
              />
            </label>

            <button
              type="button"
              onClick={applyCustomSize}
            >
              Apply custom size
            </button>
          </div>

          <p className="cde-tip">
            Current size: {size.width} × {size.height} px
          </p>
          {/* !!!!!!! END PAPER SIZE & CUSTOM DIMENSIONS CONTROLS !!!!!!! */}

          <label>
            Zoom: {Math.round(zoom * 100)}%

            <input
              type="range"
              min=".3"
              max="1"
              step=".05"
              value={zoom}
              onChange={(e) =>
                setZoom(Number(e.target.value))
              }
            />
          </label>

          <hr />

          <h3>History</h3>

          <div className="cde-row">
            <button
              disabled={!history.undo}
              onClick={undo}
            >
              <FiRotateCcw /> Undo
            </button>

            <button
              disabled={!history.redo}
              onClick={redo}
            >
              <FiRotateCw /> Redo
            </button>
          </div>

          <p className="cde-tip">
            Select an object. Drag to move, corner
            handles to resize, and the top handle to
            rotate.
          </p>
        </aside>

        {/* Canvas panel */}
        <section className="cde-canvas-panel">
          <div className="cde-toolbar">
            <span>
              {size.width} × {size.height} px
            </span>

            <button
              disabled={!selected}
              onClick={() => align("left")}
            >
              <FiAlignLeft /> Left
            </button>

            <button
              disabled={!selected}
              onClick={() => align("center")}
            >
              <FiAlignCenter /> Center
            </button>

            <button
              disabled={!selected}
              onClick={() => align("right")}
            >
              <FiAlignRight /> Right
            </button>

            <button
              disabled={!selected}
              onClick={() => align("middle")}
            >
              Middle
            </button>
          </div>

          <div className="cde-scroll">
            <div className="cde-stage">
              <canvas ref={elementRef} />
            </div>
          </div>
        </section>

        {/* Properties panel */}
        <aside className="cde-panel cde-props">
          <h3>Properties</h3>

          {!selected ? (
            <p className="cde-tip">
              Select an element on the canvas to edit
              it.
            </p>
          ) : (
            <>
              {typeof selected.text === "string" && (
                <>
                  <label>
                    Text

                    <textarea
                      rows="3"
                      value={props.text}
                      onChange={(e) =>
                        setProperty("text", e.target.value)
                      }
                    />
                  </label>

                  <label>
                    Font family

                    <select
                      value={props.fontFamily}
                      onChange={(e) =>
                        setProperty(
                          "fontFamily",
                          e.target.value
                        )
                      }
                    >
                      {[
                        "Arial",
                        "Georgia",
                        "Times New Roman",
                        "Verdana",
                        "Tahoma",
                        "Courier New",
                      ].map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Font size

                    <input
                      type="number"
                      min="8"
                      max="180"
                      value={props.fontSize}
                      onChange={(e) =>
                        setProperty(
                          "fontSize",
                          Math.max(
                            8,
                            Math.min(
                              180,
                              Number(e.target.value)
                            )
                          )
                        )
                      }
                    />
                  </label>

                  <button
                    onClick={() =>
                      setProperty(
                        "fontWeight",
                        selected.fontWeight === "bold"
                          ? "normal"
                          : "bold"
                      )
                    }
                  >
                    Bold
                  </button>
                </>
              )}

              <label>
                Fill / text color

                <input
                  type="color"
                  value={
                    /^#[0-9a-f]{6}$/i.test(props.fill)
                      ? props.fill
                      : "#172033"
                  }
                  onChange={(e) =>
                    setProperty("fill", e.target.value)
                  }
                />
              </label>

              <label>
                Opacity

                <input
                  type="range"
                  min=".1"
                  max="1"
                  step=".05"
                  value={props.opacity}
                  onChange={(e) =>
                    setProperty(
                      "opacity",
                      Number(e.target.value)
                    )
                  }
                />
              </label>

              <label>
                Border color

                <input
                  type="color"
                  value={
                    /^#[0-9a-f]{6}$/i.test(props.stroke)
                      ? props.stroke
                      : "#c7a45b"
                  }
                  onChange={(e) =>
                    setProperty("stroke", e.target.value)
                  }
                />
              </label>

              <label>
                Border width

                <input
                  type="number"
                  min="0"
                  max="30"
                  value={props.strokeWidth}
                  onChange={(e) =>
                    setProperty(
                      "strokeWidth",
                      Math.max(
                        0,
                        Math.min(
                          30,
                          Number(e.target.value)
                        )
                      )
                    )
                  }
                />
              </label>

              <div className="cde-row">
                <button onClick={() => rotate(-90)}>
                  <FiRotateCcw /> -90°
                </button>

                <button onClick={() => rotate(90)}>
                  <FiRotateCw /> +90°
                </button>
              </div>

              <button
                className="cde-danger"
                onClick={remove}
              >
                <FiTrash2 /> Delete selected
              </button>
            </>
          )}
        </aside>
      </section>
    </main>
  );
}