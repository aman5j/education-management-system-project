import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Canvas,
  Circle,
  FabricImage,
  Line,
  Rect,
  Textbox,
} from "fabric";
import {
  FiAlignCenter,
  FiAlignLeft,
  FiAlignRight,
  FiAlertTriangle,
  FiArrowLeft,
  FiBold,
  FiChevronsDown,
  FiChevronsUp,
  FiCircle,
  FiCopy,
  FiDownload,
  FiImage,
  FiItalic,
  FiLock,
  FiMaximize,
  FiMinus,
  FiGrid,
  FiRotateCcw,
  FiRotateCw,
  FiSave,
  FiSquare,
  FiTrash2,
  FiType,
  FiUnderline,
  FiUnlock,
  FiUpload,
  FiZoomIn,
  FiZoomOut,
} from "react-icons/fi";
import DynamicCertificateFields from "./DynamicCertificateFields";
import CertificateDataPreview from "./CertificateDataPreview";
import service from "../../../services/certificateDesignService";
import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";
import {
  CUSTOM_PROPS,
  IMAGE_TOKEN_SIZES,
  ImagePlaceholder,
  LANDSCAPE,
  PORTRAIT,
  canvasToPngBlob,
  collectFontFamilies,
  downloadBlob,
  ensureFontsLoaded,
  explainExportError,
  getFitFactor,
  getObjectBox,
  hasToken,
  isImageToken,
  normalizeFabricJSON,
  renderCertificate,
  scaleObjects,
  serializeCanvas,
  slugify,
} from "./certificateCanvasUtils.js";
import "./CertificateDesignEditor.css";

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_DESIGN_BYTES = 8 * 1024 * 1024;
// Each step stores the whole design, so keep this modest when images are big.
const MAX_HISTORY = 30;

const unwrap = (r) => r?.data?.data ?? r?.data ?? r;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const PRESETS = [
  { key: "a4_landscape", label: "A4 Landscape", width: 1123, height: 794 },
  { key: "a4_portrait", label: "A4 Portrait", width: 794, height: 1123 },
  { key: "a5_landscape", label: "A5 Landscape", width: 794, height: 559 },
  { key: "a5_portrait", label: "A5 Portrait", width: 559, height: 794 },
  { key: "letter_landscape", label: "Letter Landscape", width: 1056, height: 816 },
  { key: "letter_portrait", label: "Letter Portrait", width: 816, height: 1056 },
  { key: "legal_landscape", label: "Legal Landscape", width: 1344, height: 816 },
  { key: "legal_portrait", label: "Legal Portrait", width: 816, height: 1344 },
];

const FONT_FAMILIES = [
  "Arial",
  "Georgia",
  "Times New Roman",
  "Palatino Linotype",
  "Garamond",
  "Verdana",
  "Tahoma",
  "Trebuchet MS",
  "Courier New",
  "Impact",
  "Brush Script MT",
];

const DEFAULT_PROPS = {
  text: "",
  fontSize: 32,
  fontFamily: "Arial",
  fontWeight: "normal",
  fontStyle: "normal",
  underline: false,
  textAlign: "center",
  charSpacing: 0,
  lineHeight: 1.16,
  fill: "#172033",
  stroke: "#c7a45b",
  strokeWidth: 0,
  opacity: 1,
  rx: 0,
  x: 0,
  y: 0,
  w: 0,
  h: 0,
  locked: false,
};

const toHex = (value, fallback) =>
  typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)
    ? value
    : fallback;

export default function CertificateDesignEditor() {
  const { id } = useParams();
  const navigate = useNavigate();

  const elementRef = useRef(null);
  const scrollRef = useRef(null);
  const canvasRef = useRef(null);
  const historyRef = useRef([]);
  const indexRef = useRef(-1);
  const restoringRef = useRef(false);
  const timerRef = useRef(null);
  const fileRef = useRef(null);
  const backgroundFileRef = useRef(null);
  const actionsRef = useRef({});
  const sizeRef = useRef(LANDSCAPE);

  const [design, setDesign] = useState(null);
  const [loading, setLoading] = useState(true);
  const [size, setSize] = useState(LANDSCAPE);
  const [customWidth, setCustomWidth] = useState(String(LANDSCAPE.width));
  const [customHeight, setCustomHeight] = useState(String(LANDSCAPE.height));
  const [scaleOnResize, setScaleOnResize] = useState(true);
  const [pageColor, setPageColor] = useState("#ffffff");
  const [zoom, setZoom] = useState(0.5);
  const [selected, setSelected] = useState(null);
  const [props, setProps] = useState(DEFAULT_PROPS);
  const [history, setHistory] = useState({ undo: false, redo: false });
  const [tab, setTab] = useState("add");
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [canvasReady, setCanvasReady] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [overflow, setOverflow] = useState(null);

  sizeRef.current = size;

  /* ---------------------------------------------------------------- */
  /* History                                                           */
  /* ---------------------------------------------------------------- */

  const updateHistory = useCallback(() => {
    setHistory({
      undo: indexRef.current > 0,
      redo: indexRef.current < historyRef.current.length - 1,
    });
  }, []);

  const saveSnapshot = useCallback(() => {
    const c = canvasRef.current;

    if (!c || restoringRef.current) return;

    const value = JSON.stringify(serializeCanvas(c));
    const next = historyRef.current.slice(0, indexRef.current + 1);

    if (next[next.length - 1] === value) return;

    const isFirst = next.length === 0;

    next.push(value);

    if (next.length > MAX_HISTORY) next.shift();

    historyRef.current = next;
    indexRef.current = next.length - 1;

    updateHistory();

    if (!isFirst) setDirty(true);
  }, [updateHistory]);

  const scheduleSnapshot = useCallback(() => {
    if (restoringRef.current) return;

    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(saveSnapshot, 250);
  }, [saveSnapshot]);

  /* ---------------------------------------------------------------- */
  /* Selection                                                         */
  /* ---------------------------------------------------------------- */

  const readSelection = useCallback((obj) => {
    setSelected(obj || null);

    if (!obj) return;

    const box = getObjectBox(obj);

    setProps({
      text: obj.text ?? "",
      fontSize: obj.fontSize ?? 32,
      fontFamily: obj.fontFamily ?? "Arial",
      fontWeight: obj.fontWeight ?? "normal",
      fontStyle: obj.fontStyle ?? "normal",
      underline: Boolean(obj.underline),
      textAlign: obj.textAlign ?? "center",
      charSpacing: obj.charSpacing ?? 0,
      lineHeight: obj.lineHeight ?? 1.16,
      fill: typeof obj.fill === "string" ? obj.fill : "#172033",
      stroke: typeof obj.stroke === "string" ? obj.stroke : "#c7a45b",
      strokeWidth: obj.strokeWidth ?? 0,
      opacity: obj.opacity ?? 1,
      rx: obj.rx ?? 0,
      x: Math.round(box.minX),
      y: Math.round(box.minY),
      w: Math.round(obj.getScaledWidth()),
      h: Math.round(obj.getScaledHeight()),
      locked: Boolean(obj.lockMovementX),
    });
  }, []);

  /* ---------------------------------------------------------------- */
  /* Load design                                                       */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    // AbortController makes React's double-run harmless.
    const controller = new AbortController();

    setLoading(true);
    setLoadError("");

    service
      .getById(id, { signal: controller.signal })
      .then((r) => {
        const d = unwrap(r);

        if (!d?.id) {
          throw new Error("The server returned an invalid certificate design.");
        }

        const nextSize =
          d.canvas?.width > 0 && d.canvas?.height > 0
            ? { width: Number(d.canvas.width), height: Number(d.canvas.height) }
            : d.orientation === "portrait"
              ? PORTRAIT
              : LANDSCAPE;

        setDesign(d);
        setSize(nextSize);
        setCustomWidth(String(nextSize.width));
        setCustomHeight(String(nextSize.height));
        setLoading(false);
      })
      .catch((e) => {
        if (controller.signal.aborted || e?.code === "ERR_CANCELED") return;

        console.error("Certificate design failed to load:", {
          status: e?.response?.status,
          code: e?.code,
          message: e?.message,
        });

        setLoadError(
          e?.code === "ECONNABORTED"
            ? "Loading the design took too long. The design may be large or the server may be slow."
            : getApiErrorMessage(e)
        );
        setLoading(false);
      });

    return () => controller.abort();
  }, [id, loadAttempt]);

  /* ---------------------------------------------------------------- */
  /* Create the Fabric canvas                                          */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    if (loading || !design || !elementRef.current || canvasRef.current) {
      return undefined;
    }

    let cancelled = false;

    const c = new Canvas(elementRef.current, {
      width: sizeRef.current.width,
      height: sizeRef.current.height,
      backgroundColor: "#ffffff",
      preserveObjectStacking: true,
    });

    canvasRef.current = c;

    const onSelect = () => readSelection(c.getActiveObject());

    c.on("selection:created", onSelect);
    c.on("selection:updated", onSelect);
    c.on("selection:cleared", () => setSelected(null));
    c.on("object:modified", onSelect);

    [
      "object:modified",
      "object:added",
      "object:removed",
      "text:changed",
      "text:editing:exited",
    ].forEach((eventName) => c.on(eventName, scheduleSnapshot));

    (async () => {
      restoringRef.current = true;

      try {
        const saved = design.designConfiguration?.fabric;

        if (saved) {
          // Zoom is never part of a design: drop any zoom saved by old versions.
          const json = normalizeFabricJSON(saved);

          await ensureFontsLoaded(collectFontFamilies(json));

          if (cancelled) return;

          await c.loadFromJSON(json);

          if (cancelled) return;

          c.backgroundColor =
            design.designConfiguration?.backgroundColor || "#ffffff";

          c.getObjects().forEach((object) => object.setCoords());

          setOverflow(getFitFactor(c.getObjects(), sizeRef.current));
        }
      } catch (error) {
        console.error("Could not restore the saved canvas:", error);

        notification.warning(
          "The saved layout could not be restored. You can start a new layout."
        );
      } finally {
        restoringRef.current = false;
      }

      if (cancelled) return;

      setPageColor(toHex(c.backgroundColor, "#ffffff"));

      historyRef.current = [];
      indexRef.current = -1;
      saveSnapshot();

      setCanvasReady(true);
    })();

    return () => {
      cancelled = true;

      clearTimeout(timerRef.current);

      c.dispose();

      canvasRef.current = null;

      setCanvasReady(false);
    };
    // Initialise once per design.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design?.id, loading]);

  /* ---------------------------------------------------------------- */
  /* Zoom                                                              */
  /* ---------------------------------------------------------------- */

  // Zoom only changes how big the canvas is on screen. The drawing area and
  // the zoom are changed together, so what you see is what is exported.
  useEffect(() => {
    const c = canvasRef.current;

    if (!c || !canvasReady) return;

    c.setDimensions({
      width: Math.round(size.width * zoom),
      height: Math.round(size.height * zoom),
    });

    c.setViewportTransform([zoom, 0, 0, zoom, 0, 0]);

    c.getObjects().forEach((object) => object.setCoords());

    c.requestRenderAll();
  }, [size, zoom, canvasReady]);

  const fitToScreen = useCallback((target = sizeRef.current) => {
    const el = scrollRef.current;

    if (!el) return;

    const next = Math.min(
      (el.clientWidth - 48) / target.width,
      (el.clientHeight - 48) / target.height
    );

    setZoom(clamp(Math.floor(next * 100) / 100, 0.1, 2));
  }, []);

  useEffect(() => {
    if (canvasReady) fitToScreen();
  }, [canvasReady, fitToScreen]);

  useEffect(() => {
    setCustomWidth(String(size.width));
    setCustomHeight(String(size.height));
  }, [size]);

  /* ---------------------------------------------------------------- */
  /* Adding things                                                     */
  /* ---------------------------------------------------------------- */

  const add = (obj) => {
    const c = canvasRef.current;

    if (!c) return;

    c.add(obj);
    c.setActiveObject(obj);
    c.requestRenderAll();

    readSelection(obj);
    saveSnapshot();
  };

  const center = () => ({
    left: size.width / 2,
    top: size.height / 2,
    originX: "center",
    originY: "center",
  });

  const addText = () => {
    add(
      new Textbox("Your text here", {
        ...center(),
        width: 420,
        fontSize: 36,
        fontFamily: "Arial",
        fill: "#172033",
        textAlign: "center",
      })
    );
  };

  const addDynamicField = (token, field) => {
    if (!token || typeof token !== "string") return;

    if (!canvasRef.current) {
      notification.warning("The certificate canvas is not ready yet.");
      return;
    }

    if (isImageToken(token)) {
      const box = IMAGE_TOKEN_SIZES[token];

      add(
        new ImagePlaceholder({
          ...center(),
          width: box.width,
          height: box.height,
          fill: "rgba(37, 99, 235, 0.08)",
          stroke: "#2563eb",
          strokeWidth: 2,
          strokeDashArray: [8, 6],
          strokeUniform: true,
          dynamicFieldToken: token,
          dynamicFieldLabel: field?.label || token,
          dynamicFieldKind: "image",
        })
      );

      return;
    }

    add(
      new Textbox(token, {
        ...center(),
        width: 460,
        fontSize: 28,
        fontFamily: "Arial",
        fill: "#172033",
        textAlign: "center",
        dynamicFieldToken: token,
        dynamicFieldLabel: field?.label || token,
        dynamicFieldKind: "text",
      })
    );
  };

  const addRect = () =>
    add(
      new Rect({
        ...center(),
        width: 260,
        height: 140,
        fill: "#dbeafe",
        stroke: "#2563eb",
        strokeWidth: 2,
        strokeUniform: true,
      })
    );

  const addCircle = () =>
    add(
      new Circle({
        ...center(),
        radius: 65,
        fill: "#fef3c7",
        stroke: "#c7a45b",
        strokeWidth: 2,
        strokeUniform: true,
      })
    );

  const addLine = () =>
    add(
      new Line(
        [
          size.width / 2 - 120,
          size.height / 2,
          size.width / 2 + 120,
          size.height / 2,
        ],
        { stroke: "#c7a45b", strokeWidth: 3, strokeUniform: true }
      )
    );

  const addBorder = () => {
    const c = canvasRef.current;

    if (!c) return;

    const obj = new Rect({
      left: 24,
      top: 24,
      width: size.width - 48 - 5,
      height: size.height - 48 - 5,
      fill: "transparent",
      stroke: "#c7a45b",
      strokeWidth: 5,
      strokeUniform: true,
    });

    c.add(obj);
    c.sendObjectToBack(obj);
    c.setActiveObject(obj);
    c.requestRenderAll();

    readSelection(obj);
    saveSnapshot();
  };

  const loadImageFile = async (file) => {
    if (!file) return null;

    if (!file.type.startsWith("image/")) {
      notification.warning("Select an image file.");
      return null;
    }

    if (file.size > MAX_IMAGE_BYTES) {
      notification.warning("Image must be 2 MB or smaller.");
      return null;
    }

    try {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      return await FabricImage.fromURL(data);
    } catch {
      notification.error("Unable to load the selected image.");
      return null;
    }
  };

  const uploadImage = async (event) => {
    const file = event.target.files?.[0];

    event.target.value = "";

    const img = await loadImageFile(file);

    if (!img) return;

    const scale = Math.min(
      (size.width * 0.45) / img.width,
      (size.height * 0.45) / img.height,
      1
    );

    img.set({ ...center(), scaleX: scale, scaleY: scale });

    add(img);
  };

  const uploadBackground = async (event) => {
    const file = event.target.files?.[0];

    event.target.value = "";

    const img = await loadImageFile(file);
    const c = canvasRef.current;

    if (!img || !c) return;

    // Cover the whole page.
    const scale = Math.max(size.width / img.width, size.height / img.height);

    img.set({
      left: size.width / 2,
      top: size.height / 2,
      originX: "center",
      originY: "center",
      scaleX: scale,
      scaleY: scale,
    });

    c.add(img);
    c.sendObjectToBack(img);
    c.setActiveObject(img);
    c.requestRenderAll();

    readSelection(img);
    saveSnapshot();
  };

  /* ---------------------------------------------------------------- */
  /* Editing the selection                                             */
  /* ---------------------------------------------------------------- */

  const setProperty = (key, value) => {
    const c = canvasRef.current;
    const objects = c?.getActiveObjects() || [];

    if (!objects.length) return;

    objects.forEach((object) => {
      object.set(key, value);
      object.setCoords();
    });

    c.requestRenderAll();

    readSelection(c.getActiveObject());
    scheduleSnapshot();
  };

  const setBox = (field, rawValue) => {
    const c = canvasRef.current;
    const obj = c?.getActiveObject();
    const value = Number(rawValue);

    if (!obj || !Number.isFinite(value)) return;

    const box = getObjectBox(obj);

    if (field === "x") obj.set({ left: (obj.left || 0) + (value - box.minX) });

    if (field === "y") obj.set({ top: (obj.top || 0) + (value - box.minY) });

    if (field === "w" && value > 0) {
      if (obj instanceof Textbox) obj.set({ width: value });
      else if (obj.width) obj.set({ scaleX: value / obj.width });
    }

    if (field === "h" && value > 0 && obj.height) {
      obj.set({ scaleY: value / obj.height });
    }

    obj.setCoords();
    c.requestRenderAll();

    readSelection(obj);
    scheduleSnapshot();
  };

  const align = (where) => {
    const c = canvasRef.current;
    const obj = c?.getActiveObject();

    if (!c || !obj) return;

    const box = getObjectBox(obj);
    let dx = 0;
    let dy = 0;

    if (where === "left") dx = -box.minX;
    if (where === "center") dx = size.width / 2 - (box.minX + box.maxX) / 2;
    if (where === "right") dx = size.width - box.maxX;
    if (where === "top") dy = -box.minY;
    if (where === "middle") dy = size.height / 2 - (box.minY + box.maxY) / 2;
    if (where === "bottom") dy = size.height - box.maxY;

    obj.set({ left: (obj.left || 0) + dx, top: (obj.top || 0) + dy });
    obj.setCoords();

    c.requestRenderAll();

    readSelection(obj);
    saveSnapshot();
  };

  const nudge = (dx, dy) => {
    const c = canvasRef.current;
    const obj = c?.getActiveObject();

    if (!obj || obj.lockMovementX) return;

    obj.set({ left: (obj.left || 0) + dx, top: (obj.top || 0) + dy });
    obj.setCoords();

    c.requestRenderAll();

    readSelection(obj);
    scheduleSnapshot();
  };

  const rotate = (deg) => {
    const c = canvasRef.current;
    const obj = c?.getActiveObject();

    if (!obj) return;

    obj.rotate((((obj.angle || 0) + deg) % 360 + 360) % 360);
    obj.setCoords();

    c.requestRenderAll();

    readSelection(obj);
    saveSnapshot();
  };

  const layer = (where) => {
    const c = canvasRef.current;
    const obj = c?.getActiveObject();

    if (!c || !obj) return;

    if (where === "front") c.bringObjectToFront(obj);
    if (where === "forward") c.bringObjectForward(obj);
    if (where === "backward") c.sendObjectBackwards(obj);
    if (where === "back") c.sendObjectToBack(obj);

    c.requestRenderAll();
    saveSnapshot();
  };

  const toggleLock = () => {
    const c = canvasRef.current;
    const objects = c?.getActiveObjects() || [];

    if (!objects.length) return;

    const lock = !objects[0].lockMovementX;

    objects.forEach((object) =>
      object.set({
        lockMovementX: lock,
        lockMovementY: lock,
        lockRotation: lock,
        lockScalingX: lock,
        lockScalingY: lock,
        hasControls: !lock,
      })
    );

    c.requestRenderAll();

    readSelection(c.getActiveObject());
    saveSnapshot();
  };

  const duplicate = async () => {
    const c = canvasRef.current;
    const obj = c?.getActiveObject();

    if (!c || !obj || typeof obj.getObjects === "function") return;

    try {
      const clone = await obj.clone(CUSTOM_PROPS);

      clone.set({
        left: (obj.left || 0) + 24,
        top: (obj.top || 0) + 24,
      });

      add(clone);
    } catch {
      notification.error("Unable to duplicate this element.");
    }
  };

  const remove = () => {
    const c = canvasRef.current;
    const objects = c?.getActiveObjects() || [];

    if (!c || !objects.length) return;

    c.discardActiveObject();
    objects.forEach((object) => c.remove(object));
    c.requestRenderAll();

    setSelected(null);
    saveSnapshot();
  };

  /* ---------------------------------------------------------------- */
  /* Undo / redo                                                       */
  /* ---------------------------------------------------------------- */

  const restore = async (target) => {
    const c = canvasRef.current;
    const raw = historyRef.current[target];

    if (!c || !raw) return;

    restoringRef.current = true;

    try {
      c.discardActiveObject();

      await c.loadFromJSON(JSON.parse(raw));

      c.getObjects().forEach((object) => object.setCoords());
      c.requestRenderAll();

      indexRef.current = target;

      setSelected(null);
      setPageColor(toHex(c.backgroundColor, "#ffffff"));
      updateHistory();
      setDirty(true);
    } catch {
      notification.error("Unable to restore that step.");
    } finally {
      restoringRef.current = false;
    }
  };

  const undo = () => {
    if (indexRef.current > 0) restore(indexRef.current - 1);
  };

  const redo = () => {
    if (indexRef.current < historyRef.current.length - 1) {
      restore(indexRef.current + 1);
    }
  };

  /* ---------------------------------------------------------------- */
  /* Page size                                                         */
  /* ---------------------------------------------------------------- */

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
        "Width and height must be whole numbers between 100 and 5000."
      );
      return;
    }

    const c = canvasRef.current;

    if (c && scaleOnResize) {
      c.discardActiveObject();

      // Keep proportions: fit the old page inside the new one and center it.
      const factor = Math.min(width / size.width, height / size.height);
      const offsetX = (width - size.width * factor) / 2;
      const offsetY = (height - size.height * factor) / 2;

      scaleObjects(c.getObjects(), factor, offsetX, offsetY);
    }

    setSize({ width, height });
    fitToScreen({ width, height });

    setTimeout(saveSnapshot, 0);
  };

  const applyCustomSize = () =>
    applyCanvasSize({
      width: Number(customWidth),
      height: Number(customHeight),
    });

  const rotatePage = () =>
    applyCanvasSize({ width: size.height, height: size.width });

  const changePageColor = (value) => {
    const c = canvasRef.current;

    setPageColor(value);

    if (!c) return;

    c.backgroundColor = value;
    c.requestRenderAll();

    scheduleSnapshot();
  };

  const fitDesignToPage = () => {
    const c = canvasRef.current;

    if (!c) return;

    c.discardActiveObject();

    const info = getFitFactor(c.getObjects(), size);

    if (!info) {
      setOverflow(null);
      notification.success("Everything already fits inside the page.");
      return;
    }

    scaleObjects(c.getObjects(), info.factor);

    c.requestRenderAll();

    setOverflow(null);
    saveSnapshot();

    notification.success(
      "Design scaled to fit the page. Select Save design to keep this fix."
    );
  };

  /* ---------------------------------------------------------------- */
  /* Save, preview, download                                           */
  /* ---------------------------------------------------------------- */

  const getLiveDesign = () => {
    const c = canvasRef.current;

    if (!c) return design;

    return {
      ...design,
      canvas: size,
      orientation: size.width > size.height ? "landscape" : "portrait",
      designConfiguration: {
        ...(design?.designConfiguration || {}),
        editor: "fabric",
        schemaVersion: 1,
        backgroundColor: c.backgroundColor || "#ffffff",
        fabric: serializeCanvas(c),
      },
    };
  };

  const save = async () => {
    const c = canvasRef.current;

    if (!c) {
      notification.warning("The certificate canvas is not ready yet.");
      return;
    }

    if (busy) return;

    setBusy(true);

    try {
      const live = getLiveDesign();

      if (
        new Blob([JSON.stringify(live.designConfiguration)]).size >
        MAX_DESIGN_BYTES
      ) {
        notification.warning(
          "The design is larger than 8 MB. Use smaller images and try again."
        );
        return;
      }

      const response = await service.update(id, {
        canvas: size,
        orientation: live.orientation,
        designConfiguration: live.designConfiguration,
      });

      const updated = unwrap(response);

      if (updated?.designConfiguration?.fabric) {
        setDesign(updated);
      } else {
        const refreshed = unwrap(await service.getById(id));

        if (!refreshed?.designConfiguration?.fabric) {
          throw new Error(
            "The design was saved, but its layout could not be reloaded."
          );
        }

        setDesign(refreshed);
      }

      setDirty(false);

      notification.success("Certificate design saved.");
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const download = async () => {
    if (exporting || !canvasRef.current) return;

    setExporting(true);

    let rendered = null;

    try {
      // Re-draw at the real page size, with no editor zoom involved.
      rendered = await renderCertificate({
        canvasElement: document.createElement("canvas"),
        design: getLiveDesign(),
        retina: false,
      });

      const blob = await canvasToPngBlob(rendered.canvas, 2);

      downloadBlob(blob, `${slugify(design?.name)}-design.png`);

      notification.success("PNG downloaded.");
    } catch (error) {
      console.error("Certificate PNG export failed:", error);
      notification.error(explainExportError(error));
    } finally {
      rendered?.canvas.dispose();
      setExporting(false);
    }
  };

  const goBack = () => {
    if (
      dirty &&
      !window.confirm("You have unsaved changes. Leave without saving?")
    ) {
      return;
    }

    navigate("/admin/certificate-designs");
  };

  /* ---------------------------------------------------------------- */
  /* Keyboard shortcuts and unsaved-changes warning                    */
  /* ---------------------------------------------------------------- */

  actionsRef.current = { save, undo, redo, remove, duplicate, nudge };

  useEffect(() => {
    const onKey = (event) => {
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      const actions = actionsRef.current;

      if (mod && key === "s") {
        event.preventDefault();
        actions.save();
        return;
      }

      const target = event.target;
      const tag = target?.tagName;

      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }

      const c = canvasRef.current;
      const active = c?.getActiveObject();

      if (!c || active?.isEditing) return;

      if (mod && key === "z" && !event.shiftKey) {
        event.preventDefault();
        actions.undo();
        return;
      }

      if (mod && (key === "y" || (key === "z" && event.shiftKey))) {
        event.preventDefault();
        actions.redo();
        return;
      }

      if (mod && key === "d") {
        event.preventDefault();
        actions.duplicate();
        return;
      }

      if (!active) return;

      if (key === "delete" || key === "backspace") {
        event.preventDefault();
        actions.remove();
        return;
      }

      const step = event.shiftKey ? 10 : 1;
      const moves = {
        arrowleft: [-step, 0],
        arrowright: [step, 0],
        arrowup: [0, -step],
        arrowdown: [0, step],
      };

      if (moves[key]) {
        event.preventDefault();
        actions.nudge(...moves[key]);
      }
    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!dirty) return undefined;

    const onBeforeUnload = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", onBeforeUnload);

    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  /* ---------------------------------------------------------------- */
  /* Render                                                            */
  /* ---------------------------------------------------------------- */

  if (loading) {
    return <div className="cde-loading">Loading editor...</div>;
  }

  if (loadError || !design) {
    return (
      <div className="cde-loading" role="alert">
        <p>
          <strong>The certificate editor could not be opened.</strong>
        </p>
        <p>{loadError || "The design could not be loaded."}</p>
        <div className="cde-load-actions">
          <button type="button" onClick={() => setLoadAttempt((n) => n + 1)}>
            Retry
          </button>
          <button
            type="button"
            onClick={() => navigate("/admin/certificate-designs")}
          >
            Back to designs
          </button>
        </div>
      </div>
    );
  }

  const isText = Boolean(selected) && typeof selected.text === "string";
  const isMulti = Boolean(selected) && typeof selected.getObjects === "function";
  const isLine = selected instanceof Line;
  const isImage = selected instanceof FabricImage;
  const isPlaceholder = selected?.dynamicFieldKind === "image";
  const isShape = Boolean(selected) && !isText && !isImage && !isLine && !isMulti && !isPlaceholder;
  const isRect = selected instanceof Rect && !isPlaceholder;
  const isTextbox = selected instanceof Textbox;
  const presetKey =
    PRESETS.find((p) => p.width === size.width && p.height === size.height)
      ?.key || "custom";

  const fontOptions = FONT_FAMILIES.includes(props.fontFamily)
    ? FONT_FAMILIES
    : [props.fontFamily, ...FONT_FAMILIES];

  return (
    <main className="cde-page">
      <header className="cde-header">
        <button type="button" className="cde-back" onClick={goBack}>
          <FiArrowLeft />
          Back to designs
        </button>

        <div className="cde-title-row">
          <div>
            <small>Certificate design editor</small>
            <h1>
              {design.name}
              {dirty && <span className="cde-dirty">Unsaved changes</span>}
            </h1>
            <p>
              Add elements, drag to move, drag the handles to resize. Press
              Ctrl+S to save.
            </p>
          </div>

          <div className="cde-actions">
            <CertificateDataPreview design={design} getDesign={getLiveDesign} />

            <button type="button" onClick={download} disabled={exporting}>
              <FiDownload />
              {exporting ? "Preparing..." : "Download PNG"}
            </button>

            <button
              type="button"
              className="cde-primary"
              onClick={save}
              disabled={busy}
            >
              <FiSave />
              {busy ? "Saving..." : "Save design"}
            </button>
          </div>
        </div>
      </header>

      <section className="cde-layout">
        {/* Left: add things */}
        <aside className="cde-panel cde-side">
          <div className="cde-tabs" role="tablist">
            {[
              ["add", "Elements"],
              ["fields", "Fields"],
              ["page", "Page"],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={tab === key ? "cde-tab cde-tab-active" : "cde-tab"}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "add" && (
            <div className="cde-tab-body">
              <div className="cde-grid">
                <button type="button" onClick={addText}>
                  <FiType /> Text
                </button>
                <button type="button" onClick={addRect}>
                  <FiSquare /> Rectangle
                </button>
                <button type="button" onClick={addCircle}>
                  <FiCircle /> Circle
                </button>
                <button type="button" onClick={addLine}>
                  <FiMinus /> Line
                </button>
                <button type="button" onClick={addBorder}>
                  <FiMaximize /> Page border
                </button>
                <button type="button" onClick={() => fileRef.current?.click()}>
                  <FiUpload /> Image
                </button>

                                <button
                  type="button"
                  onClick={() =>
                    addDynamicField("{{certificate.qr}}", {
                      label: "Verification QR code",
                    })
                  }
                  title="Adds a QR code that opens this certificate's verification page"
                >
                  <FiGrid /> QR code
                </button>
              </div>

              <button
                type="button"
                className="cde-wide"
                onClick={() => backgroundFileRef.current?.click()}
              >
                <FiImage /> Set background image
              </button>

              <input
                ref={fileRef}
                hidden
                type="file"
                accept="image/*"
                onChange={uploadImage}
              />

              <input
                ref={backgroundFileRef}
                hidden
                type="file"
                accept="image/*"
                onChange={uploadBackground}
              />

              <p className="cde-tip">
                Need the student's name, course or photo? Open the Fields tab.
                Background images fill the page and go behind everything.
              </p>
            </div>
          )}

          {tab === "fields" && (
            <div className="cde-tab-body">
              <DynamicCertificateFields
                onInsert={addDynamicField}
                disabled={busy}
              />
            </div>
          )}

          {tab === "page" && (
            <div className="cde-tab-body">
              <label>
                Paper size
                <select
                  value={presetKey}
                  onChange={(event) => {
                    const preset = PRESETS.find(
                      (p) => p.key === event.target.value
                    );

                    if (preset) applyCanvasSize(preset);
                  }}
                >
                  {presetKey === "custom" && (
                    <option value="custom">Custom</option>
                  )}

                  {PRESETS.map((preset) => (
                    <option key={preset.key} value={preset.key}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </label>

              <button type="button" className="cde-wide" onClick={rotatePage}>
                <FiRotateCw /> Switch landscape / portrait
              </button>

              <div className="cde-custom-size">
                <strong>Custom size (px)</strong>

                <label>
                  Width
                  <input
                    type="number"
                    min="100"
                    max="5000"
                    value={customWidth}
                    onChange={(event) => setCustomWidth(event.target.value)}
                  />
                </label>

                <label>
                  Height
                  <input
                    type="number"
                    min="100"
                    max="5000"
                    value={customHeight}
                    onChange={(event) => setCustomHeight(event.target.value)}
                  />
                </label>

                <button type="button" onClick={applyCustomSize}>
                  Apply size
                </button>
              </div>

              <label className="cde-check">
                <input
                  type="checkbox"
                  checked={scaleOnResize}
                  onChange={(event) => setScaleOnResize(event.target.checked)}
                />
                Scale existing elements when the page size changes
              </label>

              <label>
                Page color
                <input
                  type="color"
                  value={pageColor}
                  onChange={(event) => changePageColor(event.target.value)}
                />
              </label>

              <button
                type="button"
                className="cde-wide"
                onClick={fitDesignToPage}
              >
                <FiMaximize /> Fit design to page
              </button>

              <p className="cde-tip">
                Page size: {size.width} × {size.height} px. Previews and PNG
                files always use this exact size.
              </p>
            </div>
          )}
        </aside>

        {/* Middle: canvas */}
        <section className="cde-canvas-panel">
          <div className="cde-toolbar">
            <div className="cde-tool-group">
              <button
                type="button"
                disabled={!history.undo}
                onClick={undo}
                title="Undo (Ctrl+Z)"
              >
                <FiRotateCcw /> Undo
              </button>

              <button
                type="button"
                disabled={!history.redo}
                onClick={redo}
                title="Redo (Ctrl+Y)"
              >
                <FiRotateCw /> Redo
              </button>
            </div>

            <div className="cde-tool-group">
              <button
                type="button"
                disabled={!selected}
                onClick={() => align("left")}
                title="Align to left edge"
              >
                <FiAlignLeft />
              </button>
              <button
                type="button"
                disabled={!selected}
                onClick={() => align("center")}
                title="Center horizontally"
              >
                <FiAlignCenter />
              </button>
              <button
                type="button"
                disabled={!selected}
                onClick={() => align("right")}
                title="Align to right edge"
              >
                <FiAlignRight />
              </button>
              <button
                type="button"
                disabled={!selected}
                onClick={() => align("top")}
                title="Align to top edge"
              >
                Top
              </button>
              <button
                type="button"
                disabled={!selected}
                onClick={() => align("middle")}
                title="Center vertically"
              >
                Middle
              </button>
              <button
                type="button"
                disabled={!selected}
                onClick={() => align("bottom")}
                title="Align to bottom edge"
              >
                Bottom
              </button>
            </div>

            <div className="cde-tool-group cde-zoom">
              <button
                type="button"
                onClick={() => setZoom((z) => clamp(Math.round((z - 0.1) * 100) / 100, 0.1, 2))}
                title="Zoom out"
              >
                <FiZoomOut />
              </button>

              <span>{Math.round(zoom * 100)}%</span>

              <button
                type="button"
                onClick={() => setZoom((z) => clamp(Math.round((z + 0.1) * 100) / 100, 0.1, 2))}
                title="Zoom in"
              >
                <FiZoomIn />
              </button>

              <button type="button" onClick={() => fitToScreen()}>
                Fit
              </button>

              <button type="button" onClick={() => setZoom(1)}>
                100%
              </button>
            </div>
          </div>

          {overflow && (
            <div className="cde-banner" role="alert">
              <FiAlertTriangle />

              <p>
                Some elements are larger than the page, so they are cut off in
                previews and downloads. This can happen with designs made in an
                older version of the editor.
              </p>

              <button type="button" onClick={fitDesignToPage}>
                Fit design to page
              </button>

              <button
                type="button"
                className="cde-banner-dismiss"
                onClick={() => setOverflow(null)}
              >
                Dismiss
              </button>
            </div>
          )}

          <div className="cde-scroll" ref={scrollRef}>
            <div className="cde-stage">
              <canvas ref={elementRef} />
            </div>
          </div>

          <div className="cde-statusbar">
            <span>
              {size.width} × {size.height} px
            </span>
            <span>
              Arrow keys nudge · Shift+Arrow moves 10 px · Ctrl+D duplicates ·
              Delete removes
            </span>
          </div>
        </section>

        {/* Right: properties */}
        <aside className="cde-panel cde-side cde-props">
          <h3>Properties</h3>

          {!selected ? (
            <p className="cde-tip">
              Select an element on the page to change its text, color, size and
              position.
            </p>
          ) : (
            <>
              <div className="cde-selected-info">
                <strong>
                  {isMulti
                    ? "Several elements"
                    : isPlaceholder
                      ? selected.dynamicFieldLabel || "Image"
                      : isText
                        ? "Text"
                        : isImage
                          ? "Image"
                          : isLine
                            ? "Line"
                            : "Shape"}
                </strong>

                {(isPlaceholder || (isText && hasToken(selected.text))) && (
                  <span className="cde-badge">Filled from student data</span>
                )}
              </div>

              {isText && (
                <>
                  <label>
                    Text
                    <textarea
                      rows="3"
                      value={props.text}
                      onChange={(e) => setProperty("text", e.target.value)}
                    />
                  </label>

                  <label>
                    Font
                    <select
                      value={props.fontFamily}
                      onChange={(e) => setProperty("fontFamily", e.target.value)}
                    >
                      {fontOptions.map((x) => (
                        <option key={x} value={x}>
                          {x}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Size
                    <input
                      type="number"
                      min="8"
                      max="300"
                      value={props.fontSize}
                      onChange={(e) =>
                        setProperty(
                          "fontSize",
                          clamp(Number(e.target.value) || 8, 8, 300)
                        )
                      }
                    />
                  </label>

                  <div className="cde-row">
                    <button
                      type="button"
                      className={props.fontWeight === "bold" ? "cde-on" : ""}
                      onClick={() =>
                        setProperty(
                          "fontWeight",
                          props.fontWeight === "bold" ? "normal" : "bold"
                        )
                      }
                      title="Bold"
                    >
                      <FiBold />
                    </button>

                    <button
                      type="button"
                      className={props.fontStyle === "italic" ? "cde-on" : ""}
                      onClick={() =>
                        setProperty(
                          "fontStyle",
                          props.fontStyle === "italic" ? "normal" : "italic"
                        )
                      }
                      title="Italic"
                    >
                      <FiItalic />
                    </button>

                    <button
                      type="button"
                      className={props.underline ? "cde-on" : ""}
                      onClick={() => setProperty("underline", !props.underline)}
                      title="Underline"
                    >
                      <FiUnderline />
                    </button>
                  </div>

                  <div className="cde-row">
                    {[
                      ["left", FiAlignLeft],
                      ["center", FiAlignCenter],
                      ["right", FiAlignRight],
                    ].map(([value, Icon]) => (
                      <button
                        key={value}
                        type="button"
                        className={props.textAlign === value ? "cde-on" : ""}
                        onClick={() => setProperty("textAlign", value)}
                        title={`Align text ${value}`}
                      >
                        <Icon />
                      </button>
                    ))}
                  </div>

                  <label>
                    Letter spacing
                    <input
                      type="range"
                      min="-50"
                      max="600"
                      step="10"
                      value={props.charSpacing}
                      onChange={(e) =>
                        setProperty("charSpacing", Number(e.target.value))
                      }
                    />
                  </label>

                  <label>
                    Line height
                    <input
                      type="range"
                      min="0.8"
                      max="2.4"
                      step="0.05"
                      value={props.lineHeight}
                      onChange={(e) =>
                        setProperty("lineHeight", Number(e.target.value))
                      }
                    />
                  </label>

                  <label>
                    Text color
                    <input
                      type="color"
                      value={toHex(props.fill, "#172033")}
                      onChange={(e) => setProperty("fill", e.target.value)}
                    />
                  </label>
                </>
              )}

              {isShape && (
                <>
                  <label>
                    Fill color
                    <input
                      type="color"
                      value={toHex(props.fill, "#ffffff")}
                      onChange={(e) => setProperty("fill", e.target.value)}
                    />
                  </label>

                  <button
                    type="button"
                    className="cde-wide"
                    onClick={() =>
                      setProperty(
                        "fill",
                        props.fill === "transparent" ? "#ffffff" : "transparent"
                      )
                    }
                  >
                    {props.fill === "transparent" ? "Add fill" : "No fill"}
                  </button>
                </>
              )}

              {(isShape || isLine) && (
                <>
                  <label>
                    {isLine ? "Line color" : "Border color"}
                    <input
                      type="color"
                      value={toHex(props.stroke, "#c7a45b")}
                      onChange={(e) => setProperty("stroke", e.target.value)}
                    />
                  </label>

                  <label>
                    {isLine ? "Thickness" : "Border width"}
                    <input
                      type="number"
                      min="0"
                      max="40"
                      value={props.strokeWidth}
                      onChange={(e) =>
                        setProperty(
                          "strokeWidth",
                          clamp(Number(e.target.value) || 0, 0, 40)
                        )
                      }
                    />
                  </label>
                </>
              )}

              {isRect && (
                <label>
                  Rounded corners
                  <input
                    type="range"
                    min="0"
                    max="80"
                    value={props.rx}
                    onChange={(e) => {
                      const value = Number(e.target.value);

                      setProperty("rx", value);
                      setProperty("ry", value);
                    }}
                  />
                </label>
              )}

              <label>
                Opacity
                <input
                  type="range"
                  min="0.1"
                  max="1"
                  step="0.05"
                  value={props.opacity}
                  onChange={(e) => setProperty("opacity", Number(e.target.value))}
                />
              </label>

              {!isMulti && (
                <div className="cde-fields-2">
                  <label>
                    X
                    <input
                      type="number"
                      value={props.x}
                      onChange={(e) => setBox("x", e.target.value)}
                    />
                  </label>

                  <label>
                    Y
                    <input
                      type="number"
                      value={props.y}
                      onChange={(e) => setBox("y", e.target.value)}
                    />
                  </label>

                  <label>
                    Width
                    <input
                      type="number"
                      min="1"
                      value={props.w}
                      onChange={(e) => setBox("w", e.target.value)}
                    />
                  </label>

                  {!isTextbox && !isText && (
                    <label>
                      Height
                      <input
                        type="number"
                        min="1"
                        value={props.h}
                        onChange={(e) => setBox("h", e.target.value)}
                      />
                    </label>
                  )}
                </div>
              )}

              <div className="cde-row">
                <button type="button" onClick={() => rotate(-90)}>
                  <FiRotateCcw /> -90°
                </button>
                <button type="button" onClick={() => rotate(90)}>
                  <FiRotateCw /> +90°
                </button>
              </div>

              <div className="cde-row">
                <button type="button" onClick={() => layer("front")} title="Bring to front">
                  <FiChevronsUp /> Front
                </button>
                <button type="button" onClick={() => layer("back")} title="Send to back">
                  <FiChevronsDown /> Back
                </button>
              </div>

              <div className="cde-row">
                <button type="button" onClick={() => layer("forward")}>
                  Forward
                </button>
                <button type="button" onClick={() => layer("backward")}>
                  Backward
                </button>
              </div>

              <div className="cde-row">
                <button type="button" onClick={toggleLock}>
                  {props.locked ? <FiUnlock /> : <FiLock />}
                  {props.locked ? "Unlock" : "Lock"}
                </button>

                <button type="button" onClick={duplicate} disabled={isMulti}>
                  <FiCopy /> Duplicate
                </button>
              </div>

              <button
                type="button"
                className="cde-wide cde-danger"
                onClick={remove}
              >
                <FiTrash2 /> Delete
              </button>
            </>
          )}
        </aside>
      </section>
    </main>
  );
}