
import "dotenv/config";
import mongoose from "mongoose";
import dns from "dns";
import { createHash } from "crypto";

import Certificate from "./src/models/Certificate.js";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

const certificateId = "6b17c573c96e0240b0a44f90";
const instituteId = "6b043c48e57a8a80613964cf";

const run = async () => {
  try {
    console.log("Certificate ID:", certificateId, certificateId.length);
    console.log("Institute ID:", instituteId, instituteId.length);

    if (!process.env.MONGO_URI) {
      throw new Error("MONGO_URI is missing from backend/.env");
    }

    await mongoose.connect(process.env.MONGO_URI);

    console.log("\nConnected database:", mongoose.connection.name);
    console.log("Certificate collection:", Certificate.collection.name);

    const certificate = await Certificate.findOne({
      _id: certificateId,
      instituteId,
    })
      .select(
        "_id instituteId certificateNo generationState status certificateUrl pdfSize pdfContentType +certificatePdfData +pdfChecksum"
      )
      .lean();

    if (!certificate) {
      const exists = await Certificate.exists({
        _id: certificateId,
      });

      console.log(
        "\nRESULT:",
        exists
          ? "INSTITUTE_SCOPE_MISMATCH"
          : "CERTIFICATE_ID_NOT_FOUND"
      );
      return;
    }

    const value = certificate.certificatePdfData;

    const buffer = value
      ? Buffer.isBuffer(value)
        ? value
        : Buffer.from(value.buffer || value)
      : null;

    const checksum = buffer
      ? createHash("sha256").update(buffer).digest("hex")
      : "";

    const tail = buffer
      ? buffer
          .subarray(Math.max(0, buffer.length - 2048))
          .toString("latin1")
      : "";

    const checks = {
      generationStateGenerated:
        certificate.generationState === "Generated",

      certificateUrlPresent:
        Boolean(certificate.certificateUrl),

      pdfBinaryPresent:
        Boolean(buffer?.length),

      pdfHeaderValid:
        buffer?.subarray(0, 5).toString("ascii") === "%PDF-",

      pdfEofValid:
        tail.includes("%%EOF"),

      checksumValid:
        Boolean(certificate.pdfChecksum) &&
        checksum === certificate.pdfChecksum,
    };

    console.log("\nCERTIFICATE:", {
      certificateNo: certificate.certificateNo,
      generationState: certificate.generationState,
      status: certificate.status,
      certificateUrl: certificate.certificateUrl,
      pdfSizeInDatabase: certificate.pdfSize,
      actualBinarySize: buffer?.length || 0,
      instituteMatches: String(certificate.instituteId) === instituteId,
    });

    console.log("\nPDF CHECKS:");

    for (const [name, passed] of Object.entries(checks)) {
      console.log(`${passed ? "PASS" : "FAIL"}: ${name}`);
    }

    console.log(
      "\nOVERALL:",
      Object.values(checks).every(Boolean)
        ? "DATABASE_PDF_CHECKS_PASSED"
        : "DATABASE_PDF_CHECKS_FAILED"
    );
  } catch (error) {
    console.error("\nDIAGNOSTIC_FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
};

run();
