
import "dotenv/config";
import mongoose from "mongoose";
import dns from "dns";

import Certificate from "./src/models/Certificate.js";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

const certificateId = "6b17c573c96e0240b0a44f90";
const instituteId = "6b043c48e57a8a80613964cf";

const run = async () => {
  try {
    if (!process.env.MONGO_URI) {
      throw new Error("MONGO_URI is missing from backend/.env");
    }

    console.log("Connecting to MongoDB...");

    await mongoose.connect(process.env.MONGO_URI, {
      serverSelectionTimeoutMS: 15000,
      connectTimeoutMS: 15000,
      socketTimeoutMS: 20000,
    });

    console.log("Connected:", mongoose.connection.name);
    console.log("Collection:", Certificate.collection.name);
    console.log("Searching by certificate ID and institute ID...");

    const scopedCertificate = await Certificate.findOne({
      _id: certificateId,
      instituteId,
    })
      .select(
        "_id instituteId certificateNo generationState status certificateUrl pdfSize pdfContentType +certificatePdfData +pdfChecksum"
      )
      .maxTimeMS(15000)
      .lean();

    if (!scopedCertificate) {
      console.log("Scoped record not found.");
      console.log("Checking whether the certificate ID exists...");

      const idExists = await Certificate.exists({
        _id: certificateId,
      }).maxTimeMS(15000);

      console.log(
        "RESULT:",
        idExists
          ? "INSTITUTE_SCOPE_MISMATCH"
          : "CERTIFICATE_ID_NOT_FOUND"
      );

      return;
    }

    console.log("Certificate record found.");
    console.log("Checking PDF binary...");

    const value = scopedCertificate.certificatePdfData;

    const buffer = value
      ? Buffer.isBuffer(value)
        ? value
        : Buffer.from(value.buffer || value)
      : null;

    const tail = buffer
      ? buffer
          .subarray(Math.max(0, buffer.length - 2048))
          .toString("latin1")
      : "";

    const checks = {
      generationState:
        scopedCertificate.generationState === "Generated",

      certificateUrl:
        Boolean(scopedCertificate.certificateUrl),

      pdfBinary:
        Boolean(buffer?.length),

      pdfHeader:
        buffer?.subarray(0, 5).toString("ascii") === "%PDF-",

      pdfEof:
        tail.includes("%%EOF"),
    };

    console.log("\nCERTIFICATE DETAILS:");
    console.log({
      certificateNo: scopedCertificate.certificateNo,
      generationState: scopedCertificate.generationState,
      status: scopedCertificate.status,
      certificateUrl: scopedCertificate.certificateUrl,
      pdfSize: scopedCertificate.pdfSize,
      actualBinarySize: buffer?.length || 0,
    });

    console.log("\nCHECKS:");

    for (const [name, passed] of Object.entries(checks)) {
      console.log(`${passed ? "PASS" : "FAIL"}: ${name}`);
    }

    console.log(
      "\nRESULT:",
      Object.values(checks).every(Boolean)
        ? "PDF_BINARY_PRESENT_AND_VALID"
        : "PDF_RECORD_REQUIRES_INVESTIGATION"
    );
  } catch (error) {
    console.error("\nDIAGNOSTIC_FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
      console.log("MongoDB disconnected.");
    }
  }
};

run();
