import mongoose from "mongoose";
import {
  IssuanceServiceError,
  getIssuanceById,
  listIssuanceHistory,
} from "../services/documentIssuance.service.js";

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
