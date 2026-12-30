import { FabricImage, Rect, StaticCanvas, Textbox } from "fabric";
import { getDocumentCanvasSize } from "./documentCanvas.js";
import {
  CUSTOM_PROPS,
  collectFontFamilies,
  ensureFontsLoaded,
  isImageToken,
  normalizeFabricJSON,
} from "../../pages/admin/certificate-designs/certificateCanvasUtils.js";

export const PREVIEW_ONLY_QR_TEXT =
  "PREVIEW ONLY — NOT A REAL VERIFICATION QR";

const TOKEN_PATTERN = /\{\{([a-zA-Z0-9_.]+)\}\}/g;

export const cloneDocumentLayout = (layout) => {
  if (!layout || typeof layout !== "object") {
    return {
      backgroundColor: "#ffffff",
      fabric: null,
    };
  }

  return JSON.parse(JSON.stringify(layout));
};

export const resolvePreviewTokens = (
  text,
  tokenValues = {},
  {
    emptyFallback = "—",
    verificationMode = "preview",
  } = {}
) => {
  if (typeof text !== "string" || !text) return text || "";

  const isOfficialMode = verificationMode === "official";

  return text.replace(TOKEN_PATTERN, (fullMatch) => {
    if (!Object.prototype.hasOwnProperty.call(tokenValues, fullMatch)) {
      return fullMatch;
    }

    if (fullMatch === "{{verification.qr}}") {
      return isOfficialMode ? "" : PREVIEW_ONLY_QR_TEXT;
    }

    const rawValue = tokenValues[fullMatch];
    if (rawValue === null || rawValue === undefined || rawValue === "") {
      return emptyFallback;
    }

    return String(rawValue);
  });
};

export const isPreviewVerificationQrToken = (token) =>
  token === "{{verification.qr}}" || token === "{{certificate.qr}}";

export const hasVisibleOfficialQrPlaceholder = (layout) => {
  const objects = layout?.fabric?.objects;
  if (!Array.isArray(objects)) return false;

  return objects.some((obj) => {
    if (!obj || obj.studioHidden) return false;
    const token = getObjectToken(obj);
    return token === "{{verification.qr}}" && isImagePlaceholderObject(obj);
  });
};

const getObjectToken = (obj) => {
  if (!obj || typeof obj !== "object") return "";
  if (typeof obj.dynamicFieldToken === "string" && obj.dynamicFieldToken) {
    return obj.dynamicFieldToken;
  }
  if (typeof obj.token === "string" && obj.token) {
    return obj.token;
  }
  return "";
};

const isImagePlaceholderObject = (obj) => {
  if (!obj) return false;
  const token = getObjectToken(obj);
  const type = String(obj.type || "").toLowerCase();

  return (
    obj.dynamicFieldKind === "image" ||
    type === "image-placeholder" ||
    type === "imageplaceholder" ||
    (token ? isImageToken(token) || token === "{{verification.qr}}" : false)
  );
};

const getScaledBoxBounds = (obj) => {
  const width = Math.max(
    24,
    typeof obj.getScaledWidth === "function"
      ? obj.getScaledWidth()
      : (Number(obj.width) || 120) * (Number(obj.scaleX) || 1)
  );
  const height = Math.max(
    24,
    typeof obj.getScaledHeight === "function"
      ? obj.getScaledHeight()
      : (Number(obj.height) || 80) * (Number(obj.scaleY) || 1)
  );

  return {
    left: Number(obj.left) || 0,
    top: Number(obj.top) || 0,
    width,
    height,
    angle: Number(obj.angle) || 0,
    opacity: obj.opacity ?? 1,
    originX: obj.originX || "left",
    originY: obj.originY || "top",
  };
};

const createPlaceholderFallbackObjects = ({
  bounds,
  label,
  isVerificationQr = false,
}) => {
  const rect = new Rect({
    left: bounds.left,
    top: bounds.top,
    width: bounds.width,
    height: bounds.height,
    originX: bounds.originX,
    originY: bounds.originY,
    angle: bounds.angle,
    opacity: bounds.opacity,
    fill: isVerificationQr ? "#fff7ed" : "#f8fafc",
    stroke: isVerificationQr ? "#ea580c" : "#94a3b8",
    strokeWidth: 1.5,
    strokeDashArray: [6, 4],
    selectable: false,
    evented: false,
  });

  const horizontalPadding = Math.min(12, Math.max(4, bounds.width * 0.08));
  const textWidth = Math.max(20, bounds.width - horizontalPadding * 2);
  const fontSize = Math.max(
    8,
    Math.min(12, Math.floor(Math.min(bounds.width, bounds.height) * 0.11))
  );

  const centerPoint = rect.getCenterPoint();

  const textBox = new Textbox(label, {
    left: centerPoint.x,
    top: centerPoint.y,
    width: textWidth,
    originX: "center",
    originY: "center",
    angle: bounds.angle,
    opacity: bounds.opacity,
    fontFamily: "Arial",
    fontSize,
    fontWeight: isVerificationQr ? "bold" : "normal",
    fill: isVerificationQr ? "#9a3412" : "#475569",
    textAlign: "center",
    lineHeight: 1.25,
    selectable: false,
    evented: false,
  });

  return [rect, textBox];
};

const fitLongTextObject = (canvas, obj, canvasWidth) => {
  if (!obj || typeof obj.text !== "string") return;

  const left = Math.max(0, Number(obj.left) || 0);
  const maxWidth = Math.max(80, canvasWidth - left - 16);
  const objectType = String(obj.type || "").toLowerCase();

  if (objectType === "textbox") {
    const scaleX = Math.max(0.01, Number(obj.scaleX) || 1);
    const maxUnscaledWidth = maxWidth / scaleX;
    obj.set({
      width: Math.min(Number(obj.width) || maxUnscaledWidth, maxUnscaledWidth),
      splitByGrapheme: true,
    });
    obj.initDimensions?.();
    obj.setCoords?.();
    return;
  }

  obj.initDimensions?.();
  obj.setCoords?.();

  const currentWidth =
    typeof obj.getScaledWidth === "function"
      ? obj.getScaledWidth()
      : Number(obj.width) || 0;

  if (currentWidth <= maxWidth || currentWidth <= 0) {
    return;
  }

  const currentFontSize = Number(obj.fontSize) || 16;
  const adjustedFontSize = Math.max(
    11,
    Math.floor(currentFontSize * (maxWidth / currentWidth))
  );

  if (adjustedFontSize < currentFontSize) {
    obj.set({ fontSize: adjustedFontSize });
    obj.initDimensions?.();
    obj.setCoords?.();
  }

  const resizedWidth =
    typeof obj.getScaledWidth === "function"
      ? obj.getScaledWidth()
      : Number(obj.width) || 0;

  if (resizedWidth > maxWidth) {
    const index = canvas.getObjects().indexOf(obj);
    const serialized = obj.toObject(CUSTOM_PROPS);
    delete serialized.type;
    delete serialized.version;

    const wrapped = new Textbox(obj.text, {
      ...serialized,
      width: maxWidth,
      scaleX: 1,
      splitByGrapheme: true,
      selectable: false,
      evented: false,
    });

    canvas.remove(obj);
    canvas.insertAt(Math.max(0, index), wrapped);
    wrapped.initDimensions?.();
    wrapped.setCoords?.();
  }
};

const buildMissingImageLabel = (token, dynamicFieldLabel) => {
  if (token === "{{student.photo}}") {
    return "Student Photo\n(Not uploaded)";
  }
  if (token === "{{student.signature}}") {
    return "Student Signature\n(Not uploaded)";
  }
  if (token === "{{institute.logo}}") {
    return "Institute Logo\n(Not configured)";
  }
  if (token === "{{institute.stamp}}") {
    return "Institute Stamp\n(Not configured)";
  }
  if (token === "{{institute.ownerSignature}}") {
    return "Owner Signature\n(Not configured)";
  }
  if (dynamicFieldLabel) {
    return `${dynamicFieldLabel}\n(Not available)`;
  }
  return "Image\n(Not available)";
};

const defaultLoadImage = (url) =>
  FabricImage.fromURL(url, { crossOrigin: "anonymous" });

export const renderDocumentPreviewCanvas = async ({
  canvasElement,
  design,
  tokenValues = {},
  verificationMode = "preview",
  officialVerification = null,
  loadImageFn = defaultLoadImage,
  signal = null,
  retina = true,
}) => {
  if (!canvasElement) {
    throw new Error("Preview canvas element is required.");
  }

  const mode = verificationMode === "official" ? "official" : "preview";
  if (mode === "official") {
    const qrDataUrl = officialVerification?.qrDataUrl;
    if (
      typeof qrDataUrl !== "string" ||
      !/^data:image\//i.test(qrDataUrl.trim())
    ) {
      throw new Error(
        "A valid official verification QR image is required for official issuance."
      );
    }
  }

  if (signal?.aborted) {
    throw new DOMException("Preview rendering aborted", "AbortError");
  }

  const effectiveTokenValues =
    mode === "official"
      ? {
          ...tokenValues,
          ...(officialVerification?.verificationCode
            ? { "{{verification.code}}": officialVerification.verificationCode }
            : {}),
          ...(officialVerification?.verificationUrl
            ? { "{{verification.url}}": officialVerification.verificationUrl }
            : {}),
          "{{verification.qr}}": officialVerification.qrDataUrl,
        }
      : {
          ...tokenValues,
          // Never allow accidental official QR data inside preview mode.
          "{{verification.qr}}": "",
        };

  const size = getDocumentCanvasSize(design?.canvas);
  const layout = design?.layout;
  const backgroundColor = layout?.backgroundColor || "#ffffff";
  const normalizedJson = normalizeFabricJSON(
    layout?.fabric,
    backgroundColor
  );

  if (typeof document !== "undefined") {
    await ensureFontsLoaded(collectFontFamilies(normalizedJson));
  }

  if (signal?.aborted) {
    throw new DOMException("Preview rendering aborted", "AbortError");
  }

  const canvas = new StaticCanvas(canvasElement, {
    width: size.width,
    height: size.height,
    backgroundColor,
    renderOnAddRemove: false,
    enableRetinaScaling: Boolean(retina),
  });

  const warnings = [];

  try {
    if (normalizedJson?.objects?.length) {
      await canvas.loadFromJSON(normalizedJson);
    }

    if (signal?.aborted) {
      canvas.dispose();
      throw new DOMException("Preview rendering aborted", "AbortError");
    }

    canvas.backgroundColor = backgroundColor;

    const currentObjects = [...canvas.getObjects()];
    let renderedOfficialQrCount = 0;
    const qrPlacements = [];

    // Preload all needed image assets concurrently before placing them on canvas.
    const preloadedAssets = new Map();
    const assetLoadTargets = [];
    for (const obj of currentObjects) {
      if (obj.studioHidden || !isImagePlaceholderObject(obj)) continue;
      const token = getObjectToken(obj);
      if (isPreviewVerificationQrToken(token)) continue;
      const imageUrl = token ? effectiveTokenValues[token] : "";
      if (imageUrl && !preloadedAssets.has(imageUrl)) {
        preloadedAssets.set(imageUrl, null);
        assetLoadTargets.push(imageUrl);
      }
    }

    if (assetLoadTargets.length > 0) {
      await Promise.all(
        assetLoadTargets.map(async (url) => {
          try {
            const loaded = await loadImageFn(url);
            preloadedAssets.set(url, { status: "fulfilled", value: loaded });
          } catch (err) {
            preloadedAssets.set(url, { status: "rejected", reason: err });
          }
        })
      );
      if (signal?.aborted) {
        canvas.dispose();
        throw new DOMException("Preview rendering aborted", "AbortError");
      }
    }

    for (const obj of currentObjects) {
      if (obj.studioHidden) {
        obj.set({ visible: false });
        continue;
      }

      if (isImagePlaceholderObject(obj)) {
        const token = getObjectToken(obj);
        const bounds = getScaledBoxBounds(obj);
        const index = canvas.getObjects().indexOf(obj);
        canvas.remove(obj);

        if (isPreviewVerificationQrToken(token)) {
          if (mode === "official" && token === "{{verification.qr}}") {
            let qrImg;
            try {
              qrImg = await loadImageFn(officialVerification.qrDataUrl);
            } catch {
              throw new Error(
                "Official verification QR image failed to load and cannot be issued."
              );
            }

            if (signal?.aborted) {
              canvas.dispose();
              throw new DOMException("Preview rendering aborted", "AbortError");
            }

            if (!qrImg || !qrImg.width || !qrImg.height) {
              throw new Error(
                "Official verification QR image has empty dimensions."
              );
            }

            const qrScale = Math.min(
              bounds.width / qrImg.width,
              bounds.height / qrImg.height
            );

            const qrBoundsRect = new Rect({
              left: bounds.left,
              top: bounds.top,
              width: bounds.width,
              height: bounds.height,
              originX: bounds.originX,
              originY: bounds.originY,
              angle: bounds.angle,
            });
            const qrCenter = qrBoundsRect.getCenterPoint();
            const renderedWidth = qrImg.width * qrScale;
            const renderedHeight = qrImg.height * qrScale;

            qrImg.set({
              left: qrCenter.x,
              top: qrCenter.y,
              originX: "center",
              originY: "center",
              scaleX: qrScale,
              scaleY: qrScale,
              angle: bounds.angle,
              opacity: bounds.opacity,
              imageSmoothing: false,
              selectable: false,
              evented: false,
            });

            canvas.insertAt(Math.max(0, index), qrImg);
            qrPlacements.push({
              qrDataUrl: officialVerification.qrDataUrl,
              x: qrCenter.x - renderedWidth / 2,
              y: qrCenter.y - renderedHeight / 2,
              width: renderedWidth,
              height: renderedHeight,
              angle: bounds.angle,
              opacity: bounds.opacity,
            });
            renderedOfficialQrCount += 1;
            continue;
          }

          const fallbackItems = createPlaceholderFallbackObjects({
            bounds,
            label: PREVIEW_ONLY_QR_TEXT,
            isVerificationQr: true,
          });
          fallbackItems.forEach((item, offset) =>
            canvas.insertAt(Math.max(0, index) + offset, item)
          );
          continue;
        }

        const imageUrl = token ? effectiveTokenValues[token] : "";
        if (!imageUrl) {
          const fallbackItems = createPlaceholderFallbackObjects({
            bounds,
            label: buildMissingImageLabel(token, obj.dynamicFieldLabel),
          });
          fallbackItems.forEach((item, offset) =>
            canvas.insertAt(Math.max(0, index) + offset, item)
          );
          continue;
        }

        try {
          const preloaded = preloadedAssets.get(imageUrl);
          // Reuse preloaded image for single occurrence; load fresh instance only if duplicated in layout.
          let img;
          if (preloaded && !preloaded.used) {
            preloaded.used = true;
            if (preloaded.status === "rejected") {
              throw preloaded.reason;
            }
            img = preloaded.value;
          } else {
            img = await loadImageFn(imageUrl);
          }

          if (signal?.aborted) {
            canvas.dispose();
            throw new DOMException("Preview rendering aborted", "AbortError");
          }

          if (!img || !img.width || !img.height) {
            throw new Error("Image has empty dimensions.");
          }

          const scale = Math.min(
            bounds.width / img.width,
            bounds.height / img.height
          );

          const baseRect = new Rect({
            left: bounds.left,
            top: bounds.top,
            width: bounds.width,
            height: bounds.height,
            originX: bounds.originX,
            originY: bounds.originY,
            angle: bounds.angle,
          });
          const centerPoint = baseRect.getCenterPoint();

          img.set({
            left: centerPoint.x,
            top: centerPoint.y,
            originX: "center",
            originY: "center",
            scaleX: scale,
            scaleY: scale,
            angle: bounds.angle,
            opacity: bounds.opacity,
            selectable: false,
            evented: false,
          });

          canvas.insertAt(Math.max(0, index), img);
        } catch {
          warnings.push(
            `Unable to load ${obj.dynamicFieldLabel || "image"} asset; fallback shown.`
          );

          const fallbackItems = createPlaceholderFallbackObjects({
            bounds,
            label: `${obj.dynamicFieldLabel || "Image"}\n(Unavailable)`,
          });
          fallbackItems.forEach((item, offset) =>
            canvas.insertAt(Math.max(0, index) + offset, item)
          );
        }
        continue;
      }

      if (typeof obj.text === "string") {
        const hasDynamicToken =
          Boolean(obj.dynamicFieldToken) || obj.text.includes("{{");

        if (hasDynamicToken) {
          const nextText = resolvePreviewTokens(
            obj.text,
            effectiveTokenValues,
            { verificationMode: mode }
          );
          const nextProps = { text: nextText };

          if (
            obj.dynamicFieldToken &&
            obj.backgroundColor === "#eef2ff"
          ) {
            nextProps.backgroundColor = "";
          }

          obj.set(nextProps);
          fitLongTextObject(canvas, obj, size.width);
        }
      }
    }

    if (mode === "official" && renderedOfficialQrCount === 0) {
      throw new Error(
        "The selected Active Default design does not include a visible Verification QR placeholder ({{verification.qr}}). Add and save a Verification QR field in Document Studio before issuing."
      );
    }

    canvas.renderAll();

    return {
      canvas,
      size,
      warnings,
      customProps: CUSTOM_PROPS,
      verificationMode: mode,
      officialQrRenderedCount: renderedOfficialQrCount,
      qrPlacements,
    };
  } catch (error) {
    canvas.dispose();
    throw error;
  }
};

export default {
  PREVIEW_ONLY_QR_TEXT,
  cloneDocumentLayout,
  resolvePreviewTokens,
  isPreviewVerificationQrToken,
  hasVisibleOfficialQrPlaceholder,
  renderDocumentPreviewCanvas,
};
