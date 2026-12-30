
import { renderCertificate } from "../../pages/admin/certificate-designs/certificateCanvasUtils.js";
import { createCertificatePdfBlob } from "../../pages/admin/certificate-designs/certificatePdfRenderer.js";

const normalizeId = (value) => {
  if (value === null || value === undefined) return "";
  return String(value).trim();
};

export const extractCertificateRecordId = (certificateOrId) => {
  if (typeof certificateOrId === "string") {
    return normalizeId(certificateOrId);
  }

  return normalizeId(
    certificateOrId?._id || certificateOrId?.id
  );
};

const extractContextData = (response) => {
  if (response?.data?.data && typeof response.data.data === "object") {
    return response.data.data;
  }

  if (response?.data && typeof response.data === "object") {
    return response.data;
  }

  if (response && typeof response === "object") {
    return response;
  }

  return null;
};

const getCertificateApiOrigin = () => {
  const apiUrl = (
    import.meta.env.VITE_API_URL ||
    (import.meta.env.DEV
      ? import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api"
      : "/api")
  ).replace(/\/+$/, "");

  return apiUrl.replace(/\/api$/i, "");
};

export const buildCertificatePdfFileBaseName = (certificateNo) => {
  const safeNumber =
    normalizeId(certificateNo)
      .replace(/[^a-z0-9_-]+/gi, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 80) || "certificate";

  return `Certificate-${safeNumber}`;
};

const defaultCreateCanvasElement = () => {
  if (typeof document === "undefined") {
    throw new Error(
      "Certificate PDF generation requires a browser environment."
    );
  }

  return document.createElement("canvas");
};

const validateCertificateContext = (context, sourceRecordId) => {
  if (!context || typeof context !== "object") {
    throw new Error(
      "The certificate Document Studio context could not be loaded."
    );
  }

  if (normalizeId(context.certificateId) !== sourceRecordId) {
    throw new Error(
      "The loaded certificate context does not match the requested certificate."
    );
  }

  if (context.status === "Revoked") {
    throw new Error("A revoked certificate cannot be downloaded or reissued.");
  }

  if (!context.certificateNo || !context.issueDate) {
    throw new Error(
      "The original certificate number or issue date is missing."
    );
  }

  if (
    !context.design ||
    !context.design.id ||
    !context.design.designConfiguration?.fabric ||
    !Array.isArray(context.design.designConfiguration.fabric.objects)
  ) {
    throw new Error(
      "The latest active default Certificate Editor design is invalid. Open Certificate Editor, save the design, and try again."
    );
  }

  const width = Number(context.design.canvas?.width);
  const height = Number(context.design.canvas?.height);

  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 100 ||
    height < 100 ||
    width > 5000 ||
    height > 5000
  ) {
    throw new Error(
      "The latest certificate design has invalid page dimensions."
    );
  }

  if (
    !context.designSnapshot ||
    !context.designSnapshot.documentDesignId ||
    !Number.isInteger(Number(context.designSnapshot.designVersion))
  ) {
    throw new Error(
      "The latest certificate design fingerprint information is incomplete."
    );
  }

  if (
    !context.sourceSnapshot ||
    normalizeId(context.sourceSnapshot.certificateNo) !==
      normalizeId(context.certificateNo)
  ) {
    throw new Error(
      "The original certificate identity snapshot is incomplete."
    );
  }

  if (
    !context.tokenValues ||
    typeof context.tokenValues !== "object"
  ) {
    throw new Error(
      "Certificate token values could not be loaded."
    );
  }
};

export const createCertificateOfficialPdfGenerator = ({
  getCertificateContextFn,
  createCanvasElementFn = defaultCreateCanvasElement,
  renderCertificateFn = renderCertificate,
  createPdfBlobFn = createCertificatePdfBlob,
  getApiOriginFn = getCertificateApiOrigin,
} = {}) => {
  if (typeof getCertificateContextFn !== "function") {
    throw new Error(
      "Certificate Document Studio context service is required."
    );
  }

  const prepareOfficialContext = async (certificateOrId) => {
    const sourceRecordId =
      extractCertificateRecordId(certificateOrId);

    if (!sourceRecordId) {
      throw new Error(
        "A valid certificate ID is required to generate the PDF."
      );
    }

    const response =
      await getCertificateContextFn(sourceRecordId);

    const context = extractContextData(response);

    validateCertificateContext(context, sourceRecordId);

    return {
      sourceRecordId,
      certificateId: context.certificateId,
      certificateNo: context.certificateNo,
      issueDate: context.issueDate,
      design: context.design,
      designSnapshot: context.designSnapshot,
      sourceSnapshot: context.sourceSnapshot,
      tokenValues: context.tokenValues,
    };
  };

  const generateOfficialPdf = async ({
    recordOrId,
    preloadedContext = null,
    officialVerification,
  } = {}) => {
    const context =
      preloadedContext ||
      (await prepareOfficialContext(recordOrId));

    validateCertificateContext(context, context.sourceRecordId);

    if (
      !officialVerification ||
      typeof officialVerification.qrDataUrl !== "string" ||
      !/^data:image\//i.test(
        officialVerification.qrDataUrl.trim()
      ) ||
      typeof officialVerification.verificationUrl !== "string" ||
      !officialVerification.verificationUrl.trim()
    ) {
      throw new Error(
        "The shared Document Studio verification QR and URL are required to generate an official certificate."
      );
    }

    const fileBaseName = buildCertificatePdfFileBaseName(
      context.certificateNo
    );

    // Keep the original certificate number and issue date.
    // Only replace the QR destination with the shared issuance URL.
    const tokenValues = {
      ...context.tokenValues,
      "{{certificate.verificationUrl}}":
        officialVerification.verificationUrl.trim(),
      "{{verification.url}}": officialVerification.verificationUrl.trim(),
      ...(officialVerification.verificationCode
        ? { "{{verification.code}}": officialVerification.verificationCode }
        : {}),
    };

    const fabricObjects = context.design?.designConfiguration?.fabric?.objects;
    const needsQrTokenNormalization =
      Array.isArray(fabricObjects) &&
      fabricObjects.some(
        (obj) =>
          obj &&
          (obj.dynamicFieldToken === "{{verification.qr}}" ||
            obj.token === "{{verification.qr}}")
      );

    const renderDesign = needsQrTokenNormalization
      ? {
          ...context.design,
          designConfiguration: {
            ...context.design.designConfiguration,
            fabric: {
              ...context.design.designConfiguration.fabric,
              objects: fabricObjects.map((obj) =>
                obj &&
                (obj.dynamicFieldToken === "{{verification.qr}}" ||
                  obj.token === "{{verification.qr}}")
                  ? {
                      ...obj,
                      dynamicFieldToken: "{{certificate.qr}}",
                      dynamicFieldKind: "image",
                    }
                  : obj
              ),
            },
          },
        }
      : context.design;

    let canvasElement = null;
    let rendered = null;

    try {
      canvasElement = createCanvasElementFn();

      rendered = await renderCertificateFn({
        canvasElement,
        design: renderDesign,
        tokenValues,
        apiOrigin: getApiOriginFn(),
        retina: false,
        officialQrDataUrl: officialVerification.qrDataUrl,
      });

      const blob = await createPdfBlobFn({
        canvas: rendered.canvas,
        fileName: fileBaseName,
        multiplier: 3,
        qrOverlays: Array.isArray(rendered.qrPlacements)
          ? rendered.qrPlacements
          : [],
      });

      if (
        !(blob instanceof Blob) ||
        blob.type !== "application/pdf" ||
        blob.size === 0
      ) {
        throw new Error(
          "The Certificate Editor did not return a valid PDF."
        );
      }

      return {
        blob,
        fileName: `${fileBaseName}.pdf`,
        designId: context.design.id,
        designName: context.design.name || "Certificate",
        designVersion: context.design.version || 1,
        designSnapshot: context.designSnapshot,
        sourceSnapshot: context.sourceSnapshot,
        warnings: rendered.warnings || [],
        verificationPreviewOnly: false,
      };
    } finally {
      try {
        rendered?.canvas?.dispose?.();
      } finally {
        canvasElement?.remove?.();
      }
    }
  };

  return {
    prepareOfficialContext,
    generateOfficialPdf,
  };
};

export default {
  extractCertificateRecordId,
  buildCertificatePdfFileBaseName,
  createCertificateOfficialPdfGenerator,
};
