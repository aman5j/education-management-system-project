
import "dotenv/config";
import mongoose from "mongoose";
import dns from "dns";
import { createHash } from "crypto";

import Certificate from "./src/models/Certificate.js";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

const [, , certificateId, instituteId] = process.argv;

const getPdfBuffer = (value) => {
  if (!value) return null;
  if (Buffer.isBuffer(value)) return value;

  if (Buffer.isBuffer(value.buffer)) {
    return Buffer.from(value.buffer);
  }

  if (typeof value.value === "function") {
    return Buffer.from(value.value(true));
  }

  try {
    return Buffer.from(value);
  } catch {
    return null;
  }
};

const run = async () => {
  try {
    if (!process.env.MONGO_URI) {
      throw new Error("MONGO_URI is missing from backend/.env");
    }

    if (!mongoose.isValidObjectId(certificateId)) {
      throw new Error("Pass a valid certificate ID as argument 1.");
    }

    if (!mongoose.isValidObjectId(instituteId)) {
      throw new Error("Pass a valid institute ID as argument 2.");
    }

    await mongoose.connect(process.env.MONGO_URI);

    console.log("\n========== ADMIN CERTIFICATE PDF DIAGNOSTIC ==========");
    console.log("Database:", mongoose.connection.name);
    console.log("Collection:", Certificate.collection.name);

    // Exact query used by the Admin PDF controller.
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
      .lean();

    if (!certificate) {
      // Read-only check: determine whether this ID exists under
      // a different institute. Never print the other institute ID.
      const existsOutsideScope = await Certificate.exists({
        _id: certificateId,
      });

      console.log(
        "RESULT:",
        existsOutsideScope
          ? "INSTITUTE_SCOPE_MISMATCH"
          : "CERTIFICATE_ID_NOT_FOUND"
      );

      console.log("Certificate found in requested institute: NO");
      console.log(
        "Certificate ID exists somewhere in collection:",
        Boolean(existsOutsideScope)
      );

      return;
    }

    const pdfBuffer = getPdfBuffer(certificate.certificatePdfData);

    const actualChecksum = pdfBuffer
      ? createHash("sha256").update(pdfBuffer).digest("hex")
      : "";

    const headerValid =
      pdfBuffer?.subarray(0, 5).toString("ascii") === "%PDF-";

    const eofValid = pdfBuffer
      ? pdfBuffer
          .subarray(Math.max(0, pdfBuffer.length - 2048))
          .toString("latin1")
          .includes("%%EOF")
      : false;

    const checksumValid =
      Boolean(certificate.pdfChecksum) &&
      actualChecksum === certificate.pdfChecksum;

    const stateValid = certificate.generationState === "Generated";
    const urlPresent = Boolean(
      String(certificate.certificateUrl || "").trim()
    );
    const binaryPresent = Boolean(pdfBuffer?.length);

    console.log("\nRESULT: CERTIFICATE_FOUND_IN_REQUESTED_INSTITUTE");
    console.log("Generation state:", certificate.generationState);
    console.log("Business status:", certificate.status);
    console.log("PDF URL present:", urlPresent);
    console.log("PDF binary present:", binaryPresent);
    console.log("Database PDF size:", certificate.pdfSize);
    console.log("Actual PDF size:", pdfBuffer?.length || 0);
    console.log("PDF content type:", certificate.pdfContentType);
    console.log("PDF header valid:", headerValid);
    console.log("PDF EOF marker valid:", eofValid);
    console.log("PDF checksum present:", Boolean(certificate.pdfChecksum));
    console.log("PDF checksum valid:", checksumValid);

    const checks = {
      stateValid,
      urlPresent,
      binaryPresent,
      headerValid,
      eofValid,
      checksumValid,
    };

    console.log("\nCHECK SUMMARY:");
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
