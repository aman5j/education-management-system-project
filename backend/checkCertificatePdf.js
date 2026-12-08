
import "dotenv/config";
import mongoose from "mongoose";
import dns from "dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

import Certificate from "./src/models/Certificate.js";

const certificateId = "6b165424b5eade326a6ed6dc";
const instituteId = "6b043c48e57a8a80613964cf";

const run = async () => {
  try {
    if (!process.env.MONGO_URI) {
      throw new Error("MONGO_URI is missing from backend/.env");
    }

    await mongoose.connect(process.env.MONGO_URI);

    console.log("Connected to database:", mongoose.connection.name);
    console.log("Certificate collection:", Certificate.collection.name);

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
      console.log("RESULT: CERTIFICATE_NOT_FOUND");
      return;
    }

    const pdf = certificate.certificatePdfData;
    const pdfBuffer = pdf
      ? Buffer.isBuffer(pdf)
        ? pdf
        : Buffer.from(pdf.buffer || pdf)
      : null;

    console.log("RESULT:", {
      certificateNo: certificate.certificateNo,
      generationState: certificate.generationState,
      status: certificate.status,
      certificateUrl: certificate.certificateUrl,
      pdfSizeInDatabase: certificate.pdfSize,
      actualBinarySize: pdfBuffer?.length || 0,
      hasPdfBinary: Boolean(pdfBuffer?.length),
      startsWithPdfHeader:
        pdfBuffer?.subarray(0, 5).toString("ascii") === "%PDF-",
      hasPdfEndMarker:
        pdfBuffer
          ?.subarray(Math.max(0, pdfBuffer.length - 2048))
          .toString("latin1")
          .includes("%%EOF") || false,
      hasChecksum: Boolean(certificate.pdfChecksum),
      instituteId: String(certificate.instituteId),
    });
  } catch (error) {
    console.error("DIAGNOSTIC_FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

run();
