/**
 * Shared helpers for the certificate editor and the student-data preview.
 *
 * Why this file exists:
 *  - The editor, the preview and the PNG export must all render a design the
 *    SAME way. Before, each had its own copy of the logic and they drifted.
 *  - Editor zoom is a screen setting only. It is never stored in the design.
 */
import {
  FabricImage,
  Rect,
  StaticCanvas,
  Textbox,
  classRegistry,
} from "fabric";
import QRCode from "qrcode";

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

export const LANDSCAPE = { width: 1123, height: 794 };
export const PORTRAIT = { width: 794, height: 1123 };

// Fabric only saves its default properties. These extra ones must be listed
// or they are lost on save (dynamic field info, locks, etc.).
export const CUSTOM_PROPS = [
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

// Image fields are placed as resizable boxes. The size here is the default.
export const IMAGE_TOKEN_SIZES = {
  "{{institute.logo}}": { width: 180, height: 110 },
  "{{institute.controllerSignature}}": { width: 180, height: 80 },
  "{{institute.ownerSignature}}": { width: 180, height: 80 },
  "{{student.photo}}": { width: 120, height: 150 },
  "{{student.signature}}": { width: 160, height: 70 },
  "{{certificate.qr}}": { width: 140, height: 140 },
};

// The design stores only a placeholder box with this token.
// The real QR is drawn at render time from the certificate's verification URL.
export const QR_TOKEN = "{{certificate.qr}}";
const QR_URL_TOKEN = "{{certificate.verificationUrl}}";
const QR_PREVIEW_TEXT = "PREVIEW-ONLY-NOT-A-VALID-CERTIFICATE";

export const buildQrDataUrl = (text) =>
  QRCode.toDataURL(text, {
    errorCorrectionLevel: "M",
    margin: 2,
    scale: 12,
    color: { dark: "#000000", light: "#ffffff" },
  });

export const isImageToken = (token) =>
  Object.prototype.hasOwnProperty.call(IMAGE_TOKEN_SIZES, token);

export const hasToken = (text) =>
  typeof text === "string" && /\{\{[a-zA-Z0-9_.]+\}\}/.test(text);

/* ------------------------------------------------------------------ */
/* Image placeholder (a dashed box that is replaced by a real image)   */
/* ------------------------------------------------------------------ */

export class ImagePlaceholder extends Rect {
  static type = "ImagePlaceholder";

  _render(ctx) {
    super._render(ctx);

    ctx.save();
    // Keep the label undistorted when the box is stretched.
    ctx.scale(1 / (this.scaleX || 1), 1 / (this.scaleY || 1));
    ctx.fillStyle = "#1d4ed8";
    ctx.font = "600 14px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(this.dynamicFieldLabel || "Image", 0, 0);
    ctx.restore();
  }
}

classRegistry.setClass(ImagePlaceholder, "ImagePlaceholder");

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

export const slugify = (value, fallback = "certificate") =>
  String(value || fallback)
    .trim()
    .replace(/[^a-z0-9-_]+/gi, "_")
    .replace(/^_+|_+$/g, "") || fallback;

export const getDesignSize = (design) => {
  const width = Number(design?.canvas?.width);
  const height = Number(design?.canvas?.height);

  if (width > 0 && height > 0) return { width, height };

  return design?.orientation === "portrait" ? PORTRAIT : LANDSCAPE;
};

/** Serialize a canvas WITHOUT any editor zoom/pan. */
export const serializeCanvas = (canvas) => {
  const json = canvas.toObject(CUSTOM_PROPS);

  delete json.viewportTransform;
  delete json.zoom;

  return json;
};

/** Clone saved JSON and strip anything that depends on the editor screen. */
export const normalizeFabricJSON = (saved) => {
  let json;
  if (typeof saved === "string") {
    json = JSON.parse(saved);
  } else if (typeof structuredClone === "function") {
    try {
      json = structuredClone(saved);
    } catch {
      json = JSON.parse(JSON.stringify(saved));
    }
  } else {
    json = JSON.parse(JSON.stringify(saved));
  }

  delete json.viewportTransform;
  delete json.zoom;

  return json;
};

/* ------------------------------------------------------------------ */
/* Fonts                                                               */
/* ------------------------------------------------------------------ */

export const collectFontFamilies = (json) => {
  const families = new Set();

  const walk = (objects) => {
    (objects || []).forEach((object) => {
      if (object?.fontFamily) families.add(object.fontFamily);
      if (Array.isArray(object?.objects)) walk(object.objects);
    });
  };

  walk(json?.objects);

  return families;
};

/**
 * Text measured before its font is ready gets the wrong width.
 * Wait (briefly) for fonts so the editor, preview and PNG match.
 */
const loadedFontFamilies = new Set();

export const ensureFontsLoaded = async (families) => {
  if (typeof document === "undefined" || !document.fonts?.load) return;

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const pendingFamilies = [...families].filter(
    (family) =>
      family && !family.includes(",") && !loadedFontFamilies.has(family)
  );
  if (pendingFamilies.length === 0) return;

  const jobs = pendingFamilies.flatMap((family) => [
    document.fonts.load(`16px "${family}"`).catch(() => null),
    document.fonts.load(`bold 16px "${family}"`).catch(() => null),
  ]);

  await Promise.race([Promise.all(jobs), wait(3000)]);
  pendingFamilies.forEach((family) => loadedFontFamilies.add(family));
};

/* ------------------------------------------------------------------ */
/* Geometry                                                            */
/* ------------------------------------------------------------------ */

export const getObjectBox = (object) => {
  object.setCoords();

  const points = object.getCoords();
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);

  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const maxX = Math.max(...xs);
  const maxY = Math.max(...ys);

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
  };
};

export const getContentBounds = (objects = []) => {
  let bounds = null;

  objects.forEach((object) => {
    const box = getObjectBox(object);

    bounds = bounds
      ? {
          minX: Math.min(bounds.minX, box.minX),
          minY: Math.min(bounds.minY, box.minY),
          maxX: Math.max(bounds.maxX, box.maxX),
          maxY: Math.max(bounds.maxY, box.maxY),
        }
      : { ...box };
  });

  return bounds;
};

/**
 * Returns { factor } when the design is clearly larger than its page,
 * otherwise null. Old editor versions let people build into an area bigger
 * than the page, which is what gets cropped in previews and downloads.
 */
export const getFitFactor = (objects, size) => {
  const bounds = getContentBounds(objects);

  if (!bounds) return null;

  const over = Math.max(
    bounds.maxX / size.width,
    bounds.maxY / size.height
  );

  if (!Number.isFinite(over) || over <= 1.04) return null;

  return { factor: 1 / over, bounds };
};

/**
 * Scale objects around the top-left corner. Text is scaled by changing its
 * real font size (not a hidden scale) so the Properties panel stays honest.
 */
export const scaleObjects = (objects, factor, offsetX = 0, offsetY = 0) => {
  objects.forEach((object) => {
    const scaleX = (object.scaleX || 1) * factor;
    const scaleY = (object.scaleY || 1) * factor;

    if (typeof object.text === "string") {
      object.set({
        left: (object.left || 0) * factor + offsetX,
        top: (object.top || 0) * factor + offsetY,
        fontSize:
          Math.max(1, Math.round((object.fontSize || 32) * scaleY * 10) / 10),
        scaleX: 1,
        scaleY: 1,
      });

      if (object instanceof Textbox) {
        object.set({ width: Math.max(20, (object.width || 100) * scaleX) });
      }
    } else {
      object.set({
        left: (object.left || 0) * factor + offsetX,
        top: (object.top || 0) * factor + offsetY,
        scaleX,
        scaleY,
      });
    }

    object.setCoords();
  });
};

/* ------------------------------------------------------------------ */
/* Dynamic values                                                      */
/* ------------------------------------------------------------------ */

export const formatPreviewDate = (value) => {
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

  if (token === "{{certificate.issueDate}}") return formatPreviewDate(value);

  return String(value);
};

const getImageTokenForObject = (object) => {
  if (
    object?.dynamicFieldKind === "image" &&
    isImageToken(object.dynamicFieldToken)
  ) {
    return object.dynamicFieldToken;
  }

  // Older designs used a plain text object that contained only the token.
  if (typeof object?.text === "string") {
    const match = object.text.trim().match(/^\{\{[a-zA-Z0-9_.]+\}\}$/)?.[0];

    if (match && isImageToken(match)) return match;
  }

  return null;
};

const getAssetUrl = (value, apiOrigin) => {
  if (!value || typeof value !== "string") return "";

  const path = value.trim();

  if (/^https?:\/\//i.test(path) || path.startsWith("data:")) return path;

  return `${apiOrigin}${path.startsWith("/") ? "" : "/"}${path}`;
};

const loadImage = async (url) => {
  try {
    return await FabricImage.fromURL(url, { crossOrigin: "anonymous" });
  } catch {
    return null;
  }
};

const MAX_CONCURRENT_IMAGE_LOADS = 6;

const preloadImagesWithLimit = async (urls, loadFn) => {
  const results = new Map();
  if (!Array.isArray(urls) || urls.length === 0) return results;

  let cursor = 0;
  const workerCount = Math.min(MAX_CONCURRENT_IMAGE_LOADS, urls.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < urls.length) {
      const idx = cursor;
      cursor += 1;
      const url = urls[idx];
      const loaded = await loadFn(url);
      results.set(url, { loaded, used: false });
    }
  });

  await Promise.all(workers);
  return results;
};

const resolveTokens = async ({
  canvas,
  tokenValues,
  apiOrigin,
  warnings,
  officialQrDataUrl = null,
}) => {
  const missing = new Set();
  const qrPlacements = [];
  const objectsSnapshot = [...canvas.getObjects()];

  // Optimization P4-1 & P4-2: Pre-resolve QR URL (reusing backend-provided QR PNG when available)
  // and preload all unique image assets concurrently with bounded concurrency.
  const qrSourceUrl = resolveTokenValue(tokenValues, QR_URL_TOKEN);
  let resolvedQrDataUrl = "";
  let qrLoadError = false;
  const hasQrObject = objectsSnapshot.some(
    (object) => getImageTokenForObject(object) === QR_TOKEN
  );

  if (hasQrObject) {
    if (
      typeof officialQrDataUrl === "string" &&
      /^data:image\//i.test(officialQrDataUrl.trim())
    ) {
      resolvedQrDataUrl = officialQrDataUrl.trim();
    } else {
      try {
        resolvedQrDataUrl = await buildQrDataUrl(qrSourceUrl || QR_PREVIEW_TEXT);
      } catch {
        qrLoadError = true;
      }
    }
  }

  const urlsToPreload = [];
  const seenUrls = new Set();
  for (const object of objectsSnapshot) {
    const imageToken = getImageTokenForObject(object);
    if (!imageToken) continue;

    let rawPath = "";
    if (imageToken === QR_TOKEN) {
      rawPath = qrLoadError ? "" : resolvedQrDataUrl;
    } else {
      rawPath = resolveTokenValue(tokenValues, imageToken);
    }
    if (!rawPath) continue;

    const fullUrl = getAssetUrl(rawPath, apiOrigin);
    if (fullUrl && !seenUrls.has(fullUrl)) {
      seenUrls.add(fullUrl);
      urlsToPreload.push(fullUrl);
    }
  }

  const preloadedImages = await preloadImagesWithLimit(urlsToPreload, loadImage);

  for (const object of objectsSnapshot) {
    const imageToken = getImageTokenForObject(object);

    if (imageToken) {
      const label = object.dynamicFieldLabel || imageToken;
      let path = "";

      if (imageToken === QR_TOKEN) {
        if (qrLoadError || !resolvedQrDataUrl) {
          warnings.push("The verification QR code could not be created.");
          canvas.remove(object);
          continue;
        }
        path = resolvedQrDataUrl;

        if (!qrSourceUrl && !officialQrDataUrl) {
          warnings.push(
            "The QR code is a sample. A real verification QR is created when the certificate is issued."
          );
        }
      } else {
        path = resolveTokenValue(tokenValues, imageToken);
      }

      if (!path) {
        missing.add(label);
        canvas.remove(object);
        continue;
      }

      const fullUrl = getAssetUrl(path, apiOrigin);
      const cached = preloadedImages.get(fullUrl);
      let image = null;
      if (cached && !cached.used) {
        cached.used = true;
        image = cached.loaded;
      } else {
        image = await loadImage(fullUrl);
      }

      if (!image) {
        warnings.push(
          `The image for "${label}" could not be loaded. Check that the file exists and the server allows cross-origin image requests.`
        );
        canvas.remove(object);
        continue;
      }

      const isPlaceholder = object.dynamicFieldKind === "image";
      const fallback = IMAGE_TOKEN_SIZES[imageToken];

      const boxWidth = isPlaceholder
        ? object.getScaledWidth()
        : Math.max(object.getScaledWidth(), fallback.width);

      const boxHeight = isPlaceholder
        ? object.getScaledHeight()
        : Math.max(object.getScaledHeight(), fallback.height);

      const center = object.getCenterPoint();
      const scale = Math.min(boxWidth / image.width, boxHeight / image.height);

      image.set({
        originX: "center",
        originY: "center",
        left: center.x,
        top: center.y,
        scaleX: scale,
        scaleY: scale,
        angle: object.angle || 0,
        opacity: object.opacity ?? 1,
        ...(imageToken === QR_TOKEN ? { imageSmoothing: false } : {}),
      });

      if (imageToken === QR_TOKEN) {
        const renderedWidth = image.width * scale;
        const renderedHeight = image.height * scale;
        qrPlacements.push({
          qrDataUrl: path,
          x: center.x - renderedWidth / 2,
          y: center.y - renderedHeight / 2,
          width: renderedWidth,
          height: renderedHeight,
          angle: object.angle || 0,
          opacity: object.opacity ?? 1,
        });
      }

      image.setCoords();

      const index = canvas.getObjects().indexOf(object);

      canvas.remove(object);
      canvas.insertAt(index < 0 ? canvas.getObjects().length : index, image);
      continue;
    }

    if (typeof object.text === "string" && hasToken(object.text)) {
      const replaced = object.text.replace(
        /\{\{[a-zA-Z0-9_.]+\}\}/g,
        (token) => {
          const value = resolveTokenValue(tokenValues, token);

          if (!value) missing.add(token);

          return value;
        }
      );

      object.set("text", replaced);
      object.setCoords();
    }
  }

  if (missing.size) {
    warnings.push(
      `No value for: ${[...missing].join(", ")}. These areas are left empty.`
    );
  }

  return { qrPlacements };
};

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

/**
 * Render a saved design to a Fabric StaticCanvas at its REAL page size.
 * Pass tokenValues to replace {{tokens}} with student data.
 */
export const renderCertificate = async ({
  canvasElement,
  design,
  tokenValues = null,
  apiOrigin = "",
  retina = true,
  officialQrDataUrl = null,
}) => {
  const config = design?.designConfiguration;

  if (!config?.fabric) {
    throw new Error(
      "This design has no layout yet. Add elements in the editor first."
    );
  }

  const size = getDesignSize(design);
  const backgroundColor = config.backgroundColor || "#ffffff";

  const canvas = new StaticCanvas(canvasElement, {
    width: size.width,
    height: size.height,
    backgroundColor,
    renderOnAddRemove: false,
    enableRetinaScaling: retina,
  });

  const warnings = [];

  try {
    const json = normalizeFabricJSON(config.fabric);

    await ensureFontsLoaded(collectFontFamilies(json));
    await canvas.loadFromJSON(json);

    canvas.backgroundColor = backgroundColor;
    canvas.setViewportTransform([1, 0, 0, 1, 0, 0]);

    if (getFitFactor(canvas.getObjects(), size)) {
      warnings.push(
        "Some elements are larger than the page and are cropped. Open the editor and click \"Fit design to page\", then save."
      );
    }

    let qrPlacements = [];
    if (tokenValues) {
      const resolved = await resolveTokens({
        canvas,
        tokenValues,
        apiOrigin,
        warnings,
        officialQrDataUrl,
      });
      qrPlacements = resolved?.qrPlacements || [];
    }

    canvas.renderAll();

    return { canvas, warnings, qrPlacements, ...size };
  } catch (error) {
    canvas.dispose();
    throw error;
  }
};

/* ------------------------------------------------------------------ */
/* PNG export                                                          */
/* ------------------------------------------------------------------ */

// Keep the exported bitmap inside what browsers can safely create.
const MAX_EXPORT_PIXELS = 16_000_000;

export const getSafeMultiplier = (size, wanted = 1) => {
  let multiplier = wanted;

  while (
    multiplier > 1 &&
    size.width * multiplier * size.height * multiplier > MAX_EXPORT_PIXELS
  ) {
    multiplier -= 0.5;
  }

  return Math.max(1, multiplier);
};

/**
 * Create a PNG Blob. A Blob is used instead of a data: URL because large
 * data URLs fail to download in Chrome ("Failed - Network error").
 */
export const canvasToPngBlob = (canvas, multiplier = 1) =>
  new Promise((resolve, reject) => {
    try {
      const safe = getSafeMultiplier(
        { width: canvas.getWidth(), height: canvas.getHeight() },
        multiplier
      );

      if (typeof canvas.toCanvasElement === "function") {
        const exportCanvas = canvas.toCanvasElement(safe);
        exportCanvas.toBlob((blob) => {
          exportCanvas.width = 0;
          exportCanvas.height = 0;
          if (blob) resolve(blob);
          else reject(new Error("The browser could not create the PNG."));
        }, "image/png");

        return;
      }

      fetch(
        canvas.toDataURL({
          format: "png",
          multiplier: safe,
          enableRetinaScaling: false,
        })
      )
        .then((response) => response.blob())
        .then(resolve)
        .catch(reject);
    } catch (error) {
      reject(error);
    }
  });

export const downloadBlob = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = filename;

  document.body.appendChild(link);
  link.click();
  link.remove();

  setTimeout(() => URL.revokeObjectURL(url), 2000);
};

export const explainExportError = (error) => {
  if (error?.name === "SecurityError" || /tainted/i.test(error?.message || "")) {
    return "A certificate image is blocked by the browser (CORS). Allow cross-origin access for uploaded images on the server, then try again.";
  }

  return error?.message
    ? `Unable to create the PNG: ${error.message}`
    : "Unable to create the PNG. Please try again.";
};