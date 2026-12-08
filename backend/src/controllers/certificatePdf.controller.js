
import fs from "fs";
import path from "path";
import mongoose from "mongoose";

import Certificate from "../models/Certificate.js";
import Student from "../models/Student.js";
import Course from "../models/Course.js";

import {
  getCertificateOutputDirectory,
} from "../services/certificatePdf.service.js";

import {
  getCertificatePdfObject,
} from "../services/certificateStorage.service.js";

const fail = (res, status, message) =>
  res.status(status).json({
    success: false,
    message,
  });

const isMissingR2Object = (error) => {
  const statusCode =
    error?.$metadata?.httpStatusCode ||
    error?.statusCode ||
    error?.status;

  return (
    error?.name === "NoSuchKey" ||
    error?.name === "NotFound" ||
    error?.Code === "NoSuchKey" ||
    Number(statusCode) === 404
  );
};

const getSafeFileName = (certificateNo) => {
  const safeNumber = String(certificateNo || "certificate")
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 100);

  return `certificate-${safeNumber}.pdf`;
};

const setPdfHeaders = (res, fileName, contentLength = null) => {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `inline; filename="${fileName}"`
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");

  if (
    Number.isFinite(Number(contentLength)) &&
    Number(contentLength) > 0
  ) {
    res.setHeader("Content-Length", Number(contentLength));
  }
};

/**
 * Legacy compatibility:
 * Old certificates were stored in backend/uploads/certificates.
 * New certificates use certificateStorageKey and private R2.
 */
const sendLegacyCertificatePdf = (
  res,
  certificate,
  next
) => {
  const storedUrl = String(certificate.certificateUrl || "");
  const fileName = path.basename(storedUrl);

  if (
    !storedUrl.startsWith("/uploads/certificates/") ||
    !fileName ||
    fileName !== storedUrl.split("/").pop() ||
    !fileName.toLowerCase().endsWith(".pdf")
  ) {
    return fail(res, 404, "Certificate PDF is unavailable.");
  }

  const outputDirectory = path.resolve(
    getCertificateOutputDirectory()
  );

  const filePath = path.resolve(outputDirectory, fileName);

  if (!filePath.startsWith(outputDirectory + path.sep)) {
    return fail(res, 400, "Invalid certificate file path.");
  }

  const stream = fs.createReadStream(filePath);

  stream.on("error", (error) => {
    if (error.code === "ENOENT") {
      if (!res.headersSent) {
        return fail(
          res,
          404,
          "Certificate PDF file was not found in legacy storage."
        );
      }

      return res.destroy(error);
    }

    if (!res.headersSent) {
      next(error);
    } else {
      res.destroy(error);
    }
  });

  setPdfHeaders(
    res,
    getSafeFileName(certificate.certificateNo)
  );

  stream.pipe(res);
};

/**
 * New certificates are streamed from private R2.
 * The object key is selected internally and never returned to the client.
 */
const sendR2CertificatePdf = async (
  req,
  res,
  certificate,
  next
) => {
  const instituteId = String(req.institute?.instituteId || "");
  const objectKey = String(certificate.certificateStorageKey || "");

  if (!instituteId || !objectKey) {
    return fail(res, 404, "Certificate PDF is unavailable.");
  }

  // Prevent a certificate from referencing another institute's R2 folder.
  const expectedPrefix = `certificates/${instituteId}/`;

  if (
    !objectKey.startsWith(expectedPrefix) ||
    objectKey.includes("..") ||
    objectKey.includes("\\")
  ) {
    return fail(res, 404, "Certificate PDF is unavailable.");
  }

  let storedObject;

  try {
    storedObject = await getCertificatePdfObject(objectKey);
  } catch (error) {
    if (isMissingR2Object(error)) {
      return fail(res, 404, "Certificate PDF was not found in storage.");
    }

    return next(error);
  }

  if (
    !storedObject?.Body ||
    typeof storedObject.Body.pipe !== "function"
  ) {
    return fail(res, 404, "Certificate PDF is unavailable.");
  }

  const stream = storedObject.Body;

  stream.on("error", (error) => {
    if (!res.headersSent) {
      next(error);
    } else {
      res.destroy(error);
    }
  });

  setPdfHeaders(
    res,
    getSafeFileName(certificate.certificateNo),
    storedObject.ContentLength || certificate.pdfSize
  );

  stream.pipe(res);
};

const sendCertificatePdf = async (
  req,
  res,
  certificate,
  next
) => {
  if (certificate.certificateStorageKey) {
    return sendR2CertificatePdf(
      req,
      res,
      certificate,
      next
    );
  }

  // Existing certificates without an R2 key remain readable
  // through their original local-disk PDF.
  return sendLegacyCertificatePdf(
    res,
    certificate,
    next
  );
};

/**
 * GET /api/certificates/:id/pdf
 * Admin-only. Authentication and role checks are in certificate.routes.js.
 */
export const getAdminCertificatePdf = async (
  req,
  res,
  next
) => {
  try {
    const { id } = req.params;
    const instituteId = req.institute?.instituteId;

    if (!mongoose.isValidObjectId(id)) {
      return fail(res, 400, "Invalid certificate ID.");
    }

    if (!mongoose.isValidObjectId(instituteId)) {
      return fail(res, 403, "Institute context is missing or invalid.");
    }

    const certificate = await Certificate.findOne({
      _id: id,
      instituteId,
    })
      .select(
        "_id certificateNo generationState status certificateUrl pdfSize +certificateStorageKey"
      )
      .lean();

    if (!certificate) {
      return fail(res, 404, "Certificate not found.");
    }

    if (
      certificate.generationState !== "Generated" ||
      !certificate.certificateUrl
    ) {
      return fail(res, 409, "Certificate PDF is not generated.");
    }

    return sendCertificatePdf(
      req,
      res,
      certificate,
      next
    );
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/student-portal/certificates/:id/pdf
 * Student-only.
 *
 * Ownership is derived from req.user.studentRecord.
 * The student cannot provide another student ID.
 */
export const getStudentCertificatePdf = async (
  req,
  res,
  next
) => {
  try {
    const { id } = req.params;
    const studentId = req.user?.studentRecord;
    const instituteId = req.institute?.instituteId;

    if (!mongoose.isValidObjectId(id)) {
      return fail(res, 400, "Invalid certificate ID.");
    }

    if (!mongoose.isValidObjectId(studentId)) {
      return fail(
        res,
        403,
        "Your login is not linked to a valid student record."
      );
    }

    if (!mongoose.isValidObjectId(instituteId)) {
      return fail(
        res,
        403,
        "Institute context is missing or invalid."
      );
    }

    const certificate = await Certificate.findOne({
      _id: id,
      student_id: studentId,
      status: "Shared",
      instituteId,
      generationState: "Generated",
      certificateUrl: { $ne: "" },
    })
      .select(
        "_id certificateNo course_id generationState status certificateUrl pdfSize +certificateStorageKey"
      )
      .lean();

    if (!certificate) {
      return fail(
        res,
        404,
        "Shared certificate not found or access denied."
      );
    }

    const [studentExists, courseExists] = await Promise.all([
      Student.exists({
        _id: studentId,
        instituteId,
      }),
      Course.exists({
        _id: certificate.course_id,
        instituteId,
      }),
    ]);

    if (!studentExists || !courseExists) {
      return fail(
        res,
        404,
        "Certificate references could not be verified for this institute."
      );
    }

    return sendCertificatePdf(
      req,
      res,
      certificate,
      next
    );
  } catch (error) {
    next(error);
  }
};
