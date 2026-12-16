import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  Canvas,
  Circle,
  FabricImage,
  IText,
  Line,
  Rect,
} from "fabric";
import {
  FiAlignCenter,
  FiAlignLeft,
  FiAlignRight,
  FiArrowDown,
  FiArrowLeft,
  FiArrowUp,
  FiBold,
  FiCheck,
  FiCopy,
  FiDownload,
  FiEye,
  FiEyeOff,
  FiFileText,
  FiGrid,
  FiImage,
  FiLayers,
  FiLock,
  FiMaximize,
  FiMinus,
  FiMove,
  FiPlus,
  FiRotateCcw,
  FiRotateCw,
  FiSave,
  FiSquare,
  FiTag,
  FiTrash2,
  FiType,
  FiUnlock,
  FiUpload,
  FiZoomIn,
  FiZoomOut,
} from "react-icons/fi";

import documentDesignService from "../../../services/documentDesignService";
import certificateDesignService from "../../../services/certificateDesignService";
import CertificateDataPreview from "../certificate-designs/CertificateDataPreview";
import DocumentRulers from "./components/DocumentRulers";
import SmartAlignmentGuides from "./components/SmartAlignmentGuides";
import PrintLayoutGuides from "./components/PrintLayoutGuides";
import WorkspaceGrid from "./components/WorkspaceGrid";
import DynamicFieldLibrary from "./components/DynamicFieldLibrary";
import AdmissionFormPreviewModal from "./components/AdmissionFormPreviewModal";
import PaymentReceiptPreviewModal from "./components/PaymentReceiptPreviewModal";
import StudentIdCardPreviewModal from "./components/StudentIdCardPreviewModal";
import HallTicketPreviewModal from "./components/HallTicketPreviewModal";

import {
  DEFAULT_GRID_SPACING,
  GRID_SPACINGS,
  clampZoom,
  getFitZoom,
  snapCoordinateToGrid,
} from "../../../document-studio/core/documentWorkspaceUtils";
import {
  getWorkspaceShortcutAction,
} from "../../../document-studio/core/documentWorkspaceShortcuts";

import {
  serializeDocumentCanvas,
} from "../../../document-studio/core/documentCanvas";
import {
  adaptCertificateToEditorDesign,
  buildCertificateUpdatePayload,
  resolveEditorSource,
  serializeCertificateFabric,
} from "../../../document-studio/core/certificateDesignAdapter";
import {
  IMAGE_TOKEN_SIZES,
  ImagePlaceholder,
  collectFontFamilies,
  ensureFontsLoaded,
  isImageToken,
} from "../certificate-designs/certificateCanvasUtils";
import {
  createDocumentPdfBlob,
  downloadDocumentPdfBlob,
} from "../../../document-studio/core/documentPdfRenderer";
import "./DocumentDesignEditor.css";
// import "./DocumentDesignEditorV2.css";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_HISTORY = 50;
const MIN_PAGE_SIZE = 100;
const MAX_PAGE_SIZE = 5000;

const PAGE_PRESETS = [
  { key: "a4-portrait", label: "A4 Portrait", width: 794, height: 1123 },
  { key: "a4-landscape", label: "A4 Landscape", width: 1123, height: 794 },
  { key: "a5-portrait", label: "A5 Portrait", width: 559, height: 794 },
  { key: "a5-landscape", label: "A5 Landscape", width: 794, height: 559 },
  { key: "letter-portrait", label: "Letter Portrait", width: 816, height: 1056 },
  { key: "letter-landscape", label: "Letter Landscape", width: 1056, height: 816 },
  { key: "legal-portrait", label: "Legal Portrait", width: 816, height: 1344 },
];

const FONT_FAMILIES = [
  "Arial",
  "Georgia",
  "Times New Roman",
  "Verdana",
  "Tahoma",
  "Trebuchet MS",
  "Courier New",
  "Impact",
  "Comic Sans MS",
];

const CUSTOM_PROPERTIES = [
  "studioName",
  "studioLocked",
  "studioHidden",
  "dynamicFieldToken",
  "dynamicFieldLabel",
  "dynamicFieldKind",
  "lockMovementX",
  "lockMovementY",
  "lockRotation",
  "lockScalingX",
  "lockScalingY",
  "hasControls",
];

const DEFAULT_PROPERTIES = {
  text: "",
  fontFamily: "Arial",
  fontSize: 28,
  fontWeight: "normal",
  fontStyle: "normal",
  underline: false,
  textAlign: "left",
  fill: "#172033",
  stroke: "#000000",
  strokeWidth: 0,
  opacity: 1,
  left: 0,
  top: 0,
  width: 0,
  height: 0,
  angle: 0,
};

const TEXT_VARIANTS = {
  heading: { text: "Add a heading", fontSize: 48, fontWeight: "bold", name: "Heading" },
  subheading: { text: "Add a subheading", fontSize: 30, fontWeight: "600", name: "Subheading" },
  body: { text: "Add body text", fontSize: 20, fontWeight: "normal", name: "Text" },
};

const RAIL_ITEMS = [
  { key: "elements", label: "Elements", Icon: FiPlus },
  { key: "fields", label: "Fields", Icon: FiTag },
  { key: "layers", label: "Layers", Icon: FiLayers },
  { key: "page", label: "Page", Icon: FiFileText },
  { key: "view", label: "View", Icon: FiGrid },
];

const PREVIEW_TYPES = [
  "admissionForm",
  "paymentReceipt",
  "studentIdCard",
  "hallTicket",
];

const clamp = (value, min, max) =>
  Math.max(min, Math.min(max, Number(value) || min));

const toHexColor = (value, fallback = "#ffffff") =>
  typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)
    ? value
    : fallback;

const getErrorMessage = (error) =>
  error?.response?.data?.message ||
  error?.message ||
  "Something went wrong. Please try again.";

const unwrapResponse = (response) => response?.data || response;

const isObjectLocked = (object) =>
  Boolean(object?.studioLocked || object?.lockMovementX);

const getObjectName = (object, index) => {
  if (object?.studioName) return object.studioName;
  if (object?.dynamicFieldLabel) return object.dynamicFieldLabel;
  if (typeof object?.text === "string") {
    return object.text.trim().slice(0, 24) || `Text ${index + 1}`;
  }
  if (object instanceof ImagePlaceholder) return "Image placeholder";
  if (object instanceof FabricImage) return `Image ${index + 1}`;
  if (object instanceof Circle) return `Circle ${index + 1}`;
  if (object instanceof Line) return `Line ${index + 1}`;
  if (object instanceof Rect) return `Rectangle ${index + 1}`;
  return `Element ${index + 1}`;
};

const LayerIcon = ({ object }) => {
  if (typeof object?.text === "string") return <FiType />;
  if (object instanceof ImagePlaceholder || object instanceof FabricImage) {
    return <FiImage />;
  }
  if (object instanceof Circle) return <span className="ds-circle-icon" />;
  if (object instanceof Line) return <FiMinus />;
  return <FiSquare />;
};

const readFileAsDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Unable to read the selected image."));
    reader.readAsDataURL(file);
  });

/* ---------- Small reusable UI pieces ---------- */

const ToolButton = ({ title, active, disabled, onClick, children, className = "" }) => (
  <button
    type="button"
    title={title}
    aria-label={title}
    disabled={disabled}
    onClick={onClick}
    className={`ds-tool-btn ${active ? "ds-tool-btn-active" : ""} ${className}`}
  >
    {children}
  </button>
);

const ColorChip = ({ label, value, onChange, disabled }) => (
  <label
    className={`ds-color-chip ${disabled ? "ds-color-chip-disabled" : ""}`}
    title={label}
  >
    <span className="ds-color-swatch" style={{ background: value }}>
      <input
        type="color"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </span>
    <span className="ds-color-label">{label}</span>
  </label>
);

const ToggleRow = ({ label, description, checked, onChange, disabled }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    className={`ds-toggle-row ${checked ? "ds-toggle-row-on" : ""}`}
    onClick={() => onChange(!checked)}
  >
    <span className="ds-toggle-text">
      <strong>{label}</strong>
      {description && <small>{description}</small>}
    </span>
    <span className="ds-switch" aria-hidden="true" />
  </button>
);

const DocumentDesignEditor = () => {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const source = resolveEditorSource(searchParams);
  const isCertificateSource = source === "certificate";

  const canvasElementRef = useRef(null);
  const canvasFrameRef = useRef(null);
  const workspaceScrollRef = useRef(null);
  const autoFittedDesignIdRef = useRef("");
  const [workspaceSize, setWorkspaceSize] = useState({ width: 0, height: 0 });
  const [frameOffset, setFrameOffset] = useState({ left: 0, top: 0 });
  const [workspaceScroll, setWorkspaceScroll] = useState({ left: 0, top: 0 });
  const [gridSpacing, setGridSpacing] = useState(DEFAULT_GRID_SPACING);
  const [snapToGridEnabled, setSnapToGridEnabled] = useState(false);
  const canvasRef = useRef(null);
  const imageInputRef = useRef(null);
  const backgroundInputRef = useRef(null);
  const historyRef = useRef([]);
  const historyIndexRef = useRef(-1);
  const restoringRef = useRef(false);
  const actionsRef = useRef({});
  const certificateConfigRef = useRef({});

  const [design, setDesign] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [admissionPreviewOpen, setAdmissionPreviewOpen] = useState(false);
  const [paymentPreviewOpen, setPaymentPreviewOpen] = useState(false);
  const [studentIdCardPreviewOpen, setStudentIdCardPreviewOpen] = useState(false);
  const [hallTicketPreviewOpen, setHallTicketPreviewOpen] = useState(false);
  const [certificatePreviewOpen, setCertificatePreviewOpen] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [canvasReady, setCanvasReady] = useState(false);
  const [selectedObject, setSelectedObject] = useState(null);
  const [, setSelectedIndex] = useState(-1);
  const [zoom, setZoom] = useState(0.65);
  const [dirty, setDirty] = useState(false);
  const [activePanel, setActivePanel] = useState("elements");
  const [layers, setLayers] = useState([]);
  const [historyState, setHistoryState] = useState({
    canUndo: false,
    canRedo: false,
  });
  const [pageColor, setPageColor] = useState("#ffffff");
  const [pageWidth, setPageWidth] = useState("794");
  const [pageHeight, setPageHeight] = useState("1123");
  const [scaleOnResize, setScaleOnResize] = useState(true);
  const [showGrid, setShowGrid] = useState(false);
  const [showRulers, setShowRulers] = useState(false);
  const [showSafeArea, setShowSafeArea] = useState(true);
  const [showBleed, setShowBleed] = useState(true);

  const [printMargins, setPrintMargins] = useState({
    top: 40,
    right: 40,
    bottom: 40,
    left: 40,
  });

  const [bleedSize, setBleedSize] = useState(10);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [snapTolerance, setSnapTolerance] = useState(8);
  const [alignmentGuides, setAlignmentGuides] = useState({ x: [], y: [] });
  const [properties, setProperties] = useState(DEFAULT_PROPERTIES);

  const getPreviewLayoutSnapshot = useCallback(() => {
    const canvas = canvasRef.current;
    return canvas ? serializeDocumentCanvas(canvas) : null;
  }, []);

  const getCertificatePreviewDesign = useCallback(() => {
    const canvas = canvasRef.current;

    if (!canvas || !design || !isCertificateSource) {
      return null;
    }

    return {
      ...design,
      canvas: {
        width: Math.round(canvas.getWidth()),
        height: Math.round(canvas.getHeight()),
      },
      designConfiguration: {
        ...(design.designConfiguration || {}),
        editor: "fabric",
        schemaVersion: 1,
        backgroundColor: canvas.backgroundColor || "#ffffff",
        fabric: serializeCertificateFabric(canvas),
      },
    };
  }, [design, isCertificateSource]);

  const previewDesignSnapshot = useMemo(() => {
    if (!design) return null;

    return {
      ...design,
      canvas: {
        ...(design.canvas || {}),
        width: Number(pageWidth) || design.canvas?.width || 794,
        height: Number(pageHeight) || design.canvas?.height || 1123,
      },
    };
  }, [design, pageWidth, pageHeight]);

  const updateHistoryState = useCallback(() => {
    setHistoryState({
      canUndo: historyIndexRef.current > 0,
      canRedo:
        historyIndexRef.current >= 0 &&
        historyIndexRef.current < historyRef.current.length - 1,
    });
  }, []);

  const refreshLayers = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const objects = canvas.getObjects();

    setLayers(
      objects
        .map((object, index) => ({
          id: object.__studioLayerId || `${index}-${object.type || "object"}`,
          object,
          index,
          name: getObjectName(object, index),
          visible: object.visible !== false,
          locked: isObjectLocked(object),
        }))
        .reverse()
    );
  }, []);

  const refreshSelection = useCallback(() => {
    const canvas = canvasRef.current;
    const active = canvas?.getActiveObject();

    if (!active || active.type === "activeSelection") {
      setSelectedObject(active || null);
      setSelectedIndex(-1);
      setProperties(DEFAULT_PROPERTIES);
      return;
    }

    const index = canvas.getObjects().indexOf(active);

    setSelectedObject(active);
    setSelectedIndex(index);

    setProperties({
      text: typeof active.text === "string" ? active.text : "",
      fontFamily: active.fontFamily || "Arial",
      fontSize: Number(active.fontSize) || 28,
      fontWeight: active.fontWeight || "normal",
      fontStyle: active.fontStyle || "normal",
      underline: Boolean(active.underline),
      textAlign: active.textAlign || "left",
      fill: typeof active.fill === "string" ? active.fill : "#172033",
      stroke: typeof active.stroke === "string" ? active.stroke : "#000000",
      strokeWidth: Number(active.strokeWidth) || 0,
      opacity: Number(active.opacity ?? 1),
      left: Math.round(active.left || 0),
      top: Math.round(active.top || 0),
      width: Math.round(active.getScaledWidth?.() || active.width || 0),
      height: Math.round(active.getScaledHeight?.() || active.height || 0),
      angle: Math.round(active.angle || 0),
    });
  }, []);

  const saveHistory = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || restoringRef.current) return;

    const snapshot = JSON.stringify(canvas.toObject(CUSTOM_PROPERTIES));
    const nextHistory = historyRef.current.slice(0, historyIndexRef.current + 1);

    if (nextHistory[nextHistory.length - 1] === snapshot) return;

    nextHistory.push(snapshot);

    if (nextHistory.length > MAX_HISTORY) {
      nextHistory.shift();
    }

    historyRef.current = nextHistory;
    historyIndexRef.current = nextHistory.length - 1;

    setDirty(true);
    updateHistoryState();
    refreshLayers();
  }, [refreshLayers, updateHistoryState]);

  const selectObject = useCallback(
    (object) => {
      const canvas = canvasRef.current;
      if (!canvas || !object) return;
      if (object.studioHidden) return;

      canvas.setActiveObject(object);
      canvas.requestRenderAll();
      refreshSelection();
    },
    [refreshSelection]
  );

  const handleObjectMoving = useCallback(
    (event) => {
      const canvas = canvasRef.current;
      const target = event?.target;

      if (!canvas || !target || isObjectLocked(target)) return;

      if (!snapEnabled && !snapToGridEnabled) {
        setAlignmentGuides({ x: [], y: [] });
        return;
      }

      let snapX = null;
      let snapY = null;

      if (snapEnabled) {
        const canvasWidth = canvas.getWidth();
        const canvasHeight = canvas.getHeight();
        const targetBounds = target.getBoundingRect();

        const targetX = [
          { value: targetBounds.left },
          { value: targetBounds.left + targetBounds.width / 2 },
          { value: targetBounds.left + targetBounds.width },
        ];

        const targetY = [
          { value: targetBounds.top },
          { value: targetBounds.top + targetBounds.height / 2 },
          { value: targetBounds.top + targetBounds.height },
        ];

        const otherObjects = canvas
          .getObjects()
          .filter(
            (object) =>
              object !== target &&
              object.visible !== false &&
              !object.studioHidden
          )
          .map((object) => object.getBoundingRect());

        const xCandidates = [
          { value: 0 },
          { value: canvasWidth / 2 },
          { value: canvasWidth },
          ...otherObjects.flatMap((bounds) => [
            { value: bounds.left },
            { value: bounds.left + bounds.width / 2 },
            { value: bounds.left + bounds.width },
          ]),
        ];

        const yCandidates = [
          { value: 0 },
          { value: canvasHeight / 2 },
          { value: canvasHeight },
          ...otherObjects.flatMap((bounds) => [
            { value: bounds.top },
            { value: bounds.top + bounds.height / 2 },
            { value: bounds.top + bounds.height },
          ]),
        ];

        const findSnap = (targetPoints, candidates) => {
          let best = null;

          targetPoints.forEach((point) => {
            candidates.forEach((candidate) => {
              const difference = candidate.value - point.value;
              const distance = Math.abs(difference);

              if (
                distance <= snapTolerance &&
                (!best || distance < best.distance)
              ) {
                best = { difference, distance, guide: candidate.value };
              }
            });
          });

          return best;
        };

        snapX = findSnap(targetX, xCandidates);
        snapY = findSnap(targetY, yCandidates);

        if (snapX) {
          target.set("left", (target.left || 0) + snapX.difference);
          target.setCoords();
        }

        if (snapY) {
          target.set("top", (target.top || 0) + snapY.difference);
          target.setCoords();
        }
      }

      if (snapToGridEnabled) {
        target.set({
          left: snapCoordinateToGrid(target.left || 0, gridSpacing),
          top: snapCoordinateToGrid(target.top || 0, gridSpacing),
        });
        target.setCoords();
      }

      setAlignmentGuides({
        x: snapX && !snapToGridEnabled ? [snapX.guide] : [],
        y: snapY && !snapToGridEnabled ? [snapY.guide] : [],
      });

      canvas.requestRenderAll();
    },
    [snapEnabled, snapTolerance, snapToGridEnabled, gridSpacing]
  );

  // Load the existing institute-scoped generic or certificate design.
  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    const loadDesign = async () => {
      try {
        setLoading(true);
        setError("");

        if (isCertificateSource) {
          const response = await certificateDesignService.getById(id, {
            signal: controller.signal,
          });
          const result = unwrapResponse(response);
          const raw = result?.data || result;
          const adapted = adaptCertificateToEditorDesign(raw);

          if (!active) return;

          certificateConfigRef.current = adapted.designConfiguration || {};
          setDesign(adapted);
          setPageColor(toHexColor(adapted.layout?.backgroundColor, "#ffffff"));
          setPageWidth(String(adapted.canvas?.width || 1123));
          setPageHeight(String(adapted.canvas?.height || 794));
        } else {
          const response = await documentDesignService.getDesign(id);
          const result = unwrapResponse(response);
          const item = result?.data || result;

          if (!item || (!item.id && !item._id)) {
            throw new Error("The document design could not be loaded.");
          }

          if (!active) return;

          certificateConfigRef.current = {};
          setDesign(item);
          setPageColor(toHexColor(item.layout?.backgroundColor, "#ffffff"));
          setPageWidth(String(item.canvas?.width || 794));
          setPageHeight(String(item.canvas?.height || 1123));
        }
      } catch (requestError) {
        if (controller.signal.aborted || requestError?.code === "ERR_CANCELED") {
          return;
        }
        if (active) setError(getErrorMessage(requestError));
      } finally {
        if (active) setLoading(false);
      }
    };

    loadDesign();

    return () => {
      active = false;
      controller.abort();
    };
  }, [id, isCertificateSource]);

  // Initialize Fabric canvas and restore the saved layout.
  useEffect(() => {
    if (loading || !design || !canvasElementRef.current) {
      return undefined;
    }

    let active = true;

    const canvas = new Canvas(canvasElementRef.current, {
      width: Number(design.canvas?.width) || 794,
      height: Number(design.canvas?.height) || 1123,
      backgroundColor: design.layout?.backgroundColor || "#ffffff",
      preserveObjectStacking: true,
      selection: true,
      renderOnAddRemove: true,
      enableRetinaScaling: true,
    });

    canvasRef.current = canvas;

    const onSelection = () => {
      if (!active) return;
      refreshSelection();
      refreshLayers();
    };

    const onObjectChanged = () => {
      if (!active || restoringRef.current) return;
      refreshSelection();
      saveHistory();
    };

    const clearAlignmentGuides = () => {
      setAlignmentGuides({ x: [], y: [] });
    };

    canvas.on("selection:created", onSelection);
    canvas.on("selection:updated", onSelection);
    canvas.on("selection:cleared", onSelection);
    canvas.on("object:modified", onObjectChanged);
    canvas.on("object:moving", handleObjectMoving);
    canvas.on("mouse:up", clearAlignmentGuides);
    canvas.on("object:added", refreshLayers);
    canvas.on("object:removed", refreshLayers);

    const restore = async () => {
      try {
        const savedFabric = design.layout?.fabric;

        if (savedFabric && Array.isArray(savedFabric.objects)) {
          restoringRef.current = true;
          await ensureFontsLoaded(collectFontFamilies(savedFabric));
          if (!active) return;
          await canvas.loadFromJSON(savedFabric);
          if (!active) return;
          canvas.backgroundColor = design.layout?.backgroundColor || "#ffffff";
          canvas.getObjects().forEach((object) => object.setCoords());
          canvas.renderAll();
        }

        if (!active) return;

        historyRef.current = [JSON.stringify(canvas.toObject(CUSTOM_PROPERTIES))];
        historyIndexRef.current = 0;

        setDirty(false);
        setCanvasReady(true);
        updateHistoryState();
        refreshLayers();
      } catch (restoreError) {
        if (active) setError(getErrorMessage(restoreError));
      } finally {
        restoringRef.current = false;
      }
    };

    restore();

    return () => {
      active = false;
      canvas.off("selection:created", onSelection);
      canvas.off("selection:updated", onSelection);
      canvas.off("selection:cleared", onSelection);
      canvas.off("object:modified", onObjectChanged);
      canvas.off("object:moving", handleObjectMoving);
      canvas.off("mouse:up", clearAlignmentGuides);
      setAlignmentGuides({ x: [], y: [] });
      canvas.off("object:added", refreshLayers);
      canvas.off("object:removed", refreshLayers);
      canvas.dispose();
      canvasRef.current = null;
    };
  }, [
    design,
    loading,
    refreshLayers,
    refreshSelection,
    saveHistory,
    updateHistoryState,
    handleObjectMoving,
  ]);

  // Apply zoom as CSS size only (logical canvas size stays the same).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !canvasReady) return;

    const logicalWidth = Number(pageWidth) || canvas.getWidth() || 794;
    const logicalHeight = Number(pageHeight) || canvas.getHeight() || 1123;
    const displayWidth = Math.max(1, Math.round(logicalWidth * zoom));
    const displayHeight = Math.max(1, Math.round(logicalHeight * zoom));

    canvas.setZoom(1);
    canvas.setDimensions(
      { width: `${displayWidth}px`, height: `${displayHeight}px` },
      { cssOnly: true }
    );
    canvas.requestRenderAll();
  }, [zoom, canvasReady, pageWidth, pageHeight]);

  useEffect(() => {
    const element = workspaceScrollRef.current;
    if (!element) return undefined;

    const updateSize = () => {
      const frame = canvasFrameRef.current;
      setWorkspaceSize({
        width: element.clientWidth,
        height: element.clientHeight,
      });
      if (frame) {
        setFrameOffset({ left: frame.offsetLeft, top: frame.offsetTop });
      }
    };

    updateSize();

    const observer = new ResizeObserver(updateSize);
    observer.observe(element);
    if (canvasFrameRef.current) {
      observer.observe(canvasFrameRef.current);
    }

    return () => observer.disconnect();
  }, [canvasReady, zoom, pageWidth, pageHeight, showRulers]);

  // Auto-fit the page the first time a design opens.
  useEffect(() => {
    if (
      !canvasReady ||
      !design?.id ||
      workspaceSize.width <= 0 ||
      workspaceSize.height <= 0
    ) {
      return;
    }

    if (autoFittedDesignIdRef.current === String(design.id)) return;

    autoFittedDesignIdRef.current = String(design.id);

    setZoom(
      getFitZoom({
        workspaceWidth: workspaceSize.width,
        workspaceHeight: workspaceSize.height,
        pageWidth: Number(pageWidth) || 794,
        pageHeight: Number(pageHeight) || 1123,
        padding: 48,
      })
    );
  }, [
    canvasReady,
    design?.id,
    workspaceSize.width,
    workspaceSize.height,
    pageWidth,
    pageHeight,
  ]);

  const handleWorkspaceScroll = (event) => {
    setWorkspaceScroll({
      left: event.currentTarget.scrollLeft,
      top: event.currentTarget.scrollTop,
    });
  };

  const addObject = (object, name) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    object.set({
      studioName: name,
      studioLocked: false,
      studioHidden: false,
      selectable: true,
      evented: true,
    });

    object.__studioLayerId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    canvas.add(object);
    canvas.setActiveObject(object);
    canvas.requestRenderAll();

    refreshSelection();
    saveHistory();
  };

  const addDynamicField = (field) => {
    const canvas = canvasRef.current;

    if (!canvas || !field?.token) return;

    if (field.kind === "image" || isImageToken(field.token)) {
      const EXTRA_IMAGE_TOKEN_SIZES = {
        "{{student.signature}}": { width: 160, height: 65 },
        "{{institute.stamp}}": { width: 120, height: 120 },
        "{{institute.ownerSignature}}": { width: 160, height: 65 },
        "{{verification.qr}}": { width: 140, height: 140 },
      };
      const box =
        IMAGE_TOKEN_SIZES[field.token] ||
        EXTRA_IMAGE_TOKEN_SIZES[field.token] || { width: 160, height: 110 };

      const placeholder = new ImagePlaceholder({
        left: Math.max(0, canvas.getWidth() / 2 - box.width / 2),
        top: Math.max(0, canvas.getHeight() / 2 - box.height / 2),
        width: box.width,
        height: box.height,
        fill: "rgba(37, 99, 235, 0.08)",
        stroke: "#2563eb",
        strokeWidth: 2,
        strokeDashArray: [8, 6],
        strokeUniform: true,
        dynamicFieldToken: field.token,
        dynamicFieldLabel: field.label,
        dynamicFieldKind: "image",
      });

      addObject(placeholder, field.label);
      return;
    }

    const fieldObject = new IText(field.token, {
      left: Math.max(0, canvas.getWidth() / 2 - 120),
      top: Math.max(0, canvas.getHeight() / 2 - 15),
      width: 240,
      fontFamily: "Arial",
      fontSize: 20,
      fill: "#3157d5",
      backgroundColor: "#eef2ff",
      padding: 5,
      editable: false,
      dynamicFieldToken: field.token,
      dynamicFieldLabel: field.label,
      dynamicFieldKind: field.kind,
    });

    addObject(fieldObject, field.label);
  };

  const addText = (variant = "body") => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const config = TEXT_VARIANTS[variant] || TEXT_VARIANTS.body;

    addObject(
      new IText(config.text, {
        left: canvas.getWidth() / 2 - 150,
        top: canvas.getHeight() / 2 - 20,
        width: 300,
        fontFamily: "Arial",
        fontSize: config.fontSize,
        fontWeight: config.fontWeight,
        fill: "#172033",
        textAlign: "center",
        originX: "left",
        originY: "top",
      }),
      config.name
    );
  };

  const addRectangle = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    addObject(
      new Rect({
        left: canvas.getWidth() / 2 - 110,
        top: canvas.getHeight() / 2 - 55,
        width: 220,
        height: 110,
        fill: "#dbeafe",
        stroke: "#3157d5",
        strokeWidth: 2,
        rx: 4,
        ry: 4,
      }),
      "Rectangle"
    );
  };

  const addCircle = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    addObject(
      new Circle({
        left: canvas.getWidth() / 2 - 55,
        top: canvas.getHeight() / 2 - 55,
        radius: 55,
        fill: "#fef3c7",
        stroke: "#c7a45b",
        strokeWidth: 2,
      }),
      "Circle"
    );
  };

  const addLine = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const centerX = canvas.getWidth() / 2;
    const centerY = canvas.getHeight() / 2;

    addObject(
      new Line([centerX - 120, centerY, centerX + 120, centerY], {
        stroke: "#334155",
        strokeWidth: 3,
        selectable: true,
      }),
      "Line"
    );
  };

  const addImageFromFile = async (event, asBackground = false) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setError("Please select a valid image file.");
      return;
    }

    if (file.size > MAX_IMAGE_BYTES) {
      setError("Image size cannot exceed 8 MB.");
      return;
    }

    try {
      setError("");
      const dataUrl = await readFileAsDataUrl(file);
      const image = await FabricImage.fromURL(dataUrl);
      const canvas = canvasRef.current;

      if (!canvas) return;

      const pageWidthValue = canvas.getWidth();
      const pageHeightValue = canvas.getHeight();

      const maxWidth = asBackground
        ? pageWidthValue
        : Math.min(320, pageWidthValue * 0.5);
      const maxHeight = asBackground
        ? pageHeightValue
        : Math.min(320, pageHeightValue * 0.5);

      const scale = Math.min(maxWidth / image.width, maxHeight / image.height);

      image.set({
        left: asBackground ? 0 : 60,
        top: asBackground ? 0 : 60,
        scaleX: scale,
        scaleY: scale,
        selectable: !asBackground,
        evented: !asBackground,
        studioName: asBackground ? "Background image" : "Image",
      });

      image.__studioLayerId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      canvas.add(image);

      if (asBackground) {
        canvas.sendObjectToBack(image);
        canvas.discardActiveObject();
      } else {
        canvas.setActiveObject(image);
      }

      canvas.requestRenderAll();
      refreshSelection();
      saveHistory();
    } catch (imageError) {
      setError(getErrorMessage(imageError));
    }
  };

  const updateProperty = (key, value) => {
    const canvas = canvasRef.current;
    const active = canvas?.getActiveObject();

    if (!canvas || !active || active.type === "activeSelection") return;
    if (isObjectLocked(active)) return;

    active.set(key, value);
    active.setCoords();
    canvas.requestRenderAll();

    refreshSelection();
    saveHistory();
  };

  const resizeSelected = (axis, rawValue) => {
    const canvas = canvasRef.current;
    const object = canvas?.getActiveObject();
    if (!canvas || !object || isObjectLocked(object)) return;

    const next = Math.max(1, Number(rawValue) || 1);

    if (axis === "width") {
      object.set("scaleX", next / Math.max(1, object.width || 1));
    } else {
      object.set("scaleY", next / Math.max(1, object.height || 1));
    }

    object.setCoords();
    canvas.requestRenderAll();
    refreshSelection();
    saveHistory();
  };

  const deleteSelected = () => {
    const canvas = canvasRef.current;
    const active = canvas?.getActiveObject();

    if (!canvas || !active) return;

    if (active.type === "activeSelection") {
      active.getObjects().forEach((object) => canvas.remove(object));
    } else {
      canvas.remove(active);
    }

    canvas.discardActiveObject();
    canvas.requestRenderAll();
    setSelectedObject(null);
    setSelectedIndex(-1);
    saveHistory();
  };

  const duplicateSelected = async () => {
    const canvas = canvasRef.current;
    const active = canvas?.getActiveObject();

    if (!canvas || !active || active.type === "activeSelection") return;

    try {
      const clone = await active.clone(CUSTOM_PROPERTIES);

      clone.set({
        left: (active.left || 0) + 20,
        top: (active.top || 0) + 20,
        studioName: `${active.studioName || "Element"} copy`,
        studioLocked: false,
        studioHidden: false,
        selectable: true,
        evented: true,
      });

      clone.__studioLayerId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      canvas.add(clone);
      canvas.setActiveObject(clone);
      canvas.requestRenderAll();

      refreshSelection();
      saveHistory();
    } catch (cloneError) {
      setError(getErrorMessage(cloneError));
    }
  };

  const moveLayer = (direction) => {
    const canvas = canvasRef.current;
    const active = canvas?.getActiveObject();

    if (!canvas || !active || active.type === "activeSelection") return;

    if (direction === "front") canvas.bringObjectToFront(active);
    if (direction === "forward") canvas.bringObjectForward(active);
    if (direction === "backward") canvas.sendObjectBackwards(active);
    if (direction === "back") canvas.sendObjectToBack(active);

    canvas.requestRenderAll();
    saveHistory();
  };

  const applyObjectLockState = (object, locked) => {
    object.set({
      studioLocked: locked,
      selectable: !locked,
      evented: !locked,
      lockMovementX: locked,
      lockMovementY: locked,
      lockScalingX: locked,
      lockScalingY: locked,
      lockRotation: locked,
      hasControls: !locked,
    });
  };

  const toggleLock = () => {
    const canvas = canvasRef.current;
    const active = canvas?.getActiveObject();

    if (!canvas || !active || active.type === "activeSelection") return;

    const locked = !isObjectLocked(active);

    applyObjectLockState(active, locked);

    if (locked) canvas.discardActiveObject();

    canvas.requestRenderAll();
    refreshSelection();
    saveHistory();
  };

  const toggleLayerVisibility = (object) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    object.set("visible", object.visible === false);
    object.studioHidden = object.visible === false;

    if (object.visible === false && canvas.getActiveObject() === object) {
      canvas.discardActiveObject();
    }

    canvas.requestRenderAll();
    refreshLayers();
    saveHistory();
  };

  const toggleLayerLock = (object) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    applyObjectLockState(object, !isObjectLocked(object));
    canvas.discardActiveObject();
    canvas.requestRenderAll();
    refreshSelection();
    refreshLayers();
    saveHistory();
  };

  const selectLayer = (object) => {
    if (!object || object.visible === false || isObjectLocked(object)) return;
    selectObject(object);
  };

  const restoreHistoryStep = async (targetIndex) => {
    const canvas = canvasRef.current;
    const snapshot = historyRef.current[targetIndex];
    if (!canvas || !snapshot) return;

    historyIndexRef.current = targetIndex;

    try {
      restoringRef.current = true;
      await canvas.loadFromJSON(JSON.parse(snapshot));
      canvas.getObjects().forEach((object) => object.setCoords());
      canvas.discardActiveObject();
      canvas.requestRenderAll();

      setSelectedObject(null);
      setSelectedIndex(-1);
      setPageColor(toHexColor(canvas.backgroundColor, "#ffffff"));
      setDirty(true);
      refreshLayers();
    } catch (restoreError) {
      setError(getErrorMessage(restoreError));
    } finally {
      restoringRef.current = false;
      updateHistoryState();
    }
  };

  const undo = async () => {
    if (historyIndexRef.current <= 0) return;
    await restoreHistoryStep(historyIndexRef.current - 1);
  };

  const redo = async () => {
    if (historyIndexRef.current >= historyRef.current.length - 1) return;
    await restoreHistoryStep(historyIndexRef.current + 1);
  };

  const alignSelected = (alignment) => {
    const canvas = canvasRef.current;
    const active = canvas?.getActiveObject();

    if (!canvas || !active || active.type === "activeSelection") return;
    if (isObjectLocked(active)) return;

    const width = canvas.getWidth();
    const height = canvas.getHeight();
    const objectWidth = active.getScaledWidth();
    const objectHeight = active.getScaledHeight();

    if (alignment === "left") active.set("left", 0);
    if (alignment === "center") active.set("left", (width - objectWidth) / 2);
    if (alignment === "right") active.set("left", width - objectWidth);
    if (alignment === "top") active.set("top", 0);
    if (alignment === "middle") active.set("top", (height - objectHeight) / 2);
    if (alignment === "bottom") active.set("top", height - objectHeight);

    active.setCoords();
    canvas.requestRenderAll();
    refreshSelection();
    saveHistory();
  };

  const applyPageColor = (color) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    canvas.backgroundColor = color;
    setPageColor(color);
    canvas.requestRenderAll();
    saveHistory();
  };

  const applyPageSize = (widthValue, heightValue) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const width = clamp(widthValue, MIN_PAGE_SIZE, MAX_PAGE_SIZE);
    const height = clamp(heightValue, MIN_PAGE_SIZE, MAX_PAGE_SIZE);

    const oldWidth = canvas.getWidth();
    const oldHeight = canvas.getHeight();

    if (scaleOnResize) {
      const scaleX = width / oldWidth;
      const scaleY = height / oldHeight;

      canvas.getObjects().forEach((object) => {
        object.set({
          left: (object.left || 0) * scaleX,
          top: (object.top || 0) * scaleY,
          scaleX: (object.scaleX || 1) * scaleX,
          scaleY: (object.scaleY || 1) * scaleY,
        });
        object.setCoords();
      });
    }

    canvas.setDimensions({ width, height });
    canvas.setDimensions(
      {
        width: `${Math.max(1, Math.round(width * zoom))}px`,
        height: `${Math.max(1, Math.round(height * zoom))}px`,
      },
      { cssOnly: true }
    );
    canvas.requestRenderAll();

    setPageWidth(String(width));
    setPageHeight(String(height));
    saveHistory();
  };

  const applyPreset = (key) => {
    const preset = PAGE_PRESETS.find((item) => item.key === key);
    if (preset) applyPageSize(preset.width, preset.height);
  };

  const updatePrintMargin = (side, value) => {
    const nextValue = clamp(value, 0, 500);
    setPrintMargins((current) => ({ ...current, [side]: nextValue }));
  };

  const fitDesignToPage = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const objects = canvas.getObjects();
    if (!objects.length) return;

    const minX = Math.min(...objects.map((object) => object.left || 0));
    const minY = Math.min(...objects.map((object) => object.top || 0));
    const maxX = Math.max(
      ...objects.map((object) => (object.left || 0) + object.getScaledWidth())
    );
    const maxY = Math.max(
      ...objects.map((object) => (object.top || 0) + object.getScaledHeight())
    );

    const contentWidth = maxX - minX;
    const contentHeight = maxY - minY;

    if (contentWidth <= 0 || contentHeight <= 0) return;

    const margin = 24;
    const scale = Math.min(
      (canvas.getWidth() - margin * 2) / contentWidth,
      (canvas.getHeight() - margin * 2) / contentHeight,
      1
    );

    objects.forEach((object) => {
      object.set({
        left: margin + ((object.left || 0) - minX) * scale,
        top: margin + ((object.top || 0) - minY) * scale,
        scaleX: (object.scaleX || 1) * scale,
        scaleY: (object.scaleY || 1) * scale,
      });
      object.setCoords();
    });

    canvas.requestRenderAll();
    saveHistory();
  };

  const fitPageToWorkspace = () => {
    const scrollElement = workspaceScrollRef.current;
    const liveWidth = scrollElement?.clientWidth || workspaceSize.width;
    const liveHeight = scrollElement?.clientHeight || workspaceSize.height;

    setZoom(
      getFitZoom({
        workspaceWidth: liveWidth,
        workspaceHeight: liveHeight,
        pageWidth: Number(pageWidth),
        pageHeight: Number(pageHeight),
        padding: 48,
      })
    );

    if (scrollElement) {
      scrollElement.scrollTo({ left: 0, top: 0, behavior: "smooth" });
    }
  };

  const zoomIn = () => setZoom((current) => clampZoom(current + 0.1));
  const zoomOut = () => setZoom((current) => clampZoom(current - 0.1));
  const zoomTo100 = () => setZoom(1);

  const saveDesign = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !design || saving) return;

    try {
      setSaving(true);
      setError("");
      setSuccess("");

      if (isCertificateSource) {
        const certificatePayload = buildCertificateUpdatePayload({
          design: {
            ...design,
            designConfiguration: certificateConfigRef.current,
          },
          canvas,
        });

        const certificateSize = new Blob([
          JSON.stringify(certificatePayload.designConfiguration),
        ]).size;

        if (certificateSize > 8 * 1024 * 1024) {
          throw new Error("The design is larger than 8 MB. Please use smaller images.");
        }

        await certificateDesignService.update(id, certificatePayload);
        certificateConfigRef.current = certificatePayload.designConfiguration;

        setDirty(false);
        setSuccess("Certificate design saved successfully.");
      } else {
        const layout = serializeDocumentCanvas(canvas);
        const payload = {
          name: design.name,
          description: design.description || "",
          orientation:
            canvas.getWidth() >= canvas.getHeight() ? "landscape" : "portrait",
          canvas: {
            width: canvas.getWidth(),
            height: canvas.getHeight(),
          },
          layout,
        };

        const serializedSize = new Blob([JSON.stringify(payload)]).size;

        if (serializedSize > 8 * 1024 * 1024) {
          throw new Error("The design is larger than 8 MB. Please use smaller images.");
        }

        await documentDesignService.updateDesign(id, payload);

        setDirty(false);
        setSuccess("Document design saved successfully.");
      }
    } catch (saveError) {
      setError(getErrorMessage(saveError));
    } finally {
      setSaving(false);
    }
  };

  const downloadPdf = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !design || exporting) return;

    let rendered = null;

    try {
      setExporting(true);
      setError("");
      setSuccess("");

      const layout = serializeDocumentCanvas(canvas);
      const { renderDocumentCanvas } = await import(
        "../../../document-studio/core/documentCanvas"
      );

      rendered = await renderDocumentCanvas({
        canvasElement: document.createElement("canvas"),
        design: {
          ...design,
          canvas: {
            width: canvas.getWidth(),
            height: canvas.getHeight(),
          },
          layout,
        },
      });

      const blob = await createDocumentPdfBlob({
        canvas: rendered.canvas,
        fileName: design.name,
        documentTitle: design.name,
        multiplier: 3,
        imageFormat: "jpeg",
        imageQuality: 0.89,
      });

      downloadDocumentPdfBlob(blob, design.name);
      setSuccess(
        "Template PDF downloaded (layout export only — verification placeholders are not officially issued)."
      );
    } catch (exportError) {
      setError(getErrorMessage(exportError));
    } finally {
      rendered?.canvas?.dispose();
      setExporting(false);
    }
  };

  const goBack = () => {
    if (
      dirty &&
      !window.confirm("You have unsaved changes. Leave this editor without saving?")
    ) {
      return;
    }

    navigate("/admin/document-studio");
  };

  const nudgeSelected = (key, distance = 1) => {
    const canvas = canvasRef.current;
    const active = canvas?.getActiveObject();

    if (!canvas || !active || isObjectLocked(active)) return;

    if (key === "ArrowLeft") active.set("left", (active.left || 0) - distance);
    if (key === "ArrowRight") active.set("left", (active.left || 0) + distance);
    if (key === "ArrowUp") active.set("top", (active.top || 0) - distance);
    if (key === "ArrowDown") active.set("top", (active.top || 0) + distance);

    active.setCoords();
    canvas.requestRenderAll();
    refreshSelection();
    saveHistory();
  };

  // Always keep the latest handlers available to the keyboard listener.
  useEffect(() => {
    actionsRef.current = {
      saveDesign,
      undo,
      redo,
      deleteSelected,
      duplicateSelected,
      nudgeSelected,
      fitPageToWorkspace,
      zoomIn,
      zoomOut,
      zoomTo100,
      isPreviewOpen:
        certificatePreviewOpen ||
        admissionPreviewOpen ||
        paymentPreviewOpen ||
        studentIdCardPreviewOpen ||
        hallTicketPreviewOpen,
    };
  });

  useEffect(() => {
    const onKeyDown = (event) => {
      if (actionsRef.current?.isPreviewOpen) return;

      const target = event.target;
      const tag = target?.tagName;

      const isTyping =
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable;

      const shortcut = getWorkspaceShortcutAction(event);

      if (!shortcut) return;
      if (isTyping && !shortcut.allowWhileTyping) return;

      const actions = actionsRef.current;

      switch (shortcut.action) {
        case "save":
          event.preventDefault();
          actions.saveDesign?.();
          break;
        case "fitPage":
          event.preventDefault();
          actions.fitPageToWorkspace?.();
          break;
        case "zoom100":
          event.preventDefault();
          actions.zoomTo100?.();
          break;
        case "zoomIn":
          event.preventDefault();
          actions.zoomIn?.();
          break;
        case "zoomOut":
          event.preventDefault();
          actions.zoomOut?.();
          break;
        case "undo":
          event.preventDefault();
          actions.undo?.();
          break;
        case "redo":
          event.preventDefault();
          actions.redo?.();
          break;
        case "duplicate":
          event.preventDefault();
          actions.duplicateSelected?.();
          break;
        case "delete":
          event.preventDefault();
          actions.deleteSelected?.();
          break;
        case "nudge":
          event.preventDefault();
          actions.nudgeSelected?.(shortcut.direction, shortcut.distance);
          break;
        default:
          break;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const onBeforeUnload = (event) => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  if (loading) {
    return <div className="document-editor-state">Loading document design...</div>;
  }

  if (!design) {
    return (
      <div className="document-editor-state">
        <p>{error || "Document design not found."}</p>
        <button type="button" onClick={() => navigate("/admin/document-studio")}>
          Back to Document Studio
        </button>
      </div>
    );
  }

  const selectedIsText = typeof selectedObject?.text === "string";
  const selectedIsLocked = isObjectLocked(selectedObject);
  const selectedIsImage = selectedObject instanceof FabricImage;
  const hasSelection = Boolean(selectedObject);

  const previewAvailable =
    isCertificateSource || PREVIEW_TYPES.includes(design.documentType);

  const openPreview = () => {
    if (isCertificateSource) {
      setCertificatePreviewOpen(true);
      return;
    }

    if (design.documentType === "admissionForm") {
      setAdmissionPreviewOpen(true);
    }

    if (design.documentType === "paymentReceipt") {
      setPaymentPreviewOpen(true);
    }

    if (design.documentType === "studentIdCard") {
      setStudentIdCardPreviewOpen(true);
    }

    if (design.documentType === "hallTicket") {
      setHallTicketPreviewOpen(true);
    }
  };

  const overflowCount = layers.filter(({ object }) => {
    const left = Number(object.left) || 0;
    const top = Number(object.top) || 0;
    const width = object.getScaledWidth?.() || 0;
    const height = object.getScaledHeight?.() || 0;

    return (
      left < 0 ||
      top < 0 ||
      left + width > Number(pageWidth) ||
      top + height > Number(pageHeight)
    );
  }).length;

  const togglePanel = (key) =>
    setActivePanel((current) => (current === key ? null : key));

  const zoomPercent = Math.round(zoom * 100);

  return (
    <div className="ds-page">
      {/* ---------------- Header ---------------- */}
      <header className="ds-header">
        <div className="ds-header-left">
          <ToolButton title="Back to Document Studio" onClick={goBack} className="ds-back-btn">
            <FiArrowLeft />
          </ToolButton>

          <div className="ds-title-block">
            <h1 title={design.name}>{design.name}</h1>
            <span className="ds-subtitle">
              {design.documentType} · {pageWidth} × {pageHeight} px
            </span>
          </div>

          <span className={`ds-status ${dirty ? "ds-status-dirty" : "ds-status-saved"}`}>
            {dirty ? (
              "Unsaved changes"
            ) : (
              <>
                <FiCheck /> Saved
              </>
            )}
          </span>
        </div>

        <div className="ds-header-center">
          <ToolButton title="Undo (Ctrl+Z)" onClick={undo} disabled={!historyState.canUndo}>
            <FiRotateCcw />
          </ToolButton>
          <ToolButton title="Redo (Ctrl+Y)" onClick={redo} disabled={!historyState.canRedo}>
            <FiRotateCw />
          </ToolButton>
        </div>

        <div className="ds-header-right">
          {previewAvailable && (
            <button
              type="button"
              className="ds-btn ds-btn-ghost"
              onClick={openPreview}
              disabled={!canvasReady}
              title="Preview this layout with real data"
            >
              <FiEye /> Preview with data
            </button>
          )}

          <button
            type="button"
            className="ds-btn ds-btn-ghost"
            onClick={downloadPdf}
            disabled={!canvasReady || exporting}
            title={
              isCertificateSource
                ? "Download certificate layout PDF"
                : "Export layout/template PDF only"
            }
          >
            <FiDownload />
            {exporting ? "Preparing..." : "Download PDF"}
          </button>

          <button
            type="button"
            className="ds-btn ds-btn-primary"
            onClick={saveDesign}
            disabled={!canvasReady || saving || !dirty}
            title="Save (Ctrl+S)"
          >
            <FiSave />
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </header>

      {/* ---------------- Alerts ---------------- */}
      {error && (
        <div className="ds-alert ds-alert-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError("")} aria-label="Dismiss">×</button>
        </div>
      )}

      {success && (
        <div className="ds-alert ds-alert-success" role="status">
          <span>{success}</span>
          <button type="button" onClick={() => setSuccess("")} aria-label="Dismiss">×</button>
        </div>
      )}

      {/* ---------------- Context toolbar ---------------- */}
      <div className="ds-context-bar">
        {!hasSelection ? (
          <>
            <span className="ds-context-hint">
              Click any element on the page to edit it, or add something from the left panel.
            </span>
            <span className="ds-context-spacer" />
            <ColorChip
              label="Page color"
              value={toHexColor(pageColor)}
              onChange={applyPageColor}
            />
          </>
        ) : (
          <>
            <div className="ds-selected-name" title={selectedObject.studioName}>
              {selectedObject.studioName || "Selection"}
              {selectedIsLocked && <FiLock className="ds-lock-badge" />}
            </div>

            <span className="ds-sep" />

            {selectedIsText && (
              <>
                <select
                  className="ds-select ds-font-select"
                  value={properties.fontFamily}
                  disabled={selectedIsLocked}
                  onChange={(event) => updateProperty("fontFamily", event.target.value)}
                  title="Font"
                >
                  {!FONT_FAMILIES.includes(properties.fontFamily) &&
                    properties.fontFamily && (
                      <option value={properties.fontFamily}>{properties.fontFamily}</option>
                    )}
                  {FONT_FAMILIES.map((font) => (
                    <option key={font} value={font}>{font}</option>
                  ))}
                </select>

                <div className="ds-stepper">
                  <button
                    type="button"
                    disabled={selectedIsLocked}
                    onClick={() =>
                      updateProperty("fontSize", clamp(properties.fontSize - 2, 8, 300))
                    }
                    title="Smaller"
                  >
                    <FiMinus />
                  </button>
                  <input
                    type="number"
                    min="8"
                    max="300"
                    value={properties.fontSize}
                    disabled={selectedIsLocked}
                    onChange={(event) =>
                      updateProperty("fontSize", clamp(event.target.value, 8, 300))
                    }
                    title="Font size"
                  />
                  <button
                    type="button"
                    disabled={selectedIsLocked}
                    onClick={() =>
                      updateProperty("fontSize", clamp(properties.fontSize + 2, 8, 300))
                    }
                    title="Larger"
                  >
                    <FiPlus />
                  </button>
                </div>

                <span className="ds-sep" />

                <ToolButton
                  title="Bold"
                  active={properties.fontWeight === "bold"}
                  disabled={selectedIsLocked}
                  onClick={() =>
                    updateProperty(
                      "fontWeight",
                      properties.fontWeight === "bold" ? "normal" : "bold"
                    )
                  }
                >
                  <FiBold />
                </ToolButton>
                <ToolButton
                  title="Italic"
                  active={properties.fontStyle === "italic"}
                  disabled={selectedIsLocked}
                  onClick={() =>
                    updateProperty(
                      "fontStyle",
                      properties.fontStyle === "italic" ? "normal" : "italic"
                    )
                  }
                >
                  <span className="ds-italic-letter">I</span>
                </ToolButton>
                <ToolButton
                  title="Underline"
                  active={properties.underline}
                  disabled={selectedIsLocked}
                  onClick={() => updateProperty("underline", !properties.underline)}
                >
                  <span className="ds-underline-letter">U</span>
                </ToolButton>

                <span className="ds-sep" />

                <ToolButton
                  title="Text left"
                  active={properties.textAlign === "left"}
                  disabled={selectedIsLocked}
                  onClick={() => updateProperty("textAlign", "left")}
                >
                  <FiAlignLeft />
                </ToolButton>
                <ToolButton
                  title="Text center"
                  active={properties.textAlign === "center"}
                  disabled={selectedIsLocked}
                  onClick={() => updateProperty("textAlign", "center")}
                >
                  <FiAlignCenter />
                </ToolButton>
                <ToolButton
                  title="Text right"
                  active={properties.textAlign === "right"}
                  disabled={selectedIsLocked}
                  onClick={() => updateProperty("textAlign", "right")}
                >
                  <FiAlignRight />
                </ToolButton>

                <span className="ds-sep" />
              </>
            )}

            {!selectedIsImage && (
              <>
                <ColorChip
                  label={selectedIsText ? "Text color" : "Fill"}
                  value={toHexColor(properties.fill, "#172033")}
                  disabled={selectedIsLocked}
                  onChange={(value) => updateProperty("fill", value)}
                />
                <ColorChip
                  label="Border"
                  value={toHexColor(properties.stroke, "#000000")}
                  disabled={selectedIsLocked}
                  onChange={(value) => updateProperty("stroke", value)}
                />
                <span className="ds-sep" />
              </>
            )}

            <ToolButton title="Center on page (horizontal)" disabled={selectedIsLocked} onClick={() => alignSelected("center")}>
              <FiMove />
            </ToolButton>
            <ToolButton title="Bring to front" onClick={() => moveLayer("front")}>
              <FiArrowUp />
            </ToolButton>
            <ToolButton title="Send to back" onClick={() => moveLayer("back")}>
              <FiArrowDown />
            </ToolButton>

            <span className="ds-sep" />

            <ToolButton
              title={selectedIsLocked ? "Unlock" : "Lock"}
              active={selectedIsLocked}
              onClick={toggleLock}
            >
              {selectedIsLocked ? <FiUnlock /> : <FiLock />}
            </ToolButton>
            <ToolButton title="Duplicate (Ctrl+D)" disabled={selectedIsLocked} onClick={duplicateSelected}>
              <FiCopy />
            </ToolButton>
            <ToolButton
              title="Delete"
              disabled={selectedIsLocked}
              onClick={deleteSelected}
              className="ds-tool-btn-danger"
            >
              <FiTrash2 />
            </ToolButton>
          </>
        )}
      </div>

      {/* ---------------- Body ---------------- */}
      <div className="ds-body">
        {/* Left icon rail */}
        <nav className="ds-rail" aria-label="Editor tools">
          {RAIL_ITEMS.map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              className={`ds-rail-btn ${activePanel === key ? "ds-rail-btn-active" : ""}`}
              onClick={() => togglePanel(key)}
              aria-pressed={activePanel === key}
            >
              <Icon />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        {/* Left flyout panel */}
        {activePanel && (
          <aside className="ds-flyout">
            {activePanel === "elements" && (
              <div className="ds-flyout-scroll">
                <h2>Text</h2>
                <div className="ds-stack">
                  <button type="button" className="ds-text-tile ds-text-heading" disabled={!canvasReady} onClick={() => addText("heading")}>
                    Add a heading
                  </button>
                  <button type="button" className="ds-text-tile ds-text-sub" disabled={!canvasReady} onClick={() => addText("subheading")}>
                    Add a subheading
                  </button>
                  <button type="button" className="ds-text-tile ds-text-body" disabled={!canvasReady} onClick={() => addText("body")}>
                    Add body text
                  </button>
                </div>

                <h2>Shapes</h2>
                <div className="ds-tile-grid">
                  <button type="button" className="ds-tile" disabled={!canvasReady} onClick={addRectangle}>
                    <FiSquare />
                    <span>Rectangle</span>
                  </button>
                  <button type="button" className="ds-tile" disabled={!canvasReady} onClick={addCircle}>
                    <span className="ds-circle-icon ds-circle-icon-lg" />
                    <span>Circle</span>
                  </button>
                  <button type="button" className="ds-tile" disabled={!canvasReady} onClick={addLine}>
                    <FiMinus />
                    <span>Line</span>
                  </button>
                </div>

                <h2>Images</h2>
                <div className="ds-tile-grid">
                  <button type="button" className="ds-tile" disabled={!canvasReady} onClick={() => imageInputRef.current?.click()}>
                    <FiUpload />
                    <span>Upload image</span>
                  </button>
                  <button type="button" className="ds-tile" disabled={!canvasReady} onClick={() => backgroundInputRef.current?.click()}>
                    <FiImage />
                    <span>Set background</span>
                  </button>
                </div>

                <p className="ds-help">
                  Need student name, course, date or QR code? Open the <strong>Fields</strong> tab.
                </p>
              </div>
            )}

            {activePanel === "fields" && (
              <div className="ds-flyout-scroll">
                {/* <div className="ds-fields-hero">
                  <span className="ds-fields-hero-icon"><FiTag /></span>
                  <div>
                    <strong>Dynamic fields</strong>
                    <p>
                      Click a field to drop it on the page, then drag it into place.
                      Real data fills it when the document is generated.
                    </p>
                  </div>
                </div> */}

                <div className="ds-fields-wrap">
                  <DynamicFieldLibrary
                    documentType={design?.documentType}
                    onAddField={addDynamicField}
                    disabled={!canvasReady}
                  />
                </div>
              </div>
            )}

            {activePanel === "layers" && (
              <div className="ds-flyout-scroll">
                <div className="ds-flyout-heading">
                  <h2>Layers</h2>
                  <span className="ds-count">{layers.length}</span>
                </div>

                {!layers.length ? (
                  <p className="ds-help">Nothing here yet. Add an element to see it as a layer.</p>
                ) : (
                  <div className="ds-layer-list">
                    {layers.map((layer) => (
                      <div
                        key={layer.id}
                        className={`ds-layer ${selectedObject === layer.object ? "ds-layer-selected" : ""} ${layer.visible ? "" : "ds-layer-hidden"}`}
                      >
                        <button
                          type="button"
                          className="ds-layer-main"
                          onClick={() => selectLayer(layer.object)}
                          title={layer.name}
                        >
                          <LayerIcon object={layer.object} />
                          <span>{layer.name}</span>
                        </button>
                        <button
                          type="button"
                          className="ds-layer-icon"
                          onClick={() => toggleLayerVisibility(layer.object)}
                          title={layer.visible ? "Hide" : "Show"}
                        >
                          {layer.visible ? <FiEye /> : <FiEyeOff />}
                        </button>
                        <button
                          type="button"
                          className="ds-layer-icon"
                          onClick={() => toggleLayerLock(layer.object)}
                          title={layer.locked ? "Unlock" : "Lock"}
                        >
                          {layer.locked ? <FiLock /> : <FiUnlock />}
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <h2>Arrange selected</h2>
                <div className="ds-btn-grid">
                  <button type="button" className="ds-small-btn" disabled={!hasSelection} onClick={() => moveLayer("front")}>
                    <FiArrowUp /> To front
                  </button>
                  <button type="button" className="ds-small-btn" disabled={!hasSelection} onClick={() => moveLayer("forward")}>
                    <FiArrowUp /> Forward
                  </button>
                  <button type="button" className="ds-small-btn" disabled={!hasSelection} onClick={() => moveLayer("backward")}>
                    <FiArrowDown /> Backward
                  </button>
                  <button type="button" className="ds-small-btn" disabled={!hasSelection} onClick={() => moveLayer("back")}>
                    <FiArrowDown /> To back
                  </button>
                </div>
              </div>
            )}

            {activePanel === "page" && (
              <div className="ds-flyout-scroll">
                <h2>Page size</h2>
                <label className="ds-field">
                  <span>Preset</span>
                  <select
                    className="ds-select"
                    defaultValue=""
                    onChange={(event) => {
                      if (event.target.value) applyPreset(event.target.value);
                      event.target.value = "";
                    }}
                  >
                    <option value="" disabled>Select a page size</option>
                    {PAGE_PRESETS.map((preset) => (
                      <option key={preset.key} value={preset.key}>{preset.label}</option>
                    ))}
                  </select>
                </label>

                <div className="ds-two">
                  <label className="ds-field">
                    <span>Width (px)</span>
                    <input
                      className="ds-input"
                      type="number"
                      min="100"
                      max="5000"
                      value={pageWidth}
                      onChange={(event) => setPageWidth(event.target.value)}
                    />
                  </label>
                  <label className="ds-field">
                    <span>Height (px)</span>
                    <input
                      className="ds-input"
                      type="number"
                      min="100"
                      max="5000"
                      value={pageHeight}
                      onChange={(event) => setPageHeight(event.target.value)}
                    />
                  </label>
                </div>

                <button type="button" className="ds-wide-btn" onClick={() => applyPageSize(pageWidth, pageHeight)}>
                  Apply size
                </button>

                <div className="ds-toggle-gap" />

                <ToggleRow
                  label="Scale elements on resize"
                  description="Resize page contents along with the page"
                  checked={scaleOnResize}
                  onChange={setScaleOnResize}
                />

                <button type="button" className="ds-wide-btn" onClick={fitDesignToPage}>
                  <FiMaximize /> Fit design to page
                </button>

                <h2>Background</h2>
                <ColorChip label="Page color" value={toHexColor(pageColor)} onChange={applyPageColor} />

                <h2>Print guides</h2>

                <ToggleRow
                  label="Safe print area"
                  description="Dashed margin that stays inside the page"
                  checked={showSafeArea}
                  onChange={setShowSafeArea}
                />
                <ToggleRow
                  label="Bleed boundary"
                  description="Extra area printers trim after cutting"
                  checked={showBleed}
                  onChange={setShowBleed}
                />

                <div className="ds-margin-grid">
                  {["top", "right", "bottom", "left"].map((side) => (
                    <label className="ds-field" key={side}>
                      <span>{side.charAt(0).toUpperCase() + side.slice(1)} margin</span>
                      <input
                        className="ds-input"
                        type="number"
                        min="0"
                        max="500"
                        value={printMargins[side]}
                        onChange={(event) => updatePrintMargin(side, event.target.value)}
                      />
                    </label>
                  ))}
                </div>

                <label className="ds-field">
                  <span>Bleed size (px)</span>
                  <input
                    className="ds-input"
                    type="number"
                    min="0"
                    max="100"
                    value={bleedSize}
                    onChange={(event) => setBleedSize(clamp(event.target.value, 0, 100))}
                  />
                </label>

                {overflowCount > 0 ? (
                  <p className="ds-warning">
                    {overflowCount} element(s) may extend outside the page. Check position and size before exporting.
                  </p>
                ) : (
                  <p className="ds-ok">No obvious page overflow detected.</p>
                )}

                <p className="ds-help">
                  Guides are only visual aids. They are not saved in the layout or PDF.
                </p>
              </div>
            )}

            {activePanel === "view" && (
              <div className="ds-flyout-scroll">
                <h2>Canvas helpers</h2>

                <ToggleRow
                  label="Show grid"
                  description="Display guide lines over the page"
                  checked={showGrid}
                  onChange={setShowGrid}
                />
                <ToggleRow
                  label="Snap to grid"
                  description="Elements jump to the nearest grid line"
                  checked={snapToGridEnabled}
                  onChange={setSnapToGridEnabled}
                />

                {(showGrid || snapToGridEnabled) && (
                  <div className="ds-subcard">
                    <span className="ds-subcard-label">Grid size (px)</span>
                    <div className="ds-segmented">
                      {GRID_SPACINGS.map((spacing) => (
                        <button
                          key={spacing}
                          type="button"
                          className={gridSpacing === spacing ? "ds-segment-active" : ""}
                          onClick={() => setGridSpacing(spacing)}
                        >
                          {spacing}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <ToggleRow
                  label="Show rulers"
                  description="Pixel rulers on top and left of the page"
                  checked={showRulers}
                  onChange={setShowRulers}
                />

                <h2>Smart guides</h2>

                <ToggleRow
                  label="Smart snapping"
                  description="Align with page center and other elements"
                  checked={snapEnabled}
                  onChange={(value) => {
                    setSnapEnabled(value);
                    setAlignmentGuides({ x: [], y: [] });
                  }}
                />

                {snapEnabled && (
                  <div className="ds-subcard">
                    <span className="ds-subcard-label">
                      Snap distance <b>{snapTolerance} px</b>
                    </span>
                    <input
                      type="range"
                      min="2"
                      max="20"
                      step="1"
                      value={snapTolerance}
                      onChange={(event) => setSnapTolerance(Number(event.target.value))}
                    />
                  </div>
                )}
              </div>
            )}
          </aside>
        )}

        {/* Canvas area */}
        <main className="ds-canvas-area">
          <div className={`de-canvas-stage ${showRulers ? "de-canvas-stage-with-rulers" : ""}`}>
            {showRulers && (
              <>
                <div className="de-ruler-corner">PX</div>

                <DocumentRulers
                  orientation="horizontal"
                  length={Number(pageWidth)}
                  zoom={zoom}
                  scrollOffset={workspaceScroll.left - frameOffset.left}
                />

                <DocumentRulers
                  orientation="vertical"
                  length={Number(pageHeight)}
                  zoom={zoom}
                  scrollOffset={workspaceScroll.top - frameOffset.top}
                />
              </>
            )}

            <div
              ref={workspaceScrollRef}
              className="de-canvas-scroll"
              onScroll={handleWorkspaceScroll}
            >
              <div ref={canvasFrameRef} className="de-canvas-frame">
                <canvas ref={canvasElementRef} />

                <WorkspaceGrid
                  visible={showGrid}
                  spacing={gridSpacing}
                  zoom={zoom}
                  offsetX={0}
                  offsetY={0}
                />

                <SmartAlignmentGuides
                  guides={alignmentGuides}
                  pageWidth={Number(pageWidth)}
                  pageHeight={Number(pageHeight)}
                />

                <PrintLayoutGuides
                  pageWidth={Number(pageWidth)}
                  pageHeight={Number(pageHeight)}
                  zoom={zoom}
                  margins={printMargins}
                  bleed={bleedSize}
                  showSafeArea={showSafeArea}
                  showBleed={showBleed}
                />
              </div>
            </div>
          </div>

          {/* Bottom bar */}
          <div className="ds-bottom-bar">
            <span
              className="ds-shortcuts"
              title="Ctrl+S Save · Ctrl+Z Undo · Ctrl+Y Redo · Ctrl+D Duplicate · Delete Remove · Ctrl+0 Fit page · Ctrl+1 100% · +/- Zoom · Arrow keys Move · Shift+Arrow 10px"
            >
              Keyboard shortcuts
            </span>

            <span className="ds-context-spacer" />

            <ToolButton title="Zoom out" onClick={zoomOut}>
              <FiZoomOut />
            </ToolButton>

            <input
              className="ds-zoom-slider"
              type="range"
              min="25"
              max="200"
              step="5"
              value={Math.min(200, Math.max(25, zoomPercent))}
              onChange={(event) => setZoom(clampZoom(Number(event.target.value) / 100))}
              aria-label="Zoom"
            />

            <ToolButton title="Zoom in" onClick={zoomIn}>
              <FiZoomIn />
            </ToolButton>

            <span className="ds-zoom-value">{zoomPercent}%</span>

            <button type="button" className="ds-small-btn" onClick={fitPageToWorkspace}>
              Fit page
            </button>
            <button type="button" className="ds-small-btn" onClick={zoomTo100}>
              100%
            </button>
          </div>
        </main>

        {/* Right properties panel (only when something is selected) */}
        {hasSelection && (
          <aside className="ds-props">
            <h2>Position &amp; size</h2>

            <div className="ds-two">
              <label className="ds-field">
                <span>X</span>
                <input
                  className="ds-input"
                  type="number"
                  value={properties.left}
                  disabled={selectedIsLocked}
                  onChange={(event) => updateProperty("left", Number(event.target.value))}
                />
              </label>
              <label className="ds-field">
                <span>Y</span>
                <input
                  className="ds-input"
                  type="number"
                  value={properties.top}
                  disabled={selectedIsLocked}
                  onChange={(event) => updateProperty("top", Number(event.target.value))}
                />
              </label>
              <label className="ds-field">
                <span>Width</span>
                <input
                  className="ds-input"
                  type="number"
                  min="1"
                  value={properties.width}
                  disabled={selectedIsLocked}
                  onChange={(event) => resizeSelected("width", event.target.value)}
                />
              </label>
              <label className="ds-field">
                <span>Height</span>
                <input
                  className="ds-input"
                  type="number"
                  min="1"
                  value={properties.height}
                  disabled={selectedIsLocked}
                  onChange={(event) => resizeSelected("height", event.target.value)}
                />
              </label>
            </div>

            <label className="ds-field">
              <span>Rotation (°)</span>
              <input
                className="ds-input"
                type="number"
                min="-360"
                max="360"
                value={properties.angle}
                disabled={selectedIsLocked}
                onChange={(event) => updateProperty("angle", Number(event.target.value) || 0)}
              />
            </label>

            <h2>Align to page</h2>
            <div className="ds-align-row">
              <ToolButton title="Align left" disabled={selectedIsLocked} onClick={() => alignSelected("left")}><FiAlignLeft /></ToolButton>
              <ToolButton title="Center horizontally" disabled={selectedIsLocked} onClick={() => alignSelected("center")}><FiAlignCenter /></ToolButton>
              <ToolButton title="Align right" disabled={selectedIsLocked} onClick={() => alignSelected("right")}><FiAlignRight /></ToolButton>
              <ToolButton title="Align top" disabled={selectedIsLocked} onClick={() => alignSelected("top")}><FiArrowUp /></ToolButton>
              <ToolButton title="Center vertically" disabled={selectedIsLocked} onClick={() => alignSelected("middle")}><FiMove /></ToolButton>
              <ToolButton title="Align bottom" disabled={selectedIsLocked} onClick={() => alignSelected("bottom")}><FiArrowDown /></ToolButton>
            </div>

            <h2>Appearance</h2>
            <label className="ds-field">
              <span>Opacity ({Math.round(properties.opacity * 100)}%)</span>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={properties.opacity}
                disabled={selectedIsLocked}
                onChange={(event) => updateProperty("opacity", Number(event.target.value))}
              />
            </label>

            {!selectedIsImage && (
              <label className="ds-field">
                <span>Border width</span>
                <input
                  className="ds-input"
                  type="number"
                  min="0"
                  max="50"
                  value={properties.strokeWidth}
                  disabled={selectedIsLocked}
                  onChange={(event) => updateProperty("strokeWidth", clamp(event.target.value, 0, 50))}
                />
              </label>
            )}

            {selectedIsText && (
              <>
                <h2>Text</h2>
                <label className="ds-field">
                  <textarea
                    className="ds-input ds-textarea"
                    rows={3}
                    value={properties.text}
                    disabled={selectedIsLocked}
                    onChange={(event) => updateProperty("text", event.target.value)}
                  />
                </label>
              </>
            )}

            {selectedIsLocked && (
              <p className="ds-help">This element is locked. Click the lock icon in the top bar to edit it.</p>
            )}
          </aside>
        )}
      </div>

      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => addImageFromFile(event, false)}
      />
      <input
        ref={backgroundInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => addImageFromFile(event, true)}
      />

      {isCertificateSource && (
        <CertificateDataPreview
          design={design}
          getDesign={getCertificatePreviewDesign}
          open={certificatePreviewOpen}
          onClose={() => setCertificatePreviewOpen(false)}
        />
      )}

      {!isCertificateSource && design.documentType === "admissionForm" && (
        <AdmissionFormPreviewModal
          open={admissionPreviewOpen}
          onClose={() => setAdmissionPreviewOpen(false)}
          design={previewDesignSnapshot}
          getLayoutSnapshot={getPreviewLayoutSnapshot}
        />
      )}

      {!isCertificateSource && design.documentType === "paymentReceipt" && (
        <PaymentReceiptPreviewModal
          open={paymentPreviewOpen}
          onClose={() => setPaymentPreviewOpen(false)}
          design={previewDesignSnapshot}
          getLayoutSnapshot={getPreviewLayoutSnapshot}
        />
      )}

      {!isCertificateSource && design.documentType === "studentIdCard" && (
        <StudentIdCardPreviewModal
          open={studentIdCardPreviewOpen}
          onClose={() => setStudentIdCardPreviewOpen(false)}
          design={previewDesignSnapshot}
          getLayoutSnapshot={getPreviewLayoutSnapshot}
        />
      )}

      {!isCertificateSource && design.documentType === "hallTicket" && (
        <HallTicketPreviewModal
          open={hallTicketPreviewOpen}
          onClose={() => setHallTicketPreviewOpen(false)}
          design={previewDesignSnapshot}
          getLayoutSnapshot={getPreviewLayoutSnapshot}
        />
      )}
    </div>
  );
};

export default DocumentDesignEditor;