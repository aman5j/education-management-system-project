
import mongoose from "mongoose";

const sendError = (res, status, message, errorCode) =>
  res.status(status).json({
    success: false,
    message,
    ...(errorCode ? { errorCode } : {}),
  });

const getModel = (req, name) => {
  if (typeof req.getTenantModel !== "function") {
    throw new Error("TENANT_MODEL_ACCESSOR_UNAVAILABLE");
  }

  return req.getTenantModel(name);
};

const isValidId = (value) =>
  mongoose.isValidObjectId(value);

const escapeRegex = (value = "") =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const BATCH_STATUSES = ["Upcoming", "Ongoing", "Closed"];

const COURSE_POPULATE = {
  path: "course_id",
  select: "courseTitle courseType courseCategory price mrp",
};

/*
 * Student.batch_id was removed from the current Student schema.
 * Batch occupancy is therefore derived from tenant admissions.
 * Count distinct students so multiple admission records for one
 * student do not consume multiple seats.
 */
const getAssignedStudentCount = async (
  StudentAdmission,
  batchId
) => {
  const result = await StudentAdmission.aggregate([
    { $match: { batch_id: new mongoose.Types.ObjectId(String(batchId)) } },
    { $group: { _id: "$student_id" } },
    { $count: "total" },
  ]);

  return result[0]?.total || 0;
};

const getAssignedStudentCounts = async (
  StudentAdmission,
  batchIds
) => {
  if (!batchIds.length) return new Map();

  const rows = await StudentAdmission.aggregate([
    {
      $match: {
        batch_id: { $in: batchIds },
      },
    },
    {
      $group: {
        _id: {
          batchId: "$batch_id",
          studentId: "$student_id",
        },
      },
    },
    {
      $group: {
        _id: "$_id.batchId",
        assignedStudents: { $sum: 1 },
      },
    },
  ]);

  return new Map(
    rows.map((row) => [
      String(row._id),
      row.assignedStudents,
    ])
  );
};

export const getTenantBatches = async (req, res, next) => {
  try {
    const Batch = getModel(req, "Batch");
    const StudentAdmission = getModel(req, "StudentAdmission");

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
    const limitNumber = Math.min(
      Math.max(Number(limit) || 10, 1),
      100
    );
    const skip = (pageNumber - 1) * limitNumber;

    const filter = {};

    if (course_id) {
      if (!isValidId(course_id)) {
        return sendError(
          res,
          400,
          "Invalid course ID.",
          "INVALID_COURSE_ID"
        );
      }

      filter.course_id = course_id;
    }

    if (status) {
      if (!BATCH_STATUSES.includes(status)) {
        return sendError(
          res,
          400,
          "Invalid batch status.",
          "INVALID_BATCH_STATUS"
        );
      }

      filter.status = status;
    }

    const normalizedSearch = String(search).trim();

    if (normalizedSearch) {
      filter.batch_name = new RegExp(
        escapeRegex(normalizedSearch),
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
      Batch.find(filter)
        .populate(COURSE_POPULATE)
        .sort({ [safeSortBy]: safeSortOrder })
        .skip(skip)
        .limit(limitNumber)
        .lean(),

      Batch.countDocuments(filter),
    ]);

    const assignedCounts = await getAssignedStudentCounts(
      StudentAdmission,
      batches.map((batch) => batch._id)
    );

    const batchesWithAccurateSeats = batches.map((batch) => {
      const assignedStudents =
        assignedCounts.get(String(batch._id)) || 0;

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
    return next(error);
  }
};

export const getTenantBatch = async (req, res, next) => {
  try {
    const Batch = getModel(req, "Batch");
    const StudentAdmission = getModel(req, "StudentAdmission");
    const { id } = req.params;

    if (!isValidId(id)) {
      return sendError(
        res,
        400,
        "Invalid batch ID.",
        "INVALID_BATCH_ID"
      );
    }

    const batch = await Batch.findById(id).populate(COURSE_POPULATE);

    if (!batch) {
      return sendError(
        res,
        404,
        "Batch not found.",
        "BATCH_NOT_FOUND"
      );
    }

    const assignedStudents = await getAssignedStudentCount(
      StudentAdmission,
      batch._id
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
    return next(error);
  }
};

export const createTenantBatch = async (req, res, next) => {
  try {
    const Batch = getModel(req, "Batch");
    const Course = getModel(req, "Course");

    const {
      course_id,
      batch_name,
      max_seats,
      status,
    } = req.body;

    if (!isValidId(course_id)) {
      return sendError(
        res,
        400,
        "Invalid course ID.",
        "INVALID_COURSE_ID"
      );
    }

    const normalizedName = String(batch_name || "").trim();
    const maximumSeats = Number(max_seats);

    if (
      normalizedName.length < 2 ||
      normalizedName.length > 100
    ) {
      return sendError(
        res,
        400,
        "Batch name must be between 2 and 100 characters.",
        "INVALID_BATCH_NAME"
      );
    }

    if (
      !Number.isInteger(maximumSeats) ||
      maximumSeats < 1
    ) {
      return sendError(
        res,
        400,
        "Maximum seats must be a positive whole number.",
        "INVALID_MAX_SEATS"
      );
    }

    if (
      status !== undefined &&
      !BATCH_STATUSES.includes(status)
    ) {
      return sendError(
        res,
        400,
        "Invalid batch status.",
        "INVALID_BATCH_STATUS"
      );
    }

    // This Course model is resolved from the current tenant only.
    const course = await Course.findById(course_id);

    if (!course) {
      return sendError(
        res,
        404,
        "Course not found.",
        "COURSE_NOT_FOUND"
      );
    }

    const existingBatch = await Batch.findOne({
      course_id,
      batch_name: {
        $regex: `^${escapeRegex(normalizedName)}$`,
        $options: "i",
      },
    });

    if (existingBatch) {
      return sendError(
        res,
        409,
        "A batch with this name already exists for this course.",
        "DUPLICATE_BATCH"
      );
    }

    const batch = await Batch.create({
      course_id: course._id,
      batch_name: normalizedName,
      max_seats: maximumSeats,
      available_seats: maximumSeats,
      status,
    });

    const populatedBatch = await Batch.findById(batch._id)
      .populate(COURSE_POPULATE);

    return res.status(201).json({
      success: true,
      message: "Batch created successfully.",
      data: populatedBatch,
    });
  } catch (error) {
    return next(error);
  }
};

export const updateTenantBatch = async (req, res, next) => {
  try {
    const Batch = getModel(req, "Batch");
    const Course = getModel(req, "Course");
    const StudentAdmission = getModel(req, "StudentAdmission");

    const { id } = req.params;
    const {
      course_id,
      batch_name,
      max_seats,
      status,
    } = req.body;

    if (!isValidId(id)) {
      return sendError(
        res,
        400,
        "Invalid batch ID.",
        "INVALID_BATCH_ID"
      );
    }

    if (!isValidId(course_id)) {
      return sendError(
        res,
        400,
        "Invalid course ID.",
        "INVALID_COURSE_ID"
      );
    }

    const normalizedName = String(batch_name || "").trim();
    const newMaxSeats = Number(max_seats);

    if (
      normalizedName.length < 2 ||
      normalizedName.length > 100
    ) {
      return sendError(
        res,
        400,
        "Batch name must be between 2 and 100 characters.",
        "INVALID_BATCH_NAME"
      );
    }

    if (!Number.isInteger(newMaxSeats) || newMaxSeats < 1) {
      return sendError(
        res,
        400,
        "Maximum seats must be a positive whole number.",
        "INVALID_MAX_SEATS"
      );
    }

    if (
      status !== undefined &&
      !BATCH_STATUSES.includes(status)
    ) {
      return sendError(
        res,
        400,
        "Invalid batch status.",
        "INVALID_BATCH_STATUS"
      );
    }

    const batch = await Batch.findById(id);

    if (!batch) {
      return sendError(
        res,
        404,
        "Batch not found.",
        "BATCH_NOT_FOUND"
      );
    }

    const course = await Course.findById(course_id);

    if (!course) {
      return sendError(
        res,
        404,
        "Course not found.",
        "COURSE_NOT_FOUND"
      );
    }

    const duplicateBatch = await Batch.findOne({
      _id: { $ne: id },
      course_id: course._id,
      batch_name: {
        $regex: `^${escapeRegex(normalizedName)}$`,
        $options: "i",
      },
    });

    if (duplicateBatch) {
      return sendError(
        res,
        409,
        "A batch with this name already exists for this course.",
        "DUPLICATE_BATCH"
      );
    }

    const [assignedStudents, assignedAdmissions] =
      await Promise.all([
        getAssignedStudentCount(
          StudentAdmission,
          batch._id
        ),
        StudentAdmission.countDocuments({
          batch_id: batch._id,
        }),
      ]);

    const currentCourseId = String(batch.course_id?._id || batch.course_id);
    const newCourseId = String(course._id);

    if (
      currentCourseId !== newCourseId &&
      assignedAdmissions > 0
    ) {
      return sendError(
        res,
        400,
        `This batch cannot be moved to another course because it is referenced by ${assignedStudents} student(s) and ${assignedAdmissions} admission(s). Reassign or resolve those records first.`,
        "BATCH_IN_USE"
      );
    }

    if (newMaxSeats < assignedStudents) {
      return sendError(
        res,
        400,
        `Maximum seats cannot be less than the number of assigned students (${assignedStudents}).`,
        "MAX_SEATS_BELOW_ASSIGNED"
      );
    }

    batch.course_id = course._id;
    batch.batch_name = normalizedName;
    batch.max_seats = newMaxSeats;
    batch.available_seats = Math.max(
      newMaxSeats - assignedStudents,
      0
    );

    if (status !== undefined) {
      batch.status = status;
    }

    await batch.save();

    const populatedBatch = await Batch.findById(batch._id)
      .populate(COURSE_POPULATE);

    return res.status(200).json({
      success: true,
      message: "Batch updated successfully.",
      data: populatedBatch,
    });
  } catch (error) {
    return next(error);
  }
};

export const deleteTenantBatch = async (req, res, next) => {
  try {
    const Batch = getModel(req, "Batch");
    const StudentAdmission = getModel(req, "StudentAdmission");
    const { id } = req.params;

    if (!isValidId(id)) {
      return sendError(
        res,
        400,
        "Invalid batch ID.",
        "INVALID_BATCH_ID"
      );
    }

    const batch = await Batch.findById(id);

    if (!batch) {
      return sendError(
        res,
        404,
        "Batch not found.",
        "BATCH_NOT_FOUND"
      );
    }

    const [assignedStudents, assignedAdmissions] =
      await Promise.all([
        getAssignedStudentCount(
          StudentAdmission,
          batch._id
        ),
        StudentAdmission.countDocuments({
          batch_id: batch._id,
        }),
      ]);

    if (assignedAdmissions > 0) {
      return sendError(
        res,
        409,
        `This batch cannot be deleted because it is referenced by ${assignedStudents} student(s) and ${assignedAdmissions} admission(s). Reassign or remove those records first.`,
        "BATCH_IN_USE"
      );
    }

    await batch.deleteOne();

    return res.status(200).json({
      success: true,
      message: "Batch deleted successfully.",
    });
  } catch (error) {
    return next(error);
  }
};
