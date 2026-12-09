
import "dotenv/config";
import mongoose from "mongoose";
import dns from "dns";
import { performance } from "perf_hooks";

import Certificate from "./src/models/Certificate.js";
import Student from "./src/models/Student.js";
import Course from "./src/models/Course.js";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

const certificateId = "6b17c573c96e0240b0a44f90";
const instituteId = "6b043c48e57a8a80613964cf";


const CERTIFICATE_ID = "6b17c573c96e0240b0a44f90";
const STUDENT_ID = "6b17bb938626996f3e88fc94";
const INSTITUTE_ID = "6b043c48e57a8a80613964cf";

const timed = async (label, callback) => {
  const start = performance.now();

  try {
    const result = await callback();

    console.log(
      `${label}: PASS (${(performance.now() - start).toFixed(0)} ms)`
    );

    return result;
  } catch (error) {
    console.error(
      `${label}: FAILED (${(performance.now() - start).toFixed(0)} ms)`,
      error.message
    );

    throw error;
  }
};

const run = async () => {
  try {
    if (!process.env.MONGO_URI) {
      throw new Error("MONGO_URI missing from backend/.env");
    }

    await timed("MongoDB connection", () =>
      mongoose.connect(process.env.MONGO_URI, {
        family: 4,
        serverSelectionTimeoutMS: 30000,
        connectTimeoutMS: 30000,
        maxPoolSize: 2,
      })
    );

    console.log("DATABASE:", mongoose.connection.name);

    const certificate = await timed(
      "Certificate metadata and PDF retrieval",
      () =>
        Certificate.findOne({
          _id: CERTIFICATE_ID,
          instituteId: INSTITUTE_ID,
          student_id: STUDENT_ID,
          status: "Shared",
          generationState: "Generated",
          certificateUrl: { $ne: "" },
        })
          .select(
            "_id student_id course_id certificateNo status generationState pdfSize +certificatePdfData +pdfChecksum"
          )
          .lean()
    );

    if (!certificate) {
      console.log("RESULT: Certificate not found for supplied ownership.");
      return;
    }

    console.log("CERTIFICATE:", {
      id: String(certificate._id),
      certificateNo: certificate.certificateNo,
      status: certificate.status,
      generationState: certificate.generationState,
      pdfSize: certificate.pdfSize,
      hasPdfBinary: Boolean(certificate.certificatePdfData),
    });

    await timed("Student ownership check", () =>
      Student.exists({
        _id: STUDENT_ID,
        instituteId: INSTITUTE_ID,
      })
    );

    await timed("Course institute ownership check", () =>
      Course.exists({
        _id: certificate.course_id,
        instituteId: INSTITUTE_ID,
      })
    );

    console.log("READ_ONLY: no documents or indexes were changed.");
  } catch (error) {
    console.error("DIAGNOSTIC FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
};

run();
