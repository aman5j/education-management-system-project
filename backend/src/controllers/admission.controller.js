import mongoose from "mongoose";

import StudentAdmission from "../models/StudentAdmission.js";
import Student from "../models/Student.js";
import Course from "../models/Course.js";
import Batch from "../models/Batch.js";
import Payment from "../models/Payment.js";
import {
  auditInstituteAdmissionLedgers,
  createLedgerError,
  generateUniqueReceiptNumber,
  inspectAdmissionLedgerState,
  isTransactionUnsupportedError,
  roundCurrency,
  syncAdmissionPaidAmount,
} from "../services/admissionLedger.service.js";

/*
|--------------------------------------------------------------------------
| Helpers
|--------------------------------------------------------------------------
*/

const ALLOWED_PAYMENT_MODES = ["Cash", "UPI", "Card", "Bank Transfer"];

const isValidObjectId = (id) =>
  mongoose.Types.ObjectId.isValid(id);

const requireTrustedInstituteId = (req, res) => {
  const instituteId = req.institute?.instituteId;
  if (!instituteId || !isValidObjectId(instituteId)) {
    res.status(403).json({
      success: false,
      message: "Institute context is missing or invalid.",
    });
    return null;
  }
  return instituteId;
};

const parseValidDate = (value) => {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const resolveIdempotencyKey = (req) => {
  const raw = req.body?.idempotency_key ?? req.get?.("Idempotency-Key");
  if (typeof raw !== "string") return "";
  return raw.trim().slice(0, 128);
};

const isDuplicateKeyError = (error, indexOrField) => {
  if (error?.code !== 11000) return false;
  if (!indexOrField) return true;
  const message = String(error.message || "");
  const keyPattern = error.keyPattern || {};
  return message.includes(indexOrField) || Boolean(keyPattern[indexOrField]);
};

const findIdempotentAdmissionReplay = async ({
  instituteId,
  idempotencyKey,
  expected,
}) => {
  if (!idempotencyKey) return null;

  const existing = await StudentAdmission.findOne({
    instituteId,
    idempotency_key: idempotencyKey,
  }).lean();

  if (!existing) return null;

  const matchesCoreFields =
    String(existing.student_id) === String(expected.student_id) &&
    String(existing.course_id) === String(expected.course_id) &&
    String(existing.batch_id) === String(expected.batch_id) &&
    roundCurrency(existing.final_amount) === roundCurrency(expected.finalAmount);

  if (!matchesCoreFields) {
    throw createLedgerError(
      409,
      "Idempotency key has already been used for a different admission request."
    );
  }

  return getPopulatedAdmission(existing._id, instituteId);
};

const normalizeDiscountType = (value) => {
  if (value === "Percentage") {
    return "Percentage";
  }

  return "Amount";
};

const calculateAdmissionAmounts = ({
  courseFee,
  discountType,
  discountValue,
  isGstTaken,
  gstAmount,
  admissionFee,
}) => {
  const normalizedCourseFee = Math.max(
    Number(courseFee) || 0,
    0
  );

  const normalizedDiscountValue = Math.max(
    Number(discountValue) || 0,
    0
  );

  const normalizedDiscountType =
    normalizeDiscountType(discountType);

  let discountAmount = 0;

  if (normalizedDiscountType === "Percentage") {
    if (normalizedDiscountValue > 100) {
      throw new Error(
        "Percentage discount cannot exceed 100%."
      );
    }

    discountAmount =
      (normalizedCourseFee *
        normalizedDiscountValue) /
      100;
  } else {
    discountAmount = normalizedDiscountValue;
  }

  discountAmount = Math.min(
    discountAmount,
    normalizedCourseFee
  );

  const taxableAmount =
    normalizedCourseFee - discountAmount;

  const normalizedGstAmount = isGstTaken
    ? Math.max(Number(gstAmount) || 0, 0)
    : 0;

  const normalizedAdmissionFee = Math.max(
    Number(admissionFee) || 0,
    0
  );

  const calculatedFinalAmount =
    taxableAmount +
    normalizedGstAmount +
    normalizedAdmissionFee;

  // Round to 2 decimal places first to avoid floating-point artifacts,
  // then round downward to the nearest whole rupee.
  const finalAmount = Math.floor(
    Number(calculatedFinalAmount.toFixed(2))
  );

  return {
    courseFee: Number(
      normalizedCourseFee.toFixed(2)
    ),
    discountType: normalizedDiscountType,
    discountValue: Number(
      normalizedDiscountValue.toFixed(2)
    ),
    discountAmount: Number(
      discountAmount.toFixed(2)
    ),
    taxableAmount: Number(
      taxableAmount.toFixed(2)
    ),
    gstAmount: Number(
      normalizedGstAmount.toFixed(2)
    ),
    admissionFee: Number(
      normalizedAdmissionFee.toFixed(2)
    ),
    finalAmount: Number(
      finalAmount.toFixed(2)
    ),
  };
};

const getPopulatedAdmission = async (id, instituteId) => {
  return StudentAdmission.findOne({ _id: id, instituteId })
    .populate({ path: "student_id", select: "rollNo firstName surname fatherName motherName relationship dob gender mobile alternateMobile email address pincode profileImage signature status", match: { instituteId } })
    .populate({ path: "course_id", select: "courseTitle courseType courseCategory duration durationUnit certificateDiploma price mrp", match: { instituteId } })
    .populate({ path: "batch_id", select: "batch_name max_seats available_seats status course_id", match: { instituteId } });
};

/*
|--------------------------------------------------------------------------
| GET /api/admissions
|--------------------------------------------------------------------------
*/

// export const getAdmissions = async (
//   req,
//   res,
//   next
// ) => {
//   try {
//     const {
//       search = "",
//       student_id = "",
//       course_id = "",
//       batch_id = "",
//       status = "",
//       admittedFrom = "",
//       admittedTo = "",
//       page = 1,
//       limit = 10,
//       sortBy = "admission_date",
//       sortOrder = "desc",
//     } = req.query;

//     const pageNumber = Math.max(
//       Number(page) || 1,
//       1
//     );

//     const limitNumber = Math.min(
//       Math.max(Number(limit) || 10, 1),
//       100
//     );

//     const skip =
//       (pageNumber - 1) * limitNumber;

//     const filter = {};

//     if (student_id) {
//       if (!isValidObjectId(student_id)) {
//         return res.status(400).json({
//           success: false,
//           message: "Invalid student ID.",
//         });
//       }

//       filter.student_id = student_id;
//     }

//     if (course_id) {
//       if (!isValidObjectId(course_id)) {
//         return res.status(400).json({
//           success: false,
//           message: "Invalid course ID.",
//         });
//       }

//       filter.course_id = course_id;
//     }

//     if (batch_id) {
//       if (!isValidObjectId(batch_id)) {
//         return res.status(400).json({
//           success: false,
//           message: "Invalid batch ID.",
//         });
//       }

//       filter.batch_id = batch_id;
//     }

//     if (status) {
//       filter.status = status;
//     }

//     if (admittedFrom || admittedTo) {
//       filter.admission_date = {};

//       if (admittedFrom) {
//         filter.admission_date.$gte =
//           new Date(`${admittedFrom}T00:00:00.000Z`);
//       }

//       if (admittedTo) {
//         filter.admission_date.$lte =
//           new Date(`${admittedTo}T23:59:59.999Z`);
//       }
//     }

//     const allowedSortFields = [
//       "admission_date",
//       "createdAt",
//       "final_amount",
//       "paid_amount",
//       "status",
//     ];

//     const safeSortBy =
//       allowedSortFields.includes(sortBy)
//         ? sortBy
//         : "admission_date";

//     const safeSortOrder =
//       sortOrder === "asc" ? 1 : -1;

//     /*
//      * Search is handled after population-friendly
//      * filtering using aggregation when necessary.
//      *
//      * For the normal listing, we populate and then
//      * filter search terms on the admission-level
//      * fields as well as referenced names.
//      */

//     let admissionsQuery =
//       StudentAdmission.find(filter)
//         .populate(
//           "student_id",
//           "rollNo firstName surname mobile email profileImage"
//         )
//         .populate(
//           "course_id",
//           "courseTitle courseType certificateDiploma price mrp"
//         )
//         .populate(
//           "batch_id",
//           "batch_name max_seats available_seats status course_id"
//         )
//         .sort({
//           [safeSortBy]: safeSortOrder,
//         })
//         .skip(skip)
//         .limit(limitNumber);

//     let admissions =
//       await admissionsQuery;

//     if (search.trim()) {
//       const normalizedSearch =
//         search.trim().toLowerCase();

//       admissions =
//         admissions.filter((admission) => {
//           const student =
//             admission.student_id;

//           const course =
//             admission.course_id;

//           const batch =
//             admission.batch_id;

//           const values = [
//             student?.rollNo,
//             student?.firstName,
//             student?.surname,
//             student?.mobile,
//             student?.email,
//             course?.courseTitle,
//             batch?.batch_name,
//             admission.course_type,
//             admission.referral_source,
//             admission.remark,
//           ];

//           return values.some((value) =>
//             String(value || "")
//               .toLowerCase()
//               .includes(normalizedSearch)
//           );
//         });
//     }

//     const total =
//       await StudentAdmission.countDocuments(
//         filter
//       );

//     const totalPages = Math.ceil(
//       total / limitNumber
//     );

//     return res.status(200).json({
//       success: true,
//       data: {
//         admissions,
//         pagination: {
//           page: pageNumber,
//           limit: limitNumber,
//           total,
//           totalPages,
//         },
//       },
//     });
//   } catch (error) {
//     next(error);
//   }
// };



export const getAdmissions = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    const {
      search = "",
      student_id = "",
      course_id = "",
      batch_id = "",
      status = "",
      admittedFrom = "",
      admittedTo = "",
      page = 1,
      limit = 10,
      sortBy = "admission_date",
      sortOrder = "desc",
    } = req.query;

    const pageNumber = Math.max(parseInt(page, 10) || 1, 1);
    const limitNumber = Math.min(
      Math.max(parseInt(limit, 10) || 10, 1),
      100
    );
    const skip = (pageNumber - 1) * limitNumber;

    const filter = { instituteId };

    for (const [field, value] of [
      ["student_id", student_id],
      ["course_id", course_id],
      ["batch_id", batch_id],
    ]) {
      if (value) {
        if (!isValidObjectId(value)) {
          return res.status(400).json({
            success: false,
            message: `Invalid ${field.replace("_", " ")}.`,
          });
        }
        filter[field] = value;
      }
    }

    if (status) {
      if (!["Active", "Completed", "Dropped"].includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid admission status.",
        });
      }
      filter.status = status;
    }

    if (admittedFrom || admittedTo) {
      const dateFilter = {};

      if (admittedFrom) {
        const from = new Date(`${admittedFrom}T00:00:00.000Z`);
        if (Number.isNaN(from.getTime())) {
          return res.status(400).json({
            success: false,
            message: "Invalid start date.",
          });
        }
        dateFilter.$gte = from;
      }

      if (admittedTo) {
        const to = new Date(`${admittedTo}T23:59:59.999Z`);
        if (Number.isNaN(to.getTime())) {
          return res.status(400).json({
            success: false,
            message: "Invalid end date.",
          });
        }
        dateFilter.$lte = to;
      }

      if (
        dateFilter.$gte &&
        dateFilter.$lte &&
        dateFilter.$gte > dateFilter.$lte
      ) {
        return res.status(400).json({
          success: false,
          message: "Start date cannot be after end date.",
        });
      }

      filter.admission_date = dateFilter;
    }

    const normalizedSearch = String(search).trim();

    if (normalizedSearch) {
      const escapedSearch = normalizedSearch.replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&"
      );
      const searchRegex = new RegExp(escapedSearch, "i");

      const [students, courses, batches] = await Promise.all([
        Student.find({
          instituteId,
          $or: [
            { rollNo: searchRegex },
            { firstName: searchRegex },
            { surname: searchRegex },
            { mobile: searchRegex },
            { email: searchRegex },
          ],
        }).select("_id"),

        Course.find({
          instituteId,
          courseTitle: searchRegex,
        }).select("_id"),

        Batch.find({
          instituteId,
          batch_name: searchRegex,
        }).select("_id"),
      ]);

      const searchConditions = [
        { course_type: searchRegex },
        { referral_source: searchRegex },
        { remark: searchRegex },
      ];

      if (students.length) {
        searchConditions.push({
          student_id: { $in: students.map((item) => item._id) },
        });
      }

      if (courses.length) {
        searchConditions.push({
          course_id: { $in: courses.map((item) => item._id) },
        });
      }

      if (batches.length) {
        searchConditions.push({
          batch_id: { $in: batches.map((item) => item._id) },
        });
      }

      filter.$and = [
        ...(filter.$and || []),
        { $or: searchConditions },
      ];
    }

    const allowedSortFields = [
      "admission_date",
      "createdAt",
      "final_amount",
      "paid_amount",
      "status",
    ];

    const safeSortBy = allowedSortFields.includes(sortBy)
      ? sortBy
      : "admission_date";

    const safeSortOrder = sortOrder === "asc" ? 1 : -1;

    const [total, admissions] = await Promise.all([
      StudentAdmission.countDocuments(filter),

      StudentAdmission.find(filter)
        .populate({ path: "student_id", select: "rollNo firstName surname fatherName motherName relationship dob gender mobile alternateMobile email address pincode profileImage signature status", match: { instituteId } })
        .populate({ path: "course_id", select: "courseTitle courseType courseCategory duration durationUnit certificateDiploma price mrp", match: { instituteId } })
        .populate({ path: "batch_id", select: "batch_name max_seats available_seats status course_id", match: { instituteId } })
        .sort({
          [safeSortBy]: safeSortOrder,
          _id: safeSortOrder,
        })
        .skip(skip)
        .limit(limitNumber),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        admissions,
        pagination: {
          page: pageNumber,
          limit: limitNumber,
          total,
          totalPages: Math.ceil(total / limitNumber),
        },
      },
    });
  } catch (error) {
    next(error);
  }
};



/*
|--------------------------------------------------------------------------
| GET /api/admissions/ledger-audit
|--------------------------------------------------------------------------
*/

export const getAdmissionLedgerAudit = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req, res);
    if (!instituteId) return;

    const audit = await auditInstituteAdmissionLedgers(instituteId);

    return res.status(200).json({
      success: true,
      data: audit,
    });
  } catch (error) {
    next(error);
  }
};

/*
|--------------------------------------------------------------------------
| GET /api/admissions/:id
|--------------------------------------------------------------------------
*/

export const getAdmission = async (
  req,
  res,
  next
) => {
  try {
    const { id } = req.params;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid admission ID.",
      });
    }

    const admission =
      await getPopulatedAdmission(id, req.institute?.instituteId);

    if (!admission) {
      return res.status(404).json({
        success: false,
        message: "Admission not found.",
      });
    }

    return res.status(200).json({
      success: true,
      data: admission,
    });
  } catch (error) {
    next(error);
  }
};

/*
|--------------------------------------------------------------------------
| POST /api/admissions
|--------------------------------------------------------------------------
*/

export const createAdmission = async (
  req,
  res,
  next
) => {
  try {
    const instituteId = requireTrustedInstituteId(req, res);
    if (!instituteId) return;

    const {
      student_id,
      course_id,
      batch_id,
      course_type = "",
      course_fee,
      discount_type = "Amount",
      discount_value = 0,
      is_gst_taken = false,
      gst_amount = 0,
      admission_fee = 0,
      paid_amount = 0,
      payment_mode = "",
      payment_date = "",
      admission_date,
      referral_source = "",
      status = "Active",
      remark = "",
    } = req.body;

    /*
     * Validate IDs
     */

    if (
      !isValidObjectId(student_id) ||
      !isValidObjectId(course_id) ||
      !isValidObjectId(batch_id)
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Valid student, course and batch IDs are required.",
      });
    }

    const parsedAdmissionDate = parseValidDate(admission_date);
    if (!parsedAdmissionDate) {
      return res.status(400).json({
        success: false,
        message: "Valid admission date is required.",
      });
    }

    /*
     * Verify Student, Course, Batch within trusted instituteId
     */

    const [student, course, batch] = await Promise.all([
      Student.findOne({ _id: student_id, instituteId }),
      Course.findOne({ _id: course_id, instituteId }),
      Batch.findOne({ _id: batch_id, instituteId }),
    ]);

    if (!student) {
      return res.status(404).json({
        success: false,
        message: "Student not found.",
      });
    }

    if (!course) {
      return res.status(404).json({
        success: false,
        message: "Course not found.",
      });
    }

    if (!batch) {
      return res.status(404).json({
        success: false,
        message: "Batch not found.",
      });
    }

    // The selected batch must belong to the selected course.
    if (String(batch.course_id) !== String(course._id)) {
      return res.status(400).json({
        success: false,
        message: "Selected batch does not belong to the selected course.",
      });
    }

    /*
     * Course fee:
     * use submitted fee if provided,
     * otherwise use Course price.
     */

    const resolvedCourseFee =
      course_fee !== undefined &&
      course_fee !== ""
        ? Number(course_fee)
        : Number(course.price || 0);

    const normalizedIsGstTaken =
      is_gst_taken === true ||
      is_gst_taken === "true";

    /*
     * Calculate all amounts on server.
     */

    let calculations;
    try {
      calculations = calculateAdmissionAmounts({
        courseFee: resolvedCourseFee,
        discountType: discount_type,
        discountValue: discount_value,
        isGstTaken: normalizedIsGstTaken,
        gstAmount: gst_amount,
        admissionFee: admission_fee,
      });
    } catch (calcError) {
      return res.status(400).json({
        success: false,
        message: calcError.message || "Invalid fee calculation parameters.",
      });
    }

    const rawPaid =
      paid_amount === undefined ||
      paid_amount === null ||
      paid_amount === ""
        ? 0
        : Number(paid_amount);

    if (!Number.isFinite(rawPaid) || rawPaid < 0) {
      return res.status(400).json({
        success: false,
        message: "Paid amount must be a non-negative number.",
      });
    }

    const normalizedPaidAmount = roundCurrency(rawPaid);

    if (rawPaid > 0 && normalizedPaidAmount < 0.01) {
      return res.status(400).json({
        success: false,
        message: "Paid amount must be at least 0.01 when recording an initial payment.",
      });
    }

    if (normalizedPaidAmount > calculations.finalAmount) {
      return res.status(400).json({
        success: false,
        message: "Paid amount cannot be greater than final amount.",
      });
    }

    const normalizedPaymentMode =
      typeof payment_mode === "string" ? payment_mode.trim() : "";
    const parsedPaymentDate = parseValidDate(payment_date);

    if (normalizedPaidAmount > 0) {
      if (!normalizedPaymentMode) {
        return res.status(400).json({
          success: false,
          message:
            "Payment mode is required when paid amount is greater than zero.",
        });
      }

      if (!ALLOWED_PAYMENT_MODES.includes(normalizedPaymentMode)) {
        return res.status(400).json({
          success: false,
          message: "Invalid payment mode.",
        });
      }

      if (!parsedPaymentDate) {
        return res.status(400).json({
          success: false,
          message:
            "Valid payment date is required when paid amount is greater than zero.",
        });
      }
    } else {
      if (
        normalizedPaymentMode &&
        !ALLOWED_PAYMENT_MODES.includes(normalizedPaymentMode)
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid payment mode.",
        });
      }

      if (
        payment_date !== undefined &&
        payment_date !== null &&
        String(payment_date).trim() !== "" &&
        !parsedPaymentDate
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid payment date.",
        });
      }
    }

    const idempotencyKey = resolveIdempotencyKey(req);
    const expectedFingerprint = {
      student_id: student._id,
      course_id: course._id,
      batch_id: batch._id,
      finalAmount: calculations.finalAmount,
      paidAmount: normalizedPaidAmount,
    };

    if (idempotencyKey) {
      const existingReplay = await findIdempotentAdmissionReplay({
        instituteId,
        idempotencyKey,
        expected: expectedFingerprint,
      });

      if (existingReplay) {
        return res.status(200).json({
          success: true,
          idempotentReplay: true,
          message: "Admission created successfully.",
          data: existingReplay,
        });
      }
    }

    const admissionPayload = {
      instituteId,
      student_id: student._id,
      course_id: course._id,
      batch_id: batch._id,
      course_type:
        course_type?.trim() ||
        course.courseType ||
        "",
      course_fee: calculations.courseFee,
      discount_type: calculations.discountType,
      discount_value: calculations.discountValue,
      is_gst_taken: normalizedIsGstTaken,
      gst_amount: calculations.gstAmount,
      final_amount: calculations.finalAmount,
      admission_fee: calculations.admissionFee,
      paid_amount: normalizedPaidAmount,
      admission_date: parsedAdmissionDate,
      referral_source: referral_source?.trim() || "",
      status,
      remark: remark?.trim() || "",
      ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
    };

    // Case A: zero initial payment -> create admission only, no Payment record.
    if (normalizedPaidAmount === 0) {
      try {
        const admission = await StudentAdmission.create(admissionPayload);
        const populatedAdmission = await getPopulatedAdmission(
          admission._id,
          instituteId
        );

        return res.status(201).json({
          success: true,
          message: "Admission created successfully.",
          data: populatedAdmission,
        });
      } catch (createError) {
        if (
          idempotencyKey &&
          (isDuplicateKeyError(createError, "institute_admission_idempotency_unique") ||
            isDuplicateKeyError(createError, "idempotency_key"))
        ) {
          const existingReplay = await findIdempotentAdmissionReplay({
            instituteId,
            idempotencyKey,
            expected: expectedFingerprint,
          });
          if (existingReplay) {
            return res.status(200).json({
              success: true,
              idempotentReplay: true,
              message: "Admission created successfully.",
              data: existingReplay,
            });
          }
        }
        throw createError;
      }
    }

    // Case B: paid_amount > 0 -> create StudentAdmission and initial Verified Payment atomically.
    const maxReceiptAttempts = 3;
    let createdAdmissionId = null;
    let isReplay = false;

    for (let attempt = 0; attempt < maxReceiptAttempts; attempt += 1) {
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          if (idempotencyKey) {
            const existing = await StudentAdmission.findOne({
              instituteId,
              idempotency_key: idempotencyKey,
            }).session(session);

            if (existing) {
              const matchesCoreFields =
                String(existing.student_id) === String(student._id) &&
                String(existing.course_id) === String(course._id) &&
                String(existing.batch_id) === String(batch._id) &&
                roundCurrency(existing.final_amount) ===
                  roundCurrency(calculations.finalAmount);

              if (!matchesCoreFields) {
                throw createLedgerError(
                  409,
                  "Idempotency key has already been used for a different admission request."
                );
              }

              createdAdmissionId = existing._id;
              isReplay = true;
              return;
            }
          }

          const [admission] = await StudentAdmission.create(
            [admissionPayload],
            { session }
          );

          const receiptNo = await generateUniqueReceiptNumber(
            instituteId,
            session
          );

          const paymentNotes = course.courseTitle
            ? `Initial admission payment — ${course.courseTitle}`
            : "Initial admission payment";

          await Payment.create(
            [
              {
                instituteId,
                student_id: student._id,
                admission_id: admission._id,
                amount: normalizedPaidAmount,
                payment_date: parsedPaymentDate,
                payment_mode: normalizedPaymentMode,
                receipt_no: receiptNo,
                notes: paymentNotes,
                status: "Verified",
                is_initial_payment: true,
              },
            ],
            { session }
          );

          await syncAdmissionPaidAmount(admission._id, instituteId, session);

          createdAdmissionId = admission._id;
          isReplay = false;
        });

        break;
      } catch (txError) {
        if (isTransactionUnsupportedError(txError)) {
          throw createLedgerError(
            503,
            "Atomic admission and initial payment creation requires a MongoDB replica set or sharded cluster."
          );
        }

        if (
          idempotencyKey &&
          (isDuplicateKeyError(txError, "institute_admission_idempotency_unique") ||
            isDuplicateKeyError(txError, "idempotency_key"))
        ) {
          const existingReplay = await findIdempotentAdmissionReplay({
            instituteId,
            idempotencyKey,
            expected: expectedFingerprint,
          });
          if (existingReplay) {
            return res.status(200).json({
              success: true,
              idempotentReplay: true,
              message: "Admission created successfully.",
              data: existingReplay,
            });
          }
        }

        const isReceiptCollision =
          isDuplicateKeyError(txError, "institute_receipt_unique") ||
          isDuplicateKeyError(txError, "receipt_no");

        if (isReceiptCollision && attempt < maxReceiptAttempts - 1) {
          continue;
        }

        throw txError;
      } finally {
        await session.endSession();
      }
    }

    const populatedAdmission = await getPopulatedAdmission(
      createdAdmissionId,
      instituteId
    );

    return res.status(isReplay ? 200 : 201).json({
      success: true,
      ...(isReplay ? { idempotentReplay: true } : {}),
      message: "Admission created successfully.",
      data: populatedAdmission,
    });
  } catch (error) {
    next(error);
  }
};

/*
|--------------------------------------------------------------------------
| PUT /api/admissions/:id
|--------------------------------------------------------------------------
*/

export const updateAdmission = async (
  req,
  res,
  next
) => {
  try {
    const instituteId = requireTrustedInstituteId(req, res);
    if (!instituteId) return;

    const { id } = req.params;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid admission ID.",
      });
    }

    const admission =
      await StudentAdmission.findOne({ _id: id, instituteId });

    if (!admission) {
      return res.status(404).json({
        success: false,
        message: "Admission not found.",
      });
    }

    const {
      student_id,
      course_id,
      batch_id,
      course_type,
      course_fee,
      discount_type,
      discount_value,
      is_gst_taken,
      gst_amount,
      admission_fee,
      admission_date,
      referral_source,
      status,
      remark,
    } = req.body;

    /*
     * Resolve final relationship IDs.
     */

    const resolvedStudentId =
      student_id || admission.student_id;

    const resolvedCourseId =
      course_id || admission.course_id;

    const resolvedBatchId =
      batch_id || admission.batch_id;

    if (
      !isValidObjectId(
        resolvedStudentId
      ) ||
      !isValidObjectId(
        resolvedCourseId
      ) ||
      !isValidObjectId(
        resolvedBatchId
      )
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Valid student, course and batch IDs are required.",
      });
    }

    const [student, course, batch] = await Promise.all([
      Student.findOne({ _id: resolvedStudentId, instituteId }),
      Course.findOne({ _id: resolvedCourseId, instituteId }),
      Batch.findOne({ _id: resolvedBatchId, instituteId }),
    ]);

    if (!student) {
      return res.status(404).json({
        success: false,
        message: "Student not found.",
      });
    }

    if (!course) {
      return res.status(404).json({
        success: false,
        message: "Course not found.",
      });
    }

    if (!batch) {
      return res.status(404).json({
        success: false,
        message: "Batch not found.",
      });
    }

    // An existing admission may be historical. The student's current
    // course or batch can change after the admission was created.
    // Always validate the relationship between the admission's course and batch.
    if (String(batch.course_id) !== String(course._id)) {
      return res.status(400).json({
        success: false,
        message: "Selected batch does not belong to the selected course.",
      });
    }

    const resolvedCourseFee =
      course_fee !== undefined
        ? Number(course_fee)
        : admission.course_fee;

    const resolvedDiscountType =
      discount_type ||
      admission.discount_type;

    const resolvedDiscountValue =
      discount_value !== undefined
        ? Number(discount_value)
        : admission.discount_value;

    const resolvedGstTaken =
      is_gst_taken !== undefined
        ? is_gst_taken === true ||
          is_gst_taken === "true"
        : admission.is_gst_taken;

    const resolvedGstAmount =
      gst_amount !== undefined
        ? Number(gst_amount)
        : admission.gst_amount;

    const resolvedAdmissionFee =
      admission_fee !== undefined
        ? Number(admission_fee)
        : admission.admission_fee;

    let calculations;
    try {
      calculations = calculateAdmissionAmounts({
        courseFee: resolvedCourseFee,
        discountType: resolvedDiscountType,
        discountValue: resolvedDiscountValue,
        isGstTaken: resolvedGstTaken,
        gstAmount: resolvedGstAmount,
        admissionFee: resolvedAdmissionFee,
      });
    } catch (calcError) {
      return res.status(400).json({
        success: false,
        message: calcError.message || "Invalid fee calculation parameters.",
      });
    }

    // Never accept client-supplied paid_amount as a ledger mutation.
    // Derive paid_amount from Verified Payment records when ledger data is authoritative,
    // and protect un-ledgered legacy records from silent destructive reset.
    const ledgerState = await inspectAdmissionLedgerState(
      admission,
      instituteId
    );

    let nextPaidAmount = ledgerState.verifiedPaidTotal;

    if (ledgerState.ledgerAuthoritative) {
      if (calculations.finalAmount < ledgerState.verifiedPaidTotal) {
        return res.status(400).json({
          success: false,
          message: `Final amount (₹${calculations.finalAmount.toFixed(
            2
          )}) cannot be reduced below already verified payments (₹${ledgerState.verifiedPaidTotal.toFixed(
            2
          )}).`,
        });
      }
      nextPaidAmount = ledgerState.verifiedPaidTotal;
    } else {
      // Un-ledgered legacy admission (paid_amount > 0 with 0 Payment rows):
      // preserve recorded paid_amount rather than resetting to 0 or inventing receipts.
      nextPaidAmount = ledgerState.recordedPaidAmount;

      if (calculations.finalAmount < ledgerState.recordedPaidAmount) {
        return res.status(400).json({
          success: false,
          message: `Final amount (₹${calculations.finalAmount.toFixed(
            2
          )}) cannot be reduced below recorded legacy paid amount (₹${ledgerState.recordedPaidAmount.toFixed(
            2
          )}). Reconcile legacy payments first.`,
        });
      }
    }

    admission.student_id = resolvedStudentId;
    admission.course_id = resolvedCourseId;
    admission.batch_id = resolvedBatchId;

    admission.course_type =
      course_type !== undefined
        ? course_type.trim()
        : admission.course_type;

    admission.course_fee = calculations.courseFee;
    admission.discount_type = calculations.discountType;
    admission.discount_value = calculations.discountValue;
    admission.is_gst_taken = resolvedGstTaken;
    admission.gst_amount = calculations.gstAmount;
    admission.final_amount = calculations.finalAmount;
    admission.admission_fee = calculations.admissionFee;
    admission.paid_amount = nextPaidAmount;

    if (admission_date !== undefined) {
      const parsedDate = parseValidDate(admission_date);
      if (!parsedDate) {
        return res.status(400).json({
          success: false,
          message: "Invalid admission date.",
        });
      }
      admission.admission_date = parsedDate;
    }

    if (referral_source !== undefined) {
      admission.referral_source = referral_source.trim();
    }

    if (status !== undefined) {
      admission.status = status;
    }

    if (remark !== undefined) {
      admission.remark = remark.trim();
    }

    await admission.save();

    const populatedAdmission =
      await getPopulatedAdmission(id, instituteId);

    return res.status(200).json({
      success: true,
      message: "Admission updated successfully.",
      data: populatedAdmission,
      ...(ledgerState.hasUnledgeredLegacyBalance
        ? {
            legacyLedgerWarning: {
              detected: true,
              recordedPaidAmount: ledgerState.recordedPaidAmount,
              verifiedPaidTotal: ledgerState.verifiedPaidTotal,
              message:
                "Legacy admission has a recorded paid amount without matching Payment records. Paid amount was preserved without synthetic payment creation.",
            },
          }
        : {}),
    });
  } catch (error) {
    next(error);
  }
};

/*
|--------------------------------------------------------------------------
| DELETE /api/admissions/:id
|--------------------------------------------------------------------------
*/

export const deleteAdmission = async (
  req,
  res,
  next
) => {
  try {
    const instituteId = req.institute?.instituteId;
    const { id } = req.params;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid admission ID.",
      });
    }

    const admission =
      await StudentAdmission.findOne({ _id: id, instituteId });

    if (!admission) {
      return res.status(404).json({
        success: false,
        message: "Admission not found.",
      });
    }

    await admission.deleteOne();

    return res.status(200).json({
      success: true,
      message:
        "Admission deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};
