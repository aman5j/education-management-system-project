import mongoose from "mongoose";

import Payment from "../models/Payment.js";
import Student from "../models/Student.js";
import Course from "../models/Course.js";
import Batch from "../models/Batch.js";
import StudentAdmission from "../models/StudentAdmission.js";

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

const getEmptyPaymentModeSummary = () => [
  { mode: "Cash", amount: 0 },
  { mode: "UPI", amount: 0 },
  { mode: "Card", amount: 0 },
  { mode: "Bank Transfer", amount: 0 },
];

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

const getPaymentReportPageStages = ({ instituteId, skip, limit }) => [
  { $sort: { payment_date: -1, createdAt: -1 } },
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
      from: StudentAdmission.collection.name,
      let: { admissionId: "$admission_id" },
      pipeline: [
        {
          $match: {
            $expr: { $eq: ["$_id", "$$admissionId"] },
            instituteId,
          },
        },
        {
          $project: {
            _id: 1,
            course_id: 1,
            batch_id: 1,
            course_type: 1,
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
      ],
      as: "admission",
    },
  },
  {
    $unwind: {
      path: "$admission",
      preserveNullAndEmptyArrays: true,
    },
  },
  {
    $project: {
      _id: 1,
      receipt_no: 1,
      payment_date: 1,
      payment_mode: 1,
      amount: 1,
      status: 1,
      notes: 1,
      student: 1,
      admission: 1,
    },
  },
];

const formatPaymentRow = (payment) => ({
  _id: payment._id,
  receipt_no: payment.receipt_no,
  payment_date: payment.payment_date,
  payment_mode: payment.payment_mode,
  amount: Number(payment.amount || 0),
  status: payment.status,
  notes: payment.notes || "",
  student: {
    _id: payment.student?._id,
    rollNo: payment.student?.rollNo || "",
    name: [payment.student?.firstName, payment.student?.surname]
      .filter(Boolean)
      .join(" "),
  },
  course:
    payment.admission?.course?.courseTitle ||
    payment.admission?.course_type ||
    "",
  batch: payment.admission?.batch?.batch_name || "",
});

export const getPaymentReportFilters = async (req, res) => {
  try {
    const instituteId = requireInstituteObjectId(req, res);
    if (!instituteId) return;
    const [courses, batches, students] = await Promise.all([
      Course.find({ instituteId })
        .select("_id courseTitle courseType status")
        .sort({ courseTitle: 1 })
        .lean(),

      Batch.find({ instituteId })
        .select("_id course_id batch_name status")
        .populate({
          path: "course_id",
          select: "courseTitle courseType",
          match: { instituteId },
        })
        .sort({ batch_name: 1 })
        .lean(),

      Student.find({ instituteId })
        .select("_id rollNo firstName surname status")
        .sort({ firstName: 1, surname: 1 })
        .lean(),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        courses,
        batches,
        students,
      },
    });
  } catch (error) {
    console.error("Get payment report filters error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load payment report filters.",
    });
  }
};

export const getPaymentReport = async (req, res) => {
  try {
    const instituteId = requireInstituteObjectId(req, res);
    if (!instituteId) return;
    const {
      date_from = "",
      date_to = "",
      course_id = "",
      batch_id = "",
      status = "",
      payment_mode = "",
      student_id = "",
    } = req.query;

    const { page, limit } = getPagination(req.query);
    const match = { instituteId };

    // Payment status
    if (status) {
      const allowedStatuses = [
        "Verified",
        "Pending",
        "Failed",
        "Overdue",
      ];

      if (!allowedStatuses.includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid payment status.",
        });
      }

      match.status = status;
    }

    // Payment mode
    if (payment_mode) {
      const allowedPaymentModes = [
        "Cash",
        "UPI",
        "Card",
        "Bank Transfer",
      ];

      if (!allowedPaymentModes.includes(payment_mode)) {
        return res.status(400).json({
          success: false,
          message: "Invalid payment mode.",
        });
      }

      match.payment_mode = payment_mode;
    }

    // Student
    if (student_id) {
      if (!mongoose.Types.ObjectId.isValid(student_id)) {
        return res.status(400).json({
          success: false,
          message: "Invalid student ID.",
        });
      }

      match.student_id = new mongoose.Types.ObjectId(student_id);
    }

    // Date range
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
      match.payment_date = {};

      if (date_from) {
        match.payment_date.$gte = new Date(
          `${date_from}T00:00:00`
        );
      }

      if (date_to) {
        match.payment_date.$lte = new Date(
          `${date_to}T23:59:59.999`
        );
      }
    }

    // Course and batch are related through StudentAdmission.
    if (course_id || batch_id) {
      const admissionMatch = { instituteId };

      if (course_id) {
        if (!mongoose.Types.ObjectId.isValid(course_id)) {
          return res.status(400).json({
            success: false,
            message: "Invalid course ID.",
          });
        }

        admissionMatch.course_id =
          new mongoose.Types.ObjectId(course_id);
      }

      if (batch_id) {
        if (!mongoose.Types.ObjectId.isValid(batch_id)) {
          return res.status(400).json({
            success: false,
            message: "Invalid batch ID.",
          });
        }

        admissionMatch.batch_id =
          new mongoose.Types.ObjectId(batch_id);
      }

      const admissions = await StudentAdmission.find(admissionMatch)
        .select("_id")
        .lean();

      const admissionIds = admissions.map(
        (admission) => admission._id
      );

      if (!admissionIds.length) {
        return res.status(200).json({
          success: true,
          data: {
            summary: {
              totalStudents: 0,
              totalTransactions: 0,
              totalFeesCollected: 0,
              pendingPayments: 0,
              overduePayments: 0,
              failedPayments: 0,
            },
            paymentModeSummary: getEmptyPaymentModeSummary(),
            transactions: [],
            pagination: {
              page: 1,
              limit,
              total: 0,
              totalPages: 0,
            },
          },
        });
      }

      match.admission_id = {
        $in: admissionIds,
      };
    }

    const initialSkip = (page - 1) * limit;

    // Aggregate summaries and paginate rows directly in MongoDB.
    const [result] = await Payment.aggregate([
      { $match: match },
      {
        $addFields: {
          _amount: { $ifNull: ["$amount", 0] },
        },
      },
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
                totalTransactions: { $sum: 1 },
                totalCollected: {
                  $sum: {
                    $cond: [{ $eq: ["$status", "Verified"] }, "$_amount", 0],
                  },
                },
                pendingAmount: {
                  $sum: {
                    $cond: [{ $eq: ["$status", "Pending"] }, "$_amount", 0],
                  },
                },
                overdueAmount: {
                  $sum: {
                    $cond: [{ $eq: ["$status", "Overdue"] }, "$_amount", 0],
                  },
                },
                failedAmount: {
                  $sum: {
                    $cond: [{ $eq: ["$status", "Failed"] }, "$_amount", 0],
                  },
                },
              },
            },
          ],
          paymentModeSummary: [
            { $match: { status: "Verified" } },
            {
              $group: {
                _id: "$payment_mode",
                amount: { $sum: "$_amount" },
              },
            },
          ],
          rows: getPaymentReportPageStages({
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

    const paymentModeSummary = {
      Cash: 0,
      UPI: 0,
      Card: 0,
      "Bank Transfer": 0,
    };

    (result?.paymentModeSummary || []).forEach((item) => {
      if (Object.prototype.hasOwnProperty.call(paymentModeSummary, item._id)) {
        paymentModeSummary[item._id] = Number(item.amount || 0);
      }
    });

    const summary = {
      totalStudents: uniqueStudentCount,
      totalTransactions: aggSummary?.totalTransactions || 0,
      totalFeesCollected: Number((aggSummary?.totalCollected || 0).toFixed(2)),
      pendingPayments: Number((aggSummary?.pendingAmount || 0).toFixed(2)),
      overduePayments: Number((aggSummary?.overdueAmount || 0).toFixed(2)),
      failedPayments: Number((aggSummary?.failedAmount || 0).toFixed(2)),
    };

    const formattedPaymentModeSummary = Object.entries(
      paymentModeSummary
    ).map(([mode, amount]) => ({
      mode,
      amount: Number(amount.toFixed(2)),
    }));

    const total = summary.totalTransactions;
    const totalPages = Math.ceil(total / limit);
    const safePage = totalPages > 0 ? Math.min(page, totalPages) : 1;
    const startIndex = (safePage - 1) * limit;

    let rawRows = result?.rows || [];
    if (totalPages > 0 && page > totalPages) {
      rawRows = await Payment.aggregate([
        { $match: match },
        ...getPaymentReportPageStages({
          instituteId,
          skip: startIndex,
          limit,
        }),
      ]);
    }

    const transactions = rawRows.map(formatPaymentRow);

    return res.status(200).json({
      success: true,
      data: {
        summary,
        paymentModeSummary: formattedPaymentModeSummary,
        transactions,
        pagination: {
          page: safePage,
          limit,
          total,
          totalPages,
        },
      },
    });
  } catch (error) {
    console.error("Get payment report error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to generate payment report.",
    });
  }
};
