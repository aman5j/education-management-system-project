import { createHash, timingSafeEqual } from "crypto";
import path from "path";
import mongoose from "mongoose";

import { getDocumentIssuanceModel } from "../models/DocumentIssuance.js";
import {
  MAX_DOCUMENT_ISSUANCE_PDF_SIZE,
  getDocumentIssuanceArtifactModel,
} from "../models/DocumentIssuanceArtifact.js";
import {
  IssuanceServiceError,
  markIssuanceIssued,
  serializeIssuanceDto,
} from "./documentIssuance.service.js";

export { MAX_DOCUMENT_ISSUANCE_PDF_SIZE };

const createStorageError = (statusCode, message) =>
  new IssuanceServiceError(statusCode, message);

const validId = (value) => mongoose.isValidObjectId(value);

export const toDocumentIssuancePdfBuffer = (value) => {
  if (!value) return null;

  if (Buffer.isBuffer(value)) {
    return value;
  }

  // BSON Binary returned by lean MongoDB queries.
  if (value.buffer && Buffer.isBuffer(value.buffer)) {
    const length = Number.isInteger(value.position)
      ? value.position
      : value.buffer.length;

    return Buffer.from(value.buffer.subarray(0, length));
  }

  if (value.buffer instanceof ArrayBuffer) {
    return Buffer.from(value.buffer);
  }

  if (typeof value.value === "function") {
    try {
      const binaryValue = value.value(true);
      if (Buffer.isBuffer(binaryValue)) return binaryValue;
      return Buffer.from(binaryValue);
    } catch {
      // Fall through to final conversion attempt.
    }
  }

  try {
    return Buffer.from(value);
  } catch {
    return null;
  }
};

export const sanitizePdfFileName = (originalName, fallbackBase = "document") => {
  const safeFallbackBase =
    String(fallbackBase || "document")
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 80) || "document";

  if (typeof originalName !== "string" || !originalName.trim()) {
    return `${safeFallbackBase}.pdf`;
  }

  const baseName = path.basename(originalName.trim().replace(/\\/g, "/"));
  const withoutExt = baseName.replace(/\.pdf$/i, "");
  const cleaned = withoutExt
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^[_.-]+|[_.-]+$/g, "")
    .slice(0, 100);

  return `${cleaned || safeFallbackBase}.pdf`;
};

export const validateDocumentIssuancePdfBuffer = (buffer) => {
  if (!Buffer.isBuffer(buffer)) {
    throw createStorageError(
      400,
      "Document PDF must be uploaded as a binary file."
    );
  }

  if (buffer.length > MAX_DOCUMENT_ISSUANCE_PDF_SIZE) {
    throw createStorageError(413, "Document PDF cannot exceed 10 MB.");
  }

  if (buffer.length === 0) {
    throw createStorageError(400, "The uploaded PDF file is empty.");
  }

  if (
    buffer.length < 100 ||
    buffer.subarray(0, 5).toString("ascii") !== "%PDF-"
  ) {
    throw createStorageError(
      400,
      "The uploaded file is not a complete, valid PDF."
    );
  }

  const tail = buffer
    .subarray(Math.max(0, buffer.length - 2048))
    .toString("latin1");

  if (!tail.includes("%%EOF")) {
    throw createStorageError(400, "The uploaded PDF is incomplete.");
  }

  return buffer;
};

export const getDocumentIssuancePdfMetadata = (buffer) => {
  validateDocumentIssuancePdfBuffer(buffer);

  return {
    sha256Checksum: createHash("sha256").update(buffer).digest("hex"),
    fileSizeBytes: buffer.length,
    mimeType: "application/pdf",
  };
};

export const verifyDocumentIssuancePdfIntegrity = ({
  buffer,
  expectedChecksum,
  expectedSizeBytes = null,
} = {}) => {
  const normalizedBuffer = toDocumentIssuancePdfBuffer(buffer);

  if (!normalizedBuffer || normalizedBuffer.length === 0) {
    throw createStorageError(
      404,
      "Stored document PDF binary was not found."
    );
  }

  try {
    validateDocumentIssuancePdfBuffer(normalizedBuffer);
  } catch (error) {
    throw createStorageError(
      500,
      error.message || "Stored document PDF failed format verification."
    );
  }

  if (
    expectedSizeBytes !== null &&
    expectedSizeBytes !== undefined &&
    Number(expectedSizeBytes) !== normalizedBuffer.length
  ) {
    throw createStorageError(
      500,
      "Stored document PDF failed file size integrity verification."
    );
  }

  const normalizedExpected = String(expectedChecksum || "")
    .trim()
    .toLowerCase();

  if (!/^[a-f0-9]{64}$/.test(normalizedExpected)) {
    throw createStorageError(
      500,
      "Stored document PDF is missing a valid SHA-256 checksum."
    );
  }

  const actualChecksum = createHash("sha256")
    .update(normalizedBuffer)
    .digest("hex");

  const expectedBuf = Buffer.from(normalizedExpected, "utf8");
  const actualBuf = Buffer.from(actualChecksum, "utf8");

  if (
    expectedBuf.length !== actualBuf.length ||
    !timingSafeEqual(expectedBuf, actualBuf)
  ) {
    throw createStorageError(
      500,
      "Stored document PDF failed SHA-256 integrity verification."
    );
  }

  return {
    buffer: normalizedBuffer,
    sha256Checksum: actualChecksum,
    fileSizeBytes: normalizedBuffer.length,
  };
};

export const createDocumentIssuanceArtifactStorageService = ({
  DocumentIssuanceModel = getDocumentIssuanceModel(),
  DocumentIssuanceArtifactModel = getDocumentIssuanceArtifactModel(),
  markIssuanceIssuedFn = markIssuanceIssued,
} = {}) => {
  const storeDocumentIssuancePdf = async ({
    instituteId,
    issuanceId,
    buffer,
    uploadedBy = null,
    originalFileName = "",
  } = {}) => {
    if (!validId(instituteId)) {
      throw createStorageError(403, "Institute context is missing or invalid.");
    }

    if (!validId(issuanceId)) {
      throw createStorageError(400, "Invalid document issuance ID.");
    }

    const metadata = getDocumentIssuancePdfMetadata(buffer);

    const issuance = await DocumentIssuanceModel.findOne({
      _id: issuanceId,
      instituteId,
    })
      .select("_id instituteId issuanceNumber status artifact")
      .lean();

    if (!issuance) {
      throw createStorageError(
        404,
        "Document issuance not found for this institute."
      );
    }

    if (issuance.status !== "Pending") {
      throw createStorageError(
        409,
        `Cannot upload PDF because issuance status is "${issuance.status}". Only Pending issuances accept PDF uploads.`
      );
    }

    const safeFileName = sanitizePdfFileName(
      originalFileName,
      issuance.issuanceNumber || "document"
    );

    const previousArtifact = await DocumentIssuanceArtifactModel.findOne({
      instituteId,
      issuanceId,
    })
      .select("_id")
      .lean();

    const generatedAt = new Date();
    let storedArtifact;

    try {
      storedArtifact = await DocumentIssuanceArtifactModel.findOneAndUpdate(
        {
          instituteId,
          issuanceId,
        },
        {
          $set: {
            instituteId,
            issuanceId,
            storageProvider: "mongodb_binary",
            pdfData: buffer,
            mimeType: metadata.mimeType,
            fileSizeBytes: metadata.fileSizeBytes,
            sha256Checksum: metadata.sha256Checksum,
            originalFileName: safeFileName,
            uploadedBy: validId(uploadedBy) ? uploadedBy : null,
          },
        },
        {
          upsert: true,
          new: true,
          runValidators: true,
          setDefaultsOnInsert: true,
        }
      )
        .select("_id instituteId issuanceId mimeType fileSizeBytes sha256Checksum originalFileName")
        .lean();
    } catch (storageError) {
      await DocumentIssuanceModel.findOneAndUpdate(
        {
          _id: issuanceId,
          instituteId,
          status: "Pending",
        },
        {
          $set: {
            "artifact.storageStatus": "Failed",
          },
        }
      ).catch(() => {});

      throw storageError;
    }

    const serverStorageKey = `mongodb_binary:documentissuanceartifacts:${String(
      storedArtifact._id
    )}`;

    try {
      const updatedIssuance = await markIssuanceIssuedFn({
        instituteId,
        issuanceId,
        issuedAt: generatedAt,
        issuedBy: validId(uploadedBy) ? uploadedBy : null,
        artifact: {
          storageProvider: "mongodb_binary",
          storageKey: serverStorageKey,
          storageStatus: "Stored",
          mimeType: metadata.mimeType,
          fileSizeBytes: metadata.fileSizeBytes,
          sha256Checksum: metadata.sha256Checksum,
          originalFileName: safeFileName,
          generatedAt,
        },
      });

      return updatedIssuance;
    } catch (lifecycleError) {
      if (!previousArtifact && storedArtifact?._id) {
        await DocumentIssuanceArtifactModel.deleteOne({
          _id: storedArtifact._id,
          instituteId,
          issuanceId,
        }).catch(() => {});
      }

      if (lifecycleError?.statusCode !== 409) {
        await DocumentIssuanceModel.findOneAndUpdate(
          {
            _id: issuanceId,
            instituteId,
            status: "Pending",
          },
          {
            $set: {
              "artifact.storageStatus": "Failed",
            },
          }
        ).catch(() => {});
      }

      throw lifecycleError;
    }
  };

  /**
   * Lightweight reusable-issuance artifact check: verifies the immutable
   * DocumentIssuanceArtifact record and metadata without loading or rehashing
   * the multi-megabyte pdfData binary. Full SHA-256 verification still runs on
   * upload (storeDocumentIssuancePdf) and streaming (getDocumentIssuancePdf).
   */
  const verifyDocumentIssuanceArtifactMetadata = async ({
    instituteId,
    issuanceId,
    issuance = null,
  } = {}) => {
    if (!validId(instituteId)) {
      throw createStorageError(403, "Institute context is missing or invalid.");
    }

    const resolvedIssuanceId = issuance?._id || issuance?.id || issuanceId;
    if (!validId(resolvedIssuanceId)) {
      throw createStorageError(400, "Invalid document issuance ID.");
    }

    const targetIssuance =
      issuance ||
      (await DocumentIssuanceModel.findOne({
        _id: resolvedIssuanceId,
        instituteId,
      })
        .select("_id instituteId status artifact")
        .lean());

    if (!targetIssuance) {
      throw createStorageError(
        404,
        "Document issuance not found for this institute."
      );
    }

    if (
      targetIssuance.status === "Pending" ||
      targetIssuance.status === "Failed"
    ) {
      throw createStorageError(
        409,
        `Document PDF is not available while issuance status is "${targetIssuance.status}".`
      );
    }

    if (targetIssuance.artifact?.storageStatus !== "Stored") {
      throw createStorageError(
        404,
        "Document PDF artifact is not available in storage."
      );
    }

    const artifact = await DocumentIssuanceArtifactModel.findOne({
      instituteId,
      issuanceId: resolvedIssuanceId,
    })
      .select(
        "_id instituteId issuanceId storageProvider mimeType fileSizeBytes sha256Checksum"
      )
      .lean();

    if (!artifact) {
      throw createStorageError(
        404,
        "Document PDF binary was not found in storage."
      );
    }

    if (
      artifact.storageProvider !== "mongodb_binary" ||
      artifact.mimeType !== "application/pdf"
    ) {
      throw createStorageError(
        500,
        "Stored document PDF metadata has invalid provider or MIME type."
      );
    }

    const ledgerChecksum = String(
      targetIssuance.artifact?.sha256Checksum || ""
    )
      .trim()
      .toLowerCase();
    const artifactChecksum = String(artifact.sha256Checksum || "")
      .trim()
      .toLowerCase();

    if (
      !/^[a-f0-9]{64}$/.test(ledgerChecksum) ||
      !/^[a-f0-9]{64}$/.test(artifactChecksum) ||
      ledgerChecksum !== artifactChecksum
    ) {
      throw createStorageError(
        500,
        "Stored document PDF metadata checksum does not match ledger record."
      );
    }

    const ledgerSize = Number(targetIssuance.artifact?.fileSizeBytes);
    const artifactSize = Number(artifact.fileSizeBytes);
    if (
      !Number.isInteger(artifactSize) ||
      artifactSize < 100 ||
      artifactSize > MAX_DOCUMENT_ISSUANCE_PDF_SIZE ||
      ledgerSize !== artifactSize
    ) {
      throw createStorageError(
        500,
        "Stored document PDF metadata failed file size integrity verification."
      );
    }

    return {
      issuanceId: String(resolvedIssuanceId),
      sha256Checksum: artifactChecksum,
      fileSizeBytes: artifactSize,
      mimeType: artifact.mimeType,
    };
  };

  const getDocumentIssuancePdf = async ({ instituteId, issuanceId } = {}) => {
    if (!validId(instituteId)) {
      throw createStorageError(403, "Institute context is missing or invalid.");
    }

    if (!validId(issuanceId)) {
      throw createStorageError(400, "Invalid document issuance ID.");
    }

    const issuance = await DocumentIssuanceModel.findOne({
      _id: issuanceId,
      instituteId,
    }).lean();

    if (!issuance) {
      throw createStorageError(
        404,
        "Document issuance not found for this institute."
      );
    }

    if (issuance.status === "Pending" || issuance.status === "Failed") {
      throw createStorageError(
        409,
        `Document PDF is not available while issuance status is "${issuance.status}".`
      );
    }

    if (issuance.artifact?.storageStatus !== "Stored") {
      throw createStorageError(
        404,
        "Document PDF artifact is not available in storage."
      );
    }

    const artifact = await DocumentIssuanceArtifactModel.findOne({
      instituteId,
      issuanceId,
    })
      .select("+pdfData")
      .lean();

    if (!artifact || !artifact.pdfData) {
      throw createStorageError(
        404,
        "Document PDF binary was not found in storage."
      );
    }

    if (
      issuance.artifact?.sha256Checksum &&
      artifact.sha256Checksum &&
      issuance.artifact.sha256Checksum !== artifact.sha256Checksum
    ) {
      throw createStorageError(
        500,
        "Stored document PDF metadata checksum does not match ledger record."
      );
    }

    const verified = verifyDocumentIssuancePdfIntegrity({
      buffer: artifact.pdfData,
      expectedChecksum:
        issuance.artifact?.sha256Checksum || artifact.sha256Checksum,
      expectedSizeBytes:
        issuance.artifact?.fileSizeBytes ?? artifact.fileSizeBytes,
    });

    const safeFileName = sanitizePdfFileName(
      issuance.artifact?.originalFileName || artifact.originalFileName,
      issuance.issuanceNumber || "document"
    );

    return {
      issuance: serializeIssuanceDto(issuance),
      buffer: verified.buffer,
      sha256Checksum: verified.sha256Checksum,
      fileSizeBytes: verified.fileSizeBytes,
      mimeType: "application/pdf",
      fileName: safeFileName,
    };
  };

  const deleteDocumentIssuancePdf = async ({
    instituteId,
    issuanceId,
    force = false,
  } = {}) => {
    if (!validId(instituteId)) {
      throw createStorageError(403, "Institute context is missing or invalid.");
    }

    if (!validId(issuanceId)) {
      throw createStorageError(400, "Invalid document issuance ID.");
    }

    const issuance = await DocumentIssuanceModel.findOne({
      _id: issuanceId,
      instituteId,
    })
      .select("_id status")
      .lean();

    if (!issuance) {
      throw createStorageError(
        404,
        "Document issuance not found for this institute."
      );
    }

    if (
      !force &&
      ["Issued", "Superseded", "Revoked"].includes(issuance.status)
    ) {
      throw createStorageError(
        409,
        "Historical PDF artifacts for Issued, Superseded, or Revoked records cannot be deleted."
      );
    }

    const deleteResult = await DocumentIssuanceArtifactModel.deleteOne({
      instituteId,
      issuanceId,
    });

    await DocumentIssuanceModel.findOneAndUpdate(
      {
        _id: issuanceId,
        instituteId,
      },
      {
        $set: {
          "artifact.storageStatus": "Deleted",
        },
        $unset: {
          "artifact.storageKey": 1,
        },
      }
    );

    return {
      deletedCount: deleteResult.deletedCount || 0,
      issuanceId: String(issuanceId),
    };
  };

  return {
    storeDocumentIssuancePdf,
    verifyDocumentIssuanceArtifactMetadata,
    getDocumentIssuancePdf,
    deleteDocumentIssuancePdf,
  };
};

const defaultArtifactStorageService =
  createDocumentIssuanceArtifactStorageService();

export const storeDocumentIssuancePdf = (args) =>
  defaultArtifactStorageService.storeDocumentIssuancePdf(args);
export const verifyDocumentIssuanceArtifactMetadata = (args) =>
  defaultArtifactStorageService.verifyDocumentIssuanceArtifactMetadata(args);
export const getDocumentIssuancePdf = (args) =>
  defaultArtifactStorageService.getDocumentIssuancePdf(args);
export const deleteDocumentIssuancePdf = (args) =>
  defaultArtifactStorageService.deleteDocumentIssuancePdf(args);

export default defaultArtifactStorageService;
