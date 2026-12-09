
import { StaticCanvas } from "fabric";

import {
  CUSTOM_PROPS,
  collectFontFamilies,
  ensureFontsLoaded,
  normalizeFabricJSON,
} from "../../pages/admin/certificate-designs/certificateCanvasUtils.js";

const MIN_CANVAS_SIZE = 100;
const MAX_CANVAS_SIZE = 5000;

const validateDimension = (value, label) => {
  const number = Number(value);

  if (
    !Number.isFinite(number) ||
    number < MIN_CANVAS_SIZE ||
    number > MAX_CANVAS_SIZE
  ) {
    throw new Error(
      `${label} must be between ${MIN_CANVAS_SIZE} and ${MAX_CANVAS_SIZE} pixels.`
    );
  }

  return Math.round(number);
};

/**
 * Validate and normalize a document's canvas dimensions.
 *
 * Expected:
 * {
 *   width: 1123,
 *   height: 794
 * }
 */
export const getDocumentCanvasSize = (canvas) => {
  if (!canvas || typeof canvas !== "object") {
    throw new Error("Document canvas configuration is required.");
  }

  return {
    width: validateDimension(canvas.width, "Canvas width"),
    height: validateDimension(canvas.height, "Canvas height"),
  };
};

/**
 * Serialize a Fabric canvas without editor zoom or viewport state.
 *
 * This keeps the saved design independent of the screen size and zoom.
 */
export const serializeDocumentCanvas = (canvas) => {
  if (!canvas || typeof canvas.toObject !== "function") {
    throw new Error("A valid Fabric canvas is required.");
  }

  const fabric = canvas.toObject(CUSTOM_PROPS);

  delete fabric.viewportTransform;
  delete fabric.zoom;

  return {
    fabric,
    backgroundColor: canvas.backgroundColor || "#ffffff",
  };
};

/**
 * Normalize saved Fabric JSON before restoring it.
 */
export const normalizeDocumentCanvas = (savedFabric) => {
  if (!savedFabric) {
    throw new Error("Saved document layout is missing.");
  }

  const normalized = normalizeFabricJSON(savedFabric);

  if (!Array.isArray(normalized.objects)) {
    throw new Error("Saved document layout is invalid.");
  }

  return normalized;
};

/**
 * Render a saved generic document layout to a Fabric StaticCanvas.
 *
 * Expected design shape:
 * {
 *   canvas: {
 *     width: 1123,
 *     height: 794
 *   },
 *   layout: {
 *     fabric: { objects: [] },
 *     backgroundColor: "#ffffff"
 *   }
 * }
 *
 * This generic renderer deliberately does not issue certificates,
 * generate QR verification codes, or retrieve student records.
 * Document-specific data resolution belongs to the document registry
 * and authorized data providers introduced in later phases.
 */
export const renderDocumentCanvas = async ({
  canvasElement,
  design,
  retina = true,
} = {}) => {
  if (!canvasElement || typeof canvasElement.getContext !== "function") {
    throw new Error("A valid canvas HTML element is required.");
  }

  if (!design || typeof design !== "object") {
    throw new Error("Document design is required.");
  }

  const size = getDocumentCanvasSize(design.canvas);
  const layout = design.layout;

  if (!layout || !layout.fabric) {
    throw new Error("This document design does not contain a saved layout.");
  }

  const fabricJSON = normalizeDocumentCanvas(layout.fabric);
  const backgroundColor = layout.backgroundColor || "#ffffff";

  const canvas = new StaticCanvas(canvasElement, {
    width: size.width,
    height: size.height,
    backgroundColor,
    renderOnAddRemove: false,
    enableRetinaScaling: Boolean(retina),
  });

  try {
    await ensureFontsLoaded(collectFontFamilies(fabricJSON));

    await canvas.loadFromJSON(fabricJSON);

    canvas.backgroundColor = backgroundColor;
    canvas.setViewportTransform([1, 0, 0, 1, 0, 0]);

    canvas.getObjects().forEach((object) => {
      object.setCoords();
    });

    canvas.renderAll();

    return {
      canvas,
      width: size.width,
      height: size.height,
      warnings: [],
    };
  } catch (error) {
    canvas.dispose();
    throw error;
  }
};

/**
 * Dispose a rendered document canvas safely.
 */
export const disposeDocumentCanvas = (canvas) => {
  if (canvas && typeof canvas.dispose === "function") {
    canvas.dispose();
  }
};
