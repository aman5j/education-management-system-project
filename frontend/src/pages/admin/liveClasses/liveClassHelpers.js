import { hasPermission } from "../../../utils/permissions.js";

export const EMPTY_LIVE_CLASS_FORM = {
  title: "",
  description: "",
  courseIds: [],
  subject_id: "",
  batch_id: "",
  conductorIds: [],
  studentMode: "all",
  studentIds: [],
  facultyMode: "none",
  facultyIds: [],
  scheduledStartAt: "",
  scheduledEndAt: "",
};

export const STUDENT_AUDIENCE_MODE_OPTIONS = [
  {
    value: "all",
    label: "All active students",
    description: "Every active student in the institute can view and join.",
  },
  {
    value: "selected",
    label: "Selected students",
    description: "Search and choose specific active, admitted students.",
  },
  {
    value: "academic",
    label: "Academic audience",
    description:
      "Target students with an active admission in the selected courses and/or batch.",
  },
];

export const FACULTY_AUDIENCE_MODE_OPTIONS = [
  {
    value: "none",
    label: "None",
    description: "Only assigned conductors can join.",
  },
  {
    value: "all",
    label: "All eligible faculty/staff",
    description: "Active staff with join permission can attend (read-only join).",
  },
  {
    value: "selected",
    label: "Selected faculty/staff",
    description: "Invite specific faculty/staff as attendees (never conductors).",
  },
];

export const DEFAULT_LIVE_CLASS_SUMMARY = {
  total: 0,
  upcoming: 0,
  live: 0,
  completed: 0,
  cancelled: 0,
  draft: 0,
};

export const DEFAULT_PAGINATION = {
  total: 0,
  page: 1,
  limit: 10,
  totalPages: 0,
};

export const getResponseData = (response) =>
  response?.data?.data ?? response?.data ?? {};

export const getId = (item) => String(item?._id || item?.id || item || "");

export const uniqueIds = (values = []) => {
  const seen = new Set();
  const result = [];
  for (const val of values) {
    const id = getId(val).trim();
    if (id && !seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
};

export const getEffectiveCourseIds = (item) => {
  if (!item) return [];
  const list = Array.isArray(item.courseIds)
    ? uniqueIds(item.courseIds)
    : Array.isArray(item.courses)
      ? uniqueIds(item.courses)
      : [];
  if (list.length > 0) return list;

  const legacyId = getId(item.course?.id || item.course_id);
  return legacyId ? [legacyId] : [];
};

export const getEffectiveConductorIds = (item) => {
  if (!item) return [];
  const list = Array.isArray(item.conductorIds)
    ? uniqueIds(item.conductorIds)
    : Array.isArray(item.conductors)
      ? uniqueIds(item.conductors)
      : [];
  const primaryId = getId(item.faculty?.id || item.facultyId);
  return uniqueIds([primaryId, ...list].filter(Boolean));
};

export const buildFormStateFromLiveClass = (
  editingClass,
  {
    canAssignOthers = false,
    canAssignCohosts = undefined,
    currentUserId = "",
    facultyOptions = [],
  } = {}
) => {
  const canDelegateConductors =
    canAssignCohosts === undefined
      ? canAssignOthers
      : Boolean(canAssignCohosts);

  if (editingClass) {
    const courseIds = getEffectiveCourseIds(editingClass);
    const conductorIds = getEffectiveConductorIds(editingClass);
    const hasAudience = Boolean(editingClass.audience);

    return {
      title: editingClass.title || "",
      description: editingClass.description || "",
      courseIds,
      subject_id: getId(editingClass.subject?.id || editingClass.subject_id),
      batch_id: getId(editingClass.batch?.id || editingClass.batch_id),
      conductorIds,
      studentMode: hasAudience ? editingClass.audience.studentMode || "" : "",
      studentIds: hasAudience
        ? uniqueIds(editingClass.audience.studentIds || [])
        : [],
      facultyMode: hasAudience ? editingClass.audience.facultyMode || "" : "",
      facultyIds: hasAudience
        ? uniqueIds(editingClass.audience.facultyIds || [])
        : [],
      scheduledStartAt: toDateTimeLocal(editingClass.scheduledStartAt),
      scheduledEndAt: toDateTimeLocal(editingClass.scheduledEndAt),
    };
  }

  const selfId = currentUserId ? String(currentUserId) : "";
  const defaultConductorIds = !canDelegateConductors
    ? selfId
      ? [selfId]
      : facultyOptions[0]?.id
        ? [String(facultyOptions[0].id)]
        : []
    : selfId && facultyOptions.some((f) => String(f.id) === selfId)
      ? [selfId]
      : facultyOptions.length === 1
        ? [String(facultyOptions[0].id)]
        : [];

  return {
    ...EMPTY_LIVE_CLASS_FORM,
    conductorIds: defaultConductorIds,
  };
};

export const getAvailableSubjectOptions = (
  courses = [],
  selectedCourseIds = [],
  editingClass = null
) => {
  const selectedSet = new Set(uniqueIds(selectedCourseIds));
  const sourceCourses =
    selectedSet.size > 0
      ? courses.filter((course) => selectedSet.has(getId(course)))
      : courses.filter((course) => course?.status !== "Archived");

  const map = new Map();
  for (const course of sourceCourses) {
    const list = Array.isArray(course?.subjects) ? course.subjects : [];
    for (const subject of list) {
      if (!subject) continue;
      if (subject.status && subject.status !== "Active") continue;
      const id = getId(subject);
      if (id && !map.has(id)) {
        map.set(id, subject);
      }
    }
  }

  if (
    editingClass?.subject?.id &&
    !map.has(String(editingClass.subject.id)) &&
    selectedSet.size === 0
  ) {
    map.set(String(editingClass.subject.id), {
      _id: editingClass.subject.id,
      id: editingClass.subject.id,
      subjectName: editingClass.subject.name || "Selected Subject",
      subjectCode: editingClass.subject.code || "",
      status: "Active",
    });
  }

  return Array.from(map.values());
};

export const getAvailableBatchOptions = (
  allBatches = [],
  selectedCourseIds = [],
  editingClass = null
) => {
  const selectedSet = new Set(uniqueIds(selectedCourseIds));
  const editingBatchId = getId(editingClass?.batch?.id || editingClass?.batch_id);

  return allBatches.filter((batch) => {
    const batchId = getId(batch);
    if (batch?.status === "Closed" && batchId !== editingBatchId) {
      return false;
    }
    if (selectedSet.size === 0) return true;
    return selectedSet.has(getId(batch.course_id));
  });
};

export const reconcileCourseDependentSelections = ({
  nextCourseIds = [],
  courses = [],
  allBatches = [],
  currentSubjectId = "",
  currentBatchId = "",
  editingClass = null,
}) => {
  const normalizedCourseIds = uniqueIds(nextCourseIds);
  if (normalizedCourseIds.length === 0) {
    return {
      subject_id: currentSubjectId,
      batch_id: currentBatchId,
    };
  }

  const nextSubjects = getAvailableSubjectOptions(
    courses,
    normalizedCourseIds,
    editingClass
  );
  const nextBatches = getAvailableBatchOptions(
    allBatches,
    normalizedCourseIds,
    editingClass
  );

  const subjectValid = nextSubjects.some(
    (subject) => getId(subject) === String(currentSubjectId)
  );
  const batchValid = nextBatches.some(
    (batch) => getId(batch) === String(currentBatchId)
  );

  return {
    subject_id: subjectValid ? currentSubjectId : "",
    batch_id: batchValid ? currentBatchId : "",
  };
};

export const validateAndBuildLiveClassPayload = (
  form,
  {
    editingClass = null,
    canAssignOthers = false,
    canAssignCohosts = undefined,
    currentUserId = "",
    targetStatus = "",
    audienceTouched = false,
  } = {}
) => {
  const canDelegateConductors =
    canAssignCohosts === undefined
      ? canAssignOthers
      : Boolean(canAssignCohosts);
  const title = (form.title || "").trim();
  if (title.length < 2 || title.length > 200) {
    return {
      error: "Class title must contain between 2 and 200 characters.",
    };
  }

  const description = (form.description || "").trim();
  if (description.length > 5000) {
    return {
      error: "Description cannot exceed 5000 characters.",
    };
  }

  const courseIds = uniqueIds(form.courseIds || []);
  const subject_id = form.subject_id ? String(form.subject_id).trim() : null;
  const batch_id = form.batch_id ? String(form.batch_id).trim() : null;

  const selfId = currentUserId ? String(currentUserId) : "";
  const preserveExistingScheduledConductors =
    !canDelegateConductors &&
    canAssignOthers &&
    editingClass?.status === "Scheduled";

  const effectiveConductorIds = canDelegateConductors
    ? uniqueIds(form.conductorIds || [])
    : preserveExistingScheduledConductors
      ? getEffectiveConductorIds(editingClass)
      : selfId
        ? [selfId]
        : uniqueIds(form.conductorIds || []);

  if (effectiveConductorIds.length === 0) {
    return {
      error: "Please select at least one conductor for this live class.",
    };
  }

  if (!form.scheduledStartAt || !form.scheduledEndAt) {
    return {
      error: "Scheduled start and end date/time are required.",
    };
  }

  const startDate = new Date(form.scheduledStartAt);
  const endDate = new Date(form.scheduledEndAt);

  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return {
      error: "Please enter valid start and end date/time values.",
    };
  }

  if (endDate <= startDate) {
    return {
      error: "Scheduled end date/time must be after start date/time.",
    };
  }

  const isLegacyWithoutAudience =
    Boolean(editingClass) && !editingClass.audience && !audienceTouched;

  let audiencePayload;
  if (!isLegacyWithoutAudience) {
    const studentMode = form.studentMode || "";
    const facultyMode = form.facultyMode || "";
    const studentIds =
      studentMode === "selected" ? uniqueIds(form.studentIds || []) : [];
    const facultyIds =
      facultyMode === "selected" ? uniqueIds(form.facultyIds || []) : [];

    if (studentMode === "selected" && studentIds.length === 0) {
      return {
        error: "Please select at least one student for Selected Students mode.",
      };
    }

    if (
      studentMode === "academic" &&
      courseIds.length === 0 &&
      !batch_id
    ) {
      return {
        error:
          "Academic student audience requires at least one selected course or batch.",
      };
    }

    if (facultyMode === "selected" && facultyIds.length === 0) {
      return {
        error:
          "Please select at least one faculty/staff member for Selected Faculty audience mode.",
      };
    }

    if (studentMode || facultyMode) {
      audiencePayload = {
        ...(studentMode ? { studentMode, studentIds } : {}),
        ...(facultyMode ? { facultyMode, facultyIds } : {}),
      };
    }
  }

  const payload = {
    title,
    description,
    courseIds,
    course_id: courseIds.length === 1 ? courseIds[0] : null,
    subject_id,
    batch_id,
    ...(preserveExistingScheduledConductors
      ? {}
      : {
          conductorIds: effectiveConductorIds,
          facultyId: effectiveConductorIds[0],
        }),
    scheduledStartAt: startDate.toISOString(),
    scheduledEndAt: endDate.toISOString(),
    ...(audiencePayload !== undefined ? { audience: audiencePayload } : {}),
    ...(targetStatus ? { status: targetStatus } : {}),
  };

  return { payload };
};

export const isUserConductorForClass = (user, item) => {
  if (!user || !item) return false;
  const userId = String(user._id || user.id || "");
  if (!userId) return false;
  return getEffectiveConductorIds(item).includes(userId);
};

export const isUserFacultyAttendeeForClass = (user, item) => {
  if (!user || !item?.audience) return false;
  const userId = String(user._id || user.id || "");
  if (!userId) return false;

  if (item.audience.facultyMode === "all") return true;
  if (item.audience.facultyMode === "selected") {
    return uniqueIds(item.audience.facultyIds || []).includes(userId);
  }
  return false;
};

export const getViewerRoleMeta = (viewerRole) => {
  if (viewerRole === "conductor") {
    return { label: "Conductor", className: "is-conductor" };
  }
  if (viewerRole === "faculty_attendee") {
    return { label: "Faculty Attendee", className: "is-attendee" };
  }
  if (viewerRole === "manager") {
    return { label: "Manager", className: "is-manager" };
  }
  return null;
};

export const getClassRowPermissions = (user, item) => {
  const canManage = hasPermission(user, "live_classes.manage");
  const hasConduct = hasPermission(user, "live_classes.conduct");
  const hasJoin = hasPermission(user, "live_classes.join");
  const isConductor = isUserConductorForClass(user, item);
  const isAttendee = isUserFacultyAttendeeForClass(user, item);

  const computedCanConduct = canManage || (hasConduct && isConductor);
  const computedCanJoin =
    computedCanConduct || (hasJoin && isAttendee);

  const canStartClass =
    typeof item?.viewerCanConduct === "boolean"
      ? item.viewerCanConduct
      : computedCanConduct;
  const canJoinClass =
    typeof item?.viewerCanJoin === "boolean"
      ? item.viewerCanJoin
      : computedCanJoin;
  const canEndClass =
    typeof item?.viewerCanConduct === "boolean"
      ? item.viewerCanConduct
      : computedCanConduct;

  const viewerRole =
    item?.viewerRole ||
    (isConductor
      ? "conductor"
      : isAttendee
        ? "faculty_attendee"
        : canManage
          ? "manager"
          : null);

  return {
    canManage,
    isConductor,
    isAttendee,
    viewerRole,
    canStartClass,
    canJoinClass,
    canEndClass,
  };
};

export const formatCourseSummary = (item) => {
  if (!item) return "—";
  if (Array.isArray(item.courses) && item.courses.length > 0) {
    return item.courses
      .map((course) => course.title)
      .filter(Boolean)
      .join(", ");
  }
  return item.course?.title || "No course selected";
};

export const formatConductorSummary = (item) => {
  if (!item) return "—";
  if (Array.isArray(item.conductors) && item.conductors.length > 0) {
    return item.conductors
      .map((conductor) => conductor.name)
      .filter(Boolean)
      .join(", ");
  }
  return item.faculty?.name || "—";
};

export const formatAudienceSummary = (item) => {
  if (!item?.audience) {
    return "Legacy (course/batch admissions)";
  }

  const { studentMode, studentIds = [], facultyMode, facultyIds = [] } =
    item.audience;

  const studentText =
    studentMode === "all"
      ? "All students"
      : studentMode === "selected"
        ? `${studentIds.length} selected student${studentIds.length === 1 ? "" : "s"}`
        : studentMode === "academic"
          ? "Academic scope"
          : "Unspecified";

  const facultyText =
    facultyMode === "all"
      ? "All faculty"
      : facultyMode === "selected"
        ? `${facultyIds.length} faculty attendee${facultyIds.length === 1 ? "" : "s"}`
        : facultyMode === "none"
          ? "No extra faculty"
          : "Unspecified";

  return `${studentText} • ${facultyText}`;
};

export const toDateTimeLocal = (value) => {
  if (!value) return "";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  const offsetMs = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
};

export const formatScheduleDateTime = (value) => {
  if (!value) return "—";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export const getStatusClassName = (status) => {
  switch (status) {
    case "Scheduled":
      return "is-scheduled";
    case "Live":
      return "is-live";
    case "Completed":
      return "is-completed";
    case "Cancelled":
      return "is-cancelled";
    default:
      return "is-draft";
  }
};

export const getProvisioningMeta = (item) => {
  const status = item?.meetingProvisioning?.status || "not_started";
  switch (status) {
    case "ready":
      return {
        status,
        label: "Ready",
        className: "is-ready",
      };
    case "pending":
      return {
        status,
        label: "Pending",
        className: "is-pending",
      };
    case "failed":
      return {
        status,
        label: "Failed",
        className: "is-failed",
      };
    case "unknown":
      return {
        status,
        label: "Outcome unknown",
        className: "is-unknown",
      };
    default:
      return {
        status: "not_started",
        label: "Not created",
        className: "is-not-started",
      };
  }
};

export const getCohostSyncMeta = (item) => {
  if (!item || item.provider !== "google_meet") {
    return null;
  }

  const cohostSync = item.meetingProvisioning?.cohostSync;
  if (!cohostSync) {
    return null;
  }

  const status = cohostSync.status || "not_started";
  const assignedCount = Number(cohostSync.assignedCount) || 0;
  const totalCount = Number(cohostSync.totalCount) || 0;
  const countSuffix = totalCount > 0 ? ` (${assignedCount}/${totalCount})` : "";

  switch (status) {
    case "synced":
      return {
        status,
        label: `Co-hosts synced${countSuffix}`,
        className: "is-ready",
      };
    case "partial":
      return {
        status,
        label: `Co-hosts partial${countSuffix}`,
        className: "is-unknown",
      };
    case "failed":
      return {
        status,
        label: `Co-hosts failed${countSuffix}`,
        className: "is-failed",
      };
    case "unknown":
      return {
        status,
        label: `Co-hosts uncertain${countSuffix}`,
        className: "is-unknown",
      };
    case "pending":
      return {
        status,
        label: `Syncing co-hosts${countSuffix}`,
        className: "is-pending",
      };
    default:
      return {
        status: "not_started",
        label: "Co-hosts pending",
        className: "is-not-started",
      };
  }
};

export const formatProviderLabel = (provider) => {
  if (provider === "google_meet") return "Google Meet";
  if (provider === "jitsi") return "Jitsi";
  return provider || "Google Meet";
};

export const LIVE_CLASS_START_EARLY_MINUTES = 15;

export const getStartWindowState = (item, nowMs = Date.now()) => {
  if (!item || item.status !== "Scheduled") {
    return {
      canStart: false,
      state: "not_scheduled",
      reason: "",
    };
  }

  const startMs = new Date(item.scheduledStartAt).getTime();
  const endMs = new Date(item.scheduledEndAt).getTime();

  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    return {
      canStart: false,
      state: "invalid_schedule",
      reason: "Scheduled time range is invalid.",
    };
  }

  const earliestMs = startMs - LIVE_CLASS_START_EARLY_MINUTES * 60 * 1000;

  if (nowMs < earliestMs) {
    return {
      canStart: false,
      state: "too_early",
      reason: `Start opens ${LIVE_CLASS_START_EARLY_MINUTES} minutes before class (${formatScheduleDateTime(
        new Date(earliestMs)
      )}).`,
    };
  }

  if (nowMs > endMs) {
    return {
      canStart: false,
      state: "expired",
      reason: "Scheduled session window has ended.",
    };
  }

  return {
    canStart: true,
    state: "open",
    reason: "",
  };
};

export const openMeetingUrlSafe = (meetingUri) => {
  const safeUrl = typeof meetingUri === "string" ? meetingUri.trim() : "";

  let parsed = null;
  try {
    parsed = safeUrl ? new URL(safeUrl) : null;
  } catch {
    parsed = null;
  }

  if (
    !parsed ||
    parsed.protocol !== "https:" ||
    parsed.hostname.toLowerCase() !== "meet.google.com" ||
    parsed.pathname.length <= 1
  ) {
    return {
      valid: false,
      opened: false,
      url: "",
    };
  }

  const openedWindow = window.open(safeUrl, "_blank", "noopener,noreferrer");
  if (openedWindow) {
    openedWindow.opener = null;
  }

  return {
    valid: true,
    opened: Boolean(openedWindow),
    url: safeUrl,
  };
};

export const buildLocalDateBoundsUtc = (dateText) => {
  if (!dateText || !/^\d{4}-\d{2}-\d{2}$/.test(dateText)) {
    return null;
  }

  const [year, month, day] = dateText.split("-").map(Number);
  const start = new Date(year, month - 1, day, 0, 0, 0, 0);
  const end = new Date(year, month - 1, day, 23, 59, 59, 999);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return null;
  }

  return {
    dateFrom: start.toISOString(),
    dateTo: end.toISOString(),
  };
};
