import mongoose from "mongoose";
import {
  IssuanceServiceError,
  getIssuanceById,
  listIssuanceHistory,
} from "../services/documentIssuance.service.js";
import {
  getDocumentIssuancePdf,
  storeDocumentIssuancePdf,
} from "../services/documentIssuanceArtifactStorage.service.js";

const actorId = (req) => req.user?._id || req.user?.id || null;

const requireInstituteId = (req, res) => {
  const instituteId = req.institute?.instituteId;

  if (!instituteId || !mongoose.isValidObjectId(instituteId)) {
    res.status(403).json({
      success: false,
      message: "Institute context is missing or invalid.",
    });
    return null;
  }

  return instituteId;
};

/**
 * GET /api/document-issuances
 *
 * Tenant-scoped, admin-authorized issuance ledger history list.
 */
export const getDocumentIssuances = async (req, res, next) => {
  try {
    const instituteId = requireInstituteId(req, res);
    if (!instituteId) return;

    const {
      documentType,
      status,
      sourceRecordId,
      search = "",
      page = 1,
      limit = 20,
    } = req.query;

    const result = await listIssuanceHistory({
      instituteId,
      documentType,
      status,
      sourceRecordId,
      search,
      page,
      limit,
    });

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    if (error instanceof IssuanceServiceError) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    return next(error);
  }
};

/**
 * GET /api/document-issuances/:id
 *
 * Tenant-scoped, admin-authorized issuance detail lookup.
 */
export const getDocumentIssuance = async (req, res, next) => {
  try {
    const instituteId = requireInstituteId(req, res);
    if (!instituteId) return;

    const issuance = await getIssuanceById({
      instituteId,
      issuanceId: req.params.id,
    });

    return res.status(200).json({
      success: true,
      data: issuance,
    });
  } catch (error) {
    if (error instanceof IssuanceServiceError) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    return next(error);
  }
};

/**
 * POST /api/document-issuances/:id/artifact
 *
 * Stores a private PDF binary for a Pending issuance and marks it Issued.
 */
export const uploadDocumentIssuanceArtifact = async (req, res, next) => {
  try {
    const instituteId = requireInstituteId(req, res);
    if (!instituteId) return;

    const pdfFile = req.file;
    if (!pdfFile || !pdfFile.buffer) {
      return res.status(400).json({
        success: false,
        message: "Please upload a PDF file under the 'pdf' form field.",
      });
    }

    if (pdfFile.mimetype !== "application/pdf") {
      return res.status(400).json({
        success: false,
        message: "Only PDF document files are allowed.",
      });
    }

    const updatedIssuance = await storeDocumentIssuancePdf({
      instituteId,
      issuanceId: req.params.id,
      buffer: pdfFile.buffer,
      uploadedBy: actorId(req),
      originalFileName: pdfFile.originalname || "",
    });

    return res.status(200).json({
      success: true,
      message: "Document PDF artifact stored and issuance marked Issued.",
      data: updatedIssuance,
    });
  } catch (error) {
    if (error instanceof IssuanceServiceError) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    return next(error);
  }
};

/**
 * GET /api/document-issuances/:id/pdf
 *
 * Verifies checksum integrity and streams an issued private PDF artifact.
 */
export const getDocumentIssuancePdfStream = async (req, res, next) => {
  try {
    const instituteId = requireInstituteId(req, res);
    if (!instituteId) return;

    const pdfResult = await getDocumentIssuancePdf({
      instituteId,
      issuanceId: req.params.id,
    });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${pdfResult.fileName}"`
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Length", String(pdfResult.fileSizeBytes));

    return res.status(200).end(pdfResult.buffer);
  } catch (error) {
    if (error instanceof IssuanceServiceError) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    return next(error);
  }
};
