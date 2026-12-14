import mongoose from "mongoose";

import {
  PERMISSIONS,
  hasPermission,
} from "../../constants/permissions.js";
import Batch from "../../models/Batch.js";
import Course from "../../models/Course.js";
import LiveClass, {
  canTransitionLiveClassStatus,
} from "../../models/LiveClass.js";
import Student from "../../models/Student.js";
import StudentAdmission from "../../models/StudentAdmission.js";
import Subject from "../../models/Subject.js";
import User from "../../models/User.js";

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
  { instituteId, course_id, subject_id = null, batch_id, facultyId },
  models = { Course, Subject, Batch, User }
) => {
  if (!isValidObjectId(instituteId)) {
    throw new LiveClassPolicyError("Valid instituteId is required.", {
      statusCode: 403,
      code: "INSTITUTE_CONTEXT_REQUIRED",
    });
  }

  if (!isValidObjectId(course_id)) {
    throw new LiveClassPolicyError("A valid course_id is required.", {
      statusCode: 400,
      code: "INVALID_COURSE_ID",
    });
  }

  if (!isValidObjectId(batch_id)) {
    throw new LiveClassPolicyError("A valid batch_id is required.", {
      statusCode: 400,
      code: "INVALID_BATCH_ID",
    });
  }

  if (!isValidObjectId(facultyId)) {
    throw new LiveClassPolicyError("A valid facultyId is required.", {
      statusCode: 400,
      code: "INVALID_FACULTY_ID",
    });
  }

  if (subject_id !== null && subject_id !== undefined && !isValidObjectId(subject_id)) {
    throw new LiveClassPolicyError("Invalid subject_id.", {
      statusCode: 400,
      code: "INVALID_SUBJECT_ID",
    });
  }

  const [course, batch, faculty, subject] = await Promise.all([
    models.Course.findOne({ _id: course_id, instituteId })
      .select("_id courseTitle subjects status")
      .lean(),
    models.Batch.findOne({ _id: batch_id, instituteId })
      .select("_id course_id batch_name status")
      .lean(),
    models.User.findOne({ _id: facultyId, instituteId })
      .select("_id name role status assignedRole")
      .lean(),
    subject_id
      ? models.Subject.findOne({ _id: subject_id, instituteId })
          .select("_id subjectName subjectCode status")
          .lean()
      : Promise.resolve(null),
  ]);

  if (!course) {
    throw new LiveClassPolicyError("Course not found for this institute.", {
      statusCode: 404,
      code: "COURSE_NOT_FOUND",
    });
  }

  if (!batch) {
    throw new LiveClassPolicyError("Batch not found for this institute.", {
      statusCode: 404,
      code: "BATCH_NOT_FOUND",
    });
  }

  if (String(batch.course_id) !== String(course._id)) {
    throw new LiveClassPolicyError(
      "Selected batch does not belong to the selected course.",
      {
        statusCode: 400,
        code: "BATCH_COURSE_MISMATCH",
      }
    );
  }

  if (subject_id) {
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

    const belongsToCourse = (course.subjects || []).some(
      (id) => String(id) === String(subject._id)
    );

    if (!belongsToCourse) {
      throw new LiveClassPolicyError(
        "Selected subject does not belong to the selected course.",
        {
          statusCode: 400,
          code: "SUBJECT_COURSE_MISMATCH",
        }
      );
    }
  }

  if (!faculty) {
    throw new LiveClassPolicyError(
      "Assigned faculty user was not found for this institute.",
      {
        statusCode: 404,
        code: "FACULTY_NOT_FOUND",
      }
    );
  }

  if (faculty.status !== "active") {
    throw new LiveClassPolicyError(
      "Assigned faculty user account is not active.",
      {
        statusCode: 400,
        code: "INACTIVE_FACULTY",
      }
    );
  }

  if (!["admin", "staff"].includes(faculty.role)) {
    throw new LiveClassPolicyError(
      "Assigned faculty user must have an admin or staff role.",
      {
        statusCode: 400,
        code: "INVALID_FACULTY_ROLE",
      }
    );
  }

  return { course, subject, batch, faculty };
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

  // note: liveClass.facultyId may be populated or an ObjectId
  const assignedFacultyId = liveClass.facultyId?._id || liveClass.facultyId;
  if (String(assignedFacultyId) === String(user._id)) {
    return { allowed: true, scope: "assigned_faculty" };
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

  const [student, liveClass] = await Promise.all([
    loadValidatedStudentRecord({ instituteId, user }, models),
    models.LiveClass.findOne({ _id: liveClassId, instituteId })
      .select("_id course_id batch_id status scheduledStartAt scheduledEndAt")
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

  const admission = await models.StudentAdmission.findOne({
    instituteId,
    student_id: student._id,
    course_id: liveClass.course_id,
    batch_id: liveClass.batch_id,
    status: "Active",
  })
    .select("_id status course_id batch_id")
    .lean();

  if (!admission) {
    throw new LiveClassPolicyError(
      "Student does not have an active admission in the assigned batch.",
      {
        statusCode: 403,
        code: "ACTIVE_BATCH_ADMISSION_REQUIRED",
      }
    );
  }

  return { student, liveClass, admission };
};
