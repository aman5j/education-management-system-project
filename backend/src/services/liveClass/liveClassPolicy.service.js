import mongoose from "mongoose";

import {
  PERMISSIONS,
  hasPermission,
} from "../../constants/permissions.js";
import Batch from "../../models/Batch.js";
import Course from "../../models/Course.js";
import LiveClass, {
  LIVE_CLASS_AUDIENCE_FACULTY_MODES,
  LIVE_CLASS_AUDIENCE_STUDENT_MODES,
  canTransitionLiveClassStatus,
} from "../../models/LiveClass.js";
import Role from "../../models/Role.js";
import Student from "../../models/Student.js";
import StudentAdmission from "../../models/StudentAdmission.js";
import Subject from "../../models/Subject.js";
import User from "../../models/User.js";
import {
  GoogleMeetClientError,
  normalizeMeetMemberEmail,
} from "./googleMeetClient.service.js";

export class LiveClassPolicyError extends Error {
  constructor(
    message,
    { statusCode = 400, code = "LIVE_CLASS_POLICY_ERROR" } = {}
  ) {
    super(message);
    this.name = "LiveClassPolicyError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

const isValidObjectId = (value) =>
  Boolean(value) && mongoose.isValidObjectId(String(value));

const isPlainObject = (value) =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

export const normalizeOptionalObjectId = (
  value,
  { fieldName = "id", errorCode = "INVALID_OBJECT_ID" } = {}
) => {
  if (value === undefined) return undefined;
  if (value === null) return null;

  if (typeof value === "object") {
    if (value instanceof mongoose.Types.ObjectId || isValidObjectId(value)) {
      return String(value);
    }
    throw new LiveClassPolicyError(`Invalid ${fieldName}.`, {
      statusCode: 400,
      code: errorCode,
    });
  }

  const trimmed = String(value).trim();
  if (!trimmed) return null;

  if (!isValidObjectId(trimmed)) {
    throw new LiveClassPolicyError(`Invalid ${fieldName}.`, {
      statusCode: 400,
      code: errorCode,
    });
  }

  return trimmed;
};

export const normalizeUniqueObjectIdList = (
  value,
  { fieldName = "ids", errorCode = "INVALID_OBJECT_ID_LIST" } = {}
) => {
  if (value === undefined) return undefined;
  if (value === null) return [];

  if (!Array.isArray(value)) {
    throw new LiveClassPolicyError(`${fieldName} must be an array.`, {
      statusCode: 400,
      code: errorCode,
    });
  }

  const seen = new Set();
  const normalized = [];

  for (const entry of value) {
    if (entry === null || entry === undefined) {
      throw new LiveClassPolicyError(`Invalid entry in ${fieldName}.`, {
        statusCode: 400,
        code: errorCode,
      });
    }

    const id = normalizeOptionalObjectId(entry, {
      fieldName,
      errorCode,
    });

    if (!id) {
      throw new LiveClassPolicyError(`Invalid entry in ${fieldName}.`, {
        statusCode: 400,
        code: errorCode,
      });
    }

    if (!seen.has(id)) {
      seen.add(id);
      normalized.push(id);
    }
  }

  return normalized;
};

export const normalizeCourseSelection = ({
  payload = {},
  existing = null,
} = {}) => {
  const hasCourseIds = payload.courseIds !== undefined;
  const hasCourseId = payload.course_id !== undefined;

  if (!hasCourseIds && !hasCourseId) {
    if (existing) {
      const existingCourseId = existing.course_id
        ? String(existing.course_id)
        : null;
      const existingCourseIds = Array.isArray(existing.courseIds)
        ? existing.courseIds.filter(Boolean).map((id) => String(id))
        : [];
      const effectiveCourseIds =
        existingCourseIds.length > 0
          ? Array.from(new Set(existingCourseIds))
          : existingCourseId
            ? [existingCourseId]
            : [];

      return {
        course_id: existingCourseId,
        courseIds: existingCourseIds,
        effectiveCourseIds,
        modified: false,
      };
    }

    return {
      course_id: null,
      courseIds: [],
      effectiveCourseIds: [],
      modified: false,
    };
  }

  const normalizedCourseId = hasCourseId
    ? normalizeOptionalObjectId(payload.course_id, {
        fieldName: "course_id",
        errorCode: "INVALID_COURSE_ID",
      })
    : undefined;

  const normalizedCourseIds = hasCourseIds
    ? normalizeUniqueObjectIdList(payload.courseIds, {
        fieldName: "courseIds",
        errorCode: "INVALID_COURSE_ID",
      })
    : undefined;

  if (hasCourseIds) {
    let nextCourseIds = normalizedCourseIds;
    if (
      hasCourseId &&
      normalizedCourseId &&
      nextCourseIds.length > 0 &&
      !nextCourseIds.includes(normalizedCourseId)
    ) {
      nextCourseIds = [normalizedCourseId, ...nextCourseIds];
    }

    const nextCourseId =
      hasCourseId && normalizedCourseId && nextCourseIds.includes(normalizedCourseId)
        ? normalizedCourseId
        : nextCourseIds.length === 1
          ? nextCourseIds[0]
          : null;

    return {
      course_id: nextCourseId,
      courseIds: nextCourseIds,
      effectiveCourseIds: nextCourseIds,
      modified: true,
    };
  }

  // Only legacy course_id was supplied.
  const nextCourseId = normalizedCourseId ?? null;
  const nextCourseIds = nextCourseId ? [nextCourseId] : [];
  return {
    course_id: nextCourseId,
    courseIds: nextCourseIds,
    effectiveCourseIds: nextCourseIds,
    modified: true,
  };
};

export const normalizeAudiencePayload = ({
  payload = {},
  existingAudience = undefined,
} = {}) => {
  const hasAudience = Object.prototype.hasOwnProperty.call(payload, "audience");

  if (!hasAudience) {
    if (!existingAudience) {
      return {
        audience: undefined,
        modified: false,
      };
    }

    return {
      audience: {
        studentMode: existingAudience.studentMode,
        studentIds: Array.isArray(existingAudience.studentIds)
          ? existingAudience.studentIds.filter(Boolean).map((id) => String(id))
          : [],
        facultyMode: existingAudience.facultyMode,
        facultyIds: Array.isArray(existingAudience.facultyIds)
          ? existingAudience.facultyIds.filter(Boolean).map((id) => String(id))
          : [],
      },
      modified: false,
    };
  }

  if (payload.audience === undefined) {
    return {
      audience: existingAudience
        ? {
            studentMode: existingAudience.studentMode,
            studentIds: Array.isArray(existingAudience.studentIds)
              ? existingAudience.studentIds.filter(Boolean).map((id) => String(id))
              : [],
            facultyMode: existingAudience.facultyMode,
            facultyIds: Array.isArray(existingAudience.facultyIds)
              ? existingAudience.facultyIds.filter(Boolean).map((id) => String(id))
              : [],
          }
        : undefined,
      modified: false,
    };
  }

  if (payload.audience === null) {
    return {
      audience: undefined,
      modified: true,
    };
  }

  if (!isPlainObject(payload.audience)) {
    throw new LiveClassPolicyError("audience must be a plain object.", {
      statusCode: 400,
      code: "INVALID_AUDIENCE",
    });
  }

  const input = payload.audience;
  const hasStudentMode = Object.prototype.hasOwnProperty.call(input, "studentMode");
  const hasStudentIds = Object.prototype.hasOwnProperty.call(input, "studentIds");
  const hasFacultyMode = Object.prototype.hasOwnProperty.call(input, "facultyMode");
  const hasFacultyIds = Object.prototype.hasOwnProperty.call(input, "facultyIds");

  let studentMode = existingAudience?.studentMode;
  if (hasStudentMode) {
    if (input.studentMode === null || typeof input.studentMode !== "string") {
      throw new LiveClassPolicyError(
        `Invalid audience.studentMode: ${String(input.studentMode)}.`,
        {
          statusCode: 400,
          code: "INVALID_AUDIENCE_STUDENT_MODE",
        }
      );
    }
    const trimmed = input.studentMode.trim();
    if (!LIVE_CLASS_AUDIENCE_STUDENT_MODES.includes(trimmed)) {
      throw new LiveClassPolicyError(
        `Invalid audience.studentMode: "${trimmed}".`,
        {
          statusCode: 400,
          code: "INVALID_AUDIENCE_STUDENT_MODE",
        }
      );
    }
    studentMode = trimmed;
  }

  let studentIds = Array.isArray(existingAudience?.studentIds)
    ? existingAudience.studentIds.filter(Boolean).map((id) => String(id))
    : [];
  if (hasStudentIds && input.studentIds !== undefined) {
    studentIds = normalizeUniqueObjectIdList(input.studentIds, {
      fieldName: "audience.studentIds",
      errorCode: "INVALID_AUDIENCE_STUDENT_IDS",
    });
  }

  if (studentMode !== "selected") {
    studentIds = [];
  } else if (studentIds.length === 0) {
    throw new LiveClassPolicyError(
      'audience.studentIds must contain at least one student ID when studentMode is "selected".',
      {
        statusCode: 400,
        code: "AUDIENCE_STUDENT_IDS_REQUIRED",
      }
    );
  }

  let facultyMode = existingAudience?.facultyMode;
  if (hasFacultyMode) {
    if (input.facultyMode === null || typeof input.facultyMode !== "string") {
      throw new LiveClassPolicyError(
        `Invalid audience.facultyMode: ${String(input.facultyMode)}.`,
        {
          statusCode: 400,
          code: "INVALID_AUDIENCE_FACULTY_MODE",
        }
      );
    }
    const trimmed = input.facultyMode.trim();
    if (!LIVE_CLASS_AUDIENCE_FACULTY_MODES.includes(trimmed)) {
      throw new LiveClassPolicyError(
        `Invalid audience.facultyMode: "${trimmed}".`,
        {
          statusCode: 400,
          code: "INVALID_AUDIENCE_FACULTY_MODE",
        }
      );
    }
    facultyMode = trimmed;
  }

  let facultyIds = Array.isArray(existingAudience?.facultyIds)
    ? existingAudience.facultyIds.filter(Boolean).map((id) => String(id))
    : [];
  if (hasFacultyIds && input.facultyIds !== undefined) {
    facultyIds = normalizeUniqueObjectIdList(input.facultyIds, {
      fieldName: "audience.facultyIds",
      errorCode: "INVALID_AUDIENCE_FACULTY_IDS",
    });
  }

  if (facultyMode !== "selected") {
    facultyIds = [];
  } else if (facultyIds.length === 0) {
    throw new LiveClassPolicyError(
      'audience.facultyIds must contain at least one faculty ID when facultyMode is "selected".',
      {
        statusCode: 400,
        code: "AUDIENCE_FACULTY_IDS_REQUIRED",
      }
    );
  }

  const normalizedAudience = {
    studentIds,
    facultyIds,
  };
  if (studentMode !== undefined) {
    normalizedAudience.studentMode = studentMode;
  }
  if (facultyMode !== undefined) {
    normalizedAudience.facultyMode = facultyMode;
  }

  return {
    audience: normalizedAudience,
    modified: true,
  };
};

export const requireTrustedInstituteId = (req) => {
  const instituteId = req?.institute?.instituteId;

  if (!isValidObjectId(instituteId)) {
    throw new LiveClassPolicyError(
      "Trusted institute context is missing or invalid.",
      {
        statusCode: 403,
        code: "INSTITUTE_CONTEXT_REQUIRED",
      }
    );
  }

  return instituteId;
};

export const LIVE_CLASS_START_EARLY_MINUTES = (() => {
  const parsed = Number(process.env.LIVE_CLASS_START_EARLY_MINUTES ?? 15);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 15;
})();

export const LIVE_CLASS_START_LATE_GRACE_MINUTES = (() => {
  const parsed = Number(process.env.LIVE_CLASS_START_LATE_GRACE_MINUTES ?? 0);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
})();

export const getLiveClassStartWindow = ({
  scheduledStartAt,
  scheduledEndAt,
}) => {
  const startMs = new Date(scheduledStartAt).getTime();
  const endMs = new Date(scheduledEndAt).getTime();

  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    throw new LiveClassPolicyError("Live class schedule window is invalid.", {
      statusCode: 400,
      code: "INVALID_SCHEDULE_RANGE",
    });
  }

  const earliestStartAt = new Date(
    startMs - LIVE_CLASS_START_EARLY_MINUTES * 60 * 1000
  );
  const latestStartAt = new Date(
    endMs + LIVE_CLASS_START_LATE_GRACE_MINUTES * 60 * 1000
  );

  return { earliestStartAt, latestStartAt };
};

export const assertWithinLiveClassStartWindow = ({
  scheduledStartAt,
  scheduledEndAt,
  now = new Date(),
}) => {
  const nowDate = now instanceof Date ? now : new Date(now);
  const nowMs = nowDate.getTime();
  const { earliestStartAt, latestStartAt } = getLiveClassStartWindow({
    scheduledStartAt,
    scheduledEndAt,
  });

  if (nowMs < earliestStartAt.getTime()) {
    throw new LiveClassPolicyError(
      `This live class cannot be started yet. You can start it up to ${LIVE_CLASS_START_EARLY_MINUTES} minutes before the scheduled start time (${earliestStartAt.toISOString()}).`,
      {
        statusCode: 400,
        code: "LIVE_CLASS_START_TOO_EARLY",
      }
    );
  }

  if (nowMs > latestStartAt.getTime()) {
    throw new LiveClassPolicyError(
      "The scheduled time window for this live class has already ended.",
      {
        statusCode: 400,
        code: "LIVE_CLASS_START_WINDOW_EXPIRED",
      }
    );
  }

  return { earliestStartAt, latestStartAt };
};

export const parseUtcScheduleRange = ({
  scheduledStartAt,
  scheduledEndAt,
}) => {
  const start = new Date(scheduledStartAt);
  const end = new Date(scheduledEndAt);

  if (!scheduledStartAt || Number.isNaN(start.getTime())) {
    throw new LiveClassPolicyError(
      "scheduledStartAt must be a valid UTC date/time.",
      {
        statusCode: 400,
        code: "INVALID_SCHEDULED_START",
      }
    );
  }

  if (!scheduledEndAt || Number.isNaN(end.getTime())) {
    throw new LiveClassPolicyError(
      "scheduledEndAt must be a valid UTC date/time.",
      {
        statusCode: 400,
        code: "INVALID_SCHEDULED_END",
      }
    );
  }

  if (end.getTime() <= start.getTime()) {
    throw new LiveClassPolicyError(
      "scheduledEndAt must be later than scheduledStartAt.",
      {
        statusCode: 400,
        code: "INVALID_SCHEDULE_RANGE",
      }
    );
  }

  return {
    scheduledStartAt: start,
    scheduledEndAt: end,
  };
};

export const assertValidLiveClassStatusTransition = (fromStatus, toStatus) => {
  if (!canTransitionLiveClassStatus(fromStatus, toStatus)) {
    throw new LiveClassPolicyError(
      `Invalid live class status transition from "${fromStatus}" to "${toStatus}".`,
      {
        statusCode: 400,
        code: "INVALID_STATUS_TRANSITION",
      }
    );
  }
};

export const validateLiveClassReferences = async (
  {
    instituteId,
    course_id = null,
    courseIds = [],
    subject_id = null,
    batch_id = null,
    facultyId = null,
    conductorIds = [],
    audience = undefined,
  },
  models = {}
) => {
  const CourseModel = models.Course || Course;
  const SubjectModel = models.Subject || Subject;
  const BatchModel = models.Batch || Batch;
  const UserModel = models.User || User;
  const RoleModel = models.Role || Role;
  const StudentModel = models.Student || Student;
  const StudentAdmissionModel = models.StudentAdmission || StudentAdmission;

  if (!isValidObjectId(instituteId)) {
    throw new LiveClassPolicyError("Valid instituteId is required.", {
      statusCode: 403,
      code: "INSTITUTE_CONTEXT_REQUIRED",
    });
  }

  const normalizedCourseId = normalizeOptionalObjectId(course_id, {
    fieldName: "course_id",
    errorCode: "INVALID_COURSE_ID",
  });
  const normalizedCourseIds =
    normalizeUniqueObjectIdList(courseIds, {
      fieldName: "courseIds",
      errorCode: "INVALID_COURSE_ID",
    }) || [];

  const effectiveCourseIds =
    normalizedCourseIds.length > 0
      ? normalizedCourseIds
      : normalizedCourseId
        ? [normalizedCourseId]
        : [];

  if (
    normalizedCourseId &&
    normalizedCourseIds.length > 0 &&
    !effectiveCourseIds.includes(normalizedCourseId)
  ) {
    effectiveCourseIds.unshift(normalizedCourseId);
  }

  const normalizedBatchId = normalizeOptionalObjectId(batch_id, {
    fieldName: "batch_id",
    errorCode: "INVALID_BATCH_ID",
  });

  if (Array.isArray(subject_id)) {
    throw new LiveClassPolicyError("Only a single subject_id is supported.", {
      statusCode: 400,
      code: "INVALID_SUBJECT_ID",
    });
  }

  const normalizedSubjectId = normalizeOptionalObjectId(subject_id, {
    fieldName: "subject_id",
    errorCode: "INVALID_SUBJECT_ID",
  });

  const normalizedFacultyId = normalizeOptionalObjectId(facultyId, {
    fieldName: "facultyId",
    errorCode: "INVALID_FACULTY_ID",
  });
  const normalizedConductorIds =
    normalizeUniqueObjectIdList(conductorIds, {
      fieldName: "conductorIds",
      errorCode: "INVALID_FACULTY_ID",
    }) || [];

  const effectiveConductorIds = Array.from(
    new Set(
      [normalizedFacultyId, ...normalizedConductorIds].filter(Boolean)
    )
  );

  if (effectiveConductorIds.length === 0) {
    throw new LiveClassPolicyError("A valid facultyId is required.", {
      statusCode: 400,
      code: "INVALID_FACULTY_ID",
    });
  }

  let validatedAudienceStudentIds = [];
  let validatedAudienceFacultyIds = [];

  if (audience !== undefined && audience !== null) {
    if (!isPlainObject(audience)) {
      throw new LiveClassPolicyError("audience must be a plain object.", {
        statusCode: 400,
        code: "INVALID_AUDIENCE",
      });
    }

    if (audience.studentMode !== undefined) {
      if (
        typeof audience.studentMode !== "string" ||
        !LIVE_CLASS_AUDIENCE_STUDENT_MODES.includes(audience.studentMode)
      ) {
        throw new LiveClassPolicyError(
          `Invalid audience.studentMode: "${String(audience.studentMode)}".`,
          {
            statusCode: 400,
            code: "INVALID_AUDIENCE_STUDENT_MODE",
          }
        );
      }
    }

    if (audience.facultyMode !== undefined) {
      if (
        typeof audience.facultyMode !== "string" ||
        !LIVE_CLASS_AUDIENCE_FACULTY_MODES.includes(audience.facultyMode)
      ) {
        throw new LiveClassPolicyError(
          `Invalid audience.facultyMode: "${String(audience.facultyMode)}".`,
          {
            statusCode: 400,
            code: "INVALID_AUDIENCE_FACULTY_MODE",
          }
        );
      }
    }

    if (audience.studentMode === "academic") {
      if (effectiveCourseIds.length === 0 && !normalizedBatchId) {
        throw new LiveClassPolicyError(
          'Academic student audience ("academic") requires at least one selected course or batch.',
          {
            statusCode: 400,
            code: "INVALID_AUDIENCE_ACADEMIC_SCOPE",
          }
        );
      }
    }

    if (audience.studentMode === "selected") {
      validatedAudienceStudentIds =
        normalizeUniqueObjectIdList(audience.studentIds, {
          fieldName: "audience.studentIds",
          errorCode: "INVALID_AUDIENCE_STUDENT_IDS",
        }) || [];

      if (validatedAudienceStudentIds.length === 0) {
        throw new LiveClassPolicyError(
          'audience.studentIds must contain at least one student ID when studentMode is "selected".',
          {
            statusCode: 400,
            code: "AUDIENCE_STUDENT_IDS_REQUIRED",
          }
        );
      }
    }

    if (audience.facultyMode === "selected") {
      validatedAudienceFacultyIds =
        normalizeUniqueObjectIdList(audience.facultyIds, {
          fieldName: "audience.facultyIds",
          errorCode: "INVALID_AUDIENCE_FACULTY_IDS",
        }) || [];

      if (validatedAudienceFacultyIds.length === 0) {
        throw new LiveClassPolicyError(
          'audience.facultyIds must contain at least one faculty ID when facultyMode is "selected".',
          {
            statusCode: 400,
            code: "AUDIENCE_FACULTY_IDS_REQUIRED",
          }
        );
      }
    }
  }

  const allUserIds = Array.from(
    new Set([...effectiveConductorIds, ...validatedAudienceFacultyIds])
  );

  const [courses, batch, users, subject, audienceStudents, studentAdmissions] =
    await Promise.all([
      effectiveCourseIds.length > 0
        ? CourseModel.find({
            _id: { $in: effectiveCourseIds },
            instituteId,
          })
            .select("_id courseTitle subjects status")
            .lean()
        : Promise.resolve([]),
      normalizedBatchId
        ? BatchModel.findOne({ _id: normalizedBatchId, instituteId })
            .select("_id course_id batch_name status")
            .lean()
        : Promise.resolve(null),
      UserModel.find({ _id: { $in: allUserIds }, instituteId })
        .select("_id name email role status assignedRole")
        .lean(),
      normalizedSubjectId
        ? SubjectModel.findOne({ _id: normalizedSubjectId, instituteId })
            .select("_id subjectName subjectCode status")
            .lean()
        : Promise.resolve(null),
      validatedAudienceStudentIds.length > 0
        ? StudentModel.find({
            _id: { $in: validatedAudienceStudentIds },
            instituteId,
          })
            .select("_id status")
            .lean()
        : Promise.resolve([]),
      validatedAudienceStudentIds.length > 0
        ? StudentAdmissionModel.find({
            instituteId,
            student_id: { $in: validatedAudienceStudentIds },
            status: "Active",
          })
            .select("_id student_id course_id batch_id status")
            .lean()
        : Promise.resolve([]),
    ]);

  const courseById = new Map(courses.map((item) => [String(item._id), item]));
  const orderedCourses = [];
  for (const id of effectiveCourseIds) {
    const found = courseById.get(id);
    if (!found) {
      throw new LiveClassPolicyError("Course not found for this institute.", {
        statusCode: 404,
        code: "COURSE_NOT_FOUND",
      });
    }
    if (found.status === "Archived") {
      throw new LiveClassPolicyError(
        "Archived courses cannot be assigned to live classes.",
        {
          statusCode: 400,
          code: "INACTIVE_COURSE",
        }
      );
    }
    orderedCourses.push(found);
  }

  if (normalizedBatchId) {
    if (!batch) {
      throw new LiveClassPolicyError("Batch not found for this institute.", {
        statusCode: 404,
        code: "BATCH_NOT_FOUND",
      });
    }

    if (batch.status === "Closed") {
      throw new LiveClassPolicyError(
        "Closed batches cannot be assigned to live classes.",
        {
          statusCode: 400,
          code: "INACTIVE_BATCH",
        }
      );
    }

    if (
      effectiveCourseIds.length > 0 &&
      !effectiveCourseIds.includes(String(batch.course_id))
    ) {
      throw new LiveClassPolicyError(
        effectiveCourseIds.length === 1
          ? "Selected batch does not belong to the selected course."
          : "Selected batch does not belong to any of the selected courses.",
        {
          statusCode: 400,
          code: "BATCH_COURSE_MISMATCH",
        }
      );
    }
  }

  if (normalizedSubjectId) {
    if (!subject) {
      throw new LiveClassPolicyError("Subject not found for this institute.", {
        statusCode: 404,
        code: "SUBJECT_NOT_FOUND",
      });
    }

    if (subject.status !== "Active") {
      throw new LiveClassPolicyError("Selected subject is inactive.", {
        statusCode: 400,
        code: "INACTIVE_SUBJECT",
      });
    }

    if (orderedCourses.length > 0) {
      const belongsToAnySelectedCourse = orderedCourses.some((courseItem) =>
        (courseItem.subjects || []).some(
          (id) => String(id) === String(subject._id)
        )
      );

      if (!belongsToAnySelectedCourse) {
        throw new LiveClassPolicyError(
          orderedCourses.length === 1
            ? "Selected subject does not belong to the selected course."
            : "Selected subject does not belong to any of the selected courses.",
          {
            statusCode: 400,
            code: "SUBJECT_COURSE_MISMATCH",
          }
        );
      }
    }
  }

  const assignedRoleIds = Array.from(
    new Set(
      users
        .filter((u) => u.role === "staff" && u.assignedRole)
        .map((u) => String(u.assignedRole))
    )
  );
  const assignedRoles =
    assignedRoleIds.length > 0
      ? await RoleModel.find({ _id: { $in: assignedRoleIds }, instituteId })
          .select("_id isActive roleType")
          .lean()
      : [];
  const roleById = new Map(assignedRoles.map((r) => [String(r._id), r]));

  const userById = new Map(users.map((item) => [String(item._id), item]));
  const conductors = [];
  for (const conductorId of effectiveConductorIds) {
    const conductor = userById.get(conductorId);
    if (!conductor) {
      throw new LiveClassPolicyError(
        "Assigned faculty user was not found for this institute.",
        {
          statusCode: 404,
          code: "FACULTY_NOT_FOUND",
        }
      );
    }

    if (conductor.status !== "active") {
      throw new LiveClassPolicyError(
        "Assigned faculty user account is not active.",
        {
          statusCode: 400,
          code: "INACTIVE_FACULTY",
        }
      );
    }

    if (!["admin", "staff"].includes(conductor.role)) {
      throw new LiveClassPolicyError(
        "Assigned faculty user must have an admin or staff role.",
        {
          statusCode: 400,
          code: "INVALID_FACULTY_ROLE",
        }
      );
    }

    if (conductor.role === "staff" && conductor.assignedRole) {
      const assignedRoleDoc = roleById.get(String(conductor.assignedRole));
      if (!assignedRoleDoc || assignedRoleDoc.isActive !== true) {
        throw new LiveClassPolicyError(
          "Assigned faculty user's staff role is missing or inactive.",
          {
            statusCode: 400,
            code: "INACTIVE_FACULTY_ROLE",
          }
        );
      }
    }

    conductors.push(conductor);
  }

  const admissionsByStudentId = new Map();
  for (const admission of studentAdmissions) {
    const key = String(admission.student_id);
    if (!admissionsByStudentId.has(key)) {
      admissionsByStudentId.set(key, []);
    }
    admissionsByStudentId.get(key).push(admission);
  }

  const studentById = new Map(
    audienceStudents.map((item) => [String(item._id), item])
  );
  const validatedStudents = [];
  for (const studentId of validatedAudienceStudentIds) {
    const studentDoc = studentById.get(studentId);
    if (!studentDoc) {
      throw new LiveClassPolicyError(
        "One or more selected students were not found for this institute.",
        {
          statusCode: 404,
          code: "STUDENT_NOT_FOUND",
        }
      );
    }

    if (studentDoc.status !== "active") {
      throw new LiveClassPolicyError(
        "One or more selected students are inactive.",
        {
          statusCode: 400,
          code: "INACTIVE_STUDENT",
        }
      );
    }

    const activeAdmissions = admissionsByStudentId.get(studentId) || [];
    if (activeAdmissions.length === 0) {
      throw new LiveClassPolicyError(
        "One or more selected students do not have an active admission in this institute.",
        {
          statusCode: 400,
          code: "STUDENT_ACTIVE_ADMISSION_REQUIRED",
        }
      );
    }

    if (normalizedBatchId) {
      const hasMatchingBatchAdmission = activeAdmissions.some((admission) => {
        if (String(admission.batch_id) !== normalizedBatchId) {
          return false;
        }
        if (effectiveCourseIds.length > 0) {
          return effectiveCourseIds.includes(String(admission.course_id));
        }
        return true;
      });

      if (!hasMatchingBatchAdmission) {
        throw new LiveClassPolicyError(
          "One or more selected students do not have an active admission in the selected batch.",
          {
            statusCode: 400,
            code: "STUDENT_ACADEMIC_INELIGIBLE",
          }
        );
      }
    } else if (effectiveCourseIds.length > 0) {
      const hasMatchingCourseAdmission = activeAdmissions.some((admission) =>
        effectiveCourseIds.includes(String(admission.course_id))
      );

      if (!hasMatchingCourseAdmission) {
        throw new LiveClassPolicyError(
          "One or more selected students do not have an active admission in the selected course(s).",
          {
            statusCode: 400,
            code: "STUDENT_ACADEMIC_INELIGIBLE",
          }
        );
      }
    }

    validatedStudents.push(studentDoc);
  }

  const validatedAudienceFaculty = [];
  for (const audFacultyId of validatedAudienceFacultyIds) {
    const audUser = userById.get(audFacultyId);
    if (!audUser) {
      throw new LiveClassPolicyError(
        "One or more selected faculty audience users were not found for this institute.",
        {
          statusCode: 404,
          code: "AUDIENCE_FACULTY_NOT_FOUND",
        }
      );
    }

    if (audUser.status !== "active") {
      throw new LiveClassPolicyError(
        "One or more selected faculty audience accounts are not active.",
        {
          statusCode: 400,
          code: "INACTIVE_AUDIENCE_FACULTY",
        }
      );
    }

    if (!["admin", "staff"].includes(audUser.role)) {
      throw new LiveClassPolicyError(
        "Selected faculty audience users must have an admin or staff role.",
        {
          statusCode: 400,
          code: "INVALID_AUDIENCE_FACULTY_ROLE",
        }
      );
    }

    if (audUser.role === "staff" && audUser.assignedRole) {
      const assignedRoleDoc = roleById.get(String(audUser.assignedRole));
      if (!assignedRoleDoc || assignedRoleDoc.isActive !== true) {
        throw new LiveClassPolicyError(
          "Selected faculty audience user's staff role is missing or inactive.",
          {
            statusCode: 400,
            code: "INACTIVE_AUDIENCE_FACULTY_ROLE",
          }
        );
      }
    }

    validatedAudienceFaculty.push(audUser);
  }

  const primaryCourse =
    (normalizedCourseId && courseById.get(normalizedCourseId)) ||
    orderedCourses[0] ||
    null;
  const primaryFaculty =
    (normalizedFacultyId && userById.get(normalizedFacultyId)) ||
    conductors[0] ||
    null;

  return {
    course: primaryCourse,
    courses: orderedCourses,
    subject,
    batch,
    faculty: primaryFaculty,
    conductors,
    audienceStudents: validatedStudents,
    audienceFaculty: validatedAudienceFaculty,
  };
};

export const resolveGoogleMeetCohostTargets = async (
  { instituteId, facultyId = null, conductorIds = [], conductors = null },
  models = {}
) => {
  const UserModel = models.User || User;
  const RoleModel = models.Role || Role;

  if (!isValidObjectId(instituteId)) {
    throw new LiveClassPolicyError("Valid instituteId is required.", {
      statusCode: 403,
      code: "INSTITUTE_CONTEXT_REQUIRED",
    });
  }

  let orderedUsers = Array.isArray(conductors) ? conductors : null;

  if (!orderedUsers) {
    const normalizedFacultyId = normalizeOptionalObjectId(facultyId, {
      fieldName: "facultyId",
      errorCode: "INVALID_FACULTY_ID",
    });
    const normalizedConductorIds =
      normalizeUniqueObjectIdList(conductorIds, {
        fieldName: "conductorIds",
        errorCode: "INVALID_FACULTY_ID",
      }) || [];

    const effectiveConductorIds = Array.from(
      new Set([normalizedFacultyId, ...normalizedConductorIds].filter(Boolean))
    );

    if (effectiveConductorIds.length === 0) {
      throw new LiveClassPolicyError("At least one valid conductor is required.", {
        statusCode: 400,
        code: "INVALID_FACULTY_ID",
      });
    }

    const users = await UserModel.find({
      _id: { $in: effectiveConductorIds },
      instituteId,
    })
      .select("_id name email role status assignedRole")
      .lean();

    const assignedRoleIds = Array.from(
      new Set(
        users
          .filter((u) => u.role === "staff" && u.assignedRole)
          .map((u) => String(u.assignedRole))
      )
    );
    const assignedRoles =
      assignedRoleIds.length > 0
        ? await RoleModel.find({ _id: { $in: assignedRoleIds }, instituteId })
            .select("_id isActive")
            .lean()
        : [];
    const roleById = new Map(assignedRoles.map((r) => [String(r._id), r]));
    const userById = new Map(users.map((u) => [String(u._id), u]));

    orderedUsers = [];
    for (const conductorId of effectiveConductorIds) {
      const conductor = userById.get(conductorId);
      if (!conductor) {
        throw new LiveClassPolicyError(
          "Assigned faculty user was not found for this institute.",
          {
            statusCode: 404,
            code: "FACULTY_NOT_FOUND",
          }
        );
      }

      if (conductor.status !== "active") {
        throw new LiveClassPolicyError(
          "Assigned faculty user account is not active.",
          {
            statusCode: 400,
            code: "INACTIVE_FACULTY",
          }
        );
      }

      if (!["admin", "staff"].includes(conductor.role)) {
        throw new LiveClassPolicyError(
          "Assigned faculty user must have an admin or staff role.",
          {
            statusCode: 400,
            code: "INVALID_FACULTY_ROLE",
          }
        );
      }

      if (conductor.role === "staff" && conductor.assignedRole) {
        const assignedRoleDoc = roleById.get(String(conductor.assignedRole));
        if (!assignedRoleDoc || assignedRoleDoc.isActive !== true) {
          throw new LiveClassPolicyError(
            "Assigned faculty user's staff role is missing or inactive.",
            {
              statusCode: 400,
              code: "INACTIVE_FACULTY_ROLE",
            }
          );
        }
      }

      orderedUsers.push(conductor);
    }
  }

  const seenEmails = new Set();
  const targets = [];

  for (const conductor of orderedUsers) {
    let normalizedEmail = "";
    try {
      normalizedEmail = normalizeMeetMemberEmail(conductor.email);
    } catch (error) {
      if (error instanceof GoogleMeetClientError) {
        throw new LiveClassPolicyError(
          `Selected conductor "${conductor.name || conductor._id}" does not have a valid Google account email address.`,
          {
            statusCode: 400,
            code: "INVALID_CONDUCTOR_EMAIL",
          }
        );
      }
      throw error;
    }

    if (seenEmails.has(normalizedEmail)) {
      continue;
    }
    seenEmails.add(normalizedEmail);

    targets.push({
      userId: conductor._id,
      email: normalizedEmail,
    });
  }

  return targets;
};

export const isUserAssignedConductor = ({ user, liveClass }) => {
  if (!user?._id || !liveClass) return false;
  const userIdStr = String(user._id);

  const primaryFacultyId = liveClass.facultyId?._id || liveClass.facultyId;
  if (primaryFacultyId && String(primaryFacultyId) === userIdStr) {
    return true;
  }

  if (Array.isArray(liveClass.conductorIds)) {
    return liveClass.conductorIds.some(
      (conductor) => String(conductor?._id || conductor) === userIdStr
    );
  }

  return false;
};

export const isUserInFacultyAudience = ({ user, liveClass }) => {
  if (!user?._id || !liveClass?.audience) return false;

  const { facultyMode, facultyIds } = liveClass.audience;
  if (facultyMode === "all") {
    return true;
  }

  if (facultyMode === "selected" && Array.isArray(facultyIds)) {
    const userIdStr = String(user._id);
    return facultyIds.some(
      (faculty) => String(faculty?._id || faculty) === userIdStr
    );
  }

  return false;
};

export const canUserAccessLiveClass = ({
  user,
  liveClass,
  requiredPermission,
}) => {
  if (!user || !liveClass) {
    return {
      allowed: false,
      reason: "User and live class context are required.",
    };
  }

  if (String(user.instituteId) !== String(liveClass.instituteId)) {
    return {
      allowed: false,
      reason: "Cross-institute access is forbidden.",
    };
  }

  if (user.status && user.status !== "active") {
    return {
      allowed: false,
      reason: "Your account is not active.",
    };
  }

  if (user.role === "admin") {
    return { allowed: true, scope: "institute" };
  }

  if (user.role !== "staff") {
    return {
      allowed: false,
      reason: "Staff or admin role is required.",
    };
  }

  const assignedRole = user.assignedRole;
  if (
    !assignedRole ||
    assignedRole.isActive !== true ||
    !Array.isArray(assignedRole.permissions)
  ) {
    return {
      allowed: false,
      reason: "Your assigned staff role is missing or inactive.",
    };
  }

  const requiredList = Array.isArray(requiredPermission)
    ? requiredPermission.filter(Boolean)
    : requiredPermission
      ? [requiredPermission]
      : [];

  if (
    requiredList.length > 0 &&
    !requiredList.some((perm) => hasPermission(assignedRole.permissions, perm))
  ) {
    return {
      allowed: false,
      reason: "Missing required Live Classes permission.",
    };
  }

  const hasManageScope = hasPermission(
    assignedRole.permissions,
    PERMISSIONS.LIVE_CLASSES_MANAGE
  );

  if (hasManageScope) {
    return { allowed: true, scope: "institute" };
  }

  if (isUserAssignedConductor({ user, liveClass })) {
    return { allowed: true, scope: "assigned_faculty" };
  }

  if (
    requiredList.includes(PERMISSIONS.LIVE_CLASSES_JOIN) &&
    hasPermission(assignedRole.permissions, PERMISSIONS.LIVE_CLASSES_JOIN) &&
    isUserInFacultyAudience({ user, liveClass })
  ) {
    return { allowed: true, scope: "faculty_audience" };
  }

  return {
    allowed: false,
    reason: "Staff members can only access live classes assigned to them.",
  };
};

export const canUserConductLiveClass = ({ user, liveClass }) =>
  canUserAccessLiveClass({
    user,
    liveClass,
    requiredPermission: [
      PERMISSIONS.LIVE_CLASSES_CONDUCT,
      PERMISSIONS.LIVE_CLASSES_MANAGE,
    ],
  });

export const canUserJoinLiveClass = ({ user, liveClass }) => {
  if (!user || !liveClass) {
    return {
      allowed: false,
      reason: "User and live class context are required.",
    };
  }

  if (String(user.instituteId) !== String(liveClass.instituteId)) {
    return {
      allowed: false,
      reason: "Cross-institute access is forbidden.",
    };
  }

  if (user.status && user.status !== "active") {
    return {
      allowed: false,
      reason: "Your account is not active.",
    };
  }

  if (user.role === "admin") {
    return { allowed: true, scope: "institute", joinRole: "faculty" };
  }

  if (user.role !== "staff") {
    return {
      allowed: false,
      reason: "Staff or admin role is required.",
    };
  }

  const assignedRole = user.assignedRole;
  if (
    !assignedRole ||
    assignedRole.isActive !== true ||
    !Array.isArray(assignedRole.permissions)
  ) {
    return {
      allowed: false,
      reason: "Your assigned staff role is missing or inactive.",
    };
  }

  if (hasPermission(assignedRole.permissions, PERMISSIONS.LIVE_CLASSES_MANAGE)) {
    return { allowed: true, scope: "institute", joinRole: "faculty" };
  }

  if (
    hasPermission(assignedRole.permissions, PERMISSIONS.LIVE_CLASSES_CONDUCT) &&
    isUserAssignedConductor({ user, liveClass })
  ) {
    return { allowed: true, scope: "assigned_faculty", joinRole: "faculty" };
  }

  if (hasPermission(assignedRole.permissions, PERMISSIONS.LIVE_CLASSES_JOIN)) {
    if (!liveClass.audience) {
      return {
        allowed: false,
        reason:
          "This live class does not include faculty audience join permissions.",
      };
    }

    if (isUserInFacultyAudience({ user, liveClass })) {
      return {
        allowed: true,
        scope: "faculty_audience",
        joinRole: "faculty_attendee",
      };
    }

    return {
      allowed: false,
      reason: "You are not included in the faculty audience for this live class.",
    };
  }

  return {
    allowed: false,
    reason: "Missing required Live Classes conduct or join permission.",
  };
};

const loadValidatedStudentRecord = async (
  { instituteId, user },
  models = { Student }
) => {
  if (!isValidObjectId(instituteId)) {
    throw new LiveClassPolicyError("Valid instituteId is required.", {
      statusCode: 403,
      code: "INSTITUTE_CONTEXT_REQUIRED",
    });
  }

  if (!user || user.role !== "student") {
    throw new LiveClassPolicyError("Student role is required.", {
      statusCode: 403,
      code: "STUDENT_ROLE_REQUIRED",
    });
  }

  if (String(user.instituteId) !== String(instituteId)) {
    throw new LiveClassPolicyError("Cross-institute access is forbidden.", {
      statusCode: 403,
      code: "INSTITUTE_SESSION_MISMATCH",
    });
  }

  if (user.status && user.status !== "active") {
    throw new LiveClassPolicyError("Your student login account is suspended.", {
      statusCode: 403,
      code: "STUDENT_ACCOUNT_SUSPENDED",
    });
  }

  if (!isValidObjectId(user.studentRecord)) {
    throw new LiveClassPolicyError(
      "Student login account is not linked to a student record.",
      {
        statusCode: 409,
        code: "STUDENT_RECORD_NOT_LINKED",
      }
    );
  }

  const student = await models.Student.findOne({
    _id: user.studentRecord,
    instituteId,
  })
    .select("_id status")
    .lean();

  if (!student) {
    throw new LiveClassPolicyError("Student record not found for this institute.", {
      statusCode: 404,
      code: "STUDENT_NOT_FOUND",
    });
  }

  if (student.status !== "active") {
    throw new LiveClassPolicyError("Student record is inactive.", {
      statusCode: 403,
      code: "INACTIVE_STUDENT",
    });
  }

  return student;
};

export const resolveActiveStudentAdmissionPairs = async (
  { instituteId, user },
  models = { Student, StudentAdmission }
) => {
  const student = await loadValidatedStudentRecord({ instituteId, user }, models);

  const admissions = await models.StudentAdmission.find({
    instituteId,
    student_id: student._id,
    status: "Active",
  })
    .select("_id student_id course_id batch_id status")
    .lean();

  if (!admissions || admissions.length === 0) {
    throw new LiveClassPolicyError(
      "An active course and batch admission is required to access Live Classes.",
      {
        statusCode: 403,
        code: "ACTIVE_ADMISSION_REQUIRED",
      }
    );
  }

  return { student, admissions };
};

export const buildStudentAudienceFilter = ({ studentId, admissions = [] }) => {
  const admissionPairs = admissions.filter(
    (adm) => adm?.course_id && adm?.batch_id
  );
  const admCourseIds = Array.from(
    new Set(admissions.map((adm) => adm?.course_id).filter(Boolean))
  );
  const admBatchIds = Array.from(
    new Set(admissions.map((adm) => adm?.batch_id).filter(Boolean))
  );

  const audienceBranches = [
    { "audience.studentMode": "all" },
    {
      "audience.studentMode": "selected",
      "audience.studentIds": studentId,
    },
  ];

  if (admissionPairs.length > 0) {
    audienceBranches.push(
      // Legacy records without an audience object
      {
        $and: [
          { $or: [{ audience: { $exists: false } }, { audience: null }] },
          {
            $or: admissionPairs.map((adm) => ({
              course_id: adm.course_id,
              batch_id: adm.batch_id,
            })),
          },
        ],
      },
      // Academic audience with both courses and batch specified
      {
        "audience.studentMode": "academic",
        batch_id: { $ne: null },
        $or: admissionPairs.map((adm) => ({
          batch_id: adm.batch_id,
          $or: [{ courseIds: adm.course_id }, { course_id: adm.course_id }],
        })),
      }
    );
  }

  if (admCourseIds.length > 0) {
    // Academic audience with courses only (no batch restriction)
    audienceBranches.push({
      "audience.studentMode": "academic",
      $and: [
        { $or: [{ batch_id: null }, { batch_id: { $exists: false } }] },
        {
          $or: [
            { courseIds: { $in: admCourseIds } },
            { course_id: { $in: admCourseIds } },
          ],
        },
      ],
    });
  }

  if (admBatchIds.length > 0) {
    // Academic audience with batch only (no courseIds/course_id restriction)
    audienceBranches.push({
      "audience.studentMode": "academic",
      $and: [
        {
          $or: [
            { courseIds: { $size: 0 } },
            { courseIds: { $exists: false } },
          ],
        },
        { $or: [{ course_id: null }, { course_id: { $exists: false } }] },
        { batch_id: { $in: admBatchIds } },
      ],
    });
  }

  return { $or: audienceBranches };
};

export const evaluateStudentLiveClassEligibility = ({
  instituteId,
  student,
  admissions = [],
  liveClass,
}) => {
  if (!liveClass) {
    return {
      eligible: false,
      code: "LIVE_CLASS_NOT_FOUND",
      reason: "Live class not found for this institute.",
    };
  }

  if (!Array.isArray(admissions) || admissions.length === 0) {
    const needsBatch =
      !liveClass.audience ||
      (liveClass.audience?.studentMode === "academic" &&
        Boolean(liveClass.batch_id));
    return {
      eligible: false,
      code: needsBatch
        ? "ACTIVE_BATCH_ADMISSION_REQUIRED"
        : "ACTIVE_ADMISSION_REQUIRED",
      reason: needsBatch
        ? "Student does not have an active admission in the assigned batch."
        : "An active course and batch admission is required to access Live Classes.",
    };
  }

  // Legacy record without an audience object
  if (!liveClass.audience) {
    const matched = admissions.find(
      (adm) =>
        Boolean(liveClass.course_id) &&
        Boolean(liveClass.batch_id) &&
        String(adm.course_id) === String(liveClass.course_id) &&
        String(adm.batch_id) === String(liveClass.batch_id)
    );

    if (!matched) {
      return {
        eligible: false,
        code: "ACTIVE_BATCH_ADMISSION_REQUIRED",
        reason: "Student does not have an active admission in the assigned batch.",
      };
    }

    return { eligible: true, matchingAdmission: matched };
  }

  const studentMode = liveClass.audience.studentMode;

  if (studentMode === "all") {
    return { eligible: true, matchingAdmission: admissions[0] };
  }

  if (studentMode === "selected") {
    const selectedStudentIds = Array.isArray(liveClass.audience.studentIds)
      ? liveClass.audience.studentIds.map((id) => String(id))
      : [];
    if (selectedStudentIds.includes(String(student?._id))) {
      return { eligible: true, matchingAdmission: admissions[0] };
    }

    return {
      eligible: false,
      code: "STUDENT_AUDIENCE_NOT_ALLOWED",
      reason: "You are not included in the selected audience for this live class.",
    };
  }

  if (studentMode === "academic") {
    const effectiveCourseIds = Array.from(
      new Set(
        [
          ...(Array.isArray(liveClass.courseIds) ? liveClass.courseIds : []),
          liveClass.course_id,
        ]
          .filter(Boolean)
          .map((id) => String(id))
      )
    );
    const batchId = liveClass.batch_id ? String(liveClass.batch_id) : null;

    if (effectiveCourseIds.length === 0 && !batchId) {
      return {
        eligible: false,
        code: "INVALID_AUDIENCE_ACADEMIC_SCOPE",
        reason: "This live class does not have a valid academic scope.",
      };
    }

    let matched = null;
    if (effectiveCourseIds.length > 0 && batchId) {
      matched = admissions.find(
        (adm) =>
          String(adm.batch_id) === batchId &&
          effectiveCourseIds.includes(String(adm.course_id))
      );
    } else if (effectiveCourseIds.length > 0) {
      matched = admissions.find((adm) =>
        effectiveCourseIds.includes(String(adm.course_id))
      );
    } else {
      matched = admissions.find((adm) => String(adm.batch_id) === batchId);
    }

    if (!matched) {
      return {
        eligible: false,
        code: batchId
          ? "ACTIVE_BATCH_ADMISSION_REQUIRED"
          : "ACTIVE_COURSE_ADMISSION_REQUIRED",
        reason: batchId
          ? "Student does not have an active admission in the assigned batch."
          : "Student does not have an active admission in the assigned course.",
      };
    }

    return { eligible: true, matchingAdmission: matched };
  }

  console.warn("[LiveClassPolicy] Invalid or missing student audience mode", {
    instituteId: String(instituteId || ""),
    liveClassId: String(liveClass._id || ""),
    studentMode: studentMode ?? null,
  });

  return {
    eligible: false,
    code: "INVALID_STUDENT_AUDIENCE_MODE",
    reason: "This live class audience configuration is invalid.",
  };
};

export const assertStudentEligibleForLiveClass = async (
  { instituteId, user, liveClassId },
  models = { Student, LiveClass, StudentAdmission }
) => {
  if (!isValidObjectId(liveClassId)) {
    throw new LiveClassPolicyError("A valid liveClassId is required.", {
      statusCode: 400,
      code: "INVALID_LIVE_CLASS_ID",
    });
  }

  const StudentAdmissionModel = models.StudentAdmission || StudentAdmission;

  const [student, liveClass] = await Promise.all([
    loadValidatedStudentRecord({ instituteId, user }, models),
    models.LiveClass.findOne({ _id: liveClassId, instituteId })
      .select(
        "_id course_id courseIds batch_id audience status scheduledStartAt scheduledEndAt"
      )
      .lean(),
  ]);

  if (!liveClass) {
    throw new LiveClassPolicyError("Live class not found for this institute.", {
      statusCode: 404,
      code: "LIVE_CLASS_NOT_FOUND",
    });
  }

  if (liveClass.status === "Draft" || liveClass.status === "Cancelled") {
    throw new LiveClassPolicyError(
      "This live class is not available to students.",
      {
        statusCode: 403,
        code: "LIVE_CLASS_NOT_ACCESSIBLE",
      }
    );
  }

  const admissions = await StudentAdmissionModel.find({
    instituteId,
    student_id: student._id,
    status: "Active",
  })
    .select("_id status course_id batch_id")
    .lean();

  const decision = evaluateStudentLiveClassEligibility({
    instituteId,
    student,
    admissions,
    liveClass,
  });

  if (!decision.eligible) {
    throw new LiveClassPolicyError(decision.reason, {
      statusCode: 403,
      code: decision.code,
    });
  }

  return {
    student,
    liveClass,
    admission: decision.matchingAdmission,
    admissions,
  };
};
