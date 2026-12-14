import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, test } from "node:test";
import mongoose from "mongoose";

import {
  ALL_PERMISSION_KEYS,
  PERMISSIONS,
  STUDENT_PERMISSIONS,
} from "../src/constants/permissions.js";
import { requirePermission } from "../src/middleware/permission.middleware.js";
import Batch from "../src/models/Batch.js";
import Course from "../src/models/Course.js";
import LiveClass, {
  ALLOWED_LIVE_CLASS_TRANSITIONS,
  LIVE_CLASS_PROVIDERS,
  LIVE_CLASS_STATUSES,
  canTransitionLiveClassStatus,
} from "../src/models/LiveClass.js";
import LiveClassAttendance, {
  LIVE_CLASS_ATTENDANCE_EVENT_SOURCES,
  LIVE_CLASS_ATTENDANCE_STATUSES,
} from "../src/models/LiveClassAttendance.js";
import Role from "../src/models/Role.js";
import Student from "../src/models/Student.js";
import StudentAdmission from "../src/models/StudentAdmission.js";
import Subject from "../src/models/Subject.js";
import User from "../src/models/User.js";
import {
  JITSI_PROVIDER_CAPABILITIES,
  jitsiProviderAdapter,
} from "../src/services/liveClass/jitsiProvider.adapter.js";
import {
  assertStudentEligibleForLiveClass,
  assertValidLiveClassStatusTransition,
  canUserAccessLiveClass,
  parseUtcScheduleRange,
  requireTrustedInstituteId,
  validateLiveClassReferences,
} from "../src/services/liveClass/liveClassPolicy.service.js";
import {
  LiveClassProviderError,
  getLiveClassProviderAdapter,
  listRegisteredLiveClassProviders,
  registerLiveClassProvider,
} from "../src/services/liveClass/providerAdapter.js";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const databaseName = `ems_live_classes_foundation_test_${runId}`;
const mongodbUri =
  process.env.EMS_LIVE_CLASSES_TEST_URI ||
  `mongodb://127.0.0.1:27017/${databaseName}`;

const assertIsolatedTestUri = (uri) => {
  const parsed = new URL(uri);
  const host = parsed.hostname.toLowerCase();
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));

  assert.ok(
    ["127.0.0.1", "localhost", "::1"].includes(host),
    "Live Classes foundation tests only accept a local MongoDB server."
  );
  assert.ok(
    /^ems_live_classes_foundation_test_[a-z0-9_]+$/i.test(dbName),
    "Tests require a dedicated ems_live_classes_foundation_test_* database."
  );
};

assertIsolatedTestUri(mongodbUri);

const createMockRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
};

describe("Live Classes Phase 1 — Backend Foundation", () => {
  const instituteA = new mongoose.Types.ObjectId();
  const instituteB = new mongoose.Types.ObjectId();

  let courseA;
  let courseB;
  let subjectA;
  let subjectInactiveA;
  let subjectB;
  let batchA;
  let batchA2;
  let batchB;
  let adminA;
  let staffA;
  let staffAOther;
  let staffB;
  let studentRecordA;
  let studentRecordB;
  let studentUserA;
  let studentUserUnlinked;

  before(async () => {
    await mongoose.connect(mongodbUri, { serverSelectionTimeoutMS: 10000 });
    await Promise.all([
      LiveClass.syncIndexes(),
      LiveClassAttendance.syncIndexes(),
      Role.syncIndexes(),
      Subject.syncIndexes(),
      Batch.syncIndexes(),
      Student.syncIndexes(),
    ]);

    subjectA = await Subject.create({
      instituteId: instituteA,
      subjectName: "Node.js Runtime",
      subjectCode: `NODE-${runId.slice(-6)}`.toUpperCase(),
      status: "Active",
    });

    subjectInactiveA = await Subject.create({
      instituteId: instituteA,
      subjectName: "Legacy Module",
      subjectCode: `LEG-${runId.slice(-6)}`.toUpperCase(),
      status: "Inactive",
    });

    subjectB = await Subject.create({
      instituteId: instituteB,
      subjectName: "Institute B Subject",
      subjectCode: `SUBB-${runId.slice(-6)}`.toUpperCase(),
      status: "Active",
    });

    courseA = await Course.create({
      instituteId: instituteA,
      courseTitle: "Backend Engineering",
      courseType: "Online",
      subjects: [subjectA._id],
      mrp: 10000,
      price: 8000,
      status: "Published",
    });

    courseB = await Course.create({
      instituteId: instituteB,
      courseTitle: "Institute B Course",
      courseType: "Online",
      subjects: [subjectB._id],
      mrp: 10000,
      price: 8000,
      status: "Published",
    });

    batchA = await Batch.create({
      instituteId: instituteA,
      course_id: courseA._id,
      batch_name: `Batch A1 ${runId}`,
      max_seats: 30,
      available_seats: 29,
      status: "Ongoing",
    });

    batchA2 = await Batch.create({
      instituteId: instituteA,
      course_id: courseA._id,
      batch_name: `Batch A2 ${runId}`,
      max_seats: 30,
      available_seats: 30,
      status: "Ongoing",
    });

    batchB = await Batch.create({
      instituteId: instituteB,
      course_id: courseB._id,
      batch_name: `Batch B1 ${runId}`,
      max_seats: 30,
      available_seats: 30,
      status: "Ongoing",
    });

    const teacherRoleA = await Role.create({
      instituteId: instituteA,
      name: `live_teacher_${runId}`.toLowerCase(),
      label: "Live Class Teacher",
      roleType: "staff",
      isSystem: false,
      isActive: true,
      permissions: [
        PERMISSIONS.LIVE_CLASSES_VIEW,
        PERMISSIONS.LIVE_CLASSES_CONDUCT,
        PERMISSIONS.LIVE_CLASSES_ATTENDANCE_VIEW,
      ],
    });

    adminA = await User.create({
      instituteId: instituteA,
      name: "Admin A",
      email: `admin-a-${runId}@test.invalid`,
      password: "StrongTestPassword!123",
      role: "admin",
      status: "active",
    });

    staffA = await User.create({
      instituteId: instituteA,
      name: "Faculty A",
      email: `staff-a-${runId}@test.invalid`,
      password: "StrongTestPassword!123",
      role: "staff",
      assignedRole: teacherRoleA._id,
      status: "active",
    });

    staffAOther = await User.create({
      instituteId: instituteA,
      name: "Other Faculty A",
      email: `staff-a-other-${runId}@test.invalid`,
      password: "StrongTestPassword!123",
      role: "staff",
      assignedRole: teacherRoleA._id,
      status: "active",
    });

    staffB = await User.create({
      instituteId: instituteB,
      name: "Faculty B",
      email: `staff-b-${runId}@test.invalid`,
      password: "StrongTestPassword!123",
      role: "staff",
      status: "active",
    });

    studentRecordA = await Student.create({
      instituteId: instituteA,
      rollNo: `R-A-${runId}`,
      firstName: "Aarav",
      surname: "Sharma",
      mobile: "9999900001",
      email: `student-a-${runId}@test.invalid`,
      status: "active",
    });

    studentRecordB = await Student.create({
      instituteId: instituteB,
      rollNo: `R-B-${runId}`,
      firstName: "Diya",
      surname: "Patel",
      mobile: "9999900002",
      email: `student-b-${runId}@test.invalid`,
      status: "active",
    });

    studentUserA = await User.create({
      instituteId: instituteA,
      name: "Aarav Sharma",
      email: `student-user-a-${runId}@test.invalid`,
      password: "StrongTestPassword!123",
      role: "student",
      studentRecord: studentRecordA._id,
      status: "active",
    });

    studentUserUnlinked = await User.create({
      instituteId: instituteA,
      name: "Unlinked Student",
      email: `student-unlinked-${runId}@test.invalid`,
      password: "StrongTestPassword!123",
      role: "student",
      studentRecord: null,
      status: "active",
    });

    await StudentAdmission.create({
      instituteId: instituteA,
      student_id: studentRecordA._id,
      course_id: courseA._id,
      batch_id: batchA._id,
      course_fee: 8000,
      final_amount: 8000,
      admission_date: new Date("2026-01-10T00:00:00.000Z"),
      status: "Active",
    });

    await StudentAdmission.create({
      instituteId: instituteA,
      student_id: studentRecordA._id,
      course_id: courseA._id,
      batch_id: batchA2._id,
      course_fee: 8000,
      final_amount: 8000,
      admission_date: new Date("2026-01-10T00:00:00.000Z"),
      status: "Dropped",
    });
  });

  after(async () => {
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  test("permissions include minimum Live Classes keys without polluting student permissions", () => {
    const expectedKeys = [
      "live_classes.view",
      "live_classes.create",
      "live_classes.manage",
      "live_classes.conduct",
      "live_classes.attendance.view",
      "live_classes.attendance.manage",
    ];

    for (const key of expectedKeys) {
      assert.ok(ALL_PERMISSION_KEYS.includes(key), `Missing permission ${key}`);
      assert.ok(!STUDENT_PERMISSIONS.includes(key), `Staff permission ${key} leaked into STUDENT_PERMISSIONS`);
    }

    assert.equal(PERMISSIONS.LIVE_CLASSES_VIEW, "live_classes.view");
    assert.equal(PERMISSIONS.LIVE_CLASSES_CREATE, "live_classes.create");
    assert.equal(PERMISSIONS.LIVE_CLASSES_MANAGE, "live_classes.manage");
    assert.equal(PERMISSIONS.LIVE_CLASSES_CONDUCT, "live_classes.conduct");
    assert.equal(PERMISSIONS.LIVE_CLASSES_ATTENDANCE_VIEW, "live_classes.attendance.view");
    assert.equal(PERMISSIONS.LIVE_CLASSES_ATTENDANCE_MANAGE, "live_classes.attendance.manage");
  });

  test("requirePermission enforces admin, staff assignedRole, and rejects students", async () => {
    const middleware = requirePermission(PERMISSIONS.LIVE_CLASSES_CONDUCT);

    // Admin allowed
    {
      let nextCalled = false;
      const res = createMockRes();
      await middleware({ user: { role: "admin" } }, res, () => {
        nextCalled = true;
      });
      assert.equal(nextCalled, true);
    }

    // Staff with permission allowed
    {
      let nextCalled = false;
      const res = createMockRes();
      await middleware(
        {
          user: {
            role: "staff",
            assignedRole: {
              isActive: true,
              permissions: [PERMISSIONS.LIVE_CLASSES_CONDUCT],
            },
          },
        },
        res,
        () => {
          nextCalled = true;
        }
      );
      assert.equal(nextCalled, true);
    }

    // Staff without required permission denied (403)
    {
      let nextCalled = false;
      const res = createMockRes();
      await middleware(
        {
          user: {
            role: "staff",
            assignedRole: {
              isActive: true,
              permissions: [PERMISSIONS.LIVE_CLASSES_VIEW],
            },
          },
        },
        res,
        () => {
          nextCalled = true;
        }
      );
      assert.equal(nextCalled, false);
      assert.equal(res.statusCode, 403);
    }

    // Student rejected by staff permission middleware (403)
    {
      let nextCalled = false;
      const res = createMockRes();
      await middleware({ user: { role: "student" } }, res, () => {
        nextCalled = true;
      });
      assert.equal(nextCalled, false);
      assert.equal(res.statusCode, 403);
    }
  });

  test("LiveClass schema validation, UTC schedule checks, lifecycle transitions, and indexes", async () => {
    const start = new Date("2026-12-20T09:00:00.000Z");
    const end = new Date("2026-12-20T10:00:00.000Z");

    // Reject end <= start
    await assert.rejects(
      LiveClass.create({
        instituteId: instituteA,
        title: "Invalid Time Class",
        course_id: courseA._id,
        batch_id: batchA._id,
        facultyId: staffA._id,
        scheduledStartAt: end,
        scheduledEndAt: start,
        createdBy: adminA._id,
      }),
      /scheduledEndAt must be later than scheduledStartAt/
    );

    // Reject invalid provider
    await assert.rejects(
      LiveClass.create({
        instituteId: instituteA,
        title: "Unsupported Provider",
        course_id: courseA._id,
        batch_id: batchA._id,
        facultyId: staffA._id,
        scheduledStartAt: start,
        scheduledEndAt: end,
        provider: "public_zoom",
        createdBy: adminA._id,
      }),
      /Unsupported live class provider/
    );

    const descriptor = jitsiProviderAdapter.generateRoomDescriptor({
      instituteId: instituteA,
      courseId: courseA._id,
      batchId: batchA._id,
    });

    const created = await LiveClass.create({
      instituteId: instituteA,
      title: "Architecture Intro",
      description: "UTC scheduled session",
      course_id: courseA._id,
      subject_id: subjectA._id,
      batch_id: batchA._id,
      facultyId: staffA._id,
      scheduledStartAt: start,
      scheduledEndAt: end,
      provider: descriptor.provider,
      providerRoomId: descriptor.providerRoomId,
      providerMetadata: descriptor.providerMetadata,
      createdBy: adminA._id,
    });

    assert.equal(created.status, "Draft");
    assert.equal(created.provider, "jitsi");
    assert.match(created.providerRoomId, /^ems_lc_[a-f0-9]{32}$/);

    // Invalid lifecycle jump Draft -> Completed must fail
    created.status = "Completed";
    await assert.rejects(
      created.save(),
      /Invalid live class status transition from "Draft" to "Completed"/
    );

    // Reload clean document and perform valid transitions Draft -> Scheduled -> Live -> Completed
    const liveClass = await LiveClass.findById(created._id);
    assert.ok(liveClass);
    liveClass.status = "Scheduled";
    await liveClass.save();
    liveClass.status = "Live";
    await liveClass.save();
    liveClass.status = "Completed";
    await liveClass.save();

    // Terminal state Completed -> Live must fail
    liveClass.status = "Live";
    await assert.rejects(
      liveClass.save(),
      /Invalid live class status transition from "Completed" to "Live"/
    );

    // Duplicate providerRoomId across institutes must fail unique index
    await assert.rejects(
      LiveClass.create({
        instituteId: instituteB,
        title: "Collision Attempt",
        course_id: courseB._id,
        batch_id: batchB._id,
        facultyId: staffB._id,
        scheduledStartAt: start,
        scheduledEndAt: end,
        provider: "jitsi",
        providerRoomId: descriptor.providerRoomId,
        createdBy: staffB._id,
      }),
      (err) => err?.code === 11000
    );

    const indexes = await LiveClass.collection.indexes();
    const indexNames = indexes.map((idx) => idx.name);
    assert.ok(indexNames.includes("uniq_live_class_provider_room"));
    assert.ok(indexNames.includes("idx_live_class_institute_batch_schedule"));
    assert.ok(indexNames.includes("idx_live_class_institute_faculty_schedule"));
    assert.ok(indexNames.includes("idx_live_class_institute_course_status"));
    assert.ok(indexNames.includes("idx_live_class_institute_status_start"));

    assert.deepEqual(LIVE_CLASS_STATUSES, [
      "Draft",
      "Scheduled",
      "Live",
      "Completed",
      "Cancelled",
    ]);
    assert.deepEqual(LIVE_CLASS_PROVIDERS, ["google_meet", "jitsi"]);
    assert.equal(canTransitionLiveClassStatus("Scheduled", "Live"), true);
    assert.equal(canTransitionLiveClassStatus("Cancelled", "Scheduled"), false);
    assert.deepEqual(ALLOWED_LIVE_CLASS_TRANSITIONS.Completed, []);
  });

  test("LiveClassAttendance enforces uniqueness per institute+class+student and override audit rules", async () => {
    const start = new Date("2026-12-21T09:00:00.000Z");
    const end = new Date("2026-12-21T10:00:00.000Z");

    const liveClass = await LiveClass.create({
      instituteId: instituteA,
      title: "Attendance Test Class",
      course_id: courseA._id,
      batch_id: batchA._id,
      facultyId: staffA._id,
      scheduledStartAt: start,
      scheduledEndAt: end,
      status: "Scheduled",
      createdBy: adminA._id,
    });

    // Reject manualOverride without overrideReason/updatedBy
    await assert.rejects(
      LiveClassAttendance.create({
        instituteId: instituteA,
        liveClassId: liveClass._id,
        student_id: studentRecordA._id,
        attendanceStatus: "Present",
        manualOverride: true,
      }),
      /overrideReason of at least 3 characters is required/
    );

    // Reject negative duration
    await assert.rejects(
      LiveClassAttendance.create({
        instituteId: instituteA,
        liveClassId: liveClass._id,
        student_id: studentRecordA._id,
        totalDurationSeconds: -5,
      }),
      /totalDurationSeconds cannot be negative/
    );

    // Reject untrusted client-reported event source
    await assert.rejects(
      LiveClassAttendance.create({
        instituteId: instituteA,
        liveClassId: liveClass._id,
        student_id: studentRecordA._id,
        events: [
          {
            eventType: "join",
            occurredAt: new Date(),
            source: "client_browser",
          },
        ],
      }),
      /Invalid attendance event source/
    );

    const attendance = await LiveClassAttendance.create({
      instituteId: instituteA,
      liveClassId: liveClass._id,
      student_id: studentRecordA._id,
      attendanceStatus: "Present",
      totalDurationSeconds: 1800,
      lastJoinedAt: start,
      lastLeftAt: new Date("2026-12-21T09:30:00.000Z"),
      events: [
        {
          eventType: "join",
          occurredAt: start,
          source: "server_verified",
          providerEventId: "evt_1",
        },
        {
          eventType: "leave",
          occurredAt: new Date("2026-12-21T09:30:00.000Z"),
          source: "provider_webhook",
          providerEventId: "evt_2",
        },
      ],
    });

    assert.equal(attendance.events.length, 2);

    // Duplicate record for same institute + liveClass + student must fail unique index
    await assert.rejects(
      LiveClassAttendance.create({
        instituteId: instituteA,
        liveClassId: liveClass._id,
        student_id: studentRecordA._id,
      }),
      (err) => err?.code === 11000
    );

    const indexes = await LiveClassAttendance.collection.indexes();
    const indexNames = indexes.map((idx) => idx.name);
    assert.ok(indexNames.includes("uniq_live_class_attendance_per_student"));
    assert.ok(indexNames.includes("idx_live_class_attendance_class_status"));
    assert.ok(indexNames.includes("idx_live_class_attendance_student_history"));

    assert.deepEqual(LIVE_CLASS_ATTENDANCE_STATUSES, [
      "Present",
      "Absent",
      "Late",
      "Partial",
      "Excused",
    ]);
    assert.ok(LIVE_CLASS_ATTENDANCE_EVENT_SOURCES.includes("provider_webhook"));
  });

  test("trusted institute isolation, cross-institute reference checks, staff scope, and student eligibility", async () => {
    // Never trust body/query/header instituteId when req.institute is absent
    assert.throws(
      () =>
        requireTrustedInstituteId({
          body: { instituteId: String(instituteA) },
          query: { instituteId: String(instituteA) },
          headers: { "x-institute-id": String(instituteA) },
        }),
      /Trusted institute context is missing/
    );

    assert.equal(
      String(requireTrustedInstituteId({ institute: { instituteId: instituteA } })),
      String(instituteA)
    );

    // Valid same-institute references
    const validated = await validateLiveClassReferences({
      instituteId: instituteA,
      course_id: courseA._id,
      subject_id: subjectA._id,
      batch_id: batchA._id,
      facultyId: staffA._id,
    });
    assert.equal(String(validated.course._id), String(courseA._id));
    assert.equal(String(validated.batch._id), String(batchA._id));

    // Cross-institute course/batch/subject/faculty must be rejected
    await assert.rejects(
      validateLiveClassReferences({
        instituteId: instituteA,
        course_id: courseB._id,
        batch_id: batchA._id,
        facultyId: staffA._id,
      }),
      /Course not found for this institute/
    );

    await assert.rejects(
      validateLiveClassReferences({
        instituteId: instituteA,
        course_id: courseA._id,
        batch_id: batchB._id,
        facultyId: staffA._id,
      }),
      /Batch not found for this institute/
    );

    await assert.rejects(
      validateLiveClassReferences({
        instituteId: instituteA,
        course_id: courseA._id,
        subject_id: subjectB._id,
        batch_id: batchA._id,
        facultyId: staffA._id,
      }),
      /Subject not found for this institute/
    );

    await assert.rejects(
      validateLiveClassReferences({
        instituteId: instituteA,
        course_id: courseA._id,
        subject_id: subjectInactiveA._id,
        batch_id: batchA._id,
        facultyId: staffA._id,
      }),
      /Selected subject is inactive/
    );

    await assert.rejects(
      validateLiveClassReferences({
        instituteId: instituteA,
        course_id: courseA._id,
        batch_id: batchA._id,
        facultyId: staffB._id,
      }),
      /Assigned faculty user was not found for this institute/
    );

    await assert.rejects(
      validateLiveClassReferences({
        instituteId: instituteA,
        course_id: courseA._id,
        batch_id: batchA._id,
        facultyId: studentUserA._id,
      }),
      /must have an admin or staff role/
    );

    // Staff resource-scope authorization
    const classForStaffA = await LiveClass.create({
      instituteId: instituteA,
      title: "Scoped Live Class",
      course_id: courseA._id,
      batch_id: batchA._id,
      facultyId: staffA._id,
      scheduledStartAt: new Date("2026-12-22T09:00:00.000Z"),
      scheduledEndAt: new Date("2026-12-22T10:00:00.000Z"),
      status: "Scheduled",
      createdBy: adminA._id,
    });

    const populatedStaffA = await User.findById(staffA._id).populate("assignedRole");
    const populatedStaffAOther = await User.findById(staffAOther._id).populate("assignedRole");

    assert.equal(
      canUserAccessLiveClass({
        user: adminA,
        liveClass: classForStaffA,
        requiredPermission: PERMISSIONS.LIVE_CLASSES_CONDUCT,
      }).allowed,
      true
    );

    assert.equal(
      canUserAccessLiveClass({
        user: populatedStaffA,
        liveClass: classForStaffA,
        requiredPermission: PERMISSIONS.LIVE_CLASSES_CONDUCT,
      }).allowed,
      true
    );

    // Staff from same institute without manage permission cannot conduct another faculty's class
    assert.equal(
      canUserAccessLiveClass({
        user: populatedStaffAOther,
        liveClass: classForStaffA,
        requiredPermission: PERMISSIONS.LIVE_CLASSES_CONDUCT,
      }).allowed,
      false
    );

    // Staff from Institute B denied even if same facultyId check wouldn't apply
    assert.equal(
      canUserAccessLiveClass({
        user: staffB,
        liveClass: classForStaffA,
        requiredPermission: PERMISSIONS.LIVE_CLASSES_VIEW,
      }).allowed,
      false
    );

    // Student eligibility requires active admission in assigned batch
    const eligible = await assertStudentEligibleForLiveClass({
      instituteId: instituteA,
      user: studentUserA,
      liveClassId: classForStaffA._id,
    });
    assert.equal(String(eligible.admission.batch_id), String(batchA._id));

    // Student with Dropped admission in batchA2 must be rejected
    const droppedBatchClass = await LiveClass.create({
      instituteId: instituteA,
      title: "Batch A2 Class",
      course_id: courseA._id,
      batch_id: batchA2._id,
      facultyId: staffA._id,
      scheduledStartAt: new Date("2026-12-23T09:00:00.000Z"),
      scheduledEndAt: new Date("2026-12-23T10:00:00.000Z"),
      status: "Scheduled",
      createdBy: adminA._id,
    });

    await assert.rejects(
      assertStudentEligibleForLiveClass({
        instituteId: instituteA,
        user: studentUserA,
        liveClassId: droppedBatchClass._id,
      }),
      /active admission in the assigned batch/
    );

    // Draft class must not be accessible to students even with active admission
    const draftClass = await LiveClass.create({
      instituteId: instituteA,
      title: "Draft Class",
      course_id: courseA._id,
      batch_id: batchA._id,
      facultyId: staffA._id,
      scheduledStartAt: new Date("2026-12-24T09:00:00.000Z"),
      scheduledEndAt: new Date("2026-12-24T10:00:00.000Z"),
      status: "Draft",
      createdBy: adminA._id,
    });

    await assert.rejects(
      assertStudentEligibleForLiveClass({
        instituteId: instituteA,
        user: studentUserA,
        liveClassId: draftClass._id,
      }),
      /not available to students/
    );

    // Unlinked student account rejected
    await assert.rejects(
      assertStudentEligibleForLiveClass({
        instituteId: instituteA,
        user: studentUserUnlinked,
        liveClassId: classForStaffA._id,
      }),
      /not linked to a student record/
    );

    // Cross-institute student access rejected
    await assert.rejects(
      assertStudentEligibleForLiveClass({
        instituteId: instituteB,
        user: studentUserA,
        liveClassId: classForStaffA._id,
      }),
      /Cross-institute access is forbidden/
    );

    // UTC schedule helper & transition helper
    const utcRange = parseUtcScheduleRange({
      scheduledStartAt: "2026-12-25T10:00:00.000Z",
      scheduledEndAt: "2026-12-25T11:30:00.000Z",
    });
    assert.equal(utcRange.scheduledStartAt.toISOString(), "2026-12-25T10:00:00.000Z");
    assert.throws(
      () => assertValidLiveClassStatusTransition("Draft", "Completed"),
      /Invalid live class status transition/
    );
  });

  test("provider adapter boundary supports Jitsi skeleton, blocks Phase 1 join/webhooks, and allows future providers", async () => {
    assert.ok(listRegisteredLiveClassProviders().includes("jitsi"));
    const adapter = getLiveClassProviderAdapter("jitsi");
    const caps = adapter.getPublicCapabilities();

    assert.deepEqual(caps, JITSI_PROVIDER_CAPABILITIES);
    assert.equal(caps.publicRoomsAllowed, false);
    assert.equal(caps.requiresAuthenticatedSession, true);
    assert.equal(caps.recordingSupported, false);
    assert.equal(caps.replaySupported, false);

    const desc1 = adapter.generateRoomDescriptor({
      instituteId: instituteA,
      courseId: courseA._id,
      batchId: batchA._id,
    });
    const desc2 = adapter.generateRoomDescriptor({
      instituteId: instituteA,
      courseId: courseA._id,
      batchId: batchA._id,
    });
    assert.notEqual(desc1.providerRoomId, desc2.providerRoomId);
    assert.ok(!desc1.providerRoomId.includes("meet.jit.si"));

    await assert.rejects(
      adapter.buildJoinSession({}),
      (err) =>
        err instanceof LiveClassProviderError &&
        err.statusCode === 501 &&
        err.code === "PROVIDER_JOIN_NOT_IMPLEMENTED_IN_PHASE_1"
    );

    await assert.rejects(
      adapter.verifyAttendanceWebhook({}),
      (err) =>
        err instanceof LiveClassProviderError &&
        err.statusCode === 501 &&
        err.code === "PROVIDER_WEBHOOK_NOT_IMPLEMENTED_IN_PHASE_1"
    );

    assert.throws(
      () => getLiveClassProviderAdapter("unknown_provider"),
      /Unsupported live class provider/
    );

    // Future provider adapter registration check
    registerLiveClassProvider({
      providerName: "custom_test_provider",
      generateRoomDescriptor: () => ({
        provider: "custom_test_provider",
        providerRoomId: `custom_${crypto.randomBytes(8).toString("hex")}`,
        providerMetadata: {},
      }),
      buildJoinSession: async () => ({}),
      verifyAttendanceWebhook: async () => ({}),
      getPublicCapabilities: () => ({
        provider: "custom_test_provider",
        recordingSupported: false,
      }),
    });

    assert.equal(
      getLiveClassProviderAdapter("custom_test_provider").providerName,
      "custom_test_provider"
    );
  });
});
