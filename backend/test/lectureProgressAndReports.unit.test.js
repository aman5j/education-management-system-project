import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import StudentLectureProgress from "../src/models/StudentLectureProgress.js";
import studentLectureRoutes from "../src/routes/studentLecture.routes.js";
import lectureRoutes from "../src/routes/lecture.routes.js";
import {
  DEFAULT_COMPLETION_THRESHOLD_PERCENT,
  computeNextProgressState,
  getStudentLectureProgress,
  upsertStudentLectureProgress,
  validateProgressPayload,
} from "../src/services/lecture/lectureProgress.service.js";
import {
  getLectureWiseReport,
  getStudentWiseReport,
  resolveLectureReportScope,
} from "../src/services/lecture/lectureReport.service.js";

const makeId = () => new mongoose.Types.ObjectId();

const makeLeanQuery = (result) => {
  const q = {
    select: () => q,
    populate: () => q,
    sort: () => q,
    skip: () => q,
    limit: () => q,
    lean: async () => result,
  };
  return q;
};

const createInMemoryProgressModel = (initialDocs = []) => {
  const store = new Map();
  const keyOf = (f) => `${f.instituteId}:${f.studentId}:${f.lectureId}`;
  for (const doc of initialDocs) {
    store.set(keyOf(doc), { ...doc });
  }

  return {
    _store: store,
    findOne: (filter) => makeLeanQuery(store.get(keyOf(filter)) || null),
    findOneAndUpdate: (filter, update) => {
      const key = keyOf(filter);
      const existing = store.get(key) || { ...update.$setOnInsert };
      const merged = { ...existing, ...update.$set };
      store.set(key, merged);
      return makeLeanQuery(merged);
    },
    find: (filter) => {
      const rows = [...store.values()].filter((doc) => {
        if (filter.instituteId && String(doc.instituteId) !== String(filter.instituteId)) {
          return false;
        }
        if (filter.lectureId) {
          if (filter.lectureId.$in) {
            const set = new Set(filter.lectureId.$in.map(String));
            if (!set.has(String(doc.lectureId))) return false;
          } else if (String(doc.lectureId) !== String(filter.lectureId)) {
            return false;
          }
        }
        if (filter.studentId) {
          if (filter.studentId.$in) {
            const set = new Set(filter.studentId.$in.map(String));
            if (!set.has(String(doc.studentId))) return false;
          } else if (String(doc.studentId) !== String(filter.studentId)) {
            return false;
          }
        }
        if (typeof filter.isCompleted === "boolean" && Boolean(doc.isCompleted) !== filter.isCompleted) {
          return false;
        }
        if (filter.lastWatchedAt) {
          const ts = doc.lastWatchedAt ? new Date(doc.lastWatchedAt).getTime() : NaN;
          if (filter.lastWatchedAt.$gte && !(ts >= filter.lastWatchedAt.$gte.getTime())) return false;
          if (filter.lastWatchedAt.$lte && !(ts <= filter.lastWatchedAt.$lte.getTime())) return false;
        }
        return true;
      });
      return makeLeanQuery(rows);
    },
    countDocuments: async (filter) => {
      const rows = [...store.values()].filter((doc) => {
        if (filter.instituteId && String(doc.instituteId) !== String(filter.instituteId)) return false;
        if (filter.lectureId?.$in) {
          const set = new Set(filter.lectureId.$in.map(String));
          if (!set.has(String(doc.lectureId))) return false;
        }
        if (typeof filter.isCompleted === "boolean" && Boolean(doc.isCompleted) !== filter.isCompleted) return false;
        return true;
      });
      return rows.length;
    },
  };
};

// ============================================================
// 1. MODEL SCHEMA & INDEXES
// ============================================================
test("model: StudentLectureProgress enforces unique compound index and safe defaults", () => {
  const indexes = StudentLectureProgress.schema.indexes();
  const uniqueIdx = indexes.find(
    ([fields, opts]) =>
      opts?.unique === true &&
      fields.instituteId === 1 &&
      fields.studentId === 1 &&
      fields.lectureId === 1
  );
  assert.ok(uniqueIdx, "Expected unique compound index on instituteId + studentId + lectureId");
  assert.ok(indexes.length >= 4, "Expected reporting indexes to be defined");

  const doc = new StudentLectureProgress({
    instituteId: makeId(),
    studentId: makeId(),
    lectureId: makeId(),
  });
  assert.equal(doc.validateSync(), undefined);
  assert.equal(doc.lastPositionSeconds, 0);
  assert.equal(doc.maxPositionSeconds, 0);
  assert.equal(doc.watchedSeconds, 0);
  assert.equal(doc.completionPercent, 0);
  assert.equal(doc.isCompleted, false);
  assert.equal(doc.completedAt, null);
});

// ============================================================
// 2. ROUTE ORDER & AUTHORIZATION
// ============================================================
test("routes: progress routes are student-only and report routes precede /:id", () => {
  const stuPaths = studentLectureRoutes.stack
    .filter((l) => l.route)
    .map((l) => ({
      path: l.route.path,
      methods: Object.keys(l.route.methods),
    }));
  assert.ok(
    stuPaths.some((r) => r.path === "/:id/progress" && r.methods.includes("get"))
  );
  assert.ok(
    stuPaths.some((r) => r.path === "/:id/progress" && r.methods.includes("patch"))
  );

  const lecPaths = lectureRoutes.stack
    .filter((l) => l.route)
    .map((l) => l.route.path);
  const lecReportIdx = lecPaths.indexOf("/reports/lectures");
  const stuReportIdx = lecPaths.indexOf("/reports/students");
  const byIdIdx = lecPaths.indexOf("/:id");
  assert.ok(lecReportIdx !== -1 && lecReportIdx < byIdIdx);
  assert.ok(stuReportIdx !== -1 && stuReportIdx < byIdIdx);

  // Role scopes
  assert.deepEqual(resolveLectureReportScope({ role: "admin" }), { ownOnly: false });
  assert.deepEqual(
    resolveLectureReportScope({
      role: "staff",
      assignedRole: { isActive: true, permissions: ["lectures.manage_own"] },
    }),
    { ownOnly: true }
  );
  assert.deepEqual(
    resolveLectureReportScope({
      role: "staff",
      assignedRole: { isActive: true, permissions: ["reports.view"] },
    }),
    { ownOnly: false }
  );
  assert.throws(
    () =>
      resolveLectureReportScope({
        role: "staff",
        assignedRole: { isActive: true, permissions: ["notes.view"] },
      }),
    (err) => err.statusCode === 403
  );
  assert.throws(
    () => resolveLectureReportScope({ role: "student" }),
    (err) => err.statusCode === 403
  );
});

// ============================================================
// 3. PAYLOAD VALIDATION & ANTI-INFLATION
// ============================================================
test("validation: rejects restricted fields, negative, NaN, infinite, and oversized inputs", () => {
  for (const field of [
    "instituteId",
    "studentId",
    "userId",
    "isCompleted",
    "completedAt",
    "watchedSeconds",
    "completionPercent",
    "maxPositionSeconds",
  ]) {
    assert.throws(
      () => validateProgressPayload({ positionSeconds: 10, [field]: 1 }),
      (err) => err.code === "PROGRESS_RESTRICTED_FIELD" && err.statusCode === 400
    );
  }

  for (const badPos of [-5, NaN, Infinity, "10", 999999]) {
    assert.throws(
      () => validateProgressPayload({ positionSeconds: badPos }),
      (err) => err.code === "PROGRESS_INVALID_VALUE" && err.statusCode === 400
    );
  }

  assert.throws(
    () => validateProgressPayload({ positionSeconds: 10, watchedDeltaSeconds: 500 }),
    (err) => err.code === "PROGRESS_INVALID_VALUE"
  );

  assert.throws(
    () => validateProgressPayload({ positionSeconds: 10, eventType: "hack" }),
    (err) => err.code === "PROGRESS_INVALID_EVENT"
  );
});

test("watch-time logic: seek/duplicate/pause/threshold/non-reverting completion", () => {
  const t0 = new Date("2026-01-01T10:00:00.000Z");

  // First heartbeat on a 100s lecture
  const r1 = computeNextProgressState({
    existing: null,
    input: {
      positionSeconds: 15,
      watchedDeltaSeconds: 15,
      durationSeconds: 100,
      eventType: "heartbeat",
      heartbeatId: "hb-1",
    },
    authoritativeDurationSeconds: 100,
    now: t0,
    completionThresholdPercent: DEFAULT_COMPLETION_THRESHOLD_PERCENT,
  });
  assert.equal(r1.isDuplicate, false);
  assert.equal(r1.next.watchedSeconds, 15);
  assert.equal(r1.next.maxPositionSeconds, 15);
  assert.equal(r1.next.completionPercent, 15);
  assert.equal(r1.next.isCompleted, false);

  // Duplicate heartbeatId is ignored
  const dup = computeNextProgressState({
    existing: r1.next,
    input: {
      positionSeconds: 30,
      watchedDeltaSeconds: 15,
      eventType: "heartbeat",
      heartbeatId: "hb-1",
    },
    authoritativeDurationSeconds: 100,
    now: new Date(t0.getTime() + 15000),
  });
  assert.equal(dup.isDuplicate, true);
  assert.equal(dup.next.watchedSeconds, 15);

  // Seeking forward to 95s must NOT inflate watchedSeconds, maxPositionSeconds, or complete lecture
  const seekFwd = computeNextProgressState({
    existing: r1.next,
    input: {
      positionSeconds: 95,
      watchedDeltaSeconds: 80,
      eventType: "seek",
      heartbeatId: "hb-seek",
    },
    authoritativeDurationSeconds: 100,
    now: new Date(t0.getTime() + 2000),
  });
  assert.equal(seekFwd.next.lastPositionSeconds, 95);
  assert.equal(seekFwd.next.maxPositionSeconds, 15);
  assert.equal(seekFwd.next.watchedSeconds, 15);
  assert.equal(seekFwd.next.isCompleted, false);

  // Inflated delta is clamped by server elapsed time
  const inflated = computeNextProgressState({
    existing: r1.next,
    input: {
      positionSeconds: 20,
      watchedDeltaSeconds: 90,
      eventType: "heartbeat",
      heartbeatId: "hb-inflated",
    },
    authoritativeDurationSeconds: 100,
    now: new Date(t0.getTime() + 5000), // elapsed 5s => bound = 5*2 + 5 = 15s
  });
  assert.equal(inflated.next.watchedSeconds, 30);

  // Reaching >= 90% completes lecture; seeking backwards afterwards never reverts completion or maxPositionSeconds
  const nearDone = {
    ...r1.next,
    lastPositionSeconds: 80,
    maxPositionSeconds: 80,
    watchedSeconds: 80,
    completionPercent: 80,
    lastEventAt: t0,
    lastHeartbeatId: "hb-80",
  };
  const completed = computeNextProgressState({
    existing: nearDone,
    input: {
      positionSeconds: 92,
      watchedDeltaSeconds: 12,
      eventType: "heartbeat",
      heartbeatId: "hb-92",
    },
    authoritativeDurationSeconds: 100,
    now: new Date(t0.getTime() + 12000),
  });
  assert.equal(completed.next.isCompleted, true);
  assert.ok(completed.next.completedAt instanceof Date);
  assert.equal(completed.next.completionPercent, 92);

  const rewind = computeNextProgressState({
    existing: completed.next,
    input: {
      positionSeconds: 5,
      watchedDeltaSeconds: 0,
      eventType: "seek",
      heartbeatId: "hb-rewind",
    },
    authoritativeDurationSeconds: 100,
    now: new Date(t0.getTime() + 15000),
  });
  assert.equal(rewind.next.isCompleted, true);
  assert.equal(rewind.next.completedAt.getTime(), completed.next.completedAt.getTime());
  assert.equal(rewind.next.maxPositionSeconds, 92);
  assert.equal(rewind.next.lastPositionSeconds, 5);
  assert.equal(rewind.next.completionPercent, 92);

  // Zero / missing duration never crashes or divides by zero
  const zeroDur = computeNextProgressState({
    existing: null,
    input: {
      positionSeconds: 40,
      watchedDeltaSeconds: 10,
      durationSeconds: 0,
      eventType: "heartbeat",
      heartbeatId: "hb-zero",
    },
    authoritativeDurationSeconds: 0,
    now: t0,
  });
  assert.equal(zeroDur.next.completionPercent, 0);
  assert.equal(zeroDur.next.isCompleted, false);
  assert.equal(zeroDur.next.watchedSeconds, 10);
});

// ============================================================
// 4. AUTHORIZATION & TENANT ISOLATION FOR PROGRESS APIs
// ============================================================
test("progress service: enforces student isolation, active status, admission eligibility, and Published status", async () => {
  const instA = makeId();
  const instB = makeId();
  const courseA = makeId();
  const batchA = makeId();
  const batchOther = makeId();
  const studentA = makeId();
  const lectureId = makeId();

  const userA = { _id: makeId(), role: "student", studentRecord: studentA, instituteId: instA };
  const staffUser = { _id: makeId(), role: "staff", instituteId: instA };

  const progressModel = createInMemoryProgressModel();

  const baseMocks = ({
    studentDoc = { _id: studentA, instituteId: instA, status: "active" },
    admissions = [{ _id: makeId(), student_id: studentA, course_id: courseA, batch_id: batchA, status: "Active" }],
    lectureDoc = {
      _id: lectureId,
      instituteId: instA,
      course_id: courseA,
      batch_ids: [batchA],
      status: "Published",
      mediaStatus: "active",
      durationSeconds: 200,
    },
  } = {}) => ({
    studentModel: { findOne: () => makeLeanQuery(studentDoc) },
    admissionModel: { find: () => makeLeanQuery(admissions) },
    lectureModel: { findOne: () => makeLeanQuery(lectureDoc) },
    progressModel,
  });

  // Staff cannot impersonate students
  await assert.rejects(
    () =>
      getStudentLectureProgress({
        instituteId: instA,
        user: staffUser,
        lectureId,
        ...baseMocks(),
      }),
    (err) => err.statusCode === 403
  );

  // Inactive student rejected
  await assert.rejects(
    () =>
      getStudentLectureProgress({
        instituteId: instA,
        user: userA,
        lectureId,
        ...baseMocks({ studentDoc: null }),
      }),
    (err) => err.statusCode === 403
  );

  // Wrong batch admission rejected
  await assert.rejects(
    () =>
      upsertStudentLectureProgress({
        instituteId: instA,
        user: userA,
        lectureId,
        payload: { positionSeconds: 10, watchedDeltaSeconds: 10 },
        ...baseMocks({
          admissions: [{ _id: makeId(), student_id: studentA, course_id: courseA, batch_id: batchOther, status: "Active" }],
        }),
      }),
    (err) => err.statusCode === 403
  );

  // Draft / Archived lecture rejected
  await assert.rejects(
    () =>
      upsertStudentLectureProgress({
        instituteId: instA,
        user: userA,
        lectureId,
        payload: { positionSeconds: 10, watchedDeltaSeconds: 10 },
        ...baseMocks({
          lectureDoc: {
            _id: lectureId,
            instituteId: instA,
            course_id: courseA,
            batch_ids: [],
            status: "Draft",
            mediaStatus: "active",
            durationSeconds: 200,
          },
        }),
      }),
    (err) => err.statusCode === 404
  );

  // Valid create + update + cross-institute isolation
  const created = await upsertStudentLectureProgress({
    instituteId: instA,
    user: userA,
    lectureId,
    payload: { positionSeconds: 20, watchedDeltaSeconds: 20, eventType: "heartbeat", heartbeatId: "c1" },
    ...baseMocks(),
  });
  assert.equal(created.lastPositionSeconds, 20);
  assert.equal(created.completionPercent, 10);

  // Cross-institute request cannot see instA progress
  const instBRead = await getStudentLectureProgress({
    instituteId: instB,
    user: userA,
    lectureId,
    ...baseMocks({
      studentDoc: { _id: studentA, instituteId: instB, status: "active" },
      lectureDoc: {
        _id: lectureId,
        instituteId: instB,
        course_id: courseA,
        batch_ids: [batchA],
        status: "Published",
        mediaStatus: "active",
        durationSeconds: 200,
      },
    }),
  });
  assert.equal(instBRead.hasStarted, false);
  assert.equal(instBRead.watchedSeconds, 0);
});

// ============================================================
// 5. ADMIN & STAFF ENGAGEMENT REPORTS
// ============================================================
test("reports: accurate eligible denominator, deduplication, manage_own scope, filters, and zero-division safety", async () => {
  const instA = makeId();
  const course1 = { _id: makeId(), courseTitle: "Physics" };
  const subject1 = { _id: makeId(), subjectName: "Optics" };
  const batch1 = { _id: makeId(), name: "Batch A" };
  const batch2 = { _id: makeId(), name: "Batch B" };
  const staff1 = makeId();
  const staff2 = makeId();

  const lec1 = {
    _id: makeId(),
    instituteId: instA,
    title: "Wave Optics",
    course_id: course1,
    subject_id: subject1,
    batch_ids: [batch1._id],
    status: "Published",
    createdBy: staff1,
    durationSeconds: 600,
  };
  const lecZeroEligible = {
    _id: makeId(),
    instituteId: instA,
    title: "Advanced Quantum",
    course_id: course1,
    subject_id: subject1,
    batch_ids: [makeId()], // no active admissions
    status: "Published",
    createdBy: staff2,
    durationSeconds: 600,
  };

  const s1 = { _id: makeId(), instituteId: instA, firstName: "Asha", surname: "Rao", rollNo: "R01", status: "active" };
  const s2 = { _id: makeId(), instituteId: instA, firstName: "Bala", surname: "Dev", rollNo: "R02", status: "active" };
  const s3OtherBatch = { _id: makeId(), instituteId: instA, firstName: "Cia", surname: "Sen", rollNo: "R03", status: "active" };

  // s1 has TWO admissions matching lec1 course+batch — must be counted ONCE
  const admissions = [
    { student_id: s1._id, course_id: course1._id, batch_id: batch1, status: "Active" },
    { student_id: s1._id, course_id: course1._id, batch_id: batch1, status: "Active" },
    { student_id: s2._id, course_id: course1._id, batch_id: batch1, status: "Active" },
    { student_id: s3OtherBatch._id, course_id: course1._id, batch_id: batch2, status: "Active" },
  ];

  const allLectures = [lec1, lecZeroEligible];
  const allStudents = [s1, s2, s3OtherBatch];

  const progressModel = createInMemoryProgressModel([
    {
      instituteId: instA,
      studentId: s1._id,
      lectureId: lec1._id,
      lastPositionSeconds: 580,
      watchedSeconds: 580,
      completionPercent: 96.67,
      isCompleted: true,
      lastWatchedAt: new Date("2026-02-10T10:00:00.000Z"),
    },
    {
      instituteId: instA,
      studentId: s3OtherBatch._id, // NOT eligible for batch1-only lecture
      lectureId: lec1._id,
      lastPositionSeconds: 300,
      watchedSeconds: 300,
      completionPercent: 50,
      isCompleted: false,
      lastWatchedAt: new Date("2026-02-11T10:00:00.000Z"),
    },
  ]);

  const makeMocks = () => ({
    lectureModel: {
      countDocuments: async (filter) =>
        allLectures.filter((l) => {
          if (filter.createdBy && String(l.createdBy) !== String(filter.createdBy)) return false;
          if (filter._id && String(l._id) !== String(filter._id)) return false;
          return true;
        }).length,
      find: (filter) =>
        makeLeanQuery(
          allLectures.filter((l) => {
            if (filter.createdBy && String(l.createdBy) !== String(filter.createdBy)) return false;
            if (filter._id && String(l._id) !== String(filter._id)) return false;
            return true;
          })
        ),
    },
    studentModel: {
      find: (filter) => {
        const rows = allStudents.filter((s) => {
          if (filter._id?.$in) {
            return filter._id.$in.map(String).includes(String(s._id));
          }
          return true;
        });
        return makeLeanQuery(rows);
      },
    },
    admissionModel: { find: () => makeLeanQuery(admissions) },
    progressModel,
  });

  // Admin sees both lectures; lec1 has 2 eligible (deduped), 1 started, 1 completed => 50%; zero-eligible => 0%
  const adminReport = await getLectureWiseReport({
    instituteId: instA,
    user: { _id: makeId(), role: "admin" },
    query: {},
    ...makeMocks(),
  });
  assert.equal(adminReport.rows.length, 2);
  const row1 = adminReport.rows.find((r) => r.lectureId === String(lec1._id));
  assert.equal(row1.eligibleStudents, 2);
  assert.equal(row1.studentsStarted, 1);
  assert.equal(row1.studentsNotStarted, 1);
  assert.equal(row1.studentsCompleted, 1);
  assert.equal(row1.completionRate, 50);

  const rowZero = adminReport.rows.find((r) => r.lectureId === String(lecZeroEligible._id));
  assert.equal(rowZero.eligibleStudents, 0);
  assert.equal(rowZero.completionRate, 0);

  // Staff with manage_own only sees lec1
  const ownReport = await getLectureWiseReport({
    instituteId: instA,
    user: {
      _id: staff1,
      role: "staff",
      assignedRole: { isActive: true, permissions: ["lectures.manage_own"] },
    },
    query: {},
    ...makeMocks(),
  });
  assert.equal(ownReport.rows.length, 1);
  assert.equal(ownReport.rows[0].lectureId, String(lec1._id));

  // Student-wise report supports not_started for a specific lecture
  const notStarted = await getStudentWiseReport({
    instituteId: instA,
    user: { _id: makeId(), role: "admin" },
    query: { lecture_id: String(lec1._id), completion_status: "not_started" },
    ...makeMocks(),
  });
  assert.equal(notStarted.rows.length, 1);
  assert.equal(notStarted.rows[0].student.id, String(s2._id));
  assert.equal(notStarted.rows[0].progressStatus, "Not Started");

  // not_started without lecture_id is rejected to avoid unbounded cross-product
  await assert.rejects(
    () =>
      getStudentWiseReport({
        instituteId: instA,
        user: { _id: makeId(), role: "admin" },
        query: { completion_status: "not_started" },
        ...makeMocks(),
      }),
    (err) => err.code === "REPORT_LECTURE_REQUIRED_FOR_NOT_STARTED"
  );
});
