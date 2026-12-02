
import mongoose from "mongoose";

import Batch from "../models/Batch.js";
import Course from "../models/Course.js";
import Student from "../models/Student.js";
import StudentAdmission from "../models/StudentAdmission.js";

const escapeRegex = (value = "") =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const getInstituteId = (req, res) => {
  const instituteId = req.institute?.instituteId;

  if (!instituteId || !mongoose.Types.ObjectId.isValid(String(instituteId))) {
    res.status(403).json({
      success: false,
      message: "Institute context is missing. Please log in again or contact support.",
      errorCode: "INSTITUTE_CONTEXT_REQUIRED",
    });
    return null;
  }

  return instituteId;
};

const handleBatchError = (res, error, next) => {
  if (error?.code === 11000) {
    return res.status(409).json({
      success: false,
      message: "A batch with this name already exists for this course.",
      errorCode: "DUPLICATE_BATCH_NAME",
    });
  }

  return next(error);
};

// Student currently has legacy batch_id records even though the latest
// Student schema does not declare this field. Preserve the existing lookup.
const getAssignedStudentCount = (batchId, instituteId) =>
  Student.countDocuments({
    batch_id: batchId,
    instituteId,
  });

const getAssignedAdmissionCount = (batchId, instituteId) =>
  StudentAdmission.countDocuments({
    batch_id: batchId,
    instituteId,
  });

const populateCourse = (query, instituteId) =>
  query.populate({
    path: "course_id",
    select: "courseTitle courseType courseCategory price mrp",
    match: { instituteId },
  });

// GET ALL BATCHES
export const getBatches = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    const {
      search = "",
      course_id = "",
      status = "",
      page = 1,
      limit = 10,
      sortBy = "createdAt",
      sortOrder = "desc",
    } = req.query;

    const pageNumber = Math.max(Number(page) || 1, 1);
    const limitNumber = Math.min(Math.max(Number(limit) || 10, 1), 100);
    const skip = (pageNumber - 1) * limitNumber;

    const filter = { instituteId };

    if (course_id) {
      if (!mongoose.Types.ObjectId.isValid(String(course_id))) {
        return res.status(400).json({
          success: false,
          message: "Invalid course ID.",
        });
      }

      const course = await Course.findOne({
        _id: course_id,
        instituteId,
      }).select("_id");

      if (!course) {
        return res.status(404).json({
          success: false,
          message: "Course not found.",
        });
      }

      filter.course_id = course._id;
    }

    if (status) {
      if (!["Upcoming", "Ongoing", "Closed"].includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid batch status.",
        });
      }

      filter.status = status;
    }

    if (String(search).trim()) {
      filter.batch_name = new RegExp(
        escapeRegex(String(search).trim()),
        "i"
      );
    }

    const allowedSortFields = [
      "batch_name",
      "max_seats",
      "status",
      "createdAt",
      "updatedAt",
    ];

    const safeSortBy = allowedSortFields.includes(sortBy)
      ? sortBy
      : "createdAt";

    const safeSortOrder = sortOrder === "asc" ? 1 : -1;

    const [batches, total] = await Promise.all([
      populateCourse(
        Batch.find(filter)
          .sort({ [safeSortBy]: safeSortOrder })
          .skip(skip)
          .limit(limitNumber),
        instituteId
      ).lean(),

      Batch.countDocuments(filter),
    ]);

    const batchIds = batches.map((batch) => batch._id);

    const assignedCounts = batchIds.length
      ? await Student.aggregate([
          {
            $match: {
              instituteId,
              batch_id: { $in: batchIds },
            },
          },
          {
            $group: {
              _id: "$batch_id",
              assignedStudents: { $sum: 1 },
            },
          },
        ])
      : [];

    const assignedCountByBatch = new Map(
      assignedCounts.map((item) => [
        String(item._id),
        item.assignedStudents,
      ])
    );

    const batchesWithAccurateSeats = batches.map((batch) => {
      const assignedStudents =
        assignedCountByBatch.get(String(batch._id)) || 0;

      return {
        ...batch,
        available_seats: Math.max(
          Number(batch.max_seats) - assignedStudents,
          0
        ),
      };
    });

    return res.status(200).json({
      success: true,
      data: {
        batches: batchesWithAccurateSeats,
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

// GET BATCH BY ID
export const getBatch = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid batch ID.",
      });
    }

    const batch = await populateCourse(
      Batch.findOne({
        _id: req.params.id,
        instituteId,
      }),
      instituteId
    );

    if (!batch) {
      return res.status(404).json({
        success: false,
        message: "Batch not found.",
      });
    }

    const assignedStudents = await getAssignedStudentCount(
      batch._id,
      instituteId
    );

    const result = batch.toObject();

    result.available_seats = Math.max(
      Number(batch.max_seats) - assignedStudents,
      0
    );

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// CREATE BATCH
export const createBatch = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    const { course_id, batch_name, max_seats, status } = req.body;

    if (!mongoose.Types.ObjectId.isValid(course_id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid course ID.",
      });
    }

    const normalizedName = String(batch_name || "").trim();
    const maximumSeats = Number(max_seats);

    if (normalizedName.length < 2 || normalizedName.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Batch name must be between 2 and 100 characters.",
      });
    }

    if (!Number.isInteger(maximumSeats) || maximumSeats < 1) {
      return res.status(400).json({
        success: false,
        message: "Maximum seats must be a positive whole number.",
      });
    }

    if (
      status !== undefined &&
      !["Upcoming", "Ongoing", "Closed"].includes(status)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid batch status.",
      });
    }

    const course = await Course.findOne({
      _id: course_id,
      instituteId,
    });

    if (!course) {
      return res.status(404).json({
        success: false,
        message: "Course not found.",
      });
    }

    const escapedName = escapeRegex(normalizedName);

    const existingBatch = await Batch.findOne({
      instituteId,
      course_id: course._id,
      batch_name: {
        $regex: `^${escapedName}$`,
        $options: "i",
      },
    });

    if (existingBatch) {
      return res.status(409).json({
        success: false,
        message: "A batch with this name already exists for this course.",
      });
    }

    const batch = await Batch.create({
      instituteId,
      course_id: course._id,
      batch_name: normalizedName,
      max_seats: maximumSeats,
      available_seats: maximumSeats,
      status,
    });

    const populatedBatch = await populateCourse(
      Batch.findOne({
        _id: batch._id,
        instituteId,
      }),
      instituteId
    );

    return res.status(201).json({
      success: true,
      message: "Batch created successfully.",
      data: populatedBatch,
    });
     } catch (error) {
    return handleBatchError(res, error, next);
  }
};

// UPDATE BATCH
export const updateBatch = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    const { course_id, batch_name, max_seats, status } = req.body;
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid batch ID.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(course_id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid course ID.",
      });
    }

    const normalizedName = String(batch_name || "").trim();
    const newMaxSeats = Number(max_seats);

    if (normalizedName.length < 2 || normalizedName.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Batch name must be between 2 and 100 characters.",
      });
    }

    if (!Number.isInteger(newMaxSeats) || newMaxSeats < 1) {
      return res.status(400).json({
        success: false,
        message: "Maximum seats must be a positive whole number.",
      });
    }

    if (
      status !== undefined &&
      !["Upcoming", "Ongoing", "Closed"].includes(status)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid batch status.",
      });
    }

    const batch = await Batch.findOne({
      _id: id,
      instituteId,
    });

    if (!batch) {
      return res.status(404).json({
        success: false,
        message: "Batch not found.",
      });
    }

    const course = await Course.findOne({
      _id: course_id,
      instituteId,
    });

    if (!course) {
      return res.status(404).json({
        success: false,
        message: "Course not found.",
      });
    }

    const escapedName = escapeRegex(normalizedName);

    const duplicateBatch = await Batch.findOne({
      _id: { $ne: id },
      instituteId,
      course_id: course._id,
      batch_name: {
        $regex: `^${escapedName}$`,
        $options: "i",
      },
    });

    if (duplicateBatch) {
      return res.status(409).json({
        success: false,
        message: "A batch with this name already exists for this course.",
      });
    }

    const [assignedStudents, assignedAdmissions] = await Promise.all([
      getAssignedStudentCount(batch._id, instituteId),
      getAssignedAdmissionCount(batch._id, instituteId),
    ]);

    const currentCourseId = String(batch.course_id);
    const newCourseId = String(course._id);

    if (
      currentCourseId !== newCourseId &&
      (assignedStudents > 0 || assignedAdmissions > 0)
    ) {
      return res.status(400).json({
        success: false,
        message:
          `This batch cannot be moved to another course because it is referenced by ${assignedStudents} student(s) and ${assignedAdmissions} admission(s). Reassign or resolve those records first.`,
      });
    }

    if (newMaxSeats < assignedStudents) {
      return res.status(400).json({
        success: false,
        message:
          `Maximum seats cannot be less than the number of assigned students (${assignedStudents}).`,
      });
    }

    batch.course_id = course._id;
    batch.batch_name = normalizedName;
    batch.max_seats = newMaxSeats;
    batch.available_seats = newMaxSeats - assignedStudents;

    if (status !== undefined) {
      batch.status = status;
    }

    await batch.save();

    const populatedBatch = await populateCourse(
      Batch.findOne({
        _id: batch._id,
        instituteId,
      }),
      instituteId
    );

    return res.status(200).json({
      success: true,
      message: "Batch updated successfully.",
      data: populatedBatch,
    });
    } catch (error) {
    return handleBatchError(res, error, next);
  }
};

// DELETE BATCH
export const deleteBatch = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid batch ID.",
      });
    }

    const batch = await Batch.findOne({
      _id: req.params.id,
      instituteId,
    });

    if (!batch) {
      return res.status(404).json({
        success: false,
        message: "Batch not found.",
      });
    }

    const [assignedStudents, assignedAdmissions] = await Promise.all([
      getAssignedStudentCount(batch._id, instituteId),
      getAssignedAdmissionCount(batch._id, instituteId),
    ]);

    if (assignedStudents > 0 || assignedAdmissions > 0) {
      return res.status(400).json({
        success: false,
        message:
          `This batch cannot be deleted because it is referenced by ${assignedStudents} student(s) and ${assignedAdmissions} admission(s). Reassign or remove those records first.`,
      });
    }

    await batch.deleteOne();

    return res.status(200).json({
      success: true,
      message: "Batch deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};
