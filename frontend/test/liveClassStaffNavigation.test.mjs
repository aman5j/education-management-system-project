import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";

import {
  LIVE_CLASSES_ROUTE_PERMISSIONS,
  canAccessPermissionSpec,
  getUserPermissions,
  hasAnyPermission,
  hasPermission,
} from "../src/utils/permissions.js";
import {
  STAFF_ROUTE_PERMISSIONS,
  evaluateStaffRouteAccess,
} from "../src/components/auth/staffRoutePermissions.js";
import {
  buildFormStateFromLiveClass,
  formatAudienceSummary,
  formatConductorSummary,
  formatCourseSummary,
  getAvailableBatchOptions,
  getAvailableSubjectOptions,
  getClassRowPermissions,
  getCohostSyncMeta,
  getViewerRoleMeta,
  reconcileCourseDependentSelections,
  validateAndBuildLiveClassPayload,
} from "../src/pages/admin/liveClasses/liveClassHelpers.js";

const LIVE_CLASSES_ROUTE_PERMS = [
  "live_classes.view",
  "live_classes.create",
  "live_classes.conduct",
  "live_classes.join",
  "live_classes.manage",
];

test("frontend permission helpers enforce Staff vs Admin access for Live Classes including create-only and join-only", () => {
  const adminUser = { role: "admin" };
  const staffViewUser = {
    role: "staff",
    assignedRole: { permissions: ["live_classes.view"] },
  };
  const staffCreateOnlyUser = {
    role: "staff",
    assignedRole: { permissions: ["live_classes.create"] },
  };
  const staffJoinOnlyUser = {
    role: "staff",
    assignedRole: { permissions: ["live_classes.join"] },
  };
  const staffConductUser = {
    role: "staff",
    assignedRole: { permissions: ["live_classes.conduct"] },
  };
  const staffManageUser = {
    role: "staff",
    assignedRole: { permissions: ["live_classes.manage"] },
  };
  const staffNotesOnly = {
    role: "staff",
    assignedRole: { permissions: ["notes.view"] },
  };
  const staffNoPermissions = {
    role: "staff",
    assignedRole: { permissions: [] },
  };

  assert.equal(hasAnyPermission(adminUser, LIVE_CLASSES_ROUTE_PERMS), true);
  assert.equal(hasAnyPermission(staffViewUser, LIVE_CLASSES_ROUTE_PERMS), true);
  assert.equal(hasPermission(staffViewUser, "live_classes.create"), false);
  assert.equal(hasPermission(staffViewUser, "live_classes.manage"), false);

  assert.equal(hasAnyPermission(staffCreateOnlyUser, LIVE_CLASSES_ROUTE_PERMS), true);
  assert.equal(hasPermission(staffCreateOnlyUser, "live_classes.create"), true);
  assert.equal(hasPermission(staffCreateOnlyUser, "live_classes.manage"), false);
  assert.equal(hasPermission(staffCreateOnlyUser, "live_classes.conduct"), false);

  assert.equal(hasAnyPermission(staffJoinOnlyUser, LIVE_CLASSES_ROUTE_PERMS), true);
  assert.equal(hasPermission(staffJoinOnlyUser, "live_classes.join"), true);
  assert.equal(hasPermission(staffJoinOnlyUser, "live_classes.create"), false);
  assert.equal(hasPermission(staffJoinOnlyUser, "live_classes.conduct"), false);
  assert.equal(hasPermission(staffJoinOnlyUser, "live_classes.manage"), false);

  assert.equal(hasAnyPermission(staffConductUser, LIVE_CLASSES_ROUTE_PERMS), true);
  assert.equal(hasAnyPermission(staffManageUser, LIVE_CLASSES_ROUTE_PERMS), true);
  assert.equal(hasAnyPermission(staffNotesOnly, LIVE_CLASSES_ROUTE_PERMS), false);
  assert.equal(hasAnyPermission(staffNoPermissions, LIVE_CLASSES_ROUTE_PERMS), false);

  assert.equal(
    canAccessPermissionSpec(["live_classes.create"], LIVE_CLASSES_ROUTE_PERMS),
    true
  );
  assert.equal(
    canAccessPermissionSpec(["live_classes.join"], LIVE_CLASSES_ROUTE_PERMS),
    true
  );
  assert.equal(
    canAccessPermissionSpec(["notes.view"], LIVE_CLASSES_ROUTE_PERMS),
    false
  );
  assert.equal(
    canAccessPermissionSpec(["*"], LIVE_CLASSES_ROUTE_PERMS),
    true
  );
});

test("Sidebar, App.jsx, and RoleManagement expose Live Classes permissions properly", async () => {
  const sidebarSource = await fs.readFile(
    path.resolve(process.cwd(), "src/layout/Sidebar.jsx"),
    "utf8"
  );
  const appSource = await fs.readFile(
    path.resolve(process.cwd(), "src/App.jsx"),
    "utf8"
  );
  const roleMgmtSource = await fs.readFile(
    path.resolve(process.cwd(), "src/pages/admin/RoleManagement.jsx"),
    "utf8"
  );

  assert.ok(
    sidebarSource.includes(
      '{ label: "Live Classes", path: "/admin/live-classes", icon: FiVideo }'
    )
  );
  assert.match(
    sidebarSource,
    /"\/admin\/live-classes":\s*\[\s*"live_classes\.view",\s*"live_classes\.create",\s*"live_classes\.conduct",\s*"live_classes\.join",\s*"live_classes\.manage",?\s*\]/
  );
  assert.ok(
    sidebarSource.includes(
      '{ label: "Alert Notice", path: "/admin/alert-notices", icon: FiBell, adminOnly: true }'
    )
  );

  const routeMatches = appSource.match(
    /<PermissionRoute\s+anyPermissions=\{\[\s*"live_classes\.view",\s*"live_classes\.create",\s*"live_classes\.conduct",\s*"live_classes\.join",\s*"live_classes\.manage",?\s*\]\}\s*>/g
  );
  assert.equal(routeMatches?.length, 2);

  assert.ok(roleMgmtSource.includes('live_classes: "Live Classes"'));
});

test("liveClassHelpers handle multi-course, optional subject/batch, multi-conductor, audience modes, and legacy edit", () => {
  const courses = [
    {
      id: "c1",
      courseTitle: "Course 1",
      status: "Published",
      subjects: [
        { id: "s1", subjectName: "Subject 1", status: "Active" },
        { id: "s2", subjectName: "Inactive Subject", status: "Inactive" },
      ],
    },
    {
      id: "c2",
      courseTitle: "Course 2",
      status: "Published",
      subjects: [{ id: "s3", subjectName: "Subject 3", status: "Active" }],
    },
    {
      id: "c3",
      courseTitle: "Archived Course",
      status: "Archived",
      subjects: [{ id: "s4", subjectName: "Subject 4", status: "Active" }],
    },
  ];
  const batches = [
    { id: "b1", course_id: "c1", batch_name: "Batch 1", status: "Ongoing" },
    { id: "b2", course_id: "c2", batch_name: "Batch 2", status: "Upcoming" },
    { id: "b3", course_id: "c1", batch_name: "Closed Batch", status: "Closed" },
  ];

  // Multi-course subject & batch filtering
  assert.deepEqual(
    getAvailableSubjectOptions(courses, ["c1", "c2"]).map((s) => s.id),
    ["s1", "s3"]
  );
  assert.deepEqual(
    getAvailableBatchOptions(batches, ["c1", "c2"]).map((b) => b.id),
    ["b1", "b2"]
  );

  // Changing courses clears invalid subject/batch
  assert.deepEqual(
    reconcileCourseDependentSelections({
      nextCourseIds: ["c2"],
      courses,
      allBatches: batches,
      currentSubjectId: "s1",
      currentBatchId: "b1",
    }),
    { subject_id: "", batch_id: "" }
  );

  // No course and no batch supported with all/none audience
  const noScopeResult = validateAndBuildLiveClassPayload(
    {
      title: "Institute Orientation",
      description: "",
      courseIds: [],
      subject_id: "",
      batch_id: "",
      conductorIds: ["u1", "u2"],
      studentMode: "all",
      studentIds: [],
      facultyMode: "none",
      facultyIds: [],
      scheduledStartAt: "2027-03-01T09:00",
      scheduledEndAt: "2027-03-01T10:00",
    },
    {
      canAssignOthers: true,
      currentUserId: "u1",
      targetStatus: "Draft",
    }
  );
  assert.equal(noScopeResult.error, undefined);
  assert.deepEqual(noScopeResult.payload.courseIds, []);
  assert.equal(noScopeResult.payload.course_id, null);
  assert.equal(noScopeResult.payload.batch_id, null);
  assert.deepEqual(noScopeResult.payload.conductorIds, ["u1", "u2"]);
  assert.equal(noScopeResult.payload.facultyId, "u1");
  assert.equal(noScopeResult.payload.status, "Draft");

  // Unauthorized staff cannot assign other conductors even if passed in form
  const selfForcedResult = validateAndBuildLiveClassPayload(
    {
      title: "Self Session",
      description: "",
      courseIds: ["c1"],
      subject_id: "s1",
      batch_id: "b1",
      conductorIds: ["u2", "u3"],
      studentMode: "academic",
      studentIds: [],
      facultyMode: "all",
      facultyIds: [],
      scheduledStartAt: "2027-03-01T09:00",
      scheduledEndAt: "2027-03-01T10:00",
    },
    {
      canAssignOthers: false,
      currentUserId: "uSelf",
      targetStatus: "Scheduled",
    }
  );
  assert.deepEqual(selfForcedResult.payload.conductorIds, ["uSelf"]);
  assert.equal(selfForcedResult.payload.facultyId, "uSelf");
  assert.equal(selfForcedResult.payload.course_id, "c1");
  assert.equal(selfForcedResult.payload.status, "Scheduled");

  // Validation rejects selected student/faculty without IDs and academic without scope
  assert.match(
    validateAndBuildLiveClassPayload(
      {
        title: "Missing Students",
        courseIds: [],
        conductorIds: ["u1"],
        studentMode: "selected",
        studentIds: [],
        facultyMode: "none",
        scheduledStartAt: "2027-03-01T09:00",
        scheduledEndAt: "2027-03-01T10:00",
      },
      { canAssignOthers: true }
    ).error,
    /at least one student/i
  );

  assert.match(
    validateAndBuildLiveClassPayload(
      {
        title: "Empty Academic",
        courseIds: [],
        batch_id: "",
        conductorIds: ["u1"],
        studentMode: "academic",
        facultyMode: "none",
        scheduledStartAt: "2027-03-01T09:00",
        scheduledEndAt: "2027-03-01T10:00",
      },
      { canAssignOthers: true }
    ).error,
    /course or batch/i
  );

  assert.match(
    validateAndBuildLiveClassPayload(
      {
        title: "Missing Faculty Audience",
        courseIds: [],
        conductorIds: ["u1"],
        studentMode: "all",
        facultyMode: "selected",
        facultyIds: [],
        scheduledStartAt: "2027-03-01T09:00",
        scheduledEndAt: "2027-03-01T10:00",
      },
      { canAssignOthers: true }
    ).error,
    /faculty\/staff/i
  );

  // Legacy class edit without audience preserves omitted audience
  const legacyClass = {
    id: "lcLegacy",
    title: "Legacy Class",
    description: "Old desc",
    course: { id: "c1", title: "Course 1" },
    batch: { id: "b1", name: "Batch 1" },
    faculty: { id: "u1", name: "Faculty 1" },
    audience: null,
    scheduledStartAt: "2027-03-02T09:00:00.000Z",
    scheduledEndAt: "2027-03-02T10:00:00.000Z",
  };
  const legacyForm = buildFormStateFromLiveClass(legacyClass, {
    canAssignOthers: true,
  });
  assert.deepEqual(legacyForm.courseIds, ["c1"]);
  assert.deepEqual(legacyForm.conductorIds, ["u1"]);
  assert.equal(legacyForm.studentMode, "");
  assert.equal(legacyForm.facultyMode, "");

  const legacyUpdate = validateAndBuildLiveClassPayload(legacyForm, {
    editingClass: legacyClass,
    canAssignOthers: true,
    audienceTouched: false,
  });
  assert.equal("audience" in legacyUpdate.payload, false);

  // Faculty audience does not grant conductor privileges
  const classWithAttendee = {
    faculty: { id: "uCond", name: "Conductor" },
    conductorIds: ["uCond"],
    audience: {
      studentMode: "all",
      studentIds: [],
      facultyMode: "selected",
      facultyIds: ["uAtt"],
    },
  };
  const attendeePerms = getClassRowPermissions(
    {
      _id: "uAtt",
      role: "staff",
      assignedRole: { permissions: ["live_classes.join", "live_classes.conduct"] },
    },
    classWithAttendee
  );
  assert.equal(attendeePerms.isConductor, false);
  assert.equal(attendeePerms.isAttendee, true);
  assert.equal(attendeePerms.canStartClass, false);
  assert.equal(attendeePerms.canEndClass, false);
  assert.equal(attendeePerms.canJoinClass, true);

  assert.equal(formatCourseSummary({ courses: [{ title: "A" }, { title: "B" }] }), "A, B");
  assert.equal(formatConductorSummary({ conductors: [{ name: "F1" }, { name: "F2" }] }), "F1, F2");
  assert.match(formatAudienceSummary(legacyClass), /Legacy/);
});

test("Package C viewer role badges, backend-driven row permissions, and option-picker service contracts", async () => {
  assert.deepEqual(getViewerRoleMeta("conductor"), {
    label: "Conductor",
    className: "is-conductor",
  });
  assert.deepEqual(getViewerRoleMeta("faculty_attendee"), {
    label: "Faculty Attendee",
    className: "is-attendee",
  });
  assert.deepEqual(getViewerRoleMeta("manager"), {
    label: "Manager",
    className: "is-manager",
  });
  assert.equal(getViewerRoleMeta(null), null);

  const serverAttendeePerms = getClassRowPermissions(
    { _id: "u1", role: "staff", assignedRole: { permissions: ["live_classes.join"] } },
    {
      faculty: { id: "uOther" },
      conductorIds: ["uOther"],
      viewerRole: "faculty_attendee",
      viewerCanConduct: false,
      viewerCanJoin: true,
    }
  );
  assert.equal(serverAttendeePerms.viewerRole, "faculty_attendee");
  assert.equal(serverAttendeePerms.canStartClass, false);
  assert.equal(serverAttendeePerms.canEndClass, false);
  assert.equal(serverAttendeePerms.canJoinClass, true);

  const [serviceSrc, formSrc, staffSrc, studentSrc] = await Promise.all([
    fs.readFile(path.resolve("src/services/liveClassService.js"), "utf8"),
    fs.readFile(
      path.resolve("src/pages/admin/liveClasses/LiveClassFormModal.jsx"),
      "utf8"
    ),
    fs.readFile(path.resolve("src/pages/staff/StaffLiveClasses.jsx"), "utf8"),
    fs.readFile(
      path.resolve("src/pages/student/StudentLiveClasses.jsx"),
      "utf8"
    ),
  ]);

  assert.match(serviceSrc, /\/live-classes\/student-options/);
  assert.match(serviceSrc, /\/live-classes\/faculty-audience-options/);
  assert.doesNotMatch(serviceSrc, /api\.get\(["']\/students["']/);

  assert.match(formSrc, /getLiveClassStudentOptions/);
  assert.match(formSrc, /getLiveClassFacultyAudienceOptions/);
  assert.doesNotMatch(formSrc, /studentService/);

  assert.match(staffSrc, /getViewerRoleMeta/);
  assert.match(staffSrc, /staff-lc__role-badge/);

  assert.match(studentSrc, /typeof item\.canJoin === "boolean"/);
  assert.match(studentSrc, /formatCourseSummary/);
  assert.match(studentSrc, /formatConductorSummary/);
});

test("StaffRouteGuard allows Teacher with any accepted Live Classes permission and denies unauthorized or inactive roles", async () => {
  const makeStaff = (permissions, { isActive = true } = {}) => ({
    id: "teacher-1",
    role: "staff",
    assignedRole: {
      id: "role-teacher",
      name: "teacher",
      label: "Teacher",
      isActive,
      permissions,
    },
  });

  // 1-4: Teacher with view, create, conduct, join, or manage can open /staff/live-classes
  for (const perm of LIVE_CLASSES_ROUTE_PERMISSIONS) {
    const teacher = makeStaff([perm]);
    assert.deepEqual(evaluateStaffRouteAccess(teacher, "/staff/live-classes"), {
      allowed: true,
      reason: null,
    });
    assert.deepEqual(evaluateStaffRouteAccess(teacher, "/staff/live-classes/"), {
      allowed: true,
      reason: null,
    });
  }

  // Teacher with view + create + conduct + join can open page and still does not get manage
  const fullTeacher = makeStaff([
    "live_classes.view",
    "live_classes.create",
    "live_classes.conduct",
    "live_classes.join",
  ]);
  assert.equal(
    evaluateStaffRouteAccess(fullTeacher, "/staff/live-classes").allowed,
    true
  );
  assert.equal(hasPermission(fullTeacher, "live_classes.manage"), false);

  // 7: Teacher without any accepted Live Classes permission is denied
  for (const perms of [[], ["notes.view"], ["attendance.view"]]) {
    const access = evaluateStaffRouteAccess(
      makeStaff(perms),
      "/staff/live-classes"
    );
    assert.equal(access.allowed, false);
    assert.equal(access.reason, "missing_permission");
  }

  // 8: Inactive or invalid assigned roles remain denied even with live_classes.* permissions
  assert.deepEqual(
    evaluateStaffRouteAccess(
      makeStaff(["live_classes.view", "live_classes.create"], { isActive: false }),
      "/staff/live-classes"
    ),
    { allowed: false, reason: "role_missing_or_inactive" }
  );
  assert.deepEqual(
    evaluateStaffRouteAccess(
      { id: "teacher-2", role: "staff", assignedRole: null },
      "/staff/live-classes"
    ),
    { allowed: false, reason: "role_missing_or_inactive" }
  );
  assert.deepEqual(
    evaluateStaffRouteAccess(
      {
        id: "teacher-3",
        role: "staff",
        assignedRole: { permissions: ["live_classes.view"] },
      },
      "/staff/live-classes"
    ),
    { allowed: false, reason: "role_missing_or_inactive" }
  );
  assert.deepEqual(
    getUserPermissions(
      makeStaff(["live_classes.view", "live_classes.create"], { isActive: false })
    ),
    []
  );

  // 10: Non-staff (student/admin) cannot enter /staff routes via StaffRouteGuard,
  // while admin retains full permission helpers and student does not.
  assert.equal(
    evaluateStaffRouteAccess({ id: "stu-1", role: "student" }, "/staff/live-classes")
      .allowed,
    false
  );
  assert.equal(
    evaluateStaffRouteAccess({ id: "adm-1", role: "admin" }, "/staff/live-classes")
      .allowed,
    false
  );
  assert.equal(
    hasAnyPermission({ role: "admin" }, LIVE_CLASSES_ROUTE_PERMISSIONS),
    true
  );
  assert.equal(
    hasAnyPermission({ role: "student" }, LIVE_CLASSES_ROUTE_PERMISSIONS),
    false
  );

  // Verify StaffRouteGuard, PermissionRoute, and Sidebar wire up the same guard rules
  const [guardSrc, permRouteSrc, sidebarSrc] = await Promise.all([
    fs.readFile(path.resolve("src/components/auth/StaffRouteGuard.jsx"), "utf8"),
    fs.readFile(path.resolve("src/components/auth/PermissionRoute.jsx"), "utf8"),
    fs.readFile(path.resolve("src/layout/Sidebar.jsx"), "utf8"),
  ]);

  assert.match(guardSrc, /evaluateStaffRouteAccess/);
  assert.match(permRouteSrc, /assignedRole\.isActive\s*!==\s*true/);
  assert.match(sidebarSrc, /assignedRole\?\.isActive\s*===\s*true/);

  const liveClassRule = STAFF_ROUTE_PERMISSIONS.find(([pattern]) =>
    pattern.test("/staff/live-classes")
  );
  assert.ok(liveClassRule);
  assert.deepEqual(liveClassRule[1], LIVE_CLASSES_ROUTE_PERMISSIONS);
});

test("Phase 3 co-host delegation permission, status badges, and modal UI guards", async () => {
  // User with live_classes.manage but WITHOUT live_classes.assign_cohosts cannot delegate other co-hosts
  const staffManageOnly = {
    role: "staff",
    assignedRole: {
      isActive: true,
      permissions: ["live_classes.create", "live_classes.manage"],
    },
  };
  const staffCohostDelegator = {
    role: "staff",
    assignedRole: {
      isActive: true,
      permissions: ["live_classes.create", "live_classes.assign_cohosts"],
    },
  };

  assert.equal(hasPermission(staffManageOnly, "live_classes.assign_cohosts"), false);
  assert.equal(hasPermission(staffCohostDelegator, "live_classes.assign_cohosts"), true);
  assert.equal(hasPermission({ role: "admin" }, "live_classes.assign_cohosts"), true);
  assert.equal(hasPermission({ role: "student" }, "live_classes.assign_cohosts"), false);

  const blockedDelegation = validateAndBuildLiveClassPayload(
    {
      title: "Blocked Delegation",
      courseIds: [],
      conductorIds: ["uSelf", "uOther"],
      studentMode: "all",
      facultyMode: "none",
      scheduledStartAt: "2027-04-01T09:00",
      scheduledEndAt: "2027-04-01T10:00",
    },
    {
      canAssignOthers: true,
      canAssignCohosts: false,
      currentUserId: "uSelf",
      targetStatus: "Scheduled",
    }
  );
  assert.deepEqual(blockedDelegation.payload.conductorIds, ["uSelf"]);
  assert.equal(blockedDelegation.payload.facultyId, "uSelf");

  const allowedDelegation = validateAndBuildLiveClassPayload(
    {
      title: "Allowed Delegation",
      courseIds: [],
      conductorIds: ["uSelf", "uOther"],
      studentMode: "all",
      facultyMode: "none",
      scheduledStartAt: "2027-04-01T09:00",
      scheduledEndAt: "2027-04-01T10:00",
    },
    {
      canAssignOthers: true,
      canAssignCohosts: true,
      currentUserId: "uSelf",
      targetStatus: "Scheduled",
    }
  );
  assert.deepEqual(allowedDelegation.payload.conductorIds, ["uSelf", "uOther"]);

  assert.equal(getCohostSyncMeta({ provider: "jitsi" }), null);
  assert.deepEqual(
    getCohostSyncMeta({
      provider: "google_meet",
      meetingProvisioning: {
        cohostSync: { status: "not_started", assignedCount: 0, totalCount: 0 },
      },
    }),
    { status: "not_started", label: "Co-hosts not started", className: "is-not-started" }
  );
  assert.deepEqual(
    getCohostSyncMeta({
      provider: "google_meet",
      meetingProvisioning: {
        cohostSync: { status: "pending", assignedCount: 0, totalCount: 2 },
      },
    }),
    { status: "pending", label: "Co-hosts pending (0/2)", className: "is-pending" }
  );
  assert.deepEqual(
    getCohostSyncMeta({
      provider: "google_meet",
      meetingProvisioning: {
        cohostSync: { status: "synced", assignedCount: 2, totalCount: 2 },
      },
    }),
    { status: "synced", label: "Co-hosts synced (2/2)", className: "is-ready" }
  );
  assert.deepEqual(
    getCohostSyncMeta({
      provider: "google_meet",
      meetingProvisioning: {
        cohostSync: { status: "partial", assignedCount: 1, totalCount: 2 },
      },
    }),
    { status: "partial", label: "Co-hosts partial (1/2)", className: "is-unknown" }
  );
  assert.deepEqual(
    getCohostSyncMeta({
      provider: "google_meet",
      meetingProvisioning: {
        cohostSync: { status: "failed", assignedCount: 0, totalCount: 2 },
      },
    }),
    { status: "failed", label: "Co-hosts failed (0/2)", className: "is-failed" }
  );
  assert.deepEqual(
    getCohostSyncMeta({
      provider: "google_meet",
      meetingProvisioning: {
        cohostSync: { status: "unknown", assignedCount: 0, totalCount: 2 },
      },
    }),
    { status: "unknown", label: "Co-hosts unknown (0/2)", className: "is-unknown" }
  );

  const [formSrc, viewSrc, adminSrc, staffSrc] = await Promise.all([
    fs.readFile(
      path.resolve("src/pages/admin/liveClasses/LiveClassFormModal.jsx"),
      "utf8"
    ),
    fs.readFile(
      path.resolve("src/pages/admin/liveClasses/ViewLiveClassModal.jsx"),
      "utf8"
    ),
    fs.readFile(
      path.resolve("src/pages/admin/liveClasses/LiveClasses.jsx"),
      "utf8"
    ),
    fs.readFile(
      path.resolve("src/pages/staff/StaffLiveClasses.jsx"),
      "utf8"
    ),
  ]);

  assert.match(formSrc, /canAssignCohosts/);
  assert.match(formSrc, /Google Meet co-host/i);
  assert.match(viewSrc, /Google Meet Co-Host Sync/);
  assert.match(viewSrc, /Pending removal/);
  assert.match(adminSrc, /live_classes\.assign_cohosts/);
  assert.match(adminSrc, /Retry Co-Hosts/);
  assert.match(adminSrc, /Rejoin/);
  assert.match(staffSrc, /live_classes\.assign_cohosts/);
  assert.match(staffSrc, /Retry Co-Hosts/);
  assert.match(staffSrc, /Rejoin Class/);
  assert.match(staffSrc, /Start Class/);
  assert.match(staffSrc, /End Class/);
});
