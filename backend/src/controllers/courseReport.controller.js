
import mongoose from "mongoose";
import Course from "../models/Course.js";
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

    // Only admissions belonging to this institute and these courses.
    const admissions = await StudentAdmission.find({
      instituteId,
      course_id: { $in: courseIds },
    })
      .populate({
        path: "student_id",
        select: "_id rollNo firstName surname mobile email status",
        match: { instituteId },
      })
      .populate({
        path: "course_id",
        select: "_id courseTitle courseType courseCategory",
        match: { instituteId },
      })
      .populate({
        path: "batch_id",
        select: "_id batch_name status",
        match: { instituteId },
      })
      .sort({ admission_date: -1 })
      .lean();

    const groupedCourses = new Map();

    courses.forEach((course) => {
      groupedCourses.set(String(course._id), {
        course,
        studentIds: new Set(),
        totalAdmissions: 0,
        activeAdmissions: 0,
        completedAdmissions: 0,
        droppedAdmissions: 0,
        totalCourseFees: 0,
        totalPaidAmount: 0,
        totalRemainingAmount: 0,
      });
    });

    admissions.forEach((admission) => {
      const courseId = admission.course_id?._id;

      if (!courseId) return;

      const report = groupedCourses.get(String(courseId));
      if (!report) return;

      if (admission.student_id?._id) {
        report.studentIds.add(String(admission.student_id._id));
      }

      report.totalAdmissions += 1;

      if (admission.status === "Active") {
        report.activeAdmissions += 1;
      }

      if (admission.status === "Completed") {
        report.completedAdmissions += 1;
      }

      if (admission.status === "Dropped") {
        report.droppedAdmissions += 1;
      }

      const finalAmount = Number(admission.final_amount || 0);
      const paidAmount = Number(admission.paid_amount || 0);

      report.totalCourseFees += finalAmount;
      report.totalPaidAmount += paidAmount;
      report.totalRemainingAmount += Math.max(
        0,
        finalAmount - paidAmount
      );
    });

    const reportCourses = Array.from(groupedCourses.values()).map(
      (item) => ({
        course: item.course,
        totalStudents: item.studentIds.size,
        totalAdmissions: item.totalAdmissions,
        activeAdmissions: item.activeAdmissions,
        completedAdmissions: item.completedAdmissions,
        droppedAdmissions: item.droppedAdmissions,
        totalCourseFees: Number(item.totalCourseFees.toFixed(2)),
        totalPaidAmount: Number(item.totalPaidAmount.toFixed(2)),
        totalRemainingAmount: Number(
          item.totalRemainingAmount.toFixed(2)
        ),
      })
    );

    const uniqueStudents = new Set();

    admissions.forEach((admission) => {
      if (admission.student_id?._id) {
        uniqueStudents.add(String(admission.student_id._id));
      }
    });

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
        totalStudents: uniqueStudents.size,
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
