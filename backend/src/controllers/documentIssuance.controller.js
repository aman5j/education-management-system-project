import mongoose from "mongoose";
import DocumentDesign from "../models/DocumentDesign.js";
import CertificateDesign from "../models/CertificateDesign.js";
import {
  IssuanceServiceError,
  createPendingIssuance,
  getIssuanceById,
  listIssuanceHistory,
  markIssuanceFailed,
  prepareReusableOrPendingIssuance,
  revokeIssuance,
} from "../services/documentIssuance.service.js";
import {
  getDocumentIssuancePdf,
  storeDocumentIssuancePdf,
} from "../services/documentIssuanceArtifactStorage.service.js";
import {
  ISSUANCE_VERIFICATION_DOCUMENT_TYPES,
  prepareIssuanceVerification,
} from "../services/documentVerification.service.js";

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
 * POST /api/document-issuances/prepare
 *
 * Orchestrates Pending issuance creation and deterministic issuance-linked QR preparation
 * for the four generic Document Studio document types.
 */
export const prepareDocumentIssuance = async (req, res, next) => {
  try {
    const instituteId = requireInstituteId(req, res);
    if (!instituteId) return;

    const {
      documentType,
      sourceRecordId,
      idempotencyKey,
      designSnapshot,
      sourceSnapshot,
      reissueOf,
      supersedesIssuanceId,
      reuseExisting = true,
      forceReissue = false,
    } = req.body || {};

    if (!ISSUANCE_VERIFICATION_DOCUMENT_TYPES.includes(documentType)) {
      return res.status(400).json({
        success: false,
        message:
          "Unsupported documentType. Official Document Studio issuance supports certificate, paymentReceipt, admissionForm, studentIdCard, and hallTicket.",
      });
    }

    const requestedDesignId =
      designSnapshot && typeof designSnapshot === "object"
        ? designSnapshot.documentDesignId || null
        : null;

    const hasDesignContext =
      Boolean(requestedDesignId) ||
      (documentType === "certificate"
        ? Boolean(
            await CertificateDesign.exists({
              instituteId,
              status: "Active",
              isDefault: true,
            })
          )
        : Boolean(
            await DocumentDesign.exists({
              instituteId,
              documentType,
            })
          ));

    const prepared = hasDesignContext
      ? await prepareReusableOrPendingIssuance({
          instituteId,
          documentType,
          sourceRecordId,
          issuedBy: actorId(req),
          idempotencyKey,
          reissueOf,
          supersedesIssuanceId,
          designId: requestedDesignId,
          designSnapshot,
          sourceSnapshot,
          reuseExisting: Boolean(reuseExisting),
          forceReissue: Boolean(forceReissue),
          storageProvider: "mongodb_binary",
        })
      : await createPendingIssuance({
          instituteId,
          documentType,
          sourceRecordId,
          issuedBy: actorId(req),
          idempotencyKey,
          reissueOf,
          supersedesIssuanceId,
          designSnapshot,
          sourceSnapshot,
          storageProvider: "mongodb_binary",
        });

    if (
      prepared.issuance.status === "Revoked" ||
      prepared.issuance.status === "Failed" ||
      prepared.issuance.status === "Superseded"
    ) {
      return res.status(409).json({
        success: false,
        message: `Cannot prepare verification for an issuance in status "${prepared.issuance.status}".`,
      });
    }

    // Concurrent requests hitting an active Pending reservation owned by another caller
    // receive an in-progress status instead of duplicating or hijacking the upload.
    if (prepared.inProgress && !prepared.idempotentReplay) {
      return res.status(202).json({
        success: true,
        message:
          "An official document issuance for this content is already in progress.",
        data: {
          idempotentReplay: false,
          reusedExisting: false,
          inProgress: true,
          issuance: prepared.issuance,
          verification: null,
        },
      });
    }

    const verificationResult = await prepareIssuanceVerification({
      instituteId,
      issuance: prepared.issuance,
      issuedBy: actorId(req),
      skipQrImage: Boolean(prepared.reusedExisting),
      preverifiedVerificationId: prepared.reusedExisting
        ? prepared.verificationId || null
        : null,
    });

    return res.status(prepared.created ? 201 : 200).json({
      success: true,
      message: prepared.reusedExisting
        ? "Existing valid official document issuance reused."
        : "Document issuance prepared with official QR verification metadata.",
      data: {
        idempotentReplay: Boolean(prepared.idempotentReplay),
        reusedExisting: Boolean(prepared.reusedExisting),
        inProgress: Boolean(prepared.inProgress),
        ...(prepared.reuseReason ? { reuseReason: prepared.reuseReason } : {}),
        issuance: prepared.issuance,
        verification: {
          verificationId: String(verificationResult.verification._id),
          issuanceId: prepared.issuance.id,
          issuanceNumber: prepared.issuance.issuanceNumber,
          verificationCode: prepared.issuance.issuanceNumber,
          verificationUrl: verificationResult.verificationUrl,
          qrDataUrl: verificationResult.qrDataUrl,
        },
      },
    });
  } catch (error) {
    if (error instanceof IssuanceServiceError || error?.statusCode) {
      return res.status(error.statusCode || 400).json({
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
 * POST /api/document-issuances/:id/fail
 *
 * Marks a Pending issuance as Failed and revokes its linked verification record.
 */
export const failDocumentIssuance = async (req, res, next) => {
  try {
    const instituteId = requireInstituteId(req, res);
    if (!instituteId) return;

    const failed = await markIssuanceFailed({
      instituteId,
      issuanceId: req.params.id,
      failureReason: req.body?.failureReason || "Document issuance aborted.",
    });

    return res.status(200).json({
      success: true,
      message: "Document issuance marked Failed and verification revoked.",
      data: failed,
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
 * POST /api/document-issuances/:id/revoke
 *
 * Revokes an Issued document issuance and its linked verification record while
 * preserving the private PDF artifact and immutable ledger snapshot.
 */
export const revokeDocumentIssuance = async (req, res, next) => {
  try {
    const instituteId = requireInstituteId(req, res);
    if (!instituteId) return;

    const revoked = await revokeIssuance({
      instituteId,
      issuanceId: req.params.id,
      revokedBy: actorId(req),
      reason: req.body?.reason,
    });

    return res.status(200).json({
      success: true,
      message: "Document issuance and linked verification revoked.",
      data: revoked,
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
