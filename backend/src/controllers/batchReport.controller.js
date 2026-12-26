
import mongoose from "mongoose";
import Batch from "../models/Batch.js";
import Student from "../models/Student.js";
import StudentAdmission from "../models/StudentAdmission.js";
import Course from "../models/Course.js";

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

const emptySummary = () => ({
  totalBatches: 0,
  totalStudents: 0,
  totalAdmissions: 0,
  totalCapacity: 0,
  totalOccupiedSeats: 0,
  totalAvailableSeats: 0,
  totalCourseFees: 0,
  totalPaidAmount: 0,
  totalRemainingAmount: 0,
  activeAdmissions: 0,
  completedAdmissions: 0,
  droppedAdmissions: 0,
});

const escapeRegex = (value) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const getInstituteId = (req) => {
  const instituteId = req.institute?.instituteId;

  return mongoose.isValidObjectId(instituteId)
    ? instituteId
    : null;
};

const requireInstitute = (req, res) => {
  const instituteId = getInstituteId(req);

  if (!instituteId) {
    res.status(403).json({
      success: false,
      message: "Institute context is missing or invalid.",
    });

    return null;
  }

  return instituteId;
};

export const getBatchReportFilters = async (req, res, next) => {
  try {
    const instituteId = requireInstitute(req, res);
    if (!instituteId) return;

    const [batches, courses] = await Promise.all([
      Batch.find({ instituteId })
        .populate({
          path: "course_id",
          select: "_id courseTitle courseType courseCategory",
          match: { instituteId },
        })
        .select(
          "_id batch_name course_id max_seats available_seats status"
        )
        .sort({ batch_name: 1 })
        .lean(),

      Course.find({ instituteId })
        .select("_id courseTitle courseType courseCategory")
        .sort({ courseTitle: 1 })
        .lean(),
    ]);

    // Do not return batches whose linked course is outside this institute.
    const safeBatches = batches.filter((batch) => batch.course_id);

    return res.status(200).json({
      success: true,
      data: {
        courses,
        batches: safeBatches,
      },
    });
  } catch (error) {
    console.error("Batch report filters error:", error);
    next(error);
  }
};

export const getBatchReport = async (req, res, next) => {
  try {
    const instituteId = requireInstitute(req, res);
    if (!instituteId) return;

    const {
      search = "",
      course_id = "",
      status = "",
    } = req.query;

    const { page, limit } = getPagination(req.query);

    const searchValue = String(search).trim();
    const selectedCourseId = String(course_id).trim();
    const selectedStatus = String(status).trim();

    // Every batch query is restricted to the authenticated institute.
    const batchQuery = {
      instituteId,
    };

    if (searchValue) {
      batchQuery.batch_name = {
        $regex: escapeRegex(searchValue),
        $options: "i",
      };
    }

    if (selectedCourseId) {
      if (!mongoose.isValidObjectId(selectedCourseId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid course ID.",
        });
      }

      // Verify that the selected course belongs to this institute.
      const courseExists = await Course.exists({
        _id: selectedCourseId,
        instituteId,
      });

      if (!courseExists) {
        return res.status(404).json({
          success: false,
          message: "Course not found.",
        });
      }

      batchQuery.course_id = new mongoose.Types.ObjectId(
        selectedCourseId
      );
    }

    if (selectedStatus) {
      if (!["Upcoming", "Ongoing", "Closed"].includes(selectedStatus)) {
        return res.status(400).json({
          success: false,
          message: "Invalid batch status.",
        });
      }

      batchQuery.status = selectedStatus;
    }

    const batches = await Batch.find(batchQuery)
      .populate({
        path: "course_id",
        select: "_id courseTitle courseType courseCategory",
        match: { instituteId },
      })
      .select(
        [
          "_id",
          "course_id",
          "batch_name",
          "max_seats",
          "available_seats",
          "status",
          "createdAt",
          "updatedAt",
        ].join(" ")
      )
      .sort({ createdAt: -1, batch_name: 1 })
      .lean();

    // Exclude batches with a missing or cross-institute course reference.
    const safeBatches = batches.filter((batch) => batch.course_id);

    if (!safeBatches.length) {
      return res.status(200).json({
        success: true,
        data: {
          summary: emptySummary(),
          batches: [],
          pagination: {
            page,
            limit,
            total: 0,
            totalPages: 0,
          },
        },
      });
    }

    const batchIds = safeBatches.map((batch) => batch._id);
    const instituteObjectId = new mongoose.Types.ObjectId(String(instituteId));

    // Aggregate admissions in MongoDB (no unbounded document hydration or redundant populates).
    const [admissionAgg] = await StudentAdmission.aggregate([
      {
        $match: {
          instituteId: instituteObjectId,
          batch_id: { $in: batchIds },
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
                instituteId: instituteObjectId,
              },
            },
            { $project: { _id: 1 } },
          ],
          as: "_student",
        },
      },
      { $match: { "_student.0": { $exists: true } } },
      {
        $lookup: {
          from: Course.collection.name,
          let: { courseId: "$course_id" },
          pipeline: [
            {
              $match: {
                $expr: { $eq: ["$_id", "$$courseId"] },
                instituteId: instituteObjectId,
              },
            },
            { $project: { _id: 1 } },
          ],
          as: "_course",
        },
      },
      { $match: { "_course.0": { $exists: true } } },
      {
        $addFields: {
          _finalAmount: { $ifNull: ["$final_amount", 0] },
          _paidAmount: { $ifNull: ["$paid_amount", 0] },
        },
      },
      {
        $addFields: {
          _remainingAmount: {
            $max: [0, { $subtract: ["$_finalAmount", "$_paidAmount"] }],
          },
        },
      },
      {
        $facet: {
          byBatch: [
            {
              $group: {
                _id: "$batch_id",
                studentIds: { $addToSet: "$student_id" },
                totalAdmissions: { $sum: 1 },
                activeAdmissions: {
                  $sum: { $cond: [{ $eq: ["$status", "Active"] }, 1, 0] },
                },
                completedAdmissions: {
                  $sum: { $cond: [{ $eq: ["$status", "Completed"] }, 1, 0] },
                },
                droppedAdmissions: {
                  $sum: { $cond: [{ $eq: ["$status", "Dropped"] }, 1, 0] },
                },
                totalCourseFees: { $sum: "$_finalAmount" },
                totalPaidAmount: { $sum: "$_paidAmount" },
                totalRemainingAmount: { $sum: "$_remainingAmount" },
              },
            },
          ],
          uniqueStudents: [
            {
              $group: {
                _id: null,
                studentIds: { $addToSet: "$student_id" },
              },
            },
            {
              $project: {
                _id: 0,
                count: { $size: "$studentIds" },
              },
            },
          ],
        },
      },
    ]);

    const batchStatsMap = new Map(
      (admissionAgg?.byBatch || []).map((row) => [String(row._id), row])
    );

    const reportBatches = safeBatches.map((batch) => {
      const item = batchStatsMap.get(String(batch._id));
      const maxSeats = Number(batch.max_seats || 0);
      const availableSeats = Math.max(Number(batch.available_seats || 0), 0);

      // Preserve the existing database-based seat occupancy calculation.
      const occupiedSeats = Math.max(maxSeats - availableSeats, 0);
      const occupancyPercentage =
        maxSeats > 0
          ? Number(((occupiedSeats / maxSeats) * 100).toFixed(2))
          : 0;

      return {
        batch,
        totalStudents: Array.isArray(item?.studentIds)
          ? item.studentIds.length
          : 0,
        totalAdmissions: item?.totalAdmissions || 0,
        activeAdmissions: item?.activeAdmissions || 0,
        completedAdmissions: item?.completedAdmissions || 0,
        droppedAdmissions: item?.droppedAdmissions || 0,
        maxSeats,
        occupiedSeats,
        availableSeats,
        occupancyPercentage,
        totalCourseFees: Number((item?.totalCourseFees || 0).toFixed(2)),
        totalPaidAmount: Number((item?.totalPaidAmount || 0).toFixed(2)),
        totalRemainingAmount: Number(
          (item?.totalRemainingAmount || 0).toFixed(2)
        ),
      };
    });

    const totalUniqueStudents = admissionAgg?.uniqueStudents?.[0]?.count || 0;

    const summary = reportBatches.reduce(
      (result, item) => {
        result.totalBatches += 1;
        result.totalAdmissions += item.totalAdmissions;
        result.activeAdmissions += item.activeAdmissions;
        result.completedAdmissions += item.completedAdmissions;
        result.droppedAdmissions += item.droppedAdmissions;
        result.totalCapacity += item.maxSeats;
        result.totalOccupiedSeats += item.occupiedSeats;
        result.totalAvailableSeats += item.availableSeats;
        result.totalCourseFees += item.totalCourseFees;
        result.totalPaidAmount += item.totalPaidAmount;
        result.totalRemainingAmount += item.totalRemainingAmount;

        return result;
      },
      {
        ...emptySummary(),
        totalStudents: totalUniqueStudents,
      }
    );

    summary.totalCourseFees = Number(
      summary.totalCourseFees.toFixed(2)
    );

    summary.totalPaidAmount = Number(
      summary.totalPaidAmount.toFixed(2)
    );

    summary.totalRemainingAmount = Number(
      summary.totalRemainingAmount.toFixed(2)
    );

    // Summary is calculated from all matching batches, not just this page.
    const total = reportBatches.length;
    const totalPages = Math.ceil(total / limit);
    const safePage = totalPages > 0 ? Math.min(page, totalPages) : 1;
    const startIndex = (safePage - 1) * limit;

    return res.status(200).json({
      success: true,
      data: {
        summary,
        batches: reportBatches.slice(startIndex, startIndex + limit),
        pagination: {
          page: safePage,
          limit,
          total,
          totalPages,
        },
      },
    });
  } catch (error) {
    console.error("Batch report error:", error);
    next(error);
  }
};
