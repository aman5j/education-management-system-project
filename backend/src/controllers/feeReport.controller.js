import mongoose from "mongoose";

import StudentAdmission from "../models/StudentAdmission.js";
import Student from "../models/Student.js";
import Course from "../models/Course.js";
import Batch from "../models/Batch.js";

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

const getPagination = (query) => {
  const requestedPage = Number.parseInt(query.page, 10);
  const requestedLimit = Number.parseInt(query.limit, 10);

  const page =
    Number.isInteger(requestedPage) && requestedPage > 0
      ? requestedPage
      : 1;

  const limit = [10, 25, 50].includes(requestedLimit)
    ? requestedLimit
    : 10;

  return { page, limit };
};

const isValidDateInput = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(new Date(`${value}T00:00:00`).getTime());

export const getFeeReportFilters = async (req, res, next) => {
  try {
    const instituteId = requireInstituteObjectId(req, res);
    if (!instituteId) return;

    const [courses, batches] = await Promise.all([
      Course.find({ instituteId })
        .select("_id courseTitle courseType")
        .sort({ courseTitle: 1 })
        .lean(),

      Batch.find({ instituteId })
        .populate({
          path: "course_id",
          select: "_id courseTitle courseType",
          match: { instituteId },
        })
        .select("_id batch_name course_id status")
        .sort({ batch_name: 1 })
        .lean(),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        courses,
        batches,
      },
    });
  } catch (error) {
    console.error("Fee report filters error:", error);
    next(error);
  }
};

const getFeeReportPageStages = ({ instituteId, skip, limit }) => [
  { $sort: { admission_date: -1, createdAt: -1 } },
  { $skip: skip },
  { $limit: limit },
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
            mobile: 1,
            email: 1,
            status: 1,
          },
        },
      ],
      as: "student",
    },
  },
  {
    $unwind: {
      path: "$student",
      preserveNullAndEmptyArrays: true,
    },
  },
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
            courseType: 1,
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
            status: 1,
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
      course_type: 1,
      admission_date: 1,
      course_fee: 1,
      discount_value: 1,
      gst_amount: 1,
      admission_fee: 1,
      final_amount: 1,
      paid_amount: 1,
      status: 1,
    },
  },
];

const formatFeeRow = (admission, index) => {
  const courseFee = Number(admission.course_fee || 0);
  const discountValue = Number(admission.discount_value || 0);
  const gstAmount = Number(admission.gst_amount || 0);
  const admissionFee = Number(admission.admission_fee || 0);
  const finalAmount = Number(admission.final_amount || 0);
  const paidAmount = Number(admission.paid_amount || 0);
  const remainingAmount = Math.max(0, finalAmount - paidAmount);

  let paymentStatus = "Unpaid";
  if (finalAmount > 0 && paidAmount >= finalAmount) {
    paymentStatus = "Paid";
  } else if (paidAmount > 0) {
    paymentStatus = "Partial";
  }

  return {
    _id: admission._id,
    index,
    student: {
      _id: admission.student?._id || null,
      rollNo: admission.student?.rollNo || "",
      name: [admission.student?.firstName, admission.student?.surname]
        .filter(Boolean)
        .join(" "),
    },
    course: {
      _id: admission.course?._id || null,
      title: admission.course?.courseTitle || admission.course_type || "",
      type: admission.course?.courseType || admission.course_type || "",
    },
    batch: {
      _id: admission.batch?._id || null,
      name: admission.batch?.batch_name || "",
    },
    admission_date: admission.admission_date,
    course_fee: Number(courseFee.toFixed(2)),
    discount: Number(discountValue.toFixed(2)),
    gst: Number(gstAmount.toFixed(2)),
    admission_fee: Number(admissionFee.toFixed(2)),
    final_amount: Number(finalAmount.toFixed(2)),
    paid_amount: Number(paidAmount.toFixed(2)),
    remaining_amount: Number(remainingAmount.toFixed(2)),
    payment_status: paymentStatus,
    admission_status: admission.status || "",
  };
};

export const getFeeReport = async (req, res, next) => {
  try {
    const instituteId = requireInstituteObjectId(req, res);
    if (!instituteId) return;

    const {
      date_from = "",
      date_to = "",
      course_id = "",
      batch_id = "",
      status = "",
    } = req.query;

    const { page, limit } = getPagination(req.query);
    const match = { instituteId };

    if (course_id) {
      if (!mongoose.Types.ObjectId.isValid(course_id)) {
        return res.status(400).json({
          success: false,
          message: "Invalid course ID.",
        });
      }

      match.course_id = new mongoose.Types.ObjectId(course_id);
    }

    if (batch_id) {
      if (!mongoose.Types.ObjectId.isValid(batch_id)) {
        return res.status(400).json({
          success: false,
          message: "Invalid batch ID.",
        });
      }

      match.batch_id = new mongoose.Types.ObjectId(batch_id);
    }

    if (status) {
      const allowedStatuses = ["Active", "Completed", "Dropped"];

      if (!allowedStatuses.includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid admission status.",
        });
      }

      match.status = status;
    }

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

    if (date_from || date_to) {
      match.admission_date = {};

      if (date_from) {
        match.admission_date.$gte = new Date(`${date_from}T00:00:00`);
      }

      if (date_to) {
        match.admission_date.$lte = new Date(`${date_to}T23:59:59.999`);
      }
    }

    const basePipeline = [
      { $match: match },
      {
        $addFields: {
          _courseFee: { $ifNull: ["$course_fee", 0] },
          _discountValue: { $ifNull: ["$discount_value", 0] },
          _gstAmount: { $ifNull: ["$gst_amount", 0] },
          _admissionFee: { $ifNull: ["$admission_fee", 0] },
          _finalAmount: { $ifNull: ["$final_amount", 0] },
          _paidAmount: { $ifNull: ["$paid_amount", 0] },
        },
      },
      {
        $addFields: {
          _remainingAmount: {
            $max: [0, { $subtract: ["$_finalAmount", "$_paidAmount"] }],
          },
          _paymentStatus: {
            $cond: [
              {
                $and: [
                  { $gt: ["$_finalAmount", 0] },
                  { $gte: ["$_paidAmount", "$_finalAmount"] },
                ],
              },
              "Paid",
              {
                $cond: [{ $gt: ["$_paidAmount", 0] }, "Partial", "Unpaid"],
              },
            ],
          },
        },
      },
    ];

    const initialSkip = (page - 1) * limit;

    const [result] = await StudentAdmission.aggregate([
      ...basePipeline,
      {
        $facet: {
          summary: [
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
                  { $project: { _id: 1 } },
                ],
                as: "_scopedStudent",
              },
            },
            {
              $group: {
                _id: null,
                studentIds: {
                  $addToSet: {
                    $arrayElemAt: ["$_scopedStudent._id", 0],
                  },
                },
                totalAdmissions: { $sum: 1 },
                totalCourseFees: { $sum: "$_courseFee" },
                totalDiscount: { $sum: "$_discountValue" },
                totalGst: { $sum: "$_gstAmount" },
                totalAdmissionFees: { $sum: "$_admissionFee" },
                totalFinalFees: { $sum: "$_finalAmount" },
                totalPaid: { $sum: "$_paidAmount" },
                totalPending: { $sum: "$_remainingAmount" },
                fullyPaid: {
                  $sum: {
                    $cond: [{ $eq: ["$_paymentStatus", "Paid"] }, 1, 0],
                  },
                },
                partiallyPaid: {
                  $sum: {
                    $cond: [{ $eq: ["$_paymentStatus", "Partial"] }, 1, 0],
                  },
                },
                unpaid: {
                  $sum: {
                    $cond: [{ $eq: ["$_paymentStatus", "Unpaid"] }, 1, 0],
                  },
                },
              },
            },
          ],
          rows: getFeeReportPageStages({
            instituteId,
            skip: initialSkip,
            limit,
          }),
        },
      },
    ]);

    const aggSummary = result?.summary?.[0];
    const uniqueStudentCount = Array.isArray(aggSummary?.studentIds)
      ? aggSummary.studentIds.filter(Boolean).length
      : 0;

    const summary = {
      totalStudents: uniqueStudentCount,
      totalAdmissions: aggSummary?.totalAdmissions || 0,
      totalCourseFees: Number((aggSummary?.totalCourseFees || 0).toFixed(2)),
      totalDiscount: Number((aggSummary?.totalDiscount || 0).toFixed(2)),
      totalGst: Number((aggSummary?.totalGst || 0).toFixed(2)),
      totalAdmissionFees: Number(
        (aggSummary?.totalAdmissionFees || 0).toFixed(2)
      ),
      totalFinalFees: Number((aggSummary?.totalFinalFees || 0).toFixed(2)),
      totalPaid: Number((aggSummary?.totalPaid || 0).toFixed(2)),
      totalPending: Number((aggSummary?.totalPending || 0).toFixed(2)),
      fullyPaid: aggSummary?.fullyPaid || 0,
      partiallyPaid: aggSummary?.partiallyPaid || 0,
      unpaid: aggSummary?.unpaid || 0,
    };

    const total = summary.totalAdmissions;
    const totalPages = Math.ceil(total / limit);
    const safePage = totalPages > 0 ? Math.min(page, totalPages) : 1;
    const startIndex = (safePage - 1) * limit;

    let rawRows = result?.rows || [];
    if (totalPages > 0 && page > totalPages) {
      rawRows = await StudentAdmission.aggregate([
        ...basePipeline,
        ...getFeeReportPageStages({
          instituteId,
          skip: startIndex,
          limit,
        }),
      ]);
    }

    const fees = rawRows.map((row, i) => formatFeeRow(row, startIndex + i + 1));

    return res.status(200).json({
      success: true,
      data: {
        summary,
        fees,
        pagination: {
          page: safePage,
          limit,
          total,
          totalPages,
        },
      },
    });
  } catch (error) {
    console.error("Fee report error:", error);
    next(error);
  }
};
