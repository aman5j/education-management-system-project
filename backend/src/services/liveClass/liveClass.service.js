import crypto from "node:crypto";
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
import Role from "../../models/Role.js";
import Student from "../../models/Student.js";
import StudentAdmission from "../../models/StudentAdmission.js";
import User from "../../models/User.js";
import {
  GoogleMeetClientError,
} from "./googleMeetClient.service.js";
import {
  GoogleOAuthError,
  getValidGoogleMeetAccessToken,
} from "./googleOAuth.service.js";
import {
  LiveClassPolicyError,
  assertStudentEligibleForLiveClass,
  assertValidLiveClassStatusTransition,
  assertWithinLiveClassStartWindow,
  buildStudentAudienceFilter,
  canUserAccessLiveClass,
  canUserConductLiveClass,
  canUserJoinLiveClass,
  isUserAssignedConductor,
  isUserInFacultyAudience,
  normalizeAudiencePayload,
  normalizeCourseSelection,
  normalizeOptionalObjectId,
  normalizeUniqueObjectIdList,
  parseUtcScheduleRange,
  resolveActiveStudentAdmissionPairs,
  resolveGoogleMeetCohostTargets,
  validateLiveClassReferences,
} from "./liveClassPolicy.service.js";
import {
  DEFAULT_LIVE_CLASS_PROVIDER,
  getLiveClassProviderAdapter,
} from "./providerAdapter.js";
import { TokenCryptoError } from "./tokenCrypto.service.js";

const PROVISION_LOCK_TTL_MS = 30 * 1000;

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

export const hasLiveClassesAssignCohostsPermission = (user) => {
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

  return hasPermission(
    assignedRole.permissions,
    PERMISSIONS.LIVE_CLASSES_ASSIGN_COHOSTS
  );
};

export const hasLiveClassesJoinPermission = (user) => {
  if (!user || user.role !== "staff") return false;

  const assignedRole = user.assignedRole;
  if (
    !assignedRole ||
    assignedRole.isActive !== true ||
    !Array.isArray(assignedRole.permissions)
  ) {
    return false;
  }

  return hasPermission(assignedRole.permissions, PERMISSIONS.LIVE_CLASSES_JOIN);
};

const populateLiveClassQuery = (query, instituteId) =>
  query
    .populate({
      path: "course_id",
      select: "courseTitle courseType",
      match: { instituteId },
    })
    .populate({
      path: "courseIds",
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
      path: "conductorIds",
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

export const serializeLiveClass = (item, { user = null } = {}) => {
  if (!item) return null;

  let viewerRole = null;
  let viewerCanConduct = false;
  let viewerCanJoin = false;
  if (user) {
    const assignedConductor = isUserAssignedConductor({ user, liveClass: item });
    const inFacultyAudience = isUserInFacultyAudience({ user, liveClass: item });
    const conductAccess = canUserConductLiveClass({ user, liveClass: item });
    const joinAccess = canUserJoinLiveClass({ user, liveClass: item });

    viewerCanConduct = Boolean(conductAccess.allowed);
    viewerCanJoin = Boolean(joinAccess.allowed);

    if (assignedConductor) {
      viewerRole = "conductor";
    } else if (inFacultyAudience && viewerCanJoin) {
      viewerRole = "faculty_attendee";
    } else if (hasLiveClassesManagePermission(user)) {
      viewerRole = "manager";
    } else if (inFacultyAudience) {
      viewerRole = "faculty_attendee";
    }
  }

  const courses = (Array.isArray(item.courseIds) ? item.courseIds : [])
    .filter(Boolean)
    .map((course) => ({
      id: String(course._id || course),
      title: course.courseTitle || "",
      type: course.courseType || "",
    }));

  const conductors = (Array.isArray(item.conductorIds) ? item.conductorIds : [])
    .filter(Boolean)
    .map((conductor) => ({
      id: String(conductor._id || conductor),
      name: conductor.name || "",
      email: conductor.email || "",
      role: conductor.role || "",
    }));

  const audience = item.audience
    ? {
        studentMode: item.audience.studentMode || null,
        studentIds: Array.isArray(item.audience.studentIds)
          ? item.audience.studentIds
              .filter(Boolean)
              .map((student) => String(student._id || student))
          : [],
        facultyMode: item.audience.facultyMode || null,
        facultyIds: Array.isArray(item.audience.facultyIds)
          ? item.audience.facultyIds
              .filter(Boolean)
              .map((faculty) => String(faculty._id || faculty))
          : [],
      }
    : null;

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
    courseIds: courses.map((course) => course.id),
    courses,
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
    conductorIds: conductors.map((conductor) => conductor.id),
    conductors,
    audience,
    viewerRole,
    viewerCanConduct,
    viewerCanJoin,
    scheduledStartAt: item.scheduledStartAt,
    scheduledEndAt: item.scheduledEndAt,
    actualStartedAt: item.actualStartedAt || null,
    actualEndedAt: item.actualEndedAt || null,
    status: item.status,
    provider: item.provider,
    meetingProvisioning:
      item.provider === "google_meet"
        ? (() => {
            const cohostAssignments = Array.isArray(item.googleMeet?.cohosts)
              ? item.googleMeet.cohosts
              : [];
            const cohostRemovals = Array.isArray(
              item.googleMeet?.cohostRemovals
            )
              ? item.googleMeet.cohostRemovals
              : [];
            const cohostSyncStatus =
              item.googleMeet?.cohostSyncStatus || "not_started";
            return {
              status: item.googleMeet?.provisioningStatus || "not_started",
              hasSpace: Boolean(item.googleMeet?.spaceName),
              accessType: item.googleMeet?.accessType || "",
              provisionedAt: item.googleMeet?.provisionedAt || null,
              lastErrorCode: item.googleMeet?.lastErrorCode || "",
              lastErrorMessage: item.googleMeet?.lastErrorMessage || "",
              cohostSync: {
                status: cohostSyncStatus,
                ready:
                  item.googleMeet?.provisioningStatus === "ready" &&
                  cohostSyncStatus === "synced",
                updatedAt: item.googleMeet?.cohostSyncUpdatedAt || null,
                lastErrorCode: item.googleMeet?.cohostSyncErrorCode || "",
                lastErrorMessage: item.googleMeet?.cohostSyncErrorMessage || "",
                totalCount: cohostAssignments.length,
                assignedCount: cohostAssignments.filter(
                  (entry) => entry.status === "assigned"
                ).length,
                failedCount: cohostAssignments.filter(
                  (entry) => entry.status === "failed"
                ).length,
                unknownCount: cohostAssignments.filter(
                  (entry) => entry.status === "unknown"
                ).length,
                pendingCount: cohostAssignments.filter(
                  (entry) => entry.status === "pending"
                ).length,
                pendingRemovalCount: cohostRemovals.length,
                cohosts: cohostAssignments.map((entry) => ({
                  userId: entry.userId
                    ? String(entry.userId._id || entry.userId)
                    : "",
                  email: entry.email || "",
                  role: entry.role || "COHOST",
                  status: entry.status || "pending",
                  hasMemberResource: Boolean(entry.memberName),
                  lastErrorCode: entry.lastErrorCode || "",
                  lastErrorMessage: entry.lastErrorMessage || "",
                  lastAttemptAt: entry.lastAttemptAt || null,
                  assignedAt: entry.assignedAt || null,
                })),
                removals: cohostRemovals.map((entry) => ({
                  userId: entry.userId
                    ? String(entry.userId._id || entry.userId)
                    : "",
                  email: entry.email || "",
                  status: entry.status || "pending",
                  lastErrorCode: entry.lastErrorCode || "",
                  lastErrorMessage: entry.lastErrorMessage || "",
                  lastAttemptAt: entry.lastAttemptAt || null,
                })),
              },
            };
          })()
        : {
            status: item.providerRoomId ? "ready" : "not_started",
            hasSpace: Boolean(item.providerRoomId),
            accessType: "",
            provisionedAt: item.createdAt || null,
            lastErrorCode: "",
            lastErrorMessage: "",
            cohostSync: null,
          },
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

const resolveAssignedConductors = ({
  user,
  payload = {},
  existing = null,
  isUpdate = false,
}) => {
  const hasManageScope = hasLiveClassesManagePermission(user);
  const hasAssignCohosts = hasLiveClassesAssignCohostsPermission(user);
  const hasFacultyId = payload.facultyId !== undefined;
  const hasConductorIds = payload.conductorIds !== undefined;

  const requestedFacultyId = hasFacultyId
    ? normalizeOptionalObjectId(payload.facultyId, {
        fieldName: "facultyId",
        errorCode: "INVALID_FACULTY_ID",
      })
    : undefined;

  const requestedConductorIds = hasConductorIds
    ? normalizeUniqueObjectIdList(payload.conductorIds, {
        fieldName: "conductorIds",
        errorCode: "INVALID_FACULTY_ID",
      })
    : undefined;

  if (!hasManageScope && !hasAssignCohosts) {
    const selfId = String(user._id);
    if (requestedFacultyId && requestedFacultyId !== selfId) {
      throw new LiveClassPolicyError(
        "Staff without institute-wide manage permission can only assign themselves as faculty.",
        {
          statusCode: 403,
          code: "FACULTY_ASSIGNMENT_FORBIDDEN",
        }
      );
    }

    if (
      Array.isArray(requestedConductorIds) &&
      requestedConductorIds.some((id) => id !== selfId)
    ) {
      throw new LiveClassPolicyError(
        "Staff without institute-wide manage permission can only assign themselves as faculty.",
        {
          statusCode: 403,
          code: "FACULTY_ASSIGNMENT_FORBIDDEN",
        }
      );
    }

    return {
      facultyId: selfId,
      conductorIds: [selfId],
      effectiveConductorIds: [selfId],
      modified: true,
    };
  }

  if (!hasFacultyId && !hasConductorIds) {
    if (existing) {
      const existingFacultyId = existing.facultyId
        ? String(existing.facultyId)
        : null;
      const existingConductorIds = Array.isArray(existing.conductorIds)
        ? existing.conductorIds.filter(Boolean).map((id) => String(id))
        : [];
      const effectiveConductorIds = Array.from(
        new Set([existingFacultyId, ...existingConductorIds].filter(Boolean))
      );

      return {
        facultyId: existingFacultyId,
        conductorIds: existingConductorIds,
        effectiveConductorIds,
        modified: false,
      };
    }

    throw new LiveClassPolicyError("A valid facultyId is required.", {
      statusCode: 400,
      code: "INVALID_FACULTY_ID",
    });
  }

  if (!hasAssignCohosts) {
    const selfId = String(user._id);
    const candidateIds = Array.from(
      new Set([
        ...(requestedFacultyId ? [requestedFacultyId] : []),
        ...(Array.isArray(requestedConductorIds) ? requestedConductorIds : []),
      ])
    );
    const assignsOtherUser = candidateIds.some((id) => id !== selfId);
    const isLegacyScheduledFacultyEdit =
      isUpdate &&
      existing &&
      existing.status === "Scheduled" &&
      !hasConductorIds &&
      Boolean(requestedFacultyId) &&
      !payload.assignCohosts;

    if (assignsOtherUser && !isLegacyScheduledFacultyEdit) {
      throw new LiveClassPolicyError(
        "Assigning other Google Meet co-hosts requires live_classes.assign_cohosts permission.",
        {
          statusCode: 403,
          code: "COHOST_ASSIGNMENT_FORBIDDEN",
        }
      );
    }
  }

  if (hasConductorIds) {
    if (requestedConductorIds.length === 0 && !requestedFacultyId) {
      throw new LiveClassPolicyError("At least one valid conductor is required.", {
        statusCode: 400,
        code: "INVALID_FACULTY_ID",
      });
    }

    const nextConductorIds = [...requestedConductorIds];
    let nextFacultyId = null;

    if (hasFacultyId && requestedFacultyId) {
      nextFacultyId = requestedFacultyId;
      if (!nextConductorIds.includes(nextFacultyId)) {
        nextConductorIds.unshift(nextFacultyId);
      }
    } else if (
      !hasFacultyId &&
      existing?.facultyId &&
      nextConductorIds.includes(String(existing.facultyId))
    ) {
      nextFacultyId = String(existing.facultyId);
    } else {
      nextFacultyId = nextConductorIds[0];
    }

    return {
      facultyId: nextFacultyId,
      conductorIds: nextConductorIds,
      effectiveConductorIds: nextConductorIds,
      modified: true,
    };
  }

  // Only facultyId was provided.
  if (!requestedFacultyId) {
    throw new LiveClassPolicyError("A valid facultyId is required.", {
      statusCode: 400,
      code: "INVALID_FACULTY_ID",
    });
  }

  let nextConductorIds = [requestedFacultyId];
  if (existing) {
    const existingFacultyId = existing.facultyId
      ? String(existing.facultyId)
      : null;
    const existingConductorIds = Array.isArray(existing.conductorIds)
      ? existing.conductorIds.filter(Boolean).map((id) => String(id))
      : [];

    if (existingConductorIds.length > 1) {
      nextConductorIds = Array.from(
        new Set([
          requestedFacultyId,
          ...existingConductorIds.filter((id) => id !== existingFacultyId),
        ])
      );
    }
  }

  return {
    facultyId: requestedFacultyId,
    conductorIds: nextConductorIds,
    effectiveConductorIds: nextConductorIds,
    modified: true,
  };
};

export const checkScheduleConflicts = async ({
  instituteId,
  facultyId,
  conductorIds = [],
  batch_id = null,
  scheduledStartAt,
  scheduledEndAt,
  excludeLiveClassId = null,
}) => {
  const effectiveConductorIds = Array.from(
    new Set(
      [facultyId, ...(Array.isArray(conductorIds) ? conductorIds : [])]
        .filter(Boolean)
        .map((id) => String(id))
    )
  );

  const conflictTargets = [];
  if (effectiveConductorIds.length > 0) {
    conflictTargets.push(
      { facultyId: { $in: effectiveConductorIds } },
      { conductorIds: { $in: effectiveConductorIds } }
    );
  }
  if (batch_id) {
    conflictTargets.push({ batch_id });
  }

  if (conflictTargets.length === 0) {
    return null;
  }

  const query = {
    instituteId,
    status: { $in: ["Scheduled", "Live"] },
    scheduledStartAt: { $lt: scheduledEndAt },
    scheduledEndAt: { $gt: scheduledStartAt },
    $or: conflictTargets,
  };

  if (excludeLiveClassId && isValidObjectId(excludeLiveClassId)) {
    query._id = { $ne: excludeLiveClassId };
  }

  const conflict = await LiveClass.findOne(query)
    .select(
      "_id title facultyId conductorIds batch_id scheduledStartAt scheduledEndAt status"
    )
    .lean();

  if (!conflict) {
    return null;
  }

  const existingConductorIds = new Set(
    [
      conflict.facultyId,
      ...(Array.isArray(conflict.conductorIds) ? conflict.conductorIds : []),
    ]
      .filter(Boolean)
      .map((id) => String(id))
  );
  const facultyConflict = effectiveConductorIds.some((id) =>
    existingConductorIds.has(id)
  );
  const batchConflict = Boolean(
    batch_id &&
      conflict.batch_id &&
      String(conflict.batch_id) === String(batch_id)
  );

  const conductorLabel =
    effectiveConductorIds.length > 1
      ? "an assigned conductor"
      : "the assigned faculty";

  let message =
    "Schedule conflict detected with an existing scheduled or live class.";
  if (facultyConflict && batchConflict) {
    message = `Both ${conductorLabel} and selected batch already have an overlapping ${conflict.status.toLowerCase()} class ("${conflict.title}").`;
  } else if (facultyConflict) {
    message =
      effectiveConductorIds.length > 1
        ? `One or more assigned conductors already have an overlapping ${conflict.status.toLowerCase()} class ("${conflict.title}") during this time window.`
        : `The assigned faculty already has an overlapping ${conflict.status.toLowerCase()} class ("${conflict.title}") during this time window.`;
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
    const scopeClauses = [
      { facultyId: user._id },
      { conductorIds: user._id },
    ];

    if (hasLiveClassesJoinPermission(user)) {
      scopeClauses.push(
        { "audience.facultyMode": "all" },
        {
          "audience.facultyMode": "selected",
          "audience.facultyIds": user._id,
        }
      );
    }

    filter.$or = scopeClauses;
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
  const canAssignCohosts = hasLiveClassesAssignCohostsPermission(user);
  const canAssignOthers =
    hasLiveClassesManagePermission(user) || canAssignCohosts;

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
    canAssignCohosts,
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

const parseOptionIdsParam = (idsParam) => {
  const rawList = Array.isArray(idsParam)
    ? idsParam
    : String(idsParam || "")
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean);

  return Array.from(
    new Set(
      rawList
        .filter((id) => isValidObjectId(id))
        .map((id) => String(id))
    )
  ).slice(0, 100);
};

export const getStudentOptionsService = async ({
  instituteId,
  query = {},
}) => {
  const { search = "", page = 1, limit = 20, ids = "" } = query;
  const currentPage = Math.max(1, Number(page) || 1);
  const pageSize = Math.min(50, Math.max(1, Number(limit) || 20));
  const skip = (currentPage - 1) * pageSize;

  const activeAdmittedStudentIds = await StudentAdmission.distinct(
    "student_id",
    {
      instituteId,
      status: "Active",
    }
  );

  if (!activeAdmittedStudentIds || activeAdmittedStudentIds.length === 0) {
    return {
      students: [],
      pagination: {
        total: 0,
        page: currentPage,
        limit: pageSize,
        totalPages: 0,
      },
    };
  }

  const activeStudentIdSet = new Set(
    activeAdmittedStudentIds.map((id) => String(id))
  );
  const requestedIds = parseOptionIdsParam(ids);

  const andClauses = [{ instituteId }, { status: "active" }];

  if (requestedIds.length > 0) {
    const allowedRequestedIds = requestedIds.filter((id) =>
      activeStudentIdSet.has(id)
    );
    if (allowedRequestedIds.length === 0) {
      return {
        students: [],
        pagination: {
          total: 0,
          page: currentPage,
          limit: pageSize,
          totalPages: 0,
        },
      };
    }
    andClauses.push({
      _id: {
        $in: allowedRequestedIds.map(
          (id) => new mongoose.Types.ObjectId(id)
        ),
      },
    });
  } else {
    andClauses.push({ _id: { $in: activeAdmittedStudentIds } });
  }

  const tokens = String(search || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  for (const token of tokens) {
    const rx = new RegExp(escapeRegex(token), "i");
    andClauses.push({
      $or: [{ firstName: rx }, { surname: rx }, { rollNo: rx }],
    });
  }

  const filter = andClauses.length === 1 ? andClauses[0] : { $and: andClauses };

  const [students, total] = await Promise.all([
    Student.find(filter)
      .select("_id firstName surname rollNo")
      .sort({ firstName: 1, surname: 1, rollNo: 1, _id: 1 })
      .skip(skip)
      .limit(pageSize)
      .lean(),
    Student.countDocuments(filter),
  ]);

  const pageStudentIds = students.map((student) => student._id);
  const activeAdmissions =
    pageStudentIds.length > 0
      ? await StudentAdmission.find({
          instituteId,
          status: "Active",
          student_id: { $in: pageStudentIds },
        })
          .select("student_id course_id batch_id")
          .populate({
            path: "course_id",
            select: "courseTitle",
            match: { instituteId },
          })
          .populate({
            path: "batch_id",
            select: "batch_name",
            match: { instituteId },
          })
          .lean()
      : [];

  const coursesByStudentId = new Map();
  const batchesByStudentId = new Map();

  for (const admission of activeAdmissions) {
    const studentKey = String(admission.student_id);
    if (!coursesByStudentId.has(studentKey)) {
      coursesByStudentId.set(studentKey, new Set());
    }
    if (!batchesByStudentId.has(studentKey)) {
      batchesByStudentId.set(studentKey, new Set());
    }
    if (admission.course_id?.courseTitle) {
      coursesByStudentId.get(studentKey).add(admission.course_id.courseTitle);
    }
    if (admission.batch_id?.batch_name) {
      batchesByStudentId.get(studentKey).add(admission.batch_id.batch_name);
    }
  }

  return {
    students: students.map((student) => {
      const studentKey = String(student._id);
      return {
        id: studentKey,
        name:
          [student.firstName, student.surname]
            .filter(Boolean)
            .join(" ")
            .trim() || "Student",
        rollNo: student.rollNo || "",
        courses: Array.from(coursesByStudentId.get(studentKey) || []),
        batches: Array.from(batchesByStudentId.get(studentKey) || []),
      };
    }),
    pagination: {
      total,
      page: currentPage,
      limit: pageSize,
      totalPages: Math.ceil(total / pageSize),
    },
  };
};

export const getFacultyAudienceOptionsService = async ({
  instituteId,
  user,
  query = {},
}) => {
  const canAssignOthers = hasLiveClassesManagePermission(user);
  const { search = "", page = 1, limit = 20, ids = "" } = query;
  const currentPage = Math.max(1, Number(page) || 1);
  const pageSize = Math.min(50, Math.max(1, Number(limit) || 20));
  const skip = (currentPage - 1) * pageSize;

  const activeRoles = await Role.find({ instituteId, isActive: true })
    .select("_id")
    .lean();
  const activeRoleIds = activeRoles.map((roleDoc) => roleDoc._id);

  const andClauses = [
    { instituteId },
    { status: "active" },
    {
      $or: [
        { role: "admin" },
        {
          role: "staff",
          $or: [
            { assignedRole: { $in: activeRoleIds } },
            { assignedRole: null },
            { assignedRole: { $exists: false } },
          ],
        },
      ],
    },
  ];

  if (!canAssignOthers) {
    andClauses.push({ _id: user._id });
  }

  const requestedIds = parseOptionIdsParam(ids);
  if (requestedIds.length > 0) {
    andClauses.push({
      _id: {
        $in: requestedIds.map((id) => new mongoose.Types.ObjectId(id)),
      },
    });
  }

  const trimmedSearch = String(search || "").trim();
  if (trimmedSearch) {
    andClauses.push({
      name: {
        $regex: escapeRegex(trimmedSearch),
        $options: "i",
      },
    });
  }

  const filter = { $and: andClauses };

  const [users, total] = await Promise.all([
    User.find(filter)
      .select("_id name role assignedRole")
      .populate({
        path: "assignedRole",
        select: "label name isActive",
        match: { instituteId, isActive: true },
      })
      .sort({ role: 1, name: 1, _id: 1 })
      .skip(skip)
      .limit(pageSize)
      .lean(),
    User.countDocuments(filter),
  ]);

  return {
    canAssignOthers,
    faculty: users.map((item) => ({
      id: String(item._id),
      name: item.name || "",
      role: item.role,
      roleLabel:
        item.role === "admin"
          ? "Admin"
          : item.assignedRole?.label || "Staff",
    })),
    pagination: {
      total,
      page: currentPage,
      limit: pageSize,
      totalPages: Math.ceil(total / pageSize),
    },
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
    const courseObjectId = new mongoose.Types.ObjectId(String(course_id));
    filter.$and = [
      ...(filter.$and || []),
      {
        $or: [{ course_id: courseObjectId }, { courseIds: courseObjectId }],
      },
    ];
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

    const facultyObjectId = new mongoose.Types.ObjectId(String(facultyId));
    const conductorFilter = {
      $or: [
        { facultyId: facultyObjectId },
        { conductorIds: facultyObjectId },
      ],
    };

    if (filter.$or) {
      filter.$and = [...(filter.$and || []), conductorFilter];
    } else {
      filter.$or = conductorFilter.$or;
    }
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
    liveClasses: items.map((item) => serializeLiveClass(item, { user })),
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
    requiredPermission: [
      PERMISSIONS.LIVE_CLASSES_VIEW,
      PERMISSIONS.LIVE_CLASSES_CONDUCT,
      PERMISSIONS.LIVE_CLASSES_JOIN,
      PERMISSIONS.LIVE_CLASSES_MANAGE,
    ],
  });

  if (!access.allowed) {
    throw new LiveClassPolicyError(access.reason, {
      statusCode: 403,
      code: "LIVE_CLASS_ACCESS_DENIED",
    });
  }

  return serializeLiveClass(liveClass, { user });
};

const MAX_LIST_MEMBER_PAGES = 20;

const sanitizeCohostErrorMessage = (message, fallback = "Co-host assignment failed.") =>
  String(message || fallback)
    .replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]")
    .slice(0, 300);

const listAllMeetSpaceMembers = async ({
  providerAdapter,
  accessToken,
  spaceName,
  fetchImpl,
}) => {
  const byEmail = new Map();
  const byMemberName = new Map();
  let pageToken = "";

  for (let page = 0; page < MAX_LIST_MEMBER_PAGES; page += 1) {
    const listed = await providerAdapter.listSpaceMembers(
      {
        accessToken,
        spaceName,
        pageSize: 100,
        ...(pageToken ? { pageToken } : {}),
      },
      { fetchImpl }
    );

    const members = Array.isArray(listed?.members) ? listed.members : [];
    for (const member of members) {
      const memberName =
        typeof member?.memberName === "string"
          ? member.memberName.trim()
          : "";
      if (memberName) {
        byMemberName.set(memberName, member);
      }

      const email =
        typeof member?.email === "string"
          ? member.email.trim().toLowerCase()
          : "";
      if (!email) continue;

      const existing = byEmail.get(email);
      if (!existing || member.role === "COHOST") {
        byEmail.set(email, member);
      }
    }

    if (!listed?.nextPageToken) {
      break;
    }
    pageToken = listed.nextPageToken;
  }

  return { byEmail, byMemberName };
};

const buildCohostSyncFailureSummary = (cohosts = [], removals = []) => {
  const failing = cohosts.find((entry) => entry.status !== "assigned");
  if (failing) {
    return {
      code: String(
        failing.lastErrorCode || "GOOGLE_MEET_COHOST_SYNC_FAILED"
      ).slice(0, 120),
      message: sanitizeCohostErrorMessage(
        failing.lastErrorMessage ||
          "One or more Google Meet co-hosts could not be verified.",
        "One or more Google Meet co-hosts could not be verified."
      ).slice(0, 500),
    };
  }

  const failingRemoval = removals[0];
  if (failingRemoval) {
    return {
      code: String(
        failingRemoval.lastErrorCode || "GOOGLE_MEET_COHOST_REMOVAL_FAILED"
      ).slice(0, 120),
      message: sanitizeCohostErrorMessage(
        failingRemoval.lastErrorMessage ||
          "One or more obsolete Google Meet co-hosts could not be removed.",
        "One or more obsolete Google Meet co-hosts could not be removed."
      ).slice(0, 500),
    };
  }

  return {
    code: "",
    message: "",
  };
};

const syncGoogleMeetCohostsForClass = async ({
  instituteId,
  liveClassId,
  spaceName,
  existingGoogleMeet = {},
  user,
  accessToken,
  targets = [],
  fetchImpl = fetch,
  isRetry = false,
  isConductorSync = false,
}) => {
  const providerAdapter = getLiveClassProviderAdapter("google_meet");
  const existingEntries = Array.isArray(existingGoogleMeet?.cohosts)
    ? existingGoogleMeet.cohosts
    : [];
  const existingByEmail = new Map(
    existingEntries
      .filter((entry) => typeof entry?.email === "string" && entry.email.trim())
      .map((entry) => [entry.email.trim().toLowerCase(), entry])
  );

  const desiredEmails = new Set(targets.map((target) => target.email));
  const removalsByMemberName = new Map();

  for (const prev of existingEntries) {
    const email =
      typeof prev?.email === "string" ? prev.email.trim().toLowerCase() : "";
    const memberName =
      typeof prev?.memberName === "string" ? prev.memberName.trim() : "";

    // Only obsolete assignments with persisted EMS memberName ownership are eligible for removal.
    if (
      email &&
      !desiredEmails.has(email) &&
      prev?.role === "COHOST" &&
      memberName.startsWith(`${spaceName}/members/`)
    ) {
      removalsByMemberName.set(memberName, {
        userId: prev.userId || null,
        email,
        memberName,
        status: "pending",
        lastErrorCode: "",
        lastErrorMessage: "",
        lastAttemptAt: null,
      });
    }
  }

  const existingRemovals = Array.isArray(existingGoogleMeet?.cohostRemovals)
    ? existingGoogleMeet.cohostRemovals
    : [];
  for (const prevRemoval of existingRemovals) {
    const email =
      typeof prevRemoval?.email === "string"
        ? prevRemoval.email.trim().toLowerCase()
        : "";
    const memberName =
      typeof prevRemoval?.memberName === "string"
        ? prevRemoval.memberName.trim()
        : "";
    if (
      email &&
      !desiredEmails.has(email) &&
      memberName.startsWith(`${spaceName}/members/`)
    ) {
      removalsByMemberName.set(memberName, {
        userId: prevRemoval.userId || null,
        email,
        memberName,
        status: ["unknown", "failed", "pending"].includes(prevRemoval.status)
          ? prevRemoval.status
          : "pending",
        lastErrorCode: prevRemoval.lastErrorCode || "",
        lastErrorMessage: prevRemoval.lastErrorMessage || "",
        lastAttemptAt: prevRemoval.lastAttemptAt || null,
      });
    }
  }

  let pendingRemovals = Array.from(removalsByMemberName.values());

  const working = targets.map((target) => {
    const prev = existingByEmail.get(target.email);
    const alreadyVerified =
      prev?.status === "assigned" &&
      prev?.role === "COHOST" &&
      typeof prev?.memberName === "string" &&
      prev.memberName.startsWith(`${spaceName}/members/`);

    if (alreadyVerified) {
      return {
        userId: target.userId,
        email: target.email,
        memberName: prev.memberName,
        role: "COHOST",
        status: "assigned",
        lastErrorCode: "",
        lastErrorMessage: "",
        lastAttemptAt: prev.lastAttemptAt || null,
        assignedAt: prev.assignedAt || new Date(),
      };
    }

    return {
      userId: target.userId,
      email: target.email,
      memberName: "",
      role: "COHOST",
      status: ["unknown", "failed", "pending"].includes(prev?.status)
        ? prev.status
        : "pending",
      lastErrorCode: prev?.lastErrorCode || "",
      lastErrorMessage: prev?.lastErrorMessage || "",
      lastAttemptAt: prev?.lastAttemptAt || null,
      assignedAt: null,
    };
  });

  const persistCohostState = async () => {
    const assignedCount = working.filter((c) => c.status === "assigned").length;
    const unknownCount = working.filter((c) => c.status === "unknown").length;
    const allDesiredAssigned =
      working.length === 0 || assignedCount === working.length;
    const allRemovalsDone = pendingRemovals.length === 0;

    let cohostSyncStatus = "synced";
    if (!allDesiredAssigned || !allRemovalsDone) {
      if (assignedCount > 0) {
        cohostSyncStatus = "partial";
      } else if (
        unknownCount > 0 ||
        pendingRemovals.some((r) => r.status === "unknown")
      ) {
        cohostSyncStatus = "unknown";
      } else {
        cohostSyncStatus = "failed";
      }
    }

    const summary = buildCohostSyncFailureSummary(working, pendingRemovals);

    await LiveClass.findOneAndUpdate(
      {
        _id: liveClassId,
        instituteId,
        "googleMeet.spaceName": spaceName,
      },
      {
        $set: {
          "googleMeet.cohosts": working,
          "googleMeet.cohostRemovals": pendingRemovals,
          "googleMeet.cohostSyncStatus": cohostSyncStatus,
          "googleMeet.cohostSyncUpdatedAt": new Date(),
          "googleMeet.cohostSyncErrorCode":
            cohostSyncStatus === "synced" ? "" : summary.code,
          "googleMeet.cohostSyncErrorMessage":
            cohostSyncStatus === "synced" ? "" : summary.message,
          updatedBy: user._id,
        },
      }
    );

    return { cohostSyncStatus, cohosts: working, cohostRemovals: pendingRemovals };
  };

  if (
    !isConductorSync &&
    pendingRemovals.length === 0 &&
    working.every((entry) => entry.status === "assigned")
  ) {
    return persistCohostState();
  }

  const needsListBeforeOps =
    isConductorSync ||
    isRetry ||
    pendingRemovals.length > 0 ||
    working.some((entry) => ["unknown", "failed"].includes(entry.status));

  let listedState = null;
  if (needsListBeforeOps) {
    try {
      listedState = await listAllMeetSpaceMembers({
        providerAdapter,
        accessToken,
        spaceName,
        fetchImpl,
      });

      const verifiedAt = new Date();
      for (const entry of working) {
        const listed = listedState.byEmail.get(entry.email);
        if (!listed) {
          // If an entry was previously marked assigned locally but is no longer in Google Meet,
          // reset it to pending so Step 5 re-establishes it.
          if (entry.status === "assigned") {
            entry.status = "pending";
            entry.memberName = "";
            entry.assignedAt = null;
          }
          continue;
        }

        if (
          listed.role === "COHOST" &&
          typeof listed.memberName === "string" &&
          listed.memberName.startsWith(`${spaceName}/members/`)
        ) {
          entry.status = "assigned";
          entry.memberName = listed.memberName;
          entry.role = "COHOST";
          entry.lastErrorCode = "";
          entry.lastErrorMessage = "";
          entry.lastAttemptAt = verifiedAt;
          entry.assignedAt = entry.assignedAt || verifiedAt;
        } else {
          entry.status = "failed";
          entry.memberName = "";
          entry.lastErrorCode = "GOOGLE_MEET_MEMBER_ROLE_MISMATCH";
          entry.lastErrorMessage =
            "Existing Google Meet space member does not have COHOST role.";
          entry.lastAttemptAt = verifiedAt;
        }
      }

      // Verify pending removals against Google's actual member list before deleting.
      const nextRemovals = [];
      for (const removal of pendingRemovals) {
        const byName = listedState.byMemberName.get(removal.memberName);
        const byEmail = listedState.byEmail.get(removal.email);

        if (!byName && !byEmail) {
          // Already absent in Google Meet (for example, an uncertain delete that actually succeeded).
          continue;
        }

        if (!byName && byEmail) {
          removal.status = "failed";
          removal.lastAttemptAt = verifiedAt;
          removal.lastErrorCode = "GOOGLE_MEET_MEMBER_OWNERSHIP_MISMATCH";
          removal.lastErrorMessage =
            "Google Meet member resource name does not match persisted EMS assignment metadata.";
          nextRemovals.push(removal);
          continue;
        }

        nextRemovals.push(removal);
      }
      pendingRemovals = nextRemovals;
    } catch (error) {
      const attemptAt = new Date();
      const isUncertain =
        error instanceof GoogleMeetClientError &&
        error.outcomeCertainty === "uncertain";
      const safeMessage = sanitizeCohostErrorMessage(
        error?.message,
        "Unable to verify existing Google Meet space members."
      );
      const safeCode =
        error?.code ||
        (isUncertain
          ? "GOOGLE_MEET_MEMBER_OPERATION_UNKNOWN"
          : "GOOGLE_MEET_MEMBER_LIST_FAILED");

      for (const entry of working) {
        if (entry.status === "assigned") continue;
        entry.lastAttemptAt = attemptAt;
        entry.lastErrorCode = safeCode;
        entry.lastErrorMessage = safeMessage;
        if (entry.status !== "unknown") {
          entry.status = isUncertain ? "unknown" : "failed";
        }
      }

      for (const removal of pendingRemovals) {
        removal.lastAttemptAt = attemptAt;
        removal.lastErrorCode = safeCode;
        removal.lastErrorMessage = safeMessage;
        if (removal.status !== "unknown") {
          removal.status = isUncertain ? "unknown" : "failed";
        }
      }

      return persistCohostState();
    }
  }

  let authRejected = false;
  for (const entry of working) {
    if (entry.status === "assigned") continue;
    if (entry.lastErrorCode === "GOOGLE_MEET_MEMBER_ROLE_MISMATCH") continue;

    const attemptAt = new Date();
    entry.lastAttemptAt = attemptAt;

    if (authRejected) {
      entry.status = "failed";
      entry.lastErrorCode = "GOOGLE_MEET_RECONNECT_REQUIRED";
      entry.lastErrorMessage =
        "Google authorization was rejected. Please reconnect your Google account.";
      continue;
    }

    try {
      const created = await providerAdapter.createSpaceMember(
        {
          accessToken,
          spaceName,
          email: entry.email,
          role: "COHOST",
        },
        { fetchImpl }
      );

      if (
        !created?.memberName ||
        !created.memberName.startsWith(`${spaceName}/members/`) ||
        created.role !== "COHOST"
      ) {
        entry.status = "unknown";
        entry.lastErrorCode = "GOOGLE_MEET_MEMBER_ROLE_UNVERIFIED";
        entry.lastErrorMessage =
          "Google Meet did not confirm COHOST membership for the selected space.";
        continue;
      }

      entry.status = "assigned";
      entry.memberName = created.memberName;
      entry.role = "COHOST";
      entry.lastErrorCode = "";
      entry.lastErrorMessage = "";
      entry.assignedAt = attemptAt;
    } catch (error) {
      if (error?.code === "GOOGLE_MEET_MEMBER_CONFLICT") {
        try {
          const freshList = await listAllMeetSpaceMembers({
            providerAdapter,
            accessToken,
            spaceName,
            fetchImpl,
          });
          const listed = freshList.byEmail.get(entry.email);
          if (
            listed &&
            listed.role === "COHOST" &&
            typeof listed.memberName === "string" &&
            listed.memberName.startsWith(`${spaceName}/members/`)
          ) {
            entry.status = "assigned";
            entry.memberName = listed.memberName;
            entry.role = "COHOST";
            entry.lastErrorCode = "";
            entry.lastErrorMessage = "";
            entry.assignedAt = attemptAt;
          } else if (listed) {
            entry.status = "failed";
            entry.lastErrorCode = "GOOGLE_MEET_MEMBER_ROLE_MISMATCH";
            entry.lastErrorMessage =
              "Existing Google Meet space member does not have COHOST role.";
          } else {
            entry.status = "failed";
            entry.lastErrorCode = "GOOGLE_MEET_MEMBER_CONFLICT";
            entry.lastErrorMessage = sanitizeCohostErrorMessage(error?.message);
          }
        } catch (listError) {
          const isListUncertain =
            listError instanceof GoogleMeetClientError &&
            listError.outcomeCertainty === "uncertain";
          entry.status = isListUncertain ? "unknown" : "failed";
          entry.lastErrorCode =
            listError?.code || "GOOGLE_MEET_MEMBER_CONFLICT";
          entry.lastErrorMessage = sanitizeCohostErrorMessage(
            listError?.message || error?.message
          );
        }
        continue;
      }

      const isUncertain =
        error instanceof GoogleMeetClientError &&
        error.outcomeCertainty === "uncertain";
      if (error?.code === "GOOGLE_MEET_RECONNECT_REQUIRED") {
        authRejected = true;
      }
      entry.status = isUncertain ? "unknown" : "failed";
      entry.lastErrorCode =
        error?.code ||
        (isUncertain
          ? "GOOGLE_MEET_MEMBER_OPERATION_UNKNOWN"
          : "GOOGLE_MEET_COHOST_ASSIGNMENT_FAILED");
      entry.lastErrorMessage = sanitizeCohostErrorMessage(error?.message);
    }
  }

  // Step 7: Remove only obsolete EMS-managed memberships whose ownership was verified.
  const remainingRemovals = [];
  for (const removal of pendingRemovals) {
    if (removal.lastErrorCode === "GOOGLE_MEET_MEMBER_OWNERSHIP_MISMATCH") {
      remainingRemovals.push(removal);
      continue;
    }

    const attemptAt = new Date();
    removal.lastAttemptAt = attemptAt;

    if (authRejected) {
      removal.status = "failed";
      removal.lastErrorCode = "GOOGLE_MEET_RECONNECT_REQUIRED";
      removal.lastErrorMessage =
        "Google authorization was rejected. Please reconnect your Google account.";
      remainingRemovals.push(removal);
      continue;
    }

    try {
      await providerAdapter.deleteSpaceMember(
        {
          accessToken,
          memberName: removal.memberName,
        },
        { fetchImpl }
      );
      // Verified deleted; do not keep in remainingRemovals.
    } catch (error) {
      if (error?.code === "GOOGLE_MEET_NOT_FOUND") {
        try {
          const freshList = await listAllMeetSpaceMembers({
            providerAdapter,
            accessToken,
            spaceName,
            fetchImpl,
          });
          if (!freshList.byMemberName.has(removal.memberName)) {
            continue;
          }
        } catch (listError) {
          const isListUncertain =
            listError instanceof GoogleMeetClientError &&
            listError.outcomeCertainty === "uncertain";
          removal.status = isListUncertain ? "unknown" : "failed";
          removal.lastErrorCode = listError?.code || "GOOGLE_MEET_NOT_FOUND";
          removal.lastErrorMessage = sanitizeCohostErrorMessage(
            listError?.message || error?.message
          );
          remainingRemovals.push(removal);
          continue;
        }
      }

      const isUncertain =
        error instanceof GoogleMeetClientError &&
        error.outcomeCertainty === "uncertain";
      if (error?.code === "GOOGLE_MEET_RECONNECT_REQUIRED") {
        authRejected = true;
      }
      removal.status = isUncertain ? "unknown" : "failed";
      removal.lastErrorCode =
        error?.code ||
        (isUncertain
          ? "GOOGLE_MEET_MEMBER_OPERATION_UNKNOWN"
          : "GOOGLE_MEET_COHOST_REMOVAL_FAILED");
      removal.lastErrorMessage = sanitizeCohostErrorMessage(error?.message);
      remainingRemovals.push(removal);
    }
  }
  pendingRemovals = remainingRemovals;

  return persistCohostState();
};

export const provisionGoogleMeetSpaceForClass = async (
  {
    instituteId,
    liveClassId,
    user,
    allowRecovery = false,
    confirmOrphanRisk = false,
    accessType,
    prefetchedAccessToken = "",
  },
  { fetchImpl = fetch } = {}
) => {
  if (!isValidObjectId(liveClassId)) {
    throw new LiveClassPolicyError("Invalid live class ID.", {
      statusCode: 400,
      code: "INVALID_LIVE_CLASS_ID",
    });
  }

  const liveClass = await LiveClass.findOne({ _id: liveClassId, instituteId }).select(
    "+googleMeet.meetingUri"
  );

  if (!liveClass) {
    throw new LiveClassPolicyError("Live class not found.", {
      statusCode: 404,
      code: "LIVE_CLASS_NOT_FOUND",
    });
  }

  // Legacy Jitsi records do not use Google Meet space provisioning.
  if (liveClass.provider !== "google_meet") {
    const hydratedJitsi = await populateLiveClassQuery(
      LiveClass.findOne({ _id: liveClass._id, instituteId }),
      instituteId
    ).lean();
    return serializeLiveClass(hydratedJitsi);
  }

  if (liveClass.status !== "Scheduled") {
    throw new LiveClassPolicyError(
      "Google Meet spaces can only be provisioned for Scheduled live classes.",
      {
        statusCode: 400,
        code: "PROVISIONING_REQUIRES_SCHEDULED_CLASS",
      }
    );
  }

  if (
    liveClass.googleMeet?.provisioningStatus === "ready" &&
    liveClass.googleMeet?.spaceName &&
    liveClass.googleMeet?.meetingUri
  ) {
    const hasPendingRemovals =
      Array.isArray(liveClass.googleMeet?.cohostRemovals) &&
      liveClass.googleMeet.cohostRemovals.length > 0;

    if (liveClass.googleMeet?.cohostSyncStatus === "synced" && !hasPendingRemovals) {
      const hydratedReady = await populateLiveClassQuery(
        LiveClass.findOne({ _id: liveClass._id, instituteId }),
        instituteId
      ).lean();
      return serializeLiveClass(hydratedReady);
    }

    const cohostTargets = await resolveGoogleMeetCohostTargets({
      instituteId,
      facultyId: liveClass.facultyId,
      conductorIds: liveClass.conductorIds,
    });

    let accessToken = prefetchedAccessToken;
    if (!accessToken) {
      try {
        ({ accessToken } = await getValidGoogleMeetAccessToken(
          { instituteId },
          { fetchImpl }
        ));
      } catch (error) {
        if (error instanceof GoogleOAuthError || error instanceof TokenCryptoError) {
          await LiveClass.findOneAndUpdate(
            {
              _id: liveClass._id,
              instituteId,
              "googleMeet.spaceName": liveClass.googleMeet.spaceName,
            },
            {
              $set: {
                "googleMeet.cohostSyncStatus": "failed",
                "googleMeet.cohostSyncUpdatedAt": new Date(),
                "googleMeet.cohostSyncErrorCode":
                  error.code || "GOOGLE_MEET_AUTH_ERROR",
                "googleMeet.cohostSyncErrorMessage": sanitizeCohostErrorMessage(
                  error.message,
                  "Google Meet authorization failed during co-host sync."
                ).slice(0, 500),
                updatedBy: user._id,
              },
            }
          );
          const hydratedFailed = await populateLiveClassQuery(
            LiveClass.findOne({ _id: liveClass._id, instituteId }),
            instituteId
          ).lean();
          return serializeLiveClass(hydratedFailed);
        }
        throw error;
      }
    }

    await syncGoogleMeetCohostsForClass({
      instituteId,
      liveClassId: liveClass._id,
      spaceName: liveClass.googleMeet.spaceName,
      existingGoogleMeet: liveClass.googleMeet,
      user,
      accessToken,
      targets: cohostTargets,
      fetchImpl,
      isRetry: true,
    });

    const hydratedSynced = await populateLiveClassQuery(
      LiveClass.findOne({ _id: liveClass._id, instituteId }),
      instituteId
    ).lean();
    return serializeLiveClass(hydratedSynced);
  }

  if (liveClass.googleMeet?.provisioningStatus === "unknown") {
    if (!allowRecovery) {
      throw new LiveClassPolicyError(
        "Previous Google Meet space creation had an uncertain outcome. An administrator must run explicit recovery after reviewing for orphaned meeting spaces.",
        {
          statusCode: 409,
          code: "GOOGLE_MEET_PROVISIONING_UNKNOWN",
        }
      );
    }

    if (user?.role !== "admin") {
      throw new LiveClassPolicyError(
        "Only an institute administrator can recover an uncertain Google Meet provisioning attempt.",
        {
          statusCode: 403,
          code: "ADMIN_RECOVERY_REQUIRED",
        }
      );
    }

    if (confirmOrphanRisk !== true) {
      throw new LiveClassPolicyError(
        "Explicitly confirm orphan space risk (confirmOrphanRisk: true) before recovering an uncertain provisioning attempt.",
        {
          statusCode: 400,
          code: "RECOVERY_CONFIRMATION_REQUIRED",
        }
      );
    }
  }

  const cohostTargets = await resolveGoogleMeetCohostTargets({
    instituteId,
    facultyId: liveClass.facultyId,
    conductorIds: liveClass.conductorIds,
  });

  let accessToken = prefetchedAccessToken;
  if (!accessToken) {
    try {
      ({ accessToken } = await getValidGoogleMeetAccessToken(
        { instituteId },
        { fetchImpl }
      ));
    } catch (error) {
      if (
        (error instanceof GoogleOAuthError || error instanceof TokenCryptoError) &&
        liveClass.googleMeet?.provisioningStatus !== "ready"
      ) {
        await LiveClass.findOneAndUpdate(
          {
            _id: liveClass._id,
            instituteId,
            provider: "google_meet",
            "googleMeet.spaceName": { $exists: false },
            "googleMeet.provisioningStatus": { $in: ["not_started", "failed", "unknown"] },
          },
          {
            $set: {
              "googleMeet.provisioningStatus": "failed",
              "googleMeet.lastErrorCode": error.code || "GOOGLE_MEET_AUTH_ERROR",
              "googleMeet.lastErrorMessage": error.message,
              updatedBy: user._id,
            },
          }
        );
      }
      throw error;
    }
  }

  const now = new Date();
  const requestId = `gm_req_${crypto.randomUUID()}`;
  const lockExpiresAt = new Date(now.getTime() + PROVISION_LOCK_TTL_MS);
  const allowedStatuses = allowRecovery
    ? ["not_started", "failed", "unknown"]
    : ["not_started", "failed"];

  let locked = await LiveClass.findOneAndUpdate(
    {
      _id: liveClass._id,
      instituteId,
      provider: "google_meet",
      status: "Scheduled",
      "googleMeet.spaceName": { $exists: false },
      $or: [
        { "googleMeet.provisioningStatus": { $in: allowedStatuses } },
        { "googleMeet.provisioningStatus": { $exists: false } },
      ],
    },
    {
      $set: {
        "googleMeet.provisioningStatus": "pending",
        "googleMeet.provisionRequestId": requestId,
        "googleMeet.lockExpiresAt": lockExpiresAt,
        "googleMeet.lastErrorCode": "",
        "googleMeet.lastErrorMessage": "",
        updatedBy: user._id,
      },
    },
    { new: true }
  ).select("+googleMeet.meetingUri");

  if (!locked) {
    const latest = await LiveClass.findOne({
      _id: liveClass._id,
      instituteId,
    }).select("+googleMeet.meetingUri");

    if (
      latest?.googleMeet?.provisioningStatus === "ready" &&
      latest?.googleMeet?.spaceName &&
      latest?.googleMeet?.meetingUri
    ) {
      const hydratedReady = await populateLiveClassQuery(
        LiveClass.findOne({ _id: latest._id, instituteId }),
        instituteId
      ).lean();
      return serializeLiveClass(hydratedReady);
    }

    if (latest?.googleMeet?.provisioningStatus === "unknown") {
      throw new LiveClassPolicyError(
        "Previous Google Meet space creation had an uncertain outcome. Explicit administrator recovery is required.",
        {
          statusCode: 409,
          code: "GOOGLE_MEET_PROVISIONING_UNKNOWN",
        }
      );
    }

    if (latest?.googleMeet?.provisioningStatus === "pending") {
      const lockExpiryMs = latest.googleMeet.lockExpiresAt
        ? new Date(latest.googleMeet.lockExpiresAt).getTime()
        : 0;

      if (lockExpiryMs > now.getTime()) {
        throw new LiveClassPolicyError(
          "Meeting space creation is already in progress. Please wait and check status.",
          {
            statusCode: 409,
            code: "MEETING_PROVISIONING_IN_PROGRESS",
          }
        );
      }

      // Expired pending lock (e.g., server restarted mid-flight).
      // Never blindly retry; require explicit admin recovery.
      if (!allowRecovery) {
        await LiveClass.findOneAndUpdate(
          {
            _id: latest._id,
            instituteId,
            "googleMeet.provisioningStatus": "pending",
            "googleMeet.provisionRequestId":
              latest.googleMeet.provisionRequestId,
          },
          {
            $set: {
              "googleMeet.provisioningStatus": "unknown",
              "googleMeet.lockExpiresAt": null,
              "googleMeet.lastErrorCode": "GOOGLE_MEET_PROVISIONING_UNKNOWN",
              "googleMeet.lastErrorMessage":
                "Previous space creation did not complete before lock expiry. Administrator recovery is required.",
              updatedBy: user._id,
            },
          }
        );

        throw new LiveClassPolicyError(
          "Previous space creation did not complete before lock expiry. Explicit administrator recovery is required.",
          {
            statusCode: 409,
            code: "GOOGLE_MEET_PROVISIONING_UNKNOWN",
          }
        );
      }

      if (user?.role !== "admin") {
        throw new LiveClassPolicyError(
          "Only an institute administrator can recover an interrupted Google Meet provisioning attempt.",
          {
            statusCode: 403,
            code: "ADMIN_RECOVERY_REQUIRED",
          }
        );
      }

      if (confirmOrphanRisk !== true) {
        throw new LiveClassPolicyError(
          "Explicitly confirm orphan space risk (confirmOrphanRisk: true) before recovering an interrupted provisioning attempt.",
          {
            statusCode: 400,
            code: "RECOVERY_CONFIRMATION_REQUIRED",
          }
        );
      }

      locked = await LiveClass.findOneAndUpdate(
        {
          _id: latest._id,
          instituteId,
          provider: "google_meet",
          status: "Scheduled",
          "googleMeet.spaceName": { $exists: false },
          "googleMeet.provisioningStatus": "pending",
          "googleMeet.provisionRequestId":
            latest.googleMeet.provisionRequestId,
        },
        {
          $set: {
            "googleMeet.provisioningStatus": "pending",
            "googleMeet.provisionRequestId": requestId,
            "googleMeet.lockExpiresAt": lockExpiresAt,
            "googleMeet.lastErrorCode": "",
            "googleMeet.lastErrorMessage": "",
            updatedBy: user._id,
          },
        },
        { new: true }
      ).select("+googleMeet.meetingUri");

      if (!locked) {
        throw new LiveClassPolicyError(
          "Meeting space creation is already in progress.",
          {
            statusCode: 409,
            code: "MEETING_PROVISIONING_IN_PROGRESS",
          }
        );
      }
    } else {
      throw new LiveClassPolicyError(
        "Unable to acquire Google Meet provisioning lock.",
        {
          statusCode: 409,
          code: "MEETING_PROVISIONING_LOCK_FAILED",
        }
      );
    }
  }

  const providerAdapter = getLiveClassProviderAdapter("google_meet");

  let space;
  try {
    space = await providerAdapter.provisionSpace(
      { accessToken, accessType },
      { fetchImpl }
    );
  } catch (error) {
    const isUncertain =
      error instanceof GoogleMeetClientError &&
      error.outcomeCertainty === "uncertain";

    await LiveClass.findOneAndUpdate(
      {
        _id: liveClass._id,
        instituteId,
        "googleMeet.provisionRequestId": requestId,
      },
      {
        $set: {
          "googleMeet.provisioningStatus": isUncertain ? "unknown" : "failed",
          "googleMeet.lockExpiresAt": null,
          "googleMeet.lastErrorCode":
            error.code ||
            (isUncertain
              ? "GOOGLE_MEET_PROVISIONING_UNKNOWN"
              : "GOOGLE_MEET_PROVISIONING_FAILED"),
          "googleMeet.lastErrorMessage": String(
            error.message || "Google Meet provisioning failed."
          ).slice(0, 500),
          updatedBy: user._id,
        },
      }
    );

    throw error;
  }

  const pendingCohosts = cohostTargets.map((target) => ({
    userId: target.userId,
    email: target.email,
    memberName: "",
    role: "COHOST",
    status: "pending",
    lastErrorCode: "",
    lastErrorMessage: "",
    lastAttemptAt: null,
    assignedAt: null,
  }));

  await LiveClass.findOneAndUpdate(
    {
      _id: liveClass._id,
      instituteId,
      "googleMeet.provisionRequestId": requestId,
    },
    {
      $set: {
        "googleMeet.spaceName": space.spaceName,
        "googleMeet.meetingUri": space.meetingUri,
        "googleMeet.meetingCode": space.meetingCode || "",
        "googleMeet.accessType": space.accessType || "",
        "googleMeet.provisioningStatus": "ready",
        "googleMeet.provisionedAt": new Date(),
        "googleMeet.provisionedBy": user._id,
        "googleMeet.lockExpiresAt": null,
        "googleMeet.lastErrorCode": "",
        "googleMeet.lastErrorMessage": "",
        "googleMeet.cohostSyncStatus": "pending",
        "googleMeet.cohostSyncUpdatedAt": new Date(),
        "googleMeet.cohostSyncErrorCode": "",
        "googleMeet.cohostSyncErrorMessage": "",
        "googleMeet.cohosts": pendingCohosts,
        updatedBy: user._id,
      },
    }
  );

  await syncGoogleMeetCohostsForClass({
    instituteId,
    liveClassId: liveClass._id,
    spaceName: space.spaceName,
    existingGoogleMeet: { cohosts: pendingCohosts },
    user,
    accessToken,
    targets: cohostTargets,
    fetchImpl,
    isRetry: false,
  });

  const hydrated = await populateLiveClassQuery(
    LiveClass.findOne({ _id: liveClass._id, instituteId }),
    instituteId
  ).lean();

  return serializeLiveClass(hydrated);
};

export const createLiveClassService = async (
  { instituteId, user, payload = {} },
  { fetchImpl = fetch } = {}
) => {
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

  const courseSelection = normalizeCourseSelection({ payload });

  const batch_id =
    normalizeOptionalObjectId(payload.batch_id, {
      fieldName: "batch_id",
      errorCode: "INVALID_BATCH_ID",
    }) ?? null;

  if (Array.isArray(payload.subject_id)) {
    throw new LiveClassPolicyError("Only a single subject_id is supported.", {
      statusCode: 400,
      code: "INVALID_SUBJECT_ID",
    });
  }

  const subject_id =
    normalizeOptionalObjectId(payload.subject_id, {
      fieldName: "subject_id",
      errorCode: "INVALID_SUBJECT_ID",
    }) ?? null;

  const conductorSelection = resolveAssignedConductors({
    user,
    payload,
  });

  const audienceSelection = normalizeAudiencePayload({ payload });

  const references = await validateLiveClassReferences({
    instituteId,
    course_id: courseSelection.course_id,
    courseIds: courseSelection.courseIds,
    subject_id,
    batch_id,
    facultyId: conductorSelection.facultyId,
    conductorIds: conductorSelection.effectiveConductorIds,
    audience: audienceSelection.audience,
  });

  await resolveGoogleMeetCohostTargets({
    instituteId,
    conductors: references.conductors,
  });

  let prefetchedAccessToken = "";
  if (requestedStatus === "Scheduled") {
    await checkScheduleConflicts({
      instituteId,
      facultyId: conductorSelection.facultyId,
      conductorIds: conductorSelection.effectiveConductorIds,
      batch_id,
      scheduledStartAt,
      scheduledEndAt,
    });

    // Fail before creating the class if Google Meet is disconnected or revoked.
    ({ accessToken: prefetchedAccessToken } = await getValidGoogleMeetAccessToken(
      { instituteId },
      { fetchImpl }
    ));
  }

  // Always select the server-side default provider (Google Meet) for new classes.
  const providerAdapter = getLiveClassProviderAdapter(DEFAULT_LIVE_CLASS_PROVIDER);
  const roomDescriptor = providerAdapter.generateRoomDescriptor({
    instituteId,
    courseId:
      courseSelection.course_id || courseSelection.courseIds[0] || "unscoped",
    batchId: batch_id || "unscoped",
  });

  const createDoc = {
    instituteId,
    title,
    description,
    course_id: courseSelection.course_id,
    courseIds: courseSelection.courseIds,
    subject_id,
    batch_id,
    facultyId: conductorSelection.facultyId,
    conductorIds: conductorSelection.conductorIds,
    scheduledStartAt,
    scheduledEndAt,
    status: requestedStatus,
    provider: roomDescriptor.provider,
    providerRoomId: roomDescriptor.providerRoomId,
    providerMetadata: roomDescriptor.providerMetadata,
    googleMeet: roomDescriptor.googleMeet,
    createdBy: user._id,
    updatedBy: user._id,
  };

  if (audienceSelection.audience !== undefined) {
    createDoc.audience = audienceSelection.audience;
  }

  const created = await LiveClass.create(createDoc);

  if (requestedStatus === "Scheduled") {
    return provisionGoogleMeetSpaceForClass(
      { instituteId, liveClassId: created._id, user, prefetchedAccessToken },
      { fetchImpl }
    );
  }

  const hydrated = await populateLiveClassQuery(
    LiveClass.findOne({ _id: created._id, instituteId }),
    instituteId
  ).lean();

  return serializeLiveClass(hydrated);
};

export const updateLiveClassService = async (
  { instituteId, user, liveClassId, payload = {} },
  { fetchImpl = fetch } = {}
) => {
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

  const courseSelection = normalizeCourseSelection({
    payload,
    existing: liveClass,
  });

  const nextBatchId =
    payload.batch_id !== undefined
      ? (normalizeOptionalObjectId(payload.batch_id, {
          fieldName: "batch_id",
          errorCode: "INVALID_BATCH_ID",
        }) ?? null)
      : liveClass.batch_id;

  let nextSubjectId = liveClass.subject_id;
  if (payload.subject_id !== undefined) {
    if (Array.isArray(payload.subject_id)) {
      throw new LiveClassPolicyError("Only a single subject_id is supported.", {
        statusCode: 400,
        code: "INVALID_SUBJECT_ID",
      });
    }
    nextSubjectId =
      normalizeOptionalObjectId(payload.subject_id, {
        fieldName: "subject_id",
        errorCode: "INVALID_SUBJECT_ID",
      }) ?? null;
  }

  const conductorSelection = resolveAssignedConductors({
    user,
    payload,
    existing: liveClass,
    isUpdate: true,
  });

  const audienceSelection = normalizeAudiencePayload({
    payload,
    existingAudience: liveClass.audience,
  });

  const references = await validateLiveClassReferences({
    instituteId,
    course_id: courseSelection.course_id,
    courseIds: courseSelection.effectiveCourseIds,
    subject_id: nextSubjectId,
    batch_id: nextBatchId,
    facultyId: conductorSelection.facultyId,
    conductorIds: conductorSelection.effectiveConductorIds,
    audience: audienceSelection.audience,
  });

  let validatedCohostTargets = [];
  if (
    liveClass.provider === "google_meet" &&
    (conductorSelection.modified || nextStatus === "Scheduled")
  ) {
    validatedCohostTargets = await resolveGoogleMeetCohostTargets({
      instituteId,
      conductors: references.conductors,
    });
  }

  let prefetchedAccessToken = "";
  if (nextStatus === "Scheduled") {
    await checkScheduleConflicts({
      instituteId,
      facultyId: conductorSelection.facultyId,
      conductorIds: conductorSelection.effectiveConductorIds,
      batch_id: nextBatchId,
      scheduledStartAt,
      scheduledEndAt,
      excludeLiveClassId: liveClass._id,
    });

    if (
      liveClass.status === "Draft" &&
      liveClass.provider === "google_meet" &&
      liveClass.googleMeet?.provisioningStatus !== "ready"
    ) {
      ({ accessToken: prefetchedAccessToken } = await getValidGoogleMeetAccessToken(
        { instituteId },
        { fetchImpl }
      ));
    }
  }

  const wasDraft = liveClass.status === "Draft";
  const previousConductorSet = new Set(
    [liveClass.facultyId, ...(liveClass.conductorIds || [])]
      .filter(Boolean)
      .map((id) => String(id))
  );
  const previousCohostEmails = Array.from(
    new Set(
      (liveClass.googleMeet?.cohosts || [])
        .map((c) => (typeof c?.email === "string" ? c.email.trim().toLowerCase() : ""))
        .filter(Boolean)
    )
  );

  liveClass.title = title;
  liveClass.description = description;
  if (courseSelection.modified) {
    liveClass.course_id = courseSelection.course_id;
    liveClass.courseIds = courseSelection.courseIds;
  }
  liveClass.subject_id = nextSubjectId;
  liveClass.batch_id = nextBatchId;
  if (conductorSelection.modified) {
    liveClass.facultyId = conductorSelection.facultyId;
    liveClass.conductorIds = conductorSelection.conductorIds;
  }
  if (audienceSelection.modified) {
    liveClass.audience = audienceSelection.audience;
  }
  liveClass.scheduledStartAt = scheduledStartAt;
  liveClass.scheduledEndAt = scheduledEndAt;
  liveClass.status = nextStatus;
  liveClass.updatedBy = user._id;

  await liveClass.save();

  if (
    wasDraft &&
    nextStatus === "Scheduled" &&
    liveClass.provider === "google_meet"
  ) {
    return provisionGoogleMeetSpaceForClass(
      {
        instituteId,
        liveClassId: liveClass._id,
        user,
        prefetchedAccessToken,
      },
      { fetchImpl }
    );
  }

  if (
    !wasDraft &&
    nextStatus === "Scheduled" &&
    liveClass.provider === "google_meet" &&
    liveClass.googleMeet?.provisioningStatus === "ready" &&
    liveClass.googleMeet?.spaceName
  ) {
    const nextConductorIds = conductorSelection.effectiveConductorIds;
    const conductorIdsChanged =
      nextConductorIds.length !== previousConductorSet.size ||
      nextConductorIds.some((id) => !previousConductorSet.has(id));
    const desiredEmails = validatedCohostTargets.map((t) => t.email);
    const cohostEmailsChanged =
      previousCohostEmails.length > 0 &&
      (desiredEmails.length !== previousCohostEmails.length ||
        desiredEmails.some((email) => !previousCohostEmails.includes(email)));
    const hasUnfinishedSync =
      (Array.isArray(liveClass.googleMeet?.cohostRemovals) &&
        liveClass.googleMeet.cohostRemovals.length > 0) ||
      ["partial", "failed", "unknown", "pending"].includes(
        liveClass.googleMeet?.cohostSyncStatus
      );
    const isLegacyScheduledFacultyEdit =
      !hasLiveClassesAssignCohostsPermission(user) &&
      payload.conductorIds === undefined &&
      payload.facultyId !== undefined &&
      !payload.assignCohosts;

    if (
      !isLegacyScheduledFacultyEdit &&
      (conductorIdsChanged || cohostEmailsChanged || hasUnfinishedSync)
    ) {
      let syncToken = "";
      try {
        ({ accessToken: syncToken } = await getValidGoogleMeetAccessToken(
          { instituteId },
          { fetchImpl }
        ));
      } catch (error) {
        if (error instanceof GoogleOAuthError || error instanceof TokenCryptoError) {
          await LiveClass.findOneAndUpdate(
            {
              _id: liveClass._id,
              instituteId,
              "googleMeet.spaceName": liveClass.googleMeet.spaceName,
            },
            {
              $set: {
                "googleMeet.cohostSyncStatus": "failed",
                "googleMeet.cohostSyncUpdatedAt": new Date(),
                "googleMeet.cohostSyncErrorCode":
                  error.code || "GOOGLE_MEET_AUTH_ERROR",
                "googleMeet.cohostSyncErrorMessage": sanitizeCohostErrorMessage(
                  error.message,
                  "Google Meet authorization failed during co-host sync."
                ).slice(0, 500),
                updatedBy: user._id,
              },
            }
          );
          const hydratedFailed = await populateLiveClassQuery(
            LiveClass.findOne({ _id: liveClass._id, instituteId }),
            instituteId
          ).lean();
          return serializeLiveClass(hydratedFailed);
        }
        throw error;
      }

      await syncGoogleMeetCohostsForClass({
        instituteId,
        liveClassId: liveClass._id,
        spaceName: liveClass.googleMeet.spaceName,
        existingGoogleMeet: liveClass.googleMeet,
        user,
        accessToken: syncToken,
        targets: validatedCohostTargets,
        fetchImpl,
        isRetry: true,
        isConductorSync: true,
      });
    }
  }

  const hydrated = await populateLiveClassQuery(
    LiveClass.findOne({ _id: liveClass._id, instituteId }),
    instituteId
  ).lean();

  return serializeLiveClass(hydrated);
};

export const scheduleLiveClassService = async (
  { instituteId, user, liveClassId },
  { fetchImpl = fetch } = {}
) => {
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
    if (liveClass.provider === "google_meet") {
      return provisionGoogleMeetSpaceForClass(
        { instituteId, liveClassId: liveClass._id, user },
        { fetchImpl }
      );
    }

    const hydratedExisting = await populateLiveClassQuery(
      LiveClass.findOne({ _id: liveClass._id, instituteId }),
      instituteId
    ).lean();
    return serializeLiveClass(hydratedExisting);
  }

  assertValidLiveClassStatusTransition(liveClass.status, "Scheduled");

  parseUtcScheduleRange({
    scheduledStartAt: liveClass.scheduledStartAt,
    scheduledEndAt: liveClass.scheduledEndAt,
  });

  const references = await validateLiveClassReferences({
    instituteId,
    course_id: liveClass.course_id,
    courseIds: liveClass.courseIds,
    subject_id: liveClass.subject_id,
    batch_id: liveClass.batch_id,
    facultyId: liveClass.facultyId,
    conductorIds: liveClass.conductorIds,
    audience: liveClass.audience,
  });

  if (liveClass.provider === "google_meet") {
    await resolveGoogleMeetCohostTargets({
      instituteId,
      conductors: references.conductors,
    });
  }

  await checkScheduleConflicts({
    instituteId,
    facultyId: liveClass.facultyId,
    conductorIds: liveClass.conductorIds,
    batch_id: liveClass.batch_id,
    scheduledStartAt: liveClass.scheduledStartAt,
    scheduledEndAt: liveClass.scheduledEndAt,
    excludeLiveClassId: liveClass._id,
  });

  let prefetchedAccessToken = "";
  if (
    liveClass.provider === "google_meet" &&
    liveClass.googleMeet?.provisioningStatus !== "ready"
  ) {
    ({ accessToken: prefetchedAccessToken } = await getValidGoogleMeetAccessToken(
      { instituteId },
      { fetchImpl }
    ));
  }

  liveClass.status = "Scheduled";
  liveClass.updatedBy = user._id;
  await liveClass.save();

  if (liveClass.provider === "google_meet") {
    return provisionGoogleMeetSpaceForClass(
      { instituteId, liveClassId: liveClass._id, user, prefetchedAccessToken },
      { fetchImpl }
    );
  }

  const hydrated = await populateLiveClassQuery(
    LiveClass.findOne({ _id: liveClass._id, instituteId }),
    instituteId
  ).lean();

  return serializeLiveClass(hydrated);
};

export const retryLiveClassProvisioningService = async (
  { instituteId, user, liveClassId, confirmOrphanRisk = false },
  { fetchImpl = fetch } = {}
) => {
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
    requiredPermission: [
      PERMISSIONS.LIVE_CLASSES_MANAGE,
      PERMISSIONS.LIVE_CLASSES_ASSIGN_COHOSTS,
    ],
  });

  if (!access.allowed) {
    throw new LiveClassPolicyError(access.reason, {
      statusCode: 403,
      code: "LIVE_CLASS_ACCESS_DENIED",
    });
  }

  if (
    !hasLiveClassesManagePermission(user) &&
    (!isUserAssignedConductor({ user, liveClass }) ||
      liveClass.googleMeet?.provisioningStatus !== "ready")
  ) {
    throw new LiveClassPolicyError(
      "Only managers or assigned co-host delegators on a provisioned class can retry co-host synchronization.",
      {
        statusCode: 403,
        code: "LIVE_CLASS_ACCESS_DENIED",
      }
    );
  }

  const needsRecovery =
    liveClass.googleMeet?.provisioningStatus === "unknown" ||
    (liveClass.googleMeet?.provisioningStatus === "pending" &&
      liveClass.googleMeet?.lockExpiresAt &&
      new Date(liveClass.googleMeet.lockExpiresAt) <= new Date());

  return provisionGoogleMeetSpaceForClass(
    {
      instituteId,
      liveClassId: liveClass._id,
      user,
      allowRecovery: needsRecovery,
      confirmOrphanRisk,
    },
    { fetchImpl }
  );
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

const loadAuthorizedConductClass = async ({
  instituteId,
  user,
  liveClassId,
  selectMeetingUri = false,
}) => {
  if (!isValidObjectId(liveClassId)) {
    throw new LiveClassPolicyError("Invalid live class ID.", {
      statusCode: 400,
      code: "INVALID_LIVE_CLASS_ID",
    });
  }

  let query = LiveClass.findOne({ _id: liveClassId, instituteId });
  if (selectMeetingUri) {
    query = query.select("+googleMeet.meetingUri");
  }

  const liveClass = await query;

  if (!liveClass) {
    throw new LiveClassPolicyError("Live class not found.", {
      statusCode: 404,
      code: "LIVE_CLASS_NOT_FOUND",
    });
  }

  const access = canUserConductLiveClass({ user, liveClass });
  if (!access.allowed) {
    throw new LiveClassPolicyError(access.reason, {
      statusCode: 403,
      code: "LIVE_CLASS_ACCESS_DENIED",
    });
  }

  return liveClass;
};

const loadAuthorizedJoinClass = async ({
  instituteId,
  user,
  liveClassId,
  selectMeetingUri = false,
}) => {
  if (!isValidObjectId(liveClassId)) {
    throw new LiveClassPolicyError("Invalid live class ID.", {
      statusCode: 400,
      code: "INVALID_LIVE_CLASS_ID",
    });
  }

  let query = LiveClass.findOne({ _id: liveClassId, instituteId });
  if (selectMeetingUri) {
    query = query.select("+googleMeet.meetingUri");
  }

  const liveClass = await query;

  if (!liveClass) {
    throw new LiveClassPolicyError("Live class not found.", {
      statusCode: 404,
      code: "LIVE_CLASS_NOT_FOUND",
    });
  }

  const access = canUserJoinLiveClass({ user, liveClass });
  if (!access.allowed) {
    throw new LiveClassPolicyError(access.reason, {
      statusCode: 403,
      code: "LIVE_CLASS_ACCESS_DENIED",
    });
  }

  return {
    liveClass,
    joinedAs: access.joinRole || "faculty",
  };
};

const buildAuthorizedSessionResult = async ({
  instituteId,
  liveClass,
  user,
  action,
  alreadyLive,
  joinedAs = "faculty",
}) => {
  const adapter = getLiveClassProviderAdapter(liveClass.provider);
  const session = await adapter.buildJoinSession({
    liveClass,
    user,
    action,
  });

  const hydrated = await populateLiveClassQuery(
    LiveClass.findOne({ _id: liveClass._id, instituteId }),
    instituteId
  ).lean();

  return {
    liveClass: serializeLiveClass(hydrated),
    meetingSession: {
      provider: session.provider,
      launchMode: session.launchMode,
      meetingUri: session.meetingUri,
      accessType: session.accessType || "",
      joinedAs,
      alreadyLive,
    },
  };
};

const assertReadyGoogleMeetSessionClass = (liveClass) => {
  if (liveClass.provider !== "google_meet") {
    throw new LiveClassPolicyError(
      "Only Google Meet live classes support Phase 4D faculty start/join sessions.",
      {
        statusCode: 400,
        code: "UNSUPPORTED_PROVIDER_FOR_GOOGLE_MEET_SESSION",
      }
    );
  }

  if (
    liveClass.googleMeet?.provisioningStatus !== "ready" ||
    !liveClass.googleMeet?.spaceName ||
    !liveClass.googleMeet?.meetingUri
  ) {
    throw new LiveClassPolicyError(
      "Google Meet space is not provisioned yet. Provision or recover the meeting space first.",
      {
        statusCode: 409,
        code: "GOOGLE_MEET_NOT_PROVISIONED",
      }
    );
  }
};

export const startLiveClassService = async (
  { instituteId, user, liveClassId },
  { now = new Date() } = {}
) => {
  const liveClass = await loadAuthorizedConductClass({
    instituteId,
    user,
    liveClassId,
    selectMeetingUri: true,
  });

  if (liveClass.provider !== "google_meet") {
    throw new LiveClassPolicyError(
      "Only Google Meet live classes support starting via Google Meet.",
      {
        statusCode: 400,
        code: "UNSUPPORTED_PROVIDER_FOR_GOOGLE_MEET_SESSION",
      }
    );
  }

  if (liveClass.status === "Draft") {
    throw new LiveClassPolicyError(
      "Live class must be scheduled before it can be started.",
      {
        statusCode: 400,
        code: "LIVE_CLASS_NOT_SCHEDULED",
      }
    );
  }

  if (liveClass.status === "Completed") {
    throw new LiveClassPolicyError(
      "Completed live classes cannot be restarted.",
      {
        statusCode: 400,
        code: "LIVE_CLASS_ALREADY_COMPLETED",
      }
    );
  }

  if (liveClass.status === "Cancelled") {
    throw new LiveClassPolicyError(
      "Cancelled live classes cannot be started.",
      {
        statusCode: 400,
        code: "LIVE_CLASS_CANCELLED",
      }
    );
  }

  assertReadyGoogleMeetSessionClass(liveClass);

  // Safe rejoin response if the class is already Live (preserve original actualStartedAt).
  if (liveClass.status === "Live") {
    return buildAuthorizedSessionResult({
      instituteId,
      liveClass,
      user,
      action: "rejoin",
      alreadyLive: true,
    });
  }

  assertWithinLiveClassStartWindow({
    scheduledStartAt: liveClass.scheduledStartAt,
    scheduledEndAt: liveClass.scheduledEndAt,
    now,
  });

  const startedAt = now instanceof Date ? now : new Date(now);
  const updated = await LiveClass.findOneAndUpdate(
    {
      _id: liveClass._id,
      instituteId,
      provider: "google_meet",
      status: "Scheduled",
      "googleMeet.provisioningStatus": "ready",
      "googleMeet.spaceName": { $exists: true, $ne: "" },
    },
    {
      $set: {
        status: "Live",
        actualStartedAt: startedAt,
        updatedBy: user._id,
      },
    },
    { new: true }
  ).select("+googleMeet.meetingUri");

  if (!updated) {
    const latest = await LiveClass.findOne({
      _id: liveClass._id,
      instituteId,
    }).select("+googleMeet.meetingUri");

    if (latest?.status === "Live") {
      assertReadyGoogleMeetSessionClass(latest);
      return buildAuthorizedSessionResult({
        instituteId,
        liveClass: latest,
        user,
        action: "rejoin",
        alreadyLive: true,
      });
    }

    if (latest?.status === "Completed") {
      throw new LiveClassPolicyError(
        "Completed live classes cannot be restarted.",
        {
          statusCode: 400,
          code: "LIVE_CLASS_ALREADY_COMPLETED",
        }
      );
    }

    throw new LiveClassPolicyError(
      "Unable to start this live class right now. Please refresh and try again.",
      {
        statusCode: 409,
        code: "LIVE_CLASS_START_CONFLICT",
      }
    );
  }

  return buildAuthorizedSessionResult({
    instituteId,
    liveClass: updated,
    user,
    action: "start",
    alreadyLive: false,
  });
};

export const joinLiveClassService = async ({
  instituteId,
  user,
  liveClassId,
}) => {
  const { liveClass, joinedAs } = await loadAuthorizedJoinClass({
    instituteId,
    user,
    liveClassId,
    selectMeetingUri: true,
  });

  if (liveClass.provider !== "google_meet") {
    throw new LiveClassPolicyError(
      "Only Google Meet live classes support joining via Google Meet.",
      {
        statusCode: 400,
        code: "UNSUPPORTED_PROVIDER_FOR_GOOGLE_MEET_SESSION",
      }
    );
  }

  if (liveClass.status === "Completed") {
    throw new LiveClassPolicyError("Completed live classes cannot be joined.", {
      statusCode: 400,
      code: "LIVE_CLASS_ALREADY_COMPLETED",
    });
  }

  if (liveClass.status === "Cancelled") {
    throw new LiveClassPolicyError("Cancelled live classes cannot be joined.", {
      statusCode: 400,
      code: "LIVE_CLASS_CANCELLED",
    });
  }

  if (liveClass.status !== "Live") {
    throw new LiveClassPolicyError(
      "Live class must be started before faculty can join it.",
      {
        statusCode: 409,
        code: "LIVE_CLASS_NOT_LIVE",
      }
    );
  }

  assertReadyGoogleMeetSessionClass(liveClass);

  return buildAuthorizedSessionResult({
    instituteId,
    liveClass,
    user,
    action: "join",
    alreadyLive: true,
    joinedAs,
  });
};

export const endLiveClassService = async (
  { instituteId, user, liveClassId },
  { now = new Date() } = {}
) => {
  const liveClass = await loadAuthorizedConductClass({
    instituteId,
    user,
    liveClassId,
    selectMeetingUri: false,
  });

  if (liveClass.status === "Completed") {
    throw new LiveClassPolicyError(
      "This live class has already been completed.",
      {
        statusCode: 409,
        code: "LIVE_CLASS_ALREADY_COMPLETED",
      }
    );
  }

  if (liveClass.status === "Scheduled") {
    throw new LiveClassPolicyError(
      "Cannot end a Scheduled live class that has not started yet. Cancel it instead if it will not take place.",
      {
        statusCode: 409,
        code: "LIVE_CLASS_NOT_LIVE",
      }
    );
  }

  if (liveClass.status !== "Live") {
    throw new LiveClassPolicyError(
      `Only Live classes can be ended (current status: "${liveClass.status}").`,
      {
        statusCode: 400,
        code: "LIVE_CLASS_NOT_LIVE",
      }
    );
  }

  const endedAt = now instanceof Date ? now : new Date(now);
  const updated = await LiveClass.findOneAndUpdate(
    {
      _id: liveClass._id,
      instituteId,
      status: "Live",
    },
    {
      $set: {
        status: "Completed",
        actualEndedAt: endedAt,
        updatedBy: user._id,
      },
    },
    { new: true }
  );

  if (!updated) {
    throw new LiveClassPolicyError(
      "This live class has already been ended or changed state.",
      {
        statusCode: 409,
        code: "LIVE_CLASS_ALREADY_COMPLETED",
      }
    );
  }

  const hydrated = await populateLiveClassQuery(
    LiveClass.findOne({ _id: updated._id, instituteId }),
    instituteId
  ).lean();

  return serializeLiveClass(hydrated);
};

// ==========================================
// STUDENT PORTAL READ-ONLY SERVICES (Phase 5)
// ==========================================

export const STUDENT_VISIBLE_LIVE_CLASS_STATUSES = Object.freeze([
  "Scheduled",
  "Live",
  "Completed",
]);

const STUDENT_LIVE_CLASS_PROJECTION =
  "_id title description course_id courseIds subject_id batch_id facultyId conductorIds scheduledStartAt scheduledEndAt actualStartedAt actualEndedAt status provider createdAt updatedAt";

const populateStudentLiveClassQuery = (query, instituteId) =>
  query
    .select(STUDENT_LIVE_CLASS_PROJECTION)
    .populate({
      path: "course_id",
      select: "courseTitle courseType",
      match: { instituteId },
    })
    .populate({
      path: "courseIds",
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
      select: "name role",
      match: { instituteId },
    })
    .populate({
      path: "conductorIds",
      select: "name role",
      match: { instituteId },
    });

export const serializeStudentLiveClass = (item) => {
  if (!item) return null;

  const courses = (Array.isArray(item.courseIds) ? item.courseIds : [])
    .filter(Boolean)
    .map((course) => ({
      id: String(course._id || course),
      title: course.courseTitle || "",
      type: course.courseType || "",
    }));

  const conductors = (Array.isArray(item.conductorIds) ? item.conductorIds : [])
    .filter(Boolean)
    .map((conductor) => ({
      id: String(conductor._id || conductor),
      name: conductor.name || "",
      role: conductor.role || "",
    }));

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
    courseIds: courses.map((course) => course.id),
    courses,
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
          role: item.facultyId.role || "",
        }
      : null,
    conductorIds: conductors.map((conductor) => conductor.id),
    conductors,
    canJoin: Boolean(item.status === "Live" && item.provider === "google_meet"),
    scheduledStartAt: item.scheduledStartAt,
    scheduledEndAt: item.scheduledEndAt,
    actualStartedAt: item.actualStartedAt || null,
    actualEndedAt: item.actualEndedAt || null,
    status: item.status,
    provider: item.provider,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
};

const buildStudentEligibilityFilter = ({
  instituteId,
  studentId,
  admissions,
}) => ({
  instituteId,
  status: { $in: STUDENT_VISIBLE_LIVE_CLASS_STATUSES },
  ...buildStudentAudienceFilter({ studentId, admissions }),
});

const computeStudentLiveClassSummary = async ({
  instituteId,
  studentId,
  admissions,
}) => {
  const baseFilter = buildStudentEligibilityFilter({
    instituteId,
    studentId,
    admissions,
  });

  const grouped = await LiveClass.aggregate([
    { $match: baseFilter },
    {
      $group: {
        _id: "$status",
        count: { $sum: 1 },
      },
    },
  ]);

  const counts = new Map(
    grouped.map((entry) => [entry._id, Number(entry.count) || 0])
  );

  const live = counts.get("Live") || 0;
  const upcoming = counts.get("Scheduled") || 0;
  const completed = counts.get("Completed") || 0;

  return {
    live,
    upcoming,
    completed,
    total: live + upcoming + completed,
  };
};

export const getStudentLiveClassSummaryService = async ({
  instituteId,
  user,
}) => {
  const { student, admissions } = await resolveActiveStudentAdmissionPairs({
    instituteId,
    user,
  });

  return computeStudentLiveClassSummary({
    instituteId,
    studentId: student._id,
    admissions,
  });
};

export const listStudentLiveClassesService = async ({
  instituteId,
  user,
  query = {},
}) => {
  const { student, admissions } = await resolveActiveStudentAdmissionPairs({
    instituteId,
    user,
  });

  const {
    search = "",
    status = "",
    date = "",
    dateFrom = "",
    dateTo = "",
    page = 1,
    limit = 10,
  } = query;

  const currentPage = Math.max(1, Number(page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(limit) || 10));
  const skip = (currentPage - 1) * pageSize;

  const filter = buildStudentEligibilityFilter({
    instituteId,
    studentId: student._id,
    admissions,
  });

  if (status) {
    if (!STUDENT_VISIBLE_LIVE_CLASS_STATUSES.includes(status)) {
      throw new LiveClassPolicyError("Invalid student live class status filter.", {
        statusCode: 400,
        code: "INVALID_STATUS_FILTER",
      });
    }
    filter.status = status;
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
    populateStudentLiveClassQuery(
      LiveClass.find(filter)
        .sort({ scheduledStartAt: 1, createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(pageSize),
      instituteId
    ).lean(),
    LiveClass.countDocuments(filter),
    computeStudentLiveClassSummary({
      instituteId,
      studentId: student._id,
      admissions,
    }),
  ]);

  return {
    liveClasses: items.map(serializeStudentLiveClass),
    pagination: {
      total,
      page: currentPage,
      limit: pageSize,
      totalPages: Math.ceil(total / pageSize),
    },
    summary,
  };
};

export const getStudentLiveClassByIdService = async ({
  instituteId,
  user,
  liveClassId,
}) => {
  await assertStudentEligibleForLiveClass({
    instituteId,
    user,
    liveClassId,
  });

  const liveClass = await populateStudentLiveClassQuery(
    LiveClass.findOne({
      _id: liveClassId,
      instituteId,
      status: { $in: STUDENT_VISIBLE_LIVE_CLASS_STATUSES },
    }),
    instituteId
  ).lean();

  if (!liveClass) {
    throw new LiveClassPolicyError("Live class not found.", {
      statusCode: 404,
      code: "LIVE_CLASS_NOT_FOUND",
    });
  }

  return serializeStudentLiveClass(liveClass);
};

export const joinStudentLiveClassService = async ({
  instituteId,
  user,
  liveClassId,
}) => {
  await assertStudentEligibleForLiveClass({
    instituteId,
    user,
    liveClassId,
  });

  const liveClass = await LiveClass.findOne({
    _id: liveClassId,
    instituteId,
  }).select("+googleMeet.meetingUri");

  if (!liveClass) {
    throw new LiveClassPolicyError("Live class not found.", {
      statusCode: 404,
      code: "LIVE_CLASS_NOT_FOUND",
    });
  }

  if (liveClass.status === "Completed") {
    throw new LiveClassPolicyError(
      "This live class has already ended and can no longer be joined.",
      {
        statusCode: 400,
        code: "LIVE_CLASS_ALREADY_COMPLETED",
      }
    );
  }

  if (liveClass.status === "Cancelled" || liveClass.status === "Draft") {
    throw new LiveClassPolicyError(
      "This live class is not available to students.",
      {
        statusCode: 403,
        code: "LIVE_CLASS_NOT_ACCESSIBLE",
      }
    );
  }

  if (liveClass.status !== "Live") {
    throw new LiveClassPolicyError(
      "This class has not started yet. You can join once the faculty starts the live session.",
      {
        statusCode: 409,
        code: "LIVE_CLASS_NOT_LIVE",
      }
    );
  }

  if (liveClass.provider !== "google_meet") {
    throw new LiveClassPolicyError(
      "This live class does not support Google Meet student join.",
      {
        statusCode: 400,
        code: "UNSUPPORTED_PROVIDER_FOR_GOOGLE_MEET_SESSION",
      }
    );
  }

  const adapter = getLiveClassProviderAdapter(liveClass.provider);
  const session = await adapter.buildJoinSession({
    liveClass,
    user,
    action: "student_join",
  });

  const hydrated = await populateStudentLiveClassQuery(
    LiveClass.findOne({
      _id: liveClass._id,
      instituteId,
      status: "Live",
    }),
    instituteId
  ).lean();

  if (!hydrated) {
    throw new LiveClassPolicyError(
      "This live class is no longer active.",
      {
        statusCode: 409,
        code: "LIVE_CLASS_NOT_LIVE",
      }
    );
  }

  return {
    liveClass: serializeStudentLiveClass(hydrated),
    meetingSession: {
      provider: session.provider,
      launchMode: session.launchMode,
      meetingUri: session.meetingUri,
      joinedAs: "student",
    },
  };
};
