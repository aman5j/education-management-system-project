import mongoose from "mongoose";

import {
  PERMISSIONS,
  hasPermission,
} from "../../constants/permissions.js";
import LiveClass, {
  LIVE_CLASS_STATUSES,
} from "../../models/LiveClass.js";
import Batch from "../../models/Batch.js";
import Course from "../../models/Course.js";
import User from "../../models/User.js";
import {
  LiveClassPolicyError,
  assertValidLiveClassStatusTransition,
  canUserAccessLiveClass,
  parseUtcScheduleRange,
  validateLiveClassReferences,
} from "./liveClassPolicy.service.js";
import { getLiveClassProviderAdapter } from "./providerAdapter.js";

const isValidObjectId = (value) =>
  Boolean(value) && mongoose.isValidObjectId(String(value));

const escapeRegex = (value = "") =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const hasLiveClassesManagePermission = (user) => {
  if (!user) return false;
  if (user.role === "admin") return true;
  if (user.role !== "staff") return false;

  const assignedRole = user.assignedRole;
  if (
    !assignedRole ||
    assignedRole.isActive !== true ||
    !Array.isArray(assignedRole.permissions)
  ) {
    return false;
  }

  return hasPermission(assignedRole.permissions, PERMISSIONS.LIVE_CLASSES_MANAGE);
};

const populateLiveClassQuery = (query, instituteId) =>
  query
    .populate({
      path: "course_id",
      select: "courseTitle courseType",
      match: { instituteId },
    })
    .populate({
      path: "subject_id",
      select: "subjectName subjectCode",
      match: { instituteId },
    })
    .populate({
      path: "batch_id",
      select: "batch_name status",
      match: { instituteId },
    })
    .populate({
      path: "facultyId",
      select: "name email role",
      match: { instituteId },
    })
    .populate({
      path: "createdBy",
      select: "name email role",
      match: { instituteId },
    })
    .populate({
      path: "updatedBy",
      select: "name email role",
      match: { instituteId },
    });

export const serializeLiveClass = (item) => {
  if (!item) return null;

  return {
    id: String(item._id),
    title: item.title,
    description: item.description || "",
    course: item.course_id
      ? {
          id: String(item.course_id._id || item.course_id),
          title: item.course_id.courseTitle || "",
          type: item.course_id.courseType || "",
        }
      : null,
    subject: item.subject_id
      ? {
          id: String(item.subject_id._id || item.subject_id),
          name: item.subject_id.subjectName || "",
          code: item.subject_id.subjectCode || "",
        }
      : null,
    batch: item.batch_id
      ? {
          id: String(item.batch_id._id || item.batch_id),
          name: item.batch_id.batch_name || "",
          status: item.batch_id.status || "",
        }
      : null,
    faculty: item.facultyId
      ? {
          id: String(item.facultyId._id || item.facultyId),
          name: item.facultyId.name || "",
          email: item.facultyId.email || "",
          role: item.facultyId.role || "",
        }
      : null,
    scheduledStartAt: item.scheduledStartAt,
    scheduledEndAt: item.scheduledEndAt,
    status: item.status,
    provider: item.provider,
    cancellationReason: item.cancellationReason || "",
    cancelledAt: item.cancelledAt || null,
    createdBy: item.createdBy
      ? {
          id: String(item.createdBy._id || item.createdBy),
          name: item.createdBy.name || "",
          email: item.createdBy.email || "",
        }
      : null,
    updatedBy: item.updatedBy
      ? {
          id: String(item.updatedBy._id || item.updatedBy),
          name: item.updatedBy.name || "",
          email: item.updatedBy.email || "",
        }
      : null,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
};

const normalizeTitleAndDescription = (body = {}) => {
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const description =
    typeof body.description === "string" ? body.description.trim() : "";

  if (title.length < 2 || title.length > 200) {
    throw new LiveClassPolicyError(
      "Class title must contain between 2 and 200 characters.",
      {
        statusCode: 400,
        code: "INVALID_LIVE_CLASS_TITLE",
      }
    );
  }

  if (description.length > 5000) {
    throw new LiveClassPolicyError(
      "Description cannot exceed 5000 characters.",
      {
        statusCode: 400,
        code: "INVALID_LIVE_CLASS_DESCRIPTION",
      }
    );
  }

  return { title, description };
};

const resolveAssignedFacultyId = ({ user, requestedFacultyId }) => {
  const hasManageScope = hasLiveClassesManagePermission(user);
  const trimmed =
    requestedFacultyId !== undefined && requestedFacultyId !== null
      ? String(requestedFacultyId).trim()
      : "";

  if (!hasManageScope) {
    if (trimmed && trimmed !== String(user._id)) {
      throw new LiveClassPolicyError(
        "Staff without institute-wide manage permission can only assign themselves as faculty.",
        {
          statusCode: 403,
          code: "FACULTY_ASSIGNMENT_FORBIDDEN",
        }
      );
    }

    return String(user._id);
  }

  if (!trimmed) {
    throw new LiveClassPolicyError("A valid facultyId is required.", {
      statusCode: 400,
      code: "INVALID_FACULTY_ID",
    });
  }

  return trimmed;
};

export const checkScheduleConflicts = async ({
  instituteId,
  facultyId,
  batch_id,
  scheduledStartAt,
  scheduledEndAt,
  excludeLiveClassId = null,
}) => {
  const query = {
    instituteId,
    status: { $in: ["Scheduled", "Live"] },
    scheduledStartAt: { $lt: scheduledEndAt },
    scheduledEndAt: { $gt: scheduledStartAt },
    $or: [{ facultyId }, { batch_id }],
  };

  if (excludeLiveClassId && isValidObjectId(excludeLiveClassId)) {
    query._id = { $ne: excludeLiveClassId };
  }

  const conflict = await LiveClass.findOne(query)
    .select("_id title facultyId batch_id scheduledStartAt scheduledEndAt status")
    .lean();

  if (!conflict) {
    return null;
  }

  const facultyConflict = String(conflict.facultyId) === String(facultyId);
  const batchConflict = String(conflict.batch_id) === String(batch_id);

  let message =
    "Schedule conflict detected with an existing scheduled or live class.";
  if (facultyConflict && batchConflict) {
    message = `Both the assigned faculty and selected batch already have an overlapping ${conflict.status.toLowerCase()} class ("${conflict.title}").`;
  } else if (facultyConflict) {
    message = `The assigned faculty already has an overlapping ${conflict.status.toLowerCase()} class ("${conflict.title}") during this time window.`;
  } else if (batchConflict) {
    message = `The selected batch already has an overlapping ${conflict.status.toLowerCase()} class ("${conflict.title}") during this time window.`;
  }

  throw new LiveClassPolicyError(message, {
    statusCode: 409,
    code: "SCHEDULE_CONFLICT",
  });
};

const buildScopedBaseFilter = ({ instituteId, user }) => {
  const filter = { instituteId };

  if (!hasLiveClassesManagePermission(user)) {
    filter.facultyId = user._id;
  }

  return filter;
};

const parseDayDateBoundsUtc = (dateText) => {
  const value = String(dateText || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new LiveClassPolicyError("date filter must use YYYY-MM-DD format.", {
      statusCode: 400,
      code: "INVALID_DATE_FILTER",
    });
  }

  const start = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || start.toISOString().slice(0, 10) !== value) {
    throw new LiveClassPolicyError("Invalid date filter value.", {
      statusCode: 400,
      code: "INVALID_DATE_FILTER",
    });
  }

  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);

  return { start, end };
};

export const getLiveClassSummaryService = async ({ instituteId, user }) => {
  const baseFilter = buildScopedBaseFilter({ instituteId, user });

  const grouped = await LiveClass.aggregate([
    { $match: baseFilter },
    {
      $group: {
        _id: "$status",
        count: { $sum: 1 },
      },
    },
  ]);

  const countsByStatus = new Map(
    grouped.map((entry) => [entry._id, Number(entry.count) || 0])
  );

  const draft = countsByStatus.get("Draft") || 0;
  const upcoming = countsByStatus.get("Scheduled") || 0;
  const live = countsByStatus.get("Live") || 0;
  const completed = countsByStatus.get("Completed") || 0;
  const cancelled = countsByStatus.get("Cancelled") || 0;
  const total = draft + upcoming + live + completed + cancelled;

  return {
    total,
    upcoming,
    live,
    completed,
    cancelled,
    draft,
  };
};

export const getFacultyOptionsService = async ({ instituteId, user }) => {
  const canAssignOthers = hasLiveClassesManagePermission(user);

  const filter = canAssignOthers
    ? {
        instituteId,
        status: "active",
        role: { $in: ["admin", "staff"] },
      }
    : {
        _id: user._id,
        instituteId,
        status: "active",
        role: { $in: ["admin", "staff"] },
      };

  const users = await User.find(filter)
    .select("_id name email role assignedRole")
    .populate({
      path: "assignedRole",
      select: "label name isActive",
      match: { instituteId },
    })
    .sort({ role: 1, name: 1 })
    .lean();

  return {
    canAssignOthers,
    faculty: users.map((item) => ({
      id: String(item._id),
      name: item.name,
      email: item.email,
      role: item.role,
      roleLabel:
        item.role === "admin"
          ? "Admin"
          : item.assignedRole?.label || "Staff",
    })),
  };
};

export const getAcademicOptionsService = async ({ instituteId }) => {
  const [courses, batches] = await Promise.all([
    Course.find({ instituteId })
      .select("_id courseTitle status subjects")
      .populate({
        path: "subjects",
        select: "_id subjectName subjectCode status",
        match: { instituteId, status: "Active" },
      })
      .sort({ displayOrder: 1, courseTitle: 1 })
      .lean(),
    Batch.find({ instituteId })
      .select("_id course_id batch_name status")
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  return {
    courses: courses.map((course) => ({
      id: String(course._id),
      courseTitle: course.courseTitle || "",
      status: course.status || "",
      subjects: Array.isArray(course.subjects)
        ? course.subjects
            .filter(Boolean)
            .map((subject) => ({
              id: String(subject._id),
              subjectName: subject.subjectName || "",
              subjectCode: subject.subjectCode || "",
              status: subject.status || "",
            }))
        : [],
    })),
    batches: batches.map((batch) => ({
      id: String(batch._id),
      course_id: batch.course_id ? String(batch.course_id) : "",
      batch_name: batch.batch_name || "",
      status: batch.status || "",
    })),
  };
};

export const listLiveClassesService = async ({
  instituteId,
  user,
  query = {},
}) => {
  const {
    search = "",
    status = "",
    course_id = "",
    batch_id = "",
    facultyId = "",
    date = "",
    dateFrom = "",
    dateTo = "",
    page = 1,
    limit = 10,
  } = query;

  const currentPage = Math.max(1, Number(page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(limit) || 10));
  const skip = (currentPage - 1) * pageSize;

  const filter = buildScopedBaseFilter({ instituteId, user });

  if (status) {
    if (!LIVE_CLASS_STATUSES.includes(status)) {
      throw new LiveClassPolicyError("Invalid live class status filter.", {
        statusCode: 400,
        code: "INVALID_STATUS_FILTER",
      });
    }
    filter.status = status;
  }

  if (course_id) {
    if (!isValidObjectId(course_id)) {
      throw new LiveClassPolicyError("Invalid course_id filter.", {
        statusCode: 400,
        code: "INVALID_COURSE_ID",
      });
    }
    filter.course_id = new mongoose.Types.ObjectId(String(course_id));
  }

  if (batch_id) {
    if (!isValidObjectId(batch_id)) {
      throw new LiveClassPolicyError("Invalid batch_id filter.", {
        statusCode: 400,
        code: "INVALID_BATCH_ID",
      });
    }
    filter.batch_id = new mongoose.Types.ObjectId(String(batch_id));
  }

  if (facultyId) {
    if (!isValidObjectId(facultyId)) {
      throw new LiveClassPolicyError("Invalid facultyId filter.", {
        statusCode: 400,
        code: "INVALID_FACULTY_ID",
      });
    }

    if (
      !hasLiveClassesManagePermission(user) &&
      String(facultyId) !== String(user._id)
    ) {
      return {
        liveClasses: [],
        pagination: {
          total: 0,
          page: currentPage,
          limit: pageSize,
          totalPages: 0,
        },
        summary: await getLiveClassSummaryService({ instituteId, user }),
      };
    }

    filter.facultyId = new mongoose.Types.ObjectId(String(facultyId));
  }

  if (dateFrom || dateTo) {
    const startBound = dateFrom ? new Date(dateFrom) : null;
    const endBound = dateTo ? new Date(dateTo) : null;

    if (startBound && Number.isNaN(startBound.getTime())) {
      throw new LiveClassPolicyError("Invalid dateFrom filter.", {
        statusCode: 400,
        code: "INVALID_DATE_FILTER",
      });
    }

    if (endBound && Number.isNaN(endBound.getTime())) {
      throw new LiveClassPolicyError("Invalid dateTo filter.", {
        statusCode: 400,
        code: "INVALID_DATE_FILTER",
      });
    }

    filter.scheduledStartAt = {};
    if (startBound) filter.scheduledStartAt.$gte = startBound;
    if (endBound) filter.scheduledStartAt.$lte = endBound;
  } else if (date) {
    const { start, end } = parseDayDateBoundsUtc(date);
    filter.scheduledStartAt = {
      $gte: start,
      $lt: end,
    };
  }

  const trimmedSearch = String(search).trim();
  if (trimmedSearch) {
    filter.title = {
      $regex: escapeRegex(trimmedSearch),
      $options: "i",
    };
  }

  const [items, total, summary] = await Promise.all([
    populateLiveClassQuery(
      LiveClass.find(filter)
        .sort({ scheduledStartAt: 1, createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(pageSize),
      instituteId
    ).lean(),
    LiveClass.countDocuments(filter),
    getLiveClassSummaryService({ instituteId, user }),
  ]);

  return {
    liveClasses: items.map(serializeLiveClass),
    pagination: {
      total,
      page: currentPage,
      limit: pageSize,
      totalPages: Math.ceil(total / pageSize),
    },
    summary,
  };
};

export const getLiveClassByIdService = async ({
  instituteId,
  user,
  liveClassId,
}) => {
  if (!isValidObjectId(liveClassId)) {
    throw new LiveClassPolicyError("Invalid live class ID.", {
      statusCode: 400,
      code: "INVALID_LIVE_CLASS_ID",
    });
  }

  const liveClass = await populateLiveClassQuery(
    LiveClass.findOne({ _id: liveClassId, instituteId }),
    instituteId
  ).lean();

  if (!liveClass) {
    throw new LiveClassPolicyError("Live class not found.", {
      statusCode: 404,
      code: "LIVE_CLASS_NOT_FOUND",
    });
  }

  const access = canUserAccessLiveClass({
    user,
    liveClass,
    requiredPermission: PERMISSIONS.LIVE_CLASSES_VIEW,
  });

  if (!access.allowed) {
    throw new LiveClassPolicyError(access.reason, {
      statusCode: 403,
      code: "LIVE_CLASS_ACCESS_DENIED",
    });
  }

  return serializeLiveClass(liveClass);
};

export const createLiveClassService = async ({
  instituteId,
  user,
  payload = {},
}) => {
  const { title, description } = normalizeTitleAndDescription(payload);

  const requestedStatus =
    payload.status === undefined || payload.status === ""
      ? "Draft"
      : String(payload.status).trim();

  if (!["Draft", "Scheduled"].includes(requestedStatus)) {
    throw new LiveClassPolicyError(
      'New live classes can only be created with status "Draft" or "Scheduled".',
      {
        statusCode: 400,
        code: "INVALID_INITIAL_STATUS",
      }
    );
  }

  const { scheduledStartAt, scheduledEndAt } = parseUtcScheduleRange({
    scheduledStartAt: payload.scheduledStartAt,
    scheduledEndAt: payload.scheduledEndAt,
  });

  const facultyId = resolveAssignedFacultyId({
    user,
    requestedFacultyId: payload.facultyId,
  });

  const subject_id = payload.subject_id
    ? String(payload.subject_id).trim()
    : null;

  await validateLiveClassReferences({
    instituteId,
    course_id: payload.course_id,
    subject_id,
    batch_id: payload.batch_id,
    facultyId,
  });

  if (requestedStatus === "Scheduled") {
    await checkScheduleConflicts({
      instituteId,
      facultyId,
      batch_id: payload.batch_id,
      scheduledStartAt,
      scheduledEndAt,
    });
  }

  const providerAdapter = getLiveClassProviderAdapter("jitsi");
  const roomDescriptor = providerAdapter.generateRoomDescriptor({
    instituteId,
    courseId: payload.course_id,
    batchId: payload.batch_id,
  });

  const created = await LiveClass.create({
    instituteId,
    title,
    description,
    course_id: payload.course_id,
    subject_id,
    batch_id: payload.batch_id,
    facultyId,
    scheduledStartAt,
    scheduledEndAt,
    status: requestedStatus,
    provider: roomDescriptor.provider,
    providerRoomId: roomDescriptor.providerRoomId,
    providerMetadata: roomDescriptor.providerMetadata,
    createdBy: user._id,
    updatedBy: user._id,
  });

  const hydrated = await populateLiveClassQuery(
    LiveClass.findOne({ _id: created._id, instituteId }),
    instituteId
  ).lean();

  return serializeLiveClass(hydrated);
};

export const updateLiveClassService = async ({
  instituteId,
  user,
  liveClassId,
  payload = {},
}) => {
  if (!isValidObjectId(liveClassId)) {
    throw new LiveClassPolicyError("Invalid live class ID.", {
      statusCode: 400,
      code: "INVALID_LIVE_CLASS_ID",
    });
  }

  const liveClass = await LiveClass.findOne({ _id: liveClassId, instituteId });

  if (!liveClass) {
    throw new LiveClassPolicyError("Live class not found.", {
      statusCode: 404,
      code: "LIVE_CLASS_NOT_FOUND",
    });
  }

  const access = canUserAccessLiveClass({
    user,
    liveClass,
    requiredPermission: PERMISSIONS.LIVE_CLASSES_MANAGE,
  });

  if (!access.allowed) {
    throw new LiveClassPolicyError(access.reason, {
      statusCode: 403,
      code: "LIVE_CLASS_ACCESS_DENIED",
    });
  }

  if (!["Draft", "Scheduled"].includes(liveClass.status)) {
    throw new LiveClassPolicyError(
      `Cannot edit a live class with status "${liveClass.status}".`,
      {
        statusCode: 400,
        code: "LIVE_CLASS_NOT_EDITABLE",
      }
    );
  }

  let nextStatus = liveClass.status;
  if (payload.status !== undefined && payload.status !== "") {
    const requestedStatus = String(payload.status).trim();
    if (!["Draft", "Scheduled"].includes(requestedStatus)) {
      throw new LiveClassPolicyError(
        `Status transition to "${requestedStatus}" is not allowed via edit in Phase 2.`,
        {
          statusCode: 400,
          code: "INVALID_STATUS_TRANSITION",
        }
      );
    }

    assertValidLiveClassStatusTransition(liveClass.status, requestedStatus);
    nextStatus = requestedStatus;
  }

  const { title, description } = normalizeTitleAndDescription({
    title: payload.title !== undefined ? payload.title : liveClass.title,
    description:
      payload.description !== undefined
        ? payload.description
        : liveClass.description,
  });

  const { scheduledStartAt, scheduledEndAt } = parseUtcScheduleRange({
    scheduledStartAt:
      payload.scheduledStartAt !== undefined
        ? payload.scheduledStartAt
        : liveClass.scheduledStartAt,
    scheduledEndAt:
      payload.scheduledEndAt !== undefined
        ? payload.scheduledEndAt
        : liveClass.scheduledEndAt,
  });

  const nextCourseId =
    payload.course_id !== undefined ? payload.course_id : liveClass.course_id;
  const nextBatchId =
    payload.batch_id !== undefined ? payload.batch_id : liveClass.batch_id;
  const nextSubjectId =
    payload.subject_id !== undefined
      ? payload.subject_id
        ? String(payload.subject_id).trim()
        : null
      : liveClass.subject_id;

  const nextFacultyId = resolveAssignedFacultyId({
    user,
    requestedFacultyId:
      payload.facultyId !== undefined ? payload.facultyId : liveClass.facultyId,
  });

  await validateLiveClassReferences({
    instituteId,
    course_id: nextCourseId,
    subject_id: nextSubjectId,
    batch_id: nextBatchId,
    facultyId: nextFacultyId,
  });

  if (nextStatus === "Scheduled") {
    await checkScheduleConflicts({
      instituteId,
      facultyId: nextFacultyId,
      batch_id: nextBatchId,
      scheduledStartAt,
      scheduledEndAt,
      excludeLiveClassId: liveClass._id,
    });
  }

  liveClass.title = title;
  liveClass.description = description;
  liveClass.course_id = nextCourseId;
  liveClass.subject_id = nextSubjectId;
  liveClass.batch_id = nextBatchId;
  liveClass.facultyId = nextFacultyId;
  liveClass.scheduledStartAt = scheduledStartAt;
  liveClass.scheduledEndAt = scheduledEndAt;
  liveClass.status = nextStatus;
  liveClass.updatedBy = user._id;

  await liveClass.save();

  const hydrated = await populateLiveClassQuery(
    LiveClass.findOne({ _id: liveClass._id, instituteId }),
    instituteId
  ).lean();

  return serializeLiveClass(hydrated);
};

export const scheduleLiveClassService = async ({
  instituteId,
  user,
  liveClassId,
}) => {
  if (!isValidObjectId(liveClassId)) {
    throw new LiveClassPolicyError("Invalid live class ID.", {
      statusCode: 400,
      code: "INVALID_LIVE_CLASS_ID",
    });
  }

  const liveClass = await LiveClass.findOne({ _id: liveClassId, instituteId });

  if (!liveClass) {
    throw new LiveClassPolicyError("Live class not found.", {
      statusCode: 404,
      code: "LIVE_CLASS_NOT_FOUND",
    });
  }

  const access = canUserAccessLiveClass({
    user,
    liveClass,
    requiredPermission: PERMISSIONS.LIVE_CLASSES_MANAGE,
  });

  if (!access.allowed) {
    throw new LiveClassPolicyError(access.reason, {
      statusCode: 403,
      code: "LIVE_CLASS_ACCESS_DENIED",
    });
  }

  if (liveClass.status === "Scheduled") {
    throw new LiveClassPolicyError("Live class is already scheduled.", {
      statusCode: 400,
      code: "LIVE_CLASS_ALREADY_SCHEDULED",
    });
  }

  assertValidLiveClassStatusTransition(liveClass.status, "Scheduled");

  parseUtcScheduleRange({
    scheduledStartAt: liveClass.scheduledStartAt,
    scheduledEndAt: liveClass.scheduledEndAt,
  });

  await validateLiveClassReferences({
    instituteId,
    course_id: liveClass.course_id,
    subject_id: liveClass.subject_id,
    batch_id: liveClass.batch_id,
    facultyId: liveClass.facultyId,
  });

  await checkScheduleConflicts({
    instituteId,
    facultyId: liveClass.facultyId,
    batch_id: liveClass.batch_id,
    scheduledStartAt: liveClass.scheduledStartAt,
    scheduledEndAt: liveClass.scheduledEndAt,
    excludeLiveClassId: liveClass._id,
  });

  liveClass.status = "Scheduled";
  liveClass.updatedBy = user._id;
  await liveClass.save();

  const hydrated = await populateLiveClassQuery(
    LiveClass.findOne({ _id: liveClass._id, instituteId }),
    instituteId
  ).lean();

  return serializeLiveClass(hydrated);
};

export const moveLiveClassToDraftService = async ({
  instituteId,
  user,
  liveClassId,
}) => {
  if (!isValidObjectId(liveClassId)) {
    throw new LiveClassPolicyError("Invalid live class ID.", {
      statusCode: 400,
      code: "INVALID_LIVE_CLASS_ID",
    });
  }

  const liveClass = await LiveClass.findOne({ _id: liveClassId, instituteId });

  if (!liveClass) {
    throw new LiveClassPolicyError("Live class not found.", {
      statusCode: 404,
      code: "LIVE_CLASS_NOT_FOUND",
    });
  }

  const access = canUserAccessLiveClass({
    user,
    liveClass,
    requiredPermission: PERMISSIONS.LIVE_CLASSES_MANAGE,
  });

  if (!access.allowed) {
    throw new LiveClassPolicyError(access.reason, {
      statusCode: 403,
      code: "LIVE_CLASS_ACCESS_DENIED",
    });
  }

  if (liveClass.status === "Draft") {
    throw new LiveClassPolicyError("Live class is already a draft.", {
      statusCode: 400,
      code: "LIVE_CLASS_ALREADY_DRAFT",
    });
  }

  assertValidLiveClassStatusTransition(liveClass.status, "Draft");

  liveClass.status = "Draft";
  liveClass.updatedBy = user._id;
  await liveClass.save();

  const hydrated = await populateLiveClassQuery(
    LiveClass.findOne({ _id: liveClass._id, instituteId }),
    instituteId
  ).lean();

  return serializeLiveClass(hydrated);
};

export const cancelLiveClassService = async ({
  instituteId,
  user,
  liveClassId,
  cancellationReason,
}) => {
  if (!isValidObjectId(liveClassId)) {
    throw new LiveClassPolicyError("Invalid live class ID.", {
      statusCode: 400,
      code: "INVALID_LIVE_CLASS_ID",
    });
  }

  const reason =
    typeof cancellationReason === "string" ? cancellationReason.trim() : "";

  if (reason.length < 3 || reason.length > 500) {
    throw new LiveClassPolicyError(
      "Cancellation reason is required and must be between 3 and 500 characters.",
      {
        statusCode: 400,
        code: "CANCELLATION_REASON_REQUIRED",
      }
    );
  }

  const liveClass = await LiveClass.findOne({ _id: liveClassId, instituteId });

  if (!liveClass) {
    throw new LiveClassPolicyError("Live class not found.", {
      statusCode: 404,
      code: "LIVE_CLASS_NOT_FOUND",
    });
  }

  const access = canUserAccessLiveClass({
    user,
    liveClass,
    requiredPermission: PERMISSIONS.LIVE_CLASSES_MANAGE,
  });

  if (!access.allowed) {
    throw new LiveClassPolicyError(access.reason, {
      statusCode: 403,
      code: "LIVE_CLASS_ACCESS_DENIED",
    });
  }

  if (!["Draft", "Scheduled"].includes(liveClass.status)) {
    assertValidLiveClassStatusTransition(liveClass.status, "Cancelled");

    throw new LiveClassPolicyError(
      `Cancelling a "${liveClass.status}" live class is not enabled in Phase 2.`,
      {
        statusCode: 400,
        code: "INVALID_STATUS_TRANSITION",
      }
    );
  }

  assertValidLiveClassStatusTransition(liveClass.status, "Cancelled");

  liveClass.status = "Cancelled";
  liveClass.cancellationReason = reason;
  liveClass.cancelledAt = new Date();
  liveClass.updatedBy = user._id;
  await liveClass.save();

  const hydrated = await populateLiveClassQuery(
    LiveClass.findOne({ _id: liveClass._id, instituteId }),
    instituteId
  ).lean();

  return serializeLiveClass(hydrated);
};
