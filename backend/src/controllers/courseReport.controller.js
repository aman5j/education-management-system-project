
import mongoose from "mongoose";
import Course from "../models/Course.js";
import Student from "../models/Student.js";
import StudentAdmission from "../models/StudentAdmission.js";
import Category from "../models/Category.js";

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
  totalCourses: 0,
  totalStudents: 0,
  totalAdmissions: 0,
  activeAdmissions: 0,
  completedAdmissions: 0,
  droppedAdmissions: 0,
  totalCourseFees: 0,
  totalPaidAmount: 0,
  totalRemainingAmount: 0,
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

export const getCourseReport = async (req, res, next) => {
  try {
    const instituteId = requireInstitute(req, res);
    if (!instituteId) return;

    const {
      course_search = "",
      course_status = "",
      course_type = "",
      course_category = "",
    } = req.query;

    const { page, limit } = getPagination(req.query);

    const courseSearch = String(course_search).trim();
    const courseType = String(course_type).trim();
    const courseCategory = String(course_category).trim();
    const courseStatus = String(course_status).trim();

    // All filter-option queries are institute-scoped.
    const [
      storedCourseTypes,
      activeCategories,
      usedCourseCategories,
    ] = await Promise.all([
      Course.distinct("courseType", {
        instituteId,
        courseType: { $nin: ["", null] },
      }),

      Category.find({
        instituteId,
        status: "Active",
      })
        .select("categoryName")
        .sort({ displayOrder: 1, categoryName: 1 })
        .lean(),

      Course.distinct("courseCategory", {
        instituteId,
        courseCategory: { $nin: ["", null] },
      }),
    ]);

    const filterOptions = {
      courseTypes: [
        ...new Set(
          storedCourseTypes
            .filter(Boolean)
            .map((value) => String(value).trim())
            .filter(Boolean)
        ),
      ].sort((a, b) => a.localeCompare(b)),

      categories: [
        ...new Set(
          [
            ...activeCategories.map((item) =>
              String(item.categoryName || "").trim()
            ),
            ...usedCourseCategories.map((item) =>
              String(item || "").trim()
            ),
          ].filter(Boolean)
        ),
      ].sort((a, b) => a.localeCompare(b)),
    };

    // Every course query starts with the authenticated institute.
    const courseQuery = {
      instituteId,
    };

    if (courseSearch) {
      courseQuery.courseTitle = {
        $regex: escapeRegex(courseSearch),
        $options: "i",
      };
    }

    if (courseStatus) {
      if (!["Published", "Draft", "Archived"].includes(courseStatus)) {
        return res.status(400).json({
          success: false,
          message: "Invalid course status.",
        });
      }

      courseQuery.status = courseStatus;
    }

    // Dropdown values are actual stored values, so use exact matching.
    if (courseType) {
      courseQuery.courseType = {
        $regex: `^${escapeRegex(courseType)}$`,
        $options: "i",
      };
    }

    if (courseCategory) {
      courseQuery.courseCategory = {
        $regex: `^${escapeRegex(courseCategory)}$`,
        $options: "i",
      };
    }

    const courses = await Course.find(courseQuery)
      .select(
        [
          "_id",
          "courseTitle",
          "courseType",
          "courseCategory",
          "mrp",
          "price",
          "displayOrder",
          "duration",
          "durationUnit",
          "courseImage",
          "previewVideo",
          "totalLectures",
          "practicalMarks",
          "objectiveMarks",
          "description",
          "syllabus",
          "eligibility",
          "certificateSubject",
          "popular",
          "recommended",
          "mrpVisible",
          "hideExamResult",
          "status",
          "createdAt",
          "updatedAt",
        ].join(" ")
      )
      .sort({ displayOrder: 1, courseTitle: 1 })
      .lean();

    if (!courses.length) {
      return res.status(200).json({
        success: true,
        data: {
          summary: emptySummary(),
          courses: [],
          filterOptions,
          pagination: {
            page,
            limit,
            total: 0,
            totalPages: 0,
          },
        },
      });
    }

    const courseIds = courses.map((course) => course._id);
    const instituteObjectId = new mongoose.Types.ObjectId(String(instituteId));

    // Aggregate admissions in MongoDB (removes redundant course_id and unused batch_id populates).
    const [admissionAgg] = await StudentAdmission.aggregate([
      {
        $match: {
          instituteId: instituteObjectId,
          course_id: { $in: courseIds },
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
      {
        $addFields: {
          _finalAmount: { $ifNull: ["$final_amount", 0] },
          _paidAmount: { $ifNull: ["$paid_amount", 0] },
          _scopedStudentId: { $arrayElemAt: ["$_student._id", 0] },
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
          byCourse: [
            {
              $group: {
                _id: "$course_id",
                studentIds: { $addToSet: "$_scopedStudentId" },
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
                studentIds: { $addToSet: "$_scopedStudentId" },
              },
            },
          ],
        },
      },
    ]);

    const courseStatsMap = new Map(
      (admissionAgg?.byCourse || []).map((row) => [String(row._id), row])
    );

    const reportCourses = courses.map((course) => {
      const item = courseStatsMap.get(String(course._id));
      const studentCount = Array.isArray(item?.studentIds)
        ? item.studentIds.filter(Boolean).length
        : 0;

      return {
        course,
        totalStudents: studentCount,
        totalAdmissions: item?.totalAdmissions || 0,
        activeAdmissions: item?.activeAdmissions || 0,
        completedAdmissions: item?.completedAdmissions || 0,
        droppedAdmissions: item?.droppedAdmissions || 0,
        totalCourseFees: Number((item?.totalCourseFees || 0).toFixed(2)),
        totalPaidAmount: Number((item?.totalPaidAmount || 0).toFixed(2)),
        totalRemainingAmount: Number(
          (item?.totalRemainingAmount || 0).toFixed(2)
        ),
      };
    });

    const totalUniqueStudents = Array.isArray(
      admissionAgg?.uniqueStudents?.[0]?.studentIds
    )
      ? admissionAgg.uniqueStudents[0].studentIds.filter(Boolean).length
      : 0;

    const summary = reportCourses.reduce(
      (result, item) => {
        result.totalCourses += 1;
        result.totalAdmissions += item.totalAdmissions;
        result.activeAdmissions += item.activeAdmissions;
        result.completedAdmissions += item.completedAdmissions;
        result.droppedAdmissions += item.droppedAdmissions;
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

    // Paginate only after full report calculations and summary.
    const total = reportCourses.length;
    const totalPages = Math.ceil(total / limit);
    const safePage = totalPages > 0 ? Math.min(page, totalPages) : 1;
    const startIndex = (safePage - 1) * limit;

    return res.status(200).json({
      success: true,
      data: {
        summary,
        courses: reportCourses.slice(startIndex, startIndex + limit),
        filterOptions,
        pagination: {
          page: safePage,
          limit,
          total,
          totalPages,
        },
      },
    });
  } catch (error) {
    console.error("Course report error:", error);
    next(error);
  }
};
