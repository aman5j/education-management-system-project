import {
  CUSTOM_PROPS,
  getDesignSize,
  normalizeFabricJSON,
} from "../../pages/admin/certificate-designs/certificateCanvasUtils.js";

const CERTIFICATE_SERIALIZE_PROPS = [
  ...new Set([
    ...CUSTOM_PROPS,
    "studioName",
    "studioLocked",
    "studioHidden",
  ]),
];

/**
 * Resolve the editor source mode from the URL query string.
 */
export const resolveEditorSource = (searchParams) =>
  searchParams?.get?.("source") === "certificate"
    ? "certificate"
    : "generic";

/**
 * Adapt a CertificateDesign API record into the universal editor's in-memory shape.
 */
export const adaptCertificateToEditorDesign = (record) => {
  if (!record || (!record.id && !record._id)) {
    throw new Error("The certificate design could not be loaded.");
  }

  const size = getDesignSize(record);
  const rawConfig =
    record.designConfiguration &&
    typeof record.designConfiguration === "object"
      ? record.designConfiguration
      : {};

  let normalizedFabric = null;

  if (rawConfig.fabric) {
    const parsed = normalizeFabricJSON(rawConfig.fabric);

    if (Array.isArray(parsed?.objects)) {
      normalizedFabric = parsed;
    }
  }

  return {
    ...record,
    id: String(record.id || record._id),
    source: "certificate",
    documentType: "certificate",
    canvas: size,
    designConfiguration: rawConfig,
    layout: {
      fabric: normalizedFabric,
      backgroundColor: rawConfig.backgroundColor || "#ffffff",
    },
  };
};

/**
 * Serialize a Fabric canvas for CertificateDesign persistence without viewport/zoom state.
 */
export const serializeCertificateFabric = (canvas) => {
  if (!canvas || typeof canvas.toObject !== "function") {
    throw new Error("A valid Fabric canvas is required.");
  }

  const fabric = canvas.toObject(CERTIFICATE_SERIALIZE_PROPS);

  delete fabric.viewportTransform;
  delete fabric.zoom;

  return fabric;
};

/**
 * Build the CertificateDesign update payload preserving the existing certificate API contract.
 */
export const buildCertificateUpdatePayload = ({ design, canvas }) => {
  const width = Math.round(canvas.getWidth());
  const height = Math.round(canvas.getHeight());

  return {
    name: design.name,
    description: design.description || "",
    orientation: width > height ? "landscape" : "portrait",
    canvas: {
      width,
      height,
    },
    designConfiguration: {
      ...(design.designConfiguration || {}),
      editor: "fabric",
      schemaVersion: 1,
      backgroundColor: canvas.backgroundColor || "#ffffff",
      fabric: serializeCertificateFabric(canvas),
    },
  };
};
