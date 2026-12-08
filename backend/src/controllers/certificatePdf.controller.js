
import fs from "fs";
import path from "path";
import mongoose from "mongoose";
import { createHash } from "crypto";

import Certificate from "../models/Certificate.js";
import Student from "../models/Student.js";
import Course from "../models/Course.js";

import { getCertificateOutputDirectory } from "../services/certificatePdf.service.js";

import {
  toCertificatePdfBuffer,
  validateCertificatePdfBuffer,
} from "../services/certificatePdfStorage.service.js";

const fail = (res, status, message) =>
  res.status(status).json({
    success: false,
    message,
  });

const getSafeFileName = (certificateNo) =>
  `certificate-${String(certificateNo || "certificate")
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 100)}.pdf`;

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
 * Verify and stream the PDF already loaded with the certificate.
 * This avoids a second MongoDB lookup.
 */
const sendStoredCertificatePdf = (res, certificate, next) => {
  const buffer = toCertificatePdfBuffer(
    certificate.certificatePdfData
  );

  if (buffer?.length) {
    try {
      validateCertificatePdfBuffer(buffer);

      const expectedChecksum = String(
        certificate.pdfChecksum || ""
      ).trim();

      if (expectedChecksum) {
        const actualChecksum = createHash("sha256")
          .update(buffer)
          .digest("hex");

        if (actualChecksum !== expectedChecksum) {
          return fail(
            res,
            500,
            "Stored certificate PDF failed integrity verification."
          );
        }
      }
    } catch (error) {
      return fail(
        res,
        500,
        error.message || "Stored certificate PDF is invalid."
      );
    }

    setPdfHeaders(
      res,
      getSafeFileName(certificate.certificateNo),
      buffer.length
    );

    return res.status(200).end(buffer);
  }

  // Continue to legacy local storage only for genuine legacy file URLs.
  return sendLegacyCertificatePdf(res, certificate, next);
};

/**
 * Keep historical local PDFs accessible during migration.
 * Never interpret an application API route as a local file path.
 */
const sendLegacyCertificatePdf = (res, certificate, next) => {
  const storedUrl = String(certificate.certificateUrl || "");

  if (!storedUrl.startsWith("/uploads/certificates/")) {
    return fail(
      res,
      404,
      "Certificate PDF binary was not found in MongoDB."
    );
  }

  const fileName = path.basename(storedUrl);

  if (
    !fileName ||
    fileName !== storedUrl.split("/").pop() ||
    !fileName.toLowerCase().endsWith(".pdf")
  ) {
    return fail(res, 400, "Invalid legacy certificate PDF path.");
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
    if (error.code === "ENOENT" && !res.headersSent) {
      return fail(
        res,
        404,
        "Certificate PDF file was not found in legacy storage."
      );
    }

    if (!res.headersSent) {
      return next(error);
    }

    return res.destroy(error);
  });

  setPdfHeaders(
    res,
    getSafeFileName(certificate.certificateNo)
  );

  stream.pipe(res);
};

/**
 * Admin PDF retrieval.
 *
 * Both certificate metadata and PDF binary are retrieved in
 * one institute-scoped MongoDB query.
 */
export const getAdminCertificatePdf = async (req, res, next) => {
  try {
    const { id } = req.params;
    const instituteId = req.institute?.instituteId;

    if (!mongoose.isValidObjectId(id)) {
      return fail(res, 400, "Invalid certificate ID.");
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
      instituteId,
    })
      .select(
        [
          "_id",
          "instituteId",
          "certificateNo",
          "generationState",
          "status",
          "certificateUrl",
          "pdfSize",
          "+certificatePdfData",
          "+pdfChecksum",
        ].join(" ")
      )
      .lean();

    if (!certificate) {
      return fail(res, 404, "Certificate not found.");
    }

    if (
      certificate.generationState !== "Generated" ||
      !certificate.certificateUrl
    ) {
      return fail(
        res,
        409,
        "Certificate PDF is not generated."
      );
    }

    return sendStoredCertificatePdf(
      res,
      certificate,
      next
    );
  } catch (error) {
    return next(error);
  }
};

/**
 * Student PDF retrieval.
 *
 * Student identity is taken only from the authenticated session.
 * The student must own the shared certificate in the same institute.
 */
export const getStudentCertificatePdf = async (req, res, next) => {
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
      instituteId,
      status: "Shared",
      generationState: "Generated",
      certificateUrl: { $ne: "" },
    })
      .select(
        [
          "_id",
          "instituteId",
          "student_id",
          "certificateNo",
          "course_id",
          "generationState",
          "status",
          "certificateUrl",
          "pdfSize",
          "+certificatePdfData",
          "+pdfChecksum",
        ].join(" ")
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

    return sendStoredCertificatePdf(
      res,
      certificate,
      next
    );
  } catch (error) {
    return next(error);
  }
};
