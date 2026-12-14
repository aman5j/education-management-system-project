/**
 * EMS — Admission & Payment Ledger Audit (READ-ONLY)
 *
 * PURPOSE:
 *   Identify legacy or mismatched StudentAdmission records whose paid_amount
 *   does not match the sum of Verified Payment records for that admission.
 *
 * RUN FROM backend:
 *   node scripts/auditAdmissionPaymentLedger.js
 *   node scripts/auditAdmissionPaymentLedger.js --instituteId=<ObjectId>
 *
 * SAFETY:
 *   - STRICTLY READ-ONLY. Does not insert, update, or delete any documents.
 *   - Does not invent synthetic Payment records, dates, modes, or receipt numbers.
 *   - Safe reconciliation requires explicit operator verification of historical
 *     receipt evidence (date, mode, receipt_no) before writing ledger entries.
 */

import dotenv from "dotenv";
import mongoose from "mongoose";

import StudentAdmission from "../src/models/StudentAdmission.js";
import { auditInstituteAdmissionLedgers } from "../src/services/admissionLedger.service.js";

dotenv.config();

const parseArgs = () => {
  const args = process.argv.slice(2);
  const instituteArg = args.find((arg) => arg.startsWith("--instituteId="));
  return {
    instituteId: instituteArg ? instituteArg.split("=")[1]?.trim() : "",
  };
};

const run = async () => {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    throw new Error("MONGO_URI environment variable is required.");
  }

  const { instituteId } = parseArgs();
  if (instituteId && !mongoose.isValidObjectId(instituteId)) {
    throw new Error(`Invalid --instituteId value: ${instituteId}`);
  }

  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });

  try {
    const instituteIds = instituteId
      ? [new mongoose.Types.ObjectId(instituteId)]
      : await StudentAdmission.distinct("instituteId", {
          instituteId: { $ne: null },
        });

    const summary = {
      auditedInstitutes: instituteIds.length,
      totalAdmissions: 0,
      totalMismatches: 0,
      totalUnledgeredLegacy: 0,
      totalSumMismatches: 0,
      reports: [],
    };

    for (const id of instituteIds) {
      const report = await auditInstituteAdmissionLedgers(id);
      summary.totalAdmissions += report.totalAdmissions;
      summary.totalMismatches += report.mismatchCount;
      summary.totalUnledgeredLegacy += report.unledgeredLegacyCount;
      summary.totalSumMismatches += report.sumMismatchCount;
      if (report.mismatchCount > 0) {
        summary.reports.push(report);
      }
    }

    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await mongoose.disconnect();
  }
};

run().catch((error) => {
  console.error("Admission/Payment ledger audit failed:", error.message);
  process.exitCode = 1;
});
