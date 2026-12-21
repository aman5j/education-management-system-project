import { hasPermission } from "./permissions.js";

export const LECTURE_STATUS_OPTIONS = Object.freeze([
  "Draft",
  "Published",
  "Archived",
]);

export const LECTURE_PERMISSIONS = Object.freeze({
  VIEW: "lectures.view",
  CREATE: "lectures.create",
  UPDATE: "lectures.update",
  DELETE: "lectures.delete",
  PUBLISH: "lectures.publish",
  ARCHIVE: "lectures.archive",
  MANAGE: "lectures.manage",
  MANAGE_OWN: "lectures.manage_own",
});

export const getLectureBasePath = (pathname = "") =>
  pathname.startsWith("/staff") ? "/staff/lectures" : "/admin/lectures";

export const getEntityId = (value) => {
  if (!value) return "";
  if (typeof value === "object") return String(value.id || value._id || "");
  return String(value);
};

export const isLectureCreator = (lecture, user) => {
  const creatorId = getEntityId(lecture?.createdBy);
  const userId = getEntityId(user);
  return Boolean(creatorId && userId && creatorId === userId);
};

const canPerformLectureAction = (lecture, user, globalPermission) => {
  if (!user) return false;
  if (user.role === "admin") return true;
  if (user.role !== "staff") return false;

  if (
    hasPermission(user, LECTURE_PERMISSIONS.MANAGE) ||
    (globalPermission && hasPermission(user, globalPermission))
  ) {
    return true;
  }

  return (
    hasPermission(user, LECTURE_PERMISSIONS.MANAGE_OWN) &&
    isLectureCreator(lecture, user)
  );
};

export const canCreateLecture = (user) => {
  if (!user) return false;
  if (user.role === "admin") return true;
  if (user.role !== "staff") return false;

  return (
    hasPermission(user, LECTURE_PERMISSIONS.CREATE) ||
    hasPermission(user, LECTURE_PERMISSIONS.MANAGE)
  );
};

export const canViewLectureReports = (user) => {
  if (!user) return false;
  if (user.role === "admin") return true;
  if (user.role !== "staff") return false;

  return [
    LECTURE_PERMISSIONS.VIEW,
    LECTURE_PERMISSIONS.MANAGE,
    LECTURE_PERMISSIONS.MANAGE_OWN,
    "reports.view",
  ].some((permission) => hasPermission(user, permission));
};

export const canViewLecture = (lecture, user) =>
  canPerformLectureAction(lecture, user, LECTURE_PERMISSIONS.VIEW);

export const canEditLecture = (lecture, user) => {
  if (!lecture || lecture.status === "Archived") return false;
  return canPerformLectureAction(lecture, user, LECTURE_PERMISSIONS.UPDATE);
};

export const canPublishLecture = (lecture, user) => {
  if (!lecture || lecture.status !== "Draft") return false;
  return canPerformLectureAction(lecture, user, LECTURE_PERMISSIONS.PUBLISH);
};

export const canUnpublishLecture = (lecture, user) => {
  if (!lecture || lecture.status !== "Published") return false;
  return canPerformLectureAction(lecture, user, LECTURE_PERMISSIONS.PUBLISH);
};

export const canArchiveLecture = (lecture, user) => {
  if (!lecture || lecture.status === "Archived") return false;
  return canPerformLectureAction(lecture, user, LECTURE_PERMISSIONS.ARCHIVE);
};

export const canDeleteLecture = (lecture, user) => {
  if (!lecture || lecture.status !== "Draft") return false;
  return canPerformLectureAction(lecture, user, LECTURE_PERMISSIONS.DELETE);
};

export const validateLectureForm = (
  form = {},
  { isPublished = false } = {}
) => {
  const errors = {};
  const title = String(form.title || "").trim();
  const description = String(form.description || "").trim();
  const chapterTitle = String(form.chapterTitle || "").trim();

  if (title.length < 2) {
    errors.title = "Lecture title must contain at least 2 characters.";
  } else if (title.length > 200) {
    errors.title = "Lecture title cannot exceed 200 characters.";
  }

  if (description.length > 5000) {
    errors.description = "Description cannot exceed 5000 characters.";
  }

  if (chapterTitle.length > 150) {
    errors.chapterTitle = "Chapter title cannot exceed 150 characters.";
  }

  if (
    form.displayOrder !== "" &&
    form.displayOrder !== null &&
    form.displayOrder !== undefined
  ) {
    const order = Number(form.displayOrder);
    if (!Number.isFinite(order) || order < 0) {
      errors.displayOrder = "Display order must be 0 or greater.";
    }
  }

  if (
    form.durationSeconds !== "" &&
    form.durationSeconds !== null &&
    form.durationSeconds !== undefined
  ) {
    const duration = Number(form.durationSeconds);
    if (!Number.isFinite(duration) || duration < 0) {
      errors.durationSeconds = "Duration must be 0 or greater.";
    }
  }

  if (!isPublished) {
    if (!String(form.course_id || "").trim()) {
      errors.course_id = "Please select a course.";
    }

    if (!String(form.driveFileId || "").trim()) {
      errors.driveFileId = "Please select a Google Drive video.";
    }
  }

  return errors;
};

const normalizeNumericOrNull = (value) => {
  if (value === "" || value === null || value === undefined) return null;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? Math.floor(num) : null;
};

const normalizeDisplayOrder = (value) => {
  if (value === "" || value === null || value === undefined) return 0;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? Math.floor(num) : 0;
};

/**
 * Builds the create payload with ONLY client-permitted fields.
 * Never sends instituteId, driveFolderId, videoMeta, mimeType, sizeBytes, or status.
 */
export const buildCreateLecturePayload = (form = {}) => {
  const payload = {
    title: String(form.title || "").trim(),
    description: String(form.description || "").trim(),
    course_id: String(form.course_id || "").trim(),
    subject_id: form.subject_id ? String(form.subject_id).trim() : null,
    batch_ids: Array.isArray(form.batch_ids)
      ? [...new Set(form.batch_ids.map(String).filter(Boolean))]
      : [],
    chapterTitle: String(form.chapterTitle || "").trim(),
    displayOrder: normalizeDisplayOrder(form.displayOrder),
    durationSeconds: normalizeNumericOrNull(form.durationSeconds),
    driveFileId: String(form.driveFileId || "").trim(),
    driveSourceType: ["upload", "import", "library"].includes(
      form.driveSourceType
    )
      ? form.driveSourceType
      : "library",
  };

  if (form.uploadRecordId) {
    payload.uploadRecordId = String(form.uploadRecordId).trim();
  }

  if (form.importRecordId) {
    payload.importRecordId = String(form.importRecordId).trim();
  }

  return payload;
};

/**
 * Builds the update payload respecting backend Phase 4 lifecycle rules:
 * - On Published lectures, sends ONLY basic metadata fields.
 * - On Draft lectures, includes academic mapping and video reference fields.
 * Never sends instituteId, driveFolderId, videoMeta, mimeType, sizeBytes, or status.
 */
export const buildUpdateLecturePayload = (form = {}, originalLecture = null) => {
  const metadata = {
    title: String(form.title || "").trim(),
    description: String(form.description || "").trim(),
    chapterTitle: String(form.chapterTitle || "").trim(),
    displayOrder: normalizeDisplayOrder(form.displayOrder),
    durationSeconds: normalizeNumericOrNull(form.durationSeconds),
  };

  if (originalLecture?.status === "Published") {
    return metadata;
  }

  return {
    ...metadata,
    course_id: String(form.course_id || "").trim(),
    subject_id: form.subject_id ? String(form.subject_id).trim() : null,
    batch_ids: Array.isArray(form.batch_ids)
      ? [...new Set(form.batch_ids.map(String).filter(Boolean))]
      : [],
    driveFileId: String(form.driveFileId || "").trim(),
    driveSourceType: ["upload", "import", "library"].includes(
      form.driveSourceType
    )
      ? form.driveSourceType
      : "library",
  };
};

export const formatBytes = (bytes) => {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) {
    return "—";
  }

  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};

export const formatDuration = (seconds) => {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) {
    return "—";
  }

  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;

  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`;
  }
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
};

export const formatLectureDate = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
};

export const formatBatchAudience = (batches = []) => {
  if (!Array.isArray(batches) || batches.length === 0) {
    return "All Batches";
  }

  const names = batches.map((b) => b?.name || b?.batch_name || "").filter(Boolean);
  if (!names.length) return `${batches.length} Batch(es)`;
  return names.join(", ");
};

export const extractApiArray = (response, key) => {
  const root = response?.data?.data ?? response?.data ?? {};
  if (Array.isArray(root?.[key])) return root[key];
  if (Array.isArray(root?.items)) return root.items;
  if (Array.isArray(root)) return root;
  return [];
};
