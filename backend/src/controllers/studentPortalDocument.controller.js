import fs from "fs/promises";
import path from "path";
import mongoose from "mongoose";

import Student from "../models/Student.js";
import { IssuanceServiceError } from "../services/documentIssuance.service.js";
import {
  getStudentOfficialDocumentById,
  getStudentOfficialDocumentPdf,
  listStudentOfficialDocuments,
  resolveAuthenticatedStudentContext,
} from "../services/studentOfficialDocument.service.js";

const documentsDirectory = path.resolve(
  process.cwd(),
  "private_uploads",
  "students",
  "documents"
);

const fail = (res, status, message) =>
  res.status(status).json({
    success: false,
    message,
  });

const getAuthenticatedStudent = async (req) => {
  if (req.user?.role !== "student") {
    return null;
  }

  const studentId = req.user?.studentRecord;

  if (!mongoose.isValidObjectId(studentId)) {
    return null;
  }

  return Student.findOne({ _id: studentId, instituteId: req.institute?.instituteId })
    .select("_id rollNo firstName surname uploadDocument")
    .lean();
};

const getSafeFilePath = (document) => {
  if (!document?.fileName) return null;

  const fileName = path.basename(document.fileName);

  if (
    fileName !== document.fileName ||
    !/^[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/.test(fileName)
  ) {
    return null;
  }

  return path.join(documentsDirectory, fileName);
};

const findDocument = (student, documentId) => {
  if (!mongoose.isValidObjectId(documentId)) return null;

  return (student.uploadDocument || []).find(
    (document) => String(document._id) === String(documentId)
  );
};

/**
 * GET /api/student-portal/documents
 * Returns documents belonging only to the authenticated student.
 */
export const getMyDocuments = async (req, res, next) => {
  try {
    const student = await getAuthenticatedStudent(req);

    if (!student) {
      return fail(
        res,
        409,
        "Your login is not linked to a valid student record."
      );
    }

    const documents = Array.isArray(student.uploadDocument)
      ? [...student.uploadDocument]
          .sort(
            (a, b) =>
              new Date(b.uploadedAt || 0).getTime() -
              new Date(a.uploadedAt || 0).getTime()
          )
          .map((document) => ({
            id: String(document._id),
            originalName: document.originalName || "Document",
            mimeType: document.mimeType || "application/octet-stream",
            fileSize: Number(document.fileSize || 0),
            uploadedAt: document.uploadedAt || null,
          }))
      : [];

    return res.status(200).json({
      success: true,
      data: {
        student: {
          rollNo: student.rollNo || "",
          name: [student.firstName, student.surname]
            .filter(Boolean)
            .join(" "),
        },
        totalDocuments: documents.length,
        documents,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Shared secure file response for view and download.
 */
const sendMyDocument = async (req, res, next, disposition) => {
  try {
    const student = await getAuthenticatedStudent(req);

    if (!student) {
      return fail(
        res,
        409,
        "Your login is not linked to a valid student record."
      );
    }

    const document = findDocument(student, req.params.documentId);

    if (!document) {
      return fail(res, 404, "Document not found.");
    }

    const filePath = getSafeFilePath(document);

    if (!filePath) {
      return fail(res, 400, "Invalid document file path.");
    }

    await fs.access(filePath);

    const safeName = String(document.originalName || "document")
      .replace(/[\r\n"]/g, "_")
      .slice(0, 180);

    res.setHeader(
      "Content-Type",
      document.mimeType || "application/octet-stream"
    );

    res.setHeader(
      "Content-Disposition",
      `${disposition}; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(
        safeName
      )}`
    );

    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");

    if (disposition === "inline") {
      return res.sendFile(filePath);
    }

    return res.download(filePath, safeName);
  } catch (error) {
    if (error.code === "ENOENT") {
      return fail(res, 404, "Document file not found on the server.");
    }

    next(error);
  }
};

export const viewMyDocument = (req, res, next) =>
  sendMyDocument(req, res, next, "inline");

export const downloadMyDocument = (req, res, next) =>
  sendMyDocument(req, res, next, "attachment");

const handleOfficialDocumentError = (res, error, next) => {
  if (error instanceof IssuanceServiceError) {
    const status = error.statusCode || 500;
    const message =
      status >= 500
        ? "Unable to retrieve a verified copy of this document."
        : error.message;

    return fail(res, status, message);
  }

  return next(error);
};

/**
 * GET /api/student-portal/documents/official
 * Returns official issued documents belonging only to the authenticated student.
 */
export const getMyOfficialDocuments = async (req, res, next) => {
  try {
    const { instituteId, studentId } =
      await resolveAuthenticatedStudentContext({
        user: req.user,
        institute: req.institute,
      });

    const result = await listStudentOfficialDocuments({
      instituteId,
      studentId,
      documentType: req.query?.documentType,
      status: req.query?.status,
      includeHistory: req.query?.includeHistory,
    });

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return handleOfficialDocumentError(res, error, next);
  }
};

/**
 * GET /api/student-portal/documents/official/:issuanceId
 * Returns safe metadata for one official issuance owned by the authenticated student.
 */
export const getMyOfficialDocumentById = async (req, res, next) => {
  try {
    const { instituteId, studentId } =
      await resolveAuthenticatedStudentContext({
        user: req.user,
        institute: req.institute,
      });

    const document = await getStudentOfficialDocumentById({
      instituteId,
      studentId,
      issuanceId: req.params.issuanceId,
    });

    return res.status(200).json({
      success: true,
      data: {
        document,
      },
    });
  } catch (error) {
    return handleOfficialDocumentError(res, error, next);
  }
};

/**
 * Shared secure official PDF streaming response for view and download.
 */
const sendMyOfficialDocument = async (req, res, next, disposition) => {
  try {
    const { instituteId, studentId } =
      await resolveAuthenticatedStudentContext({
        user: req.user,
        institute: req.institute,
      });

    const pdfResult = await getStudentOfficialDocumentPdf({
      instituteId,
      studentId,
      issuanceId: req.params.issuanceId,
    });

    const safeFileName = String(pdfResult.fileName || "official-document.pdf")
      .replace(/[\r\n"\\/]/g, "_")
      .slice(0, 180);

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `${disposition}; filename="${safeFileName}"; filename*=UTF-8''${encodeURIComponent(
        safeFileName
      )}`
    );

    if (
      Number.isFinite(Number(pdfResult.fileSizeBytes)) &&
      Number(pdfResult.fileSizeBytes) > 0
    ) {
      res.setHeader("Content-Length", String(pdfResult.fileSizeBytes));
    }

    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");

    return res.status(200).end(pdfResult.buffer);
  } catch (error) {
    return handleOfficialDocumentError(res, error, next);
  }
};

export const viewMyOfficialDocument = (req, res, next) =>
  sendMyOfficialDocument(req, res, next, "inline");

export const downloadMyOfficialDocument = (req, res, next) =>
  sendMyOfficialDocument(req, res, next, "attachment");
