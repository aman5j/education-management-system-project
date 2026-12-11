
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
  FiArrowLeft,
  FiAlignCenter,
  FiAlignLeft,
  FiAlignRight,
  FiArrowDown,
  FiArrowUp,
  FiBold,
  FiCopy,
  FiDownload,
  FiEye,
  FiEyeOff,
  FiImage,
  FiLock,
  FiMaximize,
  FiMinus,
  FiMove,
  FiRotateCcw,
  FiRotateCw,
  FiSave,
  FiSquare,
  FiTrash2,
  FiType,
  FiUnlock,
  FiZoomIn,
  FiZoomOut,
} from "react-icons/fi";

import documentDesignService from "../../../services/documentDesignService";
import certificateDesignService from "../../../services/certificateDesignService";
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

const readFileAsDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Unable to read the selected image."));
    reader.readAsDataURL(file);
  });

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
  const [workspaceSize, setWorkspaceSize] = useState({
    width: 0,
    height: 0,
  });
  const [frameOffset, setFrameOffset] = useState({
    left: 0,
    top: 0,
  });
  const [workspaceScroll, setWorkspaceScroll] = useState({
    left: 0,
    top: 0,
  });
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
  const [studentIdCardPreviewOpen, setStudentIdCardPreviewOpen] =
    useState(false);
  const [hallTicketPreviewOpen, setHallTicketPreviewOpen] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [canvasReady, setCanvasReady] = useState(false);
  const [selectedObject, setSelectedObject] = useState(null);
  const [, setSelectedIndex] = useState(-1);
  const [zoom, setZoom] = useState(0.65);
  const [dirty, setDirty] = useState(false);
  const [activeTab, setActiveTab] = useState("elements");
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
  const [alignmentGuides, setAlignmentGuides] = useState({
    x: [],
    y: [],
  });
  const [properties, setProperties] = useState(DEFAULT_PROPERTIES);

  const getPreviewLayoutSnapshot = useCallback(() => {
    const canvas = canvasRef.current;
    return canvas ? serializeDocumentCanvas(canvas) : null;
  }, []);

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
      objects.map((object, index) => ({
        id: object.__studioLayerId || `${index}-${object.type || "object"}`,
        object,
        index,
        name: getObjectName(object, index),
        visible: object.visible !== false,
        locked: isObjectLocked(object),
      })).reverse()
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
    const nextHistory = historyRef.current.slice(
      0,
      historyIndexRef.current + 1
    );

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

  const selectObject = useCallback((object) => {
    const canvas = canvasRef.current;
    if (!canvas || !object) return;

    if (object.studioHidden) return;

    canvas.setActiveObject(object);
    canvas.requestRenderAll();
    refreshSelection();
  }, [refreshSelection]);


const handleObjectMoving = useCallback((event) => {
  const canvas = canvasRef.current;
  const target = event?.target;

  if (!canvas || !target || isObjectLocked(target)) return;

  // Both snapping systems can work independently.
  if (!snapEnabled && !snapToGridEnabled) {
    setAlignmentGuides({ x: [], y: [] });
    return;
  }

  let snapX = null;
  let snapY = null;

  if (snapEnabled) {
    const pageWidth = canvas.getWidth();
    const pageHeight = canvas.getHeight();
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
      { value: pageWidth / 2 },
      { value: pageWidth },
      ...otherObjects.flatMap((bounds) => [
        { value: bounds.left },
        { value: bounds.left + bounds.width / 2 },
        { value: bounds.left + bounds.width },
      ]),
    ];

    const yCandidates = [
      { value: 0 },
      { value: pageHeight / 2 },
      { value: pageHeight },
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
            best = {
              difference,
              distance,
              guide: candidate.value,
            };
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

  // Grid snapping works independently of smart alignment.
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
}, [
  snapEnabled,
  snapTolerance,
  snapToGridEnabled,
  gridSpacing,
]);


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
          canvas.backgroundColor =
            design.layout?.backgroundColor || "#ffffff";
          canvas.getObjects().forEach((object) => object.setCoords());
          canvas.renderAll();
        }

        if (!active) return;

        historyRef.current = [
          JSON.stringify(canvas.toObject(CUSTOM_PROPERTIES)),
        ];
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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !canvasReady) return;

    const logicalWidth = Number(pageWidth) || canvas.getWidth() || 794;
    const logicalHeight = Number(pageHeight) || canvas.getHeight() || 1123;
    const displayWidth = Math.max(1, Math.round(logicalWidth * zoom));
    const displayHeight = Math.max(1, Math.round(logicalHeight * zoom));

    canvas.setZoom(1);
    canvas.setDimensions(
      {
        width: `${displayWidth}px`,
        height: `${displayHeight}px`,
      },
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
        setFrameOffset({
          left: frame.offsetLeft,
          top: frame.offsetTop,
        });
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

  useEffect(() => {
    if (
      !canvasReady ||
      !design?.id ||
      workspaceSize.width <= 0 ||
      workspaceSize.height <= 0
    ) {
      return;
    }

    if (autoFittedDesignIdRef.current === String(design.id)) {
      return;
    }

    autoFittedDesignIdRef.current = String(design.id);

    const initialZoom = getFitZoom({
      workspaceWidth: workspaceSize.width,
      workspaceHeight: workspaceSize.height,
      pageWidth: Number(pageWidth) || 794,
      pageHeight: Number(pageHeight) || 1123,
      padding: 48,
    });

    setZoom(initialZoom);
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

    object.__studioLayerId =
      `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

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
        EXTRA_IMAGE_TOKEN_SIZES[field.token] ||
        { width: 160, height: 110 };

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
      fontSize: field.kind === "image" ? 15 : 20,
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

  const addText = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    addObject(
      new IText("Double-click to edit", {
        left: canvas.getWidth() / 2 - 150,
        top: canvas.getHeight() / 2 - 20,
        width: 300,
        fontFamily: "Arial",
        fontSize: 28,
        fill: "#172033",
        textAlign: "center",
        originX: "left",
        originY: "top",
      }),
      "Text"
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
      new Line(
        [centerX - 120, centerY, centerX + 120, centerY],
        {
          stroke: "#334155",
          strokeWidth: 3,
          selectable: true,
        }
      ),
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

      const scale = Math.min(
        maxWidth / image.width,
        maxHeight / image.height
      );

      image.set({
        left: asBackground ? 0 : 60,
        top: asBackground ? 0 : 60,
        scaleX: scale,
        scaleY: scale,
        selectable: !asBackground,
        evented: !asBackground,
        studioName: asBackground ? "Background image" : "Image",
      });

      image.__studioLayerId =
        `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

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

      clone.__studioLayerId =
        `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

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

    const width = canvas.getWidth();
    const height = canvas.getHeight();
    const objectWidth = active.getScaledWidth();
    const objectHeight = active.getScaledHeight();

    if (alignment === "left") active.set("left", 0);
    if (alignment === "center") {
      active.set("left", (width - objectWidth) / 2);
    }
    if (alignment === "right") {
      active.set("left", width - objectWidth);
    }
    if (alignment === "top") active.set("top", 0);
    if (alignment === "middle") {
      active.set("top", (height - objectHeight) / 2);
    }
    if (alignment === "bottom") {
      active.set("top", height - objectHeight);
    }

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

    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width < MIN_PAGE_SIZE ||
      height < MIN_PAGE_SIZE
    ) {
      setError("Page dimensions must be between 100 and 5000 pixels.");
      return;
    }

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

    setPrintMargins((current) => ({
      ...current,
      [side]: nextValue,
    }));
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

    const nextZoom = getFitZoom({
      workspaceWidth: liveWidth,
      workspaceHeight: liveHeight,
      pageWidth: Number(pageWidth),
      pageHeight: Number(pageHeight),
      padding: 48,
    });

    setZoom(nextZoom);

    if (scrollElement) {
      scrollElement.scrollTo({
        left: 0,
        top: 0,
        behavior: "smooth",
      });
    }
  };

  const zoomIn = () => {
    setZoom((current) => clampZoom(current + 0.1));
  };

  const zoomOut = () => {
    setZoom((current) => clampZoom(current - 0.1));
  };

  const zoomTo100 = () => {
    setZoom(1);
  };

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
          throw new Error(
            "The design is larger than 8 MB. Please use smaller images."
          );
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
          orientation: canvas.getWidth() >= canvas.getHeight()
            ? "landscape"
            : "portrait",
          canvas: {
            width: canvas.getWidth(),
            height: canvas.getHeight(),
          },
          layout,
        };

        const serializedSize = new Blob([JSON.stringify(payload)]).size;

        if (serializedSize > 8 * 1024 * 1024) {
          throw new Error(
            "The design is larger than 8 MB. Please use smaller images."
          );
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
    if (dirty && !window.confirm(
      "You have unsaved changes. Leave this editor without saving?"
    )) {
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

// useEffect(() => {
//   actionsRef.current = {
//     saveDesign,
//     undo,
//     redo,
//     deleteSelected,
//     duplicateSelected,
//     nudgeSelected,
//   };
// }, [
//   saveDesign,
//   undo,
//   redo,
//   deleteSelected,
//   duplicateSelected,
//   nudgeSelected,
// ]);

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
          actions.nudgeSelected?.(
            shortcut.direction,
            shortcut.distance
          );
          break;

        default:
          break;
      }
    };

    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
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
        <button type="button" onClick={() => navigate("/admin/document-studio")}>
          Back to Document Studio
        </button>
      </div>
    );
  }

  const selectedIsText = typeof selectedObject?.text === "string";
  const selectedIsLocked = isObjectLocked(selectedObject);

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
              {design.documentType} ·{" "}
              {pageWidth} ×{" "}
              {pageHeight} px
              {dirty ? " · Unsaved changes" : ""}
            </p>
          </div>
        </div>

        <div className="document-editor-header-actions">
          {!isCertificateSource && design.documentType === "admissionForm" && (
            <button
              type="button"
              className="de-secondary-button"
              onClick={() => setAdmissionPreviewOpen(true)}
              disabled={!canvasReady}
              title="Preview this Admission Form layout with real institute admission data"
            >
              <FiEye />
              Preview with Data
            </button>
          )}

          {!isCertificateSource && design.documentType === "paymentReceipt" && (
            <button
              type="button"
              className="de-secondary-button"
              onClick={() => setPaymentPreviewOpen(true)}
              disabled={!canvasReady}
              title="Preview this Payment Receipt layout with real verified payment data"
            >
              <FiEye />
              Preview with Data
            </button>
          )}

          {!isCertificateSource && design.documentType === "studentIdCard" && (
            <button
              type="button"
              className="de-secondary-button"
              onClick={() => setStudentIdCardPreviewOpen(true)}
              disabled={!canvasReady}
              title="Preview this Student ID Card layout with real institute student data"
            >
              <FiEye />
              Preview with Data
            </button>
          )}

          {!isCertificateSource && design.documentType === "hallTicket" && (
            <button
              type="button"
              className="de-secondary-button"
              onClick={() => setHallTicketPreviewOpen(true)}
              disabled={!canvasReady}
              title="Preview this Hall Ticket layout with real Active hall ticket data"
            >
              <FiEye />
              Preview with Data
            </button>
          )}

          <button
            type="button"
            className="de-secondary-button"
            onClick={downloadPdf}
            disabled={!canvasReady || exporting}
            title={
              isCertificateSource
                ? "Download certificate layout PDF"
                : "Export layout/template PDF only (for a filled record, use Preview with Data or download from Admissions/Payments)"
            }
          >
            <FiDownload />
            {exporting
              ? "Preparing PDF..."
              : isCertificateSource
                ? "Download PDF"
                : "Download Template PDF"}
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
          <span>{error}</span>
          <button type="button" onClick={() => setError("")}>×</button>
        </div>
      )}

      {success && (
        <div className="de-alert de-alert-success" role="status">
          <span>{success}</span>
          <button type="button" onClick={() => setSuccess("")}>×</button>
        </div>
      )}

      <div className="document-editor-toolbar">
        <div className="de-toolbar-group">
          <button type="button" onClick={undo} disabled={!historyState.canUndo} title="Undo (Ctrl+Z)">
            <FiRotateCcw /> Undo
          </button>
          <button type="button" onClick={redo} disabled={!historyState.canRedo} title="Redo (Ctrl+Y)">
            <FiRotateCw /> Redo
          </button>
          <span className="de-toolbar-separator" />
          <button type="button" onClick={duplicateSelected} disabled={!selectedObject || selectedIsLocked} title="Duplicate (Ctrl+D)">
            <FiCopy /> Duplicate
          </button>
          <button type="button" onClick={deleteSelected} disabled={!selectedObject || selectedIsLocked} title="Delete">
            <FiTrash2 /> Delete
          </button>
        </div>

        <div className="de-toolbar-group">
          <button type="button" onClick={() => alignSelected("left")} disabled={!selectedObject} title="Align left">
            <FiAlignLeft />
          </button>
          <button type="button" onClick={() => alignSelected("center")} disabled={!selectedObject} title="Center horizontally">
            <FiAlignCenter />
          </button>
          <button type="button" onClick={() => alignSelected("right")} disabled={!selectedObject} title="Align right">
            <FiAlignRight />
          </button>
          <button type="button" onClick={() => alignSelected("middle")} disabled={!selectedObject} title="Center vertically">
            <FiMove />
          </button>
          <span className="de-toolbar-separator" />
          <button type="button" onClick={() => moveLayer("front")} disabled={!selectedObject} title="Bring to front">
            <FiArrowUp />
          </button>
          <button type="button" onClick={() => moveLayer("back")} disabled={!selectedObject} title="Send to back">
            <FiArrowDown />
          </button>
        </div>

        <div className="de-toolbar-group de-zoom-toolbar">
          <button type="button" onClick={zoomOut} title="Zoom out">
            <FiZoomOut />
          </button>

          <span>{Math.round(zoom * 100)}%</span>

          <button type="button" onClick={zoomIn} title="Zoom in">
            <FiZoomIn />
          </button>

          <select
            aria-label="Custom zoom"
            value={Math.round(zoom * 100)}
            onChange={(event) => setZoom(clampZoom(Number(event.target.value) / 100))}
          >
            {[25, 50, 75, 100, 125, 150, 175, 200].map((value) => (
              <option key={value} value={value}>
                {value}%
              </option>
            ))}
          </select>

          <button type="button" onClick={fitPageToWorkspace}>
            Fit page
          </button>

          <button type="button" onClick={zoomTo100}>
            100%
          </button>
        </div>
      </div>

      <div className="document-editor-workspace">
        <aside className="de-tool-panel">
          <div className="de-tabs" role="tablist" aria-label="Editor tools">
            {[
              ["elements", "Elements"],
              ["layers", "Layers"],
              ["page", "Page"],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={activeTab === key}
                className={activeTab === key ? "de-tab de-tab-active" : "de-tab"}
                onClick={() => setActiveTab(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {activeTab === "elements" && (
            <div className="de-panel-content">
              <h2>Add elements</h2>
              <button type="button" onClick={addText} disabled={!canvasReady}>
                <FiType /> Add Text
              </button>
              <button type="button" onClick={addRectangle} disabled={!canvasReady}>
                <FiSquare /> Rectangle
              </button>
              <button type="button" onClick={addCircle} disabled={!canvasReady}>
                <span className="de-circle-icon" /> Circle
              </button>
              <button type="button" onClick={addLine} disabled={!canvasReady}>
                <FiMinus /> Line
              </button>
              <button type="button" onClick={() => imageInputRef.current?.click()} disabled={!canvasReady}>
                <FiImage /> Add Image
              </button>
              <button type="button" onClick={() => backgroundInputRef.current?.click()} disabled={!canvasReady}>
                <FiImage /> Background Image
              </button>

              <DynamicFieldLibrary
                documentType={design?.documentType}
                onAddField={addDynamicField}
                disabled={!canvasReady}
              />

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

              <div className="de-panel-divider" />

              <h2>History</h2>
              <button type="button" onClick={undo} disabled={!historyState.canUndo}>
                <FiRotateCcw /> Undo
              </button>
              <button type="button" onClick={redo} disabled={!historyState.canRedo}>
                <FiRotateCw /> Redo
              </button>

              <div className="de-panel-divider" />

              <h2>Canvas view</h2>
              <label className="de-check-row">
                <input type="checkbox" checked={showGrid} onChange={(event) => setShowGrid(event.target.checked)} />
                Show grid
              </label>

              <label>
                Grid spacing
                <select
                  value={gridSpacing}
                  onChange={(event) => setGridSpacing(Number(event.target.value))}
                >
                  {GRID_SPACINGS.map((spacing) => (
                    <option key={spacing} value={spacing}>
                      {spacing} px
                    </option>
                  ))}
                </select>
              </label>

              <label className="de-check-row">
                <input
                  type="checkbox"
                  checked={snapToGridEnabled}
                  onChange={(event) => setSnapToGridEnabled(event.target.checked)}
                />
                Snap to grid
              </label>
              <label className="de-check-row">
                <input type="checkbox" checked={showRulers} onChange={(event) => setShowRulers(event.target.checked)} />
                Show rulers
              </label>
              
              <label className="de-check-row">
                <input
                  type="checkbox"
                  checked={snapEnabled}
                  onChange={(event) => {
                    setSnapEnabled(event.target.checked);
                    setAlignmentGuides({ x: [], y: [] });
                  }}
                />
                Smart snapping
              </label>

              <label className="de-snap-tolerance">
                Snap tolerance: {snapTolerance} px
                <input
                  type="range"
                  min="2"
                  max="20"
                  step="1"
                  value={snapTolerance}
                  onChange={(event) => setSnapTolerance(Number(event.target.value))}
                />
              </label>

              <p className="de-help-text">
                Grid, rulers and snap controls are workspace settings. Smart snapping guides will be added in the next refinement.
              </p>
            </div>
          )}

          {activeTab === "layers" && (
            <div className="de-panel-content">
              <div className="de-layer-heading">
                <h2>Layers</h2>
                <span>{layers.length}</span>
              </div>

              {!layers.length ? (
                <p className="de-help-text">Add an element to see it here.</p>
              ) : (
                <div className="de-layer-list">
                  {layers.map((layer) => (
                    <div
                      key={layer.id}
                      className={`de-layer-item ${selectedObject === layer.object ? "de-layer-selected" : ""}`}
                    >
                      <button
                        type="button"
                        className="de-layer-select"
                        onClick={() => selectLayer(layer.object)}
                        title={layer.name}
                      >
                        <span>{layer.name}</span>
                      </button>
                      <button
                        type="button"
                        className="de-layer-icon-button"
                        onClick={() => toggleLayerVisibility(layer.object)}
                        title={layer.visible ? "Hide layer" : "Show layer"}
                      >
                        {layer.visible ? <FiEye /> : <FiEyeOff />}
                      </button>
                      <button
                        type="button"
                        className="de-layer-icon-button"
                        onClick={() => {
                          const canvas = canvasRef.current;
                          if (!canvas) return;
                          applyObjectLockState(
                            layer.object,
                            !isObjectLocked(layer.object)
                          );
                          canvas.discardActiveObject();
                          canvas.requestRenderAll();
                          refreshLayers();
                          saveHistory();
                        }}
                        title={layer.locked ? "Unlock layer" : "Lock layer"}
                      >
                        {layer.locked ? <FiLock /> : <FiUnlock />}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="de-panel-divider" />
              <h2>Arrange selected</h2>
              <button type="button" onClick={() => moveLayer("front")} disabled={!selectedObject}>
                <FiArrowUp /> Bring to front
              </button>
              <button type="button" onClick={() => moveLayer("forward")} disabled={!selectedObject}>
                <FiArrowUp /> Bring forward
              </button>
              <button type="button" onClick={() => moveLayer("backward")} disabled={!selectedObject}>
                <FiArrowDown /> Send backward
              </button>
              <button type="button" onClick={() => moveLayer("back")} disabled={!selectedObject}>
                <FiArrowDown /> Send to back
              </button>
            </div>
          )}

          {activeTab === "page" && (
            <div className="de-panel-content">
              <h2>Page setup</h2>
              <label>
                Page preset
                <select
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

              <div className="de-two-fields">
                <label>
                  Width (px)
                  <input
                    type="number"
                    min="100"
                    max="5000"
                    value={pageWidth}
                    onChange={(event) => setPageWidth(event.target.value)}
                  />
                </label>
                <label>
                  Height (px)
                  <input
                    type="number"
                    min="100"
                    max="5000"
                    value={pageHeight}
                    onChange={(event) => setPageHeight(event.target.value)}
                  />
                </label>
              </div>

              <button
                type="button"
                className="de-wide-button"
                onClick={() => applyPageSize(pageWidth, pageHeight)}
              >
                Apply custom size
              </button>

              <label className="de-check-row">
                <input type="checkbox" checked={scaleOnResize} onChange={(event) => setScaleOnResize(event.target.checked)} />
                Scale elements when resizing
              </label>

              <label>
                Page background
                <input
                  type="color"
                  value={pageColor}
                  onChange={(event) => applyPageColor(event.target.value)}
                />
              </label>

              <button type="button" className="de-wide-button" onClick={fitDesignToPage}>
                <FiMaximize /> Fit design to page
              </button>

              <div className="de-panel-divider" />

              <h2>Print layout guides</h2>

              <label className="de-check-row">
                <input
                  type="checkbox"
                  checked={showSafeArea}
                  onChange={(event) => setShowSafeArea(event.target.checked)}
                />
                Show safe print area
              </label>

              <label className="de-check-row">
                <input
                  type="checkbox"
                  checked={showBleed}
                  onChange={(event) => setShowBleed(event.target.checked)}
                />
                Show bleed boundary
              </label>

              <h2>Safe margins (px)</h2>

              <div className="de-margin-grid">
                {["top", "right", "bottom", "left"].map((side) => (
                  <label key={side}>
                    {side.charAt(0).toUpperCase() + side.slice(1)}
                    <input
                      type="number"
                      min="0"
                      max="500"
                      value={printMargins[side]}
                      onChange={(event) =>
                        updatePrintMargin(side, event.target.value)
                      }
                    />
                  </label>
                ))}
              </div>

              {(() => {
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

                return overflowCount > 0 ? (
                  <p className="de-print-warning">
                    {overflowCount} element(s) may extend outside the page boundary.
                    Check their position and size before exporting.
                  </p>
                ) : (
                  <p className="de-print-info">
                    No obvious page overflow detected.
                  </p>
                );
              })()}

              <label>
                Bleed size (px)
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={bleedSize}
                  onChange={(event) =>
                    setBleedSize(clamp(event.target.value, 0, 100))
                  }
                />
              </label>

              <div className="de-print-guide-legend">
                <span>
                  <i className="de-print-guide-swatch de-print-guide-swatch-safe" />
                  Safe area
                </span>
                <span>
                  <i className="de-print-guide-swatch de-print-guide-swatch-bleed" />
                  Bleed boundary
                </span>
              </div>

              <p className="de-help-text">
                These are visual design guides only. They are not included in saved
                layouts or exported PDFs. Confirm actual print bleed requirements
                with your printer.
              </p>

              <p className="de-help-text">
                The page dimensions are saved with the design. PDF export uses the page dimensions.
              </p>
            </div>
          )}
        </aside>

        <main className="de-canvas-area">
        <div
            className={`de-canvas-stage ${
            showRulers ? "de-canvas-stage-with-rulers" : ""
            }`}
        >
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

        <div className="de-canvas-statusbar">
            <span>
            {pageWidth} × {pageHeight} px
            </span>

            <span>
            Zoom: {Math.round(zoom * 100)}%
            </span>

            <span>
              Ctrl + S: Save · Ctrl + Z: Undo · Ctrl + Y: Redo ·
              Ctrl + D: Duplicate · Delete: Remove ·
              Ctrl + 0 / Home: Fit page · Ctrl + 1: 100% ·
              + / -: Zoom · Arrow keys: Move · Shift + Arrow: 10 px
            </span>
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
              <div className="de-selected-object-heading">
                <strong>{selectedObject.studioName || "Selected element"}</strong>
                {selectedIsLocked && <span>Locked</span>}
              </div>

              {selectedIsText && (
                <>
                  <label>
                    Text content
                    <textarea
                      rows={3}
                      value={properties.text}
                      disabled={selectedIsLocked}
                      onChange={(event) => updateProperty("text", event.target.value)}
                    />
                  </label>

                  <label>
                    Font family
                    <select
                      value={properties.fontFamily}
                      disabled={selectedIsLocked}
                      onChange={(event) => updateProperty("fontFamily", event.target.value)}
                    >
                      {!FONT_FAMILIES.includes(properties.fontFamily) &&
                        properties.fontFamily && (
                          <option value={properties.fontFamily}>
                            {properties.fontFamily}
                          </option>
                        )}
                      {FONT_FAMILIES.map((font) => (
                        <option key={font} value={font}>{font}</option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Font size
                    <input
                      type="number"
                      min="8"
                      max="300"
                      value={properties.fontSize}
                      disabled={selectedIsLocked}
                      onChange={(event) => updateProperty("fontSize", clamp(event.target.value, 8, 300))}
                    />
                  </label>

                  <div className="de-format-buttons">
                    <button
                      type="button"
                      className={properties.fontWeight === "bold" ? "de-format-active" : ""}
                      disabled={selectedIsLocked}
                      onClick={() => updateProperty("fontWeight", properties.fontWeight === "bold" ? "normal" : "bold")}
                      title="Bold"
                    >
                      <FiBold />
                    </button>
                    <button
                      type="button"
                      className={properties.fontStyle === "italic" ? "de-format-active" : ""}
                      disabled={selectedIsLocked}
                      onClick={() => updateProperty("fontStyle", properties.fontStyle === "italic" ? "normal" : "italic")}
                      title="Italic"
                    >
                      <span className="de-italic-letter">I</span>
                    </button>
                    <button
                      type="button"
                      className={properties.underline ? "de-format-active" : ""}
                      disabled={selectedIsLocked}
                      onClick={() => updateProperty("underline", !properties.underline)}
                      title="Underline"
                    >
                      <span className="de-underlined-letter">U</span>
                    </button>
                  </div>

                  <label>
                    Text alignment
                    <select
                      value={properties.textAlign}
                      disabled={selectedIsLocked}
                      onChange={(event) => updateProperty("textAlign", event.target.value)}
                    >
                      <option value="left">Left</option>
                      <option value="center">Center</option>
                      <option value="right">Right</option>
                      <option value="justify">Justify</option>
                    </select>
                  </label>
                </>
              )}

              <div className="de-two-fields">
                <label>
                  X position
                  <input
                    type="number"
                    value={properties.left}
                    disabled={selectedIsLocked}
                    onChange={(event) => updateProperty("left", Number(event.target.value))}
                  />
                </label>
                <label>
                  Y position
                  <input
                    type="number"
                    value={properties.top}
                    disabled={selectedIsLocked}
                    onChange={(event) => updateProperty("top", Number(event.target.value))}
                  />
                </label>
              </div>

              <div className="de-two-fields">
                <label>
                  Width
                  <input
                    type="number"
                    min="1"
                    value={properties.width}
                    disabled={selectedIsLocked}
                    onChange={(event) => {
                      const object = canvasRef.current?.getActiveObject();
                      if (!object) return;
                      const nextWidth = Math.max(1, Number(event.target.value) || 1);
                      const scale = nextWidth / Math.max(1, object.width || 1);
                      object.set("scaleX", scale);
                      object.setCoords();
                      canvasRef.current.requestRenderAll();
                      refreshSelection();
                      saveHistory();
                    }}
                  />
                </label>
                <label>
                  Height
                  <input
                    type="number"
                    min="1"
                    value={properties.height}
                    disabled={selectedIsLocked}
                    onChange={(event) => {
                      const object = canvasRef.current?.getActiveObject();
                      if (!object) return;
                      const nextHeight = Math.max(1, Number(event.target.value) || 1);
                      const scale = nextHeight / Math.max(1, object.height || 1);
                      object.set("scaleY", scale);
                      object.setCoords();
                      canvasRef.current.requestRenderAll();
                      refreshSelection();
                      saveHistory();
                    }}
                  />
                </label>
              </div>

              <label>
                Rotation (degrees)
                <input
                  type="number"
                  min="-360"
                  max="360"
                  value={properties.angle}
                  disabled={selectedIsLocked}
                  onChange={(event) => updateProperty("angle", Number(event.target.value) || 0)}
                />
              </label>

              <label>
                Fill color
                <input
                  type="color"
                  value={/^#[0-9a-f]{6}$/i.test(properties.fill) ? properties.fill : "#172033"}
                  disabled={selectedIsLocked}
                  onChange={(event) => updateProperty("fill", event.target.value)}
                />
              </label>

              <label>
                Border color
                <input
                  type="color"
                  value={/^#[0-9a-f]{6}$/i.test(properties.stroke) ? properties.stroke : "#000000"}
                  disabled={selectedIsLocked}
                  onChange={(event) => updateProperty("stroke", event.target.value)}
                />
              </label>

              <label>
                Border width
                <input
                  type="number"
                  min="0"
                  max="50"
                  value={properties.strokeWidth}
                  disabled={selectedIsLocked}
                  onChange={(event) => updateProperty("strokeWidth", clamp(event.target.value, 0, 50))}
                />
              </label>

              <label>
                Opacity ({Math.round(properties.opacity * 100)}%)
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

              <div className="de-property-actions">
                <button type="button" onClick={toggleLock}>
                  {selectedIsLocked ? <FiUnlock /> : <FiLock />}
                  {selectedIsLocked ? "Unlock" : "Lock"}
                </button>
                <button type="button" onClick={duplicateSelected} disabled={selectedIsLocked}>
                  <FiCopy /> Duplicate
                </button>
                <button type="button" className="de-delete-button" onClick={deleteSelected} disabled={selectedIsLocked}>
                  <FiTrash2 /> Delete
                </button>
              </div>

              <p className="de-help-text">
                Select a layer to edit it. Locked layers cannot be moved or changed until unlocked.
              </p>
            </>
          )}
        </aside>
      </div>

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
