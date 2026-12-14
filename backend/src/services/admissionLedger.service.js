import mongoose from "mongoose";

import Payment from "../models/Payment.js";
import StudentAdmission from "../models/StudentAdmission.js";
import generateReceiptNumber from "../utils/generateReceiptNumber.js";

/**
 * Round monetary values consistently to two decimal places.
 */
export const roundCurrency = (value) => {
  const numeric = Number(value || 0);
  if (!Number.isFinite(numeric)) return 0;
  return Number((Math.round((numeric + Number.EPSILON) * 100) / 100).toFixed(2));
};

/**
 * Detect MongoDB errors raised when multi-document transactions are executed
 * against a standalone mongod instead of a replica set or sharded cluster.
 */
export const isTransactionUnsupportedError = (error) => {
  if (!error) return false;
  return (
    error.code === 20 ||
    error.codeName === "IllegalOperation" ||
    /Transaction numbers are only allowed on a replica set member or mongos/i.test(
      String(error.message || "")
    )
  );
};

/**
 * Create a standardized HTTP-annotated error for transaction/ledger failures.
 */
export const createLedgerError = (statusCode, message, extra = {}) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  Object.assign(error, extra);
  return error;
};

/**
 * Recompute an admission's paid_amount solely from Verified Payment records
 * scoped to the trusted instituteId.
 */
export const syncAdmissionPaidAmount = async (
  admissionId,
  instituteId,
  session = null
) => {
  const aggregate = Payment.aggregate([
    {
      $match: {
        admission_id: new mongoose.Types.ObjectId(admissionId),
        instituteId: new mongoose.Types.ObjectId(instituteId),
        status: "Verified",
      },
    },
    {
      $group: {
        _id: null,
        totalPaid: { $sum: "$amount" },
      },
    },
  ]);

  if (session) {
    aggregate.session(session);
  }

  const result = await aggregate;
  const totalPaid = roundCurrency(result[0]?.totalPaid || 0);

  await StudentAdmission.updateOne(
    {
      _id: admissionId,
      instituteId,
    },
    {
      $set: {
        paid_amount: totalPaid,
      },
    },
    session ? { session } : {}
  );

  return totalPaid;
};

/**
 * Inspect whether an admission's paid_amount matches the Payment ledger or
 * represents an un-ledgered legacy record that must be protected from silent reset.
 */
export const inspectAdmissionLedgerState = async (
  admission,
  instituteId,
  session = null
) => {
  const summaryQuery = Payment.aggregate([
    {
      $match: {
        admission_id: new mongoose.Types.ObjectId(admission._id),
        instituteId: new mongoose.Types.ObjectId(instituteId),
      },
    },
    {
      $group: {
        _id: null,
        paymentCount: { $sum: 1 },
        verifiedPaidTotal: {
          $sum: {
            $cond: [{ $eq: ["$status", "Verified"] }, "$amount", 0],
          },
        },
      },
    },
  ]);

  if (session) {
    summaryQuery.session(session);
  }

  const rows = await summaryQuery;
  const paymentCount = Number(rows[0]?.paymentCount || 0);
  const verifiedPaidTotal = roundCurrency(rows[0]?.verifiedPaidTotal || 0);
  const recordedPaidAmount = roundCurrency(admission?.paid_amount || 0);

  const hasUnledgeredLegacyBalance =
    paymentCount === 0 && recordedPaidAmount > 0;
  const hasSumMismatch =
    recordedPaidAmount > 0 &&
    Math.abs(recordedPaidAmount - verifiedPaidTotal) > 0.009;
  const ledgerAuthoritative = paymentCount > 0 || recordedPaidAmount === 0;

  return {
    paymentCount,
    verifiedPaidTotal,
    recordedPaidAmount,
    hasUnledgeredLegacyBalance,
    hasSumMismatch,
    ledgerAuthoritative,
  };
};

/**
 * Generate a receipt number that does not already exist within the institute.
 */
export const generateUniqueReceiptNumber = async (
  instituteId,
  session = null,
  maxAttempts = 5
) => {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const candidate = generateReceiptNumber().trim().toUpperCase();
    const existsQuery = Payment.exists({
      instituteId,
      receipt_no: candidate,
    });
    if (session) {
      existsQuery.session(session);
    }
    const existing = await existsQuery;
    if (!existing) {
      return candidate;
    }
  }

  throw createLedgerError(
    503,
    "Unable to generate a unique receipt number. Please retry."
  );
};

/**
 * Read-only audit of all admissions within an institute against the Payment ledger.
 * Never mutates records; reports un-ledgered legacy admissions and sum mismatches.
 */
export const auditInstituteAdmissionLedgers = async (instituteId) => {
  const normalizedInstituteId = new mongoose.Types.ObjectId(instituteId);

  const [admissions, paymentSums] = await Promise.all([
    StudentAdmission.find({ instituteId: normalizedInstituteId })
      .select("_id student_id course_id batch_id final_amount paid_amount admission_date status")
      .populate({
        path: "student_id",
        select: "rollNo firstName surname",
        match: { instituteId: normalizedInstituteId },
      })
      .lean(),

    Payment.aggregate([
      { $match: { instituteId: normalizedInstituteId } },
      {
        $group: {
          _id: "$admission_id",
          paymentCount: { $sum: 1 },
          verifiedPaymentCount: {
            $sum: { $cond: [{ $eq: ["$status", "Verified"] }, 1, 0] },
          },
          verifiedPaidTotal: {
            $sum: {
              $cond: [{ $eq: ["$status", "Verified"] }, "$amount", 0],
            },
          },
        },
      },
    ]),
  ]);

  const ledgerByAdmissionId = new Map(
    paymentSums.map((row) => [String(row._id), row])
  );

  const mismatches = [];
  let unledgeredLegacyCount = 0;
  let sumMismatchCount = 0;

  for (const admission of admissions) {
    const ledger = ledgerByAdmissionId.get(String(admission._id));
    const paymentCount = Number(ledger?.paymentCount || 0);
    const verifiedPaymentCount = Number(ledger?.verifiedPaymentCount || 0);
    const verifiedPaidTotal = roundCurrency(ledger?.verifiedPaidTotal || 0);
    const recordedPaidAmount = roundCurrency(admission.paid_amount || 0);
    const difference = roundCurrency(recordedPaidAmount - verifiedPaidTotal);

    if (Math.abs(difference) > 0.009) {
      const mismatchType =
        paymentCount === 0 && recordedPaidAmount > 0
          ? "UNLEDGERED_LEGACY_PAID_AMOUNT"
          : "LEDGER_SUM_MISMATCH";

      if (mismatchType === "UNLEDGERED_LEGACY_PAID_AMOUNT") {
        unledgeredLegacyCount += 1;
      } else {
        sumMismatchCount += 1;
      }

      mismatches.push({
        admissionId: String(admission._id),
        studentId: admission.student_id?._id
          ? String(admission.student_id._id)
          : String(admission.student_id || ""),
        rollNo: admission.student_id?.rollNo || "",
        studentName: [
          admission.student_id?.firstName,
          admission.student_id?.surname,
        ]
          .filter(Boolean)
          .join(" "),
        admissionDate: admission.admission_date,
        status: admission.status,
        finalAmount: roundCurrency(admission.final_amount || 0),
        recordedPaidAmount,
        verifiedPaidTotal,
        difference,
        paymentCount,
        verifiedPaymentCount,
        mismatchType,
      });
    }
  }

  return {
    instituteId: String(normalizedInstituteId),
    totalAdmissions: admissions.length,
    mismatchCount: mismatches.length,
    unledgeredLegacyCount,
    sumMismatchCount,
    mismatches,
  };
};
