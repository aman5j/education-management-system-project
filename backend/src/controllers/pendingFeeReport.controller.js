import mongoose from "mongoose";

import StudentAdmission from "../models/StudentAdmission.js";
import Course from "../models/Course.js";
import Batch from "../models/Batch.js";
import Student from "../models/Student.js";

const ALLOWED_STATUSES = ["Active", "Completed", "Dropped"];
const ALLOWED_LIMITS = [10, 25, 50];

const INITIAL_SUMMARY = {
  studentsWithPendingFees: 0,
  pendingAdmissions: 0,
  totalFinalFees: 0,
  totalPaid: 0,
  totalPending: 0,
  unpaidAdmissions: 0,
  partiallyPaidAdmissions: 0,
};

const isValidObjectId = (value) =>
  typeof value === "string" &&
  /^[a-fA-F0-9]{24}$/.test(value);

const escapeRegex = (value) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const isValidDateInput = (value) => {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return false;
  }

  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
};

const getPagination = (query) => {
  const pageValue = query.page;
  const limitValue = query.limit;

  if (
    pageValue !== undefined &&
    (!/^\d+$/.test(String(pageValue)) ||
      Number(pageValue) < 1)
  ) {
    return { error: "Page must be a positive integer." };
  }

  if (
    limitValue !== undefined &&
    !ALLOWED_LIMITS.includes(Number(limitValue))
  ) {
    return { error: "Limit must be 10, 25, or 50." };
  }

  return {
    page: pageValue === undefined ? 1 : Number(pageValue),
    limit: limitValue === undefined ? 10 : Number(limitValue),
  };
};

const getInstituteObjectId = (req) => {
  const rawInstituteId = req.institute?.instituteId;

  if (!rawInstituteId || !mongoose.isValidObjectId(String(rawInstituteId))) {
    return null;
  }

  return new mongoose.Types.ObjectId(String(rawInstituteId));
};

const requireInstituteObjectId = (req, res) => {
  const instituteId = getInstituteObjectId(req);

  if (!instituteId) {
    res.status(403).json({
      success: false,
      message: "Institute context is missing or invalid.",
    });
    return null;
  }

  return instituteId;
};

const getPendingFeeReportFilters = async (req, res, next) => {
  try {
    const instituteId = requireInstituteObjectId(req, res);
    if (!instituteId) return;

    const [courses, batches, students] = await Promise.all([
      Course.find({ instituteId })
        .select("_id courseTitle")
        .sort({ courseTitle: 1 })
        .lean(),

      Batch.find({ instituteId })
        .populate({
          path: "course_id",
          select: "_id courseTitle",
          match: { instituteId },
        })
        .select("_id batch_name course_id status")
        .sort({ batch_name: 1 })
        .lean(),

      Student.find({ instituteId })
        .select(
          "_id rollNo firstName surname fatherName mobile alternateMobile email"
        )
        .sort({ firstName: 1, surname: 1 })
        .lean(),
    ]);

    const safeBatches = batches.filter((batch) => batch.course_id);

    return res.status(200).json({
      success: true,
      data: {
        courses,
        batches: safeBatches,
        students,
      },
    });
  } catch (error) {
    next(error);
  }
};

const formatPendingFeeRow = (admission) => {
  const finalAmount = Math.max(Number(admission.final_amount) || 0, 0);
  const paidAmount = Math.max(Number(admission.paid_amount) || 0, 0);
  const remainingAmount = Math.max(finalAmount - paidAmount, 0);
  const student = admission.student || null;
  const course = admission.course || null;
  const batch = admission.batch || null;

  return {
    admission_id: admission._id,
    student: student
      ? {
          _id: student._id,
          rollNo: student.rollNo,
          firstName: student.firstName,
          surname: student.surname,
          fatherName: student.fatherName,
          mobile: student.mobile,
          alternateMobile: student.alternateMobile,
          email: student.email,
          address: student.address,
          pincode: student.pincode,
          name: [student.firstName, student.surname].filter(Boolean).join(" "),
        }
      : null,
    course: course
      ? {
          _id: course._id,
          courseTitle: course.courseTitle,
        }
      : null,
    batch: batch
      ? {
          _id: batch._id,
          batch_name: batch.batch_name,
        }
      : null,
    admission_date: admission.admission_date,
    course_fee: Number(admission.course_fee) || 0,
    discount_value: Number(admission.discount_value) || 0,
    gst_amount: Number(admission.gst_amount) || 0,
    admission_fee: Number(admission.admission_fee) || 0,
    final_amount: finalAmount,
    paid_amount: paidAmount,
    remaining_amount: remainingAmount,
    payment_status: paidAmount <= 0 ? "Unpaid" : "Partial",
    status: admission.status || "Active",
  };
};

const buildPendingFeeBasePipeline = ({ instituteId, filter, searchText }) => {
  const pipeline = [
    {
      $match: {
        ...filter,
        instituteId,
      },
    },
    {
      $addFields: {
        _finalAmount: { $max: [{ $ifNull: ["$final_amount", 0] }, 0] },
        _paidAmount: { $max: [{ $ifNull: ["$paid_amount", 0] }, 0] },
      },
    },
    {
      $addFields: {
        _remainingAmount: {
          $max: [{ $subtract: ["$_finalAmount", "$_paidAmount"] }, 0],
        },
        _paymentStatus: {
          $cond: [{ $lte: ["$_paidAmount", 0] }, "Unpaid", "Partial"],
        },
      },
    },
    {
      $match: {
        _remainingAmount: { $gt: 0 },
      },
    },
    {
      $lookup: {
        from: Student.collection.name,
        let: { studentId: "$student_id" },
        pipeline: [
          {
            $match: {
              $expr: { $eq: ["$_id", "$$studentId"] },
              instituteId,
            },
          },
          {
            $project: {
              _id: 1,
              rollNo: 1,
              firstName: 1,
              surname: 1,
              fatherName: 1,
              mobile: 1,
              alternateMobile: 1,
              email: 1,
              address: 1,
              pincode: 1,
            },
          },
        ],
        as: "student",
      },
    },
    {
      $unwind: {
        path: "$student",
        preserveNullAndEmptyArrays: !searchText,
      },
    },
  ];

  if (searchText) {
    const searchRegex = new RegExp(escapeRegex(searchText), "i");
    pipeline.push({
      $match: {
        $or: [
          { "student.firstName": searchRegex },
          { "student.surname": searchRegex },
          { "student.fatherName": searchRegex },
          { "student.rollNo": searchRegex },
          { "student.mobile": searchRegex },
          { "student.alternateMobile": searchRegex },
          { "student.email": searchRegex },
          { "student.address": searchRegex },
          { "student.pincode": searchRegex },
        ],
      },
    });
  }

  return pipeline;
};

const getPendingFeePageStages = ({ instituteId, skip, limit }) => [
  { $sort: { admission_date: -1, _id: -1 } },
  { $skip: skip },
  { $limit: limit },
  {
    $lookup: {
      from: Course.collection.name,
      let: { courseId: "$course_id" },
      pipeline: [
        {
          $match: {
            $expr: { $eq: ["$_id", "$$courseId"] },
            instituteId,
          },
        },
        {
          $project: {
            _id: 1,
            courseTitle: 1,
          },
        },
      ],
      as: "course",
    },
  },
  {
    $unwind: {
      path: "$course",
      preserveNullAndEmptyArrays: true,
    },
  },
  {
    $lookup: {
      from: Batch.collection.name,
      let: { batchId: "$batch_id" },
      pipeline: [
        {
          $match: {
            $expr: { $eq: ["$_id", "$$batchId"] },
            instituteId,
          },
        },
        {
          $project: {
            _id: 1,
            batch_name: 1,
          },
        },
      ],
      as: "batch",
    },
  },
  {
    $unwind: {
      path: "$batch",
      preserveNullAndEmptyArrays: true,
    },
  },
  {
    $project: {
      _id: 1,
      student: 1,
      course: 1,
      batch: 1,
      admission_date: 1,
      course_fee: 1,
      discount_value: 1,
      gst_amount: 1,
      admission_fee: 1,
      final_amount: "$_finalAmount",
      paid_amount: "$_paidAmount",
      status: 1,
    },
  },
];

const getPendingFeeReport = async (req, res, next) => {
  try {
    const instituteId = requireInstituteObjectId(req, res);
    if (!instituteId) return;

    const {
      date_from,
      date_to,
      course_id,
      batch_id,
      student_id,
      student_search = "",
      status,
    } = req.query;

    const paginationInput = getPagination(req.query);

    if (paginationInput.error) {
      return res.status(400).json({
        success: false,
        message: paginationInput.error,
      });
    }

    const { page, limit } = paginationInput;

    // Validate IDs.
    if (course_id && !isValidObjectId(course_id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid course ID.",
      });
    }

    if (batch_id && !isValidObjectId(batch_id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid batch ID.",
      });
    }

    if (student_id && !isValidObjectId(student_id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid student ID.",
      });
    }

    if (status && !ALLOWED_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid admission status.",
      });
    }

    // Validate dates.
    if (date_from && !isValidDateInput(date_from)) {
      return res.status(400).json({
        success: false,
        message: "Invalid start date.",
      });
    }

    if (date_to && !isValidDateInput(date_to)) {
      return res.status(400).json({
        success: false,
        message: "Invalid end date.",
      });
    }

    if (date_from && date_to && date_from > date_to) {
      return res.status(400).json({
        success: false,
        message: "Start date cannot be after end date.",
      });
    }

    // Validate student text search.
    const searchText =
      typeof student_search === "string" ? student_search.trim() : "";

    if (searchText.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Student search cannot exceed 100 characters.",
      });
    }

    const filter = { instituteId };

    if (course_id) {
      filter.course_id = new mongoose.Types.ObjectId(course_id);
    }

    if (batch_id) {
      filter.batch_id = new mongoose.Types.ObjectId(batch_id);
    }

    if (student_id) {
      filter.student_id = new mongoose.Types.ObjectId(student_id);
    }

    if (status) {
      filter.status = status;
    }

    if (date_from || date_to) {
      filter.admission_date = {};

      if (date_from) {
        filter.admission_date.$gte = new Date(`${date_from}T00:00:00.000Z`);
      }

      if (date_to) {
        filter.admission_date.$lte = new Date(`${date_to}T23:59:59.999Z`);
      }
    }

    const basePipeline = buildPendingFeeBasePipeline({
      instituteId,
      filter,
      searchText,
    });

    const initialSkip = (page - 1) * limit;

    const [result] = await StudentAdmission.aggregate([
      ...basePipeline,
      {
        $facet: {
          summary: [
            {
              $group: {
                _id: null,
                studentIds: { $addToSet: "$student._id" },
                pendingAdmissions: { $sum: 1 },
                totalFinalFees: { $sum: "$_finalAmount" },
                totalPaid: { $sum: "$_paidAmount" },
                totalPending: { $sum: "$_remainingAmount" },
                unpaidAdmissions: {
                  $sum: {
                    $cond: [{ $eq: ["$_paymentStatus", "Unpaid"] }, 1, 0],
                  },
                },
                partiallyPaidAdmissions: {
                  $sum: {
                    $cond: [{ $eq: ["$_paymentStatus", "Partial"] }, 1, 0],
                  },
                },
              },
            },
            {
              $project: {
                _id: 0,
                studentsWithPendingFees: { $size: "$studentIds" },
                pendingAdmissions: 1,
                totalFinalFees: 1,
                totalPaid: 1,
                totalPending: 1,
                unpaidAdmissions: 1,
                partiallyPaidAdmissions: 1,
              },
            },
          ],
          rows: getPendingFeePageStages({
            instituteId,
            skip: initialSkip,
            limit,
          }),
        },
      },
    ]);

    const summary = result?.summary?.[0]
      ? {
          studentsWithPendingFees:
            result.summary[0].studentsWithPendingFees || 0,
          pendingAdmissions: result.summary[0].pendingAdmissions || 0,
          totalFinalFees: result.summary[0].totalFinalFees || 0,
          totalPaid: result.summary[0].totalPaid || 0,
          totalPending: result.summary[0].totalPending || 0,
          unpaidAdmissions: result.summary[0].unpaidAdmissions || 0,
          partiallyPaidAdmissions:
            result.summary[0].partiallyPaidAdmissions || 0,
        }
      : { ...INITIAL_SUMMARY };

    const total = summary.pendingAdmissions;
    const totalPages = Math.ceil(total / limit);
    const safePage = totalPages > 0 ? Math.min(page, totalPages) : 1;

    let rawRows = result?.rows || [];

    // Preserve safe page clamping if caller requested a page beyond totalPages.
    if (totalPages > 0 && page > totalPages) {
      const safeSkip = (safePage - 1) * limit;
      rawRows = await StudentAdmission.aggregate([
        ...basePipeline,
        ...getPendingFeePageStages({
          instituteId,
          skip: safeSkip,
          limit,
        }),
      ]);
    }

    const paginatedRows = rawRows.map(formatPendingFeeRow);

    return res.status(200).json({
      success: true,
      data: {
        summary,
        rows: paginatedRows,
        pagination: {
          page: safePage,
          limit,
          total,
          totalPages,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

export {
  getPendingFeeReport,
  getPendingFeeReportFilters,
};