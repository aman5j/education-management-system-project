import mongoose from "mongoose";

import Lecture from "../../models/Lecture.js";
import Student from "../../models/Student.js";
import StudentAdmission from "../../models/StudentAdmission.js";
import StudentLectureProgress from "../../models/StudentLectureProgress.js";
import { PERMISSIONS, hasPermission } from "../../constants/permissions.js";
import { createLectureError } from "./lecture.service.js";
import { isAdmissionListEligibleForLecture } from "./studentLecture.service.js";

const DEFAULT_REPORT_LIMIT = 20;
const MAX_LECTURE_REPORT_LIMIT = 50;
const MAX_STUDENT_REPORT_LIMIT = 100;
const MAX_SEARCH_LENGTH = 100;

const isValidObjectId = (value) => mongoose.isValidObjectId(value);

const escapeRegex = (value) =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const roundTwo = (value) => Math.round(value * 100) / 100;

const getStaffPermissions = (user) => {
  const assignedRole = user?.assignedRole;
  if (
    !assignedRole ||
    assignedRole.isActive !== true ||
    !Array.isArray(assignedRole.permissions)
  ) {
    return [];
  }
  return assignedRole.permissions;
};

/**
 * Resolves report access scope:
 * - admin: full institute scope
 * - staff with lectures.view, lectures.manage, or reports.view: full institute scope
 * - staff with ONLY lectures.manage_own: scoped strictly to own created lectures
 * - everyone else (including students): 403 Forbidden
 */
export const resolveLectureReportScope = (user) => {
  if (!user) {
    throw createLectureError(
      "LECTURE_AUTH_REQUIRED",
      "Authentication required.",
      401
    );
  }

  if (user.role === "admin") {
    return { ownOnly: false };
  }

  if (user.role !== "staff") {
    throw createLectureError(
      "LECTURE_REPORT_FORBIDDEN",
      "You do not have permission to view lecture reports.",
      403
    );
  }

  const perms = getStaffPermissions(user);
  const canViewAll = [
    PERMISSIONS.LECTURES_VIEW,
    PERMISSIONS.LECTURES_MANAGE,
    PERMISSIONS.REPORTS_VIEW,
  ].some((permission) => hasPermission(perms, permission));

  if (canViewAll) {
    return { ownOnly: false };
  }

  if (hasPermission(perms, PERMISSIONS.LECTURES_MANAGE_OWN)) {
    return { ownOnly: true };
  }

  throw createLectureError(
    "LECTURE_REPORT_FORBIDDEN",
    "You do not have permission to view lecture reports.",
    403
  );
};

export const assertNoClientReportOverrides = (query = {}) => {
  for (const field of ["instituteId", "createdBy"]) {
    if (Object.hasOwn(query, field) && query[field] !== undefined) {
      throw createLectureError(
        "REPORT_RESTRICTED_PARAM",
        `Query parameter "${field}" is not permitted.`,
        400
      );
    }
  }
};

const parseDateBound = (raw, endOfDay = false) => {
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return null;
  }

  const value = String(raw).trim();
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw createLectureError(
      "REPORT_INVALID_DATE",
      "Invalid date filter supplied.",
      400
    );
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(value) && endOfDay) {
    date.setUTCHours(23, 59, 59, 999);
  }

  return date;
};

const buildDateRangeFilter = (query = {}) => {
  const fromDate = parseDateBound(query.from_date, false);
  const toDate = parseDateBound(query.to_date, true);

  if (fromDate && toDate && fromDate > toDate) {
    throw createLectureError(
      "REPORT_INVALID_DATE_RANGE",
      "Start date cannot be after end date.",
      400
    );
  }

  if (!fromDate && !toDate) return null;

  const range = {};
  if (fromDate) range.$gte = fromDate;
  if (toDate) range.$lte = toDate;
  return range;
};

const parsePagination = (query = {}, maxLimit = DEFAULT_REPORT_LIMIT) => {
  const page = Math.max(Number.parseInt(query.page, 10) || 1, 1);
  const rawLimit = Number.parseInt(query.limit, 10);
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(rawLimit, maxLimit)
      : DEFAULT_REPORT_LIMIT;
  return { page, limit, skip: (page - 1) * limit };
};

const buildLectureFilter = ({ instituteId, user, scope, query = {} }) => {
  const filter = { instituteId };

  if (scope.ownOnly) {
    filter.createdBy = user._id;
  }

  if (query.course_id) {
    if (!isValidObjectId(query.course_id)) {
      throw createLectureError("REPORT_INVALID_COURSE_ID", "Invalid course filter.", 400);
    }
    filter.course_id = query.course_id;
  }

  if (query.subject_id) {
    if (!isValidObjectId(query.subject_id)) {
      throw createLectureError("REPORT_INVALID_SUBJECT_ID", "Invalid subject filter.", 400);
    }
    filter.subject_id = query.subject_id;
  }

  if (query.batch_id) {
    if (!isValidObjectId(query.batch_id)) {
      throw createLectureError("REPORT_INVALID_BATCH_ID", "Invalid batch filter.", 400);
    }
    // Lecture matches if it targets all batches OR specifically includes batch_id.
    filter.$or = [{ batch_ids: { $size: 0 } }, { batch_ids: query.batch_id }];
  }

  if (query.lecture_id) {
    if (!isValidObjectId(query.lecture_id)) {
      throw createLectureError("REPORT_INVALID_LECTURE_ID", "Invalid lecture filter.", 400);
    }
    filter._id = query.lecture_id;
  }

  if (typeof query.status === "string" && query.status.trim()) {
    const allowedStatuses = ["Draft", "Published", "Archived"];
    const status = query.status.trim();
    if (!allowedStatuses.includes(status)) {
      throw createLectureError("REPORT_INVALID_STATUS", "Invalid lecture status filter.", 400);
    }
    filter.status = status;
  }

  return filter;
};

const loadActiveAdmissionsByCourse = async ({
  instituteId,
  courseIds,
  batchFilterId = null,
  studentModel = Student,
  admissionModel = StudentAdmission,
}) => {
  const map = new Map(); // studentId -> admission[]
  if (!courseIds.length) return { admissionsByStudent: map, activeStudents: new Map() };

  const admissionQuery = {
    instituteId,
    course_id: { $in: courseIds },
    status: "Active",
  };

  if (batchFilterId) {
    admissionQuery.batch_id = batchFilterId;
  }

  const admissions = await admissionModel
    .find(admissionQuery)
    .select("student_id course_id batch_id status")
    .populate({
      path: "batch_id",
      select: "name batch_name",
      match: { instituteId },
    })
    .lean();

  if (!Array.isArray(admissions) || admissions.length === 0) {
    return { admissionsByStudent: map, activeStudents: new Map() };
  }

  const candidateStudentIds = [
    ...new Set(admissions.map((a) => String(a.student_id)).filter(Boolean)),
  ];

  const students = await studentModel
    .find({
      _id: { $in: candidateStudentIds },
      instituteId,
      status: "active",
    })
    .select("_id firstName surname rollNo status")
    .lean();

  const activeStudents = new Map();
  for (const s of students || []) {
    activeStudents.set(String(s._id), s);
  }

  for (const admission of admissions) {
    const sid = String(admission.student_id);
    if (!activeStudents.has(sid)) continue;

    // Normalize populated batch_id while keeping raw ID string matching clean.
    const batchDoc =
      admission.batch_id && typeof admission.batch_id === "object"
        ? admission.batch_id
        : null;
    const normalized = {
      course_id: String(admission.course_id),
      batch_id: batchDoc ? String(batchDoc._id) : admission.batch_id ? String(admission.batch_id) : "",
      batchName: batchDoc?.name || batchDoc?.batch_name || "",
      status: admission.status,
    };

    if (!map.has(sid)) map.set(sid, []);
    map.get(sid).push(normalized);
  }

  return { admissionsByStudent: map, activeStudents };
};

const formatStudentName = (student) => {
  if (!student) return "—";
  const parts = [student.firstName, student.surname].filter(Boolean);
  return parts.join(" ").trim() || "Student";
};

// ============================================================
// LECTURE-WISE ENGAGEMENT REPORT
// ============================================================

export const getLectureWiseReport = async ({
  instituteId,
  user,
  query = {},
  lectureModel = Lecture,
  studentModel = Student,
  admissionModel = StudentAdmission,
  progressModel = StudentLectureProgress,
} = {}) => {
  if (!instituteId) {
    throw createLectureError(
      "LECTURE_INSTITUTE_REQUIRED",
      "A valid institute context is required.",
      400
    );
  }

  assertNoClientReportOverrides(query);
  const scope = resolveLectureReportScope(user);
  const dateRange = buildDateRangeFilter(query);
  const { page, limit, skip } = parsePagination(query, MAX_LECTURE_REPORT_LIMIT);

  const lectureFilter = buildLectureFilter({ instituteId, user, scope, query });
  if (typeof query.search === "string" && query.search.trim()) {
    const regex = new RegExp(
      escapeRegex(query.search.trim().slice(0, MAX_SEARCH_LENGTH)),
      "i"
    );
    lectureFilter.title = regex;
  }

  const completionFilter =
    typeof query.completion_status === "string"
      ? query.completion_status.trim().toLowerCase()
      : "all";

  if (
    !["all", "not_started", "in_progress", "completed"].includes(completionFilter)
  ) {
    throw createLectureError(
      "REPORT_INVALID_COMPLETION_STATUS",
      "Invalid completion_status filter.",
      400
    );
  }

  // When filtering by completion_status we evaluate matching lectures cleanly;
  // otherwise paginate at DB layer for bounded query sizes.
  const fetchLecturesQuery = (q) =>
    q
      .populate({
        path: "course_id",
        select: "courseTitle",
        match: { instituteId },
      })
      .populate({
        path: "subject_id",
        select: "subjectName subjectCode",
        match: { instituteId },
      })
      .sort({ publishedAt: -1, createdAt: -1 });

  const totalMatchingLectures = await lectureModel.countDocuments(lectureFilter);
  const rawLectures = await fetchLecturesQuery(
    completionFilter === "all"
      ? lectureModel.find(lectureFilter).skip(skip).limit(limit)
      : lectureModel.find(lectureFilter).limit(500)
  ).lean();

  if (!rawLectures || rawLectures.length === 0) {
    return {
      rows: [],
      summary: {
        totalLectures: 0,
        totalStartedStudents: 0,
        totalCompletedStudents: 0,
        averageCompletionRate: 0,
      },
      pagination: { page, limit, total: 0, totalPages: 1 },
    };
  }

  const courseIds = [
    ...new Set(
      rawLectures
        .map((l) => String(l.course_id?._id || l.course_id || ""))
        .filter(Boolean)
    ),
  ];

  const { admissionsByStudent } = await loadActiveAdmissionsByCourse({
    instituteId,
    courseIds,
    batchFilterId: query.batch_id || null,
    studentModel,
    admissionModel,
  });

  const lectureIds = rawLectures.map((l) => l._id);
  const progressQuery = {
    instituteId,
    lectureId: { $in: lectureIds },
  };
  if (dateRange) {
    progressQuery.lastWatchedAt = dateRange;
  }

  const progressDocs = await progressModel
    .find(progressQuery)
    .select("lectureId studentId isCompleted watchedSeconds completionPercent lastWatchedAt")
    .lean();

  // Deduplicate strictly per lectureId + studentId.
  const progressByLecture = new Map();
  for (const doc of progressDocs || []) {
    const lid = String(doc.lectureId);
    const sid = String(doc.studentId);
    if (!progressByLecture.has(lid)) {
      progressByLecture.set(lid, new Map());
    }
    progressByLecture.get(lid).set(sid, doc);
  }

  const computedRows = rawLectures.map((lecture) => {
    const lid = String(lecture._id);
    const eligibleStudentIds = new Set();

    for (const [studentId, admissions] of admissionsByStudent.entries()) {
      if (isAdmissionListEligibleForLecture(admissions, lecture)) {
        eligibleStudentIds.add(studentId);
      }
    }

    const lectureProgressMap = progressByLecture.get(lid) || new Map();
    let studentsStarted = 0;
    let studentsCompleted = 0;
    let totalWatchedSeconds = 0;

    // Count only distinct currently-eligible students to keep numerator aligned
    // with the eligible-student denominator.
    for (const [studentId, progress] of lectureProgressMap.entries()) {
      if (!eligibleStudentIds.has(studentId)) continue;
      studentsStarted += 1;
      totalWatchedSeconds += Number(progress.watchedSeconds || 0);
      if (progress.isCompleted) {
        studentsCompleted += 1;
      }
    }

    const eligibleCount = eligibleStudentIds.size;
    const notStartedCount = Math.max(eligibleCount - studentsStarted, 0);
    const completionRate =
      eligibleCount > 0
        ? roundTwo((studentsCompleted / eligibleCount) * 100)
        : 0;

    return {
      lectureId: lid,
      title: lecture.title,
      course: lecture.course_id
        ? {
            id: String(lecture.course_id._id || lecture.course_id),
            title: lecture.course_id.courseTitle || "",
          }
        : null,
      subject: lecture.subject_id
        ? {
            id: String(lecture.subject_id._id || lecture.subject_id),
            name: lecture.subject_id.subjectName || "",
          }
        : null,
      status: lecture.status,
      publishedAt: lecture.publishedAt || null,
      durationSeconds:
        lecture.durationSeconds === null || lecture.durationSeconds === undefined
          ? null
          : Number(lecture.durationSeconds),
      eligibleStudents: eligibleCount,
      studentsStarted,
      studentsNotStarted: notStartedCount,
      studentsCompleted,
      completionRate,
      averageWatchedSeconds:
        studentsStarted > 0
          ? roundTwo(totalWatchedSeconds / studentsStarted)
          : 0,
    };
  });

  let filteredRows = computedRows;
  if (completionFilter === "not_started") {
    filteredRows = computedRows.filter((r) => r.studentsStarted === 0);
  } else if (completionFilter === "in_progress") {
    filteredRows = computedRows.filter(
      (r) => r.studentsStarted > 0 && r.studentsCompleted < r.eligibleStudents
    );
  } else if (completionFilter === "completed") {
    filteredRows = computedRows.filter(
      (r) => r.eligibleStudents > 0 && r.studentsCompleted >= r.eligibleStudents
    );
  }

  const total =
    completionFilter === "all" ? totalMatchingLectures : filteredRows.length;
  const pageRows =
    completionFilter === "all"
      ? filteredRows
      : filteredRows.slice(skip, skip + limit);

  const summaryBase = completionFilter === "all" ? computedRows : filteredRows;
  const totalStartedStudents = summaryBase.reduce(
    (sum, r) => sum + r.studentsStarted,
    0
  );
  const totalCompletedStudents = summaryBase.reduce(
    (sum, r) => sum + r.studentsCompleted,
    0
  );
  const averageCompletionRate =
    summaryBase.length > 0
      ? roundTwo(
          summaryBase.reduce((sum, r) => sum + r.completionRate, 0) /
            summaryBase.length
        )
      : 0;

  return {
    rows: pageRows,
    summary: {
      totalLectures: total,
      totalStartedStudents,
      totalCompletedStudents,
      averageCompletionRate,
    },
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(Math.ceil(total / limit), 1),
    },
  };
};

// ============================================================
// STUDENT-WISE ENGAGEMENT REPORT
// ============================================================

export const getStudentWiseReport = async ({
  instituteId,
  user,
  query = {},
  lectureModel = Lecture,
  studentModel = Student,
  admissionModel = StudentAdmission,
  progressModel = StudentLectureProgress,
} = {}) => {
  if (!instituteId) {
    throw createLectureError(
      "LECTURE_INSTITUTE_REQUIRED",
      "A valid institute context is required.",
      400
    );
  }

  assertNoClientReportOverrides(query);
  const scope = resolveLectureReportScope(user);
  const dateRange = buildDateRangeFilter(query);
  const { page, limit, skip } = parsePagination(query, MAX_STUDENT_REPORT_LIMIT);

  const completionFilter =
    typeof query.completion_status === "string"
      ? query.completion_status.trim().toLowerCase()
      : "all";

  if (
    !["all", "not_started", "in_progress", "completed"].includes(completionFilter)
  ) {
    throw createLectureError(
      "REPORT_INVALID_COMPLETION_STATUS",
      "Invalid completion_status filter.",
      400
    );
  }

  if (completionFilter === "not_started" && !query.lecture_id) {
    throw createLectureError(
      "REPORT_LECTURE_REQUIRED_FOR_NOT_STARTED",
      "Please select a specific lecture to list students who have not started it.",
      400
    );
  }

  const lectureFilter = buildLectureFilter({ instituteId, user, scope, query });
  const lectures = await lectureModel
    .find(lectureFilter)
    .select("_id title course_id subject_id batch_ids status durationSeconds")
    .populate({
      path: "course_id",
      select: "courseTitle",
      match: { instituteId },
    })
    .lean();

  if (!lectures || lectures.length === 0) {
    return {
      rows: [],
      pagination: { page, limit, total: 0, totalPages: 1 },
    };
  }

  const lectureMap = new Map(lectures.map((l) => [String(l._id), l]));
  const lectureIds = lectures.map((l) => l._id);
  const courseIds = [
    ...new Set(
      lectures
        .map((l) => String(l.course_id?._id || l.course_id || ""))
        .filter(Boolean)
    ),
  ];

  const { admissionsByStudent, activeStudents } =
    await loadActiveAdmissionsByCourse({
      instituteId,
      courseIds,
      batchFilterId: query.batch_id || null,
      studentModel,
      admissionModel,
    });

  const searchTerm =
    typeof query.search === "string"
      ? query.search.trim().slice(0, MAX_SEARCH_LENGTH).toLowerCase()
      : "";

  // Special mode: eligible students who have NOT started the selected lecture.
  if (completionFilter === "not_started") {
    const targetLecture = lectures[0];
    const progressDocs = await progressModel
      .find({ instituteId, lectureId: targetLecture._id })
      .select("studentId")
      .lean();
    const startedIds = new Set((progressDocs || []).map((p) => String(p.studentId)));

    const notStartedRows = [];
    for (const [sid, admissions] of admissionsByStudent.entries()) {
      if (startedIds.has(sid)) continue;
      if (!isAdmissionListEligibleForLecture(admissions, targetLecture)) continue;

      const student = activeStudents.get(sid);
      const studentName = formatStudentName(student);
      const rollNo = student?.rollNo || "";
      if (
        searchTerm &&
        !studentName.toLowerCase().includes(searchTerm) &&
        !rollNo.toLowerCase().includes(searchTerm) &&
        !String(targetLecture.title || "").toLowerCase().includes(searchTerm)
      ) {
        continue;
      }

      const matchingBatches = [
        ...new Set(
          admissions
            .filter(
              (a) =>
                a.course_id ===
                String(targetLecture.course_id?._id || targetLecture.course_id)
            )
            .map((a) => a.batchName)
            .filter(Boolean)
        ),
      ];

      notStartedRows.push({
        student: { id: sid, name: studentName, rollNo },
        course: targetLecture.course_id
          ? {
              id: String(targetLecture.course_id._id || targetLecture.course_id),
              title: targetLecture.course_id.courseTitle || "",
            }
          : null,
        batches: matchingBatches,
        lecture: {
          id: String(targetLecture._id),
          title: targetLecture.title,
          status: targetLecture.status,
        },
        completionPercent: 0,
        watchedSeconds: 0,
        lastPositionSeconds: 0,
        isCompleted: false,
        progressStatus: "Not Started",
        lastWatchedAt: null,
        completedAt: null,
      });
    }

    notStartedRows.sort((a, b) => a.student.name.localeCompare(b.student.name));
    const total = notStartedRows.length;

    return {
      rows: notStartedRows.slice(skip, skip + limit),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(Math.ceil(total / limit), 1),
      },
    };
  }

  // Standard modes: all / in_progress / completed backed by progress records.
  const progressQuery = {
    instituteId,
    lectureId: { $in: lectureIds },
  };

  if (completionFilter === "completed") {
    progressQuery.isCompleted = true;
  } else if (completionFilter === "in_progress") {
    progressQuery.isCompleted = false;
  }

  if (dateRange) {
    progressQuery.lastWatchedAt = dateRange;
  }

  if (query.batch_id) {
    progressQuery.studentId = { $in: [...admissionsByStudent.keys()] };
  }

  if (searchTerm) {
    const regex = new RegExp(escapeRegex(searchTerm), "i");
    const matchingStudents = await studentModel
      .find({
        instituteId,
        $or: [{ firstName: regex }, { surname: regex }, { rollNo: regex }],
      })
      .select("_id")
      .lean();

    const matchingStudentIds = (matchingStudents || []).map((s) => s._id);
    const matchingLectureIds = lectures
      .filter((l) => String(l.title || "").toLowerCase().includes(searchTerm))
      .map((l) => l._id);

    const searchOr = [];
    if (matchingStudentIds.length > 0) {
      searchOr.push({ studentId: { $in: matchingStudentIds } });
    }
    if (matchingLectureIds.length > 0) {
      searchOr.push({ lectureId: { $in: matchingLectureIds } });
    }

    if (searchOr.length === 0) {
      return {
        rows: [],
        pagination: { page, limit, total: 0, totalPages: 1 },
      };
    }

    progressQuery.$or = searchOr;
  }

  const [docs, total] = await Promise.all([
    progressModel
      .find(progressQuery)
      .sort({ lastWatchedAt: -1, updatedAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    progressModel.countDocuments(progressQuery),
  ]);

  // Fetch student names only for the current page (strictly scoped by instituteId).
  const pageStudentIds = [
    ...new Set((docs || []).map((d) => String(d.studentId)).filter(Boolean)),
  ];
  const pageStudents =
    pageStudentIds.length > 0
      ? await studentModel
          .find({ _id: { $in: pageStudentIds }, instituteId })
          .select("_id firstName surname rollNo")
          .lean()
      : [];
  const pageStudentMap = new Map(
    (pageStudents || []).map((s) => [String(s._id), s])
  );

  const rows = (docs || []).map((doc) => {
    const sid = String(doc.studentId);
    const lid = String(doc.lectureId);
    const lecture = lectureMap.get(lid);
    const student = pageStudentMap.get(sid) || activeStudents.get(sid);
    const admissions = admissionsByStudent.get(sid) || [];
    const lectureCourseId = String(lecture?.course_id?._id || lecture?.course_id || "");

    const matchingBatches = [
      ...new Set(
        admissions
          .filter((a) => !lectureCourseId || a.course_id === lectureCourseId)
          .map((a) => a.batchName)
          .filter(Boolean)
      ),
    ];

    return {
      student: {
        id: sid,
        name: formatStudentName(student),
        rollNo: student?.rollNo || "",
      },
      course: lecture?.course_id
        ? {
            id: String(lecture.course_id._id || lecture.course_id),
            title: lecture.course_id.courseTitle || "",
          }
        : null,
      batches: matchingBatches,
      lecture: lecture
        ? {
            id: lid,
            title: lecture.title,
            status: lecture.status,
          }
        : { id: lid, title: "Archived / Removed Lecture", status: "" },
      completionPercent: roundTwo(Number(doc.completionPercent || 0)),
      watchedSeconds: roundTwo(Number(doc.watchedSeconds || 0)),
      lastPositionSeconds: roundTwo(Number(doc.lastPositionSeconds || 0)),
      isCompleted: Boolean(doc.isCompleted),
      progressStatus: doc.isCompleted ? "Completed" : "In Progress",
      lastWatchedAt: doc.lastWatchedAt || null,
      completedAt: doc.completedAt || null,
    };
  });

  return {
    rows,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(Math.ceil(total / limit), 1),
    },
  };
};
