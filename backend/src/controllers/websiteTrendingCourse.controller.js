
import mongoose from "mongoose";

import Course from "../models/Course.js";
import Batch from "../models/Batch.js";
import Category from "../models/Category.js";

import WebsiteTrendingCourseSettings from "../models/WebsiteTrendingCourseSettings.js";
import WebsiteCourseCategorySettings from "../models/WebsiteCourseCategorySettings.js";

const getOrCreateSettings = async (instituteId) => {
  let settings = await WebsiteTrendingCourseSettings.findOne({ key: "default", instituteId });

  if (!settings) {
    settings = await WebsiteTrendingCourseSettings.create({
      instituteId,
      key: "default",
      selectedCourseIds: [],
    });
  }

  return settings;
};

const getBatchStatusMap = async (courseIds, instituteId) => {
  if (!courseIds.length) {
    return new Map();
  }

  const batches = await Batch.find({
    instituteId,
    course_id: { $in: courseIds },
  })
    .select("course_id status")
    .lean();

  const statusMap = new Map();

  batches.forEach((batch) => {
    const courseId = String(batch.course_id);

    if (!statusMap.has(courseId)) {
      statusMap.set(courseId, new Set());
    }

    statusMap.get(courseId).add(batch.status);
  });

  const result = new Map();

  statusMap.forEach((statuses, courseId) => {
    let batchStatus = "Not Available";

    // Priority: Ongoing > Upcoming > Closed.
    if (statuses.has("Ongoing")) {
      batchStatus = "Ongoing";
    } else if (statuses.has("Upcoming")) {
      batchStatus = "Upcoming";
    } else if (statuses.has("Closed")) {
      batchStatus = "Closed";
    }

    result.set(courseId, batchStatus);
  });

  return result;
};


const getCourseFields = () =>
  [
    "_id",
    "courseTitle",
    "courseType",
    "courseCategory",
    "courseImage",
    "description",
    "syllabus",
    "eligibility",
    "certificateSubject",
    "mrp",
    "price",
    "mrpVisible",
    "duration",
    "durationUnit",
    "totalLectures",
    "status",
    "displayOrder",
  ].join(" ");


const sendError = (res, status, message) =>
  res.status(status).json({
    success: false,
    message,
  });

// Admin: get all courses and the current selection.
export const getTrendingCourseSettings = async (
  req,
  res,
  next
) => {
  try {
    const [settings, courses] = await Promise.all([
      getOrCreateSettings(req.institute?.instituteId),

      Course.find({ instituteId: req.institute?.instituteId })
        .select(getCourseFields())
        .sort({
          displayOrder: 1,
          courseTitle: 1,
          _id: 1,
        })
        .lean(),
    ]);

    const batchStatusMap = await getBatchStatusMap(
      courses.map((course) => course._id),
      req.institute?.instituteId
    );

    const enrichedCourses = courses.map((course) => ({
      ...course,
      batchStatus:
        batchStatusMap.get(String(course._id)) ||
        "Not Available",
    }));

    return res.status(200).json({
      success: true,
      data: {
        settings,
        courses: enrichedCourses,
      },
    });
  } catch (error) {
    next(error);
  }
};

// Admin: save selected Published course IDs in the chosen order.
export const updateTrendingCourseSettings = async (
  req,
  res,
  next
) => {
  try {
    const selectedCourseIds = req.body?.selectedCourseIds;

    if (!Array.isArray(selectedCourseIds)) {
      return sendError(
        res,
        400,
        "Selected course IDs must be provided as an array."
      );
    }

    if (selectedCourseIds.length > 100) {
      return sendError(
        res,
        400,
        "You cannot select more than 100 trending courses."
      );
    }

    const normalizedIds = selectedCourseIds.map((id) =>
      String(id).trim()
    );

    if (
      normalizedIds.some(
        (id) => !mongoose.isValidObjectId(id)
      )
    ) {
      return sendError(
        res,
        400,
        "One or more selected course IDs are invalid."
      );
    }

    const uniqueIds = [...new Set(normalizedIds)];

    if (uniqueIds.length !== normalizedIds.length) {
      return sendError(
        res,
        400,
        "Duplicate course selections are not allowed."
      );
    }

    if (uniqueIds.length > 0) {
      const publishedCourses = await Course.find({
        instituteId: req.institute?.instituteId,
        _id: { $in: uniqueIds },
        status: "Published",
      })
        .select("_id")
        .lean();

      if (publishedCourses.length !== uniqueIds.length) {
        return sendError(
          res,
          400,
          "One or more selected courses are not Published or no longer exist. Refresh the course list and try again."
        );
      }
    }

    const settings =
      await WebsiteTrendingCourseSettings.findOneAndUpdate(
        { key: "default", instituteId: req.institute?.instituteId },
        {
          $set: {
            selectedCourseIds: uniqueIds,
            updatedBy: req.user._id,
          },
          $setOnInsert: {
            key: "default",
          },
        },
        {
          new: true,
          upsert: true,
          runValidators: true,
          setDefaultsOnInsert: true,
        }
      );

    return res.status(200).json({
      success: true,
      message: "Trending courses saved successfully.",
      data: { settings },
    });
  } catch (error) {
    next(error);
  }
};

// Public: only selected Published courses are returned.
export const getPublicTrendingCourses = async (
  req,
  res,
  next
) => {
  try {
    const settings = await getOrCreateSettings(req.institute?.instituteId);

    const selectedIds = (
      settings.selectedCourseIds || []
    ).map((id) => String(id));

    if (!selectedIds.length) {
      return res.status(200).json({
        success: true,
        data: { courses: [] },
      });
    }

    const courses = await Course.find({
      instituteId: req.institute?.instituteId,
      _id: { $in: selectedIds },
      status: "Published",
    })
      .select(getCourseFields())
      .lean();

    const batchStatusMap = await getBatchStatusMap(
      courses.map((course) => course._id),
      req.institute?.instituteId
    );

    const courseMap = new Map(
      courses.map((course) => [
        String(course._id),
        {
          ...course,
          batchStatus:
            batchStatusMap.get(String(course._id)) ||
            "Not Available",
        },
      ])
    );

    // Preserve the order saved in Website Editor.
    const orderedCourses = selectedIds
      .map((id) => courseMap.get(id))
      .filter(Boolean);

    return res.status(200).json({
      success: true,
      data: { courses: orderedCourses },
    });
  } catch (error) {
    next(error);
  }
};




// =====================================================
// PUBLIC COURSE CATALOGUE
// GET /api/website-editor/public/courses
//
// Returns all Published courses belonging to the
// trusted institute, not only Trending Courses.
// =====================================================

export const getPublicCourses = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;

    if (!instituteId) {
      return sendError(
        res,
        400,
        "Institute context is required."
      );
    }

    const {
      search = "",
      categoryId = "",
      page = "1",
      limit = "9",
    } = req.query;

    const currentPage = Math.max(
      Number.parseInt(page, 10) || 1,
      1
    );

    const perPage = Math.min(
      Math.max(Number.parseInt(limit, 10) || 9, 1),
      30
    );

    const filter = {
      instituteId,
      status: "Published",
    };

    // Search published courses by title, type or category.
    const safeSearch = String(search)
      .trim()
      .slice(0, 100)
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    if (safeSearch) {
      filter.$or = [
        {
          courseTitle: {
            $regex: safeSearch,
            $options: "i",
          },
        },
        {
          courseType: {
            $regex: safeSearch,
            $options: "i",
          },
        },
        {
          courseCategory: {
            $regex: safeSearch,
            $options: "i",
          },
        },
      ];
    }

    // Only categories selected in Website Editor and
    // currently Active can be used for public filtering.
    if (String(categoryId).trim()) {
      const normalizedCategoryId = String(categoryId).trim();

      if (!mongoose.isValidObjectId(normalizedCategoryId)) {
        return sendError(
          res,
          400,
          "Invalid course category."
        );
      }

      const categorySettings =
        await WebsiteCourseCategorySettings.findOne({
          instituteId,
          key: "default",
        }).lean();

      const selectedCategoryIds = (
        categorySettings?.selectedCategoryIds || []
      ).map((id) => String(id));

      if (!selectedCategoryIds.includes(normalizedCategoryId)) {
        return sendError(
          res,
          404,
          "Course category not found."
        );
      }

      const category = await Category.findOne({
        _id: normalizedCategoryId,
        instituteId,
        status: "Active",
      })
        .select("categoryName")
        .lean();

      if (!category) {
        return sendError(
          res,
          404,
          "Course category not found."
        );
      }

      const escapedCategoryName = category.categoryName.replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&"
      );

      filter.courseCategory = {
        $regex: `^${escapedCategoryName}$`,
        $options: "i",
      };
    }

    const skip = (currentPage - 1) * perPage;

    const [courses, total] = await Promise.all([
      Course.find(filter)
        .select(getCourseFields())
        .sort({
          displayOrder: 1,
          courseTitle: 1,
          _id: 1,
        })
        .skip(skip)
        .limit(perPage)
        .lean(),

      Course.countDocuments(filter),
    ]);

    const batchStatusMap = await getBatchStatusMap(
      courses.map((course) => course._id),
      instituteId
    );

    const coursesWithBatchStatus = courses.map((course) => ({
      ...course,
      batchStatus:
        batchStatusMap.get(String(course._id)) ||
        "Not Available",
    }));

    return res.status(200).json({
      success: true,
      data: {
        courses: coursesWithBatchStatus,
        pagination: {
          page: currentPage,
          limit: perPage,
          total,
          totalPages: Math.ceil(total / perPage),
        },
      },
    });
  } catch (error) {
    next(error);
  }
};


// =====================================================
// PUBLIC COURSE DETAILS BY ID
// GET /api/website-editor/public/courses/:id
//
// Allows details pages to load any Published course,
// including courses not selected as Trending Courses.
// =====================================================

export const getPublicCourseById = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;

    if (!instituteId) {
      return sendError(
        res,
        400,
        "Institute context is required."
      );
    }

    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return sendError(
        res,
        400,
        "Invalid course ID."
      );
    }

    const course = await Course.findOne({
      _id: id,
      instituteId,
      status: "Published",
    })
      .select(getCourseFields())
      .lean();

    if (!course) {
      return sendError(
        res,
        404,
        "Course not found or is no longer published."
      );
    }

    const batchStatusMap = await getBatchStatusMap(
      [course._id],
      instituteId
    );

    return res.status(200).json({
      success: true,
      data: {
        course: {
          ...course,
          batchStatus:
            batchStatusMap.get(String(course._id)) ||
            "Not Available",
        },
      },
    });
  } catch (error) {
    next(error);
  }
};
