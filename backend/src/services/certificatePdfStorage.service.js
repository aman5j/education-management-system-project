import { createHash } from "crypto";
import mongoose from "mongoose";

import Certificate from "../models/Certificate.js";

export const MAX_CERTIFICATE_PDF_SIZE = 10 * 1024 * 1024;

export const validateCertificatePdfBuffer = (buffer) => {
  if (!Buffer.isBuffer(buffer)) {
    const error = new Error(
      "Certificate PDF must be uploaded as a binary file."
    );
    error.statusCode = 400;
    throw error;
  }

  if (buffer.length > MAX_CERTIFICATE_PDF_SIZE) {
    const error = new Error("Certificate PDF cannot exceed 10 MB.");
    error.statusCode = 413;
    throw error;
  }

  if (
    buffer.length < 100 ||
    buffer.subarray(0, 5).toString("ascii") !== "%PDF-"
  ) {
    const error = new Error("The uploaded file is not a complete, valid PDF.");
    error.statusCode = 400;
    throw error;
  }

  const tail = buffer
    .subarray(Math.max(0, buffer.length - 2048))
    .toString("latin1");
  if (!tail.includes("%%EOF")) {
    const error = new Error("The uploaded PDF is incomplete.");
    error.statusCode = 400;
    throw error;
  }

  return buffer;
};

export const getCertificatePdfMetadata = (buffer) => {
  validateCertificatePdfBuffer(buffer);
  return {
    checksum: createHash("sha256").update(buffer).digest("hex"),
    size: buffer.length,
    contentType: "application/pdf",
  };
};

const scopedQuery = (certificateId, instituteId, conditions = {}) => {
  if (
    !mongoose.isValidObjectId(certificateId) ||
    !mongoose.isValidObjectId(instituteId)
  ) {
    throw new Error(
      "Valid certificate and institute IDs are required for PDF storage."
    );
  }

  return { ...conditions, _id: certificateId, instituteId };
};

// Atomic replacement; callers provide lifecycle/token/checksum predicates and
// lifecycle updates. The scope keys are always applied by this service.
export const storeCertificatePdf = async ({
  certificateId,
  instituteId,
  buffer,
  conditions,
  set = {},
  unset = {},
  push = {},
  select = "_id certificateNo generationState status certificateUrl issueDate pdfSize",
}) => {
  validateCertificatePdfBuffer(buffer);
  const metadata = getCertificatePdfMetadata(buffer);
  const updated = await Certificate.findOneAndUpdate(
    scopedQuery(certificateId, instituteId, conditions),
    {
      $set: {
        ...set,
        certificatePdfData: buffer,
        pdfChecksum: metadata.checksum,
        pdfSize: metadata.size,
        pdfContentType: metadata.contentType,
      },
      ...(Object.keys(unset).length ? { $unset: unset } : {}),
      ...(Object.keys(push).length ? { $push: push } : {}),
    },
    { new: true, runValidators: true }
  ).select(select);

  return updated;
};

export const getCertificatePdfForStreaming = ({
  certificateId,
  instituteId,
  conditions = {},
}) =>
  Certificate.findOne(scopedQuery(certificateId, instituteId, conditions))
    .select("+certificatePdfData +pdfChecksum")
    .lean();

export const clearCertificatePdf = ({
  certificateId,
  instituteId,
  conditions = {},
}) =>
  Certificate.findOneAndUpdate(
    scopedQuery(certificateId, instituteId, conditions),
    {
      $unset: { certificatePdfData: 1, pdfChecksum: 1, pdfSize: 1 },
      $set: { pdfContentType: "application/pdf" },
    },
    { new: true }
  ).select("_id certificateNo generationState status");
