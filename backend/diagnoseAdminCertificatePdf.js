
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
    if (!process.env.MONGO_URI) {
      throw new Error("MONGO_URI missing in backend/.env");
    }

    console.log("Connecting to MongoDB using IPv4...");

    await mongoose.connect(process.env.MONGO_URI, {
      family: 4,
      serverSelectionTimeoutMS: 30000,
      connectTimeoutMS: 30000,
      socketTimeoutMS: 60000,
      maxPoolSize: 1,
      minPoolSize: 0,
    });

    console.log("CONNECTED:", mongoose.connection.name);
    console.log("COLLECTION:", Certificate.collection.name);
    console.log("Searching certificate...");

    const certificate = await Certificate.findOne({
      _id: certificateId,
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
          "pdfContentType",
          "+certificatePdfData",
          "+pdfChecksum",
        ].join(" ")
      )
      .maxTimeMS(30000)
      .lean();

    if (!certificate) {
      console.log("Certificate not found in requested institute.");

      const exists = await Certificate.exists({
        _id: certificateId,
      }).maxTimeMS(30000);

      console.log(
        "RESULT:",
        exists
          ? "INSTITUTE_SCOPE_MISMATCH"
          : "CERTIFICATE_ID_NOT_FOUND"
      );

      return;
    }

    console.log("CERTIFICATE FOUND.");
    console.log("Reading PDF binary...");

    const value = certificate.certificatePdfData;

    let buffer = null;

    if (value) {
      if (Buffer.isBuffer(value)) {
        buffer = value;
      } else if (value.buffer) {
        buffer = Buffer.from(value.buffer);
      } else {
        buffer = Buffer.from(value);
      }
    }

    const checksum = buffer
      ? createHash("sha256").update(buffer).digest("hex")
      : "";

    const tail = buffer
      ? buffer
          .subarray(Math.max(0, buffer.length - 2048))
          .toString("latin1")
      : "";

    const checks = {
      correctInstitute:
        String(certificate.instituteId) === instituteId,

      generated:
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

    console.log("\nCERTIFICATE DETAILS:");
    console.log({
      certificateNo: certificate.certificateNo,
      generationState: certificate.generationState,
      status: certificate.status,
      certificateUrl: certificate.certificateUrl,
      databasePdfSize: certificate.pdfSize,
      actualPdfSize: buffer?.length || 0,
      contentType: certificate.pdfContentType,
    });

    console.log("\nVALIDATION:");

    for (const [name, passed] of Object.entries(checks)) {
      console.log(`${passed ? "PASS" : "FAIL"}: ${name}`);
    }

    console.log(
      "\nFINAL RESULT:",
      Object.values(checks).every(Boolean)
        ? "PDF_DATABASE_VALID"
        : "PDF_DATABASE_REQUIRES_FIX"
    );
  } catch (error) {
    console.error("\nDIAGNOSTIC FAILED:", error.message);

    if (error.reason) {
      console.error(
        "SERVER SELECTION REASON:",
        error.reason.message || error.reason
      );
    }

    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
      console.log("MongoDB disconnected.");
    }
  }
};

run();
